import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { fmtSigned, pnlClass } from '../lib/format';
import { useMarket, useSession, useUI } from '../store';
import PriceCell from './PriceCell';
import Sparkline from './Sparkline';
import Icon from './Icon';

export default function Watchlist() {
  const symbols = useMarket((s) => s.instruments);
  const symbolList = useMarket((s) => s.instrumentList);
  const quotes = useMarket((s) => s.quotes);
  const sparklines = useMarket((s) => s.sparklines);
  const watchlist = useSession((s) => s.watchlist);
  const setWatchlist = useSession((s) => s.setWatchlist);
  const selected = useUI((s) => s.selectedSymbol);
  const selectSymbol = useUI((s) => s.selectSymbol);
  const [tab, setTab] = useState<'watch' | 'all'>('watch');
  const [filter, setFilter] = useState('');

  const rows = useMemo(() => {
    const base = tab === 'watch' ? watchlist.map((w) => symbols[w]).filter(Boolean) : symbolList;
    const f = filter.trim().toLowerCase();
    return f ? base.filter((s) => s.name.toLowerCase().includes(f) || s.code.toLowerCase().includes(f)) : base;
  }, [tab, watchlist, symbols, symbolList, filter]);

  async function toggleStar(sym: string, starred: boolean) {
    const next = starred ? watchlist.filter((w) => w !== sym) : [...watchlist, sym];
    setWatchlist(next); // optimistic
    try {
      if (starred) await api.del(`/api/me/watchlist/${encodeURIComponent(sym)}`);
      else await api.post(`/api/me/watchlist/${encodeURIComponent(sym)}`);
    } catch {
      setWatchlist(watchlist);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="row" style={{ padding: '8px 10px 6px', gap: 6 }}>
        <div className="seg grow" style={{ padding: 2 }}>
          <button className={tab === 'watch' ? 'active' : ''} onClick={() => setTab('watch')} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
            <Icon name="starFill" size={10} /> Watchlist
          </button>
          <button className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>All</button>
        </div>
      </div>
      <div style={{ padding: '0 10px 8px' }}>
        <input className="input" style={{ padding: '5px 9px', fontSize: 12.5 }} placeholder="Search commodities…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
        {rows.length === 0 && <div className="empty">{tab === 'watch' ? 'Star instruments to pin them here' : 'No matches'}</div>}
        {rows.map((s) => {
          const q = quotes[s.feedSymbol];
          const starred = watchlist.includes(s.code);
          const active = selected === s.code;
          return (
            <div
              key={s.code}
              onClick={() => selectSymbol(s.code)}
              className="row"
              style={{
                padding: '7px 10px', cursor: 'pointer', gap: 8, borderLeft: active ? '2px solid var(--copper-600)' : '2px solid transparent',
                background: active ? 'rgba(178,81,8,0.1)' : undefined,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = active ? 'rgba(178,81,8,0.14)' : 'var(--bg-hover)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = active ? 'rgba(178,81,8,0.1)' : '')}
            >
              <button
                className="btn ghost xs"
                style={{ padding: 2, color: starred ? 'var(--gold-600)' : 'var(--text-3)', fontSize: 13 }}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleStar(s.code, starred);
                }}
                title={starred ? 'Remove from watchlist' : 'Add to watchlist'}
              >
                <Icon name={starred ? 'starFill' : 'star'} size={13} />
              </button>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 650, fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {s.name} {s.micro && <span className="tag neutral" style={{ fontSize: 8.5, padding: '0 5px' }}>micro</span>}
                </div>
                <div className="muted" style={{ fontSize: 10.5 }}>{s.code}{!s.open ? ' · closed' : ''}</div>
              </div>
              <Sparkline values={sparklines[s.feedSymbol]?.v ?? []} refValue={q?.pc} width={56} height={20} />
              <div style={{ textAlign: 'right', minWidth: 74 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                  <PriceCell price={q?.p} decimals={s.decimals} />
                </div>
                <div className={`num ${pnlClass(q?.cp)}`} style={{ fontSize: 11 }}>{fmtSigned(q?.cp, 2, '%')}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
