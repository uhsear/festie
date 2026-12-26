/**
 * calendarDays.ts: the date beside a set time and the days until a festival, one rule for the app, the server pages and
 * the push texts. Pure.
 */
import { addDaysToDateKey, startsAfterMidnight, zoneOffsetMsAt } from './setStatus';

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The day to name beside a start time. A set at 12:30 AM stands in the list of Wednesday, but it starts on Thursday, so
 * its line says Thursday. A heading over a list keeps the festival day. A day without a date comes back unchanged.
 */
export function dayOfStart<T extends { date?: string | null; label?: string | null }>(day: T, startTime: string | null | undefined): T {
  const key = day.date?.slice(0, 10) ?? '';
  if (!startsAfterMidnight(startTime) || !DATE_KEY.test(key)) return day;
  const date = addDaysToDateKey(key, 1);
  const weekday = day.label && day.label.trim().length <= 3 ? 'short' : 'long';
  return { ...day, date, label: new Date(date).toLocaleDateString('en-US', { weekday, timeZone: 'UTC' }) };
}

/** `YYYY-MM-DD` of an instant in the festival zone, or on the device without one. */
export function dateKeyAt(ms: number, timeZone?: string): string {
  const offset = timeZone ? zoneOffsetMsAt(ms, timeZone) : new Date(ms).getTimezoneOffset() * -60_000;
  return new Date(ms + offset).toISOString().slice(0, 10);
}

/** Dates from now to `date` (`YYYY-MM-DD`), not hours: 0 on the day itself, 1 all of the day before. */
export function calendarDaysUntil(date: string, nowMs: number, timeZone?: string): number {
  return (Date.parse(date) - Date.parse(dateKeyAt(nowMs, timeZone))) / 86_400_000;
}
