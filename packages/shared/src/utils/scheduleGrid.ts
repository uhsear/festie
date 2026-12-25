import type { FestivalSet, Priority, Stage } from '../types/domain';
import type { ConflictGroup } from './pickConflicts';
import { compareNames } from './collate';
import { artistDisplayName } from './format';
import { byStartTime } from './scheduleFormat';
import { setMinuteRange } from './setStatus';
import { clashesWith } from '../constants/copy';

/** Zoom levels in px per minute, smallest first. Index 1 is the phone default, 2 the wide default. */
export const GRID_ZOOM_LEVELS = [1.4, 1.9, 2.4] as const;

/** More 15-minute slots than this means a set has a wrong end time: the day would draw as a huge poster. */
const GRID_MAX_SLOTS = 200;

/** Smallest height of a grid tile, so a short set stays a 44px tap target. */
export const GRID_MIN_TILE_PX = 44;

/**
 * Drawn tile height: the block (minus its 2px inset) floored at the tap target, then clipped
 * so it ends before the next set that starts on the same stage (`maxHeightPx`).
 */
export function gridTileHeightPx(blockPx: number, maxHeightPx?: number): number {
  return Math.max(1, Math.min(Math.max(blockPx - 2, GRID_MIN_TILE_PX), maxHeightPx ?? Infinity));
}

/** Whether a day spans too many 15-minute slots to draw as a grid or timeline. */
export function gridTimesOff(totalSlots: number): boolean {
  return totalSlots > GRID_MAX_SLOTS;
}

/**
 * Earliest start and latest end of the sets, in minutes from the day's midnight, rounded outward to `stepMin`.
 * Null when no set has both times.
 */
export function timelineBounds(
  sets: readonly FestivalSet[],
  stepMin: number,
): { minMin: number; maxMin: number } | null {
  let min = Infinity;
  let max = 0;
  for (const set of sets) {
    const range = setMinuteRange(set);
    if (!range) continue;
    min = Math.min(min, range.start);
    max = Math.max(max, range.end);
  }
  if (min === Infinity) return null;
  return { minMin: Math.floor(min / stepMin) * stepMin, maxMin: Math.ceil(max / stepMin) * stepMin };
}

export function defaultZoomIndex(viewportW: number): number {
  return viewportW < 640 ? 1 : 2;
}

/** Column width that shows two stages next to the time gutter. */
export function twoUpColumnWidth(viewportW: number, gutterW: number, min = 120, max = 220): number {
  return Math.min(max, Math.max(min, Math.floor((viewportW - gutterW) / 2)));
}

/** Hold-to-pick order: none → maybe → want-to-see → must → none. */
export function nextPickInCycle(current: Priority | null | undefined): Priority | null {
  if (current === 'maybe') return 'want-to-see';
  if (current === 'want-to-see') return 'must';
  if (current === 'must') return null;
  return 'maybe';
}

export interface ClashSegment { from: number; to: number } // fractions 0..1 of the set's own length
export interface ClashMark {
  segments: ClashSegment[]; // sorted, merged, from < to
  withIds: string[];        // ids of the picks this set overlaps (pairwise, not the whole group)
  overlapMin: number;       // whole minutes of this set covered by the merged segments, at least 1
  text: string;             // clashesWith(labels), e.g. "Clashes with Fisher · Main Stage"
}

/** label(set) is the partner's display text; the hook passes "Artist · Stage". */
export function buildClashMarks(
  groups: ConflictGroup[],
  label: (set: FestivalSet) => string,
): Map<string, ClashMark> {
  const marks = new Map<string, ClashMark>();
  for (const group of groups) {
    for (const p of group.picks) {
      const length = p.endMs - p.startMs;
      if (length <= 0) continue;
      const raw: ClashSegment[] = [];
      const partners: ConflictGroup['picks'] = [];
      for (const q of group.picks) {
        if (q === p) continue;
        const from = Math.max(p.startMs, q.startMs);
        const to = Math.min(p.endMs, q.endMs);
        if (to <= from) continue;
        raw.push({ from: (from - p.startMs) / length, to: (to - p.startMs) / length });
        partners.push(q);
      }
      if (!partners.length) continue;
      raw.sort((a, b) => a.from - b.from);
      const segments: ClashSegment[] = [];
      for (const seg of raw) {
        const last = segments[segments.length - 1];
        if (last && seg.from <= last.to) last.to = Math.max(last.to, seg.to);
        else segments.push({ ...seg });
      }
      const covered = segments.reduce((sum, seg) => sum + (seg.to - seg.from) * length, 0);
      marks.set(p.set.id, {
        segments,
        overlapMin: Math.max(1, Math.round(covered / 60000)),
        withIds: partners.map((q) => q.set.id),
        text: clashesWith(partners.map((q) => label(q.set))),
      });
    }
  }
  return marks;
}

/**
 * The heading over a TBA list. It claims that times are missing only for what is missing: a set with a start alone shows
 * that start. The headings stay out of COPY, which loads with the first paint.
 */
export function tbaListTitle(sets: readonly Pick<FestivalSet, 'startTime' | 'endTime'>[]): string {
  if (sets.every((s) => s.startTime && s.endTime)) return 'Stage not set yet';
  if (sets.every((s) => s.startTime)) return 'End times not announced yet';
  return sets.some((s) => s.startTime) ? 'Some times not announced yet' : 'Times not announced yet';
}

interface UntimedStageGroup { stage: Stage | null; sets: FestivalSet[] }

/** Stage order from `stages`; sets sorted by start time, then display name, with unannounced starts last; sets with an unknown stage last (stage: null). Empty groups left out. */
export function groupUntimedByStage(
  sets: FestivalSet[],
  stages: Stage[],
  b2bSeparator?: string,
): UntimedStageGroup[] {
  const byTimeThenName = (a: FestivalSet, b: FestivalSet) =>
    byStartTime(a, b) || compareNames(artistDisplayName(a, b2bSeparator), artistDisplayName(b, b2bSeparator));
  const known = new Set(stages.map((s) => s.id));
  const groups: UntimedStageGroup[] = stages.map((stage) => ({
    stage,
    sets: sets.filter((s) => s.stageId === stage.id).sort(byTimeThenName),
  }));
  groups.push({ stage: null, sets: sets.filter((s) => !known.has(s.stageId)).sort(byTimeThenName) });
  return groups.filter((g) => g.sets.length > 0);
}

export type GridNavKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';
export interface GridNavCell { id: string; col: number; start: number } // start in minutes, as placed

/** Up/Down: previous/next by start in the same column. Left/Right: nearest non-empty column that way,
 *  the cell with the closest start (tie: earlier). Home/End: first/last in the column. Null at an edge. */
export function gridNeighbour(cells: GridNavCell[], fromId: string, key: GridNavKey): string | null {
  const from = cells.find((c) => c.id === fromId);
  if (!from) return null;
  const column = cells.filter((c) => c.col === from.col).sort((a, b) => a.start - b.start);
  const at = column.indexOf(from);
  if (key === 'ArrowUp') return column[at - 1]?.id ?? null;
  if (key === 'ArrowDown') return column[at + 1]?.id ?? null;
  if (key === 'Home' || key === 'End') {
    const target = key === 'Home' ? column[0]! : column[column.length - 1]!;
    return target === from ? null : target.id;
  }
  const dir = key === 'ArrowRight' ? 1 : -1;
  const cols = cells.map((c) => c.col).filter((c) => (c - from.col) * dir > 0);
  if (!cols.length) return null;
  const nearest = dir > 0 ? Math.min(...cols) : Math.max(...cols);
  const best = cells
    .filter((c) => c.col === nearest)
    .sort((a, b) => Math.abs(a.start - from.start) - Math.abs(b.start - from.start) || a.start - b.start)[0]!;
  return best.id;
}
