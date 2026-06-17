import { useMemo } from 'react';
import { fmtSigned, pnlClass } from '../lib/format';
import Icon, { CategoryIcon } from './Icon';
import { useMarket, useUI } from '../store';
import PriceCell from './PriceCell';

/** Top gainers / losers across the whole commodity universe (live). */
export default function Movers() {
  const quotes = useMarket((s) => s.quotes);
  const instruments = useMarket((s) => s.instrumentList);
  const selectSymbol = useUI((s) => s.selectSymbol);

  const byFeed = useMemo(
    () => Object.fromEntries(instruments.filter((i) => !i.micro).map((i) => [i.feedSymbol, i])),
    [instruments]
  );
  const sorted = useMemo(() => {
    const list = Object.values(quotes)
      .filter((q) => byFeed[q.s])
      .sort((a, b) => b.cp - a.cp);
    return { gainers: list.slice(0, 5), losers: list.slice(-5).reverse() };
  }, [quotes, byFeed]);

  if (!sorted.gainers.length) return <div className="empty">Waiting for live data…</div>;

  const Row = ({ q }: { q: (typeof sorted.gainers)[number] }) => {
    const meta = byFeed[q.s];
    return (
      <div
        className="row"
        style={{ padding: '4.5px 12px', cursor: 'pointer', fontSize: 12.5 }}
        onClick={() => selectSymbol(meta.code)}
        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
        onMouseLeave={(e) => (e.currentTarget.style.background = '')}
      >
        <span style={{ width: 20, display: 'inline-flex', color: 'var(--text-2)' }}><CategoryIcon category={meta.category} size={13} /></span>
        <span className="grow" style={{ fontWeight: 600 }}>{meta.name}</span>
        <span className="num dim"><PriceCell price={q.p} decimals={meta.decimals} /></span>
        <span className={`num ${pnlClass(q.cp)}`} style={{ width: 64, textAlign: 'right', fontWeight: 650 }}>
          {fmtSigned(q.cp, 2, '%')}
        </span>
      </div>
    );
  };

  return (
    <div style={{ height: '100%', overflow: 'auto' }}>
      <div className="muted row" style={{ padding: '7px 12px 3px', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', gap: 5 }}>
        <Icon name="trendUp" size={11} style={{ color: 'var(--up-bright)' }} /> Top gainers
      </div>
      {sorted.gainers.map((q) => <Row key={q.s} q={q} />)}
      <div className="muted row" style={{ padding: '10px 12px 3px', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', gap: 5 }}>
        <Icon name="trendDown" size={11} style={{ color: 'var(--down-bright)' }} /> Top losers
      </div>
      {sorted.losers.map((q) => <Row key={q.s} q={q} />)}
    </div>
  );
}
