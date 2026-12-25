import type {
  Crew,
  CrewMeetingPoint,
  CrewMember,
  CrewMemberStatus,
  FestivalDay,
  FestivalSet,
  PeerLocation,
  Priority,
  SosEntry,
} from '../types/domain';
import { MISSED_CHECKIN_MESSAGE } from '../constants/config';
import { FESTIVAL_DAY_START_HOUR, getSetTimeBounds, wallMs, zoneOffsetMsAt } from './setStatus';
import { formatClock } from './format';
import { formatSpan } from './formatSpan';
import { nextMeetingOccurrence } from './meetingTime';
import { isPeerStale } from './liveLocation';
import { timeAgo } from './timeAgo';
import { crewStatusLabel, isStatusFresh } from './crewStatus';

/**
 * Day-of selectors for the "Now" surface and the app-wide SOS banner. Pure and
 * platform-agnostic: `nowMs` is injected, and every set bound comes from
 * `getSetTimeBounds` (the one place that resolves dates, zones and the
 * past-midnight rollover).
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

/**
 * Where "now" sits (0-100 %) inside the displayed festival day's time window,
 * or null when now is outside it. The window runs from `dayDate` 00:00 in the
 * festival's zone (device-local when `timeZone` is omitted) plus minMin..maxMin;
 * maxMin > 1440 covers sets that run past midnight into the next calendar day.
 * Date-aware, so a past or future festival never draws the line.
 */
export function nowPositionPercent(
  nowMs: number,
  dayDate: string | null | undefined,
  bounds: { minMin: number; maxMin: number },
  timeZone?: string,
): number | null {
  if (!dayDate || bounds.maxMin <= bounds.minMin) return null;
  const dayStartMs = wallMs(dayDate, 0, 0, timeZone);
  if (Number.isNaN(dayStartMs)) return null;
  const nowMin = (nowMs - dayStartMs) / 60_000;
  if (nowMin < bounds.minMin || nowMin > bounds.maxMin) return null;
  return ((nowMin - bounds.minMin) / (bounds.maxMin - bounds.minMin)) * 100;
}

/** Live cards shown before a "Show N more live" disclosure, so parallel stages cannot bury Up Next and crew. */
export const LIVE_CARD_LIMIT = 3;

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

const WEATHER_LEAD_MS = 3 * 24 * 60 * 60 * 1000;

/** Current weather helps while the festival runs or is a few days out, not after it ends or months before it starts. */
export function showsFestivalWeather(selection: Pick<NowNextSelection, 'phase' | 'startsAt'>, nowMs: number): boolean {
  if (selection.phase === 'after') return false;
  return selection.startsAt == null || selection.startsAt - nowMs <= WEATHER_LEAD_MS;
}

/** `8:00 PM` (`20:00` where the locale uses a 24-hour clock) in the festival zone, the same form as `formatTime`; device-local when no zone is known. */
export function fmtZonedClock(ms: number, timeZone?: string): string {
  return formatClock(ms, timeZone);
}

/** Short weekday plus clock, e.g. `Sat 8:00 PM`, in the festival zone. */
function fmtZonedDayClock(ms: number, timeZone?: string): string {
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', ...(timeZone ? { timeZone } : {}) }).format(
    new Date(ms),
  );
  return `${weekday} ${fmtZonedClock(ms, timeZone)}`;
}

/** `Sat` in the festival zone, or device-local when no zone is known. */
export function fmtZonedWeekday(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', ...(timeZone ? { timeZone } : {}) }).format(new Date(ms));
}

/** `Sun, Dec 27` in the festival zone, or device-local when no zone is known. */
function fmtZonedDate(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(ms));
}

/** When a crew meets: `8:00 PM · in 2 h`, `8:00 PM · now`, or `Wed 8:00 PM` while it is too far off for a countdown. */
export function fmtMeetingWhen(atMs: number, nowMs: number, timeZone?: string): string {
  const clock = fmtZonedClock(atMs, timeZone);
  if (atMs <= nowMs) return `${clock} · now`;
  const startsIn = fmtStartsIn(atMs, nowMs, timeZone);
  // Far off, `fmtStartsIn` is itself a weekday and this clock.
  return startsIn.endsWith(clock) ? startsIn : `${clock} · ${startsIn}`;
}

const DAY_MS = 86_400_000;

interface FestivalStartCopy {
  /** The big figure: a countdown, or a day count once the start is half a day or more away. */
  lead?: string;
  title: string;
  body?: string;
}

/**
 * What the Now surface says before the festival starts. Each fact appears once:
 * within half a day it is a countdown and the start clock; further out it is a
 * day count, the date, and whether set times exist. A date-only festival never
 * shows a clock.
 */
export function festivalStartCopy(
  startsAt: number | null,
  startsAtTimed: boolean,
  nowMs: number,
  timeZone?: string,
): FestivalStartCopy {
  if (startsAt === null) return { title: 'Not started yet' };
  if (startsAt - nowMs < DAY_MS / 2) {
    if (!startsAtTimed) return { title: `Starts ${fmtZonedWeekday(startsAt, timeZone)}` };
    return { lead: fmtStartsIn(startsAt, nowMs, timeZone), title: `Starts ${fmtZonedDayClock(startsAt, timeZone)}` };
  }
  // On the clock of the festival, because a day has 23 or 25 hours when the clocks change. Without set times this counts
  // calendar days, from the date alone: a day whose midnight the clocks skip starts at 01:00.
  const wall = (ms: number) => ms + (timeZone ? zoneOffsetMsAt(ms, timeZone) : new Date(ms).getTimezoneOffset() * -60_000);
  const start = startsAtTimed ? wall(startsAt) : Math.floor(wall(startsAt) / DAY_MS) * DAY_MS;
  const days = Math.ceil((start - wall(nowMs)) / DAY_MS);
  return {
    lead: `${days} day${days === 1 ? '' : 's'}`,
    title: fmtZonedDate(startsAt, timeZone),
    body: startsAtTimed ? `First set ${fmtZonedDayClock(startsAt, timeZone)}` : "Set times aren't out yet.",
  };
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

// ── Crew whereabouts ─────────────────────────────────────────────────────────

export interface CrewWhereabout {
  userId: string;
  name: string;
  /** `I'm here · Main Stage`, `On my way · ~5 min`, or null with no status. */
  statusLabel: string | null;
  /** When the status last synced (epoch ms), or null. */
  statusAt: number | null;
  /** Live location: `live` (fresh fix), `stale` (aging fix), or null (not sharing). */
  live: 'live' | 'stale' | null;
  /** When the last live fix reached the server (epoch ms), or null. */
  liveAt: number | null;
  /** The peer's battery % while they are live, else null. */
  battery: number | null;
  /** When a swept peer's last fix reached the server (epoch ms), while they are not sharing; else null. */
  lostAt: number | null;
  sos: boolean;
  /** True when a check-in timer raised the SOS. */
  missedCheckin?: boolean;
}

/** One line per crewmate for the plan cards: `Sam · Sharing live location · 2m ago`. Reads Date.now() via `timeAgo`. */
export function whereaboutLine(w: CrewWhereabout): string {
  const detail = w.sos ? (w.missedCheckin ? 'Missed their check-in' : 'Sent an SOS') : w.live === 'live' ? 'Sharing live location' : (w.statusLabel ?? 'Location shared');
  const at = w.liveAt ?? w.statusAt;
  return [w.name, detail, at != null ? timeAgo(at) : null].filter(Boolean).join(' · ');
}

interface SelectCrewWhereaboutsInput {
  members: ReadonlyArray<CrewMember>;
  statuses: ReadonlyArray<CrewMemberStatus>;
  peers: Readonly<Record<string, PeerLocation>>;
  /** liveLocationStore.lostContact: userId to the ISO time of a swept peer's last fix. */
  lostContact?: Readonly<Record<string, string>>;
  sos: ReadonlyArray<SosEntry>;
  meetingPoints: ReadonlyArray<Pick<CrewMeetingPoint, 'id' | 'label'>>;
  selfUserId?: string | null;
  nowMs: number;
}

function toMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * One row per other crew member: their last status, and live-location
 * freshness. SOS raisers sort first, then live sharers, then the most
 * recent status, then by name.
 */
export function selectCrewWhereabouts({
  members,
  statuses,
  peers,
  lostContact = {},
  sos,
  meetingPoints,
  selfUserId,
  nowMs,
}: SelectCrewWhereaboutsInput): CrewWhereabout[] {
  const statusByUser = new Map(statuses.map((s) => [s.user_id, s]));
  const pointLabel = new Map(meetingPoints.map((p) => [p.id, p.label]));
  const sosByUser = new Map(sos.map((e) => [e.userId, e]));

  const rows = members
    .filter((m) => m.userId !== selfUserId)
    .map((m): CrewWhereabout => {
      const raised = sosByUser.get(m.userId);
      const st = statusByUser.get(m.userId);
      const peer = peers[m.userId];
      let statusLabel: string | null = null;
      const base = st && isStatusFresh(st, nowMs) ? crewStatusLabel(st) : null;
      if (st && base) {
        const target = st.target_meeting_point_id ? pointLabel.get(st.target_meeting_point_id) : undefined;
        const detail =
          st.status === 'at-stage'
            ? null
            : (target ?? (st.status === 'on-my-way' && st.eta_minutes != null ? `~${st.eta_minutes} min` : null));
        statusLabel = detail ? `${base} · ${detail}` : base;
      }
      return {
        userId: m.userId,
        name: m.name || m.username || 'Crew member',
        statusLabel,
        statusAt: statusLabel && st ? toMs(st.updated_at) : null,
        live: peer ? (isPeerStale(peer.serverAt, nowMs) ? 'stale' : 'live') : null,
        liveAt: peer ? toMs(peer.serverAt) : null,
        battery: peer && !isPeerStale(peer.serverAt, nowMs) ? (peer.battery ?? null) : null,
        lostAt: peer ? null : toMs(lostContact[m.userId]),
        sos: !!raised,
        missedCheckin: raised && isMissedCheckin(raised) ? true : undefined,
      };
    });

  const rank = (r: CrewWhereabout) => (r.sos ? 0 : r.live === 'live' ? 1 : r.live === 'stale' ? 2 : r.statusLabel ? 3 : 4);
  return rows.sort(
    (a, b) => rank(a) - rank(b) || (b.statusAt ?? 0) - (a.statusAt ?? 0) || a.name.localeCompare(b.name),
  );
}

// ── Meeting point / Home Base ────────────────────────────────────────────────

export interface ActiveMeet {
  kind: 'meeting-point' | 'home-base';
  /** Meeting point id; null for Home Base. */
  id: string | null;
  label: string;
  /** Where, in words (meeting point `location`, or the Home Base text). */
  location: string | null;
  /** Next occurrence (epoch ms), or null when untimed. */
  atMs: number | null;
  /** Home Base time-of-day text as the owner wrote it, e.g. `23:30`. */
  timeText: string | null;
}

// A meeting time stays "the" meeting point for this long after it passes,
// so a crew arriving late still sees where they agreed to meet.
const MEET_GRACE_MS = 30 * 60_000;

interface SelectActiveMeetInput {
  meetingPoints: ReadonlyArray<CrewMeetingPoint>;
  crew: Pick<Crew, 'homeBaseLocation' | 'homeBaseTime'> | null | undefined;
  days: ReadonlyArray<Pick<FestivalDay, 'date'>>;
  nowMs: number;
  timeZone?: string;
}

/**
 * The meeting point to show on the Now surface: the timed point whose next
 * occurrence is soonest (including one that passed under 30 minutes ago),
 * else the newest untimed active point, else the crew's Home Base.
 */
export function selectActiveMeet({ meetingPoints, crew, days, nowMs, timeZone }: SelectActiveMeetInput): ActiveMeet | null {
  const now = new Date(nowMs - MEET_GRACE_MS);
  let best: { mp: CrewMeetingPoint; at: number } | null = null;
  let untimed: CrewMeetingPoint | null = null;
  for (const mp of meetingPoints) {
    if (mp.active === false) continue;
    if (mp.expires_at && (toMs(mp.expires_at) ?? Infinity) <= nowMs) continue;
    if (!mp.meet_at) {
      if (!untimed || (toMs(mp.created_at) ?? 0) > (toMs(untimed.created_at) ?? 0)) untimed = mp;
      continue;
    }
    const next = nextMeetingOccurrence(mp.meet_at, mp.recurs_daily, days, now, timeZone);
    if (!next || next.ms < now.getTime()) continue;
    if (!best || next.ms < best.at) best = { mp, at: next.ms };
  }
  const pick = best?.mp ?? untimed;
  if (pick) {
    return {
      kind: 'meeting-point',
      id: pick.id,
      label: pick.label,
      location: pick.location || null,
      atMs: best ? best.at : null,
      timeText: null,
    };
  }
  if (crew?.homeBaseLocation) {
    return {
      kind: 'home-base',
      id: null,
      label: 'Home Base',
      location: crew.homeBaseLocation,
      atMs: null,
      timeText: crew.homeBaseTime || null,
    };
  }
  return null;
}
