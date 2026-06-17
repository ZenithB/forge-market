import { toast, useMarket, useSession } from '../store';
import { fmtMoney, fmtQty } from './format';
import type { Fill, Order, Portfolio, Position, Tick } from './types';

let socket: WebSocket | null = null;
let retryMs = 1000;
let shouldRun = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

export function connectWS() {
  shouldRun = true;
  open();
}

export function disconnectWS() {
  shouldRun = false;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  socket?.close();
  socket = null;
}

function open() {
  if (!shouldRun || (socket && socket.readyState <= WebSocket.OPEN)) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${proto}://${location.host}/ws`);

  socket.onopen = () => {
    retryMs = 1000;
    useMarket.getState().setConnected(true);
    // re-sync account state after reconnects (fills may have happened while away)
    useSession.getState().refreshAccount().catch(() => undefined);
  };

  socket.onmessage = (ev) => {
    let msg: any;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    const session = useSession.getState();
    switch (msg.t) {
      case 'ticks':
        useMarket.getState().applyTicks(msg.d as Tick[]);
        break;
      case 'order': {
        const o = msg.d as Order;
        session.applyOrder(o);
        if (o.status === 'rejected') toast('error', 'Order rejected', o.reason ?? undefined);
        break;
      }
      case 'position':
        session.applyPosition(msg.d as Position);
        break;
      case 'position_closed':
        session.removePosition((msg.d as { id: number }).id);
        break;
      case 'fill': {
        const f = msg.d as Fill;
        session.applyFill(f);
        const verb = f.side === 'buy' ? 'Bought' : 'Sold';
        const pnl = f.realized_pnl ? ` · P&L ${fmtMoney(f.realized_pnl)}` : '';
        const kind = f.kind === 'liquidation' ? ' (LIQUIDATION)' : f.kind === 'tp' ? ' (take profit)' : f.kind === 'sl' ? ' (stop loss)' : '';
        toast(
          f.kind === 'liquidation' ? 'error' : 'success',
          `${verb} ${fmtQty(f.qty)} ${f.symbol}${kind}`,
          `at ${fmtMoney(f.price, 4)}${pnl}`
        );
        break;
      }
      case 'portfolio':
        session.setPortfolio(msg.d as Portfolio);
        break;
      case 'margin_call': {
        const mc = msg.d as { active: boolean; deadline?: number };
        session.setMarginCall(mc.active && mc.deadline ? { deadline: mc.deadline } : null);
        break;
      }
      case 'notice': {
        const n = msg.d as { level: string; title: string; message: string };
        toast(n.level === 'error' ? 'error' : 'info', n.title, n.message);
        break;
      }
    }
  };

  socket.onclose = () => {
    useMarket.getState().setConnected(false);
    socket = null;
    if (shouldRun) {
      reconnectTimer = setTimeout(open, retryMs);
      retryMs = Math.min(retryMs * 1.7, 15000);
    }
  };

  socket.onerror = () => socket?.close();
}
