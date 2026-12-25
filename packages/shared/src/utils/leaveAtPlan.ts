import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { getSetTimeBounds } from './setStatus';
import { stageWalkMinutes, formatEta } from './geo';
import { fmtZonedClock } from './nowNext';
import { formatSpan } from './formatSpan';
import { pickToKeep } from './pickConflicts';
import { leaveAtCopy, leaveAtHardCopy, leaveNowCopy } from '../constants/copy';

/** Minimum minutes of the set you split; a split that leaves less is not worth offering. */
const MIN_SET_MIN = 10;

interface LeaveAtPlan {
  kind: 'plan';
  /** Starts first: stay here until `leaveAtMs`. */
  stayAt: FestivalSet;
  /** Walk here and catch the rest of it. */
  thenSet: FestivalSet;
  leaveAtMs: number;
  /** 0 when the walk is not known, as on the Picks cards. */
  walkMin: number;
  /** True when the walk is not known: a stage has no pin. */
  walkEstimated: boolean;
  /** Minutes of `thenSet` left from arrival to its end. */
  catchMin: number;
  /** Wall-clock "10:14 PM" of `leaveAtMs` in the festival zone (device zone when none). */
  leaveAtLabel: string;
}

/** The leaving time has come: go now, and at least MIN_SET_MIN minutes of `thenSet` remain. */
interface LeaveNowPlan {
  kind: 'now';
  thenSet: FestivalSet;
  /** Whole minutes of `thenSet` that remain after the walk, counted from now. */
  catchMin: number;
}

interface HardChoice {
  kind: 'hard';
  /** Minutes both sets run at once. */
  overlapMin: number;
}

interface LeaveAtInput {
  a: FestivalSet;
  b: FestivalSet;
  days: FestivalDay[];
  timeZone?: string;
  stages?: ReadonlyArray<Pick<Stage, 'id' | 'latitude' | 'longitude'>>;
  priorityA?: Priority | null;
  priorityB?: Priority | null;
  /** The clock: without it the plan could name a leaving time that has passed. */
  nowMs: number;
}

/**
 * The clashes of `set` that are still a question at `nowMs`: none once `set` has ended, and no set that has ended.
 * A set without known times stays.
 */
export function undecidedClashes(
  set: FestivalSet,
  clashes: FestivalSet[],
  { days, timeZone, nowMs }: { days?: FestivalDay[]; timeZone?: string; nowMs: number },
): FestivalSet[] {
  const ended = (s: FestivalSet) => (getSetTimeBounds(s, days, timeZone)?.endMs ?? Infinity) <= nowMs;
  return ended(set) ? [] : clashes.filter((c) => !ended(c));
}

interface Span {
  startMs: number;
  endMs: number;
}

/**
 * The one rule for when to leave the first of two clashing picks, for Picks and for the set page. The pick you keep
 * (`pickToKeep`) is seen in full. Keep the second: leave in time to walk there for its start. Keep the first: leave
 * when it ends. Null when both start together, or when fewer than MIN_SET_MIN minutes are left of the set you split:
 * so there is also no plan when the kept first set ends with the second one or after it.
 */
export function splitLeaveMs(first: Span, second: Span, keepSecond: boolean, walkMin: number): number | null {
  if (first.startMs >= second.startMs) return null;
  const walkMs = walkMin * 60000;
  const leaveAtMs = keepSecond ? second.startMs - walkMs : first.endMs;
  const splitMs = keepSecond ? leaveAtMs - first.startMs : second.endMs - leaveAtMs - walkMs;
  return splitMs >= MIN_SET_MIN * 60000 ? leaveAtMs : null;
}

/** Whole minutes of a set that remain when you leave at `nowMs` and walk there, or null below MIN_SET_MIN. */
export function minutesLeftAfterWalk(endMs: number, nowMs: number, walkMin: number): number | null {
  const left = Math.floor((endMs - nowMs) / 60000 - walkMin);
  return left >= MIN_SET_MIN ? left : null;
}

/**
 * Split plan for two clashing picks, or null when they do not overlap, or the
 * times or day do not resolve (different dayIndex is no clash, as detectConflicts).
 *
 * `splitLeaveMs` says when to leave; when it names no time, this is a hard choice.
 *
 * From the leaving time on (`nowMs`) the plan is to leave now, or null once too little of the second
 * set remains. A hard choice is null once one of the two has ended.
 */
export function buildLeaveAtPlan(input: LeaveAtInput): LeaveAtPlan | LeaveNowPlan | HardChoice | null {
  const { days, timeZone, stages, nowMs } = input;
  if (input.a.dayIndex != null && input.b.dayIndex != null && input.a.dayIndex !== input.b.dayIndex) return null;
  const ba = getSetTimeBounds(input.a, days, timeZone);
  const bb = getSetTimeBounds(input.b, days, timeZone);
  if (!ba || !bb) return null;

  const aFirst = ba.startMs !== bb.startMs ? ba.startMs < bb.startMs : input.a.id < input.b.id;
  const pickA = { set: input.a, priority: input.priorityA, ...ba, durationMin: (ba.endMs - ba.startMs) / 60000 };
  const pickB = { set: input.b, priority: input.priorityB, ...bb, durationMin: (bb.endMs - bb.startMs) / 60000 };
  const [first, second] = aFirst ? [pickA, pickB] : [pickB, pickA];

  const overlapMs = Math.min(first.endMs, second.endMs) - second.startMs;
  if (overlapMs <= 0) return null;
  const overlapMin = Math.round(overlapMs / 60000);

  const measured = stageWalkMinutes(stages, first.set.stageId, second.set.stageId);
  const walkMin = measured ?? 0;
  const leaveAtMs = splitLeaveMs(first, second, pickToKeep(first, second) === second, walkMin);
  if (leaveAtMs === null) {
    return nowMs < Math.min(first.endMs, second.endMs) ? { kind: 'hard', overlapMin } : null;
  }

  if (nowMs >= leaveAtMs) {
    const catchMin = minutesLeftAfterWalk(second.endMs, nowMs, walkMin);
    return catchMin === null ? null : { kind: 'now', thenSet: second.set, catchMin };
  }
  return {
    kind: 'plan',
    stayAt: first.set,
    thenSet: second.set,
    leaveAtMs,
    walkMin,
    walkEstimated: measured == null,
    catchMin: Math.round((second.endMs - (leaveAtMs + walkMin * 60000)) / 60000),
    leaveAtLabel: fmtZonedClock(leaveAtMs, timeZone),
  };
}

/** One-line plan text for the clash prompt; `nameOf` turns a set into its display name. */
export function leaveAtLine(r: LeaveAtPlan | LeaveNowPlan | HardChoice, nameOf: (s: FestivalSet) => string): string {
  if (r.kind === 'hard') return leaveAtHardCopy(r.overlapMin);
  if (r.kind === 'now') return leaveNowCopy(formatSpan(r.catchMin), nameOf(r.thenSet));
  return leaveAtCopy({
    stayName: nameOf(r.stayAt), thenName: nameOf(r.thenSet), leaveAt: r.leaveAtLabel,
    walk: formatEta(r.walkMin), catchFor: formatSpan(r.catchMin),
  });
}
