# ⚒ Forge Markets

A commodities **paper-trading platform** with a live mirror of real market prices.
Binance/eToro-style dark UI in a warm copper/gold/olive palette, a full real-time
charting suite, a customizable widget dashboard, magic-link accounts, and an
admin back office.

> Real prices. Paper money. No real funds ever move.

---

## Quick start

```bash
npm install        # once
npm run build      # build the web app
npm start          # serve everything on http://localhost:8787
```

Open **http://localhost:8787**, then either:

- **Email link** — enter any email; the sign-in link is delivered to the built-in
  **Dev Inbox** (`/dev/inbox`, linked from the login page). New accounts start
  with **$100,000** paper cash.
- **Admin** — username `admin`, password `admin` (testing only, obviously).

For development with hot reload:

```bash
npm run dev        # server on :8787 + Vite dev server on http://localhost:5173
```

## What's inside

| Area | Details |
| --- | --- |
| **Live data** | **36 distinct commodities / 45 tradable contracts** across Metals (incl. the LME base-metals complex — aluminum, zinc, nickel, tin — plus lithium, steel, iron ore), Energy, Grains, Softs, Livestock, plus micro/e-mini variants. This is the complete set of commodities with a free live feed (Yahoo + CNBC); the rest of any "top 100" list is paid/restricted data (more LME, SHFE/DCE Chinese futures, regional grades). One batched upstream request per poll cycle (default 5s), per-symbol CNBC backfill for instruments Yahoo lacks, fanned out to all browsers over WebSockets. |
| **Data resilience** | Yahoo Finance (spark/chart) is the primary source with **automatic CNBC failover** (quote + time-series APIs) and server-side 1-minute candle accumulation as a last resort. Provider health is visible in Admin → System. |
| **Trading** | Whole contracts with real specs (sizes, tick sizes/values). Market / limit / stop / stop-limit, long & short, TP/SL, reduce-only, partial closes. Market orders pay the **bid/ask spread + square-root size impact**, snapped to the tick grid; stops never fill better than their level; netted positions. |
| **Margining** | Exchange-style **initial/maintenance margin per contract** (admin-tunable). Account-level margin calls with a grace window (email + banner + countdown), forced liquidation after the deadline (immediate below 50% of maintenance), negative-balance protection. |
| **Market structure** | Real **trading hours** per product group (Globex ~23h, grains split sessions, livestock day-only, ICE per-product) — orders queue when closed. **Daily price limits** on ags (limit-locked markets reject aggressing orders). **Daily mark-to-market settlement** with variation sweeps + end-of-day statement emails. **Front-month expiry rolls** with roll fees and notices. |
| **Fees** | Per-contract, per-side: broker commission ($1.50 default) + exchange fee ($0.45–$1.70 per instrument) + NFA fee ($0.02). |
| **Game layer** | **Leaderboard** ranked by return on funded capital, **economic calendar** widget (EIA, WASDE, FOMC, NFP, CPI…), **trader stats** (win rate, profit factor, max drawdown, P&L by product). |
| **Charts** | TradingView `lightweight-charts`: candles/line/area, 1m→1W intervals, volume, SMA, EMA, Bollinger, RSI, MACD panes, OHLC legend, and live entry/TP/SL/liquidation lines on your positions. Real history + real-time candle updates. |
| **Dashboard** | Fully customizable widget grid (drag, resize, add, remove, reset) persisted per user: chart, order ticket, watchlist, market depth*, time & sales*, positions/orders/history/ledger, portfolio, top movers. |
| **Accounts** | Passwordless email-link sign-up/sign-in (built-in dev inbox — no SMTP needed), sessions in SQLite, logout everywhere on disable. |
| **Admin** | User management (inspect, adjust cash, disable, promote, delete, issue magic links, force-close positions), instrument enable/disable, platform settings (fees, leverage caps, starting cash, poll rate, maintenance margin), mail outbox, live system/feed stats. |

\* Depth ladder and per-print sizes are simulated around the real live price
(exchange-level book data for futures is a paid feed) and are labeled as such in the UI.
The spread/impact execution model is calibrated per instrument's typical liquidity for the same reason.

## Architecture

```
server/  Node 20+ · TypeScript · Fastify · ws · better-sqlite3 (WAL)
  src/marketdata   instruments (contract specs), hours engine, econ calendar,
                   yahoo client, cnbc client, multi-provider feed
  src/trading      futures engine (fills, netting, TP/SL, margining) +
                   ops (margin sweeps, daily settlement, statements, rolls)
  src/routes       auth, market, trading, user, admin, game REST APIs
  src/ws.ts        cookie-authenticated WebSocket hub (ticks + account events)
web/     React 18 · Vite · zustand · lightweight-charts · react-grid-layout
  src/components   chart, ticket, book, tape, watchlist, dashboard grid…
  src/pages        login, dev inbox, trade, markets, portfolio, admin
```

- The trading engine runs in-process on every tick: resting-order triggers,
  TP/SL, and liquidation checks execute against live prices with zero network hops.
- Prices are normalized server-side to USD per unit (grains quote in ¢/bu, etc.).
- All account events (orders, fills, positions, portfolio) push to the owning
  user's sockets in real time.

## Notes & honest caveats

- Quotes are real market data via public endpoints; some exchanges apply a short
  delay (typically ~10 min for CME) to publicly redistributed prices. The app
  marks an instrument **stale/closed** when no trade has printed for 45 minutes.
- Fills execute against a microstructure model (spread + size impact around the live
  mark) rather than a real order book; daily settlement uses the current mark at the
  session close. Exchange holidays are not modeled.
- This is a mock environment: `admin/admin` and the open dev inbox are
  intentionally insecure conveniences for local testing. Don't expose it to the
  internet as-is.

## Configuration

Environment variables: `PORT` (default 8787), `HOST`, `DB_PATH`, `APP_URL`
(absolute origin used in emailed links), `DEV_INBOX=false` to hide the dev inbox.
Runtime settings (commission, NFA fee, margin-call grace, starting cash, poll
interval) live in **Admin → Settings**; per-contract margins in **Admin → Instruments**;
manual ops (settle / statements / rolls / margin sweep) in **Admin → System**.
