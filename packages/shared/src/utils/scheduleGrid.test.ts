import { describe, it, expect } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import {
  GRID_ZOOM_LEVELS, buildClashMarks, defaultZoomIndex, gridNeighbour, groupUntimedByStage,
  gridTimesOff, gridTileHeightPx, nextPickInCycle, timelineBounds, twoUpColumnWidth,
} from './scheduleGrid';
import type { ConflictGroup, ConflictPick } from './pickConflicts';
import type { FestivalSet, Stage } from '../types/domain';

const T0 = Date.UTC(2026, 5, 15, 10, 0);
const MIN = 60000;

function makeSet(id: string, extra: Partial<FestivalSet> = {}): FestivalSet {
  return makeFestivalSet({ id, festivalId: 'f', stageId: 'main', artist: id.toUpperCase(), ...extra });
}

/** Pick from `startMin` to `endMin` minutes after 10:00. */
function pick(id: string, startMin: number, endMin: number, extra: Partial<FestivalSet> = {}): ConflictPick {
  return {
    set: makeSet(id, extra), priority: 'want-to-see',
    startMs: T0 + startMin * MIN, endMs: T0 + endMin * MIN, durationMin: endMin - startMin,
  };
}

function group(...picks: ConflictPick[]): ConflictGroup {
  return { picks, recommendedKeepId: picks[0]!.set.id, overlapMin: 0, pairs: [], tight: false };
}

const label = (s: FestivalSet) => `${s.artist} · Forest`;

describe('nextPickInCycle', () => {
  it('walks none, maybe, want-to-see, must, none', () => {
    expect(nextPickInCycle(null)).toBe('maybe');
    expect(nextPickInCycle(undefined)).toBe('maybe');
    expect(nextPickInCycle('maybe')).toBe('want-to-see');
    expect(nextPickInCycle('want-to-see')).toBe('must');
    expect(nextPickInCycle('must')).toBeNull();
  });
});

describe('gridTimesOff', () => {
  it('flags a day wider than 200 slots', () => {
    expect(gridTimesOff(200)).toBe(false);
    expect(gridTimesOff(201)).toBe(true);
  });
});

describe('zoom and width', () => {
  it('sizes two-up columns and clamps', () => {
    expect(twoUpColumnWidth(390, 44)).toBe(173);
    expect(twoUpColumnWidth(320, 44)).toBe(138);
    expect(twoUpColumnWidth(280, 44)).toBe(120);
    expect(twoUpColumnWidth(1000, 44)).toBe(220);
  });
  it('picks a default zoom by viewport', () => {
    expect(defaultZoomIndex(390)).toBe(1);
    expect(defaultZoomIndex(1024)).toBe(2);
    expect(GRID_ZOOM_LEVELS).toHaveLength(3);
  });
});

describe('buildClashMarks', () => {
  it('marks the overlapping halves of two sets', () => {
    const marks = buildClashMarks([group(pick('a', 0, 60), pick('b', 30, 90))], label);
    expect(marks.get('a')!.segments).toEqual([{ from: 0.5, to: 1 }]);
    expect(marks.get('b')!.segments).toEqual([{ from: 0, to: 0.5 }]);
    expect(marks.get('a')!.text).toBe('Clashes with B · Forest');
  });
  it('keeps withIds pairwise in a chain', () => {
    const marks = buildClashMarks([group(pick('a', 0, 60), pick('b', 30, 120), pick('c', 90, 150))], label);
    expect(marks.get('a')!.withIds).toEqual(['b']);
    expect(marks.get('b')!.withIds).toEqual(['a', 'c']);
  });
  it('merges segments from two partners covering the same slice', () => {
    const marks = buildClashMarks([group(pick('a', 0, 60), pick('b', 30, 60), pick('c', 30, 90))], label);
    expect(marks.get('a')!.segments).toEqual([{ from: 0.5, to: 1 }]);
  });
});

describe('timelineBounds', () => {
  const at = (id: string, startTime: string, endTime: string) => makeSet(id, { startTime, endTime });

  it('spans the earliest start to the latest end, rounded outward to the step', () => {
    const sets = [at('a', '14:07', '15:00'), at('b', '23:30', '00:20')];
    expect(timelineBounds(sets, 15)).toEqual({ minMin: 840, maxMin: 1470 });
    expect(timelineBounds(sets, 60)).toEqual({ minMin: 840, maxMin: 1500 });
  });
  it('starts at the first set when every set is after midnight, not at midnight', () => {
    expect(timelineBounds([at('a', '02:00', '03:00')], 15)).toEqual({ minMin: 1560, maxMin: 1620 });
  });
  it('skips a set without both times, and is null when none has them', () => {
    expect(timelineBounds([at('tba', '', ''), at('a', '20:00', '21:00')], 15)).toEqual({ minMin: 1200, maxMin: 1260 });
    expect(timelineBounds([at('tba', '20:00', '')], 15)).toBeNull();
    expect(timelineBounds([], 15)).toBeNull();
  });
});

describe('groupUntimedByStage', () => {
  const stages = [
    { id: 's1', name: 'Main' }, { id: 's2', name: 'Forest' }, { id: 's3', name: 'Empty' },
  ] as Stage[];
  it('orders by festival stage, sorts names, puts unknown last, drops empty', () => {
    const sets = [
      makeSet('1', { artist: 'zed', stageId: 's2' }),
      makeSet('2', { artist: 'Bob', stageId: 's1' }),
      makeSet('3', { artist: 'alice', stageId: 's1' }),
      makeSet('4', { artist: 'Who', stageId: 'gone' }),
    ];
    const out = groupUntimedByStage(sets, stages);
    expect(out.map((g) => g.stage?.id ?? null)).toEqual(['s1', 's2', null]);
    expect(out[0]!.sets.map((s) => s.artist)).toEqual(['alice', 'Bob']);
  });
  it('orders names like the rest of the schedule: accents and case do not count', () => {
    const sets = ['Zed', 'Élan', 'Elan', 'alpha'].map((artist, i) => makeSet(String(i), { artist, stageId: 's1' }));
    expect(groupUntimedByStage(sets, stages)[0]!.sets.map((s) => s.artist)).toEqual(['alpha', 'Élan', 'Elan', 'Zed']);
  });
  it('orders announced starts by time, after midnight late, then names, and puts sets with no time last', () => {
    const rows: [string, string, string][] = [
      ['Able', '', 's1'], ['Echo', '15:05', 's1'], ['Hotel', '22:50', 's1'], ['India', '16:25', 's1'],
      ['Kilo', '00:30', 's1'], ['Zulu', '16:25', 's1'], ['Baker', '', 's1'],
      ['Alpha', '21:00', 'gone'], ['Bravo', '18:00', 'gone'],
    ];
    const sets = rows.map(([artist, startTime, stageId], i) => makeSet(String(i), { artist, startTime, endTime: '', stageId }));
    expect(groupUntimedByStage(sets, stages).map((g) => g.sets.map((s) => s.artist))).toEqual([
      ['Echo', 'India', 'Zulu', 'Hotel', 'Kilo', 'Able', 'Baker'],
      ['Bravo', 'Alpha'],
    ]);
  });
});

describe('gridNeighbour', () => {
  const cells = [
    { id: 'a1', col: 0, start: 600 }, { id: 'a2', col: 0, start: 720 },
    { id: 'c1', col: 2, start: 590 }, { id: 'c2', col: 2, start: 700 },
  ];
  it('moves up and down within a column', () => {
    expect(gridNeighbour(cells, 'a1', 'ArrowDown')).toBe('a2');
    expect(gridNeighbour(cells, 'a2', 'ArrowUp')).toBe('a1');
  });
  it('skips an empty column and picks the closest start', () => {
    expect(gridNeighbour(cells, 'a2', 'ArrowRight')).toBe('c2');
    expect(gridNeighbour(cells, 'c1', 'ArrowLeft')).toBe('a1');
  });
  it('supports Home and End', () => {
    expect(gridNeighbour(cells, 'a2', 'Home')).toBe('a1');
    expect(gridNeighbour(cells, 'a1', 'End')).toBe('a2');
  });
  it('returns null at the edges', () => {
    expect(gridNeighbour(cells, 'a1', 'ArrowUp')).toBeNull();
    expect(gridNeighbour(cells, 'a2', 'ArrowDown')).toBeNull();
    expect(gridNeighbour(cells, 'c1', 'ArrowRight')).toBeNull();
    expect(gridNeighbour(cells, 'a1', 'ArrowLeft')).toBeNull();
    expect(gridNeighbour(cells, 'a1', 'Home')).toBeNull();
  });
});

describe('gridTileHeightPx', () => {
  it('floors a short block at 44px', () => {
    expect(gridTileHeightPx(27)).toBe(44);
    expect(gridTileHeightPx(40)).toBe(44);
  });
  it('keeps a tall block at its inset height', () => {
    expect(gridTileHeightPx(144)).toBe(142);
  });
  it('clips to the next set on the stage', () => {
    expect(gridTileHeightPx(27, 30)).toBe(30);
  });
});
