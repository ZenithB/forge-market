import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtPrice, fmtQty, fmtSigned, pnlClass } from '../lib/format';
import { useMarket } from '../store';

/**
 * Market depth ladder. Levels are SIMULATED around the live mid price
 * (real depth data for futures requires a paid exchange feed) — clearly labeled.
 * Sizes are seeded per symbol+level so the book is stable between ticks and
 * mutates gently like a real book.
 */
export default function OrderBook({ symbol }: { symbol: string }) {
  const meta = useMarket((s) => s.instruments[symbol]);
  const quote = useMarket((s) => (meta ? s.quotes[meta.feedSymbol] : undefined));
  const [, force] = useState(0);
  const jitter = useRef(0);

  // gentle re-jitter so the book breathes between real ticks
  useEffect(() => {
    const t = setInterval(() => {
      jitter.current++;
      force((x) => x + 1);
    }, 1400);
    return () => clearInterval(t);
  }, []);

  const rows = useMemo(() => {
    if (!quote || !meta) return null;
    const p = quote.p;
    const dec = meta.decimals;
    const tick = meta.tickSize * Math.max(1, Math.round(meta.spreadTicks / 2));
    const seedBase = hash(`${symbol}:${Math.floor(quote.t / 60)}`);
    const mk = (side: 'bid' | 'ask') =>
      Array.from({ length: 9 }, (_, i) => {
        const px = side === 'bid' ? p - tick * (i + 1) : p + tick * (i + 1);
        const s1 = hash(`${seedBase}:${side}:${i}:${jitter.current % 7}`);
        const size = 1 + (s1 % 990) / 10 + (i < 3 ? (s1 % 37) : 0);
        return { px, size };
      });
    const bids = mk('bid');
    const asks = mk('ask');
    const maxSize = Math.max(...bids.map((b) => b.size), ...asks.map((a) => a.size));
    return { bids, asks, maxSize, spread: meta.spreadTicks * meta.tickSize };
  }, [quote, meta, symbol, jitter.current]);

  if (!rows || !quote || !meta) return <div className="empty">Waiting for live data…</div>;
  const dec = meta.decimals;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', fontSize: 12 }} className="num">
      <div className="row muted" style={{ padding: '6px 12px', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 700 }}>
        <span className="grow">Price</span>
        <span>Size</span>
      </div>
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div>
          {[...rows.asks].reverse().map((a, i) => (
            <Level key={`a${i}`} px={a.px} size={a.size} max={rows.maxSize} side="ask" dec={dec} />
          ))}
        </div>
        <div className="row" style={{ padding: '7px 12px', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)', background: 'var(--bg-elev)' }}>
          <strong style={{ fontSize: 15 }} className={pnlClass(quote.cp)}>{fmtPrice(quote.p, dec)}</strong>
          <span className={`num ${pnlClass(quote.cp)}`} style={{ fontSize: 11 }}>{fmtSigned(quote.cp, 2, '%')}</span>
          <div className="grow" />
          <span className="muted" style={{ fontSize: 10.5 }}>spread ≈ {fmtPrice(rows.spread, dec)}</span>
        </div>
        <div>
          {rows.bids.map((b, i) => (
            <Level key={`b${i}`} px={b.px} size={b.size} max={rows.maxSize} side="bid" dec={dec} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Level({ px, size, max, side, dec }: { px: number; size: number; max: number; side: 'bid' | 'ask'; dec: number }) {
  const w = Math.min(100, (size / max) * 100);
  const color = side === 'bid' ? 'var(--up-bright)' : 'var(--down-bright)';
  const bg = side === 'bid' ? 'rgba(178,166,8,0.13)' : 'rgba(178,81,8,0.15)';
  return (
    <div className="row" style={{ padding: '2.5px 12px', position: 'relative' }}>
      <div style={{ position: 'absolute', insetBlock: 0, right: 0, width: `${w}%`, background: bg }} />
      <span className="grow" style={{ color, position: 'relative' }}>{fmtPrice(px, dec)}</span>
      <span style={{ position: 'relative' }}>{fmtQty(size, 1)}</span>
    </div>
  );
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
