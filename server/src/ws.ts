import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import { feed } from './marketdata/feed.js';
import { engine } from './trading/engine.js';
import { userFromToken } from './auth.js';
import { COOKIE_NAME } from './config.js';
import type { EngineEvent, Quote } from './types.js';

interface Client {
  ws: WebSocket;
  userId: number;
  alive: boolean;
}

/** Compact tick wire format to keep payloads tiny. */
function packTick(q: Quote) {
  return {
    s: q.symbol,
    p: q.price,
    pc: q.prevClose,
    cp: q.changePct,
    h: q.dayHigh,
    l: q.dayLow,
    v: q.volume,
    t: q.time,
    st: q.stale ? 1 : 0,
    lu: q.limitUp,
    ld: q.limitDown,
  };
}

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Set<Client>();

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    // authenticate via session cookie
    const cookies = Object.fromEntries(
      (req.headers.cookie ?? '').split(';').map((c) => {
        const i = c.indexOf('=');
        return [c.slice(0, i).trim(), decodeURIComponent(c.slice(i + 1))];
      })
    );
    const user = userFromToken(cookies[COOKIE_NAME]);
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const client: Client = { ws, userId: user.id, alive: true };
      clients.add(client);
      ws.on('pong', () => (client.alive = true));
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          if (msg?.t === 'ping') ws.send('{"t":"pong"}');
        } catch {
          /* ignore malformed frames */
        }
      });
      ws.on('close', () => clients.delete(client));
      ws.on('error', () => clients.delete(client));
      // initial snapshot so the UI is live immediately
      ws.send(JSON.stringify({ t: 'ticks', d: [...feed.quotes.values()].map(packTick) }));
    });
  });

  // fan out price ticks to every connected client
  feed.on('ticks', (quotes: Quote[]) => {
    if (clients.size === 0) return;
    const payload = JSON.stringify({ t: 'ticks', d: quotes.map(packTick) });
    for (const c of clients) {
      if (c.ws.readyState === WebSocket.OPEN) c.ws.send(payload);
    }
  });

  // fan out engine events to the owning user
  engine.on('event', (ev: EngineEvent) => {
    const payload = JSON.stringify({ t: ev.type, d: ev.data });
    for (const c of clients) {
      if (c.userId === ev.userId && c.ws.readyState === WebSocket.OPEN) c.ws.send(payload);
    }
  });

  // liveness ping
  const interval = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        c.ws.terminate();
        clients.delete(c);
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }, 30_000);
  wss.on('close', () => clearInterval(interval));

  return { wss, clientCount: () => clients.size };
}
