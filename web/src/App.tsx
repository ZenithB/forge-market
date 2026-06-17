import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useSession, useUI } from './store';
import { connectWS, disconnectWS } from './lib/ws';
import NavBar from './components/NavBar';
import Toasts from './components/Toasts';
import Dashboard from './components/Dashboard';
import Login from './pages/Login';
import DevInbox from './pages/DevInbox';
import Markets from './pages/Markets';
import Portfolio from './pages/Portfolio';
import Leaderboard from './pages/Leaderboard';
import Admin from './pages/Admin';

function Protected({ children, admin }: { children: JSX.Element; admin?: boolean }) {
  const user = useSession((s) => s.user);
  const authChecked = useSession((s) => s.authChecked);
  const loc = useLocation();
  if (!authChecked) {
    return (
      <div style={{ height: '100vh', display: 'grid', placeItems: 'center' }}>
        <span className="spin" style={{ width: 26, height: 26 }} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" state={{ from: loc }} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

/** /trade/:symbol deep link → selects the symbol and renders the trade screen */
function TradeRoute() {
  const { symbol } = useParams();
  const selectSymbol = useUI((s) => s.selectSymbol);
  useEffect(() => {
    if (symbol) selectSymbol(decodeURIComponent(symbol));
  }, [symbol, selectSymbol]);
  return <Dashboard />;
}

function Shell({ children }: { children: JSX.Element }) {
  return (
    <>
      <NavBar />
      {children}
    </>
  );
}

export default function App() {
  const bootstrap = useSession((s) => s.bootstrap);
  const user = useSession((s) => s.user);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // live socket whenever signed in
  useEffect(() => {
    if (user) {
      connectWS();
      return () => disconnectWS();
    }
  }, [user?.id]);

  return (
    <BrowserRouter>
      <Toasts />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/dev/inbox" element={<DevInbox />} />
        <Route path="/" element={<Protected><Shell><Dashboard /></Shell></Protected>} />
        <Route path="/trade/:symbol" element={<Protected><Shell><TradeRoute /></Shell></Protected>} />
        <Route path="/markets" element={<Protected><Shell><Markets /></Shell></Protected>} />
        <Route path="/portfolio" element={<Protected><Shell><Portfolio /></Shell></Protected>} />
        <Route path="/leaderboard" element={<Protected><Shell><Leaderboard /></Shell></Protected>} />
        <Route path="/admin" element={<Protected admin><Shell><Admin /></Shell></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
