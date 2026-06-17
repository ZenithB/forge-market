// Minimal direct Yahoo Finance client.
// Uses only crumb-free endpoints: v7 spark (batched live quotes + intraday series)
// and v8 chart (OHLC history). Both are the same feeds finance.yahoo.com itself uses.

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
let hostIdx = 0;

export class RateLimitError extends Error {
  constructor() {
    super('Yahoo rate limit (429)');
  }
}

async function yget(pathAndQuery: string): Promise<any> {
  const host = HOSTS[hostIdx % HOSTS.length];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(host + pathAndQuery, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (res.status === 429) {
      hostIdx++; // try the other edge next time
      throw new RateLimitError();
    }
    if (!res.ok) throw new Error(`Yahoo HTTP ${res.status} for ${pathAndQuery.slice(0, 80)}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export interface SparkResult {
  symbol: string;
  price: number | null;
  prevClose: number | null;
  time: number | null; // unix seconds
  closes: number[]; // intraday series (nulls removed)
  closeTimes: number[];
}

/** Batched live quotes + today's intraday closes for many symbols in ONE request. */
export async function fetchSpark(symbols: string[], interval = '5m', range = '1d'): Promise<SparkResult[]> {
  const q = encodeURIComponent(symbols.join(','));
  const json = await yget(`/v7/finance/spark?symbols=${q}&range=${range}&interval=${interval}&includePrePost=false`);
  const results: SparkResult[] = [];
  for (const r of json?.spark?.result ?? []) {
    const resp = r?.response?.[0];
    const meta = resp?.meta ?? {};
    const ts: number[] = resp?.timestamp ?? [];
    const rawCloses: (number | null)[] = resp?.indicators?.quote?.[0]?.close ?? [];
    const closes: number[] = [];
    const closeTimes: number[] = [];
    for (let i = 0; i < rawCloses.length; i++) {
      const c = rawCloses[i];
      if (c != null && Number.isFinite(c)) {
        closes.push(c);
        closeTimes.push(ts[i]);
      }
    }
    results.push({
      symbol: r.symbol,
      price: meta.regularMarketPrice ?? (closes.length ? closes[closes.length - 1] : null),
      prevClose: meta.chartPreviousClose ?? meta.previousClose ?? null,
      time: meta.regularMarketTime ?? (closeTimes.length ? closeTimes[closeTimes.length - 1] : null),
      closes,
      closeTimes,
    });
  }
  return results;
}

export interface ChartMeta {
  symbol: string;
  price: number | null;
  prevClose: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  shortName: string | null;
  time: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
}

export interface RawCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/** OHLC history via v8 chart. interval: 1m|5m|15m|60m|1d|1wk, range: 1d|5d|1mo|3mo|6mo|1y|2y|5y|10y|max */
export async function fetchChart(
  symbol: string,
  interval: string,
  range: string
): Promise<{ meta: ChartMeta; candles: RawCandle[] }> {
  const json = await yget(
    `/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false&events=`
  );
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error(`Yahoo chart: empty result for ${symbol}`);
  const m = result.meta ?? {};
  const meta: ChartMeta = {
    symbol,
    price: m.regularMarketPrice ?? null,
    prevClose: m.chartPreviousClose ?? m.previousClose ?? null,
    dayHigh: m.regularMarketDayHigh ?? null,
    dayLow: m.regularMarketDayLow ?? null,
    volume: m.regularMarketVolume ?? null,
    shortName: m.shortName ?? null,
    time: m.regularMarketTime ?? null,
    fiftyTwoWeekHigh: m.fiftyTwoWeekHigh ?? null,
    fiftyTwoWeekLow: m.fiftyTwoWeekLow ?? null,
  };
  const ts: number[] = result.timestamp ?? [];
  const q = result.indicators?.quote?.[0] ?? {};
  const candles: RawCandle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (o == null || h == null || l == null || c == null) continue;
    candles.push({ t: ts[i], o, h, l, c, v: q.volume?.[i] ?? 0 });
  }
  return { meta, candles };
}
