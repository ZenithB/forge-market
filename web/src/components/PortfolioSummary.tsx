import { useEffect, useMemo, useState } from 'react';
import { fmtMoney, fmtSignedMoney, pnlClass } from '../lib/format';
import { useMarket, useSession } from '../store';
import Icon from './Icon';

/** Live portfolio numbers: equity recomputed client-side from live ticks. */
export function useLivePortfolio() {
  const portfolio = useSession((s) => s.portfolio);
  const positions = useSession((s) => s.positions);
  const quotes = useMarket((s) => s.quotes);
  const instruments = useMarket((s) => s.instruments);

  return useMemo(() => {
    if (!portfolio) return null;
    let upnl = 0;
    for (const p of positions) {
      const meta = instruments[p.symbol];
      const q = meta ? quotes[meta.feedSymbol] : undefined;
      if (meta && q) upnl += (q.p - p.entry_price) * (p.side === 'long' ? 1 : -1) * meta.contractSize * p.qty;
    }
    const equity = portfolio.cash + upnl;
    return {
      cash: portfolio.cash,
      unrealizedPnl: upnl,
      equity,
      initialReq: portfolio.initialReq,
      maintReq: portfolio.maintReq,
      freeMargin: equity - portfolio.initialReq,
      marginUtilization: equity > 0 ? (portfolio.initialReq / equity) * 100 : null,
      marginCall: portfolio.marginCall,
    };
  }, [portfolio, positions, quotes, instruments]);
}

export function MarginCallCountdown({ deadline }: { deadline: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, deadline - Math.floor(Date.now() / 1000));
  return <span className="num">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>;
}

export default function PortfolioSummary() {
  const live = useLivePortfolio();
  const positions = useSession((s) => s.positions);
  if (!live) return <div className="empty">Loading…</div>;

  const util = live.marginUtilization;
  const utilColor = util == null ? 'var(--text-3)' : util > 80 ? 'var(--down-bright)' : util > 50 ? 'var(--gold-600)' : 'var(--up-bright)';

  return (
    <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 5, height: '100%', justifyContent: 'center' }}>
      <div style={{ fontSize: 24, fontWeight: 750 }} className="num">{fmtMoney(live.equity)}</div>
      <div className={`num ${pnlClass(live.unrealizedPnl)}`} style={{ fontSize: 13, marginBottom: 6 }}>
        {fmtSignedMoney(live.unrealizedPnl)} unrealized
      </div>
      {live.marginCall && (
        <div style={{ background: 'var(--down-dim)', border: '1px solid var(--down)', borderRadius: 7, padding: '6px 9px', fontSize: 12 }} className="neg">
          <Icon name="warning" size={12} style={{ marginRight: 5 }} /> MARGIN CALL — liquidation in <MarginCallCountdown deadline={live.marginCall.deadline} />
        </div>
      )}
      <Row k="Cash" v={fmtMoney(live.cash)} />
      <Row k="Initial margin req." v={fmtMoney(live.initialReq)} />
      <Row k="Maintenance req." v={fmtMoney(live.maintReq)} />
      <Row k="Free margin" v={fmtMoney(live.freeMargin)} cls={live.freeMargin < 0 ? 'neg' : undefined} />
      <Row k="Open positions" v={String(positions.length)} />
      {util != null && (
        <div style={{ marginTop: 4 }}>
          <div className="row" style={{ justifyContent: 'space-between', fontSize: 11, marginBottom: 3 }}>
            <span className="muted">Margin utilization</span>
            <span className="num" style={{ color: utilColor, fontWeight: 700 }}>{util.toFixed(0)}%</span>
          </div>
          <div style={{ height: 5, background: 'var(--bg-input)', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(100, util)}%`, height: '100%', background: utilColor, transition: 'width 0.4s' }} />
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ k, v, cls }: { k: string; v: string; cls?: string }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', fontSize: 12.5 }}>
      <span className="muted">{k}</span>
      <span className={`num ${cls ?? ''}`} style={{ fontWeight: 600 }}>{v}</span>
    </div>
  );
}
