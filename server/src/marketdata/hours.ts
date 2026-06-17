import type { HoursTemplate, InstrumentMeta } from './instruments.js';

/**
 * Trading-hours engine (all schedules in US Eastern Time, DST-aware via Intl).
 * Holidays are not modeled — sessions follow the regular weekly template.
 */

export interface EtTime {
  dow: number; // 0=Sun … 6=Sat
  minutes: number; // minutes since ET midnight
  dayKey: string; // YYYY-MM-DD in ET
}

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function etTime(date = new Date()): EtTime {
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour) % 24; // "24" guard
  return {
    dow: DOW[parts.weekday] ?? 0,
    minutes: hour * 60 + Number(parts.minute),
    dayKey: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

const hm = (h: number, m = 0) => h * 60 + m;

/** weekly session windows per template: per weekday, list of [startMin, endMin) ET */
function windowsFor(template: HoursTemplate, dow: number): [number, number][] {
  const weekday = dow >= 1 && dow <= 5;
  switch (template) {
    case 'globex23':
      if (dow === 0) return [[hm(18), hm(24)]];
      if (dow === 6) return [];
      if (dow === 5) return [[0, hm(17)]];
      return [[0, hm(17)], [hm(18), hm(24)]];
    case 'grains':
      if (dow === 0) return [[hm(20), hm(24)]];
      if (dow === 6) return [];
      if (dow === 5) return [[0, hm(8, 45)], [hm(9, 30), hm(14, 20)]];
      return [[0, hm(8, 45)], [hm(9, 30), hm(14, 20)], [hm(20), hm(24)]];
    case 'livestock':
      return weekday ? [[hm(9, 30), hm(14, 5)]] : [];
    case 'lumber':
      return weekday ? [[hm(9), hm(16, 5)]] : [];
    case 'ice_coffee':
      return weekday ? [[hm(4, 15), hm(13, 30)]] : [];
    case 'ice_sugar':
      return weekday ? [[hm(3, 30), hm(13)]] : [];
    case 'ice_cocoa':
      return weekday ? [[hm(4, 45), hm(13, 30)]] : [];
    case 'ice_cotton':
      if (dow === 0) return [[hm(21), hm(24)]];
      if (dow === 6) return [];
      if (dow === 5) return [[0, hm(14, 20)]];
      return [[0, hm(14, 20)], [hm(21), hm(24)]];
    case 'ice_oj':
      return weekday ? [[hm(8), hm(14)]] : [];
  }
}

/** the daily settlement moment (ET minutes) — end of the liquid session */
export function settleMinute(template: HoursTemplate): number {
  switch (template) {
    case 'globex23': return hm(17);
    case 'grains': return hm(14, 20);
    case 'livestock': return hm(14, 5);
    case 'lumber': return hm(16, 5);
    case 'ice_coffee': return hm(13, 30);
    case 'ice_sugar': return hm(13);
    case 'ice_cocoa': return hm(13, 30);
    case 'ice_cotton': return hm(14, 20);
    case 'ice_oj': return hm(14);
  }
}

/** settlement days: Mon–Fri */
export const isSettleDay = (dow: number) => dow >= 1 && dow <= 5;

export function isOpenAt(template: HoursTemplate, t: EtTime): boolean {
  return windowsFor(template, t.dow).some(([a, b]) => t.minutes >= a && t.minutes < b);
}

/** Sandbox override: MARKETS_ALWAYS_OPEN=1 keeps every market open 24/7 (demo mode). */
export const ALWAYS_OPEN = process.env.MARKETS_ALWAYS_OPEN === '1';

export const isOpen = (m: InstrumentMeta, date = new Date()) => ALWAYS_OPEN || isOpenAt(m.hours, etTime(date));

/** minutes until the next session opens (0 if open now); scans up to a week */
export function minutesToOpen(template: HoursTemplate, date = new Date()): number {
  const now = etTime(date);
  if (isOpenAt(template, now)) return 0;
  let dow = now.dow;
  let minutes = now.minutes;
  for (let added = 0; added < 8 * 1440; ) {
    const wins = windowsFor(template, dow);
    const next = wins.find(([a]) => a > minutes);
    if (next) return added + (next[0] - minutes);
    added += 1440 - minutes;
    minutes = 0;
    dow = (dow + 1) % 7;
    // check window starting at midnight of the new day
    const w0 = windowsFor(template, dow).find(([a]) => a === 0);
    if (w0) return added;
  }
  return -1;
}

/** human-readable schedule, shown in the UI */
export function hoursLabel(template: HoursTemplate): string {
  switch (template) {
    case 'globex23': return 'Sun 6pm – Fri 5pm ET (halt 5–6pm daily)';
    case 'grains': return 'Sun–Fri 8pm–8:45am & 9:30am–2:20pm ET';
    case 'livestock': return 'Mon–Fri 9:30am–2:05pm ET';
    case 'lumber': return 'Mon–Fri 9am–4:05pm ET';
    case 'ice_coffee': return 'Mon–Fri 4:15am–1:30pm ET';
    case 'ice_sugar': return 'Mon–Fri 3:30am–1pm ET';
    case 'ice_cocoa': return 'Mon–Fri 4:45am–1:30pm ET';
    case 'ice_cotton': return 'Sun–Fri 9pm–2:20pm ET';
    case 'ice_oj': return 'Mon–Fri 8am–2pm ET';
  }
}
