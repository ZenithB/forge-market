export interface InstrumentMeta {
  code: string; // trade symbol, e.g. "GC", "MGC"
  name: string;
  feedSymbol: string; // quote stream key, e.g. "GC=F"
  category: 'Metals' | 'Energy' | 'Grains' | 'Softs' | 'Livestock';
  exchange: string;
  unit: string;
  contractSize: number;
  tickSize: number;
  tickValue: number;
  decimals: number;
  spreadTicks: number;
  micro: boolean;
  parent: string | null;
  dailyLimit: number | null;
  initialMargin: number;
  maintMargin: number;
  feePerSide: number;
  hoursLabel: string;
  open: boolean;
  minutesToOpen: number;
  contractName: string | null;
  expiry: string | null;
  enabled: boolean;
}

export interface Tick {
  s: string; // feed symbol
  p: number;
  pc: number;
  cp: number;
  h: number | null;
  l: number | null;
  v: number | null;
  t: number;
  st: 0 | 1;
  lu: number | null; // daily limit up
  ld: number | null; // daily limit down
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface User {
  id: number;
  email: string;
  username: string;
  role: 'user' | 'admin';
  cash: number;
  createdAt: number;
}

export interface Portfolio {
  cash: number;
  equity: number;
  unrealizedPnl: number;
  initialReq: number;
  maintReq: number;
  freeMargin: number;
  marginCall: { deadline: number } | null;
}

export interface Order {
  id: number;
  user_id: number;
  symbol: string; // instrument code
  side: 'buy' | 'sell';
  type: 'market' | 'limit' | 'stop' | 'stop_limit';
  qty: number; // contracts
  filled_qty: number;
  limit_price: number | null;
  stop_price: number | null;
  reduce_only: number;
  tp_price: number | null;
  sl_price: number | null;
  status: 'open' | 'filled' | 'canceled' | 'rejected';
  reason: string | null;
  avg_fill_price: number | null;
  created_at: number;
  updated_at: number;
}

export interface Position {
  id: number;
  user_id: number;
  symbol: string; // instrument code
  side: 'long' | 'short';
  qty: number; // contracts
  entry_price: number;
  margin: number; // initial requirement
  tp_price: number | null;
  sl_price: number | null;
  realized_pnl: number;
  opened_at: number;
  updated_at: number;
  maint_req?: number;
}

export interface Fill {
  id: number;
  order_id: number | null;
  symbol: string;
  side: 'buy' | 'sell';
  qty: number;
  price: number;
  fee: number;
  realized_pnl: number;
  kind: string;
  created_at: number;
}

export interface LedgerEntry {
  id: number;
  type: string;
  amount: number;
  balance_after: number;
  note: string | null;
  created_at: number;
}

export interface DashboardConfig {
  widgets: string[];
  layout: { i: string; x: number; y: number; w: number; h: number }[];
}

export interface EconEvent {
  ts: number;
  title: string;
  impact: 'high' | 'medium';
  categories: string[];
}

export interface LeaderRow {
  rank: number;
  userId: number;
  username: string;
  equity: number;
  pnl: number;
  pnlPct: number;
  dayPct: number | null;
  openPositions: number;
  inMarginCall: boolean;
  isBot: boolean;
}

export interface BotSignal {
  code: string;
  name: string;
  open: boolean;
  dir: 'long' | 'short' | 'flat';
  strength: number;
  momentumPct: number;
  rsi: number;
  reason: string;
  at: number;
}

export interface BotDecisionDetail {
  kind: 'entry' | 'exit' | 'trail' | 'skip';
  dir?: 'long' | 'short' | 'flat';
  strength?: number;
  momentumPct?: number;
  rsi?: number;
  atr?: number;
  emaFast?: number;
  emaSlow?: number;
  breakout?: boolean;
  signalReason?: string;
  size?: number;
  contractName?: string;
  entryPrice?: number;
  stopPrice?: number;
  targetPrice?: number;
  stopDistance?: number;
  stopDistanceAtr?: number;
  rewardRisk?: number;
  riskBudgetUsd?: number;
  riskPerContractUsd?: number;
  marginPerContract?: number;
  feePerSide?: number;
  bindingConstraint?: string;
  candidateSizes?: { risk: number; margin: number; util: number; cap: number };
  positionSide?: 'long' | 'short';
  exitMark?: number;
  equity?: number;
  freeMargin?: number;
  decimals?: number;
}

export interface BotDecision {
  t: number;
  action: 'entry' | 'exit' | 'trail' | 'skip' | 'flatten' | 'error' | 'info';
  symbol: string;
  reason: string;
  detail?: BotDecisionDetail;
}

export interface BotConfig {
  enabled: boolean;
  intervalSec: number;
  interval: string;
  riskPerTradePct: number;
  atrStopMult: number;
  tpRatio: number;
  maxPositions: number;
  maxMarginUtil: number;
  cooldownMin: number;
  trailStops: boolean;
  allowShorts: boolean;
  minOrderGapMs: number;
  maxNewPerReaction: number;
  emaFast: number;
  emaSlow: number;
  momLookback: number;
  momMinPct: number;
}

export interface BotView {
  userId: number | null;
  username: string;
  config: BotConfig;
  status: {
    running: boolean;
    enabled: boolean;
    bornAt: number | null;
    lastRunAt: number | null;
    lastError: string | null;
    ticks: number;
    entriesTotal: number;
    exitsTotal: number;
    openPositions: number;
    longSignals: number;
    shortSignals: number;
  };
  portfolio: Portfolio | null;
  positions: Position[];
  signals: BotSignal[];
  decisions: BotDecision[];
}

export interface TraderStats {
  closedTrades: number;
  winRate: number | null;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  biggestWin: number;
  biggestLoss: number;
  totalFees: number;
  totalFills: number;
  maxDrawdownPct: number | null;
  bySymbol: { symbol: string; name: string; pnl: number; trades: number }[];
}
