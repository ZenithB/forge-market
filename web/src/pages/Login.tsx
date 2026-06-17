import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { toast, useSession } from '../store';
import type { User } from '../lib/types';
import Icon from '../components/Icon';

export default function Login() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const bootstrap = useSession((s) => s.bootstrap);
  const [mode, setMode] = useState<'email' | 'password'>('email');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ devInbox: string | null } | null>(null);

  useEffect(() => {
    const err = params.get('error');
    if (err) toast('error', 'Sign-in failed', err);
  }, [params]);

  async function requestLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post<{ ok: boolean; devInbox: string | null }>('/api/auth/request-link', { email });
      setSent({ devInbox: res.devInbox });
    } catch (err: any) {
      toast('error', 'Could not send link', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function loginPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post<{ user: User }>('/api/auth/login', { username, password });
      await bootstrap();
      nav('/');
    } catch (err: any) {
      toast('error', 'Sign-in failed', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-logo">
          <span className="mark"><Icon name="forge" size={24} /></span>
          <div>
            <div className="login-title">FORGE MARKETS</div>
          </div>
        </div>
        <div className="login-sub">Commodities paper trading · real live prices, fake money.</div>

        <div className="seg" style={{ marginBottom: 18 }}>
          <button className={mode === 'email' ? 'active' : ''} onClick={() => setMode('email')}>Email link</button>
          <button className={mode === 'password' ? 'active' : ''} onClick={() => setMode('password')}>Password</button>
        </div>

        {mode === 'email' && !sent && (
          <form onSubmit={requestLink} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label className="lbl">Email address</label>
              <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoFocus />
            </div>
            <button className="btn primary" style={{ padding: '10px' }} disabled={busy || !email}>
              {busy ? <span className="spin" /> : 'Send sign-in link'}
            </button>
            <p className="muted" style={{ fontSize: 12, lineHeight: 1.55, margin: 0 }}>
              No account yet? The link creates one automatically with <strong style={{ color: 'var(--text-2)' }}>$100,000</strong> in paper cash.
            </p>
          </form>
        )}

        {mode === 'email' && sent && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: 'var(--up-dim)', border: '1px solid var(--olive-900)', borderRadius: 8, padding: '12px 14px', fontSize: 13, lineHeight: 1.5 }}>
              <Icon name="mail" size={13} style={{ marginRight: 6 }} />
              Sign-in link sent to <strong>{email}</strong>. It expires in 15 minutes.
            </div>
            {sent.devInbox && (
              <>
                <Link to="/dev/inbox" className="btn" style={{ textAlign: 'center' }}>
                  Open dev inbox →
                </Link>
                <p className="muted" style={{ fontSize: 11.5, margin: 0 }}>
                  This mock environment delivers email to a local dev inbox instead of real SMTP.
                </p>
              </>
            )}
            <button className="btn ghost sm" onClick={() => setSent(null)}>← use a different email</button>
          </div>
        )}

        {mode === 'password' && (
          <form onSubmit={loginPassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label className="lbl">Username or email</label>
              <input className="input" required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="admin" autoFocus />
            </div>
            <div>
              <label className="lbl">Password</label>
              <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••" />
            </div>
            <button className="btn primary" style={{ padding: '10px' }} disabled={busy}>
              {busy ? <span className="spin" /> : 'Sign in'}
            </button>
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>Test admin account: <span className="mono">admin / admin</span></p>
          </form>
        )}
      </div>
    </div>
  );
}
