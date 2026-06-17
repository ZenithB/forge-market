import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { fmtDateTime, fmtMoney, fmtPrice, fmtQty, fmtSignedMoney, pnlClass } from '../lib/format';
import { toast, useMarket, useSession, useUI } from '../store';
import type { Position } from '../lib/types';
import Modal from './Modal';

type Tab = 'positions' | 'orders' | 'history' | 'fills' | 'ledger';

export default function PositionsPanel({ initialTab = 'positions' }: { initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const positions = useSession((s) => s.positions);
  const openOrders = useSession((s) => s.openOrders);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'positions', label: `Positions (${positions.length})` },
    { id: 'orders', label: `Open Orders (${openOrders.length})` },
    { id: 'history', label: 'Order History' },
    { id: 'fills', label: 'Trades' },
    { id: 'ledger', label: 'Ledger' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="row" style={{ padding: '6px 10px', gap: 2, borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            className="btn ghost xs"
            style={tab === t.id ? { color: 'var(--copper-50)', background: 'rgba(178,81,8,0.18)' } : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
        {tab === 'positions' && <PositionsTable />}
        {tab === 'orders' && <OpenOrdersTable />}
        {tab === 'history' && <OrderHistoryTable />}
        {tab === 'fills' && <FillsTable />}
        {tab === 'ledger' && <LedgerTable />}
      </div>
    </div>
  );
}

function PositionsTable() {
  const positions = useSession((s) => s.positions);
  const instruments = useMarket((s) => s.instruments);
  const quotes = useMarket((s) => s.quotes);
  const selectSymbol = useUI((s) => s.selectSymbol);
  const [editPos, setEditPos] = useState<Position | null>(null);
  const [closePos, setClosePos] = useState<Position | null>(null);

  if (positions.length === 0) return <div className="empty">No open positions — place a trade to get started.</div>;

  return (
    <>
      <table className="tbl">
        <thead>
          <tr>
            <th>Instrument</th><th>Side</th><th className="r">Contracts</th><th className="r">Entry*</th><th className="r">Mark</th>
            <th className="r">Notional</th><th className="r">Init. / Maint. req</th><th className="r">TP / SL</th>
            <th className="r">Unrealized P&L</th><th className="r"></th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => {
            const meta = instruments[p.symbol];
            const q = meta ? quotes[meta.feedSymbol] : undefined;
            const dec = meta?.decimals ?? 2;
            const upnl = q && meta ? (q.p - p.entry_price) * (p.side === 'long' ? 1 : -1) * meta.contractSize * p.qty : null;
            const notional = q && meta ? q.p * meta.contractSize * p.qty : null;
            return (
              <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => selectSymbol(p.symbol)}>
                <td>
                  <strong>{meta?.name ?? p.symbol}</strong> <span className="muted">{p.symbol}</span>
                  {meta && !meta.open && <span className="tag neutral" style={{ marginLeft: 6 }}>closed</span>}
                </td>
                <td><span className={`tag ${p.side}`}>{p.side}</span></td>
                <td className="r num" style={{ fontWeight: 650 }}>×{p.qty}</td>
                <td className="r num">{fmtPrice(p.entry_price, dec)}</td>
                <td className="r num">{fmtPrice(q?.p, dec)}</td>
                <td className="r num muted">{fmtMoney(notional, 0)}</td>
                <td className="r num">{fmtMoney(p.margin, 0)} / {fmtMoney(p.maint_req ?? (meta ? meta.maintMargin * p.qty : null), 0)}</td>
                <td className="r num" style={{ fontSize: 11.5 }}>
                  <span className="pos">{p.tp_price ? fmtPrice(p.tp_price, dec) : '—'}</span>
                  {' / '}
                  <span className="neg">{p.sl_price ? fmtPrice(p.sl_price, dec) : '—'}</span>
                </td>
                <td className={`r num ${pnlClass(upnl)}`} style={{ fontWeight: 650 }}>{fmtSignedMoney(upnl)}</td>
                <td className="r" onClick={(e) => e.stopPropagation()}>
                  <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                    <button className="btn xs" onClick={() => setEditPos(p)}>TP/SL</button>
                    <button className="btn xs danger" onClick={() => setClosePos(p)}>Close</button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="muted" style={{ padding: '6px 10px', fontSize: 10.5 }}>* entry rebases to the settle price at each daily mark-to-market</div>
      {editPos && <TpSlModal pos={editPos} onClose={() => setEditPos(null)} />}
      {closePos && <CloseModal pos={closePos} onClose={() => setClosePos(null)} />}
    </>
  );
}

function TpSlModal({ pos, onClose }: { pos: Position; onClose: () => void }) {
  const meta = useMarket((s) => s.instruments[pos.symbol]);
  const [tp, setTp] = useState(pos.tp_price?.toString() ?? '');
  const [sl, setSl] = useState(pos.sl_price?.toString() ?? '');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await api.patch(`/api/positions/${pos.id}`, {
        tpPrice: tp ? parseFloat(tp) : null,
        slPrice: sl ? parseFloat(sl) : null,
      });
      toast('success', 'TP/SL updated', `${meta?.name ?? pos.symbol} ${pos.side} (snapped to tick)`);
      onClose();
    } catch (err: any) {
      toast('error', 'Update failed', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`TP / SL — ${meta?.name ?? pos.symbol} (${pos.side} ×${pos.qty})`} onClose={onClose}>
      <div>
        <label className="lbl">Take profit price {pos.side === 'long' ? '(above entry)' : '(below entry)'}</label>
        <input className="input num" inputMode="decimal" value={tp} onChange={(e) => setTp(e.target.value)} placeholder="leave empty to clear" />
      </div>
      <div>
        <label className="lbl">Stop loss price {pos.side === 'long' ? '(below entry)' : '(above entry)'}</label>
        <input className="input num" inputMode="decimal" value={sl} onChange={(e) => setSl(e.target.value)} placeholder="leave empty to clear" />
      </div>
      {meta && <div className="muted" style={{ fontSize: 11.5 }}>Prices snap to the {meta.tickSize} tick grid. SL fills like a stop (can slip); TP fills at its price.</div>}
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? <span className="spin" /> : 'Save'}</button>
      </div>
    </Modal>
  );
}

function CloseModal({ pos, onClose }: { pos: Position; onClose: () => void }) {
  const meta = useMarket((s) => s.instruments[pos.symbol]);
  const quote = useMarket((s) => (meta ? s.quotes[meta.feedSymbol] : undefined));
  const [qty, setQty] = useState(pos.qty);
  const [busy, setBusy] = useState(false);
  const upnl = quote && meta ? (quote.p - pos.entry_price) * (pos.side === 'long' ? 1 : -1) * meta.contractSize * qty : null;

  async function close() {
    setBusy(true);
    try {
      await api.post(`/api/positions/${pos.id}/close`, qty === pos.qty ? {} : { qty });
      if (meta && !meta.open) toast('info', 'Close queued', 'Market is closed — the order fills at the next open.');
      onClose();
    } catch (err: any) {
      toast('error', 'Close failed', err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={`Close ${meta?.name ?? pos.symbol} ${pos.side}`} onClose={onClose}>
      <div>
        <label className="lbl">Contracts to close (of {pos.qty})</label>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn sm" onClick={() => setQty((c) => Math.max(1, c - 1))}>−</button>
          <input
            className="input num" style={{ textAlign: 'center', fontWeight: 700 }}
            inputMode="numeric" value={qty}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10);
              setQty(Number.isFinite(v) ? Math.max(1, Math.min(pos.qty, v)) : 1);
            }}
          />
          <button className="btn sm" onClick={() => setQty((c) => Math.min(pos.qty, c + 1))}>+</button>
          <button className="btn sm" onClick={() => setQty(pos.qty)}>All</button>
        </div>
      </div>
      <div className="num" style={{ fontSize: 13 }}>
        Closing <strong>×{qty}</strong> at market{quote && meta && <> (~{fmtPrice(quote.p, meta.decimals)}, spread applies)</>}
        {upnl != null && (
          <div style={{ marginTop: 6 }}>
            Estimated realized P&L: <strong className={pnlClass(upnl)}>{fmtSignedMoney(upnl)}</strong>
          </div>
        )}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn sell" disabled={busy} onClick={close}>{busy ? <span className="spin" /> : `Close ×${qty}`}</button>
      </div>
    </Modal>
  );
}

function OpenOrdersTable() {
  const openOrders = useSession((s) => s.openOrders);
  const instruments = useMarket((s) => s.instruments);
  if (openOrders.length === 0) return <div className="empty">No open orders.</div>;
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Instrument</th><th>Side</th><th>Type</th><th className="r">Contracts</th><th className="r">Limit</th>
          <th className="r">Stop</th><th>Note</th><th className="r">Placed</th><th className="r"></th>
        </tr>
      </thead>
      <tbody>
        {openOrders.map((o) => {
          const meta = instruments[o.symbol];
          const dec = meta?.decimals ?? 2;
          return (
            <tr key={o.id}>
              <td><strong>{meta?.name ?? o.symbol}</strong></td>
              <td><span className={`tag ${o.side}`}>{o.side}</span></td>
              <td className="dim">{o.type.replace('_', '-')}{o.reduce_only ? ' · RO' : ''}</td>
              <td className="r num">×{o.qty}</td>
              <td className="r num">{o.limit_price ? fmtPrice(o.limit_price, dec) : '—'}</td>
              <td className="r num">{o.stop_price ? fmtPrice(o.stop_price, dec) : '—'}</td>
              <td className="muted" style={{ fontSize: 11.5 }}>{o.reason ?? ''}</td>
              <td className="r num muted">{fmtDateTime(o.created_at)}</td>
              <td className="r">
                <button
                  className="btn xs danger"
                  onClick={async () => {
                    try {
                      await api.del(`/api/orders/${o.id}`);
                      toast('info', 'Order canceled');
                    } catch (err: any) {
                      toast('error', 'Cancel failed', err.message);
                    }
                  }}
                >
                  Cancel
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function OrderHistoryTable() {
  const [orders, setOrders] = useState<any[] | null>(null);
  const instruments = useMarket((s) => s.instruments);
  const fills = useSession((s) => s.fills);
  const openOrders = useSession((s) => s.openOrders);
  useEffect(() => {
    api.get<{ orders: any[] }>('/api/orders?status=all').then((r) => setOrders(r.orders)).catch(() => setOrders([]));
  }, [fills.length, openOrders.length]);
  if (!orders) return <div className="empty"><span className="spin" /></div>;
  if (orders.length === 0) return <div className="empty">No orders yet.</div>;
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Instrument</th><th>Side</th><th>Type</th><th className="r">Qty</th><th className="r">Avg fill</th>
          <th>Status</th><th>Note</th><th className="r">Updated</th>
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => {
          const meta = instruments[o.symbol];
          return (
            <tr key={o.id}>
              <td><strong>{meta?.name ?? o.symbol}</strong></td>
              <td><span className={`tag ${o.side}`}>{o.side}</span></td>
              <td className="dim">{o.type.replace('_', '-')}</td>
              <td className="r num">×{fmtQty(o.qty, 4)}</td>
              <td className="r num">{o.avg_fill_price ? fmtPrice(o.avg_fill_price, meta?.decimals ?? 2) : '—'}</td>
              <td>
                <span className={`tag ${o.status === 'filled' ? 'up' : o.status === 'rejected' ? 'down' : o.status === 'open' ? 'open' : 'neutral'}`}>{o.status}</span>
              </td>
              <td className="muted" style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.reason ?? ''}</td>
              <td className="r num muted">{fmtDateTime(o.updated_at)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function FillsTable() {
  const fills = useSession((s) => s.fills);
  const instruments = useMarket((s) => s.instruments);
  if (fills.length === 0) return <div className="empty">No trades yet.</div>;
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Instrument</th><th>Side</th><th>Kind</th><th className="r">Qty</th><th className="r">Price</th>
          <th className="r">Fees</th><th className="r">Realized P&L</th><th className="r">Time</th>
        </tr>
      </thead>
      <tbody>
        {fills.map((f) => {
          const meta = instruments[f.symbol];
          return (
            <tr key={f.id}>
              <td><strong>{meta?.name ?? f.symbol}</strong></td>
              <td><span className={`tag ${f.side}`}>{f.side}</span></td>
              <td><span className={`tag ${f.kind === 'liquidation' ? 'down' : 'neutral'}`}>{f.kind}</span></td>
              <td className="r num">×{fmtQty(f.qty, 4)}</td>
              <td className="r num">{fmtPrice(f.price, meta?.decimals ?? 2)}</td>
              <td className="r num muted">{fmtMoney(f.fee)}</td>
              <td className={`r num ${pnlClass(f.realized_pnl)}`} style={{ fontWeight: 600 }}>{f.realized_pnl ? fmtSignedMoney(f.realized_pnl) : '—'}</td>
              <td className="r num muted">{fmtDateTime(f.created_at)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function LedgerTable() {
  const ledger = useSession((s) => s.ledger);
  if (ledger.length === 0) return <div className="empty">No transactions yet.</div>;
  return (
    <table className="tbl">
      <thead>
        <tr><th>Type</th><th>Note</th><th className="r">Amount</th><th className="r">Balance after</th><th className="r">Time</th></tr>
      </thead>
      <tbody>
        {ledger.map((e) => (
          <tr key={e.id}>
            <td><span className={`tag ${e.type === 'settlement' ? 'admin' : e.type === 'realized_pnl' ? 'open' : 'neutral'}`}>{e.type}</span></td>
            <td className="muted" style={{ maxWidth: 340, overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.note}</td>
            <td className={`r num ${pnlClass(e.amount)}`}>{fmtSignedMoney(e.amount)}</td>
            <td className="r num">{fmtMoney(e.balance_after)}</td>
            <td className="r num muted">{fmtDateTime(e.created_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
