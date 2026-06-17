import { db, now } from './db.js';
import { APP_NAME } from './config.js';

/**
 * Dev-first mailer: every email is stored in the outbox (browsable at /dev/inbox
 * and in the admin panel) and logged to the console. Wire real SMTP here if needed.
 */
export function sendMail(toEmail: string, subject: string, bodyHtml: string, link?: string) {
  const html = `
  <div style="background:#14100d;padding:40px 24px;font-family:-apple-system,Segoe UI,sans-serif">
    <div style="max-width:480px;margin:0 auto;background:#1c1611;border:1px solid #3a2c1f;border-radius:12px;padding:32px">
      <div style="font-size:20px;font-weight:700;color:#f5d4bc;letter-spacing:1px;margin-bottom:6px">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="#f5d4bc" style="vertical-align:-3px;margin-right:6px"><path d="M3.5 5.5H15c2.5 0 4.5-.8 6-2.3 0 4.2-3 6.8-7 6.8h-4c-4 0-6.5-1.8-6.5-4.5Z"/><path d="M10.6 10h2.8l.9 4h-4.6Z"/><path d="M7.4 14h9.2l2 3.5V19H5.4v-1.5Z"/></svg>FORGE MARKETS</div>
      <div style="color:#b49d6f;font-size:13px;margin-bottom:24px">Real prices. Paper money.</div>
      ${bodyHtml}
    </div>
  </div>`;
  db.prepare('INSERT INTO outbox (to_email, subject, html, link, created_at) VALUES (?, ?, ?, ?, ?)').run(
    toEmail, subject, html, link ?? null, now()
  );
  console.log(`[mail] → ${toEmail}: ${subject}${link ? `\n[mail]   ${link}` : ''}`);
}

export function sendMagicLink(toEmail: string, link: string) {
  sendMail(
    toEmail,
    `Your ${APP_NAME} sign-in link`,
    `<p style="color:#f5e2bc;font-size:15px;line-height:1.6">Click the button below to sign in. This link expires in 15 minutes and can be used once.</p>
     <a href="${link}" style="display:inline-block;margin:16px 0;background:#b25108;color:#f5e2bc;text-decoration:none;font-weight:600;padding:12px 28px;border-radius:8px">Sign in to ${APP_NAME}</a>
     <p style="color:#8a7355;font-size:12px;line-height:1.5">If the button doesn't work, paste this URL into your browser:<br>
     <span style="color:#b49d6f;word-break:break-all">${link}</span></p>
     <p style="color:#8a7355;font-size:12px">Didn't request this? You can safely ignore this email.</p>`,
    link
  );
}
