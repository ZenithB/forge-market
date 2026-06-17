import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { db, now } from '../db.js';
import { getInstrument } from '../marketdata/instruments.js';

export function userRoutes(app: FastifyInstance) {
  // ── customizable dashboard layout ─────────────────────────────────────────
  app.get('/api/me/dashboard', async (req) => {
    const user = requireUser(req);
    const row = db.prepare('SELECT data FROM dashboards WHERE user_id = ?').get(user.id) as { data: string } | undefined;
    return { dashboard: row ? JSON.parse(row.data) : null };
  });

  app.put('/api/me/dashboard', async (req) => {
    const user = requireUser(req);
    const body = z
      .object({
        widgets: z.array(z.string().max(40)).max(30),
        layout: z.array(
          z.object({
            i: z.string().max(40),
            x: z.number().int().min(0).max(48),
            y: z.number().int().min(0).max(500),
            w: z.number().int().min(1).max(48),
            h: z.number().int().min(1).max(100),
          })
        ).max(30),
      })
      .parse(req.body);
    db.prepare(
      'INSERT INTO dashboards (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'
    ).run(user.id, JSON.stringify(body), now());
    return { ok: true };
  });

  // ── watchlist ─────────────────────────────────────────────────────────────
  app.get('/api/me/watchlist', async (req) => {
    const user = requireUser(req);
    const rows = db.prepare('SELECT symbol FROM watchlist WHERE user_id = ? ORDER BY created_at').all(user.id) as { symbol: string }[];
    return { watchlist: rows.map((r) => r.symbol) };
  });

  app.post('/api/me/watchlist/:symbol', async (req) => {
    const user = requireUser(req);
    const { symbol } = z.object({ symbol: z.string() }).parse(req.params);
    if (!getInstrument(symbol)) return { ok: false };
    db.prepare('INSERT OR IGNORE INTO watchlist (user_id, symbol, created_at) VALUES (?, ?, ?)').run(user.id, symbol, now());
    return { ok: true };
  });

  app.delete('/api/me/watchlist/:symbol', async (req) => {
    const user = requireUser(req);
    const { symbol } = z.object({ symbol: z.string() }).parse(req.params);
    db.prepare('DELETE FROM watchlist WHERE user_id = ? AND symbol = ?').run(user.id, symbol);
    return { ok: true };
  });
}
