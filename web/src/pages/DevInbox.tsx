import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import Icon from '../components/Icon';

interface Mail {
  id: number;
  to_email: string;
  subject: string;
  html: string;
  link: string | null;
  created_at: number;
}

/** Local mail viewer standing in for a real SMTP inbox in this mock environment. */
export default function DevInbox() {
  const [mails, setMails] = useState<Mail[] | null>(null);
  const [open, setOpen] = useState<Mail | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () =>
    api
      .get<{ mails: Mail[] }>('/api/dev/outbox')
      .then((r) => {
        setMails(r.mails);
        setOpen((cur) => (cur ? r.mails.find((m) => m.id === cur.id) ?? null : r.mails[0] ?? null));
      })
      .catch((e) => setErr(e.message));

  useEffect(() => {
    void load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, []);

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', padding: '28px 16px' }}>
      <div className="row" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 18, display: 'flex', alignItems: 'center', gap: 8 }}><Icon name="inbox" size={18} /> Dev Inbox</h2>
        <span className="tag neutral">local mail delivery</span>
        <div className="grow" />
        <Link to="/login" className="btn sm">← back to sign in</Link>
      </div>
      <p className="muted" style={{ marginTop: 0, fontSize: 12.5 }}>
        This mock environment delivers all email here instead of sending real mail. Open your message and click the sign-in button.
      </p>
      {err && <div className="neg">{err}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 12, alignItems: 'start' }}>
        <div className="panel" style={{ maxHeight: '70vh' }}>
          <div className="panel-head">Messages</div>
          <div className="panel-body">
            {!mails && <div className="empty"><span className="spin" /></div>}
            {mails?.length === 0 && <div className="empty">No mail yet — request a sign-in link first.</div>}
            {mails?.map((m) => (
              <div
                key={m.id}
                onClick={() => setOpen(m)}
                style={{
                  padding: '10px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border)',
                  background: open?.id === m.id ? 'rgba(178,81,8,0.12)' : undefined,
                }}
              >
                <div style={{ fontWeight: 650, fontSize: 13 }}>{m.subject}</div>
                <div className="muted" style={{ fontSize: 11.5 }}>to {m.to_email} · {fmtDateTime(m.created_at)}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="panel" style={{ minHeight: 420 }}>
          <div className="panel-head">{open ? `${open.subject} — ${open.to_email}` : 'Preview'}</div>
          <div className="panel-body" style={{ background: '#14100d' }}>
            {open ? (
              <iframe title="mail" srcDoc={`<base target="_parent">${open.html}`} style={{ width: '100%', height: 460, border: 0, colorScheme: 'dark' }} />
            ) : (
              <div className="empty">Select a message</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
