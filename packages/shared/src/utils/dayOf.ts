import type { Crew, CrewMeetingPoint, CrewMember, CrewMemberStatus, FestivalDay, PeerLocation, SosEntry } from '../types/domain';
import { wallMs, zoneOffsetMsAt } from './setStatus';
import { nextMeetingOccurrence } from './meetingTime';
import { isPeerStale } from './liveLocation';
import { fmtStartsIn, fmtZonedClock, fmtZonedDayClock, isMissedCheckin, type NowNextSelection } from './nowNext';
import { timeAgo } from './timeAgo';
import { crewStatusLabel, isStatusFresh } from './crewStatus';

/** The day-of selectors for the "Now" surface and the crew screens. What the first page load needs of them is in nowNext.ts. */
export * from './nowNext';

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

const WEATHER_LEAD_MS = 3 * 24 * 60 * 60 * 1000;

/** Current weather helps while the festival runs or is a few days out, not after it ends or months before it starts. */
export function showsFestivalWeather(selection: Pick<NowNextSelection, 'phase' | 'startsAt'>, nowMs: number): boolean {
  if (selection.phase === 'after') return false;
  return selection.startsAt == null || selection.startsAt - nowMs <= WEATHER_LEAD_MS;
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
