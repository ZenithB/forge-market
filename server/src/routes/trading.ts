import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { engine } from '../trading/engine.js';
import { getInstrument } from '../marketdata/instruments.js';
import { db } from '../db.js';
import type { FillRow } from '../types.js';

const placeOrderSchema = z.object({
  symbol: z.string().min(1), // instrument code
  side: z.enum(['buy', 'sell']),
  type: z.enum(['market', 'limit', 'stop', 'stop_limit']),
  qty: z.number().int().min(1).max(500), // contracts
  limitPrice: z.number().positive().optional(),
  stopPrice: z.number().positive().optional(),
  reduceOnly: z.boolean().optional(),
  tpPrice: z.number().positive().optional(),
  slPrice: z.number().positive().optional(),
});

export function tradingRoutes(app: FastifyInstance) {
  app.post('/api/orders', async (req) => {
    const user = requireUser(req);
    const input = placeOrderSchema.parse(req.body);
    const { order } = engine.placeOrder(user.id, input);
    return { order };
  });

  app.get('/api/orders', async (req) => {
    const user = requireUser(req);
    const { status } = z.object({ status: z.enum(['open', 'all']).default('open') }).parse(req.query);
    const orders =
      status === 'open'
        ? db.prepare("SELECT * FROM orders WHERE user_id = ? AND status = 'open' ORDER BY id DESC").all(user.id)
        : db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 200').all(user.id);
    return { orders };
  });

  app.delete('/api/orders/:id', async (req) => {
    const user = requireUser(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const order = engine.cancelOrder(user.id, id);
    return { order };
  });

  app.get('/api/positions', async (req) => {
    const user = requireUser(req);
    const positions = engine.positions(user.id).map((p) => engine.getPosition(p.id)!);
    return { positions };
  });

  app.post('/api/positions/:id/close', async (req) => {
    const user = requireUser(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const { qty } = z.object({ qty: z.number().int().positive().optional() }).parse(req.body ?? {});
    engine.closePosition(user.id, id, qty);
    return { ok: true };
  });

  app.patch('/api/positions/:id', async (req) => {
    const user = requireUser(req);
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z
      .object({ tpPrice: z.number().positive().nullable().optional(), slPrice: z.number().positive().nullable().optional() })
      .parse(req.body);
    const position = engine.updatePositionRisk(user.id, id, { tpPrice: body.tpPrice ?? null, slPrice: body.slPrice ?? null });
    return { position };
  });

  app.get('/api/fills', async (req) => {
    const user = requireUser(req);
    const fills = db.prepare('SELECT * FROM fills WHERE user_id = ? ORDER BY id DESC LIMIT 200').all(user.id);
    return { fills };
  });

  app.get('/api/ledger', async (req) => {
    const user = requireUser(req);
    const entries = db.prepare('SELECT * FROM ledger WHERE user_id = ? ORDER BY id DESC LIMIT 200').all(user.id);
    return { entries };
  });

  app.get('/api/portfolio', async (req) => {
    const user = requireUser(req);
    return { portfolio: engine.portfolio(user.id) };
  });

  app.get('/api/portfolio/history', async (req) => {
    const user = requireUser(req);
    const points = db
      .prepare('SELECT ts, equity FROM equity_snapshots WHERE user_id = ? ORDER BY ts ASC LIMIT 5000')
      .all(user.id);
    return { points };
  });

  /** trader statistics: closed-trade quality + drawdown */
  app.get('/api/portfolio/stats', async (req) => {
    const user = requireUser(req);
    const closes = db
      .prepare("SELECT * FROM fills WHERE user_id = ? AND kind IN ('close','tp','sl','liquidation') ORDER BY id")
      .all(user.id) as FillRow[];
    const allFills = db.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(fee),0) AS fees FROM fills WHERE user_id = ?').get(user.id) as any;

    let wins = 0, losses = 0, grossWin = 0, grossLoss = 0, biggestWin = 0, biggestLoss = 0;
    const bySymbol = new Map<string, { pnl: number; trades: number }>();
    for (const f of closes) {
      const net = f.realized_pnl - f.fee;
      if (net > 0) { wins++; grossWin += net; biggestWin = Math.max(biggestWin, net); }
      else if (net < 0) { losses++; grossLoss += -net; biggestLoss = Math.min(biggestLoss, net); }
      const meta = getInstrument(f.symbol);
      const key = meta?.parent ?? f.symbol; // micros roll up into the parent product
      const s = bySymbol.get(key) ?? { pnl: 0, trades: 0 };
      s.pnl += net;
      s.trades++;
      bySymbol.set(key, s);
    }

    // max drawdown over equity snapshots
    const snaps = db.prepare('SELECT equity FROM equity_snapshots WHERE user_id = ? ORDER BY ts').all(user.id) as { equity: number }[];
    let peak = -Infinity, maxDD = 0;
    for (const s of snaps) {
      peak = Math.max(peak, s.equity);
      if (peak > 0) maxDD = Math.max(maxDD, (peak - s.equity) / peak);
    }

    const closedTrades = wins + losses;
    return {
      stats: {
        closedTrades,
        winRate: closedTrades ? wins / closedTrades : null,
        profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null,
        avgWin: wins ? grossWin / wins : null,
        avgLoss: losses ? -grossLoss / losses : null,
        biggestWin,
        biggestLoss,
        totalFees: allFills.fees,
        totalFills: allFills.c,
        maxDrawdownPct: snaps.length > 2 ? maxDD * 100 : null,
        bySymbol: [...bySymbol.entries()]
          .map(([symbol, v]) => ({ symbol, name: getInstrument(symbol)?.name ?? symbol, ...v }))
          .sort((a, b) => b.pnl - a.pnl),
      },
    };
  });
}
