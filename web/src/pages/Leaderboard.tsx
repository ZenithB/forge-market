import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { fmtMoney, fmtSigned, fmtSignedMoney, pnlClass } from '../lib/format';
import type { LeaderRow } from '../lib/types';
import Icon from '../components/Icon';

const MEDAL_TINTS = ['var(--gold-600)', '#A8A89E', 'var(--copper-500)'];

export default function Leaderboard() {
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const [me, setMe] = useState<number | null>(null);

  useEffect(() => {
    const load = () =>
      api.get<{ rows: LeaderRow[]; me: number }>('/api/leaderboard').then((r) => {
        setRows(r.rows);
        setMe(r.me);
      }).catch(() => setRows([]));
    void load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '20px 16px 40px' }}>
      <div className="row" style={{ marginBottom: 4 }}>
        <h2 style={{ fontSize: 19, display: 'flex', alignItems: 'center', gap: 8 }}><Icon name="trophy" size={19} style={{ color: 'var(--gold-600)' }} /> Leaderboard</h2>
        <span className="tag neutral">live · refreshes every 15s</span>
      </div>
      <p className="muted" style={{ marginTop: 0, fontSize: 12.5 }}>
        Ranked by total return on funded capital (deposits + adjustments). Same real markets, same paper money — may the best trader win.
      </p>
      <div className="panel">
        {!rows ? (
          <div className="empty"><span className="spin" /></div>
        ) : rows.length === 0 ? (
          <div className="empty">No traders yet.</div>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ width: 60 }}>Rank</th><th>Trader</th><th className="r">Equity</th>
                <th className="r">Total P&L</th><th className="r">Return</th><th className="r">24h</th>
                <th className="r">Open pos.</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId} style={r.userId === me ? { background: 'rgba(178,81,8,0.1)' } : undefined}>
                  <td className="num">
                    {r.rank <= 3 ? <Icon name="medal" size={17} style={{ color: MEDAL_TINTS[r.rank - 1] }} title={`Rank ${r.rank}`} /> : `#${r.rank}`}
                  </td>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {r.isBot && <Icon name="bot" size={14} style={{ color: 'var(--gold-600)' }} title="AI trader" />}
                      <strong>{r.username}</strong>
                    </span>
                    {r.isBot && <span className="tag admin" style={{ marginLeft: 7 }}>AI</span>}
                    {r.userId === me && <span className="tag admin" style={{ marginLeft: 7 }}>you</span>}
                    {r.inMarginCall && <span className="tag down" style={{ marginLeft: 7 }}>margin call</span>}
                  </td>
                  <td className="r num" style={{ fontWeight: 650 }}>{fmtMoney(r.equity)}</td>
                  <td className={`r num ${pnlClass(r.pnl)}`}>{fmtSignedMoney(r.pnl)}</td>
                  <td className={`r num ${pnlClass(r.pnlPct)}`} style={{ fontWeight: 700 }}>{fmtSigned(r.pnlPct, 2, '%')}</td>
                  <td className={`r num ${pnlClass(r.dayPct)}`}>{r.dayPct != null ? fmtSigned(r.dayPct, 2, '%') : '—'}</td>
                  <td className="r num">{r.openPositions}</td>
                  <td></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
