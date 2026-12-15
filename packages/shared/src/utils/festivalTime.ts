import type { Festival } from '../types';
import {
  FESTIVAL_DAY_START_HOUR,
  createDateInLocalFrame,
  getSetTimeBounds,
  zonedWallTimeToMs,
  zoneOffsetMsAt,
} from './setStatus';

interface DayLike {
  date?: string | null;
}

const validZones = new Map<string, boolean>();

/**
 * Validate an IANA time-zone id (e.g. `America/New_York`). Returns false for
 * empty/garbage so callers can safely fall back to the device-local frame.
 */
export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz || typeof tz !== 'string') return false;
  const known = validZones.get(tz);
  if (known !== undefined) return known;
  let valid = true;
  try {
    // Throws RangeError for an unknown zone.
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    valid = false;
  }
  validZones.set(tz, valid);
  return valid;
}

/**
 * Resolve a festival's IANA time zone, when known. Reads the optional
 * `timeZone` field the backend may attach so reminder fire-times can be anchored
 * in the festival's zone (not the device's). Returns undefined when absent or
 * invalid, in which case time math falls back to the device-local frame —
 * preserving the prior `createDateInLocalFrame` behavior with no regression.
 */
export function resolveFestivalTimeZone(festival: { timeZone?: string | null } | null | undefined): string | undefined {
  const tz = festival?.timeZone;
  return isValidTimeZone(tz) ? tz : undefined;
}

/** The fields festivalStatus reads; admin summaries carry these but not a full Festival. */
type DatedFestival = { startDate?: string | null; endDate?: string | null; timeZone?: string | null };

/** What the picker order needs: a name for the undated tie-break, plus the dated fields. */
type PickerFestival = DatedFestival & { name: string };

/** Festival-like object that may carry inline days (e.g. from the list endpoint). */
interface FestivalWithDays extends Festival {
  days?: ReadonlyArray<DayLike>;
}

/**
 * Returns true once 06:00 after the festival's last day has passed, in the
 * festival zone (device-local when the festival has no zone). Sets before
 * 06:00 belong to the last night, so the festival is not over at midnight.
 *
 * NOTE: `festivalStore.selectFestival` strips `days` off the Festival object
 * and stores them in a separate `days` field. So callers MUST pass both the
 * festival and the days array. The second argument is optional for the (rare)
 * case where a Festival object from the list endpoint still has them inline.
 */
export function isFestivalOver(
  festival: Festival | null | undefined,
  days?: ReadonlyArray<DayLike> | null,
  now: Date = new Date(),
): boolean {
  if (!festival) return false;
  const daysArr = (days && days.length > 0 ? days : (festival as FestivalWithDays).days) || [];
  if (!daysArr.length) return false;
  if (!daysArr[daysArr.length - 1]?.date) return false;
  return festivalStatus(festival, daysArr, now) === 'past';
}

export type FestivalStatus = 'upcoming' | 'ongoing' | 'past';

/**
 * Classify a festival relative to `now`, in the festival zone (device-local
 * when the festival has no zone):
 *  - 'past'     from 06:00 after the final day (its last night has ended)
 *  - 'ongoing'  while `now` is within [first day 00:00, 06:00 after the last day)
 *  - 'upcoming' before it starts
 * Uses inline `days[]` when present, otherwise the festival's startDate/endDate
 * (the list endpoint provides those). Returns null when no usable dates exist so
 * callers can simply hide the status. `now` is injectable for testing.
 */
export function festivalStatus(
  festival: DatedFestival | null | undefined,
  days?: ReadonlyArray<DayLike> | null,
  now: Date = new Date(),
): FestivalStatus | null {
  if (!festival) return null;
  const daysArr = (days && days.length > 0 ? days : (festival as FestivalWithDays).days) || [];
  const dayDates = daysArr.map((d) => d?.date).filter(Boolean) as string[];

  let first: string | undefined;
  let last: string | undefined;
  if (dayDates.length) {
    const sorted = [...dayDates].sort();
    first = sorted[0];
    last = sorted[sorted.length - 1];
  } else {
    first = festival.startDate || undefined;
    last = festival.endDate || festival.startDate || undefined;
  }
  if (!first || !last) return null;

  const tz = resolveFestivalTimeZone(festival);
  // Hour 30 is 06:00 the next morning; both converters normalize it.
  const wallMs = (date: string, hours: number) =>
    tz ? zonedWallTimeToMs(date, hours, 0, tz) : createDateInLocalFrame(date, hours, 0).getTime();
  const startMs = wallMs(first, 0);
  const endMs = wallMs(last, FESTIVAL_DAY_START_HOUR + 24);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;

  const nowMs = now.getTime();
  if (nowMs >= endMs) return 'past';
  if (nowMs >= startMs) return 'ongoing';
  return 'upcoming';
}

/** A festival's last date for past ordering: endDate, else startDate, else ''. */
const lastDate = (f: { startDate?: string | null; endDate?: string | null }) => f.endDate || f.startDate || '';

/**
 * Order festivals for a picker: live first, then upcoming (soonest first), then
 * undated (name order), then past (most recently ended first). The flat form of
 * {@link festivalPickerSections}.
 */
export function sortFestivalsForPicker<T extends PickerFestival>(festivals: readonly T[], now: Date = new Date()): T[] {
  return festivalPickerSections(festivals, now).flatMap((section) => section.items);
}

/** The festival a new visitor should open on, or undefined for an empty list. */
export function pickDefaultFestival<T extends Festival>(festivals: readonly T[], now: Date = new Date()): T | undefined {
  return sortFestivalsForPicker(festivals, now)[0];
}

type FestivalLoadState = 'ready' | 'loading' | 'error' | 'none';

/** What a festival screen shows when it has no data yet: a spinner, the load error, or "no festival". */
export function festivalLoadState(s: {
  currentFestival: unknown;
  festivals: readonly unknown[];
  isLoading: boolean;
  error: string | null;
  /** True once /festivals answered. Without it an empty list cannot be told from a list not yet requested. */
  festivalsLoaded?: boolean;
}): FestivalLoadState {
  if (s.currentFestival) return 'ready';
  if (s.isLoading) return 'loading';
  if (s.error) return 'error';
  // Callers that do not pass festivalsLoaded keep the old reading: an empty list is boot not run yet.
  if (s.festivals.length === 0 && !s.festivalsLoaded) return 'loading';
  return 'none';
}

/**
 * Lifecycle phase of a festival, used to re-prioritize the home/landing surface:
 *  - 'pre'  — before it starts (lean into picks / lineup / crew invites / Spotify)
 *  - 'live' — while it's running (lean into Now & Next / live map / SOS / meeting points)
 *  - 'post' — once it's over    (lean into wrap-up / expenses / settle-up)
 *
 * A thin semantic wrapper over {@link festivalStatus} (ongoing → 'live') so web
 * and mobile derive the same phase from the festival date range vs `now` and can
 * reorder/emphasize — never hide — content per phase. Returns null when no usable
 * dates exist so callers fall back to a phase-neutral layout.
 */
export type FestivalPhase = 'pre' | 'live' | 'post';

export function festivalPhase(
  festival: (Festival & { startDate?: string | null; endDate?: string | null }) | null | undefined,
  days?: ReadonlyArray<DayLike> | null,
  now: Date = new Date(),
): FestivalPhase | null {
  const status = festivalStatus(festival, days, now);
  if (!status) return null;
  return status === 'upcoming' ? 'pre' : status === 'ongoing' ? 'live' : 'post';
}

/**
 * Returns true when a set's start time has arrived (so the user can
 * meaningfully rate it), in the festival zone and with the 06:00 start roll
 * from `getSetTimeBounds`. If the set has no start time or day, fall back to
 * the festival-over check.
 */
export function hasSetStarted(
  set: { startTime?: string | null; dayIndex?: number | null } | null,
  festival: Festival | null | undefined,
  days?: ReadonlyArray<DayLike> | null,
  now: Date = new Date(),
): boolean {
  if (!set) return false;
  if (!festival) return false;
  const daysArr = (days && days.length > 0 ? days : (festival as FestivalWithDays).days) || [];
  if (!set.startTime || set.dayIndex == null) return isFestivalOver(festival, daysArr, now);
  const day = daysArr[set.dayIndex];
  if (!day?.date) return isFestivalOver(festival, daysArr, now);
  // Only the start matters here, so the day's date goes in directly with no end time.
  const bounds = getSetTimeBounds(
    { startTime: set.startTime, endTime: '', date: day.date },
    [],
    resolveFestivalTimeZone(festival),
  );
  if (!bounds) return isFestivalOver(festival, daysArr, now);
  return bounds.startMs <= now.getTime();
}

/**
 * `'Festival time (Los Angeles)'` when the festival zone's UTC offset at `nowMs`
 * differs from the device's, else null. Compares offsets, not names, because two zone ids
 * can share one clock (`America/Detroit` and `America/New_York`). Set times are
 * stored as festival wall-clock, so this only labels what is already shown.
 */
export function festivalTimeLabel(timeZone: string | undefined, nowMs: number = Date.now()): string | null {
  if (!isValidTimeZone(timeZone)) return null;
  const deviceOffsetMs = -new Date(nowMs).getTimezoneOffset() * 60_000;
  return zoneOffsetMsAt(nowMs, timeZone) !== deviceOffsetMs
    ? `Festival time (${timeZoneCity(timeZone)})`
    : null;
}

/** The city part of an IANA zone id: `America/Los_Angeles` gives `Los Angeles`, `UTC` gives `UTC`. */
export function timeZoneCity(timeZone: string): string {
  return timeZone.slice(timeZone.lastIndexOf('/') + 1).replace(/_/g, ' ');
}

// Used when the runtime has no Intl.supportedValuesOf (Hermes may lack it).
const FALLBACK_TIME_ZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Australia/Sydney',
  'America/Mexico_City',
  'America/Sao_Paulo',
  'America/Toronto',
  'America/Vancouver',
  'Europe/Amsterdam',
  'Europe/Paris',
  'Europe/Madrid',
  'Europe/Lisbon',
  'Europe/Budapest',
  'Europe/Belgrade',
  'Asia/Tokyo',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Australia/Melbourne',
  'Pacific/Auckland',
];

/**
 * IANA zone ids for a time-zone picker: every zone the runtime knows, or a
 * fixed list of common festival zones when it cannot enumerate them. A valid
 * `current` zone that is missing from the list is added, so an existing
 * festival's zone always shows as selected.
 */
export function listTimeZones(current?: string | null): string[] {
  const supportedValuesOf = (Intl as { supportedValuesOf?: (key: 'timeZone') => string[] }).supportedValuesOf;
  const zones = typeof supportedValuesOf === 'function' ? supportedValuesOf('timeZone') : [...FALLBACK_TIME_ZONES];
  if (isValidTimeZone(current) && !zones.includes(current)) zones.push(current);
  return zones;
}

/** The six US zones that most festivals use, with a name a promoter recognizes. */
const MAIN_US_TIME_ZONES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'America/New_York', label: 'Eastern Time (New York, Orlando)' },
  { value: 'America/Chicago', label: 'Central Time (Chicago, Nashville)' },
  { value: 'America/Denver', label: 'Mountain Time (Denver)' },
  { value: 'America/Los_Angeles', label: 'Pacific Time (Los Angeles)' },
  { value: 'America/Anchorage', label: 'Alaska Time (Anchorage)' },
  { value: 'Pacific/Honolulu', label: 'Hawaii Time (Honolulu)' },
];

/**
 * Time-zone choices for an organizer: the main US zones with friendly names first, then every other zone under
 * "Other". The festival's current zone is always listed, whichever group it falls in.
 */
export function timeZoneChoices(current?: string | null): { main: Array<{ value: string; label: string }>; other: string[] } {
  const main = MAIN_US_TIME_ZONES.map((zone) => ({ ...zone }));
  const mainValues = new Set(main.map((zone) => zone.value));
  return { main, other: listTimeZones(current).filter((zone) => !mainValues.has(zone)) };
}

/**
 * Group festivals for a picker. Live and upcoming: soonest start first. Past:
 * most recently ended first. Undated (no usable dates): name order.
 */
export function groupFestivalsByStatus<F extends PickerFestival>(
  festivals: readonly F[],
  now: Date = new Date(),
): { live: F[]; upcoming: F[]; past: F[]; undated: F[] } {
  const groups = { live: [] as F[], upcoming: [] as F[], past: [] as F[], undated: [] as F[] };
  for (const f of festivals) {
    const status = festivalStatus(f, undefined, now);
    groups[status === 'ongoing' ? 'live' : (status ?? 'undated')].push(f);
  }
  const start = (f: F) => f.startDate ?? '';
  groups.live.sort((a, b) => start(a).localeCompare(start(b)));
  groups.upcoming.sort((a, b) => start(a).localeCompare(start(b)));
  groups.past.sort((a, b) => lastDate(b).localeCompare(lastDate(a)));
  groups.undated.sort((a, b) => a.name.localeCompare(b.name));
  return groups;
}

interface FestivalPickerSection<F> {
  key: 'live' | 'upcoming' | 'undated' | 'past';
  heading: string;
  items: F[];
}

/**
 * The festival picker's sections in display order, empty ones left out: Live now, Upcoming,
 * Dates to come, then Just ended (the archive is "Past festivals"). It sits last so a finished edition never sits above one that
 * has not happened yet. Every festival list on web and mobile renders this order.
 */
export function festivalPickerSections<F extends PickerFestival>(
  festivals: readonly F[],
  now: Date = new Date(),
): FestivalPickerSection<F>[] {
  const g = groupFestivalsByStatus(festivals, now);
  const sections: FestivalPickerSection<F>[] = [
    { key: 'live', heading: 'Live now', items: g.live },
    { key: 'upcoming', heading: 'Upcoming', items: g.upcoming },
    { key: 'undated', heading: 'Dates to come', items: g.undated },
    { key: 'past', heading: 'Just ended', items: g.past },
  ];
  return sections.filter((section) => section.items.length > 0);
}

/** Festivals whose name or location contains `query` (case-insensitive). A blank query returns the list as is. */
export function filterFestivals<F extends { name: string; location?: string | null }>(
  festivals: readonly F[],
  query: string,
): readonly F[] {
  const q = query.trim().toLowerCase();
  if (!q) return festivals;
  return festivals.filter((f) => f.name.toLowerCase().includes(q) || (f.location ?? '').toLowerCase().includes(q));
}

/** The picker shows a search box once it lists more festivals than this. */
export const FESTIVAL_SEARCH_THRESHOLD = 8;
