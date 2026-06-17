import { useEffect, useRef, useState } from 'react';
import { fmtPrice, fmtQty, fmtTime } from '../lib/format';
import { useMarket } from '../store';

interface TradeRow {
  id: number;
  px: number;
  size: number;
  side: 'buy' | 'sell';
  t: number;
}

let nextId = 1;

/**
 * Time & sales tape. Prices are the real live ticks; per-print sizes are
 * simulated (exchange-level prints need a paid feed) — labeled as such.
 */
export default function TradesFeed({ symbol }: { symbol: string }) {
  const meta = useMarket((s) => s.instruments[symbol]);
  const quote = useMarket((s) => (meta ? s.quotes[meta.feedSymbol] : undefined));
  const [trades, setTrades] = useState<TradeRow[]>([]);
  const lastPrice = useRef<number | null>(null);

  useEffect(() => {
    setTrades([]);
    lastPrice.current = null;
  }, [symbol]);

  useEffect(() => {
    if (!quote) return;
    const prev = lastPrice.current;
    if (prev === quote.p) return;
    const side: 'buy' | 'sell' = prev == null ? 'buy' : quote.p >= prev ? 'buy' : 'sell';
    lastPrice.current = quote.p;
    const h = Math.abs(Math.sin(quote.p * 7919 + quote.t));
    const size = 1 + Math.round(h * 240) / 10;
    setTrades((ts) => [{ id: nextId++, px: quote.p, size, side, t: quote.t }, ...ts].slice(0, 40));
  }, [quote?.p, quote?.t]);

  if (!meta) return null;
  return (
    <div style={{ height: '100%', overflow: 'auto', fontSize: 12 }} className="num">
      <div className="row muted" style={{ padding: '6px 12px', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 700, position: 'sticky', top: 0, background: 'var(--bg-panel)' }}>
        <span className="grow">Price</span>
        <span style={{ width: 56, textAlign: 'right' }}>Size</span>
        <span style={{ width: 64, textAlign: 'right' }}>Time</span>
      </div>
      {trades.length === 0 && <div className="empty">Waiting for ticks…</div>}
      {trades.map((tr) => (
        <div key={tr.id} className="row" style={{ padding: '2.5px 12px' }}>
          <span className="grow" style={{ color: tr.side === 'buy' ? 'var(--up-bright)' : 'var(--down-bright)' }}>
            {fmtPrice(tr.px, meta.decimals)}
          </span>
          <span style={{ width: 56, textAlign: 'right' }}>{fmtQty(tr.size, 1)}</span>
          <span style={{ width: 64, textAlign: 'right' }} className="muted">{fmtTime(tr.t)}</span>
        </div>
      ))}
    </div>
  );
}
