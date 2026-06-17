import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { ZodError } from 'zod';
import { PORT, HOST, WEB_DIST, APP_NAME } from './config.js';
import { db, now } from './db.js';
import { feed } from './marketdata/feed.js';
import { engine, TradeError } from './trading/engine.js';
import { AuthError } from './auth.js';
import { setupWebSocket } from './ws.js';
import { startOps } from './trading/ops.js';
import { bot } from './trading/bot.js';
import { authRoutes } from './routes/auth.js';
import { marketRoutes } from './routes/market.js';
import { tradingRoutes } from './routes/trading.js';
import { userRoutes } from './routes/user.js';
import { adminRoutes } from './routes/admin.js';
import { gameRoutes } from './routes/game.js';

const app = Fastify({ logger: false });

// tolerate empty JSON bodies (e.g. DELETE/POST sent with a JSON content-type and no payload)
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  if (!body || (typeof body === 'string' && body.trim() === '')) return done(null, {});
  try {
    done(null, JSON.parse(body as string));
  } catch (err) {
    done(err as Error, undefined);
  }
});

await app.register(fastifyCookie);

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof ZodError) {
    return reply.code(400).send({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
  }
  if (err instanceof TradeError || err instanceof AuthError) {
    return reply.code(err.code).send({ error: err.message });
  }
  console.error('[server] unhandled error:', err);
  return reply.code(500).send({ error: 'Internal server error' });
});

authRoutes(app);
marketRoutes(app);
tradingRoutes(app);
userRoutes(app);
adminRoutes(app);
gameRoutes(app);

app.get('/api/health', async () => ({ ok: true, name: APP_NAME, time: now() }));

// Serve the built web app when available (production mode); SPA fallback.
const hasWebDist = fs.existsSync(path.join(WEB_DIST, 'index.html'));
if (hasWebDist) {
  await app.register(fastifyStatic, { root: WEB_DIST, index: ['index.html'] });
}
app.setNotFoundHandler((req, reply) => {
  if (req.url.startsWith('/api/') || req.url.startsWith('/ws')) {
    return reply.code(404).send({ error: 'Not found' });
  }
  if (hasWebDist && req.method === 'GET') {
    return (reply as any).sendFile('index.html');
  }
  return reply.code(404).send({ error: 'Web app not built. Run: npm run build (or use the Vite dev server on :5173)' });
});

// Periodic equity snapshots → portfolio performance chart
setInterval(() => {
  try {
    const users = db.prepare('SELECT id FROM users').all() as { id: number }[];
    const ts = Math.floor(now() / 300) * 300; // 5-minute buckets
    const stmt = db.prepare('INSERT OR REPLACE INTO equity_snapshots (user_id, ts, equity) VALUES (?, ?, ?)');
    for (const u of users) {
      try {
        stmt.run(u.id, ts, engine.portfolio(u.id).equity);
      } catch { /* skip while feed warms up */ }
    }
  } catch (err) {
    console.error('[snapshots] failed', err);
  }
}, 60_000).unref();

await app.listen({ port: PORT, host: HOST });
setupWebSocket(app.server);
feed.start();
startOps();
setTimeout(() => bot.start(), 12_000); // let the feed warm before the AI trades

console.log(`\n${APP_NAME} server listening on http://${HOST}:${PORT}`);
console.log(hasWebDist ? '  serving built web app from web/dist' : '  web app not built — use Vite dev server (npm run dev) on http://localhost:5173');
