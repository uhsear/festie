import type { FestivalDay, FestivalSet, Priority, SosEntry } from '../types/domain';
import { MISSED_CHECKIN_MESSAGE } from '../constants/config';
import { FESTIVAL_DAY_START_HOUR, getSetTimeBounds, wallMs } from './setStatus';
import { formatClock } from './format';
import { formatSpan } from './formatSpan';
import { timeAgo } from './timeAgo';

/**
 * Day-of selectors for the "Now" surface and the app-wide SOS banner. Pure and
 * platform-agnostic: `nowMs` is injected, and every set bound comes from
 * `getSetTimeBounds` (the one place that resolves dates, zones and the
 * past-midnight rollover). The first page load of the web app holds this file;
 * dayOf.ts re-exports it and holds what only the Now page and the crew screens need.
 */

/** A set resolved to absolute bounds. `priority` is null in lineup (guest) mode. */
export interface DayOfSet {
  set: FestivalSet;
  start: number;
  end: number;
  priority: Priority | null;
}

/**
 * Where `now` sits in the festival:
 * - `none`: no usable days.
 * - `before`: earlier than the first festival day.
 * - `during`: inside a festival day (or a rest day between two).
 * - `after`: past the last festival day.
 */
type DayOfPhase = 'none' | 'before' | 'during' | 'after';

export interface NowNextSelection {
  phase: DayOfPhase;
  /** Index of the logical festival day containing now, or null. */
  dayIndex: number | null;
  /** When the festival starts (earliest lineup set, else day 1). Set while `before`. */
  startsAt: number | null;
  /** False when `startsAt` is only a day boundary (no set time known), so surfaces show the weekday, not a clock. */
  startsAtTimed: boolean;
  /** Sets playing now, soonest-ending first. */
  current: DayOfSet[];
  /** Sets starting after now, soonest first, capped at `upcomingLimit`. */
  upcoming: DayOfSet[];
  /** How many source sets (picks, or the lineup) fall on the current logical day. */
  todayCount: number;
  /** True when no set has a usable time (nothing scheduled or still loading), so "no picks today" would be untrue. */
  lineupEmpty: boolean;
}

/**
 * Index of the logical festival day that contains `nowMs`, or null. A logical day runs 06:00 to 06:00
 * the next morning, because sets before 6 AM belong to the previous day (CONTEXT.md).
 */
export function logicalDayIndexAt(days: ReadonlyArray<Pick<FestivalDay, 'date'>>, nowMs: number, timeZone?: string): number | null {
  for (let i = 0; i < days.length; i++) {
    const date = days[i]?.date;
    if (!date) continue;
    const start = wallMs(date, FESTIVAL_DAY_START_HOUR, 0, timeZone);
    const end = wallMs(date, FESTIVAL_DAY_START_HOUR + 24, 0, timeZone);
    if (nowMs >= start && nowMs < end) return i;
  }
  return null;
}

/**
 * True when the festival is on today and `selectedDay` is another of its days. The Now strip
 * belongs to today: a Tomorrow tab must not announce a set playing now.
 */
export function isAnotherDayThanToday(
  selectedDay: number | null | undefined,
  days: ReadonlyArray<Pick<FestivalDay, 'date'>>,
  nowMs: number,
  timeZone?: string,
): boolean {
  const today = logicalDayIndexAt(days, nowMs, timeZone);
  return today !== null && selectedDay != null && selectedDay !== today;
}

/** End of the logical festival day containing `nowMs` (06:00 the next morning), or null outside a festival day. */
export function logicalDayEndAt(days: ReadonlyArray<Pick<FestivalDay, 'date'>>, nowMs: number, timeZone?: string): number | null {
  const index = logicalDayIndexAt(days, nowMs, timeZone);
  const date = index == null ? undefined : days[index]?.date;
  return date ? wallMs(date, FESTIVAL_DAY_START_HOUR + 24, 0, timeZone) : null;
}

interface SelectNowNextInput {
  sets: FestivalSet[];
  days: ReadonlyArray<Pick<FestivalDay, 'date'>>;
  /** The user's picks. Omit (guest) to read NOW/NEXT from the whole lineup. */
  picks?: Record<string, Priority> | null;
  nowMs: number;
  timeZone?: string;
  upcomingLimit?: number;
}

/**
 * Split picked sets (or the lineup, for a guest) into NOW and UP NEXT, and
 * place `now` within the festival so the surface can choose its empty state.
 */
export function selectNowNext({
  sets,
  days,
  picks,
  nowMs,
  timeZone,
  upcomingLimit = 5,
}: SelectNowNextInput): NowNextSelection {
  const dated = days.filter((d) => d?.date);
  if (!dated.length) {
    return { phase: 'none', dayIndex: null, startsAt: null, startsAtTimed: false, current: [], upcoming: [], todayCount: 0, lineupEmpty: true };
  }

  const lineup: DayOfSet[] = [];
  const source: DayOfSet[] = [];
  for (const set of sets) {
    const bounds = getSetTimeBounds(set, days, timeZone);
    if (!bounds) continue;
    const priority = picks ? (picks[set.id] ?? null) : null;
    const timed = { set, start: bounds.startMs, end: bounds.endMs, priority };
    lineup.push(timed);
    if (!picks || priority) source.push(timed);
  }

  const firstStart = wallMs(dated[0]!.date, FESTIVAL_DAY_START_HOUR, 0, timeZone);
  const lastEnd = wallMs(dated[dated.length - 1]!.date, FESTIVAL_DAY_START_HOUR + 24, 0, timeZone);
  // A late set can run past the 06:00 boundary; it is still "during".
  const lastSetEnd = lineup.reduce((max, s) => Math.max(max, s.end), lastEnd);
  const earliestSet = lineup.reduce((min, s) => Math.min(min, s.start), Infinity);
  const festivalStart = Math.min(firstStart, earliestSet);

  let phase: DayOfPhase = 'during';
  if (nowMs < festivalStart) phase = 'before';
  else if (nowMs >= lastSetEnd) phase = 'after';

  const dayIndex = phase === 'during' ? logicalDayIndexAt(days, nowMs, timeZone) : null;

  return {
    phase,
    dayIndex,
    startsAt:
      phase === 'before' ? (Number.isFinite(earliestSet) ? earliestSet : wallMs(dated[0]!.date, 0, 0, timeZone)) : null,
    startsAtTimed: Number.isFinite(earliestSet),
    current: source.filter((s) => s.start <= nowMs && s.end > nowMs).sort((a, b) => a.end - b.end),
    upcoming: source
      .filter((s) => s.start > nowMs)
      .sort((a, b) => a.start - b.start)
      .slice(0, upcomingLimit),
    todayCount: dayIndex === null ? 0 : source.filter((s) => s.set.dayIndex === dayIndex).length,
    lineupEmpty: lineup.length === 0,
  };
}

/** `8:00 PM` (`20:00` where the locale uses a 24-hour clock) in the festival zone, the same form as `formatTime`; device-local when no zone is known. */
export function fmtZonedClock(ms: number, timeZone?: string): string {
  return formatClock(ms, timeZone);
}

/** Short weekday plus clock, e.g. `Sat 8:00 PM`, in the festival zone. */
export function fmtZonedDayClock(ms: number, timeZone?: string): string {
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', ...(timeZone ? { timeZone } : {}) }).format(
    new Date(ms),
  );
  return `${weekday} ${fmtZonedClock(ms, timeZone)}`;
}

const RELATIVE_START_MINS = 12 * 60;

/** True while `fmtStartsIn` still counts down (`in 3 h 10 min`); false once it shows a weekday and clock. */
export function startsInIsRelative(startMs: number, nowMs: number): boolean {
  return Math.floor((startMs - nowMs) / 60_000) < RELATIVE_START_MINS;
}

/**
 * When a set starts, relative to now: `starting now`, `in 25 min`, `in 3 h 10 min`,
 * then a weekday and clock (`Sat 20:00`) once it is 12 hours or more away.
 */
export function fmtStartsIn(startMs: number, nowMs: number, timeZone?: string): string {
  const mins = Math.floor((startMs - nowMs) / 60_000);
  if (mins < 1) return 'starting now';
  if (startsInIsRelative(startMs, nowMs)) return `in ${formatSpan(mins)}`;
  return fmtZonedDayClock(startMs, timeZone);
}

/** Minutes left in a live set, as `12 min left` or `1 h 5 min left`. */
export function fmtTimeLeft(endMs: number, nowMs: number): string {
  return `${formatSpan((endMs - nowMs) / 60_000)} left`;
}

// ── SOS ──────────────────────────────────────────────────────────────────────

/**
 * Active SOS entries for the open crew, newest first. A null crew id keeps
 * every entry, matching the store's own guard while it is unscoped.
 */
export function selectActiveSos(activeSosList: ReadonlyArray<SosEntry>, crewId: string | null | undefined): SosEntry[] {
  return activeSosList
    .filter((e) => !crewId || e.crewId === crewId)
    .sort((a, b) => new Date(b.raisedAt).getTime() - new Date(a.raisedAt).getTime());
}

/** Who raised the SOS, from the viewer's side. */
function sosRaiserName(entry: SosEntry, selfUserId?: string | null): string {
  return entry.userId === selfUserId ? 'You' : entry.username || 'A crew member';
}

/**
 * Banner headline without a time, so it only changes when the set of SOS
 * entries changes: safe to announce through a live region.
 * `Dani needs help`, `You sent an SOS`, `Dani and 2 others need help`.
 */
export function sosHeadline(entries: ReadonlyArray<SosEntry>, selfUserId?: string | null): string {
  const first = entries[0];
  if (!first) return '';
  const name = sosRaiserName(first, selfUserId);
  if (entries.length === 1) return name === 'You' ? sosCardTitle(first, true) : `${name} needs help`;
  const others = entries.length - 1;
  return `${name} and ${others} other${others === 1 ? '' : 's'} need help`;
}

/** True when a check-in timer ran out and the server raised this SOS: the person pressed nothing. */
export function isMissedCheckin(entry: SosEntry): boolean {
  return entry.message === MISSED_CHECKIN_MESSAGE;
}

/** Title of one SOS card, in the words of its push (lib/sos-raise.ts). */
export function sosCardTitle(entry: SosEntry, isMine: boolean): string {
  if (isMissedCheckin(entry)) return isMine ? 'You missed your check-in' : `${entry.username} missed their check-in`;
  return isMine ? 'You sent an SOS' : `${entry.username} sent an SOS`;
}

/** `SOS 4m ago`, from the newest entry. Reads Date.now() like `timeAgo`. */
export function sosWhen(entries: ReadonlyArray<SosEntry>): string {
  const ms = entries[0] ? new Date(entries[0].raisedAt).getTime() : NaN;
  return Number.isFinite(ms) ? `SOS ${timeAgo(ms)}` : 'SOS';
}

/** `sosPillText` as the name and the rest, so a screen that must cut a long name keeps the count and the minutes. */
export function sosPillParts(entries: ReadonlyArray<SosEntry>, selfUserId?: string | null): [name: string, rest: string] {
  const first = entries[0];
  if (!first) return ['', ''];
  const name = first.userId === selfUserId ? 'Your SOS' : sosRaiserName(first, selfUserId);
  const minutes = Math.floor((Date.now() - new Date(first.raisedAt).getTime()) / 60_000);
  const when = Number.isNaN(minutes) ? '' : minutes < 1 ? 'now' : `${minutes} min`;
  const others = entries.length - 1;
  if (others) return [name, `and ${others} other${others === 1 ? '' : 's'}${when && `, ${when}`}`];
  return [when ? `${name},` : name, when];
}

/** The pill after the arrival, from the newest entry: `Maya, 1 min`, `Maya and 1 other, now`, `Your SOS, 4 min`. */
export function sosPillText(entries: ReadonlyArray<SosEntry>, selfUserId?: string | null): string {
  return sosPillParts(entries, selfUserId).filter(Boolean).join(' ');
}
