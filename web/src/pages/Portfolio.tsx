import { useEffect, useRef, useState } from 'react';
import { AreaSeries, createChart, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { api } from '../lib/api';
import { fmtMoney, fmtSignedMoney, pnlClass } from '../lib/format';
import { useSession } from '../store';
import { useLivePortfolio } from '../components/PortfolioSummary';
import PositionsPanel from '../components/PositionsPanel';
import type { TraderStats } from '../lib/types';

export default function Portfolio() {
  const live = useLivePortfolio();
  const fills = useSession((s) => s.fills);

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '20px 16px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={{ fontSize: 19 }}>Portfolio</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 10 }}>
        <div className="card-stat"><div className="k">Equity</div><div className="v num">{fmtMoney(live?.equity)}</div></div>
        <div className="card-stat"><div className="k">Cash</div><div className="v num">{fmtMoney(live?.cash)}</div></div>
        <div className="card-stat"><div className="k">Initial margin req.</div><div className="v num">{fmtMoney(live?.initialReq)}</div></div>
        <div className="card-stat"><div className="k">Maintenance req.</div><div className="v num">{fmtMoney(live?.maintReq)}</div></div>
        <div className="card-stat">
          <div className="k">Free margin</div>
          <div className={`v num ${live && live.freeMargin < 0 ? 'neg' : ''}`}>{fmtMoney(live?.freeMargin)}</div>
        </div>
        <div className="card-stat">
          <div className="k">Unrealized P&L</div>
          <div className={`v num ${pnlClass(live?.unrealizedPnl)}`}>{fmtSignedMoney(live?.unrealizedPnl)}</div>
        </div>
      </div>

      <EquityCurve liveEquity={live?.equity ?? null} />
      <StatsPanel fillCount={fills.length} />

      <div className="panel" style={{ minHeight: 320 }}>
        <div className="panel-head">Activity</div>
        <div className="panel-body">
          <PositionsPanel />
        </div>
      </div>
    </div>
  );
}

function StatsPanel({ fillCount }: { fillCount: number }) {
  const [stats, setStats] = useState<TraderStats | null>(null);
  useEffect(() => {
    api.get<{ stats: TraderStats }>('/api/portfolio/stats').then((r) => setStats(r.stats)).catch(() => undefined);
  }, [fillCount]);
  if (!stats) return null;

  const pct = (n: number | null) => (n == null ? '—' : `${(n * 100).toFixed(0)}%`);
  const pf = stats.profitFactor == null ? '—' : stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2);

  return (
    <div className="panel">
      <div className="panel-head">Trader stats <span className="muted" style={{ textTransform: 'none', letterSpacing: 0 }}>(closed trades, net of fees)</span></div>
      <div className="panel-body" style={{ padding: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginBottom: stats.bySymbol.length ? 14 : 0 }}>
          <Stat k="Closed trades" v={String(stats.closedTrades)} />
          <Stat k="Win rate" v={pct(stats.winRate)} cls={stats.winRate != null ? (stats.winRate >= 0.5 ? 'pos' : 'neg') : undefined} />
          <Stat k="Profit factor" v={pf} />
          <Stat k="Avg win" v={stats.avgWin != null ? fmtMoney(stats.avgWin) : '—'} cls="pos" />
          <Stat k="Avg loss" v={stats.avgLoss != null ? fmtMoney(stats.avgLoss) : '—'} cls="neg" />
          <Stat k="Best / worst" v={stats.closedTrades ? `${fmtMoney(stats.biggestWin, 0)} / ${fmtMoney(stats.biggestLoss, 0)}` : '—'} />
          <Stat k="Max drawdown" v={stats.maxDrawdownPct != null ? `${stats.maxDrawdownPct.toFixed(1)}%` : '—'} />
          <Stat k="Fees paid (all)" v={fmtMoney(stats.totalFees)} />
        </div>
        {stats.bySymbol.length > 0 && (
          <table className="tbl">
            <thead>
              <tr><th>Product</th><th className="r">Closed trades</th><th className="r">Net P&L</th></tr>
            </thead>
            <tbody>
              {stats.bySymbol.map((b) => (
                <tr key={b.symbol}>
                  <td><strong>{b.name}</strong> <span className="muted">{b.symbol}</span></td>
                  <td className="r num">{b.trades}</td>
                  <td className={`r num ${pnlClass(b.pnl)}`} style={{ fontWeight: 650 }}>{fmtSignedMoney(b.pnl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Stat({ k, v, cls }: { k: string; v: string; cls?: string }) {
  return (
    <div>
      <div className="muted" style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 3 }}>{k}</div>
      <div className={`num ${cls ?? ''}`} style={{ fontSize: 16, fontWeight: 700 }}>{v}</div>
    </div>
  );
}

function EquityCurve({ liveEquity }: { liveEquity: number | null }) {
  const wrap = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: '#8A7355', fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: 'rgba(50,39,28,0.5)' }, horzLines: { color: 'rgba(50,39,28,0.5)' } },
      rightPriceScale: { borderColor: '#32271C' },
      timeScale: { borderColor: '#32271C', timeVisible: true, secondsVisible: false },
      localization: { priceFormatter: (p: number) => fmtMoney(p, 0) },
    });
    chartRef.current = chart;
    const series = chart.addSeries(AreaSeries, {
      lineColor: '#B27B08', topColor: 'rgba(178,123,8,0.3)', bottomColor: 'rgba(178,123,8,0.02)', lineWidth: 2,
    });

    api.get<{ points: { ts: number; equity: number }[] }>('/api/portfolio/history').then(({ points }) => {
      const tzOff = -new Date().getTimezoneOffset() * 60;
      const data = points.map((p) => ({ time: (p.ts + tzOff) as UTCTimestamp, value: p.equity }));
      if (liveEquity != null) {
        const nowS = Math.floor(Date.now() / 1000);
        const nowT = nowS + tzOff;
        if (!data.length || nowT > data[data.length - 1].time) data.push({ time: nowT as UTCTimestamp, value: liveEquity });
      }
      if (data.length < 2) {
        setEmpty(true);
        return;
      }
      series.setData(data);
      chart.timeScale().fitContent();
    }).catch(() => setEmpty(true));

    return () => {
      chart.remove();
      chartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="panel" style={{ height: 240 }}>
      <div className="panel-head">Equity over time <span className="muted" style={{ textTransform: 'none', letterSpacing: 0 }}>(5-min snapshots)</span></div>
      <div className="panel-body" style={{ position: 'relative', overflow: 'hidden' }}>
        <div ref={wrap} style={{ position: 'absolute', inset: 0 }} />
        {empty && <div className="empty" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>Equity history builds up as the server runs — check back in a few minutes.</div>}
      </div>
    </div>
  );
}
