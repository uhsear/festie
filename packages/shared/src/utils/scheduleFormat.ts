import type { FestivalDay, FestivalSet } from '../types/domain';
import { artistDisplayName, formatTime, formatTimeCompact, formatTimeParts, timeToMinutes } from './format';
import { logicalDayIndexAt } from './nowNext';
import { createDateInLocalFrame, festivalStartMinutes, getSetTimeBounds } from './setStatus';
import type { SetStatusResult } from './setStatus';
import { primarySpotifyArtist } from './links';
import { SET_SHEET_COPY } from '../constants/setSheetCopy';
import { compareNames } from './collate';
import { dayOfStart } from './calendarDays';

/**
 * Schedule-display helpers shared by both the mobile festival surfaces
 * (festival-mode, TimelineView) and any web equivalents that need
 * the same formatted output. All functions are pure and platform-agnostic.
 */

/** A duration in whole minutes: "45 min", "1 h", "1 h 15 min". 0 or less gives "0 min". */
export function fmtDurationMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/**
 * Ascending comparator for festival sets by start time within the festival day.
 *
 * A start before 06:00 belongs to the night before (`festivalStartMinutes`), so
 * `01:00` sorts after `23:30`. Sets with a startTime sort before sets without
 * one. Stable for `Array.sort`.
 * Used in the mobile timeline and crew-compare screens to order sets
 * chronologically; lifted here so both screens share an identical sort and web
 * can adopt it without duplicating the logic.
 */
export function byStartTime(a: FestivalSet, b: FestivalSet): number {
  const ta = a.startTime || '';
  const tb = b.startTime || '';
  if (ta && tb) return festivalStartMinutes(ta) - festivalStartMinutes(tb);
  if (ta && !tb) return -1;
  if (!ta && tb) return 1;
  return 0;
}

/**
 * Compact "Artist — h:mm AM" label for a set, used in the crew overlap list.
 *
 * Falls back to a truncated set id when the set is not found, so the UI always
 * has *something* to display rather than crashing or showing a blank row.
 */
export function setLabel(set: FestivalSet | undefined, fallbackId: string): string {
  if (!set) return `Set ${fallbackId.slice(0, 6)}`;
  const hasName = set.displayName || set.artist || set.artists?.length;
  const artist = hasName ? artistDisplayName(set) : `Set ${fallbackId.slice(0, 6)}`;
  const time = set.startTime ? ` — ${formatTime(set.startTime)}` : '';
  return `${artist}${time}`;
}

interface DayChip {
  label: string;
  /** Compact chip text: a weekday label shortened to 'Sat'; any other label kept whole. */
  short: string;
  date: string | null;
  a11y: string;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Noon avoids any DST or UTC shift moving the weekday. */
function dayKeyDate(date: string | undefined | null): Date | null {
  const key = date?.slice(0, 10) ?? '';
  if (!DAY_KEY.test(key)) return null;
  const d = createDateInLocalFrame(key, 12, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

const BARE_WEEKDAY = /^(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?$/i;

/**
 * A label that is only a weekday name must agree with the date. Admin-entered
 * labels drift (a Sunday date labelled 'Saturday'), and the date is the truth.
 */
function reconcileWeekdayLabel(label: string, d: Date | null): string {
  if (!d || !BARE_WEEKDAY.test(label)) return label;
  return d.toLocaleDateString('en-US', { weekday: label.length <= 3 ? 'short' : 'long' });
}

/** The server's festival rows hold null where the app's days hold undefined. */
interface DayName {
  date?: string | null;
  label?: string | null;
}

function computeDayChip(day: DayName): DayChip {
  const d = dayKeyDate(day.date);
  const shortDate = d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null;
  const long = d ? d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : null;
  const label = reconcileWeekdayLabel(
    day.label?.trim() || (d ? d.toLocaleDateString('en-US', { weekday: 'long' }) : '') || day.date || 'Day',
    d,
  );
  const date = shortDate && !label.includes(shortDate) ? shortDate : null;
  const short = d && BARE_WEEKDAY.test(label) ? d.toLocaleDateString('en-US', { weekday: 'short' }) : label;
  return { label, short, date, a11y: date && long ? `${label}, ${long}` : label };
}

const DAY_CHIP_CACHE_MAX = 512;
const dayChipCache = new Map<string, DayChip>();

/**
 * Day chip text: label (or weekday), short date, and a screen-reader string.
 *
 * Memoised by its two inputs: the chip is a pure function of the date string and
 * the label, and every render of a day strip asks for it again (up to five
 * toLocaleDateString calls each). The result is frozen because it is shared.
 * Keyed by input rather than by a cached Intl formatter, so a changed device time
 * zone cannot leave a formatter from the old zone behind.
 */
export function formatDayChip(day: DayName): DayChip {
  const key = `${day.date ?? ''}\u0000${day.label ?? ''}`;
  const hit = dayChipCache.get(key);
  if (hit) return hit;
  const chip = Object.freeze(computeDayChip(day));
  if (dayChipCache.size >= DAY_CHIP_CACHE_MAX) dayChipCache.clear();
  dayChipCache.set(key, chip);
  return chip;
}

/** The organizer's day label with a wrong weekday corrected from the date, as the day tabs show it; '' when there is none. */
export function checkedDayLabel(day: DayName | null | undefined): string {
  return day?.label ? formatDayChip(day).label : '';
}

/** 'Saturday, Nov 7', or the label alone when the day has no date. */
function dayHeading(day: Pick<FestivalDay, 'date' | 'label'>): string {
  const chip = formatDayChip(day);
  return chip.date ? `${chip.label}, ${chip.date}` : chip.label;
}

/**
 * '3–3:55 PM', '11 AM–12:30 PM' or '21:00–22:30', the start alone, or '' with no start. Every set row, tile and
 * sheet shows this. It is short enough for a grid tile; for a spoken label use spokenSetTimeRange.
 */
export function formatSetTimeRange(set: Pick<FestivalSet, 'startTime' | 'endTime'>, locale?: string): string {
  const start = formatTimeCompact(set.startTime, locale);
  if (!start || !set.endTime) return start;
  const { period } = formatTimeParts(set.endTime, locale);
  // An end at an earlier clock time is the next day, so "8 AM–2 AM" keeps both markers.
  const shared = period && start.endsWith(` ${period}`) && timeToMinutes(set.endTime) > timeToMinutes(set.startTime);
  return `${shared ? start.slice(0, -period.length - 1) : start}–${formatTimeCompact(set.endTime, locale)}`;
}

/** formatSetTimeRange for a screen reader: '3:00 PM to 3:55 PM', the start alone, or ''. */
export function spokenSetTimeRange(set: Pick<FestivalSet, 'startTime' | 'endTime'>): string {
  const start = formatTime(set.startTime);
  return start && set.endTime ? `${start} to ${formatTime(set.endTime)}` : start;
}

/** 'Saturday, Nov 7 · 3–3:55 PM · In 2h', with the date the set starts on, also after midnight. */
export function formatSetWhen(set: FestivalSet, days: FestivalDay[], status: SetStatusResult | null): string {
  const parts: string[] = [];
  const day = typeof set.dayIndex === 'number' ? days[set.dayIndex] : undefined;
  if (day) parts.push(dayHeading(dayOfStart(day, set.startTime)));
  parts.push(formatSetTimeRange(set) || 'Time TBA');
  if (status?.status === 'live') parts.push('Live now');
  else if (status?.status === 'soon' || status?.status === 'upcoming') parts.push(status.label);
  else if (status?.status === 'past') parts.push('Ended');
  return parts.join(' · ');
}

/** Time order for the cards, with sets already over today split off. */
export function splitCardsByNow(
  sets: FestivalSet[],
  opts: { days: FestivalDay[]; nowMs: number; timeZone?: string; separator?: string },
): { earlier: FestivalSet[]; rest: FestivalSet[] } {
  const { days, nowMs, timeZone, separator } = opts;
  const sorted = [...sets].sort(
    (a, b) =>
      byStartTime(a, b) ||
      compareNames(artistDisplayName(a, separator), artistDisplayName(b, separator)),
  );
  const today = logicalDayIndexAt(days, nowMs, timeZone);
  if (today === null) return { earlier: [], rest: sorted };
  const earlier: FestivalSet[] = [];
  const rest: FestivalSet[] = [];
  for (const set of sorted) {
    const endMs = set.dayIndex === today ? getSetTimeBounds(set, days, timeZone)?.endMs : undefined;
    (endMs !== undefined && endMs <= nowMs ? earlier : rest).push(set);
  }
  return { earlier, rest };
}

/** Button text for the Reminder & note panel. */
export function reminderNoteSummary(minutes: number | null | undefined, hasNote: boolean, canRemind: boolean): string {
  const parts: string[] = [];
  if (canRemind) parts.push(minutes ? `Reminder ${SET_SHEET_COPY.reminder.chipLabel(minutes)} before` : 'Remind me');
  parts.push(hasNote ? 'Note added' : 'Add a note');
  return parts.join(' · ');
}

interface ListenRow {
  setId: string;
  name: string;
  /** The primary artist's Spotify page (https only), or null. */
  spotifyUrl: string | null;
}

export interface ListenDay {
  label: string;
  rows: ListenRow[];
}

/** "Listen before you go": the given sets by festival day in time order, unscheduled last. Link-outs only, no user OAuth. */
export function buildListenList(sets: FestivalSet[], days: FestivalDay[], separator?: string): ListenDay[] {
  const byDay = new Map<number, ListenDay>();
  for (const set of [...sets].sort(byStartTime)) {
    const day = typeof set.dayIndex === 'number' ? days[set.dayIndex] : undefined;
    const key = day ? (set.dayIndex as number) : Number.MAX_SAFE_INTEGER;
    let group = byDay.get(key);
    if (!group) byDay.set(key, (group = { label: day ? dayHeading(day) : 'Unscheduled', rows: [] }));
    const url = primarySpotifyArtist(set)?.url ?? null;
    group.rows.push({
      setId: set.id,
      name: artistDisplayName(set, separator),
      spotifyUrl: url && /^https?:\/\//i.test(url) ? url : null,
    });
  }
  return [...byDay.entries()].sort(([a], [b]) => a - b).map(([, group]) => group);
}

/** Plain text for "Copy as text": a title line, then each day with one artist per line and its Spotify link. */
export function listenListText(festivalName: string, list: ListenDay[]): string {
  const lines = [`Listen before you go: ${festivalName}`];
  for (const day of list) {
    lines.push('', day.label);
    for (const row of day.rows) lines.push(row.spotifyUrl ? `- ${row.name}: ${row.spotifyUrl}` : `- ${row.name}`);
  }
  return lines.join('\n');
}
