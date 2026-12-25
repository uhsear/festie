import type { FestivalSet, Priority } from '../types/domain';
import type { ConflictGroup } from './pickConflicts';
import { escapeRe } from './alsoPlays';
import { artistDisplayName } from './format';
import { fmtDurationMinutes } from './scheduleFormat';
import { fmtZonedClock } from './nowNext';
import { formatSpan } from './formatSpan';
import { minutesLeftAfterWalk, splitLeaveMs } from './leaveAtPlan';
import { leaveNowCopy } from '../constants/copy';

// ── Clash fixes: Keep one, or Split between two ─────────────────────────────
// Pure planning for the clash cards. Each plan is a ClashChange: the pick and
// note writes to apply, plus the message to show. `invertChange` gives the
// Undo. A split plan lives as one line in the personal note of the set you
// leave, so it syncs, exports and lists like any other note.

export const SPLIT_PLAN_PREFIX = 'Split plan: ';
/** Matches the lib/config.ts MAX_NOTE_LENGTH default. */
export const NOTE_MAX_LENGTH = 1000;

export interface SplitPlan {
  /** Always the earlier set (setA). */
  leaveSetId: string;
  /** The later set (setB). */
  joinSetId: string;
  /** group.recommendedKeepId */
  keepSetId: string;
  leaveAtMs: number;
  walkMinutes: number | null;
  sentence: string;
  /** What a split saves when `sentence` says to leave now: a note is read later, so this names the clock time. */
  note?: string;
}

export interface SplitContext {
  b2bSeparator?: string;
  timeZone?: string;
  /** The clock: without it the plan could name a leaving time that has passed. */
  nowMs: number;
  stageName: (stageId: string) => string;
  /** The stage names that a saved line of the app can hold. Any other text there is the person's own words. */
  stageNames: readonly string[];
}

/**
 * One fix to apply. `null` as a pick's `to` removes the pick; `undefined` as a
 * note's `to` means the set had no note, and the write clears it.
 */
export interface ClashChange {
  picks: Array<{ setId: string; from: Priority | null; to: Priority | null }>;
  notes: Array<{ setId: string; from: string | undefined; to: string | undefined }>;
  message: string;
}

/** The two picks of a 2-pick group, earlier first, or null. `splitLeaveMs` decides if they have a split. */
function splitPair(group: ConflictGroup) {
  if (group.picks.length !== 2) return null;
  const [a, b] = group.picks as [ConflictGroup['picks'][number], ConflictGroup['picks'][number]];
  return { a, b };
}

/**
 * The split plan for a 2-pick group: see the start of the earlier set and
 * walk to the later one (keep the later), or see all of the earlier set and
 * catch the end of the later one (keep the earlier). `splitLeaveMs` says when to
 * leave; null when it names no time.
 * From the leaving time on (`ctx.nowMs`) the plan is to leave now, or null once too little of the later set remains.
 */
export function buildSplitPlan(group: ConflictGroup, ctx: SplitContext): SplitPlan | null {
  const pair = splitPair(group);
  if (!pair) return null;
  const { a, b } = pair;
  const walk = group.pairs[0]?.walkMinutes ?? null;
  const walkMs = (walk ?? 0) * 60000;
  const keepLater = group.recommendedKeepId === b.set.id;
  const plannedMs = splitLeaveMs(a, b, keepLater, walk ?? 0);
  if (plannedMs === null) return null;
  const late = ctx.nowMs >= plannedMs;
  const leaveAtMs = late ? ctx.nowMs : plannedMs;
  const nameA = artistDisplayName(a.set, ctx.b2bSeparator);
  const nameB = artistDisplayName(b.set, ctx.b2bSeparator);
  const stageB = ctx.stageName(b.set.stageId);
  const walks = walk != null && walk > 0;

  let sentence: string;
  if (keepLater) {
    const seeFirst = Math.round((leaveAtMs - a.startMs) / 60000);
    const at = fmtZonedClock(leaveAtMs, ctx.timeZone);
    sentence = walks
      ? `See the first ${fmtDurationMinutes(seeFirst)} of ${nameA}, leave at ${at} and walk ${walk} min to ${stageB} for ${nameB}.`
      : `See the first ${fmtDurationMinutes(seeFirst)} of ${nameA}, then leave at ${at} for ${nameB} at ${stageB}.`;
  } else {
    const catchLast = Math.round((b.endMs - (leaveAtMs + walkMs)) / 60000);
    sentence = walks
      ? `See all of ${nameA}, then walk ${walk} min to ${stageB} for the last ${fmtDurationMinutes(catchLast)} of ${nameB}.`
      : `See all of ${nameA}, then go to ${stageB} for the last ${fmtDurationMinutes(catchLast)} of ${nameB}.`;
  }

  const plan = { leaveSetId: a.set.id, joinSetId: b.set.id, keepSetId: group.recommendedKeepId, leaveAtMs, walkMinutes: walk };
  if (!late) return { ...plan, sentence };
  const left = minutesLeftAfterWalk(b.endMs, leaveAtMs, walk ?? 0);
  return left === null ? null : { ...plan, sentence: leaveNowCopy(formatSpan(left), nameB), note: sentence };
}

/** The saved split-plan line (with its prefix) in the note of the set you leave, or null. */
export function findSplitPlanLine(
  group: ConflictGroup,
  notes: Record<string, string> | undefined,
  b2bSeparator?: string,
): string | null {
  const pair = splitPair(group);
  if (!pair) return null;
  const note = notes?.[pair.a.set.id];
  if (!note) return null;
  const nameB = artistDisplayName(pair.b.set, b2bSeparator);
  return note.split('\n').find((line) => line.startsWith(SPLIT_PLAN_PREFIX) && line.includes(nameB)) ?? null;
}

/**
 * True when `line` is a sentence of `buildSplitPlan` for these two sets, with any time, any minutes and any of
 * `stageNames`. A line with other words in it is not.
 * shortcut: a line with a stage name that the festival no longer has shows as it was saved, until the plan is cleared.
 */
function isAppSentence(line: string, nameA: string, nameB: string, stageNames: readonly string[]): boolean {
  const [a, b] = [escapeRe(nameA), escapeRe(nameB)];
  const span = String.raw`\d+ (?:h|min)(?: \d+ min)?`;
  // `fmtZonedClock` follows the phone's language: "9:24 PM", "21:24", "21 h 24", "9:24 p. m.", "9:24 μ.μ.", "오후 9:24".
  // shortcut: a few rare languages with other day words (for example Somali "9:24 GH") show the line as it was saved.
  const period = String.raw`(?:[AaPp]\.? ?[Mm]\.?|PT?G|[pm]\.d\.|\P{ASCII}[\P{ASCII}.]*)`;
  const clock = String.raw`(?:${period} ?)?\p{Nd}{1,2}(?:[:.]| h )\p{Nd}{2}(?: ?${period})?`;
  const stage = `(?:${stageNames.map(escapeRe).join('|')})`;
  return new RegExp(
    `^(?:See the first ${span} of ${a}, (?:leave at ${clock} and walk \\d+ min to ${stage} for ${b}|then leave at ${clock} for ${b} at ${stage})` +
      `|See all of ${a}, then (?:walk \\d+ min|go) to ${stage} for the last ${span} of ${b})\\.$`,
    'u',
  ).test(line);
}

/**
 * The saved plan (without its prefix) as it reads at `ctx.nowMs`. A line that the app wrote gives the plan of this
 * minute, so an old time, stage or length never shows; null when no plan is left. Words of the person stay as they are.
 */
export function savedSplitPlan(
  group: ConflictGroup,
  notes: Record<string, string> | undefined,
  ctx: SplitContext,
): string | null {
  const saved = findSplitPlanLine(group, notes, ctx.b2bSeparator)?.slice(SPLIT_PLAN_PREFIX.length) ?? null;
  if (saved === null) return null;
  const [a, b] = group.picks.map((p) => p.set) as [FestivalSet, FestivalSet];
  const names = [artistDisplayName(a, ctx.b2bSeparator), artistDisplayName(b, ctx.b2bSeparator)] as const;
  if (!isAppSentence(saved, ...names, [ctx.stageName(b.stageId), ...ctx.stageNames])) return saved;
  return buildSplitPlan(group, ctx)?.sentence ?? null;
}

/** Keep one set: remove every other pick in the group. */
export function planKeep(group: ConflictGroup, keepSetId: string, b2bSeparator?: string): ClashChange {
  const keep = group.picks.find((p) => p.set.id === keepSetId);
  const removed = group.picks.filter((p) => p.set.id !== keepSetId);
  const keptName = keep ? artistDisplayName(keep.set, b2bSeparator) : keepSetId;
  const message =
    removed.length === 1
      ? `Kept ${keptName}. ${artistDisplayName(removed[0]!.set, b2bSeparator)} is off your picks.`
      : `Kept ${keptName}. ${removed.length} sets are off your picks.`;
  return {
    picks: removed.map((p) => ({ setId: p.set.id, from: p.priority, to: null })),
    notes: [],
    message,
  };
}

/** Split: keep both picks and append the plan to the note of the set you leave. */
export function planSplit(
  group: ConflictGroup,
  notes: Record<string, string> | undefined,
  ctx: SplitContext,
): ClashChange | { error: string } {
  const plan = buildSplitPlan(group, ctx);
  if (!plan) return { error: 'These sets cannot be split.' };
  const from = notes?.[plan.leaveSetId];
  const line = SPLIT_PLAN_PREFIX + (plan.note ?? plan.sentence);
  const to = from ? `${from}\n${line}` : line;
  const nameA = artistDisplayName(group.picks[0]!.set, ctx.b2bSeparator);
  if (to.length > NOTE_MAX_LENGTH) {
    return { error: `Your note on ${nameA} is full. Shorten it, then try Split again.` };
  }
  return {
    picks: [],
    notes: [{ setId: plan.leaveSetId, from, to }],
    message: `Split plan saved in your note on ${nameA}.`,
  };
}

/** Remove the saved split-plan line and keep the rest of the note. Null when there is no plan. */
export function planClearSplit(
  group: ConflictGroup,
  notes: Record<string, string> | undefined,
  b2bSeparator?: string,
): ClashChange | null {
  const line = findSplitPlanLine(group, notes, b2bSeparator);
  if (line == null) return null;
  const setId = group.picks[0]!.set.id;
  const from = notes![setId]!;
  const lines = from.split('\n');
  lines.splice(lines.indexOf(line), 1);
  return {
    picks: [],
    notes: [{ setId, from, to: lines.join('\n') }],
    message: 'Split plan removed.',
  };
}

/** The Undo of a change: every write swapped back. */
export function invertChange(change: ClashChange): ClashChange {
  return {
    picks: change.picks.map((p) => ({ setId: p.setId, from: p.to, to: p.from })),
    notes: change.notes.map((n) => ({ setId: n.setId, from: n.to, to: n.from })),
    message: change.message,
  };
}
