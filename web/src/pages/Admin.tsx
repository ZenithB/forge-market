import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { fmtDateTime, fmtMoney, fmtPrice, fmtSignedMoney, pnlClass } from '../lib/format';
import { toast, useMarket } from '../store';
import Modal from '../components/Modal';
import Icon, { type IconName } from '../components/Icon';
import type { BotView, BotDecision } from '../lib/types';

type Tab = 'users' | 'aitrader' | 'instruments' | 'outbox' | 'settings' | 'system';

export default function Admin() {
  const [tab, setTab] = useState<Tab>('users');
  const tabs: { id: Tab; label: string; icon: IconName }[] = [
    { id: 'users', label: 'Users', icon: 'users' },
    { id: 'aitrader', label: 'AI Trader', icon: 'bot' },
    { id: 'instruments', label: 'Instruments', icon: 'scale' },
    { id: 'outbox', label: 'Mail outbox', icon: 'mail' },
    { id: 'settings', label: 'Settings', icon: 'sliders' },
    { id: 'system', label: 'System', icon: 'bars' },
  ];
  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '20px 16px 40px' }}>
      <div className="row" style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 19 }}>Admin</h2>
        <span className="tag admin">backoffice</span>
      </div>
      <div className="seg" style={{ maxWidth: 640, marginBottom: 16 }}>
        {tabs.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
            <Icon name={t.icon} size={12} /> {t.label}
          </button>
        ))}
      </div>
      {tab === 'users' && <Users />}
      {tab === 'aitrader' && <AITrader />}
      {tab === 'instruments' && <Instruments />}
      {tab === 'outbox' && <Outbox />}
      {tab === 'settings' && <SettingsTab />}
      {tab === 'system' && <SystemTab />}
    </div>
  );
}

// ── users ────────────────────────────────────────────────────────────────────
interface AdminUser {
  id: number; email: string; username: string; role: string; cash: number;
  equity: number; openPositions: number; disabled: boolean; createdAt: number; lastLoginAt: number | null;
  isBot?: boolean;
}

function Users() {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const [adjust, setAdjust] = useState<AdminUser | null>(null);

  const load = () => api.get<{ users: AdminUser[] }>('/api/admin/users').then((r) => setUsers(r.users)).catch((e) => toast('error', 'Load failed', e.message));
  useEffect(() => {
    void load();
  }, []);

  async function patch(u: AdminUser, body: object, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    try {
      await api.patch(`/api/admin/users/${u.id}`, body);
      await load();
      toast('success', 'User updated', u.username);
    } catch (e: any) {
      toast('error', 'Update failed', e.message);
    }
  }

  async function del(u: AdminUser) {
    if (!window.confirm(`Permanently delete ${u.username} (${u.email}) and ALL their data?`)) return;
    try {
      await api.del(`/api/admin/users/${u.id}`);
      await load();
      toast('success', 'User deleted', u.email);
    } catch (e: any) {
      toast('error', 'Delete failed', e.message);
    }
  }

  async function magicLink(u: AdminUser) {
    try {
      const { link } = await api.post<{ link: string }>(`/api/admin/users/${u.id}/magic-link`);
      await navigator.clipboard.writeText(link).catch(() => undefined);
      toast('success', 'Magic link created & copied', 'Also delivered to the mail outbox.');
    } catch (e: any) {
      toast('error', 'Failed', e.message);
    }
  }

  return (
    <div className="panel">
      <div className="panel-head">
        Accounts {users && <span className="tag neutral">{users.length}</span>}
        <div className="grow" />
        <button className="btn xs" onClick={load}><Icon name="refresh" size={11} /> Refresh</button>
      </div>
      <div className="panel-body">
        {!users && <div className="empty"><span className="spin" /></div>}
        {users && (
          <table className="tbl">
            <thead>
              <tr>
                <th>ID</th><th>User</th><th>Role</th><th className="r">Cash</th><th className="r">Equity</th>
                <th className="r">Open pos.</th><th>Status</th><th className="r">Last login</th><th className="r">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="muted num">{u.id}</td>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      {u.isBot && <Icon name="bot" size={13} style={{ color: 'var(--gold-600)' }} />}
                      <strong>{u.username}</strong>
                    </span>
                    <div className="muted" style={{ fontSize: 11 }}>{u.email}</div>
                  </td>
                  <td>{u.isBot ? <span className="tag admin">AI</span> : u.role === 'admin' ? <span className="tag admin">admin</span> : <span className="tag neutral">user</span>}</td>
                  <td className="r num">{fmtMoney(u.cash)}</td>
                  <td className="r num" style={{ fontWeight: 650 }}>{fmtMoney(u.equity)}</td>
                  <td className="r num">{u.openPositions}</td>
                  <td>{u.disabled ? <span className="tag down">disabled</span> : <span className="tag up">active</span>}</td>
                  <td className="r num muted">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'never'}</td>
                  <td className="r">
                    <div className="row" style={{ gap: 4, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      <button className="btn xs" onClick={() => setDetail(u.id)}>View</button>
                      <button className="btn xs" onClick={() => setAdjust(u)}>± Cash</button>
                      <button className="btn xs" onClick={() => magicLink(u)}>Magic link</button>
                      <button className="btn xs" onClick={() => patch(u, { role: u.role === 'admin' ? 'user' : 'admin' }, `Change role of ${u.username}?`)}>
                        {u.role === 'admin' ? 'Demote' : 'Promote'}
                      </button>
                      <button className="btn xs" onClick={() => patch(u, { disabled: !u.disabled }, u.disabled ? undefined : `Disable ${u.username}? Their sessions end immediately.`)}>
                        {u.disabled ? 'Enable' : 'Disable'}
                      </button>
                      <button className="btn xs danger" onClick={() => del(u)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {detail != null && <UserDetail id={detail} onClose={() => setDetail(null)} />}
      {adjust && (
        <AdjustCash
          user={adjust}
          onClose={() => setAdjust(null)}
          onDone={() => {
            setAdjust(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function AdjustCash({ user, onClose, onDone }: { user: AdminUser; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Adjust cash — ${user.username}`} onClose={onClose}>
      <div className="num" style={{ fontSize: 13 }}>Current cash: <strong>{fmtMoney(user.cash)}</strong></div>
      <div>
        <label className="lbl">Amount (negative to deduct)</label>
        <input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 50000 or -2500" autoFocus />
      </div>
      <div>
        <label className="lbl">Note</label>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="reason (shows in user ledger)" />
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button
          className="btn primary"
          disabled={busy || !parseFloat(amount)}
          onClick={async () => {
            setBusy(true);
            try {
              await api.post(`/api/admin/users/${user.id}/adjust-cash`, { amount: parseFloat(amount), note: note || undefined });
              toast('success', 'Balance adjusted');
              onDone();
            } catch (e: any) {
              toast('error', 'Failed', e.message);
              setBusy(false);
            }
          }}
        >
          Apply
        </button>
      </div>
    </Modal>
  );
}

function UserDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const [data, setData] = useState<any | null>(null);
  const symbols = useMarket((s) => s.instruments);

  const load = () => api.get(`/api/admin/users/${id}`).then(setData).catch((e) => toast('error', 'Load failed', e.message));
  useEffect(() => {
    void load();
  }, [id]);

  return (
    <Modal title={data ? `${data.user.username} — ${data.user.email}` : 'Loading…'} onClose={onClose}>
      {!data ? (
        <div className="empty"><span className="spin" /></div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="card-stat"><div className="k">Equity</div><div className="v num" style={{ fontSize: 17 }}>{fmtMoney(data.portfolio.equity)}</div></div>
            <div className="card-stat"><div className="k">Cash</div><div className="v num" style={{ fontSize: 17 }}>{fmtMoney(data.portfolio.cash)}</div></div>
          </div>
          <div>
            <div className="lbl">Open positions ({data.positions.length})</div>
            {data.positions.length === 0 && <div className="muted">none</div>}
            {data.positions.map((p: any) => (
              <div key={p.id} className="row" style={{ padding: '5px 0', borderBottom: '1px solid var(--border)', gap: 8 }}>
                <span className={`tag ${p.side}`}>{p.side}</span>
                <strong>{symbols[p.symbol]?.name ?? p.symbol}</strong>
                <span className="num dim">×{p.qty} @ {fmtPrice(p.entry_price, symbols[p.symbol]?.decimals ?? 2)}</span>
                <div className="grow" />
                <button
                  className="btn xs danger"
                  onClick={async () => {
                    if (!window.confirm(`Force-close this ${p.symbol} position at market?`)) return;
                    try {
                      await api.post(`/api/admin/positions/${p.id}/close`);
                      toast('success', 'Position closed');
                      void load();
                    } catch (e: any) {
                      toast('error', 'Failed', e.message);
                    }
                  }}
                >
                  Force close
                </button>
              </div>
            ))}
          </div>
          <div>
            <div className="lbl">Recent ledger</div>
            {data.ledger.slice(0, 8).map((e: any) => (
              <div key={e.id} className="row num" style={{ padding: '3px 0', fontSize: 12 }}>
                <span className="tag neutral">{e.type}</span>
                <span className="muted grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.note}</span>
                <span className={pnlClass(e.amount)}>{fmtSignedMoney(e.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ── AI trader (Aurum) ─────────────────────────────────────────────────────────
function AITrader() {
  const [view, setView] = useState<BotView | null>(null);
  const instruments = useMarket((s) => s.instruments);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<BotDecision | null>(null);

  const load = () => api.get<BotView>('/api/admin/bot').then(setView).catch(() => undefined);
  useEffect(() => {
    void load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, []);

  async function patch(body: Record<string, unknown>, note?: string) {
    setBusy(true);
    try {
      await api.put('/api/admin/bot', body);
      await load();
      if (note) toast('success', note);
    } catch (e: any) {
      toast('error', 'Update failed', e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!view) return <div className="empty"><span className="spin" /></div>;
  const { status, config, portfolio, positions, signals, decisions } = view;
  const pnl = portfolio ? portfolio.equity - 100000 : 0;
  const live = status.enabled && status.running;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* hero */}
      <div className="panel">
        <div className="panel-body" style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ width: 52, height: 52, borderRadius: 13, background: 'linear-gradient(135deg, var(--gold-600), var(--copper-900))', display: 'grid', placeItems: 'center', color: 'var(--gold-50)', flex: '0 0 auto' }}>
            <Icon name="bot" size={28} />
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 750, display: 'flex', alignItems: 'center', gap: 8 }}>
              Aurum AI
              <span className={`tag ${live ? 'up' : 'neutral'}`}>{live ? 'trading' : status.enabled ? 'starting' : 'paused'}</span>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>Autonomous trend-following trader · sole objective: maximize equity</div>
          </div>
          <div className="grow" />
          <div style={{ textAlign: 'right' }}>
            <div className="num" style={{ fontSize: 22, fontWeight: 750 }}>{fmtMoney(portfolio?.equity)}</div>
            <div className={`num ${pnlClass(pnl)}`} style={{ fontSize: 13 }}>{fmtSignedMoney(pnl)} all-time</div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button
              className={`btn ${status.enabled ? '' : 'buy'}`}
              disabled={busy}
              onClick={() => patch({ enabled: !status.enabled }, status.enabled ? 'AI trader paused' : 'AI trader resumed')}
            >
              <Icon name={status.enabled ? 'power' : 'play'} size={13} /> {status.enabled ? 'Pause' : 'Resume'}
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm('Force-close all of the AI trader’s open positions at market?')) return;
                try {
                  const r = await api.post<{ closed: number }>('/api/admin/bot/flatten');
                  toast('info', `Flattened ${r.closed} position(s)`);
                  await load();
                } catch (e: any) {
                  toast('error', 'Flatten failed', e.message);
                }
              }}
            >
              <Icon name="flatten" size={13} /> Flatten
            </button>
          </div>
        </div>
      </div>

      {/* stat strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
        <Mini k="Open positions" v={String(status.openPositions)} />
        <Mini k="Entries" v={String(status.entriesTotal)} />
        <Mini k="Exits" v={String(status.exitsTotal)} />
        <Mini k="Long signals" v={String(status.longSignals)} cls="pos" />
        <Mini k="Short signals" v={String(status.shortSignals)} cls="neg" />
        <Mini k="Free margin" v={fmtMoney(portfolio?.freeMargin, 0)} />
        <Mini k="Decisions" v={String(decisions.length)} />
      </div>
      {status.lastError && <div className="neg" style={{ fontSize: 12 }}>Last error: {status.lastError}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 12, alignItems: 'start' }}>
        {/* signals */}
        <div className="panel">
          <div className="panel-head">Live signals <span className="muted" style={{ textTransform: 'none', letterSpacing: 0 }}>(strongest first)</span></div>
          <div className="panel-body" style={{ maxHeight: 420, overflow: 'auto' }}>
            {signals.length === 0 ? (
              <div className="empty">Warming up — computing signals…</div>
            ) : (
              <table className="tbl">
                <thead><tr><th>Instrument</th><th>Bias</th><th className="r">Conviction</th><th className="r">Momentum</th><th className="r">RSI</th></tr></thead>
                <tbody>
                  {signals.slice(0, 16).map((s) => (
                    <tr key={s.code} title={s.reason}>
                      <td><strong>{s.name}</strong> <span className="muted">{s.code}</span>{!s.open && <span className="tag neutral" style={{ marginLeft: 5 }}>closed</span>}</td>
                      <td><span className={`tag ${s.dir === 'long' ? 'long' : s.dir === 'short' ? 'short' : 'neutral'}`}>{s.dir}</span></td>
                      <td className="r">
                        <div style={{ display: 'inline-block', width: 60, height: 5, background: 'var(--bg-input)', borderRadius: 3, overflow: 'hidden', verticalAlign: 'middle' }}>
                          <div style={{ width: `${Math.round(s.strength * 100)}%`, height: '100%', background: s.dir === 'short' ? 'var(--down)' : 'var(--up)' }} />
                        </div>
                      </td>
                      <td className={`r num ${pnlClass(s.momentumPct)}`}>{s.momentumPct >= 0 ? '+' : ''}{s.momentumPct.toFixed(1)}%</td>
                      <td className="r num muted">{s.rsi.toFixed(0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* decision log */}
        <div className="panel">
          <div className="panel-head">Decision log</div>
          <div className="panel-body" style={{ maxHeight: 420, overflow: 'auto' }}>
            {decisions.length === 0 ? (
              <div className="empty">No decisions yet.</div>
            ) : (
              decisions.map((d, i) => {
                const clickable = !!d.detail;
                return (
                  <div
                    key={i}
                    className="row"
                    onClick={clickable ? () => setPicked(d) : undefined}
                    title={clickable ? 'Click to see the AI’s reasoning' : undefined}
                    style={{ padding: '6px 12px', gap: 8, borderBottom: '1px solid rgba(50,39,28,0.5)', fontSize: 12, alignItems: 'flex-start', cursor: clickable ? 'pointer' : 'default' }}
                  >
                    <span className={`tag ${d.action === 'entry' ? 'long' : d.action === 'exit' || d.action === 'flatten' ? 'short' : d.action === 'error' ? 'down' : 'neutral'}`} style={{ flex: '0 0 auto' }}>{d.action}</span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <strong>{d.symbol}</strong> <span className="dim">{d.reason}</span>
                    </div>
                    {clickable && <Icon name="bot" size={12} style={{ flex: '0 0 auto', color: 'var(--gold-600)', opacity: 0.7 }} />}
                    <span className="muted num" style={{ flex: '0 0 auto', fontSize: 10.5 }}>{fmtDateTime(d.t)}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* positions */}
      {positions.length > 0 && (
        <div className="panel">
          <div className="panel-head">AI positions</div>
          <div className="panel-body">
            <table className="tbl">
              <thead><tr><th>Instrument</th><th>Side</th><th className="r">Contracts</th><th className="r">Entry</th><th className="r">Stop</th><th className="r">Target</th></tr></thead>
              <tbody>
                {positions.map((p: any) => {
                  const meta = instruments[p.symbol];
                  const dec = meta?.decimals ?? 2;
                  return (
                    <tr key={p.id}>
                      <td><strong>{meta?.name ?? p.symbol}</strong> <span className="muted">{p.symbol}</span></td>
                      <td><span className={`tag ${p.side}`}>{p.side}</span></td>
                      <td className="r num">×{p.qty}</td>
                      <td className="r num">{fmtPrice(p.entry_price, dec)}</td>
                      <td className="r num neg">{p.sl_price ? fmtPrice(p.sl_price, dec) : '—'}</td>
                      <td className="r num pos">{p.tp_price ? fmtPrice(p.tp_price, dec) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* tuning */}
      <div className="panel">
        <div className="panel-head">Strategy parameters</div>
        <div className="panel-body" style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
          <Param label="Risk per trade" help="% of equity risked to the stop" value={config.riskPerTradePct * 100} suffix="%" step={0.1} onSave={(v) => patch({ riskPerTradePct: v / 100 }, 'Risk updated')} />
          <Param label="Stop distance" help="× ATR" value={config.atrStopMult} step={0.1} onSave={(v) => patch({ atrStopMult: v }, 'Stop updated')} />
          <Param label="Take-profit ratio" help="× stop distance" value={config.tpRatio} step={0.1} onSave={(v) => patch({ tpRatio: v }, 'Target updated')} />
          <Param label="Max positions" value={config.maxPositions} step={1} onSave={(v) => patch({ maxPositions: Math.round(v) }, 'Max positions updated')} />
          <Param label="Max margin use" help="cap on margin / equity" value={config.maxMarginUtil * 100} suffix="%" step={5} onSave={(v) => patch({ maxMarginUtil: v / 100 }, 'Margin cap updated')} />
          <Param label="Signal refresh" help="how often signals recompute" value={config.intervalSec} suffix="s" step={5} onSave={(v) => patch({ intervalSec: Math.round(v) }, 'Interval updated')} />
          <Param label="Order rate limit" help="min gap between orders — lower = faster (real broker/exchange cap)" value={config.minOrderGapMs ?? 150} suffix="ms" step={10} onSave={(v) => patch({ minOrderGapMs: Math.round(v) }, 'Order speed updated')} />
          <Param label="Max orders / burst" help="entries opened in one reaction" value={config.maxNewPerReaction ?? 12} step={1} onSave={(v) => patch({ maxNewPerReaction: Math.round(v) }, 'Burst cap updated')} />
          <Toggle label="Allow shorts" on={config.allowShorts} onToggle={() => patch({ allowShorts: !config.allowShorts }, 'Shorts toggled')} />
          <Toggle label="Trailing stops" on={config.trailStops} onToggle={() => patch({ trailStops: !config.trailStops }, 'Trailing toggled')} />
        </div>
      </div>

      {picked && <DecisionModal d={picked} onClose={() => setPicked(null)} />}
    </div>
  );
}

// ── decision reasoning modal ──────────────────────────────────────────────────
function DecisionModal({ d, onClose }: { d: BotDecision; onClose: () => void }) {
  const x = d.detail!;
  const dec = x.decimals ?? 2;
  const px = (v?: number) => (v == null ? '—' : v.toFixed(dec));
  const usd = (v?: number) => (v == null ? '—' : `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`);
  const pct = (v?: number) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`);
  const title = `${d.action.toUpperCase()} · ${d.symbol}${x.contractName ? ` — ${x.contractName}` : ''}`;

  return (
    <Modal title={title} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 340, maxWidth: 460 }}>
        <div className="muted" style={{ fontSize: 12 }}>{fmtDateTime(d.t)}</div>

        {/* what the AI saw */}
        <Section title="What it saw">
          {x.dir && (
            <Fact k="Trend bias">
              <span className={`tag ${x.dir === 'long' ? 'long' : x.dir === 'short' ? 'short' : 'neutral'}`}>{x.dir}</span>
              {x.strength != null && <span className="muted" style={{ marginLeft: 6 }}>{Math.round(x.strength * 100)}% conviction</span>}
            </Fact>
          )}
          {x.signalReason && <Fact k="Read"><span className="dim">{x.signalReason}</span></Fact>}
          {x.momentumPct != null && <Fact k="Momentum"><span className={`num ${pnlClass(x.momentumPct)}`}>{pct(x.momentumPct)}</span></Fact>}
          {x.rsi != null && <Fact k="RSI"><span className="num">{x.rsi.toFixed(0)}</span></Fact>}
          {(x.emaFast != null && x.emaSlow != null) && <Fact k="EMA fast / slow"><span className="num">{px(x.emaFast)} / {px(x.emaSlow)}</span></Fact>}
          {x.atr != null && <Fact k="ATR (volatility)"><span className="num">{px(x.atr)}</span></Fact>}
          {x.breakout && <Fact k="Breakout"><span className="tag long">yes</span></Fact>}
        </Section>

        {/* what it did */}
        {x.kind === 'entry' && (
          <Section title="What it did">
            <Fact k="Size"><span className="num">×{x.size}</span> {x.contractName && <span className="muted">{x.contractName}</span>}</Fact>
            <Fact k="Entry"><span className="num">{px(x.entryPrice)}</span></Fact>
            <Fact k="Stop"><span className="num neg">{px(x.stopPrice)}</span> <span className="muted">({x.stopDistanceAtr}× ATR = {px(x.stopDistance)})</span></Fact>
            <Fact k="Target"><span className="num pos">{px(x.targetPrice)}</span> <span className="muted">({x.rewardRisk}:1 reward/risk)</span></Fact>
          </Section>
        )}
        {x.kind === 'exit' && (
          <Section title="What it did">
            <Fact k="Closed"><span className={`tag ${x.positionSide}`}>{x.positionSide}</span> at <span className="num">{px(x.exitMark)}</span></Fact>
            <Fact k="From entry"><span className="num">{px(x.entryPrice)}</span></Fact>
          </Section>
        )}
        {x.kind === 'trail' && (
          <Section title="What it did">
            <Fact k="Stop moved to"><span className="num neg">{px(x.stopPrice)}</span> <span className="muted">({x.stopDistanceAtr}× ATR behind {px(x.exitMark)})</span></Fact>
            <Fact k="Protecting"><span className={`tag ${x.positionSide}`}>{x.positionSide}</span> from <span className="num">{px(x.entryPrice)}</span></Fact>
          </Section>
        )}

        {/* how it sized it */}
        {x.kind === 'entry' && (
          <Section title="How it sized it">
            <Fact k="Risk budget"><span className="num">{usd(x.riskBudgetUsd)}</span> <span className="muted">(of {usd(x.equity)} equity)</span></Fact>
            <Fact k="Risk / contract"><span className="num">{usd(x.riskPerContractUsd)}</span></Fact>
            <Fact k="Margin / contract"><span className="num">{usd(x.marginPerContract)}</span></Fact>
            <Fact k="Fees / side"><span className="num">{usd(x.feePerSide)}</span></Fact>
            {x.candidateSizes && (
              <Fact k="Size limits">
                <span className="muted num">
                  risk {x.candidateSizes.risk} · margin {x.candidateSizes.margin} · util {x.candidateSizes.util} · cap {x.candidateSizes.cap}
                </span>
              </Fact>
            )}
            {x.bindingConstraint && <Fact k="Bound by"><span className="tag neutral">{x.bindingConstraint}</span></Fact>}
            <Fact k="Free margin then"><span className="num">{usd(x.freeMargin)}</span></Fact>
          </Section>
        )}

        {x.kind === 'skip' && (
          <Section title="Why it passed">
            <Fact k="Reason"><span className="dim">{d.reason}</span></Fact>
            {x.size != null && <Fact k="Wanted size"><span className="num">×{x.size}</span></Fact>}
          </Section>
        )}
      </div>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="lbl" style={{ marginBottom: 6 }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>{children}</div>
    </div>
  );
}

function Fact({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', gap: 12, fontSize: 12.5, alignItems: 'baseline' }}>
      <span className="muted" style={{ flex: '0 0 auto' }}>{k}</span>
      <span style={{ textAlign: 'right', minWidth: 0 }}>{children}</span>
    </div>
  );
}

function Mini({ k, v, cls }: { k: string; v: string; cls?: string }) {
  return (
    <div className="card-stat" style={{ padding: '10px 12px' }}>
      <div className="k">{k}</div>
      <div className={`v num ${cls ?? ''}`} style={{ fontSize: 18 }}>{v}</div>
    </div>
  );
}

function Param({ label, help, value, suffix, step, onSave }: { label: string; help?: string; value: number; suffix?: string; step: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const dirty = parseFloat(v) !== value && v !== '';
  return (
    <div>
      <label className="lbl">{label}{suffix ? ` (${suffix})` : ''}</label>
      <div className="row" style={{ gap: 6 }}>
        <input className="input num" type="number" step={step} value={v} onChange={(e) => setV(e.target.value)} />
        {dirty && <button className="btn sm primary" onClick={() => onSave(parseFloat(v))}>Set</button>}
      </div>
      {help && <div className="muted" style={{ fontSize: 10.5, marginTop: 3 }}>{help}</div>}
    </div>
  );
}

function Toggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <div>
      <label className="lbl">{label}</label>
      <button className={`btn sm ${on ? 'buy' : ''}`} style={{ width: '100%' }} onClick={onToggle}>{on ? 'On' : 'Off'}</button>
    </div>
  );
}

// ── instruments ──────────────────────────────────────────────────────────────
function Instruments() {
  const symbolList = useMarket((s) => s.instrumentList);
  const loadStatic = useMarket((s) => s.loadStatic);
  const quotes = useMarket((s) => s.quotes);
  const [editing, setEditing] = useState<string | null>(null);
  const [im, setIm] = useState('');
  const [mm, setMm] = useState('');

  async function saveMargins(code: string) {
    try {
      await api.patch(`/api/admin/instruments/${encodeURIComponent(code)}`, {
        initialMargin: parseFloat(im),
        maintMargin: parseFloat(mm),
      });
      await loadStatic();
      setEditing(null);
      toast('success', 'Margins updated', code);
    } catch (e: any) {
      toast('error', 'Failed', e.message);
    }
  }

  return (
    <div className="panel">
      <div className="panel-head">Contract specs & margins <span className="muted" style={{ textTransform: 'none' }}>(margins are admin-tunable; disabling blocks new risk)</span></div>
      <div className="panel-body">
        <table className="tbl">
          <thead>
            <tr>
              <th>Instrument</th><th className="r">Last</th><th className="r">Size</th><th className="r">Tick value</th>
              <th className="r">Init. margin</th><th className="r">Maint. margin</th><th className="r">Fee/side</th><th>Session</th><th>Status</th><th className="r"></th>
            </tr>
          </thead>
          <tbody>
            {symbolList.map((s) => (
              <tr key={s.code}>
                <td>
                  <strong>{s.name}</strong> <span className="muted">{s.code}</span>
                  {s.micro && <span className="tag neutral" style={{ marginLeft: 5, fontSize: 9 }}>micro</span>}
                  <div className="muted" style={{ fontSize: 10 }}>{s.exchange} · {s.hoursLabel}</div>
                </td>
                <td className="r num">{fmtPrice(quotes[s.feedSymbol]?.p, s.decimals)}</td>
                <td className="r num muted">{s.contractSize.toLocaleString()} {s.unit}</td>
                <td className="r num muted">{fmtMoney(s.tickValue)}</td>
                {editing === s.code ? (
                  <>
                    <td className="r"><input className="input num" style={{ width: 90, padding: '3px 7px' }} value={im} onChange={(e) => setIm(e.target.value)} /></td>
                    <td className="r"><input className="input num" style={{ width: 90, padding: '3px 7px' }} value={mm} onChange={(e) => setMm(e.target.value)} /></td>
                  </>
                ) : (
                  <>
                    <td className="r num">{fmtMoney(s.initialMargin, 0)}</td>
                    <td className="r num">{fmtMoney(s.maintMargin, 0)}</td>
                  </>
                )}
                <td className="r num muted">{fmtMoney(s.feePerSide)}</td>
                <td>{s.open ? <span className="tag up">open</span> : <span className="tag neutral">closed</span>}</td>
                <td>{s.enabled ? <span className="tag up">enabled</span> : <span className="tag down">disabled</span>}</td>
                <td className="r">
                  <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                    {editing === s.code ? (
                      <>
                        <button className="btn xs primary" onClick={() => saveMargins(s.code)}>Save</button>
                        <button className="btn xs" onClick={() => setEditing(null)}>✕</button>
                      </>
                    ) : (
                      <button
                        className="btn xs"
                        onClick={() => {
                          setEditing(s.code);
                          setIm(String(s.initialMargin));
                          setMm(String(s.maintMargin));
                        }}
                      >
                        Margins
                      </button>
                    )}
                    <button
                      className="btn xs"
                      onClick={async () => {
                        try {
                          await api.post(`/api/admin/instruments/${encodeURIComponent(s.code)}/toggle`);
                          await loadStatic();
                        } catch (e: any) {
                          toast('error', 'Failed', e.message);
                        }
                      }}
                    >
                      {s.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── outbox ───────────────────────────────────────────────────────────────────
function Outbox() {
  const [mails, setMails] = useState<any[] | null>(null);
  useEffect(() => {
    api.get<{ mails: any[] }>('/api/admin/outbox').then((r) => setMails(r.mails)).catch((e) => toast('error', 'Load failed', e.message));
  }, []);
  return (
    <div className="panel">
      <div className="panel-head">Outgoing mail (dev delivery)</div>
      <div className="panel-body">
        {!mails && <div className="empty"><span className="spin" /></div>}
        {mails?.length === 0 && <div className="empty">No mail sent yet.</div>}
        {mails && mails.length > 0 && (
          <table className="tbl">
            <thead><tr><th>To</th><th>Subject</th><th>Link</th><th className="r">Sent</th></tr></thead>
            <tbody>
              {mails.map((m) => (
                <tr key={m.id}>
                  <td>{m.to_email}</td>
                  <td className="dim">{m.subject}</td>
                  <td>
                    {m.link && (
                      <button
                        className="btn xs"
                        onClick={async () => {
                          await navigator.clipboard.writeText(m.link).catch(() => undefined);
                          toast('success', 'Link copied');
                        }}
                      >
                        Copy link
                      </button>
                    )}
                  </td>
                  <td className="r num muted">{fmtDateTime(m.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ── settings ─────────────────────────────────────────────────────────────────
function SettingsTab() {
  const [settings, setSettings] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get<{ settings: any }>('/api/admin/settings').then((r) => setSettings(r.settings)).catch((e) => toast('error', 'Load failed', e.message));
  }, []);
  if (!settings) return <div className="empty"><span className="spin" /></div>;

  const fields: { key: string; label: string; help: string; step?: string }[] = [
    { key: 'startingCash', label: 'Starting cash (USD)', help: 'Paper balance for new accounts' },
    { key: 'commissionPerContract', label: 'Commission (USD/contract/side)', help: 'Broker commission; exchange + NFA fees are per-instrument', step: '0.05' },
    { key: 'nfaFee', label: 'NFA fee (USD/contract/side)', help: 'Regulatory fee added to every fill', step: '0.01' },
    { key: 'marginCallGraceMin', label: 'Margin call grace (minutes)', help: 'Time to resolve a margin call before forced liquidation' },
    { key: 'pollMs', label: 'Feed poll interval (ms)', help: 'How often live prices are fetched (min 2000)' },
  ];

  return (
    <div className="panel" style={{ maxWidth: 560 }}>
      <div className="panel-head">Platform settings</div>
      <div className="panel-body" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {fields.map((f) => (
          <div key={f.key}>
            <label className="lbl">{f.label}</label>
            <input
              className="input num"
              type="number"
              step={f.step ?? 'any'}
              value={settings[f.key]}
              onChange={(e) => setSettings({ ...settings, [f.key]: e.target.value === '' ? '' : Number(e.target.value) })}
            />
            <div className="muted" style={{ fontSize: 11, marginTop: 3 }}>{f.help}</div>
          </div>
        ))}
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api.put<{ settings: any }>('/api/admin/settings', settings);
              setSettings(r.settings);
              toast('success', 'Settings saved', 'Feed interval applies from the next poll.');
            } catch (e: any) {
              toast('error', 'Save failed', e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Save settings
        </button>
      </div>
    </div>
  );
}

// ── system ───────────────────────────────────────────────────────────────────
function SystemTab() {
  const [stats, setStats] = useState<any | null>(null);
  const load = () => api.get<{ stats: any }>('/api/admin/stats').then((r) => setStats(r.stats)).catch(() => undefined);
  useEffect(() => {
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  if (!stats) return <div className="empty"><span className="spin" /></div>;
  const f = stats.feed;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        <div className="card-stat"><div className="k">Users</div><div className="v num">{stats.users}</div></div>
        <div className="card-stat"><div className="k">Active sessions</div><div className="v num">{stats.activeSessions}</div></div>
        <div className="card-stat"><div className="k">Open orders</div><div className="v num">{stats.openOrders}</div></div>
        <div className="card-stat"><div className="k">Open positions</div><div className="v num">{stats.openPositions}</div></div>
        <div className="card-stat"><div className="k">Fills (24h)</div><div className="v num">{stats.fills24h}</div></div>
        <div className="card-stat"><div className="k">Margin calls</div><div className={`v num ${stats.marginCalls ? 'neg' : ''}`}>{stats.marginCalls}</div></div>
        <div className="card-stat"><div className="k">Mails sent</div><div className="v num">{stats.mailsSent}</div></div>
        <div className="card-stat"><div className="k">Uptime</div><div className="v num">{Math.floor(stats.uptimeS / 3600)}h {Math.floor((stats.uptimeS % 3600) / 60)}m</div></div>
      </div>
      <div className="panel">
        <div className="panel-head">Operations <span className="muted" style={{ textTransform: 'none' }}>(run scheduled jobs on demand)</span></div>
        <div className="panel-body" style={{ padding: 14 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {([['margin-sweep', 'Run margin sweep'], ['settle', 'Force daily settlement'], ['statements', 'Send statements'], ['roll', 'Run contract rolls']] as const).map(([op, label]) => (
              <button
                key={op}
                className="btn sm"
                onClick={async () => {
                  try {
                    await api.post(`/api/admin/ops/${op}`);
                    toast('success', 'Operation complete', label);
                  } catch (e: any) {
                    toast('error', 'Operation failed', e.message);
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="panel">
        <div className="panel-head">Market data feed</div>
        <div className="panel-body" style={{ padding: 14, fontSize: 13 }}>
          <div className="row" style={{ gap: 18, flexWrap: 'wrap' }} >
            <span>Status: {f.lastError ? <span className="tag down">degraded</span> : <span className="tag up">healthy</span>}</span>
            <span>Active source: <span className="tag admin">{f.source ?? '—'}</span></span>
            <span className="num">Polls: {f.polls}</span>
            <span className="num">Symbols: {f.symbolCount}</span>
            <span className="num">Last OK: {f.lastOkAt ? fmtDateTime(f.lastOkAt) : 'never'}</span>
            {f.lastError && <span className="neg">Last error: {f.lastError} (retrying with backoff {Math.round(f.backoffMs / 1000)}s)</span>}
          </div>
          <div className="row muted" style={{ gap: 18, flexWrap: 'wrap', fontSize: 12 }}>
            <span>Yahoo: {f.yahoo?.ok ? '✓ healthy' : f.yahoo?.lastError ? `✗ ${f.yahoo.lastError}${Date.now() < (f.yahoo.cooldownUntil ?? 0) ? ' (benched)' : ''}` : 'not yet used'}</span>
            <span>CNBC: {f.cnbc?.ok ? '✓ healthy' : f.cnbc?.lastError ? `✗ ${f.cnbc.lastError}` : 'standby'}</span>
          </div>
          <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>
            Real front-month futures prices, one batched request per poll cycle. Yahoo Finance is the primary source with automatic CNBC failover; intraday candles also accumulate server-side as a last-resort history source.
          </p>
        </div>
      </div>
    </div>
  );
}
