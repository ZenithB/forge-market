import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  createMagicLink, consumeMagicLink, createSession, setSessionCookie, destroySession,
  passwordLogin, requireUser, publicUser,
} from '../auth.js';
import { sendMagicLink } from '../mailer.js';
import { engine } from '../trading/engine.js';
import { APP_URL, DEV_INBOX } from '../config.js';
import { db } from '../db.js';

export function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/request-link', async (req, reply) => {
    const body = z.object({ email: z.string().email().max(254) }).parse(req.body);
    const email = body.email.trim().toLowerCase();
    const token = createMagicLink(email);
    const origin = APP_URL || `${req.protocol}://${req.headers.host}`;
    const link = `${origin}/api/auth/verify?token=${token}`;
    sendMagicLink(email, link);
    return reply.send({ ok: true, devInbox: DEV_INBOX ? '/dev/inbox' : null });
  });

  app.get('/api/auth/verify', async (req, reply) => {
    const { token } = z.object({ token: z.string().min(10) }).parse(req.query);
    try {
      const user = consumeMagicLink(token);
      const session = createSession(user.id);
      setSessionCookie(reply, session);
      return reply.redirect('/?signed-in=1');
    } catch (err: any) {
      return reply.redirect(`/login?error=${encodeURIComponent(err.message ?? 'Sign-in failed')}`);
    }
  });

  app.post('/api/auth/login', async (req, reply) => {
    const body = z.object({ username: z.string().min(1).max(254), password: z.string().min(1).max(200) }).parse(req.body);
    const user = passwordLogin(body.username.trim(), body.password);
    const session = createSession(user.id);
    setSessionCookie(reply, session);
    return reply.send({ user: publicUser(user) });
  });

  app.post('/api/auth/logout', async (req, reply) => {
    destroySession(req, reply);
    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', async (req) => {
    const user = requireUser(req);
    return { user: publicUser(user), portfolio: engine.portfolio(user.id) };
  });

  // Dev inbox (enabled when no real SMTP is wired): lets you open magic links locally.
  if (DEV_INBOX) {
    app.get('/api/dev/outbox', async () => {
      const mails = db
        .prepare('SELECT id, to_email, subject, html, link, created_at FROM outbox ORDER BY id DESC LIMIT 50')
        .all();
      return { mails };
    });
  }
}
