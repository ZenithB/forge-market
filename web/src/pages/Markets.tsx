import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtCompact, fmtMoney, fmtPrice, fmtSigned, pnlClass } from '../lib/format';
import { useMarket, useSession, useUI } from '../store';
import { api } from '../lib/api';
import PriceCell from '../components/PriceCell';
import Sparkline from '../components/Sparkline';
import Icon, { CategoryIcon } from '../components/Icon';

const CATEGORIES = ['All', 'Metals', 'Energy', 'Grains', 'Softs', 'Livestock'] as const;

export default function Markets() {
  const instrumentList = useMarket((s) => s.instrumentList);
  const quotes = useMarket((s) => s.quotes);
  const sparklines = useMarket((s) => s.sparklines);
  const watchlist = useSession((s) => s.watchlist);
  const setWatchlist = useSession((s) => s.setWatchlist);
  const selectSymbol = useUI((s) => s.selectSymbol);
  const nav = useNavigate();
  const [cat, setCat] = useState<(typeof CATEGORIES)[number]>('All');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'name' | 'price' | 'chg'>('chg');
  const [showMicros, setShowMicros] = useState(true);

  const rows = useMemo(() => {
    let list = instrumentList;
    if (!showMicros) list = list.filter((s) => !s.micro);
    if (cat !== 'All') list = list.filter((s) => s.category === cat);
    const f = q.trim().toLowerCase();
    if (f) list = list.filter((s) => s.name.toLowerCase().includes(f) || s.code.toLowerCase().includes(f));
    return [...list].sort((a, b) => {
      const qa = quotes[a.feedSymbol];
      const qb = quotes[b.feedSymbol];
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'price') return (qb?.p ?? 0) - (qa?.p ?? 0);
      const d = (qb?.cp ?? -999) - (qa?.cp ?? -999);
      return d !== 0 ? d : a.code.localeCompare(b.code);
    });
  }, [instrumentList, cat, q, sort, quotes, showMicros]);

  async function toggleStar(code: string) {
    const starred = watchlist.includes(code);
    const next = starred ? watchlist.filter((w) => w !== code) : [...watchlist, code];
    setWatchlist(next);
    try {
      if (starred) await api.del(`/api/me/watchlist/${encodeURIComponent(code)}`);
      else await api.post(`/api/me/watchlist/${encodeURIComponent(code)}`);
    } catch {
      setWatchlist(watchlist);
    }
  }

  const goTrade = (code: string) => {
    selectSymbol(code);
    nav('/');
  };

  return (
    <div style={{ maxWidth: 1280, margin: '0 auto', padding: '20px 16px 40px' }}>
      <div className="row" style={{ marginBottom: 14, gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 19 }}>Commodity Futures</h2>
        <span className="tag neutral">{rows.length} contracts · live</span>
        <div className="grow" />
        <label className="row" style={{ fontSize: 12, gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={showMicros} onChange={(e) => setShowMicros(e.target.checked)} />
          <span className="dim">micros</span>
        </label>
        <input className="input" style={{ width: 200 }} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="seg">
          {(['chg', 'price', 'name'] as const).map((s) => (
            <button key={s} className={sort === s ? 'active' : ''} onClick={() => setSort(s)}>
              {s === 'chg' ? '% Change' : s === 'price' ? 'Price' : 'Name'}
            </button>
          ))}
        </div>
      </div>

      <div className="seg" style={{ marginBottom: 14, maxWidth: 560 }}>
        {CATEGORIES.map((c) => (
          <button key={c} className={cat === c ? 'active' : ''} onClick={() => setCat(c)} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
            {c !== 'All' && <CategoryIcon category={c} size={12} />}
            {c}
          </button>
        ))}
      </div>

      <div className="panel">
        <table className="tbl">
          <thead>
            <tr>
              <th style={{ width: 30 }}></th>
              <th>Contract</th>
              <th className="r">Last (USD)</th>
              <th className="r">Chg %</th>
              <th style={{ width: 86 }}>24h</th>
              <th className="r">Day range</th>
              <th className="r">Volume</th>
              <th className="r">Size</th>
              <th className="r">Tick value</th>
              <th className="r">Init. margin</th>
              <th className="r">Front month</th>
              <th>Session</th>
              <th style={{ width: 76 }}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const qt = quotes[s.feedSymbol];
              const starred = watchlist.includes(s.code);
              const limitState =
                qt?.lu != null && qt.p >= qt.lu ? 'LIMIT ▲' : qt?.ld != null && qt.p <= qt.ld ? 'LIMIT ▼' : null;
              return (
                <tr key={s.code} style={{ cursor: 'pointer' }} onClick={() => goTrade(s.code)}>
                  <td onClick={(e) => { e.stopPropagation(); void toggleStar(s.code); }}>
                    <span style={{ color: starred ? 'var(--gold-600)' : 'var(--text-3)', cursor: 'pointer' }}><Icon name={starred ? 'starFill' : 'star'} size={14} /></span>
                  </td>
                  <td>
                    <strong>{s.name}</strong> <span className="muted">{s.code}</span>
                    {s.micro && <span className="tag neutral" style={{ marginLeft: 5, fontSize: 9 }}>micro</span>}
                    {limitState && <span className="tag down" style={{ marginLeft: 5 }}>{limitState}</span>}
                    <div className="muted" style={{ fontSize: 10, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <CategoryIcon category={s.category} size={10} /> {s.exchange} · USD/{s.unit}
                    </div>
                  </td>
                  <td className="r num" style={{ fontWeight: 650 }}>
                    <PriceCell price={qt?.p} decimals={s.decimals} />
                  </td>
                  <td className={`r num ${pnlClass(qt?.cp)}`} style={{ fontWeight: 650 }}>{fmtSigned(qt?.cp, 2, '%')}</td>
                  <td><Sparkline values={sparklines[s.feedSymbol]?.v ?? []} refValue={qt?.pc} width={80} height={26} /></td>
                  <td className="r num muted" style={{ fontSize: 11.5 }}>
                    {qt?.l != null && qt?.h != null ? `${fmtPrice(qt.l, s.decimals)} – ${fmtPrice(qt.h, s.decimals)}` : '—'}
                  </td>
                  <td className="r num muted">{fmtCompact(qt?.v)}</td>
                  <td className="r num muted" style={{ fontSize: 11.5 }}>{s.contractSize.toLocaleString()} {s.unit}</td>
                  <td className="r num muted">{fmtMoney(s.tickValue)}</td>
                  <td className="r num">{fmtMoney(s.initialMargin, 0)}</td>
                  <td className="r num muted" style={{ fontSize: 11 }}>
                    {s.contractName ? s.contractName.match(/\(([^)]+)\)/)?.[1] ?? s.contractName : '—'}
                    {s.expiry && <div style={{ fontSize: 9.5 }}>exp {s.expiry}</div>}
                  </td>
                  <td>
                    {s.open ? (
                      <span className="tag up">open</span>
                    ) : (
                      <span className="tag neutral" title={s.hoursLabel}>
                        opens {s.minutesToOpen >= 60 ? `${Math.floor(s.minutesToOpen / 60)}h` : `${s.minutesToOpen}m`}
                      </span>
                    )}
                  </td>
                  <td className="r">
                    <button className="btn xs primary" onClick={(e) => { e.stopPropagation(); goTrade(s.code); }}>Trade</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>
        Real front-month futures prices (CME / CBOT / NYMEX / COMEX / ICE). Margins are exchange-style estimates, editable by the admin. Public quotes may carry a short exchange delay.
      </p>
    </div>
  );
}
