import type { Category } from '../types.js';

/**
 * The tradable contract catalog — real CME/CBOT/NYMEX/COMEX/ICE specs:
 * contract sizes, tick sizes/values, daily price limits, liquidity profiles,
 * exchange fees, and approximate exchange margins (admin-tunable in DB).
 * Micro contracts share the parent's price feed.
 *
 * Prices everywhere are normalized USD per unit (mult applied at the feed).
 */
export interface InstrumentMeta {
  code: string; // trade symbol, e.g. "GC", "MGC"
  name: string;
  feedSymbol: string; // upstream quote symbol, e.g. "GC=F"
  category: Category;
  exchange: string;
  unit: string; // pricing unit, e.g. "oz t", "bu"
  mult: number; // upstream quote → USD/unit (cents-quoted products: 0.01)
  contractSize: number; // units per contract
  tickSize: number; // USD per unit, minimum price increment
  decimals: number; // display decimals (from tick size)
  spreadTicks: number; // typical full bid/ask spread, in ticks
  impact: number; // slippage factor: extra ticks ≈ impact * sqrt(contracts)
  exchangeFee: number; // USD per contract per side
  /** approximate initial margin, USD per contract (seeded into DB; admin-editable) */
  initialMargin: number;
  /** approximate maintenance margin, USD per contract */
  maintMargin: number;
  /** daily price limit vs prior settle, USD per unit (null = no fixed limit) */
  dailyLimit: number | null;
  hours: HoursTemplate;
  micro?: boolean;
  parent?: string; // micro → standard code
}

export type HoursTemplate =
  | 'globex23' // metals/energy: Sun 18:00 → Fri 17:00 ET, daily 17:00–18:00 halt
  | 'grains' // CBOT: Sun 20:00–08:45, Mon–Fri 09:30–14:20 + 20:00–08:45 ET
  | 'livestock' // CME: Mon–Fri 09:30–14:05 ET
  | 'lumber' // CME: Mon–Fri 09:00–16:05 ET
  | 'ice_coffee' // Mon–Fri 04:15–13:30 ET
  | 'ice_sugar' // Mon–Fri 03:30–13:00 ET
  | 'ice_cocoa' // Mon–Fri 04:45–13:30 ET
  | 'ice_cotton' // Sun 21:00 → Mon–Fri 14:20, nightly 21:00 reopen ET
  | 'ice_oj'; // Mon–Fri 08:00–14:00 ET

const I = (m: InstrumentMeta) => m;

export const INSTRUMENTS: InstrumentMeta[] = [
  // ── Metals (COMEX/NYMEX, Globex ~23h) ─────────────────────────────────────
  I({ code: 'GC', name: 'Gold', feedSymbol: 'GC=F', category: 'Metals', exchange: 'COMEX', unit: 'oz t', mult: 1, contractSize: 100, tickSize: 0.1, decimals: 1, spreadTicks: 1, impact: 0.3, exchangeFee: 1.55, initialMargin: 18500, maintMargin: 16800, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'MGC', name: 'Micro Gold', feedSymbol: 'GC=F', category: 'Metals', exchange: 'COMEX', unit: 'oz t', mult: 1, contractSize: 10, tickSize: 0.1, decimals: 1, spreadTicks: 2, impact: 0.4, exchangeFee: 0.5, initialMargin: 1850, maintMargin: 1680, dailyLimit: null, hours: 'globex23', micro: true, parent: 'GC' }),
  I({ code: 'SI', name: 'Silver', feedSymbol: 'SI=F', category: 'Metals', exchange: 'COMEX', unit: 'oz t', mult: 1, contractSize: 5000, tickSize: 0.005, decimals: 3, spreadTicks: 1, impact: 0.4, exchangeFee: 1.55, initialMargin: 22000, maintMargin: 20000, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'SIL', name: 'Micro Silver', feedSymbol: 'SI=F', category: 'Metals', exchange: 'COMEX', unit: 'oz t', mult: 1, contractSize: 1000, tickSize: 0.005, decimals: 3, spreadTicks: 4, impact: 0.5, exchangeFee: 0.5, initialMargin: 4400, maintMargin: 4000, dailyLimit: null, hours: 'globex23', micro: true, parent: 'SI' }),
  I({ code: 'HG', name: 'Copper', feedSymbol: 'HG=F', category: 'Metals', exchange: 'COMEX', unit: 'lb', mult: 1, contractSize: 25000, tickSize: 0.0005, decimals: 4, spreadTicks: 1, impact: 0.5, exchangeFee: 1.55, initialMargin: 9300, maintMargin: 8500, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'MHG', name: 'Micro Copper', feedSymbol: 'HG=F', category: 'Metals', exchange: 'COMEX', unit: 'lb', mult: 1, contractSize: 2500, tickSize: 0.0005, decimals: 4, spreadTicks: 4, impact: 0.6, exchangeFee: 0.5, initialMargin: 930, maintMargin: 850, dailyLimit: null, hours: 'globex23', micro: true, parent: 'HG' }),
  I({ code: 'PL', name: 'Platinum', feedSymbol: 'PL=F', category: 'Metals', exchange: 'NYMEX', unit: 'oz t', mult: 1, contractSize: 50, tickSize: 0.1, decimals: 1, spreadTicks: 2, impact: 0.8, exchangeFee: 1.55, initialMargin: 5000, maintMargin: 4500, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'PA', name: 'Palladium', feedSymbol: 'PA=F', category: 'Metals', exchange: 'NYMEX', unit: 'oz t', mult: 1, contractSize: 100, tickSize: 0.1, decimals: 1, spreadTicks: 4, impact: 1.2, exchangeFee: 1.55, initialMargin: 12400, maintMargin: 11200, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'HRC', name: 'Hot-Rolled Steel', feedSymbol: 'HRC=F', category: 'Metals', exchange: 'NYMEX', unit: 'ton', mult: 1, contractSize: 20, tickSize: 1, decimals: 0, spreadTicks: 3, impact: 1.4, exchangeFee: 1.55, initialMargin: 3500, maintMargin: 3200, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'TIO', name: 'Iron Ore 62% Fe', feedSymbol: 'TIO=F', category: 'Metals', exchange: 'SGX', unit: 'tonne', mult: 1, contractSize: 100, tickSize: 0.01, decimals: 2, spreadTicks: 2, impact: 0.9, exchangeFee: 1.55, initialMargin: 1500, maintMargin: 1350, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'AL', name: 'Aluminum', feedSymbol: 'AL=F', category: 'Metals', exchange: 'CME', unit: 'tonne', mult: 1, contractSize: 25, tickSize: 0.25, decimals: 2, spreadTicks: 2, impact: 0.8, exchangeFee: 1.55, initialMargin: 3000, maintMargin: 2700, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'ZNC', name: 'Zinc (LME)', feedSymbol: 'LZN=F', category: 'Metals', exchange: 'LME', unit: 'tonne', mult: 1, contractSize: 25, tickSize: 0.5, decimals: 2, spreadTicks: 2, impact: 1.0, exchangeFee: 1.7, initialMargin: 3500, maintMargin: 3200, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'NIK', name: 'Nickel (LME)', feedSymbol: 'LNI=F', category: 'Metals', exchange: 'LME', unit: 'tonne', mult: 1, contractSize: 6, tickSize: 5, decimals: 0, spreadTicks: 2, impact: 1.4, exchangeFee: 1.7, initialMargin: 8000, maintMargin: 7200, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'TIN', name: 'Tin (LME)', feedSymbol: 'LSN=F', category: 'Metals', exchange: 'LME', unit: 'tonne', mult: 1, contractSize: 5, tickSize: 5, decimals: 0, spreadTicks: 3, impact: 1.8, exchangeFee: 1.7, initialMargin: 15000, maintMargin: 13500, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'LTH', name: 'Lithium Hydroxide', feedSymbol: 'LTH=F', category: 'Metals', exchange: 'CME', unit: 'kg', mult: 1, contractSize: 1000, tickSize: 0.05, decimals: 2, spreadTicks: 4, impact: 2.0, exchangeFee: 1.55, initialMargin: 2500, maintMargin: 2250, dailyLimit: null, hours: 'globex23' }),
  // ── Energy (NYMEX/ICE, Globex ~23h) ───────────────────────────────────────
  I({ code: 'CL', name: 'Crude Oil WTI', feedSymbol: 'CL=F', category: 'Energy', exchange: 'NYMEX', unit: 'bbl', mult: 1, contractSize: 1000, tickSize: 0.01, decimals: 2, spreadTicks: 1, impact: 0.3, exchangeFee: 1.55, initialMargin: 7200, maintMargin: 6500, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'MCL', name: 'Micro WTI Crude', feedSymbol: 'CL=F', category: 'Energy', exchange: 'NYMEX', unit: 'bbl', mult: 1, contractSize: 100, tickSize: 0.01, decimals: 2, spreadTicks: 2, impact: 0.4, exchangeFee: 0.5, initialMargin: 720, maintMargin: 650, dailyLimit: null, hours: 'globex23', micro: true, parent: 'CL' }),
  I({ code: 'BZ', name: 'Brent Crude', feedSymbol: 'BZ=F', category: 'Energy', exchange: 'ICE', unit: 'bbl', mult: 1, contractSize: 1000, tickSize: 0.01, decimals: 2, spreadTicks: 1, impact: 0.35, exchangeFee: 1.7, initialMargin: 7500, maintMargin: 6800, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'NG', name: 'Natural Gas', feedSymbol: 'NG=F', category: 'Energy', exchange: 'NYMEX', unit: 'MMBtu', mult: 1, contractSize: 10000, tickSize: 0.001, decimals: 3, spreadTicks: 1, impact: 0.5, exchangeFee: 1.55, initialMargin: 3800, maintMargin: 3450, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'RB', name: 'RBOB Gasoline', feedSymbol: 'RB=F', category: 'Energy', exchange: 'NYMEX', unit: 'gal', mult: 1, contractSize: 42000, tickSize: 0.0001, decimals: 4, spreadTicks: 2, impact: 0.7, exchangeFee: 1.55, initialMargin: 9200, maintMargin: 8350, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'HO', name: 'Heating Oil', feedSymbol: 'HO=F', category: 'Energy', exchange: 'NYMEX', unit: 'gal', mult: 1, contractSize: 42000, tickSize: 0.0001, decimals: 4, spreadTicks: 2, impact: 0.7, exchangeFee: 1.55, initialMargin: 9500, maintMargin: 8600, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'GAS', name: 'Gasoil (Low-Sulphur)', feedSymbol: 'GAS=F', category: 'Energy', exchange: 'ICE', unit: 'tonne', mult: 1, contractSize: 100, tickSize: 0.25, decimals: 2, spreadTicks: 2, impact: 0.6, exchangeFee: 1.7, initialMargin: 5000, maintMargin: 4500, dailyLimit: null, hours: 'globex23' }),
  I({ code: 'QM', name: 'E-mini Crude Oil', feedSymbol: 'CL=F', category: 'Energy', exchange: 'NYMEX', unit: 'bbl', mult: 1, contractSize: 500, tickSize: 0.025, decimals: 3, spreadTicks: 2, impact: 0.4, exchangeFee: 1.2, initialMargin: 3600, maintMargin: 3250, dailyLimit: null, hours: 'globex23', micro: true, parent: 'CL' }),
  I({ code: 'QG', name: 'E-mini Natural Gas', feedSymbol: 'NG=F', category: 'Energy', exchange: 'NYMEX', unit: 'MMBtu', mult: 1, contractSize: 2500, tickSize: 0.005, decimals: 3, spreadTicks: 2, impact: 0.6, exchangeFee: 1.2, initialMargin: 950, maintMargin: 860, dailyLimit: null, hours: 'globex23', micro: true, parent: 'NG' }),
  // ── Grains (CBOT) ─────────────────────────────────────────────────────────
  I({ code: 'ZC', name: 'Corn', feedSymbol: 'ZC=F', category: 'Grains', exchange: 'CBOT', unit: 'bu', mult: 0.01, contractSize: 5000, tickSize: 0.0025, decimals: 4, spreadTicks: 1, impact: 0.35, exchangeFee: 1.45, initialMargin: 1250, maintMargin: 1150, dailyLimit: 0.3, hours: 'grains' }),
  I({ code: 'ZW', name: 'Wheat (Chicago)', feedSymbol: 'ZW=F', category: 'Grains', exchange: 'CBOT', unit: 'bu', mult: 0.01, contractSize: 5000, tickSize: 0.0025, decimals: 4, spreadTicks: 1, impact: 0.45, exchangeFee: 1.45, initialMargin: 1750, maintMargin: 1600, dailyLimit: 0.45, hours: 'grains' }),
  I({ code: 'KE', name: 'Wheat (Kansas City)', feedSymbol: 'KE=F', category: 'Grains', exchange: 'CBOT', unit: 'bu', mult: 0.01, contractSize: 5000, tickSize: 0.0025, decimals: 4, spreadTicks: 2, impact: 0.6, exchangeFee: 1.45, initialMargin: 1800, maintMargin: 1650, dailyLimit: 0.4, hours: 'grains' }),
  I({ code: 'ZS', name: 'Soybeans', feedSymbol: 'ZS=F', category: 'Grains', exchange: 'CBOT', unit: 'bu', mult: 0.01, contractSize: 5000, tickSize: 0.0025, decimals: 4, spreadTicks: 1, impact: 0.4, exchangeFee: 1.45, initialMargin: 3100, maintMargin: 2800, dailyLimit: 0.85, hours: 'grains' }),
  I({ code: 'ZM', name: 'Soybean Meal', feedSymbol: 'ZM=F', category: 'Grains', exchange: 'CBOT', unit: 'ton', mult: 1, contractSize: 100, tickSize: 0.1, decimals: 1, spreadTicks: 2, impact: 0.5, exchangeFee: 1.45, initialMargin: 1800, maintMargin: 1650, dailyLimit: 25, hours: 'grains' }),
  I({ code: 'ZL', name: 'Soybean Oil', feedSymbol: 'ZL=F', category: 'Grains', exchange: 'CBOT', unit: 'lb', mult: 0.01, contractSize: 60000, tickSize: 0.0001, decimals: 4, spreadTicks: 2, impact: 0.5, exchangeFee: 1.45, initialMargin: 2700, maintMargin: 2450, dailyLimit: 0.045, hours: 'grains' }),
  I({ code: 'ZO', name: 'Oats', feedSymbol: 'ZO=F', category: 'Grains', exchange: 'CBOT', unit: 'bu', mult: 0.01, contractSize: 5000, tickSize: 0.0025, decimals: 4, spreadTicks: 6, impact: 1.6, exchangeFee: 1.45, initialMargin: 1250, maintMargin: 1150, dailyLimit: 0.25, hours: 'grains' }),
  I({ code: 'ZR', name: 'Rough Rice', feedSymbol: 'ZR=F', category: 'Grains', exchange: 'CBOT', unit: 'cwt', mult: 1, contractSize: 2000, tickSize: 0.005, decimals: 3, spreadTicks: 4, impact: 1.3, exchangeFee: 1.45, initialMargin: 1300, maintMargin: 1150, dailyLimit: 0.85, hours: 'grains' }),
  I({ code: 'XC', name: 'Mini Corn', feedSymbol: 'ZC=F', category: 'Grains', exchange: 'CBOT', unit: 'bu', mult: 0.01, contractSize: 1000, tickSize: 0.0025, decimals: 4, spreadTicks: 3, impact: 0.7, exchangeFee: 1.0, initialMargin: 250, maintMargin: 230, dailyLimit: 0.3, hours: 'grains', micro: true, parent: 'ZC' }),
  I({ code: 'XW', name: 'Mini Wheat (Chicago)', feedSymbol: 'ZW=F', category: 'Grains', exchange: 'CBOT', unit: 'bu', mult: 0.01, contractSize: 1000, tickSize: 0.0025, decimals: 4, spreadTicks: 3, impact: 0.8, exchangeFee: 1.0, initialMargin: 350, maintMargin: 320, dailyLimit: 0.45, hours: 'grains', micro: true, parent: 'ZW' }),
  I({ code: 'XK', name: 'Mini Soybeans', feedSymbol: 'ZS=F', category: 'Grains', exchange: 'CBOT', unit: 'bu', mult: 0.01, contractSize: 1000, tickSize: 0.0025, decimals: 4, spreadTicks: 3, impact: 0.7, exchangeFee: 1.0, initialMargin: 620, maintMargin: 560, dailyLimit: 0.85, hours: 'grains', micro: true, parent: 'ZS' }),
  // ── Softs (ICE) ───────────────────────────────────────────────────────────
  I({ code: 'KC', name: 'Coffee', feedSymbol: 'KC=F', category: 'Softs', exchange: 'ICE', unit: 'lb', mult: 0.01, contractSize: 37500, tickSize: 0.0005, decimals: 4, spreadTicks: 2, impact: 0.8, exchangeFee: 1.7, initialMargin: 8350, maintMargin: 7600, dailyLimit: null, hours: 'ice_coffee' }),
  I({ code: 'SB', name: 'Sugar #11', feedSymbol: 'SB=F', category: 'Softs', exchange: 'ICE', unit: 'lb', mult: 0.01, contractSize: 112000, tickSize: 0.0001, decimals: 4, spreadTicks: 1, impact: 0.4, exchangeFee: 1.7, initialMargin: 1100, maintMargin: 1000, dailyLimit: null, hours: 'ice_sugar' }),
  I({ code: 'CC', name: 'Cocoa', feedSymbol: 'CC=F', category: 'Softs', exchange: 'ICE', unit: 'tonne', mult: 1, contractSize: 10, tickSize: 1, decimals: 0, spreadTicks: 3, impact: 1.0, exchangeFee: 1.7, initialMargin: 3450, maintMargin: 3150, dailyLimit: null, hours: 'ice_cocoa' }),
  I({ code: 'CT', name: 'Cotton', feedSymbol: 'CT=F', category: 'Softs', exchange: 'ICE', unit: 'lb', mult: 0.01, contractSize: 50000, tickSize: 0.0001, decimals: 4, spreadTicks: 2, impact: 0.7, exchangeFee: 1.7, initialMargin: 2150, maintMargin: 1950, dailyLimit: 0.05, hours: 'ice_cotton' }),
  I({ code: 'OJ', name: 'Orange Juice', feedSymbol: 'OJ=F', category: 'Softs', exchange: 'ICE', unit: 'lb', mult: 0.01, contractSize: 15000, tickSize: 0.0005, decimals: 4, spreadTicks: 8, impact: 2.0, exchangeFee: 1.7, initialMargin: 2250, maintMargin: 2050, dailyLimit: null, hours: 'ice_oj' }),
  I({ code: 'LBR', name: 'Lumber', feedSymbol: 'LBR=F', category: 'Softs', exchange: 'CME', unit: 'kbf', mult: 1, contractSize: 27.5, tickSize: 0.5, decimals: 2, spreadTicks: 10, impact: 2.5, exchangeFee: 1.55, initialMargin: 1550, maintMargin: 1400, dailyLimit: null, hours: 'lumber' }),
  // ── Livestock (CME, day session) ──────────────────────────────────────────
  I({ code: 'LE', name: 'Live Cattle', feedSymbol: 'LE=F', category: 'Livestock', exchange: 'CME', unit: 'lb', mult: 0.01, contractSize: 40000, tickSize: 0.00025, decimals: 4, spreadTicks: 2, impact: 0.6, exchangeFee: 1.55, initialMargin: 4350, maintMargin: 3950, dailyLimit: 0.1, hours: 'livestock' }),
  I({ code: 'GF', name: 'Feeder Cattle', feedSymbol: 'GF=F', category: 'Livestock', exchange: 'CME', unit: 'lb', mult: 0.01, contractSize: 50000, tickSize: 0.00025, decimals: 4, spreadTicks: 4, impact: 1.0, exchangeFee: 1.55, initialMargin: 8850, maintMargin: 8050, dailyLimit: 0.125, hours: 'livestock' }),
  I({ code: 'HE', name: 'Lean Hogs', feedSymbol: 'HE=F', category: 'Livestock', exchange: 'CME', unit: 'lb', mult: 0.01, contractSize: 40000, tickSize: 0.00025, decimals: 4, spreadTicks: 2, impact: 0.7, exchangeFee: 1.55, initialMargin: 2300, maintMargin: 2100, dailyLimit: 0.1, hours: 'livestock' }),
  I({ code: 'DC', name: 'Class III Milk', feedSymbol: 'DC=F', category: 'Livestock', exchange: 'CME', unit: 'cwt', mult: 1, contractSize: 2000, tickSize: 0.01, decimals: 2, spreadTicks: 4, impact: 1.2, exchangeFee: 1.55, initialMargin: 1500, maintMargin: 1350, dailyLimit: null, hours: 'globex23' }),
];

export const INSTRUMENT_MAP = new Map(INSTRUMENTS.map((i) => [i.code, i]));
export const getInstrument = (code: string) => INSTRUMENT_MAP.get(code);

/** unique upstream feed symbols (micros share the parent's) */
export const FEED_SYMBOLS = [...new Set(INSTRUMENTS.map((i) => i.feedSymbol))];

/** feed symbol → standard (non-micro) instrument, for feed-level metadata like limits */
export const STANDARD_BY_FEED = new Map(INSTRUMENTS.filter((i) => !i.micro).map((i) => [i.feedSymbol, i]));

export const tickValue = (m: InstrumentMeta) => m.tickSize * m.contractSize;

/** snap a price onto the instrument's tick grid; dir: 1 = round up, -1 = down, 0 = nearest */
export function snapToTick(price: number, m: InstrumentMeta, dir: -1 | 0 | 1 = 0): number {
  const t = m.tickSize;
  const raw = price / t;
  const snapped = dir === 1 ? Math.ceil(raw - 1e-9) : dir === -1 ? Math.floor(raw + 1e-9) : Math.round(raw);
  return Number((snapped * t).toFixed(6));
}
