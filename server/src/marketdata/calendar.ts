/**
 * Economic calendar — deterministic generator for the recurring reports that
 * move commodities. Times are the official release times (ET → unix).
 * Labeled "approximate schedule" in the UI: holiday shifts are not modeled.
 */

export interface EconEvent {
  ts: number; // unix seconds
  title: string;
  impact: 'high' | 'medium';
  categories: string[]; // affected categories
}

// FOMC decision days, 2026 (second day of each meeting, 14:00 ET)
const FOMC_2026 = ['2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-07-29', '2026-09-16', '2026-10-28', '2026-12-09'];

function etDate(y: number, mo: number, d: number, hh: number, mm: number): number {
  // construct a UTC guess then correct using the actual ET offset at that moment
  const guess = Date.UTC(y, mo - 1, d, hh + 5, mm); // assume EST first
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: false });
  const got = Number(fmt.format(new Date(guess)));
  const diff = hh - (got % 24);
  return Math.floor((guess + diff * 3600_000) / 1000);
}

function* daysAhead(from: Date, n: number): Generator<{ y: number; mo: number; d: number; dow: number; iso: string }> {
  for (let i = 0; i < n; i++) {
    const dt = new Date(from.getTime() + i * 86400_000);
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
    const iso = fmt.format(dt);
    const [y, mo, d] = iso.split('-').map(Number);
    const dowFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' });
    const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[dowFmt.format(dt)] ?? 0;
    yield { y, mo, d, dow, iso };
  }
}

export function upcomingEvents(daysSpan = 16, now = new Date()): EconEvent[] {
  const out: EconEvent[] = [];
  const seenMonthly = new Set<string>();

  for (const day of daysAhead(now, daysSpan)) {
    const { y, mo, d, dow, iso } = day;
    // EIA Petroleum Status — Wednesdays 10:30
    if (dow === 3) out.push({ ts: etDate(y, mo, d, 10, 30), title: 'EIA Petroleum Status Report', impact: 'high', categories: ['Energy'] });
    // EIA Natural Gas Storage — Thursdays 10:30
    if (dow === 4) out.push({ ts: etDate(y, mo, d, 10, 30), title: 'EIA Natural Gas Storage', impact: 'high', categories: ['Energy'] });
    // USDA Crop Progress — Mondays 16:00, Apr–Nov
    if (dow === 1 && mo >= 4 && mo <= 11) out.push({ ts: etDate(y, mo, d, 16, 0), title: 'USDA Crop Progress', impact: 'medium', categories: ['Grains'] });
    // USDA WASDE — ~12th of the month, 12:00 (first weekday on/after the 10th)
    if (d >= 10 && d <= 14 && dow >= 1 && dow <= 5 && !seenMonthly.has(`wasde-${mo}`)) {
      seenMonthly.add(`wasde-${mo}`);
      out.push({ ts: etDate(y, mo, d, 12, 0), title: 'USDA WASDE Report', impact: 'high', categories: ['Grains', 'Softs', 'Livestock'] });
    }
    // Cattle on Feed — 3rd Friday 15:00
    if (dow === 5 && d >= 15 && d <= 21) out.push({ ts: etDate(y, mo, d, 15, 0), title: 'USDA Cattle on Feed', impact: 'medium', categories: ['Livestock'] });
    // Nonfarm Payrolls — 1st Friday 08:30
    if (dow === 5 && d <= 7) out.push({ ts: etDate(y, mo, d, 8, 30), title: 'US Nonfarm Payrolls', impact: 'high', categories: ['Metals', 'Energy'] });
    // CPI — ~11th, 08:30 (first weekday on/after the 11th)
    if (d >= 11 && d <= 15 && dow >= 1 && dow <= 5 && !seenMonthly.has(`cpi-${mo}`)) {
      seenMonthly.add(`cpi-${mo}`);
      out.push({ ts: etDate(y, mo, d, 8, 30), title: 'US CPI', impact: 'high', categories: ['Metals'] });
    }
    // FOMC decisions
    if (FOMC_2026.includes(iso)) out.push({ ts: etDate(y, mo, d, 14, 0), title: 'FOMC Rate Decision', impact: 'high', categories: ['Metals', 'Energy'] });
  }

  const nowS = Math.floor(now.getTime() / 1000);
  return out.filter((e) => e.ts > nowS - 3600).sort((a, b) => a.ts - b.ts);
}
