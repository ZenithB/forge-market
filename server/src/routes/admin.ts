import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAdmin, createMagicLink } from '../auth.js';
import { db, now, getSettings, setSettings } from '../db.js';
import { engine, TradeError } from '../trading/engine.js';
import { marginSweep, settlementSweep, statementSweep, rollSweep } from '../trading/ops.js';
import { feed } from '../marketdata/feed.js';
import { bot } from '../trading/bot.js';
import { getInstrument } from '../marketdata/instruments.js';
import { sendMagicLink } from '../mailer.js';
import { APP_URL } from '../config.js';
import type { UserRow } from '../types.js';

export function adminRoutes(app: FastifyInstance) {
  app.get('/api/admin/users', async (req) => {
    requireAdmin(req);
    const users = db.prepare('SELECT * FROM users ORDER BY id').all() as UserRow[];
    return {
      users: users.map((u) => {
        let equity = u.cash;
        let openPositions = 0;
        try {
          equity = engine.portfolio(u.id).equity;
          openPositions = engine.positions(u.id).length;
        } catch { /* feed warming up */ }
        return {
          id: u.id, email: u.email, username: u.username, role: u.role, cash: u.cash,
          equity, openPositions, disabled: !!u.disabled, createdAt: u.created_at, lastLoginAt: u.last_login_at,
          inMarginCall: !!u.margin_call_at, isBot: !!u.is_bot,
        };
      }),
    };
  });

  app.get('/api/admin/users/:id', async (req) => {
    requireAdmin(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!user) throw new TradeError('User not found', 404);
    return {
      user: { ...user, password_hash: undefined, disabled: !!user.disabled },
      portfolio: engine.portfolio(id),
      positions: engine.positions(id).map((p) => engine.getPosition(p.id)),
      orders: db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(id),
      fills: db.prepare('SELECT * FROM fills WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(id),
      ledger: db.prepare('SELECT * FROM ledger WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(id),
    };
  });

  app.patch('/api/admin/users/:id', async (req) => {
    const admin = requireAdmin(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ disabled: z.boolean().optional(), role: z.enum(['user', 'admin']).optional() }).parse(req.body);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!user) throw new TradeError('User not found', 404);

    if (body.disabled !== undefined) {
      if (id === admin.id) throw new TradeError('You cannot disable your own account');
      db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(body.disabled ? 1 : 0, id);
      if (body.disabled) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    if (body.role !== undefined) {
      if (id === admin.id && body.role !== 'admin') throw new TradeError('You cannot demote your own account');
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, id);
    }
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
    return { user: { ...updated, password_hash: undefined, disabled: !!updated.disabled } };
  });

  app.post('/api/admin/users/:id/adjust-cash', async (req) => {
    requireAdmin(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const { amount, note } = z.object({ amount: z.number().finite(), note: z.string().max(200).optional() }).parse(req.body);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!user) throw new TradeError('User not found', 404);
    const newCash = Math.round((user.cash + amount) * 100) / 100;
    const t = now();
    db.transaction(() => {
      db.prepare('UPDATE users SET cash = ? WHERE id = ?').run(newCash, id);
      db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id, 'adjustment', amount, newCash, note || 'Admin balance adjustment', t
      );
    })();
    try {
      engine.emitAll([{ userId: id, type: 'portfolio', data: engine.portfolio(id) }]);
    } catch { /* feed warming */ }
    return { cash: newCash };
  });

  app.delete('/api/admin/users/:id', async (req) => {
    const admin = requireAdmin(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    if (id === admin.id) throw new TradeError('You cannot delete your own account');
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!user) throw new TradeError('User not found', 404);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { ok: true };
  });

  app.post('/api/admin/users/:id/magic-link', async (req) => {
    requireAdmin(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!user) throw new TradeError('User not found', 404);
    const token = createMagicLink(user.email);
    const origin = APP_URL || `${req.protocol}://${req.headers.host}`;
    const link = `${origin}/api/auth/verify?token=${token}`;
    sendMagicLink(user.email, link);
    return { link };
  });

  app.post('/api/admin/positions/:id/close', async (req) => {
    requireAdmin(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const pos = db.prepare('SELECT * FROM positions WHERE id = ?').get(id) as any;
    if (!pos) throw new TradeError('Position not found', 404);
    engine.closePosition(pos.user_id, id);
    return { ok: true };
  });

  app.get('/api/admin/outbox', async (req) => {
    requireAdmin(req);
    const mails = db.prepare('SELECT id, to_email, subject, html, link, created_at FROM outbox ORDER BY id DESC LIMIT 100').all();
    return { mails };
  });

  app.get('/api/admin/settings', async (req) => {
    requireAdmin(req);
    return { settings: getSettings() };
  });

  app.put('/api/admin/settings', async (req) => {
    requireAdmin(req);
    const body = z
      .object({
        startingCash: z.number().min(0).max(1e9).optional(),
        commissionPerContract: z.number().min(0).max(100).optional(),
        nfaFee: z.number().min(0).max(10).optional(),
        marginCallGraceMin: z.number().min(1).max(240).optional(),
        pollMs: z.number().min(2000).max(60000).optional(),
      })
      .parse(req.body);
    setSettings(body);
    return { settings: getSettings() };
  });

  /** instrument admin: enable/disable + edit exchange margins */
  app.post('/api/admin/instruments/:symbol/toggle', async (req) => {
    requireAdmin(req);
    const { symbol } = z.object({ symbol: z.string() }).parse(req.params);
    const row = db.prepare('SELECT enabled FROM instruments WHERE symbol = ?').get(symbol) as { enabled: number } | undefined;
    if (!row) throw new TradeError('Unknown instrument', 404);
    db.prepare('UPDATE instruments SET enabled = ? WHERE symbol = ?').run(row.enabled ? 0 : 1, symbol);
    return { symbol, enabled: !row.enabled };
  });

  app.patch('/api/admin/instruments/:symbol', async (req) => {
    requireAdmin(req);
    const { symbol } = z.object({ symbol: z.string() }).parse(req.params);
    if (!getInstrument(symbol)) throw new TradeError('Unknown instrument', 404);
    const body = z
      .object({
        initialMargin: z.number().min(50).max(1e6).optional(),
        maintMargin: z.number().min(50).max(1e6).optional(),
      })
      .parse(req.body);
    if (body.initialMargin !== undefined)
      db.prepare('UPDATE instruments SET initial_margin = ? WHERE symbol = ?').run(body.initialMargin, symbol);
    if (body.maintMargin !== undefined)
      db.prepare('UPDATE instruments SET maintenance_margin = ? WHERE symbol = ?').run(body.maintMargin, symbol);
    const row = db.prepare('SELECT * FROM instruments WHERE symbol = ?').get(symbol);
    return { instrument: row };
  });

  /** manual operations — useful for testing and game-mastering */
  app.post('/api/admin/ops/:op', async (req) => {
    requireAdmin(req);
    const { op } = z.object({ op: z.enum(['margin-sweep', 'settle', 'statements', 'roll']) }).parse(req.params);
    if (op === 'margin-sweep') marginSweep();
    else if (op === 'settle') settlementSweep(true);
    else if (op === 'statements') statementSweep(true);
    else if (op === 'roll') rollSweep(true);
    return { ok: true, ran: op };
  });

  // ── AI trader (Aurum) ───────────────────────────────────────────────────
  app.get('/api/admin/bot', async (req) => {
    requireAdmin(req);
    return bot.view();
  });

  app.put('/api/admin/bot', async (req) => {
    requireAdmin(req);
    const body = z
      .object({
        enabled: z.boolean().optional(),
        intervalSec: z.number().min(5).max(300).optional(),
        riskPerTradePct: z.number().min(0.001).max(0.1).optional(),
        atrStopMult: z.number().min(0.5).max(6).optional(),
        tpRatio: z.number().min(0.5).max(8).optional(),
        maxPositions: z.number().int().min(1).max(36).optional(),
        maxMarginUtil: z.number().min(0.05).max(0.95).optional(),
        cooldownMin: z.number().min(0).max(240).optional(),
        trailStops: z.boolean().optional(),
        allowShorts: z.boolean().optional(),
        // execution speed: lower gap = faster (real-world API/exchange messaging cap)
        minOrderGapMs: z.number().min(20).max(5000).optional(),
        maxNewPerReaction: z.number().int().min(1).max(36).optional(),
        emaFast: z.number().int().min(3).max(60).optional(),
        emaSlow: z.number().int().min(8).max(120).optional(),
        momLookback: z.number().int().min(2).max(60).optional(),
        momMinPct: z.number().min(0).max(10).optional(),
      })
      .parse(req.body);
    return { config: bot.setConfig(body) };
  });

  app.post('/api/admin/bot/flatten', async (req) => {
    requireAdmin(req);
    const closed = bot.flatten();
    return { ok: true, closed };
  });

  app.get('/api/admin/stats', async (req) => {
    requireAdmin(req);
    const count = (sql: string) => (db.prepare(sql).get() as any).c as number;
    return {
      stats: {
        users: count('SELECT COUNT(*) AS c FROM users'),
        activeSessions: count(`SELECT COUNT(*) AS c FROM sessions WHERE expires_at > ${now()}`),
        openOrders: count("SELECT COUNT(*) AS c FROM orders WHERE status = 'open'"),
        openPositions: count('SELECT COUNT(*) AS c FROM positions'),
        fills24h: count(`SELECT COUNT(*) AS c FROM fills WHERE created_at > ${now() - 86400}`),
        marginCalls: count('SELECT COUNT(*) AS c FROM users WHERE margin_call_at IS NOT NULL'),
        mailsSent: count('SELECT COUNT(*) AS c FROM outbox'),
        feed: feed.status,
        uptimeS: Math.floor(process.uptime()),
      },
    };
  });
}
