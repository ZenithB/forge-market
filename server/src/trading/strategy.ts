import type { Candle } from '../types.js';

/**
 * Systematic trend-following strategy — the classic CTA / managed-futures approach.
 * Pure functions over OHLC candles; no side effects. The bot turns these signals
 * into vol-sized orders through the real engine (so fees, spread, margin all apply).
 */

export interface StrategyConfig {
  emaFast: number;
  emaSlow: number;
  momLookback: number; // bars
  momMinPct: number; // momentum threshold to act
  donchian: number; // breakout window
  atrPeriod: number;
  allowShorts: boolean;
}

export interface Signal {
  dir: 'long' | 'short' | 'flat';
  strength: number; // 0..1 conviction
  atr: number; // average true range, price units
  momentumPct: number;
  rsi: number;
  emaFast: number;
  emaSlow: number;
  breakout: boolean;
  reason: string;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Exponential moving average, last value (seeded from the first close). */
function emaLast(values: number[], period: number): number {
  const k = 2 / (period + 1);
  let e = values[0];
  for (let i = 1; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return e;
}

/** Wilder's Average True Range in price units. */
function atr(candles: Candle[], period: number): number {
  if (candles.length < period + 1) return 0;
  let prevClose = candles[0].c;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - prevClose), Math.abs(c.l - prevClose)));
    prevClose = c.c;
  }
  let a = trs.slice(0, period).reduce((x, y) => x + y, 0) / period;
  for (let i = period; i < trs.length; i++) a = (a * (period - 1) + trs[i]) / period;
  return a;
}

/** Wilder's RSI, last value. */
function rsiLast(values: number[], period: number): number {
  if (values.length < period + 1) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (avgLoss === 0) return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

/**
 * Evaluate the trend signal for an instrument.
 * `mark` is the current live price (used for momentum + breakout vs the prior bars).
 */
export function evaluate(candles: Candle[], mark: number, cfg: StrategyConfig): Signal {
  const flat = (reason: string): Signal => ({
    dir: 'flat', strength: 0, atr: 0, momentumPct: 0, rsi: 50, emaFast: 0, emaSlow: 0, breakout: false, reason,
  });

  const need = cfg.emaSlow + cfg.momLookback + cfg.atrPeriod + 2;
  if (candles.length < need) return flat(`insufficient history (${candles.length}/${need} bars)`);

  const closes = candles.map((c) => c.c);
  const fast = emaLast(closes, cfg.emaFast);
  const slow = emaLast(closes, cfg.emaSlow);
  const atrVal = atr(candles, cfg.atrPeriod);
  const ref = closes[closes.length - 1 - cfg.momLookback];
  const momentumPct = ref > 0 ? ((mark - ref) / ref) * 100 : 0;
  const rsi = rsiLast(closes, 14);

  // breakout vs prior `donchian` bars (exclude the in-progress last bar)
  const window = candles.slice(-cfg.donchian - 1, -1);
  const hi = window.length ? Math.max(...window.map((c) => c.h)) : Infinity;
  const lo = window.length ? Math.min(...window.map((c) => c.l)) : -Infinity;

  const gapAtr = atrVal > 0 ? (fast - slow) / atrVal : 0; // EMA spread in ATRs
  const trendUp = fast > slow;
  const trendDown = fast < slow;

  if (trendUp && momentumPct > cfg.momMinPct) {
    if (rsi > 88) return flat(`uptrend but overbought (RSI ${rsi.toFixed(0)})`);
    const breakout = mark >= hi;
    const strength = clamp01(0.4 * Math.min(Math.abs(gapAtr), 3) / 3 + 0.4 * Math.min(momentumPct / 3, 1) + (breakout ? 0.2 : 0));
    return {
      dir: 'long', strength, atr: atrVal, momentumPct, rsi, emaFast: fast, emaSlow: slow, breakout,
      reason: `uptrend · EMA${cfg.emaFast}>EMA${cfg.emaSlow} (${gapAtr.toFixed(2)} ATR) · mom +${momentumPct.toFixed(1)}%${breakout ? ' · breakout' : ''}`,
    };
  }
  if (cfg.allowShorts && trendDown && momentumPct < -cfg.momMinPct) {
    if (rsi < 12) return flat(`downtrend but oversold (RSI ${rsi.toFixed(0)})`);
    const breakdown = mark <= lo;
    const strength = clamp01(0.4 * Math.min(Math.abs(gapAtr), 3) / 3 + 0.4 * Math.min(-momentumPct / 3, 1) + (breakdown ? 0.2 : 0));
    return {
      dir: 'short', strength, atr: atrVal, momentumPct, rsi, emaFast: fast, emaSlow: slow, breakout: breakdown,
      reason: `downtrend · EMA${cfg.emaFast}<EMA${cfg.emaSlow} (${Math.abs(gapAtr).toFixed(2)} ATR) · mom ${momentumPct.toFixed(1)}%${breakdown ? ' · breakdown' : ''}`,
    };
  }
  return { ...flat(`no trend · EMA gap ${gapAtr.toFixed(2)} ATR · mom ${momentumPct.toFixed(1)}%`), atr: atrVal, momentumPct, rsi, emaFast: fast, emaSlow: slow };
}
