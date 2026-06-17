import { EventEmitter } from 'node:events';
import { FEED_SYMBOLS, STANDARD_BY_FEED } from './instruments.js';
import { fetchSpark, fetchChart, RateLimitError, type ChartMeta } from './yahoo.js';
import { fetchCnbcQuotes, fetchCnbcBars } from './cnbc.js';
import { ALWAYS_OPEN } from './hours.js';
import { getSettings } from '../db.js';
import type { Candle, ContractInfo, Quote } from '../types.js';

const STALE_AFTER_S = 45 * 60; // no trade for 45 min → market likely closed/halted
const YAHOO_COOLDOWN_MS = 5 * 60_000; // after a 429/failure, leave Yahoo alone for a while
const ACCUM_CAP = 2 * 24 * 60; // keep up to ~2 days of 1-minute candles per symbol

interface ProviderHealth {
  ok: boolean;
  lastOkAt: number | null;
  lastError: string | null;
}

interface FeedStatus {
  running: boolean;
  source: 'yahoo' | 'cnbc' | null;
  lastPollAt: number | null;
  lastOkAt: number | null;
  lastError: string | null;
  consecutiveErrors: number;
  backoffMs: number;
  polls: number;
  symbolCount: number;
  yahoo: ProviderHealth & { cooldownUntil: number };
  cnbc: ProviderHealth;
}

/**
 * Live market data feed with provider failover:
 *   1. Yahoo spark — one batched request for every commodity (price + intraday series)
 *   2. CNBC restQuote — one batched request (price + day hi/lo/volume)
 * Whatever source is live, every accepted tick also builds server-side 1-minute
 * candles per symbol, so intraday charts/sparklines survive upstream outages.
 */
class Feed extends EventEmitter {
  quotes = new Map<string, Quote>();
  private extras = new Map<string, ChartMeta>();
  private accum = new Map<string, Candle[]>(); // self-built 1m candles
  contracts = new Map<string, ContractInfo>(); // front-month name/expiry per feed symbol
  private contractsRefreshedAt = 0;
  private rrIndex = 0;
  private timer: NodeJS.Timeout | null = null;
  private historyCache = new Map<string, { at: number; candles: Candle[]; source: string }>();
  status: FeedStatus = {
    running: false,
    source: null,
    lastPollAt: null,
    lastOkAt: null,
    lastError: null,
    consecutiveErrors: 0,
    backoffMs: 0,
    polls: 0,
    symbolCount: FEED_SYMBOLS.length,
    yahoo: { ok: false, lastOkAt: null, lastError: null, cooldownUntil: 0 },
    cnbc: { ok: false, lastOkAt: null, lastError: null },
  };

  start() {
    if (this.status.running) return;
    this.status.running = true;
    void this.loop();
    console.log('[feed] started (providers: yahoo → cnbc failover)');
  }

  stop() {
    this.status.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  private async loop() {
    while (this.status.running) {
      const settings = getSettings();
      await this.pollOnce();
      const delay = this.status.backoffMs > 0 ? this.status.backoffMs : settings.pollMs;
      await new Promise((r) => (this.timer = setTimeout(r, delay)));
    }
  }

  private yahooAvailable() {
    return Date.now() >= this.status.yahoo.cooldownUntil;
  }

  private benchYahoo(err: unknown) {
    this.status.yahoo.ok = false;
    this.status.yahoo.lastError = err instanceof RateLimitError ? '429 rate limited' : String((err as any)?.message ?? err);
    this.status.yahoo.cooldownUntil = Date.now() + YAHOO_COOLDOWN_MS;
  }

  private async pollOnce() {
    const nowS = Math.floor(Date.now() / 1000);
    this.status.lastPollAt = nowS;
    this.status.polls++;
    const changed: Quote[] = [];

    let polled = false;
    // ── primary: Yahoo spark ─────────────────────────────────────────────────
    if (this.yahooAvailable()) {
      try {
        await this.pollYahoo(changed, nowS);
        polled = true;
        this.status.source = 'yahoo';
        this.status.yahoo.ok = true;
        this.status.yahoo.lastOkAt = nowS;
        this.status.yahoo.lastError = null;
      } catch (err) {
        this.benchYahoo(err);
        console.warn(`[feed] yahoo failed: ${this.status.yahoo.lastError} — benching ${YAHOO_COOLDOWN_MS / 1000}s, trying CNBC`);
      }
    }
    // ── fallback: CNBC ───────────────────────────────────────────────────────
    if (!polled) {
      try {
        await this.pollCnbc(changed, nowS);
        polled = true;
        this.status.source = 'cnbc';
        this.status.cnbc.ok = true;
        this.status.cnbc.lastOkAt = nowS;
        this.status.cnbc.lastError = null;
      } catch (err) {
        this.status.cnbc.ok = false;
        this.status.cnbc.lastError = String((err as any)?.message ?? err);
      }
    }

    if (polled) {
      this.status.lastOkAt = nowS;
      this.status.lastError = null;
      this.status.consecutiveErrors = 0;
      this.status.backoffMs = 0;
      if (changed.length) this.emit('ticks', changed);
    } else {
      this.status.consecutiveErrors++;
      this.status.lastError = `yahoo: ${this.status.yahoo.lastError} | cnbc: ${this.status.cnbc.lastError}`;
      const base = getSettings().pollMs;
      this.status.backoffMs = Math.min(base * 2 ** Math.min(this.status.consecutiveErrors, 5), 60_000) + Math.floor(Math.random() * 1000);
      if (this.status.consecutiveErrors % 5 === 1)
        console.warn(`[feed] all providers failed (${this.status.consecutiveErrors}x): ${this.status.lastError}`);
    }
  }

  private async pollYahoo(changed: Quote[], nowS: number) {
    const sparks = await fetchSpark(FEED_SYMBOLS);
    const covered = new Set<string>();

    for (const sp of sparks) {
      const meta = STANDARD_BY_FEED.get(sp.symbol);
      if (!meta || sp.price == null) continue;
      covered.add(sp.symbol);
      const mult = meta.mult;
      const prev = this.quotes.get(sp.symbol);
      const extras = this.extras.get(sp.symbol);

      const price = sp.price * mult;
      const prevClose = (sp.prevClose ?? sp.price) * mult;
      const time = sp.time ?? nowS;

      // sparkline from real intraday series (downsample ≤80 pts)
      const closes = sp.closes.map((c) => c * mult);
      const times = sp.closeTimes;
      const step = Math.max(1, Math.ceil(closes.length / 80));
      const spark: number[] = [];
      const sparkTimes: number[] = [];
      for (let i = 0; i < closes.length; i += step) {
        spark.push(closes[i]);
        sparkTimes.push(times[i]);
      }
      if (closes.length && spark[spark.length - 1] !== closes[closes.length - 1]) {
        spark.push(closes[closes.length - 1]);
        sparkTimes.push(times[times.length - 1]);
      }

      const sessionHigh = closes.length ? Math.max(...closes) : null;
      const sessionLow = closes.length ? Math.min(...closes) : null;
      const exHigh = extras?.dayHigh != null ? extras.dayHigh * mult : null;
      const exLow = extras?.dayLow != null ? extras.dayLow * mult : null;
      const hi = Math.max(exHigh ?? -Infinity, sessionHigh ?? -Infinity, price);
      const lo = Math.min(exLow ?? Infinity, sessionLow ?? Infinity, price);

      const q: Quote = {
        symbol: sp.symbol,
        price,
        prevClose,
        changePct: prevClose ? ((price - prevClose) / prevClose) * 100 : 0,
        dayHigh: Number.isFinite(hi) ? hi : null,
        dayLow: Number.isFinite(lo) ? lo : null,
        volume: extras?.volume ?? null,
        time,
        stale: !ALWAYS_OPEN && nowS - time > STALE_AFTER_S,
        limitUp: null,
        limitDown: null,
        spark,
        sparkTimes,
      };
      this.accept(q, prev, changed);
    }

    // per-symbol backfill: some instruments (Gasoil, Iron Ore, Milk…) aren't on
    // Yahoo — fetch just the ones Yahoo didn't cover from CNBC so they never go stale.
    const backfill = FEED_SYMBOLS.filter((s) => !covered.has(s));
    if (backfill.length) {
      try {
        this.applyCnbcQuotes(await fetchCnbcQuotes(backfill), changed, nowS);
      } catch { /* best-effort */ }
    }

    // contract metadata (front month / expiry) comes from CNBC; refresh hourly
    if (Date.now() - this.contractsRefreshedAt > 3600_000) {
      this.contractsRefreshedAt = Date.now();
      fetchCnbcQuotes(FEED_SYMBOLS)
        .then((qs) => {
          for (const cq of qs) this.contracts.set(cq.symbol, { contractName: cq.contractName, expiry: cq.expiry });
        })
        .catch(() => undefined);
    }

    // enrich one symbol per cycle with chart meta (volume, exchange hi/lo)
    if (FEED_SYMBOLS.length > 0) {
      const sym = FEED_SYMBOLS[this.rrIndex % FEED_SYMBOLS.length];
      this.rrIndex++;
      try {
        const { meta } = await fetchChart(sym, '5m', '1d');
        this.extras.set(sym, meta);
      } catch { /* enrichment is best-effort */ }
    }
  }

  private async pollCnbc(changed: Quote[], nowS: number) {
    const quotes = await fetchCnbcQuotes(FEED_SYMBOLS);
    this.contractsRefreshedAt = Date.now();
    this.applyCnbcQuotes(quotes, changed, nowS);
  }

  private applyCnbcQuotes(quotes: Awaited<ReturnType<typeof fetchCnbcQuotes>>, changed: Quote[], nowS: number) {
    for (const cq of quotes) {
      const meta = STANDARD_BY_FEED.get(cq.symbol);
      if (!meta) continue;
      this.contracts.set(cq.symbol, { contractName: cq.contractName, expiry: cq.expiry });
      const mult = meta.mult;
      const prev = this.quotes.get(cq.symbol);
      const price = cq.price * mult;
      const prevClose = (cq.prevClose ?? cq.price) * mult;

      // sparkline from accumulated candles when Yahoo's series is unavailable
      const acc = this.accum.get(cq.symbol) ?? [];
      const keepSpark = prev && prev.spark.length > 1 && prev.sparkTimes.length > 1;
      const accSpark = acc.slice(-80);

      const q: Quote = {
        symbol: cq.symbol,
        price,
        prevClose,
        changePct: prevClose ? ((price - prevClose) / prevClose) * 100 : 0,
        dayHigh: cq.dayHigh != null ? Math.max(cq.dayHigh * mult, price) : price,
        dayLow: cq.dayLow != null ? Math.min(cq.dayLow * mult, price) : price,
        volume: cq.volume,
        time: cq.time,
        stale: !ALWAYS_OPEN && nowS - cq.time > STALE_AFTER_S,
        limitUp: null,
        limitDown: null,
        spark: keepSpark ? prev.spark : accSpark.map((c) => c.c),
        sparkTimes: keepSpark ? prev.sparkTimes : accSpark.map((c) => c.t),
      };
      this.accept(q, prev, changed);
    }
  }

  /** Store quote, build 1-minute accumulation candles, track changes. */
  private accept(q: Quote, prev: Quote | undefined, changed: Quote[]) {
    const lim = STANDARD_BY_FEED.get(q.symbol)?.dailyLimit;
    if (lim != null && q.prevClose > 0) {
      q.limitUp = q.prevClose + lim;
      q.limitDown = Math.max(q.prevClose - lim, 0);
    }
    this.quotes.set(q.symbol, q);
    if (!prev || prev.price !== q.price || prev.time !== q.time) {
      changed.push(q);
      // accumulate into our own 1m candles (history resilience)
      const bucket = Math.floor(q.time / 60) * 60;
      let arr = this.accum.get(q.symbol);
      if (!arr) {
        arr = [];
        this.accum.set(q.symbol, arr);
      }
      const last = arr[arr.length - 1];
      if (last && last.t === bucket) {
        last.c = q.price;
        last.h = Math.max(last.h, q.price);
        last.l = Math.min(last.l, q.price);
      } else if (!last || bucket > last.t) {
        arr.push({ t: bucket, o: q.price, h: q.price, l: q.price, c: q.price, v: 0 });
        if (arr.length > ACCUM_CAP) arr.splice(0, arr.length - ACCUM_CAP);
      }
    }
  }

  /** OHLC history, normalized USD, cached, with provider failover. */
  async history(symbol: string, interval: string): Promise<{ candles: Candle[]; source: string }> {
    const meta = STANDARD_BY_FEED.get(symbol);
    if (!meta) throw new Error('Unknown symbol');

    const plans: Record<string, { yi: string; range: string; ttl: number; agg?: number; cnbc: '1D' | '5D' | '3M' | '5Y'; cnbcAgg?: number }> = {
      '1m': { yi: '1m', range: '1d', ttl: 30, cnbc: '1D' },
      '5m': { yi: '5m', range: '5d', ttl: 60, cnbc: '5D' },
      '15m': { yi: '15m', range: '1mo', ttl: 120, cnbc: '5D', cnbcAgg: 900 },
      '1h': { yi: '60m', range: '3mo', ttl: 300, cnbc: '5D', cnbcAgg: 3600 },
      '4h': { yi: '60m', range: '1y', ttl: 600, agg: 4 * 3600, cnbc: '5D', cnbcAgg: 4 * 3600 },
      '1d': { yi: '1d', range: '2y', ttl: 1800, cnbc: '3M' },
      '1wk': { yi: '1wk', range: '10y', ttl: 3600, cnbc: '5Y' },
    };
    const plan = plans[interval];
    if (!plan) throw new Error('Unsupported interval');

    const key = `${symbol}|${interval}`;
    const cached = this.historyCache.get(key);
    const nowMs = Date.now();
    if (cached && nowMs - cached.at < plan.ttl * 1000) return { candles: cached.candles, source: cached.source };

    // 1) Yahoo
    if (this.yahooAvailable()) {
      try {
        const { candles: raw } = await fetchChart(symbol, plan.yi, plan.range);
        let candles = sanitizeCandles(raw.map((r) => ({
          t: r.t, o: r.o * meta.mult, h: r.h * meta.mult, l: r.l * meta.mult, c: r.c * meta.mult, v: r.v,
        })));
        if (plan.agg) candles = aggregate(candles, plan.agg);
        this.historyCache.set(key, { at: nowMs, candles, source: 'yahoo' });
        return { candles, source: 'yahoo' };
      } catch (err) {
        this.benchYahoo(err);
      }
    }
    // 2) CNBC
    try {
      const raw = await fetchCnbcBars(symbol, plan.cnbc);
      let candles = sanitizeCandles(raw.map((r) => ({
        t: r.t, o: r.o * meta.mult, h: r.h * meta.mult, l: r.l * meta.mult, c: r.c * meta.mult, v: r.v,
      })));
      if (plan.cnbcAgg) candles = aggregate(candles, plan.cnbcAgg);
      this.historyCache.set(key, { at: nowMs, candles, source: 'cnbc' });
      return { candles, source: 'cnbc' };
    } catch (err) {
      if (cached) return { candles: cached.candles, source: cached.source }; // stale beats nothing
      // 3) self-accumulated candles
      const acc = this.accum.get(symbol);
      if (acc && acc.length > 1) {
        const sec: Record<string, number> = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '1wk': 604800 };
        const candles = sec[interval] > 60 ? aggregate(acc, sec[interval]) : [...acc];
        return { candles, source: 'live-accumulated' };
      }
      throw err;
    }
  }
}

/** Aggregate fine candles into fixed-width buckets (epoch-aligned). */
/**
 * Repair upstream bad data: providers (esp. CNBC ts-api) emit sentinel values for
 * missing OHLC fields — `-9999401`, `-99994.01`, or `0`. A single bad `low`
 * wrecks a chart's price scale and corrupts indicators. Commodity prices are
 * always positive, so any non-positive component is invalid: we collapse it onto
 * the candle's good price (usually the close) and drop candles with no good value.
 */
function sanitizeCandles(candles: Candle[]): Candle[] {
  const out: Candle[] = [];
  const ok = (v: number) => Number.isFinite(v) && v > 0;
  for (const k of candles) {
    const ref = ok(k.c) ? k.c : ok(k.o) ? k.o : ok(k.h) ? k.h : ok(k.l) ? k.l : null;
    if (ref === null) continue; // nothing usable — drop the bar
    const o = ok(k.o) ? k.o : ref;
    const c = ok(k.c) ? k.c : ref;
    let h = ok(k.h) ? k.h : Math.max(o, c);
    let l = ok(k.l) ? k.l : Math.min(o, c);
    h = Math.max(h, o, c);
    l = Math.min(l, o, c);
    out.push({ t: k.t, o, h, l, c, v: Number.isFinite(k.v) && k.v > 0 ? k.v : 0 });
  }
  return out;
}

function aggregate(candles: Candle[], bucketS: number): Candle[] {
  const out: Candle[] = [];
  let cur: Candle | null = null;
  for (const c of candles) {
    const bucket = Math.floor(c.t / bucketS) * bucketS;
    if (!cur || cur.t !== bucket) {
      if (cur) out.push(cur);
      cur = { t: bucket, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v };
    } else {
      cur.h = Math.max(cur.h, c.h);
      cur.l = Math.min(cur.l, c.l);
      cur.c = c.c;
      cur.v += c.v;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export const feed = new Feed();
