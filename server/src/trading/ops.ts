import { db, now, getSettings } from '../db.js';
import { engine, margins } from './engine.js';
import { feed } from '../marketdata/feed.js';
import { INSTRUMENTS, getInstrument, snapToTick } from '../marketdata/instruments.js';
import { etTime, isOpen, isSettleDay, settleMinute } from '../marketdata/hours.js';
import { sendMail } from '../mailer.js';
import type { PositionRow, UserRow } from '../types.js';

const r2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Account risk monitor — runs every ~10s:
 *  - flags margin calls (equity < maintenance requirement) with a grace deadline
 *  - clears them when equity recovers
 *  - force-liquidates after the deadline, or immediately when equity ≤ 50% of maintenance
 */
export function marginSweep() {
  const settings = getSettings();
  const users = db
    .prepare('SELECT DISTINCT u.* FROM users u JOIN positions p ON p.user_id = u.id')
    .all() as UserRow[];
  for (const user of users) {
    try {
      const pf = engine.portfolio(user.id);
      const t = now();
      if (pf.maintReq > 0 && pf.equity < pf.maintReq) {
        if (pf.equity <= pf.maintReq * 0.5) {
          // too deep underwater to wait — liquidate now
          db.prepare('UPDATE users SET margin_call_at = NULL WHERE id = ?').run(user.id);
          const events = engine.liquidateUser(user.id, 'equity below 50% of maintenance');
          engine.emitAll(events);
          sendMail(user.email, 'Forced liquidation — Forge Markets',
            `<p style="color:#f5e2bc">Your account equity (${money(pf.equity)}) fell below 50% of the maintenance requirement (${money(pf.maintReq)}). Positions were force-liquidated immediately per the margin policy.</p>`);
          continue;
        }
        if (!user.margin_call_at) {
          const deadline = t + settings.marginCallGraceMin * 60;
          db.prepare('UPDATE users SET margin_call_at = ? WHERE id = ?').run(deadline, user.id);
          engine.emitAll([
            { userId: user.id, type: 'margin_call', data: { active: true, deadline, maintReq: pf.maintReq, equity: pf.equity } },
            { userId: user.id, type: 'notice', data: { level: 'error', title: 'MARGIN CALL', message: `Equity ${money(pf.equity)} is below maintenance ${money(pf.maintReq)}. Deposit or reduce within ${settings.marginCallGraceMin} min or positions will be liquidated.` } },
            { userId: user.id, type: 'portfolio', data: engine.portfolio(user.id) },
          ]);
          sendMail(user.email, 'Margin call — Forge Markets',
            `<p style="color:#f5e2bc">Your account equity <strong>${money(pf.equity)}</strong> has fallen below the maintenance margin requirement <strong>${money(pf.maintReq)}</strong>.</p>
             <p style="color:#f5e2bc">You have <strong>${settings.marginCallGraceMin} minutes</strong> to add funds or reduce positions before forced liquidation.</p>`);
        } else if (t >= user.margin_call_at) {
          db.prepare('UPDATE users SET margin_call_at = NULL WHERE id = ?').run(user.id);
          const events = engine.liquidateUser(user.id, 'margin call deadline passed');
          engine.emitAll(events);
          engine.emitAll([{ userId: user.id, type: 'margin_call', data: { active: false } }]);
          sendMail(user.email, 'Margin call liquidation — Forge Markets',
            `<p style="color:#f5e2bc">The margin call deadline passed without sufficient equity. Positions were force-liquidated.</p>`);
        }
      } else if (user.margin_call_at) {
        db.prepare('UPDATE users SET margin_call_at = NULL WHERE id = ?').run(user.id);
        engine.emitAll([
          { userId: user.id, type: 'margin_call', data: { active: false } },
          { userId: user.id, type: 'notice', data: { level: 'info', title: 'Margin call cleared', message: 'Account equity is back above the maintenance requirement.' } },
          { userId: user.id, type: 'portfolio', data: engine.portfolio(user.id) },
        ]);
      }
    } catch { /* feed warming or user gone */ }
  }
}

// ── daily settlement / statements / rolls ────────────────────────────────────
function getState(symbol: string): { last_settle_day: string | null; rolled_for: string | null } {
  return (db.prepare('SELECT last_settle_day, rolled_for FROM instrument_state WHERE symbol = ?').get(symbol) as any) ?? {
    last_settle_day: null,
    rolled_for: null,
  };
}

function setState(symbol: string, patch: { last_settle_day?: string; rolled_for?: string }) {
  db.prepare(
    `INSERT INTO instrument_state (symbol, last_settle_day, rolled_for) VALUES (?, ?, ?)
     ON CONFLICT(symbol) DO UPDATE SET
       last_settle_day = COALESCE(excluded.last_settle_day, instrument_state.last_settle_day),
       rolled_for = COALESCE(excluded.rolled_for, instrument_state.rolled_for)`
  ).run(symbol, patch.last_settle_day ?? null, patch.rolled_for ?? null);
}

/** Mark-to-market each instrument once its session close passes (Mon–Fri). */
export function settlementSweep(force = false) {
  const t = etTime();
  if (!isSettleDay(t.dow) && !force) return;
  for (const meta of INSTRUMENTS) {
    const q = feed.quotes.get(meta.feedSymbol);
    if (!q) continue;
    // settle only within a window after the close — a position opened in the
    // evening session belongs to the NEXT trade date and settles tomorrow
    const sm = settleMinute(meta.hours);
    const due = force || (t.minutes >= sm && t.minutes < sm + 45);
    if (!due) continue;
    const state = getState(meta.code);
    if (!force && state.last_settle_day === t.dayKey) continue;
    const hasPositions = db.prepare('SELECT 1 FROM positions WHERE symbol = ? LIMIT 1').get(meta.code);
    setState(meta.code, { last_settle_day: t.dayKey });
    if (!hasPositions) continue;
    const events = engine.settleInstrument(meta, q.price);
    engine.emitAll(events);
    console.log(`[ops] settled ${meta.code} @ ${snapToTick(q.price, meta)}`);
  }
}

/** End-of-day statement email per active user (after the Globex close). */
export function statementSweep(force = false) {
  const t = etTime();
  if (!force && (!isSettleDay(t.dow) || t.minutes < 17 * 60 + 5)) return;
  const dayStart = now() - 24 * 3600;
  const users = db.prepare('SELECT * FROM users WHERE disabled = 0').all() as UserRow[];
  for (const user of users) {
    if (!force && user.last_statement_day === t.dayKey) continue;
    const fills = db.prepare('SELECT * FROM fills WHERE user_id = ? AND created_at > ? ORDER BY id').all(user.id, dayStart) as any[];
    const positions = engine.positions(user.id);
    if (fills.length === 0 && positions.length === 0) {
      db.prepare('UPDATE users SET last_statement_day = ? WHERE id = ?').run(t.dayKey, user.id);
      continue;
    }
    let pf;
    try {
      pf = engine.portfolio(user.id);
    } catch {
      continue;
    }
    const fees = fills.reduce((a, f) => a + f.fee, 0);
    const realized = fills.reduce((a, f) => a + f.realized_pnl, 0);
    const rows = positions
      .map((p) => {
        const meta = getInstrument(p.symbol)!;
        return `<tr><td style="padding:4px 8px;color:#b49d6f">${meta.name}</td><td style="padding:4px 8px;color:#f5e2bc">${p.side} ×${p.qty}</td><td style="padding:4px 8px;color:#f5e2bc;text-align:right">@ ${p.entry_price.toFixed(meta.decimals)}</td></tr>`;
      })
      .join('');
    sendMail(
      user.email,
      `Daily statement ${t.dayKey} — Forge Markets`,
      `<p style="color:#f5e2bc;font-size:15px"><strong>Account summary — ${t.dayKey}</strong></p>
       <table style="font-size:13px;border-collapse:collapse">
         <tr><td style="padding:3px 8px;color:#b49d6f">Ending equity</td><td style="padding:3px 8px;color:#f5e2bc;text-align:right"><strong>${money(pf.equity)}</strong></td></tr>
         <tr><td style="padding:3px 8px;color:#b49d6f">Cash balance</td><td style="padding:3px 8px;color:#f5e2bc;text-align:right">${money(pf.cash)}</td></tr>
         <tr><td style="padding:3px 8px;color:#b49d6f">Initial margin req.</td><td style="padding:3px 8px;color:#f5e2bc;text-align:right">${money(pf.initialReq)}</td></tr>
         <tr><td style="padding:3px 8px;color:#b49d6f">Day realized P&L</td><td style="padding:3px 8px;color:#f5e2bc;text-align:right">${money(r2(realized))}</td></tr>
         <tr><td style="padding:3px 8px;color:#b49d6f">Day fees</td><td style="padding:3px 8px;color:#f5e2bc;text-align:right">${money(r2(fees))}</td></tr>
         <tr><td style="padding:3px 8px;color:#b49d6f">Fills today</td><td style="padding:3px 8px;color:#f5e2bc;text-align:right">${fills.length}</td></tr>
       </table>
       ${rows ? `<p style="color:#b49d6f;font-size:13px;margin-bottom:4px">Open positions (marked to settlement):</p><table style="font-size:13px;border-collapse:collapse">${rows}</table>` : ''}`
    );
    db.prepare('UPDATE users SET last_statement_day = ? WHERE id = ?').run(t.dayKey, user.id);
  }
}

/**
 * Contract roll: ~5 days before the front month expires, open positions pay the
 * round-trip fees of rolling into the next contract (the price series itself is
 * continuous front-month, so daily settlement handles the price transition).
 */
export function rollSweep(force = false) {
  const t = etTime();
  if (!force && (!isSettleDay(t.dow) || t.minutes < 17 * 60 + 10)) return;
  const settings = getSettings();
  for (const meta of INSTRUMENTS) {
    const info = feed.contracts.get(meta.feedSymbol);
    if (!info?.expiry) continue;
    const expiryMs = Date.parse(info.expiry);
    if (!Number.isFinite(expiryMs)) continue;
    const daysLeft = (expiryMs - Date.now()) / 86400_000;
    if (!force && daysLeft > 5) continue;
    const state = getState(meta.code);
    if (state.rolled_for === info.expiry) continue;
    setState(meta.code, { rolled_for: info.expiry });

    const positions = db.prepare('SELECT * FROM positions WHERE symbol = ?').all(meta.code) as PositionRow[];
    for (const p of positions) {
      try {
        db.transaction(() => {
          const tNow = now();
          // roll = close front + reopen next: two sides of fees per contract
          const fee = r2(2 * (settings.commissionPerContract + meta.exchangeFee + settings.nfaFee) * p.qty);
          const user = db.prepare('SELECT * FROM users WHERE id = ?').get(p.user_id) as UserRow;
          const cash = r2(user.cash - fee);
          db.prepare('UPDATE users SET cash = ? WHERE id = ?').run(cash, p.user_id);
          db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(p.user_id, 'roll', -fee, cash, `${meta.code} rolled to next contract ×${p.qty} (round-trip fees)`, tNow);
          engine.emitAll([
            { userId: p.user_id, type: 'portfolio', data: engine.portfolio(p.user_id) },
            { userId: p.user_id, type: 'notice', data: { level: 'info', title: `${meta.name} rolled`, message: `Front month ${info.contractName ?? ''} expires ${info.expiry}; your ×${p.qty} position rolled (fees ${money(fee)}).` } },
          ]);
          sendMail(user.email, `Contract roll: ${meta.name} — Forge Markets`,
            `<p style="color:#f5e2bc">The front-month ${meta.name} contract (${info.contractName ?? meta.code}) expires ${info.expiry}. Your ${p.side} ×${p.qty} position was rolled into the next contract. Roll fees: <strong>${money(fee)}</strong>.</p>`);
        })();
      } catch (err) {
        console.error('[ops] roll error', p.id, err);
      }
    }
    if (positions.length) console.log(`[ops] rolled ${meta.code} (${positions.length} positions) for expiry ${info.expiry}`);
  }
}

let started = false;
export function startOps() {
  if (started) return;
  started = true;
  setInterval(() => {
    try { marginSweep(); } catch (err) { console.error('[ops] margin sweep failed', err); }
  }, 10_000).unref();
  setInterval(() => {
    try { settlementSweep(); } catch (err) { console.error('[ops] settlement failed', err); }
    try { statementSweep(); } catch (err) { console.error('[ops] statements failed', err); }
    try { rollSweep(); } catch (err) { console.error('[ops] rolls failed', err); }
  }, 30_000).unref();
  console.log('[ops] risk monitor + daily settlement/statement/roll sweeps started');
}

/** instrument open/closed snapshot for APIs */
export function marketState(code: string) {
  const meta = getInstrument(code);
  if (!meta) return null;
  return isOpen(meta);
}
