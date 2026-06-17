import bcrypt from 'bcryptjs';
import { db, now, getSettings, instrumentRow } from '../db.js';
import { feed } from '../marketdata/feed.js';
import { engine, margins } from './engine.js';
import { INSTRUMENTS, getInstrument, type InstrumentMeta } from '../marketdata/instruments.js';
import { isOpen } from '../marketdata/hours.js';
import { evaluate, type Signal, type StrategyConfig } from './strategy.js';
import type { Candle, Portfolio, UserRow } from '../types.js';

export const BOT_USERNAME = 'aurum-ai';
export const BOT_EMAIL = 'aurum@forge.local';

export interface BotConfig extends StrategyConfig {
  enabled: boolean;
  intervalSec: number; // how often signals are recomputed from history (slow loop)
  interval: string; // candle interval for signals
  riskPerTradePct: number; // fraction of equity risked to the stop
  atrStopMult: number; // stop distance = ATR × this
  tpRatio: number; // take-profit = stop distance × this (let winners run)
  maxPositions: number;
  maxMarginUtil: number; // cap initial-margin / equity
  cooldownMin: number; // wait after closing a name before re-entering
  trailStops: boolean;
  minOrderGapMs: number; // realistic order-submission rate limit (real-world API/exchange cap)
  maxNewPerReaction: number; // most new entries opened in a single reaction burst
  refreshPerTick: number; // signals recomputed per loop (round-robin)
  hardCapPerTrade: number;
}

export const DEFAULT_BOT: BotConfig = {
  enabled: true,
  intervalSec: 10,
  interval: '1h',
  riskPerTradePct: 0.012,
  atrStopMult: 2.2,
  tpRatio: 2.5,
  maxPositions: 8,
  maxMarginUtil: 0.55,
  cooldownMin: 25,
  trailStops: true,
  // The AI reacts the instant new prices arrive (every market tick) and can fire a
  // burst of orders, but spaced by minOrderGapMs — a real broker/exchange messaging
  // limit (~150ms ≈ 6–7 orders/sec). It is never faster than the live data updates,
  // so it stays within real-world transaction speeds rather than HFT fantasy.
  minOrderGapMs: 150,
  maxNewPerReaction: 12,
  refreshPerTick: 8,
  hardCapPerTrade: 40,
  // strategy
  emaFast: 12,
  emaSlow: 34,
  momLookback: 12,
  momMinPct: 0.4,
  donchian: 20,
  atrPeriod: 14,
  allowShorts: true,
};

type Action = 'entry' | 'exit' | 'trail' | 'skip' | 'flatten' | 'error' | 'info';

/**
 * Structured snapshot of *why* the AI made a decision — captured at the moment it
 * fired so the UI can show the full reasoning behind any log line. All optional;
 * populated as far as each action type allows.
 */
export interface DecisionDetail {
  kind: 'entry' | 'exit' | 'trail' | 'skip';
  // signal snapshot
  dir?: 'long' | 'short' | 'flat';
  strength?: number;
  momentumPct?: number;
  rsi?: number;
  atr?: number;
  emaFast?: number;
  emaSlow?: number;
  breakout?: boolean;
  signalReason?: string;
  // sizing / levels (entries, trails)
  size?: number;
  contractName?: string;
  entryPrice?: number;
  stopPrice?: number;
  targetPrice?: number;
  stopDistance?: number; // price units
  stopDistanceAtr?: number; // = atrStopMult
  rewardRisk?: number; // = tpRatio
  riskBudgetUsd?: number; // equity × riskPerTradePct
  riskPerContractUsd?: number; // stop distance × contract size
  marginPerContract?: number; // initial margin
  feePerSide?: number;
  bindingConstraint?: string; // which limit set the size
  candidateSizes?: { risk: number; margin: number; util: number; cap: number };
  // exit context
  positionSide?: 'long' | 'short';
  exitMark?: number;
  // account context at decision time
  equity?: number;
  freeMargin?: number;
  decimals?: number;
}

interface Decision {
  t: number;
  action: Action;
  symbol: string;
  reason: string;
  detail?: DecisionDetail;
}

/** One contract per underlying, plus the micro variant for small-account sizing. */
interface Underlying {
  feedSymbol: string;
  standard: InstrumentMeta;
  micro?: InstrumentMeta;
}
const UNDERLYINGS: Underlying[] = (() => {
  const byFeed = new Map<string, Underlying>();
  for (const m of INSTRUMENTS) {
    const u = byFeed.get(m.feedSymbol) ?? { feedSymbol: m.feedSymbol, standard: m };
    if (m.micro) u.micro = m;
    else u.standard = m;
    byFeed.set(m.feedSymbol, u);
  }
  return [...byFeed.values()];
})();

/**
 * Aurum AI — an autonomous trader whose sole objective is to grow its equity.
 * Strategy: volatility-targeted trend following. It scans every commodity, takes
 * positions in the direction of the trend sized so a stop-out costs a fixed % of
 * equity, trails stops to let winners run, and flips out when the trend reverses.
 * All orders go through the real engine, so it pays spread, fees, and margin like
 * any human and competes fairly on the leaderboard.
 */
class Bot {
  userId: number | null = null;
  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private rr = 0;
  private signals = new Map<string, { at: number; sig: Signal }>(); // by feedSymbol
  private cooldownUntil = new Map<string, number>();
  private lastHeld = new Set<string>();
  private decisions: Decision[] = [];
  private lastOrderMs = 0; // for the order rate limit
  private reacting = false; // guard against overlapping tick reactions
  private onFeedTick: (() => void) | null = null;

  status = {
    running: false,
    enabled: false,
    bornAt: null as number | null,
    lastRunAt: null as number | null,
    lastError: null as string | null,
    ticks: 0,
    entriesTotal: 0,
    exitsTotal: 0,
    openPositions: 0,
    longSignals: 0,
    shortSignals: 0,
  };

  config(): BotConfig {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'bot'").get() as { value: string } | undefined;
    const stored = row ? JSON.parse(row.value) : {};
    return { ...DEFAULT_BOT, ...stored };
  }

  setConfig(patch: Partial<BotConfig>): BotConfig {
    const cfg = { ...this.config(), ...patch };
    db.prepare("INSERT INTO settings (key, value) VALUES ('bot', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(cfg));
    return cfg;
  }

  private log(action: Action, symbol: string, reason: string, detail?: DecisionDetail) {
    this.decisions.unshift({ t: now(), action, symbol, reason, detail });
    if (this.decisions.length > 80) this.decisions.length = 80;
    if (action === 'entry' || action === 'exit' || action === 'flatten' || action === 'error')
      console.log(`[bot] ${action} ${symbol}: ${reason}`);
  }

  ensureUser() {
    let user = db.prepare('SELECT * FROM users WHERE username = ?').get(BOT_USERNAME) as UserRow | undefined;
    if (!user) {
      const t = now();
      const cash = getSettings().startingCash;
      const info = db
        .prepare('INSERT INTO users (email, username, password_hash, role, cash, is_bot, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
        .run(BOT_EMAIL, BOT_USERNAME, bcrypt.hashSync(Math.random().toString(36), 8), 'user', cash, t);
      db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(info.lastInsertRowid, 'deposit', cash, cash, 'AI trader funded', t);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as UserRow;
      console.log('[bot] created AI trader account:', BOT_USERNAME);
    }
    this.userId = user.id;
    this.status.bornAt = user.created_at;
  }

  start() {
    this.ensureUser();
    if (this.running) return;
    this.running = true;
    this.status.running = true;
    void this.loop();
    // React the instant new prices arrive — as fast as the live market data moves —
    // rather than waiting on a fixed clock. Order pacing keeps it realistic.
    this.onFeedTick = () => {
      const cfg = this.config();
      if (cfg.enabled && this.userId) void this.react(cfg).catch(() => undefined);
    };
    feed.on('ticks', this.onFeedTick);
    console.log('[bot] Aurum AI online — trend-following, tick-reactive, profit-seeking');
  }

  stop() {
    this.running = false;
    this.status.running = false;
    if (this.onFeedTick) feed.off('ticks', this.onFeedTick);
    if (this.timer) clearTimeout(this.timer);
  }

  /** Slow loop: recompute signals from history (round-robin). Trading happens in react(). */
  private async loop() {
    while (this.running) {
      const cfg = this.config();
      this.status.enabled = cfg.enabled;
      if (cfg.enabled && this.userId) {
        try {
          await this.refreshSignals(cfg);
          await this.react(cfg); // also react on the slow tick, in case the feed is quiet
          this.status.lastError = null;
        } catch (err: any) {
          this.status.lastError = String(err?.message ?? err);
          console.error('[bot] loop failed:', this.status.lastError);
        }
        this.status.lastRunAt = now();
        this.status.ticks++;
      }
      await new Promise((r) => (this.timer = setTimeout(r, Math.max(5, cfg.intervalSec) * 1000)));
    }
  }

  /** Realistic order-submission pacing — never two orders closer than minOrderGapMs. */
  private async pace(cfg: BotConfig) {
    const gap = Math.max(20, cfg.minOrderGapMs);
    const wait = this.lastOrderMs + gap - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastOrderMs = Date.now();
  }

  private async refreshSignals(cfg: BotConfig) {
    const uid = this.userId!;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as UserRow | undefined;
    if (!user || user.disabled) {
      this.status.lastError = 'bot account disabled';
      return;
    }
    // round-robin keeps upstream load gentle; history is mostly served from cache
    for (let n = 0; n < cfg.refreshPerTick; n++) {
      const u = UNDERLYINGS[this.rr % UNDERLYINGS.length];
      this.rr++;
      const q = feed.quotes.get(u.feedSymbol);
      if (!q) continue;
      let candles: Candle[] = [];
      try {
        candles = (await feed.history(u.feedSymbol, cfg.interval)).candles;
      } catch { /* intraday unavailable — daily fallback below */ }
      const need = cfg.emaSlow + cfg.momLookback + cfg.atrPeriod + 2;
      if (candles.length < need) {
        // thin/absent intraday data (e.g. iron ore trades daily only) → fall back to
        // daily candles so the AI can still form a trend signal and trade the name
        try {
          const daily = (await feed.history(u.feedSymbol, '1d')).candles;
          if (daily.length > candles.length) candles = daily;
        } catch { /* keep what we have */ }
      }
      if (candles.length) this.signals.set(u.feedSymbol, { at: now(), sig: evaluate(candles, q.price, cfg) });
    }
  }

  /**
   * Fast reaction — runs on every market tick (and the slow loop). Manages open
   * positions and opens new ones using the freshest signals + live prices. Orders
   * are paced by minOrderGapMs so a burst stays within real-world submission rates.
   */
  private async react(cfg: BotConfig) {
    if (this.reacting || !this.userId) return;
    const uid = this.userId;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as UserRow | undefined;
    if (!user || user.disabled) return;
    this.reacting = true;
    try {
    // note any positions that closed since last reaction → start their cooldown
    const positions = engine.positions(uid);
    const held = new Set<string>();
    for (const p of positions) {
      const m = getInstrument(p.symbol);
      if (m) held.add(m.feedSymbol);
    }
    for (const f of this.lastHeld) if (!held.has(f)) this.cooldownUntil.set(f, now() + cfg.cooldownMin * 60);
    this.lastHeld = held;

    // 3) manage open positions: trend-flip exits + trailing stops
    for (const p of positions) {
      const meta = getInstrument(p.symbol);
      if (!meta || !isOpen(meta)) continue;
      const q = feed.quotes.get(meta.feedSymbol);
      if (!q || q.stale) continue;
      const sig = this.signals.get(meta.feedSymbol)?.sig;

      if (sig && sig.dir !== 'flat' && sig.strength > 0.35 &&
        ((p.side === 'long' && sig.dir === 'short') || (p.side === 'short' && sig.dir === 'long'))) {
        try {
          await this.pace(cfg);
          engine.closePosition(uid, p.id);
          this.status.exitsTotal++;
          this.cooldownUntil.set(meta.feedSymbol, now() + cfg.cooldownMin * 60);
          this.log('exit', meta.code, `trend flipped ${p.side} → ${sig.dir}; closing (${sig.reason})`, {
            kind: 'exit',
            dir: sig.dir, strength: sig.strength, momentumPct: sig.momentumPct, rsi: sig.rsi,
            atr: sig.atr, emaFast: sig.emaFast, emaSlow: sig.emaSlow, breakout: sig.breakout, signalReason: sig.reason,
            positionSide: p.side, entryPrice: p.entry_price, exitMark: q.price, decimals: meta.decimals,
          });
        } catch (err: any) {
          this.log('error', meta.code, `close failed: ${err?.message ?? err}`);
        }
        continue;
      }

      if (cfg.trailStops && sig && sig.atr > 0) {
        const dist = sig.atr * cfg.atrStopMult;
        if (p.side === 'long') {
          const newSL = q.price - dist;
          if (newSL > 0 && (p.sl_price == null || newSL > p.sl_price + meta.tickSize)) {
            try {
              engine.updatePositionRisk(uid, p.id, { tpPrice: p.tp_price, slPrice: newSL });
              this.log('trail', meta.code, `raise stop → ${newSL.toFixed(meta.decimals)}`, {
                kind: 'trail', positionSide: 'long', entryPrice: p.entry_price, exitMark: q.price,
                stopPrice: newSL, stopDistance: dist, stopDistanceAtr: cfg.atrStopMult,
                atr: sig.atr, dir: sig.dir, strength: sig.strength, signalReason: sig.reason, decimals: meta.decimals,
              });
            } catch { /* mark moved through level; ignore */ }
          }
        } else {
          const newSL = q.price + dist;
          if (p.sl_price == null || newSL < p.sl_price - meta.tickSize) {
            try {
              engine.updatePositionRisk(uid, p.id, { tpPrice: p.tp_price, slPrice: newSL });
              this.log('trail', meta.code, `lower stop → ${newSL.toFixed(meta.decimals)}`, {
                kind: 'trail', positionSide: 'short', entryPrice: p.entry_price, exitMark: q.price,
                stopPrice: newSL, stopDistance: dist, stopDistanceAtr: cfg.atrStopMult,
                atr: sig.atr, dir: sig.dir, strength: sig.strength, signalReason: sig.reason, decimals: meta.decimals,
              });
            } catch { /* ignore */ }
          }
        }
      }
    }

    // 4) consider new entries, strongest signals first
    let pf = engine.portfolio(uid);
    if (!pf.marginCall) {
      const candidates = UNDERLYINGS
        .filter((u) => !held.has(u.feedSymbol))
        .filter((u) => (this.cooldownUntil.get(u.feedSymbol) ?? 0) <= now())
        .map((u) => ({ u, e: this.signals.get(u.feedSymbol) }))
        .filter((x): x is { u: Underlying; e: { at: number; sig: Signal } } =>
          !!x.e && x.e.sig.dir !== 'flat' && now() - x.e.at < 600)
        .sort((a, b) => b.e.sig.strength - a.e.sig.strength);

      let entries = 0;
      for (const c of candidates) {
        if (entries >= cfg.maxNewPerReaction) break;
        if (engine.positions(uid).length >= cfg.maxPositions) break;
        const sig = c.e.sig;
        const picked = this.pickContract(c.u, sig, pf, cfg);
        if (!picked) continue;
        const { meta, size } = picked;
        const q = feed.quotes.get(meta.feedSymbol)!;
        const mark = q.price;
        const dist = sig.atr * cfg.atrStopMult;
        const side = sig.dir === 'long' ? 'buy' : 'sell';
        const sl = sig.dir === 'long' ? mark - dist : mark + dist;
        const tp = sig.dir === 'long' ? mark + dist * cfg.tpRatio : mark - dist * cfg.tpRatio;
        if (sl <= 0) continue;
        // capture the sizing rationale + account context *before* the order moves the book
        const bd = this.sizeBreakdown(meta, sig, pf, cfg);
        const ctxEquity = pf.equity;
        const ctxFreeMargin = pf.freeMargin;
        try {
          await this.pace(cfg);
          const { order } = engine.placeOrder(uid, { symbol: meta.code, side, type: 'market', qty: size, tpPrice: tp, slPrice: sl });
          if (order.status === 'filled') {
            this.status.entriesTotal++;
            entries++;
            pf = engine.portfolio(uid);
            this.log('entry', meta.code, `${sig.dir.toUpperCase()} ×${size} @ ${order.avg_fill_price?.toFixed(meta.decimals)} — ${sig.reason} · SL ${sl.toFixed(meta.decimals)} / TP ${tp.toFixed(meta.decimals)}`, {
              kind: 'entry',
              dir: sig.dir, strength: sig.strength, momentumPct: sig.momentumPct, rsi: sig.rsi,
              atr: sig.atr, emaFast: sig.emaFast, emaSlow: sig.emaSlow, breakout: sig.breakout, signalReason: sig.reason,
              size, contractName: meta.name, entryPrice: order.avg_fill_price ?? mark,
              stopPrice: sl, targetPrice: tp, stopDistance: dist, stopDistanceAtr: cfg.atrStopMult, rewardRisk: cfg.tpRatio,
              riskBudgetUsd: bd.riskBudget, riskPerContractUsd: bd.riskPerContract,
              marginPerContract: bd.im, feePerSide: bd.feePerSide,
              bindingConstraint: bd.binding,
              candidateSizes: { risk: bd.sizeRisk, margin: bd.sizeMargin, util: bd.sizeUtil, cap: bd.cap },
              equity: ctxEquity, freeMargin: ctxFreeMargin, decimals: meta.decimals,
            });
          } else if (order.status === 'rejected') {
            this.log('skip', meta.code, `rejected: ${order.reason}`, {
              kind: 'skip', dir: sig.dir, strength: sig.strength, momentumPct: sig.momentumPct, rsi: sig.rsi,
              signalReason: sig.reason, size, contractName: meta.name, decimals: meta.decimals,
            });
          }
        } catch (err: any) {
          this.log('error', meta.code, `order failed: ${err?.message ?? err}`);
        }
      }
    }

    // summary stats
    let longs = 0;
    let shorts = 0;
    for (const { sig } of this.signals.values()) {
      if (sig.dir === 'long') longs++;
      else if (sig.dir === 'short') shorts++;
    }
    this.status.longSignals = longs;
    this.status.shortSignals = shorts;
    this.status.openPositions = engine.positions(uid).length;
    } finally {
      this.reacting = false;
    }
  }

  /** Pick the contract variant (standard first, micro fallback) that fits risk + margin. */
  private pickContract(u: Underlying, sig: Signal, pf: Portfolio, cfg: BotConfig): { meta: InstrumentMeta; size: number } | null {
    for (const meta of [u.standard, u.micro].filter(Boolean) as InstrumentMeta[]) {
      const row = instrumentRow(meta.code);
      if (row && !row.enabled) continue;
      if (!isOpen(meta)) continue;
      const q = feed.quotes.get(meta.feedSymbol);
      if (!q || q.stale) continue;
      if (q.limitUp != null && ((sig.dir === 'long' && q.price >= q.limitUp) || (sig.dir === 'short' && q.limitDown != null && q.price <= q.limitDown))) continue;
      const size = this.sizeFor(meta, sig, pf, cfg);
      if (size >= 1) return { meta, size };
    }
    return null;
  }

  /** Full position-sizing breakdown, including which limit is the binding constraint. */
  private sizeBreakdown(meta: InstrumentMeta, sig: Signal, pf: Portfolio, cfg: BotConfig) {
    const dist = sig.atr * cfg.atrStopMult;
    const s = getSettings();
    const feePerSide = s.commissionPerContract + meta.exchangeFee + s.nfaFee;
    const riskBudget = pf.equity * cfg.riskPerTradePct;
    const riskPerContract = dist * meta.contractSize;
    const { im } = margins(meta);
    const sizeRisk = dist > 0 ? Math.floor(riskBudget / riskPerContract) : 0;
    const sizeMargin = Math.floor(pf.freeMargin / (im + feePerSide));
    const sizeUtil = Math.floor((pf.equity * cfg.maxMarginUtil - pf.initialReq) / im);
    const cap = cfg.hardCapPerTrade;
    const size = dist <= 0 ? 0 : Math.max(0, Math.min(sizeRisk, sizeMargin, sizeUtil, cap));
    // which limit actually set the size (smallest wins)
    const limits: Array<[string, number]> = [
      ['risk budget', sizeRisk],
      ['free margin', sizeMargin],
      ['margin-util cap', sizeUtil],
      ['per-trade cap', cap],
    ];
    const binding = limits.reduce((lo, x) => (x[1] < lo[1] ? x : lo))[0];
    return { size, sizeRisk, sizeMargin, sizeUtil, cap, riskBudget, riskPerContract, im, feePerSide, dist, binding };
  }

  private sizeFor(meta: InstrumentMeta, sig: Signal, pf: Portfolio, cfg: BotConfig): number {
    return this.sizeBreakdown(meta, sig, pf, cfg).size;
  }

  /** Close every open position at market (admin panic button). */
  flatten(): number {
    if (!this.userId) return 0;
    const positions = engine.positions(this.userId);
    for (const p of positions) {
      try {
        engine.closePosition(this.userId, p.id);
        const m = getInstrument(p.symbol);
        if (m) this.cooldownUntil.set(m.feedSymbol, now() + this.config().cooldownMin * 60);
      } catch { /* ignore */ }
    }
    this.log('flatten', 'ALL', `force-closed ${positions.length} position(s) by admin`);
    return positions.length;
  }

  view() {
    const cfg = this.config();
    const portfolio = this.userId ? safe(() => engine.portfolio(this.userId!)) : null;
    const positions = this.userId
      ? engine.positions(this.userId).map((p) => engine.getPosition(p.id)).filter(Boolean)
      : [];
    const signals = UNDERLYINGS
      .map((u) => {
        const e = this.signals.get(u.feedSymbol);
        if (!e) return null;
        return {
          code: u.standard.code,
          name: u.standard.name,
          open: isOpen(u.standard),
          dir: e.sig.dir,
          strength: e.sig.strength,
          momentumPct: e.sig.momentumPct,
          rsi: e.sig.rsi,
          reason: e.sig.reason,
          at: e.at,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => b.strength - a.strength);
    return {
      userId: this.userId,
      username: BOT_USERNAME,
      config: cfg,
      status: this.status,
      portfolio,
      positions,
      signals,
      decisions: this.decisions,
    };
  }
}

function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

export const bot = new Bot();
