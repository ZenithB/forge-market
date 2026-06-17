import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { DB_PATH, DEFAULT_SETTINGS } from './config.js';
import { INSTRUMENTS, STANDARD_BY_FEED } from './marketdata/instruments.js';
import type { Settings } from './types.js';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  cash REAL NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER,
  margin_call_at INTEGER,
  last_statement_day TEXT,
  is_bot INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS magic_links (
  token TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  type TEXT NOT NULL,
  qty REAL NOT NULL,
  filled_qty REAL NOT NULL DEFAULT 0,
  limit_price REAL,
  stop_price REAL,
  leverage REAL NOT NULL DEFAULT 1,
  reduce_only INTEGER NOT NULL DEFAULT 0,
  tp_price REAL,
  sl_price REAL,
  status TEXT NOT NULL DEFAULT 'open',
  reason TEXT,
  avg_fill_price REAL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_open ON orders(status, symbol);
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  qty REAL NOT NULL,
  entry_price REAL NOT NULL,
  leverage REAL NOT NULL DEFAULT 1,
  margin REAL NOT NULL,
  tp_price REAL,
  sl_price REAL,
  realized_pnl REAL NOT NULL DEFAULT 0,
  opened_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, symbol)
);
CREATE INDEX IF NOT EXISTS idx_positions_symbol ON positions(symbol);
CREATE TABLE IF NOT EXISTS fills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id INTEGER,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  qty REAL NOT NULL,
  price REAL NOT NULL,
  fee REAL NOT NULL DEFAULT 0,
  realized_pnl REAL NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fills_user ON fills(user_id, created_at);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  balance_after REAL NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id, created_at);
CREATE TABLE IF NOT EXISTS dashboards (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS watchlist (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, symbol)
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  link TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS instruments (
  symbol TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  initial_margin REAL,
  maintenance_margin REAL
);
CREATE TABLE IF NOT EXISTS instrument_state (
  symbol TEXT PRIMARY KEY,
  last_settle_day TEXT,
  rolled_for TEXT
);
CREATE TABLE IF NOT EXISTS equity_snapshots (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  equity REAL NOT NULL,
  PRIMARY KEY (user_id, ts)
);
`);

export const now = () => Math.floor(Date.now() / 1000);

function hasColumn(table: string, col: string): boolean {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as any[]).some((c) => c.name === col);
}

// ── settings ────────────────────────────────────────────────────────────────
export function getSettings(): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const stored = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)]));
  return { ...DEFAULT_SETTINGS, ...stored };
}

export function setSettings(patch: Partial<Settings>) {
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) stmt.run(k, JSON.stringify(v));
  }
}

export function instrumentRow(code: string): { symbol: string; enabled: number; initial_margin: number | null; maintenance_margin: number | null } | undefined {
  return db.prepare('SELECT * FROM instruments WHERE symbol = ?').get(code) as any;
}

export function enabledSymbols(): Set<string> {
  const rows = db.prepare('SELECT symbol FROM instruments WHERE enabled = 1').all() as { symbol: string }[];
  return new Set(rows.map((r) => r.symbol));
}

// ── schema v2 migration: CFD model → contract/futures model ────────────────
function migrate() {
  for (const [table, col, ddl] of [
    ['users', 'margin_call_at', 'ALTER TABLE users ADD COLUMN margin_call_at INTEGER'],
    ['users', 'last_statement_day', 'ALTER TABLE users ADD COLUMN last_statement_day TEXT'],
    ['users', 'is_bot', 'ALTER TABLE users ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0'],
    ['instruments', 'initial_margin', 'ALTER TABLE instruments ADD COLUMN initial_margin REAL'],
    ['instruments', 'maintenance_margin', 'ALTER TABLE instruments ADD COLUMN maintenance_margin REAL'],
  ] as const) {
    if (!hasColumn(table, col)) db.exec(ddl);
  }

  const version = Number((db.prepare("SELECT value FROM settings WHERE key = 'dbVersion'").get() as any)?.value ?? '1');
  if (version >= 2) return;

  console.log('[db] migrating to schema v2 (futures contract model)…');
  const t = now();
  db.transaction(() => {
    // Old model held margin out of cash. Return margin and close out all
    // fractional CFD positions at entry (flat P&L) — these can't map to whole contracts.
    const positions = db.prepare('SELECT * FROM positions').all() as any[];
    for (const p of positions) {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(p.user_id) as any;
      const cash = Math.round((user.cash + p.margin) * 100) / 100;
      db.prepare('UPDATE users SET cash = ? WHERE id = ?').run(cash, p.user_id);
      db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(p.user_id, 'adjustment', p.margin, cash, `Platform upgrade: ${p.symbol} position settled flat, margin returned`, t);
    }
    db.prepare('DELETE FROM positions').run();
    db.prepare("UPDATE orders SET status = 'canceled', reason = 'Platform upgrade to contract trading', updated_at = ? WHERE status = 'open'").run(t);

    // watchlist: feed symbols → instrument codes
    const wl = db.prepare('SELECT user_id, symbol, created_at FROM watchlist').all() as any[];
    db.prepare('DELETE FROM watchlist').run();
    const ins = db.prepare('INSERT OR IGNORE INTO watchlist (user_id, symbol, created_at) VALUES (?, ?, ?)');
    for (const w of wl) {
      const std = STANDARD_BY_FEED.get(w.symbol);
      ins.run(w.user_id, std ? std.code : w.symbol, w.created_at);
    }

    // instrument catalog: rebuild with contract codes + margins
    db.prepare('DELETE FROM instruments').run();
    const insInst = db.prepare('INSERT INTO instruments (symbol, enabled, initial_margin, maintenance_margin) VALUES (?, 1, ?, ?)');
    for (const m of INSTRUMENTS) insInst.run(m.code, m.initialMargin, m.maintMargin);

    db.prepare("INSERT INTO settings (key, value) VALUES ('dbVersion', '2') ON CONFLICT(key) DO UPDATE SET value = '2'").run();
  })();
  console.log('[db] migration complete: positions settled flat, watchlists remapped, contract catalog seeded');
}

function seedInstruments() {
  const stmt = db.prepare('INSERT OR IGNORE INTO instruments (symbol, enabled, initial_margin, maintenance_margin) VALUES (?, 1, ?, ?)');
  for (const m of INSTRUMENTS) stmt.run(m.code, m.initialMargin, m.maintMargin);
}

function seedAdmin() {
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  if (existing) return;
  const settings = getSettings();
  const hash = bcrypt.hashSync('admin', 10);
  const t = now();
  const info = db
    .prepare('INSERT INTO users (email, username, password_hash, role, cash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('admin@forge.local', 'admin', hash, 'admin', settings.startingCash, t);
  db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    info.lastInsertRowid, 'deposit', settings.startingCash, settings.startingCash, 'Initial paper balance', t
  );
  console.log('[db] seeded admin user (admin/admin)');
}

migrate();
seedInstruments();
seedAdmin();
