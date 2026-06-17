// Shared domain types

export type Category = 'Metals' | 'Energy' | 'Grains' | 'Softs' | 'Livestock';

export interface Quote {
  symbol: string; // feed symbol, e.g. "GC=F"
  price: number; // normalized USD per unit
  prevClose: number; // prior settle
  changePct: number;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  time: number; // unix seconds of last trade
  stale: boolean;
  limitUp: number | null; // daily price limit band (ag products)
  limitDown: number | null;
  spark: number[];
  sparkTimes: number[];
}

export interface ContractInfo {
  contractName: string | null; // e.g. "Gold COMEX (Aug'26)"
  expiry: string | null; // YYYY-MM-DD
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit' | 'stop' | 'stop_limit';
export type OrderStatus = 'open' | 'filled' | 'canceled' | 'rejected';
export type PositionSide = 'long' | 'short';

export interface OrderRow {
  id: number;
  user_id: number;
  symbol: string; // instrument code, e.g. "GC", "MGC"
  side: OrderSide;
  type: OrderType;
  qty: number; // contracts
  filled_qty: number;
  limit_price: number | null;
  stop_price: number | null;
  leverage: number; // legacy column, unused
  reduce_only: number;
  tp_price: number | null;
  sl_price: number | null;
  status: OrderStatus;
  reason: string | null;
  avg_fill_price: number | null;
  created_at: number;
  updated_at: number;
}

export interface PositionRow {
  id: number;
  user_id: number;
  symbol: string; // instrument code
  side: PositionSide;
  qty: number; // contracts
  entry_price: number; // USD per unit (rebased at daily settlement)
  leverage: number; // legacy column, unused
  margin: number; // initial margin requirement snapshot (im × qty)
  tp_price: number | null;
  sl_price: number | null;
  realized_pnl: number;
  opened_at: number;
  updated_at: number;
  maint_req?: number; // attached on payloads
}

export interface FillRow {
  id: number;
  user_id: number;
  order_id: number | null;
  symbol: string;
  side: OrderSide;
  qty: number;
  price: number;
  fee: number;
  realized_pnl: number;
  kind: string; // open | close | tp | sl | liquidation
  created_at: number;
}

export interface UserRow {
  id: number;
  email: string;
  username: string;
  password_hash: string | null;
  role: 'user' | 'admin';
  cash: number;
  disabled: number;
  created_at: number;
  last_login_at: number | null;
  margin_call_at: number | null; // forced-liquidation deadline when in margin call
  last_statement_day: string | null;
  is_bot: number;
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

export interface EngineEvent {
  userId: number;
  type: 'order' | 'position' | 'position_closed' | 'fill' | 'portfolio' | 'notice' | 'margin_call';
  data: unknown;
}

export interface Settings {
  startingCash: number;
  commissionPerContract: number; // broker commission, USD per contract per side
  nfaFee: number; // regulatory fee, USD per contract per side
  marginCallGraceMin: number; // minutes to resolve a margin call before forced liquidation
  pollMs: number;
}
