import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth.js';
import { engine } from '../trading/engine.js';
import { db, now } from '../db.js';
import type { UserRow } from '../types.js';

let cache: { at: number; rows: unknown[] } | null = null;

export function gameRoutes(app: FastifyInstance) {
  /** Leaderboard: return on net contributions (deposits + admin adjustments). */
  app.get('/api/leaderboard', async (req) => {
    const me = requireUser(req);
    if (cache && Date.now() - cache.at < 10_000) return { rows: cache.rows, me: me.id };

    const users = db.prepare('SELECT * FROM users WHERE disabled = 0').all() as UserRow[];
    const dayAgo = now() - 86400;
    const rows = users
      .map((u) => {
        let pf;
        try {
          pf = engine.portfolio(u.id);
        } catch {
          return null;
        }
        // external funding only — migration margin-returns are internal transfers
        const contrib = (db
          .prepare("SELECT COALESCE(SUM(amount),0) AS s FROM ledger WHERE user_id = ? AND type IN ('deposit','adjustment') AND (note IS NULL OR note NOT LIKE 'Platform upgrade%')")
          .get(u.id) as any).s as number;
        const daySnap = db
          .prepare('SELECT equity FROM equity_snapshots WHERE user_id = ? AND ts <= ? ORDER BY ts DESC LIMIT 1')
          .get(u.id, dayAgo) as { equity: number } | undefined;
        const pnl = pf.equity - contrib;
        return {
          userId: u.id,
          username: u.username,
          equity: pf.equity,
          pnl,
          pnlPct: contrib > 0 ? (pnl / contrib) * 100 : 0,
          dayPct: daySnap?.equity ? ((pf.equity - daySnap.equity) / daySnap.equity) * 100 : null,
          openPositions: engine.positions(u.id).length,
          inMarginCall: !!u.margin_call_at,
          isBot: !!u.is_bot,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => b.pnlPct - a.pnlPct)
      .map((r: any, i) => ({ rank: i + 1, ...r }));

    cache = { at: Date.now(), rows };
    return { rows, me: me.id };
  });
}
