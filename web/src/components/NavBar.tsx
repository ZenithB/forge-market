import { NavLink, useNavigate } from 'react-router-dom';
import { fmtMoney } from '../lib/format';
import { useMarket, useSession } from '../store';
import { MarginCallCountdown, useLivePortfolio } from './PortfolioSummary';
import { disconnectWS } from '../lib/ws';
import Icon from './Icon';

export default function NavBar() {
  const user = useSession((s) => s.user);
  const marginCall = useSession((s) => s.marginCall);
  const logout = useSession((s) => s.logout);
  const connected = useMarket((s) => s.feedConnected);
  const live = useLivePortfolio();
  const nav = useNavigate();

  return (
    <>
      <nav className="nav">
        <div className="brand">
          <span className="mark"><Icon name="forge" size={16} /></span>
          FORGE MARKETS
        </div>
        <NavLink to="/" end className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}>Trade</NavLink>
        <NavLink to="/markets" className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}>Markets</NavLink>
        <NavLink to="/portfolio" className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}>Portfolio</NavLink>
        <NavLink to="/leaderboard" className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}>Leaders</NavLink>
        {user?.role === 'admin' && (
          <NavLink to="/admin" className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}>Admin</NavLink>
        )}
        <div className="spacer" />
        <span className={`conn ${connected ? '' : 'off'}`} title={connected ? 'Live feed connected' : 'Reconnecting…'}>
          <span className="dot" />
          {connected ? 'LIVE' : 'OFFLINE'}
        </span>
        {live && (
          <div className="num" style={{ margin: '0 14px', textAlign: 'right' }}>
            <div style={{ fontSize: 13.5, fontWeight: 700 }}>{fmtMoney(live.equity)}</div>
            <div className="muted" style={{ fontSize: 10.5 }}>equity</div>
          </div>
        )}
        {user && (
          <div className="row" style={{ gap: 8 }}>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 12.5, fontWeight: 650 }}>{user.username}</div>
              <div className="muted" style={{ fontSize: 10.5, display: 'flex', alignItems: 'center', gap: 3, justifyContent: 'flex-end' }}>
                {user.role === 'admin' ? (<><Icon name="sliders" size={10} /> admin</>) : user.email}
              </div>
            </div>
            <button
              className="btn sm"
              onClick={async () => {
                disconnectWS();
                await logout();
                nav('/login');
              }}
            >
              Log out
            </button>
          </div>
        )}
      </nav>
      {marginCall && (
        <div
          style={{
            background: 'linear-gradient(90deg, rgba(178,81,8,0.35), rgba(99,42,0,0.45))',
            borderBottom: '1px solid var(--down)',
            padding: '7px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 13,
            position: 'sticky',
            top: 52,
            zIndex: 99,
          }}
        >
          <span style={{ fontWeight: 800, color: 'var(--down-bright)', letterSpacing: '0.06em', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Icon name="warning" size={14} /> MARGIN CALL
          </span>
          <span className="dim">Equity is below the maintenance requirement. Reduce positions or deposit funds.</span>
          <span style={{ fontWeight: 700, color: 'var(--down-bright)' }}>
            Forced liquidation in <MarginCallCountdown deadline={marginCall.deadline} />
          </span>
        </div>
      )}
    </>
  );
}
