import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, now, getSettings } from './db.js';
import { COOKIE_NAME, MAGIC_LINK_TTL_S, SESSION_TTL_S } from './config.js';
import type { UserRow } from './types.js';

export class AuthError extends Error {
  constructor(message: string, public code = 401) {
    super(message);
  }
}

const token = () => crypto.randomBytes(32).toString('base64url');

// ── sessions ────────────────────────────────────────────────────────────────
export function createSession(userId: number): string {
  const t = token();
  const ts = now();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    t, userId, ts, ts + SESSION_TTL_S
  );
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(ts, userId);
  return t;
}

export function setSessionCookie(reply: FastifyReply, sessionToken: string) {
  reply.setCookie(COOKIE_NAME, sessionToken, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: SESSION_TTL_S,
  });
}

export function destroySession(req: FastifyRequest, reply: FastifyReply) {
  const t = req.cookies[COOKIE_NAME];
  if (t) db.prepare('DELETE FROM sessions WHERE token = ?').run(t);
  reply.clearCookie(COOKIE_NAME, { path: '/' });
}

export function userFromToken(sessionToken: string | undefined): UserRow | null {
  if (!sessionToken) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ? AND u.disabled = 0`
    )
    .get(sessionToken, now()) as UserRow | undefined;
  return row ?? null;
}

export function requireUser(req: FastifyRequest): UserRow {
  const user = userFromToken(req.cookies[COOKIE_NAME]);
  if (!user) throw new AuthError('Not signed in');
  return user;
}

export function requireAdmin(req: FastifyRequest): UserRow {
  const user = requireUser(req);
  if (user.role !== 'admin') throw new AuthError('Admin access required', 403);
  return user;
}

// ── magic links ─────────────────────────────────────────────────────────────
const recentRequests = new Map<string, number[]>(); // email → request timestamps

export function createMagicLink(email: string): string {
  const ts = now();
  const recent = (recentRequests.get(email) ?? []).filter((t) => ts - t < 600);
  if (recent.length >= 3) throw new AuthError('Too many sign-in requests. Try again in a few minutes.', 429);
  recent.push(ts);
  recentRequests.set(email, recent);

  const t = token();
  db.prepare('INSERT INTO magic_links (token, email, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    t, email, ts, ts + MAGIC_LINK_TTL_S
  );
  return t;
}

/** Consume a magic link; creates the user on first sign-in. Returns the user. */
export function consumeMagicLink(linkToken: string): UserRow {
  const ts = now();
  const row = db.prepare('SELECT * FROM magic_links WHERE token = ?').get(linkToken) as
    | { token: string; email: string; expires_at: number; used: number }
    | undefined;
  if (!row || row.used) throw new AuthError('This sign-in link is invalid or was already used');
  if (row.expires_at < ts) throw new AuthError('This sign-in link has expired — request a new one');
  db.prepare('UPDATE magic_links SET used = 1 WHERE token = ?').run(linkToken);

  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(row.email) as UserRow | undefined;
  if (!user) {
    user = db.transaction(() => {
      const settings = getSettings();
      const base = row.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20) || 'trader';
      let username = base;
      let n = 1;
      while (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) username = `${base}${++n}`;
      const info = db
        .prepare('INSERT INTO users (email, username, role, cash, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(row.email, username, 'user', settings.startingCash, ts);
      db.prepare('INSERT INTO ledger (user_id, type, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        info.lastInsertRowid, 'deposit', settings.startingCash, settings.startingCash, 'Initial paper balance', ts
      );
      // sensible default watchlist for new accounts
      const wl = db.prepare('INSERT OR IGNORE INTO watchlist (user_id, symbol, created_at) VALUES (?, ?, ?)');
      for (const s of ['GC', 'MGC', 'SI', 'CL', 'MCL', 'NG', 'ZW', 'KC']) wl.run(info.lastInsertRowid, s, ts);
      return db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as UserRow;
    })();
    console.log(`[auth] new user via magic link: ${user.email} (${user.username})`);
  }
  if (user.disabled) throw new AuthError('This account is disabled. Contact an administrator.', 403);
  return user;
}

// ── password login (admin) ──────────────────────────────────────────────────
export function passwordLogin(username: string, password: string): UserRow {
  const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(username, username) as
    | UserRow
    | undefined;
  if (!user || !user.password_hash) throw new AuthError('Invalid username or password');
  if (!bcrypt.compareSync(password, user.password_hash)) throw new AuthError('Invalid username or password');
  if (user.disabled) throw new AuthError('This account is disabled', 403);
  return user;
}

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    role: u.role,
    cash: u.cash,
    createdAt: u.created_at,
  };
}

// periodic cleanup of expired sessions/links
setInterval(() => {
  const ts = now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(ts);
  db.prepare('DELETE FROM magic_links WHERE expires_at < ? AND used = 0').run(ts - 3600);
}, 3600_000).unref();
