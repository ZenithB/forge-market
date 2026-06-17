import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { INSTRUMENTS } from '../marketdata/instruments.js';
import { hoursLabel, isOpen, minutesToOpen } from '../marketdata/hours.js';
import { upcomingEvents } from '../marketdata/calendar.js';
import { feed } from '../marketdata/feed.js';
import { margins } from '../trading/engine.js';
import { requireUser } from '../auth.js';
import { enabledSymbols, getSettings } from '../db.js';

export function marketRoutes(app: FastifyInstance) {
  /** full instrument catalog with live trading-state + margins + front-month info */
  app.get('/api/market/symbols', async (req) => {
    requireUser(req);
    const enabled = enabledSymbols();
    const s = getSettings();
    return {
      symbols: INSTRUMENTS.map((m) => {
        const { im, mm } = margins(m);
        const contract = feed.contracts.get(m.feedSymbol);
        return {
          code: m.code,
          name: m.name,
          feedSymbol: m.feedSymbol,
          category: m.category,
          exchange: m.exchange,
          unit: m.unit,
          contractSize: m.contractSize,
          tickSize: m.tickSize,
          tickValue: m.tickSize * m.contractSize,
          decimals: m.decimals,
          spreadTicks: m.spreadTicks,
          micro: !!m.micro,
          parent: m.parent ?? null,
          dailyLimit: m.dailyLimit,
          initialMargin: im,
          maintMargin: mm,
          feePerSide: s.commissionPerContract + m.exchangeFee + s.nfaFee,
          hoursLabel: hoursLabel(m.hours),
          open: isOpen(m),
          minutesToOpen: isOpen(m) ? 0 : minutesToOpen(m.hours),
          contractName: contract?.contractName ?? null,
          expiry: contract?.expiry ?? null,
          enabled: enabled.has(m.code),
        };
      }),
    };
  });

  app.get('/api/market/quotes', async (req) => {
    requireUser(req);
    return { quotes: [...feed.quotes.values()].map(({ spark, sparkTimes, ...q }) => q) };
  });

  app.get('/api/market/sparklines', async (req) => {
    requireUser(req);
    const out: Record<string, { v: number[]; t: number[] }> = {};
    for (const [sym, q] of feed.quotes) out[sym] = { v: q.spark, t: q.sparkTimes };
    return { sparklines: out };
  });

  app.get('/api/market/history', async (req, reply) => {
    requireUser(req);
    const { symbol, interval } = z
      .object({
        symbol: z.string().min(1), // feed symbol, e.g. GC=F
        interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', '1wk']),
      })
      .parse(req.query);
    try {
      const { candles, source } = await feed.history(symbol, interval);
      return { candles, source };
    } catch (err: any) {
      return reply.code(503).send({ error: `History unavailable: ${err.message ?? err}` });
    }
  });

  app.get('/api/market/calendar', async (req) => {
    requireUser(req);
    return { events: upcomingEvents() };
  });

  app.get('/api/market/status', async (req) => {
    requireUser(req);
    return { status: feed.status };
  });
}
