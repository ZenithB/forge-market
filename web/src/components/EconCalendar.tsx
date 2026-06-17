import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { CategoryIcon } from './Icon';
import type { EconEvent } from '../lib/types';

/** Upcoming market-moving reports (approximate recurring schedule). */
export default function EconCalendar() {
  const [events, setEvents] = useState<EconEvent[] | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    const load = () => api.get<{ events: EconEvent[] }>('/api/market/calendar').then((r) => setEvents(r.events)).catch(() => setEvents([]));
    void load();
    const t = setInterval(load, 10 * 60_000);
    const t2 = setInterval(() => tick((x) => x + 1), 30_000); // countdown refresh
    return () => {
      clearInterval(t);
      clearInterval(t2);
    };
  }, []);

  if (!events) return <div className="empty"><span className="spin" /></div>;
  if (events.length === 0) return <div className="empty">No upcoming events.</div>;

  const nowS = Math.floor(Date.now() / 1000);

  return (
    <div style={{ height: '100%', overflow: 'auto' }}>
      {events.slice(0, 14).map((e, i) => {
        const dt = new Date(e.ts * 1000);
        const mins = Math.round((e.ts - nowS) / 60);
        const eta =
          mins <= 0 ? 'now' : mins < 60 ? `in ${mins}m` : mins < 36 * 60 ? `in ${Math.round(mins / 60)}h` : `in ${Math.round(mins / 1440)}d`;
        const imminent = mins > 0 && mins < 120;
        return (
          <div key={i} className="row" style={{ padding: '6px 12px', gap: 9, borderBottom: '1px solid rgba(50,39,28,0.5)', fontSize: 12.5 }}>
            <span
              style={{
                width: 7, height: 7, borderRadius: '50%', flex: '0 0 auto',
                background: e.impact === 'high' ? 'var(--down-bright)' : 'var(--gold-600)',
                boxShadow: imminent ? `0 0 7px ${e.impact === 'high' ? 'var(--down-bright)' : 'var(--gold-600)'}` : 'none',
              }}
              title={`${e.impact} impact`}
            />
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.title}</div>
              <div className="muted" style={{ fontSize: 10.5, display: 'flex', alignItems: 'center', gap: 4 }}>
                {dt.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                <span style={{ opacity: 0.6 }}>·</span>
                {e.categories.map((c) => (
                  <CategoryIcon key={c} category={c} size={10.5} />
                ))}
              </div>
            </div>
            <span className={`num ${imminent ? 'neg' : 'dim'}`} style={{ fontSize: 11.5, fontWeight: 650, whiteSpace: 'nowrap' }}>{eta}</span>
          </div>
        );
      })}
      <div className="muted" style={{ padding: '7px 12px', fontSize: 10 }}>Approximate recurring schedule — holiday shifts not modeled.</div>
    </div>
  );
}
