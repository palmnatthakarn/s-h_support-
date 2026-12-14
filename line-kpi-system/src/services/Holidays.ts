import { HolidaySettings } from '../models/HolidaySettings';

/**
 * Task 046 — holidays for the response status (Monitor, บทสนทนา).
 * A message sent on a day off counts as sent at 00:00 of the next working day (Bangkok):
 * during the holiday the chat shows "normal"; from the next working day it waits as usual.
 */
export interface Holidays { weekdays: number[]; dates: { date: string; name: string }[] }

const DAY_MS = 86_400_000;
const BKK_MS = 7 * 3_600_000;
let cache: { at: number; value: Holidays } | null = null;

export async function getHolidays(): Promise<Holidays> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const doc = await HolidaySettings.findOne({ key: 'default' }).lean();
  const value: Holidays = doc
    ? { weekdays: doc.weekdays ?? [], dates: (doc.dates ?? []).map((d) => ({ date: d.date, name: d.name ?? '' })) }
    : { weekdays: [0, 6], dates: [] };
  cache = { at: Date.now(), value };
  return value;
}
export function clearHolidayCache() { cache = null; }

/** Bangkok calendar day 'YYYY-MM-DD' and its 00:00 instant */
const dayKey = (bkkMidnightMs: number) => new Date(bkkMidnightMs + BKK_MS).toISOString().slice(0, 10);
const bkkMidnight = (t: number) => Math.floor((t + BKK_MS) / DAY_MS) * DAY_MS - BKK_MS;

export function isHoliday(h: Holidays, at: Date | number): { holiday: boolean; name: string } {
  const m = bkkMidnight(typeof at === 'number' ? at : at.getTime());
  const key = dayKey(m);
  const one = h.dates.find((d) => d.date === key);
  if (one) return { holiday: true, name: one.name || 'วันหยุด' };
  const wd = new Date(m + BKK_MS).getUTCDay();
  return { holiday: h.weekdays.includes(wd), name: h.weekdays.includes(wd) ? 'วันหยุดประจำสัปดาห์' : '' };
}

/** Holiday stretches [start, end) between `from` and `to`, merged; end = 00:00 of the next working day */
export function holidayRanges(h: Holidays, from: Date, to: Date): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  for (let m = bkkMidnight(from.getTime()); m <= to.getTime(); m += DAY_MS) {
    if (!isHoliday(h, m).holiday) continue;
    const last = out[out.length - 1];
    if (last && last.end.getTime() === m) last.end = new Date(m + DAY_MS);
    else out.push({ start: new Date(m), end: new Date(m + DAY_MS) });
  }
  // a stretch that reaches `to` keeps going until the next working day
  const last = out[out.length - 1];
  if (last) while (isHoliday(h, last.end).holiday && last.end.getTime() - to.getTime() < 60 * DAY_MS) last.end = new Date(last.end.getTime() + DAY_MS);
  return out;
}

/**
 * Mongo expression: the time a customer message starts counting.
 * Inside a holiday stretch → the stretch's end, else the time itself.
 */
export function effectiveAtExpr(field: string, ranges: { start: Date; end: Date }[]): unknown {
  if (!ranges.length) return field;
  return {
    $switch: {
      branches: ranges.map((r) => ({ case: { $and: [{ $gte: [field, r.start] }, { $lt: [field, r.end] }] }, then: r.end })),
      default: field,
    },
  };
}

/** Same as effectiveAtExpr, in JS: a time inside a holiday stretch counts from the stretch's end */
export function effectiveAt(at: Date, ranges: { start: Date; end: Date }[]): Date {
  const t = at.getTime();
  const r = ranges.find((x) => t >= x.start.getTime() && t < x.end.getTime());
  return r ? r.end : at;
}

/** Ranges for the last 60 days, enough for any chat the screens still show */
export async function recentHolidayRanges(now = new Date()) {
  return holidayRanges(await getHolidays(), new Date(now.getTime() - 60 * DAY_MS), now);
}
