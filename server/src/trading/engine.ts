import { EventEmitter } from 'node:events';
import { db, now, getSettings, instrumentRow } from '../db.js';
import { feed } from '../marketdata/feed.js';
import { getInstrument, INSTRUMENTS, snapToTick, type InstrumentMeta } from '../marketdata/instruments.js';
import { isOpen } from '../marketdata/hours.js';
import type {
  EngineEvent, OrderRow, OrderSide, Portfolio, PositionRow, Quote, UserRow,
} from '../types.js';

export interface PlaceOrderInput {
  symbol: string; // instrument code
  side: OrderSide;
  type: 'market' | 'limit' | 'stop' | 'stop_limit';
  qty: number; // contracts
  limitPrice?: number;
  stopPrice?: number;
  reduceOnly?: boolean;
  tpPrice?: number;
  slPrice?: number;
}

export class TradeError extends Error {
  constructor(message: string, public code = 400) {
    super(message);
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const FEED_TO_CODES = new Map<string, InstrumentMeta[]>();
for (const inst of INSTRUMENTS) {
  const arr = FEED_TO_CODES.get(inst.feedSymbol) ?? [];
  arr.push(inst);
  FEED_TO_CODES.set(inst.feedSymbol, arr);
}

/** instrument margins, with DB (admin-editable) values taking precedence */
export function margins(meta: InstrumentMeta): { im: number; mm: number } {
  const row = instrumentRow(meta.code);
  return { im: row?.initial_margin ?? meta.initialMargin, mm: row?.maintenance_margin ?? meta.maintMargin };
}

/**
 * Futures paper-trading engine with realistic market microstructure:
 *  - whole contracts, exchange-style account margining (initial / maintenance)
 *  - market orders pay the spread + square-root size impact, snapped to tick
 *  - daily price limits clamp fills; locked markets reject aggressing orders
 *  - margin calls with a grace window, then forced liquidation
 *  - daily mark-to-market settlement (variation margin sweeps to cash)
 * Cash only moves on: fees, realized P&L, settlement, adjustments.
 */
class Engine extends EventEmitter {
  emitAll(events: EngineEvent[]) {
    for (const ev of events) this.emit('event', ev);
  }

  meta(code: string): InstrumentMeta {
    const m = getInstrument(code);
    if (!m) throw new TradeError('Unknown instrument');
    return m;
  }

  quote(meta: InstrumentMeta): Quote {
    const q = feed.quotes.get(meta.feedSymbol);
    if (!q) throw new TradeError('No live price for this instrument yet', 503);
    return q;
  }

  /** per-side fees for a fill */
  fees(meta: InstrumentMeta, contracts: number): number {
    const s = getSettings();
    return r2((s.commissionPerContract + meta.exchangeFee + s.nfaFee) * contracts);
  }

  /**
   * Execution price for an aggressing order: mark ± (half-spread + size impact),
   * snapped to the tick grid against the trader, clamped to daily price limits.
   * Returns null when the market is locked at the limit (no fill possible).
   */
  fillPrice(meta: InstrumentMeta, side: OrderSide, contracts: number, ref?: number): number | null {
    const q = this.quote(meta);
    const mark = ref ?? q.price;
    const dir = side === 'buy' ? 1 : -1;
    const halfSpread = Math.ceil(meta.spreadTicks / 2) * meta.tickSize;
    const impactTicks = Math.floor(Math.sqrt(Math.max(contracts, 1)) * meta.impact);
    let p = mark + dir * (halfSpread + impactTicks * meta.tickSize);
    p = snapToTick(p, meta, dir as 1 | -1);
    if (q.limitUp != null && q.limitDown != null) {
      // locked market: no counterparties beyond the limit
      if (side === 'buy' && q.price >= q.limitUp) return null;
      if (side === 'sell' && q.price <= q.limitDown) return null;
      p = Math.min(Math.max(p, q.limitDown), q.limitUp);
    }
    return p;
  }

  // ── portfolio / margining ─────────────────────────────────────────────────
  positions(userId: number): PositionRow[] {
    return db.prepare('SELECT * FROM positions WHERE user_id = ? ORDER BY opened_at DESC').all(userId) as PositionRow[];
  }

  portfolio(userId: number): Portfolio {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!user) throw new TradeError('User not found', 404);
    let upnl = 0;
    let initialReq = 0;
    let maintReq = 0;
    for (const p of this.positions(userId)) {
      const meta = getInstrument(p.symbol);
      if (!meta) continue;
      const { im, mm } = margins(meta);
      initialReq += im * p.qty;
      maintReq += mm * p.qty;
      const q = feed.quotes.get(meta.feedSymbol);
      if (q) upnl += this.unrealized(p, q.price, meta);
    }
    const equity = user.cash + upnl;
    return {
      cash: user.cash,
      unrealizedPnl: upnl,
      equity,
      initialReq,
      maintReq,
      freeMargin: equity - initialReq,
      marginCall: user.margin_call_at ? { deadline: user.margin_call_at } : null,
    };
  }

  unrealized(p: PositionRow, mark: number, meta: InstrumentMeta): number {
    const dir = p.side === 'long' ? 1 : -1;
    return (mark - p.entry_price) * dir * meta.contractSize * p.qty;
  }

  // ── order placement ───────────────────────────────────────────────────────
  placeOrder(userId: number, input: PlaceOrderInput): { order: OrderRow; events: EngineEvent[] } {
    const meta = this.meta(input.symbol);
    const inst = instrumentRow(meta.code);
    const qty = Number(input.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 500) throw new TradeError('Quantity must be a whole number of contracts (1–500)');
    if (inst && !inst.enabled && !input.reduceOnly) throw new TradeError('Trading is disabled for this instrument (reduce-only)');

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
    if (user.margin_call_at && !input.reduceOnly) throw new TradeError('Account is in margin call — only risk-reducing orders allowed');

    const q = this.quote(meta);
    const mark = q.price;

    const limitPrice = input.limitPrice != null ? snapToTick(input.limitPrice, meta) : undefined;
    const stopPrice = input.stopPrice != null ? snapToTick(input.stopPrice, meta) : undefined;
    const tpPrice = input.tpPrice != null ? snapToTick(input.tpPrice, meta) : undefined;
    const slPrice = input.slPrice != null ? snapToTick(input.slPrice, meta) : undefined;

    if ((input.type === 'limit' || input.type === 'stop_limit') && (!limitPrice || limitPrice <= 0))
      throw new TradeError('Limit price required');
    if (input.type === 'stop' || input.type === 'stop_limit') {
      if (!stopPrice || stopPrice <= 0) throw new TradeError('Stop price required');
      if (input.side === 'buy' && stopPrice <= mark) throw new TradeError('Buy stop must be above the current price');
      if (input.side === 'sell' && stopPrice >= mark) throw new TradeError('Sell stop must be below the current price');
    }
    this.validateRisk(input.side, tpPrice, slPrice, limitPrice ?? stopPrice ?? mark);

    const events: EngineEvent[] = [];
    const t = now();
    const open = isOpen(meta);

    const order = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO orders (user_id, symbol, side, type, qty, limit_price, stop_price, leverage, reduce_only, tp_price, sl_price, status, reason, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'open', ?, ?, ?)`
        )
        .run(
          userId, meta.code, input.side, input.type, qty,
          limitPrice ?? null, stopPrice ?? null, input.reduceOnly ? 1 : 0, tpPrice ?? null, slPrice ?? null,
          open ? null : 'Queued — market closed', t, t
        );
      let order = this.getOrder(Number(info.lastInsertRowid))!;
      if (open) {
        if (input.type === 'market') {
          this.execute(order, qty, 'open', events);
          order = this.getOrder(order.id)!; // re-read: execute may have rejected
        } else if (input.type === 'limit') {
          const marketable = (order.side === 'buy' && mark <= order.limit_price!) || (order.side === 'sell' && mark >= order.limit_price!);
          if (marketable) {
            this.execute(order, qty, 'open', events, order.limit_price!);
            order = this.getOrder(order.id)!;
          }
        }
      }
      return order;
    })();

    events.push({ userId, type: 'order', data: order });
    events.push({ userId, type: 'portfolio', data: this.portfolio(userId) });
    this.emitAll(events);
    return { order, events };
  }

  private validateRisk(side: OrderSide, tp: number | undefined, sl: number | undefined, ref: number) {
    if (side === 'buy') {
      if (tp && tp <= ref) throw new TradeError('Take profit must be above the entry price for longs');
      if (sl && sl >= ref) throw new TradeError('Stop loss must be below the entry price for longs');
    } else {
      if (tp && tp >= ref) throw new TradeError('Take profit must be below the entry price for shorts');
      if (sl && sl <= ref) throw new TradeError('Stop loss must be above the entry price for shorts');
    }
  }

  getOrder(id: number): OrderRow | undefined {
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as OrderRow | undefined;
  }

  getPosition(id: number): PositionRow | undefined {
    const p = db.prepare('SELECT * FROM positions WHERE id = ?').get(id) as PositionRow | undefined;
    if (p) {
      const meta = getInstrument(p.symbol);
      if (meta) p.maint_req = margins(meta).mm * p.qty;
    }
    return p;
  }

  /**
   * Execute `contracts` of an order. Netting: reduce any opposing position first
   * (realizing P&L), then open/extend with the remainder unless reduce-only.
   * `priceOverride` fills at an exact price (limit fills); otherwise the
   * microstructure model sets the price. Must run inside a transaction.
   */
  private execute(order: OrderRow, contracts: number, kind: string, events: EngineEvent[], priceOverride?: number): OrderRow | null {
    const meta = this.meta(order.symbol);
    const t = now();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(order.user_id) as UserRow;
    const pos = db.prepare('SELECT * FROM positions WHERE user_id = ? AND symbol = ?').get(order.user_id, order.symbol) as
      | PositionRow
      | undefined;

    const price = priceOverride != null ? snapToTick(priceOverride, meta) : this.fillPrice(meta, order.side, contracts);
    if (price == null) {
      this.reject(order, `Market is locked at the daily price limit — no ${order.side === 'buy' ? 'sellers' : 'buyers'}`, events);
      return null;
    }

    const orderDir = order.side === 'buy' ? 1 : -1;
    const posDir = pos ? (pos.side === 'long' ? 1 : -1) : 0;

    let qty = contracts;
    let closeQty = 0;
    if (pos && posDir !== orderDir) closeQty = Math.min(qty, pos.qty);
    if (order.reduce_only) qty = closeQty;
    const openQty = qty - closeQty;

    if (qty <= 0) {
      this.reject(order, 'Nothing to reduce: no opposing position', events);
      return null;
    }

    const { im } = margins(meta);
    const feeClose = closeQty > 0 ? this.fees(meta, closeQty) : 0;
    const feeOpen = openQty > 0 ? this.fees(meta, openQty) : 0;

    // margin check for the risk-increasing portion (closing is always allowed)
    if (openQty > 0) {
      const pf = this.portfolio(order.user_id);
      const initialReqAfter = pf.initialReq - im * closeQty + im * openQty;
      const equityAfter = pf.equity - feeClose - feeOpen;
      if (equityAfter - initialReqAfter < -1e-6) {
        this.reject(
          order,
          `Insufficient margin: need $${r2(initialReqAfter).toLocaleString()} initial vs $${r2(equityAfter).toLocaleString()} equity`,
          events
        );
        return null;
      }
    }

    let cash = user.cash;
    let realized = 0;

    if (closeQty > 0 && pos) {
      const pnl = (price - pos.entry_price) * posDir * meta.contractSize * closeQty;
      cash = cash + pnl - feeClose;
      realized += pnl;
      const remaining = pos.qty - closeQty;
      if (remaining <= 0) {
        db.prepare('DELETE FROM positions WHERE id = ?').run(pos.id);
        events.push({ userId: order.user_id, type: 'position_closed', data: { id: pos.id, symbol: pos.symbol } });
      } else {
        db.prepare('UPDATE positions SET qty = ?, margin = ?, realized_pnl = realized_pnl + ?, updated_at = ? WHERE id = ?')
          .run(remaining, im * remaining, pnl, t, pos.id);
        events.push({ userId: order.user_id, type: 'position', data: this.getPosition(pos.id) });
      }
      db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(order.user_id, 'realized_pnl', r2(pnl - feeClose), r2(cash), `${meta.code} ${kind === 'open' ? 'close' : kind} ${closeQty} @ ${price.toFixed(meta.decimals)} (P&L − fees)`, t);
    }

    if (openQty > 0) {
      cash = cash - feeOpen;
      const existing = closeQty > 0 ? undefined : pos;
      if (existing && (existing.side === 'long') === (order.side === 'buy')) {
        const newQty = existing.qty + openQty;
        const newEntry = (existing.entry_price * existing.qty + price * openQty) / newQty;
        db.prepare('UPDATE positions SET qty = ?, entry_price = ?, margin = ?, tp_price = COALESCE(?, tp_price), sl_price = COALESCE(?, sl_price), updated_at = ? WHERE id = ?')
          .run(newQty, newEntry, im * newQty, order.tp_price, order.sl_price, t, existing.id);
        events.push({ userId: order.user_id, type: 'position', data: this.getPosition(existing.id) });
      } else {
        const side = order.side === 'buy' ? 'long' : 'short';
        const info = db
          .prepare(
            `INSERT INTO positions (user_id, symbol, side, qty, entry_price, leverage, margin, tp_price, sl_price, opened_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
          )
          .run(order.user_id, meta.code, side, openQty, price, im * openQty, order.tp_price, order.sl_price, t, t);
        events.push({ userId: order.user_id, type: 'position', data: this.getPosition(Number(info.lastInsertRowid)) });
      }
      db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(order.user_id, 'fee', r2(-feeOpen), r2(cash), `${meta.code} open ${openQty} @ ${price.toFixed(meta.decimals)} (commission + exchange fees)`, t);
    }

    db.prepare('UPDATE users SET cash = ? WHERE id = ?').run(r2(cash), order.user_id);
    const effKind = kind !== 'open' ? kind : openQty > 0 ? 'open' : 'close';
    const fillInfo = db
      .prepare('INSERT INTO fills (user_id, order_id, symbol, side, qty, price, fee, realized_pnl, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(order.user_id, order.id, meta.code, order.side, qty, price, r2(feeClose + feeOpen), r2(realized), effKind, t);
    events.push({ userId: order.user_id, type: 'fill', data: db.prepare('SELECT * FROM fills WHERE id = ?').get(Number(fillInfo.lastInsertRowid)) });
    db.prepare("UPDATE orders SET status = 'filled', filled_qty = ?, avg_fill_price = ?, reason = NULL, updated_at = ? WHERE id = ?")
      .run(qty, price, t, order.id);
    return this.getOrder(order.id)!;
  }

  private reject(order: OrderRow, reason: string, events: EngineEvent[]) {
    db.prepare("UPDATE orders SET status = 'rejected', reason = ?, updated_at = ? WHERE id = ?").run(reason, now(), order.id);
    events.push({ userId: order.user_id, type: 'order', data: this.getOrder(order.id) });
  }

  // ── user actions ──────────────────────────────────────────────────────────
  cancelOrder(userId: number, orderId: number): OrderRow {
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId) as OrderRow | undefined;
    if (!order) throw new TradeError('Order not found', 404);
    if (order.status !== 'open') throw new TradeError('Order is not open');
    db.prepare("UPDATE orders SET status = 'canceled', updated_at = ? WHERE id = ?").run(now(), orderId);
    const updated = this.getOrder(orderId)!;
    this.emitAll([{ userId, type: 'order', data: updated }]);
    return updated;
  }

  /** Close (or partially close) a position at market. Queues if the market is closed. */
  closePosition(userId: number, positionId: number, qty?: number): { events: EngineEvent[] } {
    const pos = db.prepare('SELECT * FROM positions WHERE id = ? AND user_id = ?').get(positionId, userId) as PositionRow | undefined;
    if (!pos) throw new TradeError('Position not found', 404);
    const closeQty = qty && qty > 0 ? Math.min(Math.floor(qty), pos.qty) : pos.qty;
    const side: OrderSide = pos.side === 'long' ? 'sell' : 'buy';
    const { events } = this.placeOrder(userId, { symbol: pos.symbol, side, type: 'market', qty: closeQty, reduceOnly: true });
    return { events };
  }

  updatePositionRisk(userId: number, positionId: number, patch: { tpPrice?: number | null; slPrice?: number | null }): PositionRow {
    const pos = db.prepare('SELECT * FROM positions WHERE id = ? AND user_id = ?').get(positionId, userId) as PositionRow | undefined;
    if (!pos) throw new TradeError('Position not found', 404);
    const meta = this.meta(pos.symbol);
    const mark = this.quote(meta).price;
    const side: OrderSide = pos.side === 'long' ? 'buy' : 'sell';
    const tp = patch.tpPrice != null ? snapToTick(patch.tpPrice, meta) : null;
    const sl = patch.slPrice != null ? snapToTick(patch.slPrice, meta) : null;
    this.validateRisk(side, tp ?? undefined, sl ?? undefined, mark);
    db.prepare('UPDATE positions SET tp_price = ?, sl_price = ?, updated_at = ? WHERE id = ?').run(tp, sl, now(), positionId);
    const updated = this.getPosition(positionId)!;
    this.emitAll([{ userId, type: 'position', data: updated }]);
    return updated;
  }

  // ── tick processing ───────────────────────────────────────────────────────
  onTicks(quotes: Quote[]) {
    const events: EngineEvent[] = [];
    const touched = new Set<number>();

    for (const q of quotes) {
      for (const meta of FEED_TO_CODES.get(q.symbol) ?? []) {
        if (!isOpen(meta)) continue; // no fills outside trading hours
        const p = q.price;

        // resting + queued orders
        const orders = db
          .prepare("SELECT * FROM orders WHERE status = 'open' AND symbol = ? ORDER BY id")
          .all(meta.code) as OrderRow[];
        for (const o of orders) {
          try {
            db.transaction(() => {
              let order = this.getOrder(o.id)!;
              if (order.status !== 'open') return;

              if (order.type === 'market') {
                // queued while closed → fill on the first print after the open
                if (this.execute(order, order.qty, 'open', events)) touched.add(order.user_id);
                events.push({ userId: order.user_id, type: 'order', data: this.getOrder(order.id) });
                return;
              }
              if (order.type === 'stop' || order.type === 'stop_limit') {
                const trig = (order.side === 'buy' && p >= order.stop_price!) || (order.side === 'sell' && p <= order.stop_price!);
                if (!trig) return;
                if (order.type === 'stop') {
                  // stop becomes a market order; never fills better than the stop price
                  const ref = order.side === 'buy' ? Math.max(p, order.stop_price!) : Math.min(p, order.stop_price!);
                  const px = this.fillPrice(meta, order.side, order.qty, ref);
                  if (px == null) return; // locked at limit; stays pending
                  if (this.execute(order, order.qty, 'open', events, px)) touched.add(order.user_id);
                  events.push({ userId: order.user_id, type: 'order', data: this.getOrder(order.id) });
                  return;
                }
                db.prepare("UPDATE orders SET type = 'limit', stop_price = NULL, updated_at = ? WHERE id = ?").run(now(), order.id);
                order = this.getOrder(order.id)!;
                events.push({ userId: order.user_id, type: 'order', data: order });
              }
              if (order.type === 'limit') {
                const crossed = (order.side === 'buy' && p <= order.limit_price!) || (order.side === 'sell' && p >= order.limit_price!);
                if (crossed) {
                  if (this.execute(order, order.qty, 'open', events, order.limit_price!)) touched.add(order.user_id);
                  events.push({ userId: order.user_id, type: 'order', data: this.getOrder(order.id) });
                }
              }
            })();
          } catch (err) {
            console.error('[engine] order trigger error', o.id, err);
          }
        }

        // position TP/SL
        const positions = db.prepare('SELECT * FROM positions WHERE symbol = ?').all(meta.code) as PositionRow[];
        for (const pos of positions) {
          try {
            const dir = pos.side === 'long' ? 1 : -1;
            let trigger: 'sl' | 'tp' | null = null;
            if (pos.sl_price && ((dir === 1 && p <= pos.sl_price) || (dir === -1 && p >= pos.sl_price))) trigger = 'sl';
            else if (pos.tp_price && ((dir === 1 && p >= pos.tp_price) || (dir === -1 && p <= pos.tp_price))) trigger = 'tp';
            if (!trigger) continue;
            db.transaction(() => {
              const fresh = this.getPosition(pos.id);
              if (!fresh) return;
              const side: OrderSide = fresh.side === 'long' ? 'sell' : 'buy';
              // TP is a limit (fills at its price); SL is a stop (slips through its level)
              let px: number | null;
              if (trigger === 'tp') px = fresh.tp_price!;
              else {
                const ref = dir === 1 ? Math.min(p, fresh.sl_price!) : Math.max(p, fresh.sl_price!);
                px = this.fillPrice(meta, side, fresh.qty, ref);
              }
              if (px == null) return;
              const t = now();
              const info = db
                .prepare(
                  `INSERT INTO orders (user_id, symbol, side, type, qty, leverage, reduce_only, status, reason, created_at, updated_at)
                   VALUES (?, ?, ?, 'market', ?, 1, 1, 'open', ?, ?, ?)`
                )
                .run(fresh.user_id, fresh.symbol, side, fresh.qty, trigger === 'sl' ? 'Auto: stop loss' : 'Auto: take profit', t, t);
              const order = this.getOrder(Number(info.lastInsertRowid))!;
              if (this.execute(order, fresh.qty, trigger!, events, px)) touched.add(fresh.user_id);
              events.push({ userId: fresh.user_id, type: 'order', data: this.getOrder(order.id) });
            })();
          } catch (err) {
            console.error('[engine] tp/sl error', pos.id, err);
          }
        }
      }
    }

    for (const uid of touched) events.push({ userId: uid, type: 'portfolio', data: this.portfolio(uid) });
    this.emitAll(events);
  }

  /**
   * Forced liquidation: close open-market positions (largest maintenance first)
   * until equity covers the initial requirement, or nothing tradable remains.
   */
  liquidateUser(userId: number, reason: string): EngineEvent[] {
    const events: EngineEvent[] = [];
    for (let guard = 0; guard < 40; guard++) {
      const pf = this.portfolio(userId);
      if (pf.equity >= pf.initialReq || pf.maintReq === 0) break;
      const candidates = this.positions(userId)
        .map((p) => ({ p, meta: getInstrument(p.symbol)! }))
        .filter(({ meta }) => meta && isOpen(meta) && feed.quotes.has(meta.feedSymbol))
        .sort((a, b) => margins(b.meta).mm * b.p.qty - margins(a.meta).mm * a.p.qty);
      if (!candidates.length) break; // all markets closed — retry next sweep
      const { p, meta } = candidates[0];
      try {
        db.transaction(() => {
          const t = now();
          const side: OrderSide = p.side === 'long' ? 'sell' : 'buy';
          const info = db
            .prepare(
              `INSERT INTO orders (user_id, symbol, side, type, qty, leverage, reduce_only, status, reason, created_at, updated_at)
               VALUES (?, ?, ?, 'market', ?, 1, 1, 'open', ?, ?, ?)`
            )
            .run(userId, p.symbol, side, p.qty, `Auto: forced liquidation (${reason})`, t, t);
          const order = this.getOrder(Number(info.lastInsertRowid))!;
          this.execute(order, p.qty, 'liquidation', events);
          events.push({ userId, type: 'order', data: this.getOrder(order.id) });
        })();
      } catch (err) {
        console.error('[engine] liquidation error', p.id, err);
        break;
      }
      events.push({
        userId, type: 'notice',
        data: { level: 'error', title: 'Position liquidated', message: `${meta.name} ${p.side} ×${p.qty} force-closed (${reason})` },
      });
    }
    // negative balance protection
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
    if (user.cash < 0 && this.positions(userId).length === 0) {
      const t = now();
      db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(userId, 'adjustment', r2(-user.cash), 0, 'Negative balance protection', t);
      db.prepare('UPDATE users SET cash = 0 WHERE id = ?').run(userId);
    }
    events.push({ userId, type: 'portfolio', data: this.portfolio(userId) });
    return events;
  }

  /** Daily mark-to-market: realize variation vs entry, rebase entry to settle. */
  settleInstrument(meta: InstrumentMeta, settlePrice: number): EngineEvent[] {
    const events: EngineEvent[] = [];
    const t = now();
    const settle = snapToTick(settlePrice, meta);
    const positions = db.prepare('SELECT * FROM positions WHERE symbol = ?').all(meta.code) as PositionRow[];
    for (const p of positions) {
      try {
        db.transaction(() => {
          const dir = p.side === 'long' ? 1 : -1;
          const variation = r2((settle - p.entry_price) * dir * meta.contractSize * p.qty);
          const user = db.prepare('SELECT * FROM users WHERE id = ?').get(p.user_id) as UserRow;
          const cash = r2(user.cash + variation);
          db.prepare('UPDATE users SET cash = ? WHERE id = ?').run(cash, p.user_id);
          db.prepare('UPDATE positions SET entry_price = ?, realized_pnl = realized_pnl + ?, updated_at = ? WHERE id = ?')
            .run(settle, variation, t, p.id);
          db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(p.user_id, 'settlement', variation, cash, `${meta.code} daily settlement ×${p.qty} @ ${settle.toFixed(meta.decimals)}`, t);
          events.push({ userId: p.user_id, type: 'position', data: this.getPosition(p.id) });
          events.push({ userId: p.user_id, type: 'portfolio', data: this.portfolio(p.user_id) });
        })();
      } catch (err) {
        console.error('[engine] settlement error', p.id, err);
      }
    }
    return events;
  }
}

export const engine = new Engine();

feed.on('ticks', (quotes: Quote[]) => {
  try {
    engine.onTicks(quotes);
  } catch (err) {
    console.error('[engine] onTicks failed', err);
  }
});
