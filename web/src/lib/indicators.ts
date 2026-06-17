import type { Candle } from './types';

export interface LinePoint {
  time: number;
  value: number;
}

export function sma(candles: Candle[], period: number): LinePoint[] {
  const out: LinePoint[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].c;
    if (i >= period) sum -= candles[i - period].c;
    if (i >= period - 1) out.push({ time: candles[i].t, value: sum / period });
  }
  return out;
}

export function ema(candles: Candle[], period: number): LinePoint[] {
  const out: LinePoint[] = [];
  const k = 2 / (period + 1);
  let prev: number | null = null;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i].c;
    prev = prev === null ? c : c * k + prev * (1 - k);
    if (i >= period - 1) out.push({ time: candles[i].t, value: prev });
  }
  return out;
}

export function bollinger(candles: Candle[], period = 20, mults = 2): { upper: LinePoint[]; middle: LinePoint[]; lower: LinePoint[] } {
  const upper: LinePoint[] = [];
  const middle: LinePoint[] = [];
  const lower: LinePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].c;
    const mean = sum / period;
    let varSum = 0;
    for (let j = i - period + 1; j <= i; j++) varSum += (candles[j].c - mean) ** 2;
    const sd = Math.sqrt(varSum / period);
    const t = candles[i].t;
    middle.push({ time: t, value: mean });
    upper.push({ time: t, value: mean + mults * sd });
    lower.push({ time: t, value: mean - mults * sd });
  }
  return { upper, middle, lower };
}

export function rsi(candles: Candle[], period = 14): LinePoint[] {
  const out: LinePoint[] = [];
  if (candles.length < period + 1) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const d = candles[i].c - candles[i - 1].c;
    if (d > 0) avgGain += d;
    else avgLoss -= d;
  }
  avgGain /= period;
  avgLoss /= period;
  out.push({ time: candles[period].t, value: avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss) });
  for (let i = period + 1; i < candles.length; i++) {
    const d = candles[i].c - candles[i - 1].c;
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    out.push({ time: candles[i].t, value: avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss) });
  }
  return out;
}

export function macd(candles: Candle[], fast = 12, slow = 26, signalP = 9): { macd: LinePoint[]; signal: LinePoint[]; hist: LinePoint[] } {
  const kF = 2 / (fast + 1);
  const kS = 2 / (slow + 1);
  const kSig = 2 / (signalP + 1);
  let emaF: number | null = null;
  let emaS: number | null = null;
  let sig: number | null = null;
  const macdLine: LinePoint[] = [];
  const signal: LinePoint[] = [];
  const hist: LinePoint[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i].c;
    emaF = emaF === null ? c : c * kF + emaF * (1 - kF);
    emaS = emaS === null ? c : c * kS + emaS * (1 - kS);
    if (i >= slow - 1) {
      const m = emaF - emaS;
      macdLine.push({ time: candles[i].t, value: m });
      sig = sig === null ? m : m * kSig + sig * (1 - kSig);
      signal.push({ time: candles[i].t, value: sig });
      hist.push({ time: candles[i].t, value: m - sig });
    }
  }
  return { macd: macdLine, signal, hist };
}
