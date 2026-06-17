import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries, CandlestickSeries, HistogramSeries, LineSeries, createChart,
  type CandlestickData, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp,
} from 'lightweight-charts';
import { api } from '../lib/api';
import { bollinger, ema, macd, rsi, sma } from '../lib/indicators';
import { fmtPrice, fmtSigned, pnlClass } from '../lib/format';
import { useMarket, useSession, useUI } from '../store';
import type { Candle } from '../lib/types';
import Icon from './Icon';

const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d', '1wk'] as const;
type Interval = (typeof INTERVALS)[number];
const INTERVAL_S: Record<Interval, number> = {
  '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '1wk': 604800,
};

// Timeframe presets — the visible window, mirroring the 1D / 1W / 1M / 1Y bar in
// finance apps. Clicking one jumps to exactly that span with "now" pinned to the
// right edge; a deeper history is loaded behind it so you can scroll and zoom back
// freely while the window width is preserved until you wheel/pinch.
interface RangePreset {
  key: string;
  windowSec: number; // visible span
  interval: Interval; // candle granularity fetched (data extends well past the window)
}
const RANGES: RangePreset[] = [
  { key: '15m', windowSec: 15 * 60, interval: '1m' },
  { key: '1H', windowSec: 60 * 60, interval: '1m' },
  { key: '4H', windowSec: 4 * 60 * 60, interval: '1m' },
  { key: '1D', windowSec: 86400, interval: '5m' },
  { key: '1W', windowSec: 7 * 86400, interval: '1h' },
  { key: '1M', windowSec: 30 * 86400, interval: '1d' },
  { key: '3M', windowSec: 90 * 86400, interval: '1d' },
  { key: '1Y', windowSec: 365 * 86400, interval: '1d' },
  { key: '5Y', windowSec: 1825 * 86400, interval: '1wk' },
];

type ChartType = 'candles' | 'line' | 'area';
const ALL_INDICATORS = ['VOL', 'MA20', 'EMA50', 'BB', 'RSI', 'MACD'] as const;
type Indicator = (typeof ALL_INDICATORS)[number];

const C = {
  up: '#B2A608', upBright: '#D9CB22', down: '#B25108', downBright: '#E8741E',
  grid: 'rgba(50,39,28,0.55)', text: '#8A7355', border: '#32271C',
  gold: '#B27B08', cream: '#F5D4BC', oliveSoft: 'rgba(180,175,111,0.8)',
};

// lightweight-charts renders timestamps as UTC; shift so the axis shows local time
const TZ_OFF = -new Date().getTimezoneOffset() * 60;
const lt = (t: number) => (t + TZ_OFF) as UTCTimestamp;

interface Props {
  symbol: string;
  /** compact = hide toolbar labels (small widget) */
  height?: number | string;
}

export default function TradeChart({ symbol }: Props) {
  const meta = useMarket((s) => s.instruments[symbol]);
  const quote = useMarket((s) => (meta ? s.quotes[meta.feedSymbol] : undefined));
  const position = useSession((s) => s.positions.find((p) => p.symbol === symbol));
  const editing = useUI((s) => s.editingLayout);

  const [rangeKey, setRangeKey] = useState('1D');
  const preset = RANGES.find((r) => r.key === rangeKey) ?? RANGES[0];
  const interval = preset.interval;
  const [chartType, setChartType] = useState<ChartType>('candles');
  const [indicators, setIndicators] = useState<Set<Indicator>>(new Set(['VOL']));
  const [showInd, setShowInd] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [legend, setLegend] = useState<{ o: number; h: number; l: number; c: number } | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeries = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | ISeriesApi<'Area'> | null>(null);
  const volSeries = useRef<ISeriesApi<'Histogram'> | null>(null);
  const indSeries = useRef<Record<string, ISeriesApi<'Line'> | ISeriesApi<'Histogram'>>>({});
  const priceLines = useRef<IPriceLine[]>([]);
  const candlesRef = useRef<Candle[]>([]);
  const decimals = meta?.decimals ?? 2;

  // ── build / rebuild chart ──────────────────────────────────────────────────
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let disposed = false;

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { color: 'transparent' },
        textColor: C.text,
        fontFamily: "'Inter Variable', -apple-system, sans-serif",
        fontSize: 11,
        attributionLogo: false,
        panes: { separatorColor: C.border, separatorHoverColor: 'rgba(178,81,8,0.25)', enableResize: true },
      },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      crosshair: {
        mode: 0,
        vertLine: { color: C.cream, width: 1, style: 3, labelBackgroundColor: '#4A3826' },
        horzLine: { color: C.cream, width: 1, style: 3, labelBackgroundColor: '#4A3826' },
      },
      rightPriceScale: { borderColor: C.border },
      timeScale: {
        borderColor: C.border,
        timeVisible: INTERVAL_S[interval] < 86400,
        secondsVisible: false,
        rightOffset: 4,
      },
    });
    chartRef.current = chart;

    // main series
    if (chartType === 'candles') {
      mainSeries.current = chart.addSeries(CandlestickSeries, {
        upColor: C.up, downColor: C.down, borderUpColor: C.upBright, borderDownColor: C.downBright,
        wickUpColor: C.up, wickDownColor: C.down,
        priceFormat: { type: 'price', precision: decimals, minMove: 1 / 10 ** decimals },
      });
    } else if (chartType === 'line') {
      mainSeries.current = chart.addSeries(LineSeries, {
        color: C.cream, lineWidth: 2,
        priceFormat: { type: 'price', precision: decimals, minMove: 1 / 10 ** decimals },
      });
    } else {
      mainSeries.current = chart.addSeries(AreaSeries, {
        lineColor: C.cream, topColor: 'rgba(178,81,8,0.35)', bottomColor: 'rgba(178,81,8,0.02)', lineWidth: 2,
        priceFormat: { type: 'price', precision: decimals, minMove: 1 / 10 ** decimals },
      });
    }

    // panes: 0=price, then volume / rsi / macd in order
    let paneIdx = 0;
    indSeries.current = {};
    if (indicators.has('VOL')) {
      paneIdx++;
      volSeries.current = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '' }, paneIdx);
    } else {
      volSeries.current = null;
    }
    if (indicators.has('MA20'))
      indSeries.current.ma20 = chart.addSeries(LineSeries, { color: C.gold, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    if (indicators.has('EMA50'))
      indSeries.current.ema50 = chart.addSeries(LineSeries, { color: '#AF6E3E', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    if (indicators.has('BB')) {
      indSeries.current.bbU = chart.addSeries(LineSeries, { color: C.oliveSoft, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      indSeries.current.bbM = chart.addSeries(LineSeries, { color: 'rgba(180,157,111,0.6)', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      indSeries.current.bbL = chart.addSeries(LineSeries, { color: C.oliveSoft, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    }
    if (indicators.has('RSI')) {
      paneIdx++;
      const s = chart.addSeries(LineSeries, { color: C.gold, lineWidth: 2 }, paneIdx);
      s.createPriceLine({ price: 70, color: 'rgba(232,116,30,0.5)', lineWidth: 1, lineStyle: 3, axisLabelVisible: false, title: '' });
      s.createPriceLine({ price: 30, color: 'rgba(217,203,34,0.5)', lineWidth: 1, lineStyle: 3, axisLabelVisible: false, title: '' });
      indSeries.current.rsi = s;
    }
    if (indicators.has('MACD')) {
      paneIdx++;
      indSeries.current.macdHist = chart.addSeries(HistogramSeries, { priceFormat: { type: 'price', precision: 4, minMove: 0.0001 } }, paneIdx);
      indSeries.current.macd = chart.addSeries(LineSeries, { color: C.cream, lineWidth: 1 }, paneIdx);
      indSeries.current.macdSig = chart.addSeries(LineSeries, { color: C.gold, lineWidth: 1 }, paneIdx);
    }
    // size sub-panes
    try {
      const panes = chart.panes();
      for (let i = 1; i < panes.length; i++) panes[i].setHeight(i === 1 && indicators.has('VOL') ? 70 : 100);
    } catch { /* pane sizing is cosmetic */ }

    // legend via crosshair
    chart.subscribeCrosshairMove((param) => {
      if (!mainSeries.current) return;
      const d = param.seriesData.get(mainSeries.current) as CandlestickData | { value: number } | undefined;
      if (d && 'open' in d) setLegend({ o: d.open, h: d.high, l: d.low, c: d.close });
      else setLegend(null);
    });

    // load history
    setLoading(true);
    setError(null);
    api
      .get<{ candles: Candle[] }>(`/api/market/history?symbol=${encodeURIComponent(meta?.feedSymbol ?? symbol)}&interval=${interval}`)
      .then(({ candles }) => {
        if (disposed) return;
        candlesRef.current = candles;
        pushData();
        setLoading(false); // the window effect below anchors the view to the preset
      })
      .catch((err) => {
        if (disposed) return;
        setError(err.message ?? 'Failed to load chart data');
        setLoading(false);
      });

    function pushData() {
      const candles = candlesRef.current;
      if (!mainSeries.current) return;
      if (chartType === 'candles') {
        (mainSeries.current as ISeriesApi<'Candlestick'>).setData(
          candles.map((c) => ({ time: lt(c.t), open: c.o, high: c.h, low: c.l, close: c.c }))
        );
      } else {
        (mainSeries.current as ISeriesApi<'Line'>).setData(candles.map((c) => ({ time: lt(c.t), value: c.c })));
      }
      volSeries.current?.setData(
        candles.map((c) => ({
          time: lt(c.t), value: c.v,
          color: c.c >= c.o ? 'rgba(178,166,8,0.45)' : 'rgba(178,81,8,0.5)',
        }))
      );
      recomputeIndicators();
    }

    return () => {
      disposed = true;
      chart.remove();
      chartRef.current = null;
      mainSeries.current = null;
      volSeries.current = null;
      indSeries.current = {};
      priceLines.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, interval, chartType, indicators, decimals, nonce]);

  // ── anchor the visible window to the selected timeframe ────────────────────
  // Pins "now" to the right edge and shows exactly the preset's span. Runs after
  // each (re)load and on every preset change — including switches that share a
  // granularity (1M→3M→1Y), which therefore re-zoom instantly without refetching.
  // Panning/zooming afterwards is left to the user (default scroll + wheel/pinch).
  useEffect(() => {
    if (loading) return;
    const chart = chartRef.current;
    const candles = candlesRef.current;
    if (!chart || candles.length < 2) return;
    const last = candles[candles.length - 1].t;
    // Snap the window start to a real candle and keep at least a few bars in view.
    // setVisibleRange throws "Value is null" when a span lands on <2 candles, which
    // a tight preset (e.g. 15m) can hit near a 1-minute data gap.
    const target = last - preset.windowSec;
    let fromIdx = candles.findIndex((c) => c.t >= target);
    if (fromIdx < 0) fromIdx = 0;
    fromIdx = Math.max(0, Math.min(fromIdx, candles.length - 3));
    try {
      chart.timeScale().setVisibleRange({ from: lt(candles[fromIdx].t), to: lt(last) });
    } catch {
      try { chart.timeScale().fitContent(); } catch { /* ignore */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey, loading]);

  // ── indicator recompute (full set; cheap at these sizes) ───────────────────
  function recomputeIndicators() {
    const candles = candlesRef.current;
    const s = indSeries.current;
    const toLine = (pts: { time: number; value: number }[]) => pts.map((p) => ({ time: lt(p.time), value: p.value }));
    if (s.ma20) (s.ma20 as ISeriesApi<'Line'>).setData(toLine(sma(candles, 20)));
    if (s.ema50) (s.ema50 as ISeriesApi<'Line'>).setData(toLine(ema(candles, 50)));
    if (s.bbU) {
      const bb = bollinger(candles, 20, 2);
      (s.bbU as ISeriesApi<'Line'>).setData(toLine(bb.upper));
      (s.bbM as ISeriesApi<'Line'>).setData(toLine(bb.middle));
      (s.bbL as ISeriesApi<'Line'>).setData(toLine(bb.lower));
    }
    if (s.rsi) (s.rsi as ISeriesApi<'Line'>).setData(toLine(rsi(candles, 14)));
    if (s.macd) {
      const m = macd(candles);
      (s.macd as ISeriesApi<'Line'>).setData(toLine(m.macd));
      (s.macdSig as ISeriesApi<'Line'>).setData(toLine(m.signal));
      (s.macdHist as ISeriesApi<'Histogram'>).setData(
        m.hist.map((p) => ({ time: lt(p.time), value: p.value, color: p.value >= 0 ? 'rgba(178,166,8,0.6)' : 'rgba(178,81,8,0.65)' }))
      );
    }
  }

  // ── live tick → current candle ─────────────────────────────────────────────
  useEffect(() => {
    if (!quote || !mainSeries.current || loading) return;
    const candles = candlesRef.current;
    if (!candles.length) return;
    const last = candles[candles.length - 1];
    const sec = INTERVAL_S[interval];
    const isIntraday = sec < 86400;
    const bucket = isIntraday ? Math.floor(quote.t / sec) * sec : last.t;
    if (bucket < last.t) return; // out-of-order tick

    if (bucket === last.t) {
      last.c = quote.p;
      last.h = Math.max(last.h, quote.p);
      last.l = Math.min(last.l, quote.p);
    } else {
      candles.push({ t: bucket, o: quote.p, h: quote.p, l: quote.p, c: quote.p, v: 0 });
    }
    const cur = candles[candles.length - 1];
    try {
      if (chartType === 'candles') {
        (mainSeries.current as ISeriesApi<'Candlestick'>).update({
          time: lt(cur.t), open: cur.o, high: cur.h, low: cur.l, close: cur.c,
        });
      } else {
        (mainSeries.current as ISeriesApi<'Line'>).update({ time: lt(cur.t), value: cur.c });
      }
      volSeries.current?.update({
        time: lt(cur.t), value: cur.v, color: cur.c >= cur.o ? 'rgba(178,166,8,0.45)' : 'rgba(178,81,8,0.5)',
      });
      recomputeIndicators();
    } catch { /* series may be mid-rebuild */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.p, quote?.t, loading]);

  // ── position overlay lines ─────────────────────────────────────────────────
  useEffect(() => {
    const series = mainSeries.current;
    if (!series || loading) return;
    for (const l of priceLines.current) {
      try { series.removePriceLine(l); } catch { /* already gone */ }
    }
    priceLines.current = [];
    const mk = (price: number, color: string, title: string, style = 2) =>
      priceLines.current.push(series.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }));
    if (position) {
      mk(position.entry_price, position.side === 'long' ? C.upBright : C.downBright, `ENTRY ${position.side.toUpperCase()} ×${position.qty}`);
      if (position.tp_price) mk(position.tp_price, C.upBright, 'TP', 3);
      if (position.sl_price) mk(position.sl_price, C.downBright, 'SL', 3);
    }
    if (quote?.lu != null) mk(quote.lu, '#E8741E', 'LIMIT ▲', 4);
    if (quote?.ld != null) mk(quote.ld, '#E8741E', 'LIMIT ▼', 4);
  }, [position?.entry_price, position?.tp_price, position?.sl_price, position?.qty, quote?.lu, quote?.ld, loading, symbol, interval, chartType, indicators]);

  const chg = quote ? quote.cp : null;
  const lastC = legend ?? (candlesRef.current.length ? { ...candlesRef.current[candlesRef.current.length - 1] } : null);
  const lastOHLC = lastC && 'o' in lastC ? (lastC as Candle) : null;
  const legendOHLC = legend ?? (lastOHLC ? { o: lastOHLC.o, h: lastOHLC.h, l: lastOHLC.l, c: lastOHLC.c } : null);

  const indLabel = useMemo(() => {
    const on = ALL_INDICATORS.filter((i) => indicators.has(i));
    return on.length ? on.join(' · ') : 'Indicators';
  }, [indicators]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* toolbar */}
      <div className="row" style={{ padding: '6px 10px', borderBottom: '1px solid var(--border)', gap: 10, flexWrap: 'wrap' }}>
        <div className="row" style={{ gap: 2 }}>
          {RANGES.map((r) => (
            <button
              key={r.key}
              className="btn ghost xs"
              style={rangeKey === r.key ? { color: 'var(--copper-50)', background: 'rgba(178,81,8,0.18)' } : undefined}
              onClick={() => setRangeKey(r.key)}
              title={`Show the last ${r.key}`}
            >
              {r.key}
            </button>
          ))}
        </div>
        <span style={{ width: 1, height: 16, background: 'var(--border-strong)' }} />
        <div className="row" style={{ gap: 2 }}>
          {(['candles', 'line', 'area'] as ChartType[]).map((t) => (
            <button
              key={t}
              className="btn ghost xs"
              style={chartType === t ? { color: 'var(--copper-50)', background: 'rgba(178,81,8,0.18)' } : undefined}
              onClick={() => setChartType(t)}
              title={t}
            >
              <Icon name={t === 'candles' ? 'candles' : t === 'line' ? 'lineChart' : 'areaChart'} size={11} /> {t}
            </button>
          ))}
        </div>
        <span style={{ width: 1, height: 16, background: 'var(--border-strong)' }} />
        <div style={{ position: 'relative' }}>
          <button className="btn ghost xs" onClick={() => setShowInd((v) => !v)}>
            ƒ {indLabel} ▾
          </button>
          {showInd && (
            <div
              style={{
                position: 'absolute', top: '110%', left: 0, zIndex: 50, background: 'var(--bg-elev)',
                border: '1px solid var(--border-strong)', borderRadius: 8, padding: 8, width: 190, boxShadow: 'var(--shadow)',
              }}
            >
              {ALL_INDICATORS.map((ind) => (
                <label key={ind} className="row" style={{ padding: '5px 6px', cursor: 'pointer', borderRadius: 6, fontSize: 12.5 }}>
                  <input
                    type="checkbox"
                    checked={indicators.has(ind)}
                    onChange={() => {
                      const next = new Set(indicators);
                      if (next.has(ind)) next.delete(ind);
                      else next.add(ind);
                      setIndicators(next);
                    }}
                  />
                  <span>
                    {ind === 'VOL' ? 'Volume' : ind === 'MA20' ? 'SMA (20)' : ind === 'EMA50' ? 'EMA (50)' : ind === 'BB' ? 'Bollinger (20, 2)' : ind === 'RSI' ? 'RSI (14)' : 'MACD (12, 26, 9)'}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="grow" />
        {quote && (
          <div className="row num" style={{ gap: 8, fontSize: 12.5 }}>
            <strong style={{ fontSize: 14 }}>{fmtPrice(quote.p, decimals)}</strong>
            <span className={pnlClass(chg)}>{fmtSigned(chg, 2, '%')}</span>
            {quote.st === 1 && <span className="tag neutral">stale</span>}
          </div>
        )}
      </div>

      {/* OHLC legend */}
      <div className="num" style={{ padding: '4px 10px', fontSize: 11.5, color: 'var(--text-2)', display: 'flex', gap: 12, borderBottom: '1px solid var(--border)' }}>
        {meta && (
          <strong style={{ color: 'var(--text)' }}>
            {meta.name} <span className="muted">({meta.contractName ?? `${symbol} · USD/${meta.unit}`})</span>
          </strong>
        )}
        {legendOHLC && (
          <>
            <span>O <span style={{ color: 'var(--text)' }}>{fmtPrice(legendOHLC.o, decimals)}</span></span>
            <span>H <span className="pos">{fmtPrice(legendOHLC.h, decimals)}</span></span>
            <span>L <span className="neg">{fmtPrice(legendOHLC.l, decimals)}</span></span>
            <span>C <span style={{ color: 'var(--text)' }}>{fmtPrice(legendOHLC.c, decimals)}</span></span>
          </>
        )}
      </div>

      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <div ref={wrapRef} style={{ position: 'absolute', inset: 0 }} onClick={() => showInd && setShowInd(false)} />
        {loading && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(18,14,11,0.4)' }}>
            <span className="spin" />
          </div>
        )}
        {error && !loading && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
            <div style={{ textAlign: 'center' }}>
              <div className="neg" style={{ marginBottom: 8 }}>{error}</div>
              <button className="btn sm" onClick={() => setNonce((n) => n + 1)}>Retry</button>
            </div>
          </div>
        )}
        {editing && <div style={{ position: 'absolute', inset: 0, zIndex: 10, cursor: 'grab' }} />}
      </div>
    </div>
  );
}
