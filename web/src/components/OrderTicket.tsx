import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { fmtMoney, fmtPrice, fmtQty } from '../lib/format';
import { toast, useMarket, useQuote, useSession } from '../store';
import type { Order } from '../lib/types';
import Icon from './Icon';

const ORDER_TYPES = [
  { id: 'market', label: 'Market' },
  { id: 'limit', label: 'Limit' },
  { id: 'stop', label: 'Stop' },
  { id: 'stop_limit', label: 'Stop-Limit' },
] as const;
type OType = (typeof ORDER_TYPES)[number]['id'];

export default function OrderTicket({ symbol }: { symbol: string }) {
  const meta = useMarket((s) => s.instruments[symbol]);
  const quote = useQuote(symbol);
  const portfolio = useSession((s) => s.portfolio);
  const marginCall = useSession((s) => s.marginCall);
  const position = useSession((s) => s.positions.find((p) => p.symbol === symbol));
  const positions = useSession((s) => s.positions);
  const quotes = useMarket((s) => s.quotes);
  const instruments = useMarket((s) => s.instruments);

  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [type, setType] = useState<OType>('market');
  const [contracts, setContracts] = useState(1);
  const [limitStr, setLimitStr] = useState('');
  const [stopStr, setStopStr] = useState('');
  const [reduceOnly, setReduceOnly] = useState(false);
  const [useTpSl, setUseTpSl] = useState(false);
  const [tpStr, setTpStr] = useState('');
  const [slStr, setSlStr] = useState('');
  const [busy, setBusy] = useState(false);

  const mark = quote?.p ?? null;
  const dec = meta?.decimals ?? 2;

  // live equity (client-side from ticks) → free margin
  const liveEquity = useMemo(() => {
    if (!portfolio) return null;
    let upnl = 0;
    for (const p of positions) {
      const m = instruments[p.symbol];
      const q = m ? quotes[m.feedSymbol] : undefined;
      if (m && q) upnl += (q.p - p.entry_price) * (p.side === 'long' ? 1 : -1) * m.contractSize * p.qty;
    }
    return portfolio.cash + upnl;
  }, [portfolio, positions, quotes, instruments]);
  const freeMargin = liveEquity != null && portfolio ? liveEquity - portfolio.initialReq : null;

  const refPrice = useMemo(() => {
    if (type === 'limit' || type === 'stop_limit') return parseFloat(limitStr) || mark || 0;
    if (type === 'stop') return parseFloat(stopStr) || mark || 0;
    return mark ?? 0;
  }, [type, limitStr, stopStr, mark]);

  // execution estimate for market-style fills: half-spread + impact, vs the mark
  const estFill = useMemo(() => {
    if (!meta || !mark || type === 'limit' || type === 'stop_limit') return refPrice;
    const dir = side === 'buy' ? 1 : -1;
    const half = Math.ceil(meta.spreadTicks / 2) * meta.tickSize;
    const impact = Math.floor(Math.sqrt(Math.max(contracts, 1)) * 0.4) * meta.tickSize; // indicative
    const base = type === 'stop' ? parseFloat(stopStr) || mark : mark;
    return base + dir * (half + impact);
  }, [meta, mark, type, side, contracts, stopStr, refPrice]);

  const notional = meta ? contracts * meta.contractSize * (refPrice || 0) : 0;
  const marginReq = meta ? contracts * meta.initialMargin : 0;
  const fee = meta ? contracts * meta.feePerSide : 0;
  const insufficient = !reduceOnly && freeMargin != null && marginReq + fee > freeMargin + 1e-9;
  const limitLocked =
    quote?.lu != null && ((side === 'buy' && quote.p >= quote.lu) || (side === 'sell' && quote.ld != null && quote.p <= quote.ld));

  useEffect(() => {
    setContracts(1);
    setLimitStr('');
    setStopStr('');
    setTpStr('');
    setSlStr('');
    setReduceOnly(false);
  }, [symbol]);

  useEffect(() => {
    if (mark == null || !meta) return;
    if ((type === 'limit' || type === 'stop_limit') && !limitStr) setLimitStr(mark.toFixed(dec));
    if ((type === 'stop' || type === 'stop_limit') && !stopStr) {
      const off = side === 'buy' ? 1.005 : 0.995;
      setStopStr((mark * off).toFixed(dec));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  const maxContracts = useMemo(() => {
    if (!meta || freeMargin == null) return 0;
    return Math.max(0, Math.floor(freeMargin / (meta.initialMargin + meta.feePerSide)));
  }, [meta, freeMargin]);

  async function submit() {
    if (!meta || mark == null) return;
    setBusy(true);
    try {
      const body: any = { symbol, side, type, qty: contracts, reduceOnly };
      if (type === 'limit' || type === 'stop_limit') body.limitPrice = parseFloat(limitStr);
      if (type === 'stop' || type === 'stop_limit') body.stopPrice = parseFloat(stopStr);
      if (useTpSl && tpStr) body.tpPrice = parseFloat(tpStr);
      if (useTpSl && slStr) body.slPrice = parseFloat(slStr);
      const { order } = await api.post<{ order: Order }>('/api/orders', body);
      if (order.status === 'rejected') {
        toast('error', 'Order rejected', order.reason ?? undefined);
      } else if (order.status === 'open') {
        toast(
          order.reason?.startsWith('Queued') ? 'info' : 'success',
          order.reason?.startsWith('Queued') ? 'Order queued for the open' : 'Order placed',
          `${side.toUpperCase()} ×${order.qty} ${meta.name} (${ORDER_TYPES.find((t) => t.id === type)?.label})`
        );
      }
    } catch (err: any) {
      toast('error', 'Order failed', err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!meta) return <div className="empty">Loading…</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12, overflow: 'auto', height: '100%' }}>
      {marginCall && (
        <div style={{ background: 'var(--down-dim)', border: '1px solid var(--down)', borderRadius: 8, padding: '8px 10px', fontSize: 12 }} className="neg">
          <Icon name="warning" size={12} style={{ marginRight: 5 }} /> MARGIN CALL — only risk-reducing orders are accepted.
        </div>
      )}
      {!meta.open && (
        <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-strong)', borderRadius: 8, padding: '8px 10px', fontSize: 12 }} className="dim">
          <Icon name="pause" size={11} style={{ marginRight: 5 }} /> Market closed — opens in {meta.minutesToOpen >= 60 ? `${Math.floor(meta.minutesToOpen / 60)}h ${meta.minutesToOpen % 60}m` : `${meta.minutesToOpen}m`}. Orders queue for the open.
          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{meta.hoursLabel}</div>
        </div>
      )}
      {limitLocked && (
        <div style={{ background: 'var(--down-dim)', border: '1px solid var(--down)', borderRadius: 8, padding: '8px 10px', fontSize: 12 }} className="neg">
          <Icon name="ban" size={12} style={{ marginRight: 5 }} /> LIMIT {side === 'buy' ? 'UP' : 'DOWN'} — market is locked at the daily price limit; {side} orders cannot fill.
        </div>
      )}

      <div className="seg">
        <button className={side === 'buy' ? 'active buy' : ''} onClick={() => setSide('buy')}>Buy / Long</button>
        <button className={side === 'sell' ? 'active sell' : ''} onClick={() => setSide('sell')}>Sell / Short</button>
      </div>

      <div className="seg">
        {ORDER_TYPES.map((t) => (
          <button key={t.id} className={type === t.id ? 'active' : ''} onClick={() => setType(t.id)}>{t.label}</button>
        ))}
      </div>

      {(type === 'stop' || type === 'stop_limit') && (
        <div>
          <label className="lbl">Stop (trigger) price</label>
          <input className="input num" inputMode="decimal" value={stopStr} onChange={(e) => setStopStr(e.target.value)} placeholder={mark ? mark.toFixed(dec) : ''} />
        </div>
      )}
      {(type === 'limit' || type === 'stop_limit') && (
        <div>
          <label className="lbl">Limit price</label>
          <input className="input num" inputMode="decimal" value={limitStr} onChange={(e) => setLimitStr(e.target.value)} placeholder={mark ? mark.toFixed(dec) : ''} />
        </div>
      )}

      {/* contracts stepper */}
      <div>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
          <label className="lbl" style={{ margin: 0 }}>Contracts</label>
          <span className="muted num" style={{ fontSize: 11 }}>max {maxContracts}</span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn sm" onClick={() => setContracts((c) => Math.max(1, c - 1))}>−</button>
          <input
            className="input num"
            style={{ textAlign: 'center', fontWeight: 700, fontSize: 15 }}
            inputMode="numeric"
            value={contracts}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10);
              setContracts(Number.isFinite(v) ? Math.max(1, Math.min(500, v)) : 1);
            }}
          />
          <button className="btn sm" onClick={() => setContracts((c) => Math.min(500, c + 1))}>+</button>
        </div>
        <div className="row" style={{ marginTop: 6, gap: 4 }}>
          {[1, 2, 5, 10].map((n) => (
            <button key={n} className="btn ghost xs grow" onClick={() => setContracts(n)}>{n}</button>
          ))}
          <button className="btn ghost xs grow" disabled={maxContracts < 1} onClick={() => setContracts(Math.min(500, maxContracts))}>Max</button>
        </div>
        <div className="muted num" style={{ fontSize: 11.5, marginTop: 5 }}>
          {contracts} × {fmtQty(meta.contractSize)} {meta.unit} = {fmtQty(contracts * meta.contractSize)} {meta.unit} · notional ≈ {fmtMoney(notional, 0)}
        </div>
      </div>

      <label className="row" style={{ cursor: 'pointer', fontSize: 12.5, gap: 7 }}>
        <input type="checkbox" checked={useTpSl} onChange={(e) => setUseTpSl(e.target.checked)} />
        <span className="dim">Take profit / Stop loss</span>
      </label>
      {useTpSl && (
        <div className="row" style={{ gap: 8 }}>
          <div className="grow">
            <label className="lbl">TP price</label>
            <input className="input num" inputMode="decimal" value={tpStr} onChange={(e) => setTpStr(e.target.value)} placeholder={side === 'buy' ? '> entry' : '< entry'} />
          </div>
          <div className="grow">
            <label className="lbl">SL price</label>
            <input className="input num" inputMode="decimal" value={slStr} onChange={(e) => setSlStr(e.target.value)} placeholder={side === 'buy' ? '< entry' : '> entry'} />
          </div>
        </div>
      )}

      <label className="row" style={{ cursor: 'pointer', fontSize: 12.5, gap: 7 }} title="Only reduces an existing opposite position; never opens a new one">
        <input type="checkbox" checked={reduceOnly} onChange={(e) => setReduceOnly(e.target.checked)} />
        <span className="dim">Reduce-only</span>
      </label>

      {/* contract spec + estimates */}
      <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 11px', fontSize: 12 }} className="num">
        <Row k="Mark price" v={fmtPrice(mark, dec)} />
        {type !== 'limit' && type !== 'stop_limit' && <Row k="Est. fill (spread + impact)" v={fmtPrice(estFill, dec)} />}
        <Row k="Initial margin" v={fmtMoney(reduceOnly ? 0 : marginReq)} warn={insufficient} />
        <Row k="Maintenance margin" v={fmtMoney(contracts * meta.maintMargin)} />
        <Row k={`Fees (${contracts} × ${fmtMoney(meta.feePerSide)})`} v={fmtMoney(fee)} />
        <Row k="Free margin" v={fmtMoney(freeMargin)} />
        {position && <Row k="Open position" v={`${position.side === 'long' ? '▲' : '▼'} ×${position.qty} @ ${fmtPrice(position.entry_price, dec)}`} />}
        <div style={{ borderTop: '1px solid var(--border)', margin: '6px 0' }} />
        <Row k="Tick size / value" v={`${meta.tickSize} = ${fmtMoney(meta.tickValue)}`} />
        {meta.contractName && <Row k="Front month" v={meta.contractName.replace(meta.name, '').trim() || meta.contractName} />}
        {meta.expiry && <Row k="Expires" v={`${meta.expiry}${daysTo(meta.expiry) != null ? ` (${daysTo(meta.expiry)}d)` : ''}`} />}
      </div>

      {meta.expiry && daysTo(meta.expiry) != null && daysTo(meta.expiry)! <= 6 && (
        <div className="dim" style={{ fontSize: 11.5 }}>
          <Icon name="refresh" size={11} style={{ marginRight: 5 }} /> Front month expires soon — open positions auto-roll to the next contract (round-trip fees apply).
        </div>
      )}
      {insufficient && <div className="neg" style={{ fontSize: 12 }}>Insufficient free margin for {contracts} contract{contracts > 1 ? 's' : ''}.</div>}

      <button
        className={`btn ${side}`}
        style={{ padding: '11px 14px', fontSize: 14.5, fontWeight: 700 }}
        disabled={busy || mark == null || insufficient || (limitLocked && type === 'market')}
        onClick={submit}
      >
        {busy ? <span className="spin" /> : `${side === 'buy' ? 'Buy' : 'Sell'} ${contracts} ${meta.code}${meta.open ? '' : ' (queue)'}`}
      </button>
    </div>
  );
}

function daysTo(iso: string): number | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.ceil((t - Date.now()) / 86400_000));
}

function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', padding: '2px 0' }}>
      <span className="muted">{k}</span>
      <span className={warn ? 'neg' : undefined} style={{ fontWeight: 600 }}>{v}</span>
    </div>
  );
}
