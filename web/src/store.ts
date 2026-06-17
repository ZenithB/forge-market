import { create } from 'zustand';
import { api } from './lib/api';
import type {
  DashboardConfig, Fill, InstrumentMeta, LedgerEntry, Order, Portfolio, Position, Tick, User,
} from './lib/types';

// ── market data ──────────────────────────────────────────────────────────────
interface MarketState {
  instruments: Record<string, InstrumentMeta>; // by code
  instrumentList: InstrumentMeta[];
  quotes: Record<string, Tick>; // by FEED symbol
  sparklines: Record<string, { v: number[]; t: number[] }>; // by feed symbol
  feedConnected: boolean;
  applyTicks: (ticks: Tick[]) => void;
  loadStatic: () => Promise<void>;
  setConnected: (b: boolean) => void;
}

export const useMarket = create<MarketState>((set) => ({
  instruments: {},
  instrumentList: [],
  quotes: {},
  sparklines: {},
  feedConnected: false,
  applyTicks: (ticks) =>
    set((st) => {
      const quotes = { ...st.quotes };
      for (const t of ticks) quotes[t.s] = t;
      return { quotes };
    }),
  loadStatic: async () => {
    const [{ symbols }, { sparklines }] = await Promise.all([
      api.get<{ symbols: InstrumentMeta[] }>('/api/market/symbols'),
      api.get<{ sparklines: Record<string, { v: number[]; t: number[] }> }>('/api/market/sparklines'),
    ]);
    set({
      instruments: Object.fromEntries(symbols.map((s) => [s.code, s])),
      instrumentList: symbols,
      sparklines,
    });
  },
  setConnected: (feedConnected) => set({ feedConnected }),
}));

/** quote for an instrument code (micros share the parent feed) */
export function useQuote(code: string): Tick | undefined {
  return useMarket((s) => {
    const meta = s.instruments[code];
    return meta ? s.quotes[meta.feedSymbol] : undefined;
  });
}

// ── session / account ────────────────────────────────────────────────────────
interface SessionState {
  user: User | null;
  authChecked: boolean;
  portfolio: Portfolio | null;
  positions: Position[];
  openOrders: Order[];
  fills: Fill[];
  ledger: LedgerEntry[];
  watchlist: string[];
  dashboard: DashboardConfig | null;
  marginCall: { deadline: number } | null;
  bootstrap: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: User | null) => void;
  applyOrder: (o: Order) => void;
  applyPosition: (p: Position) => void;
  removePosition: (id: number) => void;
  applyFill: (f: Fill) => void;
  setPortfolio: (p: Portfolio) => void;
  setMarginCall: (mc: { deadline: number } | null) => void;
  setWatchlist: (w: string[]) => void;
  setDashboard: (d: DashboardConfig | null) => void;
}

export const useSession = create<SessionState>((set, get) => ({
  user: null,
  authChecked: false,
  portfolio: null,
  positions: [],
  openOrders: [],
  fills: [],
  ledger: [],
  watchlist: [],
  dashboard: null,
  marginCall: null,

  bootstrap: async () => {
    try {
      const { user, portfolio } = await api.get<{ user: User; portfolio: Portfolio }>('/api/auth/me');
      set({ user, portfolio, marginCall: portfolio.marginCall, authChecked: true });
      await Promise.all([useMarket.getState().loadStatic(), get().refreshAccount()]);
    } catch {
      set({ user: null, authChecked: true });
    }
  },

  refreshAccount: async () => {
    const [pos, ord, fills, ledger, wl, dash, pf] = await Promise.all([
      api.get<{ positions: Position[] }>('/api/positions'),
      api.get<{ orders: Order[] }>('/api/orders?status=open'),
      api.get<{ fills: Fill[] }>('/api/fills'),
      api.get<{ entries: LedgerEntry[] }>('/api/ledger'),
      api.get<{ watchlist: string[] }>('/api/me/watchlist'),
      api.get<{ dashboard: DashboardConfig | null }>('/api/me/dashboard'),
      api.get<{ portfolio: Portfolio }>('/api/portfolio'),
    ]);
    set({
      positions: pos.positions,
      openOrders: ord.orders,
      fills: fills.fills,
      ledger: ledger.entries,
      watchlist: wl.watchlist,
      dashboard: dash.dashboard,
      portfolio: pf.portfolio,
      marginCall: pf.portfolio.marginCall,
    });
  },

  logout: async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      set({
        user: null, portfolio: null, positions: [], openOrders: [], fills: [], ledger: [],
        watchlist: [], marginCall: null,
      });
    }
  },

  setUser: (user) => set({ user }),

  applyOrder: (o) =>
    set((st) => {
      let openOrders = st.openOrders.filter((x) => x.id !== o.id);
      if (o.status === 'open') openOrders = [o, ...openOrders];
      return { openOrders };
    }),

  applyPosition: (p) =>
    set((st) => {
      const positions = st.positions.filter((x) => x.id !== p.id);
      return { positions: [p, ...positions] };
    }),

  removePosition: (id) => set((st) => ({ positions: st.positions.filter((x) => x.id !== id) })),

  applyFill: (f) => set((st) => ({ fills: [f, ...st.fills].slice(0, 200) })),

  setPortfolio: (portfolio) =>
    set((st) => ({
      portfolio,
      marginCall: portfolio.marginCall,
      user: st.user ? { ...st.user, cash: portfolio.cash } : st.user,
    })),

  setMarginCall: (marginCall) => set({ marginCall }),
  setWatchlist: (watchlist) => set({ watchlist }),
  setDashboard: (dashboard) => set({ dashboard }),
}));

// ── UI state ─────────────────────────────────────────────────────────────────
export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  title: string;
  msg?: string;
}

interface UIState {
  selectedSymbol: string; // instrument code
  editingLayout: boolean;
  toasts: Toast[];
  selectSymbol: (s: string) => void;
  setEditing: (b: boolean) => void;
  toast: (kind: Toast['kind'], title: string, msg?: string) => void;
  dismissToast: (id: number) => void;
}

let toastId = 1;

export const useUI = create<UIState>((set) => ({
  selectedSymbol: 'GC',
  editingLayout: false,
  toasts: [],
  selectSymbol: (selectedSymbol) => set({ selectedSymbol }),
  setEditing: (editingLayout) => set({ editingLayout }),
  toast: (kind, title, msg) => {
    const id = toastId++;
    set((st) => ({ toasts: [...st.toasts, { id, kind, title, msg }] }));
    setTimeout(() => set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })), 5200);
  },
  dismissToast: (id) => set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })),
}));

export const toast = (kind: Toast['kind'], title: string, msg?: string) =>
  useUI.getState().toast(kind, title, msg);
