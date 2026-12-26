import { FestivalSet, FestivalDay } from '../types/domain';
import { formatTime } from './format';
import { COPY } from '../constants/copy';

// Sets that start before this hour belong to the previous festival day (CONTEXT.md "Day").
export const FESTIVAL_DAY_START_HOUR = 6;

/**
 * A set's start in minutes from its logical day's midnight. A start before
 * 06:00 belongs to the night before, so it counts from the next calendar day
 * (`01:00` gives 1500, which sorts after `23:30`).
 */
export function festivalStartMinutes(startTime: string): number {
  const [hh = 0, mm = 0] = startTime.split(':').map((x) => parseInt(x, 10));
  return hh * 60 + mm + (hh < FESTIVAL_DAY_START_HOUR ? 1440 : 0);
}

/** True when a set starts after midnight, so it shows as part of the previous day's night. */
export function startsAfterMidnight(startTime?: string | null): boolean {
  if (!startTime) return false;
  const hh = parseInt(startTime.split(':')[0]!, 10);
  return !Number.isNaN(hh) && hh < FESTIVAL_DAY_START_HOUR;
}

/**
 * A set's minute range from its logical day's midnight, for placing it on a
 * timeline or grid and for overlap math. The start follows
 * `festivalStartMinutes`; the end rolls forward a day until it is after the
 * start. 23:30-01:00 gives 1410-1500 and 00:30-02:00 gives 1470-1560.
 * Returns null when either time is missing.
 */
export function setMinuteRange(set: {
  startTime?: string | null;
  endTime?: string | null;
}): { start: number; end: number } | null {
  if (!set.startTime || !set.endTime) return null;
  const start = festivalStartMinutes(set.startTime);
  const [hh = 0, mm = 0] = set.endTime.split(':').map((x) => parseInt(x, 10));
  let end = hh * 60 + mm;
  while (end <= start) end += 1440;
  return { start, end };
}

export type SetStatus = 'past' | 'live' | 'upcoming' | 'soon' | 'later' | 'tba';

export interface SetStatusResult {
  status: SetStatus;
  label: string;
  minutesUntil: number;
  /** 0–1 float for how far through the set we are (only meaningful when live). */
  progress: number;
}

/**
 * Build a `Date` for a `YYYY-MM-DD` day-key plus an `HH:MM` wall-clock time in a
 * single, consistent **local** frame — never touching the JS Date string parser.
 *
 * Why this matters: `new Date('2026-06-15')` is parsed as UTC midnight, whereas
 * `new Date('2026-06-15T00:00:00')` is parsed as *local* midnight, and `setHours`
 * always operates in local time. Mixing those two parse modes (e.g. comparing a
 * UTC-parsed set time against a local `now`) silently shifts every comparison by
 * the machine's UTC offset, so a set looks "live" / "past" at the wrong moment for
 * any non-UTC user. CI runs in UTC, so the skew is invisible there. By splitting
 * the date string ourselves and seeding the calendar fields explicitly, the result
 * is anchored to the same local frame regardless of how the host parses strings.
 */
export function createDateInLocalFrame(dateStr: string, hours: number, minutes: number): Date {
  const [y, m, d] = dateStr
    .slice(0, 10)
    .split('-')
    .map((x) => parseInt(x, 10));
  const date = new Date();
  // setFullYear(year, monthIndex, day) — month is 0-based.
  date.setFullYear(y!, m! - 1, d!);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

/** Shift a `YYYY-MM-DD` day-key by `n` calendar days (TZ-agnostic, via UTC math). */
export function addDaysToDateKey(dayKey: string, n: number): string {
  const [y, m, d] = dayKey.split('-').map((x) => parseInt(x, 10));
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + n);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

// Building an Intl.DateTimeFormat is far slower than using one, and this runs per set on every render.
const offsetFormatters = new Map<string, Intl.DateTimeFormat>();
// The same set times are resolved again on every render, so remember each answer. Per zone, cleared whole at the cap.
const OFFSET_CACHE_MAX = 20_000;
const offsetCache = new Map<string, Map<number, number>>();

/** The offset (ms) the given IANA zone is from UTC at a particular instant. */
export function zoneOffsetMsAt(instantMs: number, timeZone: string): number {
  // Offsets change on whole minutes, so key by the minute: a ticking clock then reuses one entry per minute
  // instead of filling the cache with single-use entries that evict the set times it exists to keep.
  const utcMs = Math.floor(instantMs / 60_000) * 60_000;
  let cache = offsetCache.get(timeZone);
  if (!cache) {
    cache = new Map();
    offsetCache.set(timeZone, cache);
  }
  const cached = cache.get(utcMs);
  if (cached !== undefined) return cached;
  let dtf = offsetFormatters.get(timeZone);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    offsetFormatters.set(timeZone, dtf);
  }
  const parts = dtf.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = parseInt(p.value, 10);
  const asUTC = Date.UTC(map.year!, map.month! - 1, map.day!, map.hour!, map.minute!, map.second!);
  if (cache.size >= OFFSET_CACHE_MAX) cache.clear();
  cache.set(utcMs, asUTC - utcMs);
  return asUTC - utcMs;
}

/**
 * Epoch-ms for a wall-clock (`YYYY-MM-DD` + `HH:MM`) interpreted in a specific
 * IANA time zone — independent of the device's zone. Used so set reminders fire
 * at the right real-world instant even when the attendee's phone is set to a
 * different zone than the festival (the festival-TZ extension of the local-frame
 * fix in `createDateInLocalFrame`). Returns `NaN` for an unparseable date.
 *
 * Uses the standard two-pass offset correction so it stays accurate across DST
 * boundaries (the offset at the naive instant may differ from the offset at the
 * resolved instant).
 */
export function zonedWallTimeToMs(dateStr: string, hours: number, minutes: number, timeZone: string): number {
  const [y, m, d] = dateStr
    .slice(0, 10)
    .split('-')
    .map((x) => parseInt(x, 10));
  if (y == null || m == null || d == null || Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) return NaN;
  const naiveUtc = Date.UTC(y, m - 1, d, hours, minutes, 0);
  const offset1 = zoneOffsetMsAt(naiveUtc, timeZone);
  let ms = naiveUtc - offset1;
  const offset2 = zoneOffsetMsAt(ms, timeZone);
  if (offset2 !== offset1) {
    const candidate = naiveUtc - offset2;
    // Round-trip fails only for a wall time in a spring-forward gap: shift it forward
    // by using the pre-transition (smaller) offset, e.g. 02:00 -> 03:00 EDT.
    ms = zoneOffsetMsAt(candidate, timeZone) === offset2 ? candidate : naiveUtc - Math.min(offset1, offset2);
  }
  return ms;
}

/**
 * Epoch-ms for a wall-clock on `date` in the festival zone, device-local without one.
 * Hours past 23 roll into the next day, so hour 30 is 06:00 the next morning.
 */
export function wallMs(date: string, hours: number, minutes: number, timeZone?: string): number {
  return timeZone ? zonedWallTimeToMs(date, hours, minutes, timeZone) : createDateInLocalFrame(date, hours, minutes).getTime();
}

/**
 * Resolve a set's start/end to absolute epoch-ms — the single source of truth
 * for "when does this set happen". Returns `null` when the set has no usable
 * date/time (TBA), so callers can skip it.
 *
 * Built on `createDateInLocalFrame` / `zonedWallTimeToMs` (no JS string-parser
 * TZ skew) and applies the festival-day rule:
 * - **06:00 start roll**: a set that starts before `FESTIVAL_DAY_START_HOUR`
 *   belongs to the night of its logical day (CONTEXT.md "Day"), so it starts
 *   on the NEXT calendar date. A Friday 00:30 set starts Saturday 00:30.
 * - **post-midnight end roll**: when the end wall-clock is at or before the
 *   start (e.g. 23:30→01:00), the end is pushed to the next calendar day.
 *
 * Festival/live mode, clash prompts, status badges and local reminders all
 * read these bounds instead of re-deriving them.
 *
 * When `endTime` is missing the set is treated as one hour long.
 *
 * `timeZone` (optional IANA id, e.g. `America/New_York`): when supplied, the
 * wall-clock is anchored in the FESTIVAL's zone rather than the device's local
 * frame, so the bounds are the correct real-world instants for an attendee
 * whose phone is set to another zone. Omit it to use the device-local frame.
 */
export function getSetTimeBounds(
  set: Pick<FestivalSet, 'startTime' | 'endTime' | 'date' | 'dayIndex'>,
  days: ReadonlyArray<Pick<FestivalDay, 'date'>> = [],
  timeZone?: string,
): { startMs: number; endMs: number } | null {
  // Look up the date via the festival days array first (the store flattens sets
  // with a dayIndex); fall back to set.date for callers that still attach it.
  const dayRecord = typeof set.dayIndex === 'number' ? days[set.dayIndex] : null;
  const dateStr = dayRecord?.date || set.date;
  if (!dateStr || !set.startTime) return null;

  // Anchor on the first 10 chars (YYYY-MM-DD). Reject anything that isn't a
  // well-formed calendar day before doing any time math.
  const dayKey = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return null;

  const [startHh = 0, startMm = 0] = set.startTime.split(':').map((x) => parseInt(x, 10));
  // A start before 06:00 is the night of the logical day: it falls on the next calendar date.
  const anchorKey = startHh < FESTIVAL_DAY_START_HOUR ? addDaysToDateKey(dayKey, 1) : dayKey;

  let startMs: number;
  if (timeZone) {
    startMs = zonedWallTimeToMs(anchorKey, startHh, startMm, timeZone);
    if (Number.isNaN(startMs)) return null;
  } else {
    const startDate = createDateInLocalFrame(anchorKey, startHh, startMm);
    if (isNaN(startDate.getTime())) return null;
    startMs = startDate.getTime();
  }

  let endMs: number;
  if (set.endTime) {
    const [endHh = 0, endMm = 0] = set.endTime.split(':').map((x) => parseInt(x, 10));
    // Compare wall clocks, not instants: a start shifted out of a DST gap can land at or after the end instant.
    const runsPastMidnight = endHh * 60 + endMm <= startHh * 60 + startMm;
    if (timeZone) {
      endMs = zonedWallTimeToMs(anchorKey, endHh, endMm, timeZone);
      // End at/before start means the set runs past midnight — push to next day.
      if (runsPastMidnight) endMs = zonedWallTimeToMs(addDaysToDateKey(anchorKey, 1), endHh, endMm, timeZone);
    } else {
      const endDate = createDateInLocalFrame(anchorKey, endHh, endMm);
      // End at/before start means the set runs past midnight — push to next day.
      if (runsPastMidnight) {
        endDate.setDate(endDate.getDate() + 1);
      }
      endMs = endDate.getTime();
    }
  } else {
    // No end time: assume a one-hour set so "now / up next" stays sensible.
    endMs = startMs + 60 * 60_000;
  }

  return { startMs, endMs };
}

/** True when a scheduled set starts after midnight (the next calendar date of its logical day). */
export function isAfterMidnight(
  set: Pick<FestivalSet, 'startTime' | 'endTime' | 'date' | 'dayIndex'>,
  days: ReadonlyArray<Pick<FestivalDay, 'date'>> = [],
  timeZone?: string,
): boolean {
  return startsAfterMidnight(set.startTime) && getSetTimeBounds(set, days, timeZone) !== null;
}

/**
 * Whether `set.dayIndex` resolves to a real position in `days` — days are
 * stored positionally (`days[i]` IS day `i`, see `getSetTimeBounds` above). A
 * pick on a set with an undefined/out-of-range dayIndex ("TBA": lineup slot
 * not yet announced) matches no day tab under a naive `dayIndex === selectedDay`
 * filter and becomes permanently unreachable in a day-scoped picks view.
 */
export function isSetScheduled(set: Pick<FestivalSet, 'dayIndex'>, days: FestivalDay[]): boolean {
  return typeof set.dayIndex === 'number' && set.dayIndex >= 0 && set.dayIndex < days.length;
}

/**
 * Compute a set's status relative to a given `now`. Pure — the time source is
 * injected so it stays testable and works identically on web and native. Shared
 * single source of truth consumed by both web's and mobile's useSetStatus hooks.
 *
 * `timeZone` (optional IANA id, e.g. `America/New_York`): when supplied the set
 * wall-clock times are anchored in the FESTIVAL's zone rather than the device's
 * local frame. This is the correct mode whenever the festival has a known
 * `timeZone` field — without it a user whose device is in a different zone sees
 * the wrong live/past/soon badge because their local frame shifts the boundaries.
 * Omit to retain the original device-local behaviour (all existing callers that
 * don't pass it are unaffected).
 *
 * Importantly, when `timeZone` is supplied `now` **must** be a true UTC-epoch
 * `Date` (i.e. `new Date()` or `new Date(Date.now())`), NOT one constructed via
 * `createDateInLocalFrame` — the zoned bounds are absolute epoch-ms and must be
 * compared against an absolute `now`.
 */
export function getSetStatus(
  set: FestivalSet,
  now: Date,
  days: FestivalDay[] = [],
  timeZone?: string,
): SetStatusResult {
  if (!set.startTime) {
    return { status: 'tba', label: 'TBA', minutesUntil: Infinity, progress: 0 };
  }

  // Delegate the TZ-safe start/end math (incl. post-midnight rollover) to the
  // shared getSetTimeBounds so status + festival/live mode never diverge.
  // Pass timeZone through so the bounds are anchored in the festival's zone
  // (absolute epoch-ms) rather than the device's local frame when a zone is known.
  const bounds = getSetTimeBounds(set, days, timeZone);
  if (!bounds) {
    return { status: 'tba', label: 'TBA', minutesUntil: Infinity, progress: 0 };
  }
  const { startMs: setStartTime, endMs: setEndTime } = bounds;

  const nowMs = now.getTime();
  const msUntilStart = setStartTime - nowMs;
  const msUntilEnd = setEndTime - nowMs;
  const minutesUntil = Math.round(msUntilStart / 60000);
  // The label rounds down, as `fmtStartsIn` does, so a set reads the same on its card and on Now & Next.
  const wholeMinutes = Math.max(1, Math.floor(msUntilStart / 60000));

  if (msUntilStart <= 0 && msUntilEnd > 0) {
    const duration = setEndTime - setStartTime;
    const elapsed = nowMs - setStartTime;
    const progress = Math.max(0, Math.min(1, elapsed / duration));
    return { status: 'live', label: COPY.status.playing, minutesUntil, progress };
  }

  if (msUntilEnd <= 0) {
    return { status: 'past', label: 'Ended', minutesUntil, progress: 0 };
  }

  if (msUntilStart > 0 && minutesUntil <= 30) {
    // Under 30 s rounds to 0 minutes: say "Starting" rather than an empty/"In 0m" badge.
    const label = minutesUntil < 1 ? 'Starting' : `In ${wholeMinutes}m`;
    return { status: 'soon', label, minutesUntil, progress: 0 };
  }

  if (minutesUntil > 30 && minutesUntil <= 120) {
    const hours = Math.floor(wholeMinutes / 60);
    const mins = wholeMinutes % 60;
    const label = hours === 0 ? `In ${mins}m` : mins > 0 ? `In ${hours}h ${mins}m` : `In ${hours}h`;
    return { status: 'upcoming', label, minutesUntil, progress: 0 };
  }

  return {
    status: 'later',
    label: formatTime(set.startTime),
    minutesUntil,
    progress: 0,
  };
}
