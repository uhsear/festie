// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * ongoingNotification.ts — pure model for the M6 "ongoing notification" surface
 * (Android sticky notification today; iOS Live Activity is a deferred native
 * spike). All the *decisions* live here so web/native/test share one source of
 * truth and the platform hook stays a thin side-effect shell:
 *
 *   - which of the user's picked sets is playing NOW (or, if none, what's NEXT),
 *   - which cached meeting point is the "active" one to surface,
 *   - whether we are still inside the festival window at all (so the hook knows
 *     when to cancel),
 *   - the exact title/body strings to render (Android), and the same facts as
 *     single fields (the iOS lock screen card and home widget).
 *
 * Offline-honest by construction: this is driven entirely by the ON-DEVICE timed
 * set model (getSetTimeBounds) plus the LAST-CACHED meeting point — never from a
 * live push. The strings therefore never imply real-time data; the meeting-point
 * line is explicitly framed as "last-synced" by the caller-supplied freshness.
 *
 * Pure + platform-agnostic: no React, no expo, no Date.now() — `now` is injected
 * so the same function is trivially testable and behaves identically on web/RN.
 */

import type { FestivalSet, FestivalDay, CrewMeetingPoint } from '../types/domain';
import { getSetTimeBounds } from './setStatus';
import { fmtZonedClock } from './dayOf';
import { formatTimeCompact, minutesToTime, timeToMinutes } from './format';

/**
 * Minimal shape the ongoing-notification model needs about a picked set. The
 * caller resolves the human-facing `name` (artist display name, already
 * B2B-joined) so this module never re-implements artist formatting.
 */
export interface OngoingSetInput {
  set: Pick<FestivalSet, 'id' | 'startTime' | 'endTime' | 'date' | 'dayIndex'>;
  /** Display name for the set (resolved artist label). */
  name: string;
  /** Optional stage label, surfaced after the set name when present. */
  stageName?: string | null;
  /** Colour of the stage rail, already resolved for a black ground. */
  stageColor?: string | null;
}

/** A picked set resolved to absolute epoch-ms bounds + its display fields. */
interface TimedSet {
  id: string;
  name: string;
  stageName: string | null;
  stageColor: string;
  startMs: number;
  endMs: number;
  /** "7:15 PM", or "8 PM" on the hour. */
  startLabel: string;
  endLabel: string;
}

interface OngoingNotificationModelInput {
  /** The user's picked sets (already filtered to picks) + resolved names. */
  sets: OngoingSetInput[];
  /** Festival days for TZ-safe date resolution (same array getSetStatus uses). */
  days?: FestivalDay[];
  /** Festival IANA zone. Set bounds and clock labels use it; device-local when omitted. */
  timeZone?: string;
  /** Last-cached crew meeting points (offline read-cache; may be empty). */
  meetingPoints?: CrewMeetingPoint[];
  /** Current time, injected for purity/testability. */
  now: number;
  /** Show the start time ("at 9:00 PM") instead of a countdown. For Android, whose card cannot tick while the app is backgrounded. */
  absoluteTime?: boolean;
  /**
   * Epoch-ms the meeting-point cache was last synced from the server, if known.
   * Used only to frame the meeting-point line as "last-synced" — never to imply
   * the point is live. Omit when unknown (the caller then shows a generic
   * "last-synced" qualifier).
   */
  meetingPointSyncedAt?: number | null;
}

/**
 * What the iOS lock screen card, home widget and Dynamic Island show. Each fact has one field, so nothing
 * stands twice. Unknown text is ''.
 */
export interface OngoingCard {
  /** `none` has no set: `name` is then the whole message. */
  kind: 'now' | 'next' | 'none';
  name: string;
  stage: string;
  stageColor: string;
  /** "until 7:15 PM" while the set plays, "7:15 PM" before it. */
  time: string;
  /** The quiet last line: the meeting point, or what to do when nothing is picked. */
  note: string;
}

interface OngoingNotificationModel extends OngoingCard {
  /**
   * True while we are inside the festival's overall set window (from the first
   * picked set's start to the last picked set's end, with a small lead-in so the
   * notification appears shortly BEFORE the first set). When false the caller
   * cancels the ongoing notification.
   */
  active: boolean;
  /** Title line, e.g. "Now: Anyma" or "Next: Anyma in 25m". Null when inactive. */
  title: string | null;
  /**
   * Body line combining the set's stage/countdown context and the active
   * meeting-point label (offline-honest, "last-synced"). Null when inactive.
   */
  body: string | null;
  /** The set the title refers to, for callers that want structured access. */
  focusSet: { id: string; name: string; kind: 'now' | 'next' } | null;
  /** The meeting point surfaced, if any. */
  meetingPointLabel: string | null;
}

/**
 * How long before the first picked set the notification should appear, and how
 * long after the last set ends it lingers. Keeps the sticky notification from
 * popping up days early or hanging forever after the festival.
 */
const LEAD_IN_MS = 60 * 60_000; // 1h before first set
const LINGER_MS = 30 * 60_000; // 30m after last set

const NO_CARD: OngoingCard = { kind: 'none', name: '', stage: '', stageColor: '', time: '', note: '' };

/** Resolve picked sets to epoch-ms bounds, dropping TBA/unparseable ones. */
function toTimedSets(sets: OngoingSetInput[], days: FestivalDay[], timeZone?: string): TimedSet[] {
  const out: TimedSet[] = [];
  for (const entry of sets) {
    const bounds = getSetTimeBounds(entry.set, days, timeZone);
    if (!bounds) continue;
    out.push({
      id: entry.set.id,
      name: entry.name,
      stageName: entry.stageName ?? null,
      stageColor: entry.stageColor ?? '',
      startMs: bounds.startMs,
      endMs: bounds.endMs,
      startLabel: formatTimeCompact(entry.set.startTime),
      // A set without an end counts as one hour, as in getSetTimeBounds. The formatter reads 24:30 as 00:30.
      endLabel: formatTimeCompact(entry.set.endTime || minutesToTime(timeToMinutes(entry.set.startTime) + 60)),
    });
  }
  return out;
}

/**
 * Choose the "active" meeting point from the last-cached list for the ongoing-set
 * notification. Preference order:
 *   1. an explicitly `active` point,
 *   2. otherwise the most recently created point
 * Optimistic-offline placeholders are eligible (they ARE the user's cached
 * intent). Returns null when there are no usable points.
 *
 * NOTE: distinct from `crewPlan.pickActiveMeetingPoint(points, days, nowMs)` — that one
 * picks the soonest upcoming timed point for the crew-plan screen. This variant is
 * scoped to the notification (most-recent active), hence the `Ongoing` name.
 */
export function pickOngoingMeetingPoint(meetingPoints: CrewMeetingPoint[] = []): CrewMeetingPoint | null {
  if (!meetingPoints.length) return null;
  const flagged = meetingPoints.filter((m) => m.active);
  const pool = flagged.length ? flagged : meetingPoints;
  // Most recently created wins (created_at is an ISO string; lexicographic
  // compare is chronological for ISO-8601, and a safe fallback if parse fails).
  return [...pool].sort((a, b) => {
    const at = Date.parse(a.created_at);
    const bt = Date.parse(b.created_at);
    if (Number.isFinite(at) && Number.isFinite(bt)) return bt - at;
    return (b.created_at || '').localeCompare(a.created_at || '');
  })[0]!;
}

/** Compact countdown for the notification body, e.g. "25m" or "1h 5m". Rounds down, as `fmtStartsIn` does. */
function fmtCountdown(ms: number): string {
  const mins = Math.max(0, Math.floor(ms / 60_000));
  if (mins < 1) return 'under 1m';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Build the ongoing-notification model from the on-device set + meeting-point
 * data. Pure: no I/O, no clock read. See OngoingNotificationModel for the shape
 * the platform hook renders.
 */
export function buildOngoingNotificationModel(input: OngoingNotificationModelInput): OngoingNotificationModel {
  const { now, days = [], meetingPoints = [], timeZone, absoluteTime } = input;
  const timed = toTimedSets(input.sets, days, timeZone);

  const inactive: OngoingNotificationModel = {
    active: false,
    title: null,
    body: null,
    focusSet: null,
    meetingPointLabel: null,
    ...NO_CARD,
  };

  if (!timed.length) return inactive;

  // Festival window = first start (minus lead-in) → last end (plus linger).
  const windowStart = Math.min(...timed.map((s) => s.startMs)) - LEAD_IN_MS;
  const windowEnd = Math.max(...timed.map((s) => s.endMs)) + LINGER_MS;
  if (now < windowStart || now > windowEnd) return inactive;

  // What's playing now (earliest-ending current set, if multiple overlap).
  const current = timed.filter((s) => s.startMs <= now && s.endMs > now).sort((a, b) => a.endMs - b.endMs)[0];

  // Otherwise the soonest upcoming set.
  const next = timed.filter((s) => s.startMs > now).sort((a, b) => a.startMs - b.startMs)[0];

  const focus = current ?? next ?? null;

  const mp = pickOngoingMeetingPoint(meetingPoints);
  const meetingPointLabel = mp ? mp.label : null;

  // Offline-honest meeting-point line. NEVER implies the point is live.
  let mpLine: string | null = null;
  if (mp) {
    const where = mp.location ? ` (${mp.location})` : '';
    const syncedMs = Date.parse(mp.updated_at ?? mp.created_at);
    const updated = Number.isFinite(syncedMs) ? ` · updated ${fmtZonedClock(syncedMs, timeZone)}` : '';
    mpLine = `Meet: ${mp.label}${where}${updated}`;
  }

  if (!focus) {
    // Inside the window but between sets with nothing left to show: keep the
    // notification alive (window still active) but show only the meeting point.
    return {
      active: true,
      title: 'Nothing else picked',
      body: mpLine ? `Pick a set in the lineup\n${mpLine}` : 'Pick a set in the lineup',
      focusSet: null,
      meetingPointLabel,
      ...NO_CARD,
      name: 'Nothing else picked',
      note: mpLine ? `Pick a set in the lineup\n${mpLine}` : 'Pick a set in the lineup',
    };
  }

  const isNow = current != null;
  const setLine = focus.stageName ? `${focus.name} · ${focus.stageName}` : focus.name;

  let title: string;
  let setContext: string;
  if (isNow) {
    title = `Now: ${focus.name}`;
    setContext = `${setLine} · until ${fmtZonedClock(focus.endMs, timeZone)}`;
  } else {
    const inLabel = fmtCountdown(focus.startMs - now);
    if (absoluteTime) title = `Next: ${focus.name} at ${fmtZonedClock(focus.startMs, timeZone)}`;
    else title = inLabel === 'under 1m' ? `Next: ${focus.name}, starting now` : `Next: ${focus.name} in ${inLabel}`;
    // No "(in ...)" here: the title and the native timer already carry the countdown.
    setContext = `${setLine} · ${fmtZonedClock(focus.startMs, timeZone)}`;
  }

  const body = mpLine ? `${setContext}\n${mpLine}` : setContext;

  return {
    active: true,
    title,
    body,
    focusSet: { id: focus.id, name: focus.name, kind: isNow ? 'now' : 'next' },
    meetingPointLabel,
    kind: isNow ? 'now' : 'next',
    name: focus.name,
    stage: focus.stageName ?? '',
    stageColor: focus.stageColor,
    time: isNow ? `until ${focus.endLabel}` : focus.startLabel,
    note: mpLine ?? '',
  };
}
