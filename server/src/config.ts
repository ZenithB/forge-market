import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(__dirname, '..'); // server/
export const WEB_DIST = path.resolve(ROOT, '../web/dist');

export const PORT = Number(process.env.PORT || 8787);
export const HOST = process.env.HOST || '127.0.0.1';
export const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'forge.db');
export const APP_NAME = 'Forge Markets';

/** Base URL used inside magic-link emails. Defaults to the request origin at runtime. */
export const APP_URL = process.env.APP_URL || '';

/** Dev inbox: when true, magic-link emails are viewable at /dev/inbox (no SMTP required). */
export const DEV_INBOX = process.env.DEV_INBOX !== 'false';

export const SESSION_TTL_S = 30 * 24 * 3600; // 30 days
export const MAGIC_LINK_TTL_S = 15 * 60; // 15 minutes
export const COOKIE_NAME = 'fm_session';

export const DEFAULT_SETTINGS = {
  startingCash: 100_000,
  commissionPerContract: 1.5, // broker commission, USD per contract per side
  nfaFee: 0.02, // regulatory fee, USD per contract per side
  marginCallGraceMin: 10, // minutes to resolve a margin call before forced liquidation
  pollMs: 5000,
};
