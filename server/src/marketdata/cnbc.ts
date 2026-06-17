// CNBC public quote + time-series client — fallback provider.
// restQuote: batched live quotes for futures (front month, "@GC.1" style).
// ts-api: OHLCV bars (1D→1m bars, 5D→5m, 3M→1d, 5Y→1wk).

import type { RawCandle } from './yahoo.js';

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** our Yahoo-style symbol → CNBC front-month symbol */
export const CNBC_MAP: Record<string, string> = {
  'GC=F': '@GC.1', 'SI=F': '@SI.1', 'HG=F': '@HG.1', 'PL=F': '@PL.1', 'PA=F': '@PA.1',
  'CL=F': '@CL.1', 'BZ=F': '@LCO.1', 'NG=F': '@NG.1', 'RB=F': '@RB.1', 'HO=F': '@HO.1',
  'ZC=F': '@C.1', 'ZW=F': '@W.1', 'KE=F': '@KW.1', 'ZS=F': '@S.1', 'ZM=F': '@SM.1',
  'ZL=F': '@BO.1', 'ZO=F': '@O.1',
  'KC=F': '@KC.1', 'SB=F': '@SB.1', 'CC=F': '@CC.1', 'CT=F': '@CT.1', 'OJ=F': '@OJ.1', 'LBR=F': '@LBR.1',
  'LE=F': '@LC.1', 'GF=F': '@FC.1', 'HE=F': '@LH.1',
  // expanded universe (June 2026)
  'HRC=F': '@HRC.1', 'TIO=F': '@TIO.1', 'GAS=F': '@GAS.1', 'ZR=F': '@RR.1', 'DC=F': '@DA.1',
  // base metals + battery metals (LME / CME, USD)
  'AL=F': '@AL.1', 'LZN=F': '@LZN.1', 'LNI=F': '@NI.1', 'LSN=F': '@LSN.1', 'LTH=F': '@LTH.1',
};
const REVERSE_MAP = Object.fromEntries(Object.entries(CNBC_MAP).map(([k, v]) => [v, k]));

async function cget(url: string): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`CNBC HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const num = (s: unknown): number | null => {
  if (s == null) return null;
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  const str = String(s).replace(/[,%+\s]/g, '');
  if (!str || str === 'UNCH' || str === '-') return null;
  const n = parseFloat(str);
  return Number.isFinite(n) ? n : null;
};

export interface CnbcQuote {
  symbol: string; // OUR symbol (Yahoo-style)
  price: number;
  prevClose: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  time: number; // unix seconds
  contractName: string | null; // e.g. "Gold COMEX (Aug'26)"
  expiry: string | null; // YYYY-MM-DD
}

export async function fetchCnbcQuotes(ourSymbols: string[]): Promise<CnbcQuote[]> {
  const cnbcSyms = ourSymbols.map((s) => CNBC_MAP[s]).filter(Boolean);
  const url = `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(
    cnbcSyms.join('|')
  )}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`;
  const json = await cget(url);
  let arr = json?.FormattedQuoteResult?.FormattedQuote ?? [];
  if (!Array.isArray(arr)) arr = [arr];
  const out: CnbcQuote[] = [];
  for (const q of arr) {
    if (q?.code !== 0 && q?.code !== '0') continue;
    const our = REVERSE_MAP[q.symbol];
    const price = num(q.last);
    if (!our || price == null) continue;
    const t = q.last_time ? Math.floor(Date.parse(q.last_time) / 1000) : null;
    // zero means "no trade yet this session" for hi/lo/prevClose — never a real price
    const pos = (n: number | null) => (n != null && n > 0 ? n : null);
    out.push({
      symbol: our,
      price,
      prevClose: pos(num(q.previous_day_closing)),
      dayHigh: pos(num(q.high)),
      dayLow: pos(num(q.low)),
      volume: num(q.volume),
      time: t && Number.isFinite(t) ? t : Math.floor(Date.now() / 1000),
      contractName: typeof q.name === 'string' ? q.name : null,
      expiry: typeof q.expiration_date === 'string' ? q.expiration_date : null,
    });
  }
  if (out.length === 0) throw new Error('CNBC returned no quotes');
  return out;
}

/** OHLC bars. rangeKey: 1D (1m bars) | 5D (5m) | 3M (1d) | 5Y (1wk) */
export async function fetchCnbcBars(ourSymbol: string, rangeKey: '1D' | '5D' | '3M' | '5Y'): Promise<RawCandle[]> {
  const sym = CNBC_MAP[ourSymbol];
  if (!sym) throw new Error('No CNBC mapping for symbol');
  const json = await cget(`https://ts-api.cnbc.com/harmony/app/charts/${rangeKey}.json?symbol=${encodeURIComponent(sym)}`);
  const bars = json?.barData?.priceBars ?? [];
  const out: RawCandle[] = [];
  for (const b of bars) {
    const o = num(b.open), h = num(b.high), l = num(b.low), c = num(b.close);
    const t = b.tradeTimeinMills ? Math.floor(Number(b.tradeTimeinMills) / 1000) : null;
    if (o == null || h == null || l == null || c == null || !t) continue;
    out.push({ t, o, h, l, c, v: Number(b.volume) || 0 });
  }
  if (out.length === 0) throw new Error('CNBC returned no bars');
  return out;
}
