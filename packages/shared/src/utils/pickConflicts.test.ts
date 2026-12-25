import { describe, it, expect } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import {
  buildCrewTogether,
  buildPickConflicts,
  buildFestivalPickConflicts,
  conflictSetIds,
  openClashGroups,
} from './pickConflicts';
import type { FestivalSet, FestivalDay, Priority } from '../types/domain';

function makeSet(overrides: Partial<FestivalSet> & { id: string }): FestivalSet {
  return makeFestivalSet({ dayIndex: 0, ...overrides });
}

function makeDay(overrides: Partial<FestivalDay> & { date: string }): FestivalDay {
  return {
    id: 'day-0',
    festivalId: 'fest-1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function profile(userId: string, picks: Record<string, Priority>, name?: string) {
  return { userId, name, picks };
}

const DAYS: FestivalDay[] = [makeDay({ date: '2026-06-15' }), makeDay({ id: 'day-1', date: '2026-06-16' })];

describe('openClashGroups', () => {
  const sets = [
    makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
    makeSet({ id: 'b', startTime: '14:30', endTime: '16:00' }),
    makeSet({ id: 'c', startTime: '15:30', endTime: '17:00' }),
  ];
  const context = { days: DAYS, timeZone: 'UTC' };
  const groups = buildFestivalPickConflicts({ ...context, sets, myPicks: { a: 'must', b: 'maybe', c: 'must' } });
  const idsAt = (time: string) =>
    openClashGroups(groups, Date.parse(`2026-06-15T${time}:00Z`), context).map((g) => g.picks.map((p) => p.set.id));

  it('keeps a group untouched until one of its sets ends', () => {
    expect(openClashGroups(groups, Date.parse('2026-06-15T14:59:00Z'), context)[0]).toBe(groups[0]);
  });

  it('leaves an ended set out, so a Keep cannot drop a past pick', () => {
    expect(idsAt('15:00')).toEqual([['b', 'c']]);
  });

  it('drops the group once fewer than two of its sets are left', () => {
    expect(idsAt('16:00')).toEqual([]);
    expect(idsAt('18:00')).toEqual([]);
  });
});

describe('buildPickConflicts', () => {
  it('groups two overlapping picks (must vs maybe) and recommends keeping the must', () => {
    const sets = [
      makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
      makeSet({ id: 'b', startTime: '14:30', endTime: '15:30' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'maybe', b: 'must' },
      selectedDay: 0,
      days: DAYS,
    });
    expect(out).toHaveLength(1);
    expect(out[0]!.picks.map((p) => p.set.id)).toEqual(['a', 'b']);
    expect(out[0]!.recommendedKeepId).toBe('b');
    // Overlap is 14:30–15:00 = 30 minutes.
    expect(out[0]!.overlapMin).toBe(30);
  });

  it('does NOT flag back-to-back touching picks as a conflict', () => {
    const sets = [
      makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
      makeSet({ id: 'b', startTime: '15:00', endTime: '16:00' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'must', b: 'must' },
      selectedDay: 0,
      days: DAYS,
    });
    expect(out).toEqual([]);
  });

  it('returns [] when days are missing (no date resolution possible)', () => {
    const sets = [
      makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
      makeSet({ id: 'b', startTime: '14:30', endTime: '15:30' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'must', b: 'must' },
      selectedDay: 0,
    });
    expect(out).toEqual([]);
  });

  it('clusters a transitive 3-way chain into a single group of 3', () => {
    // a overlaps b, b overlaps c, but a does NOT overlap c — still one group.
    const sets = [
      makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
      makeSet({ id: 'b', startTime: '14:45', endTime: '15:45' }),
      makeSet({ id: 'c', startTime: '15:30', endTime: '16:30' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'maybe', b: 'must', c: 'want-to-see' },
      selectedDay: 0,
      days: DAYS,
    });
    expect(out).toHaveLength(1);
    expect(out[0]!.picks.map((p) => p.set.id)).toEqual(['a', 'b', 'c']);
    expect(out[0]!.recommendedKeepId).toBe('b');
  });

  it('excludes picks on a different day', () => {
    const sets = [
      makeSet({ id: 'a', dayIndex: 0, startTime: '14:00', endTime: '15:00' }),
      makeSet({ id: 'b', dayIndex: 1, startTime: '14:30', endTime: '15:30' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'must', b: 'must' },
      selectedDay: 0,
      days: DAYS,
    });
    // Only one pick is on day 0 → no clash possible.
    expect(out).toEqual([]);
  });

  it('excludes overlapping sets that are not among my picks', () => {
    const sets = [
      makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
      makeSet({ id: 'b', startTime: '14:30', endTime: '15:30' }), // overlaps a but not picked
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'must' },
      selectedDay: 0,
      days: DAYS,
    });
    expect(out).toEqual([]);
  });

  it('annotates crewCount and crewBreakdown when crew context is provided', () => {
    const sets = [
      makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
      makeSet({ id: 'b', startTime: '14:30', endTime: '15:30' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'maybe', b: 'must' },
      selectedDay: 0,
      days: DAYS,
      allProfiles: [
        profile('me', { a: 'maybe', b: 'must' }), // excluded (it's me)
        profile('u2', { a: 'must' }),
        profile('u3', { a: 'want-to-see', b: 'maybe' }),
        profile('stranger', { a: 'must' }), // excluded (not crew)
      ],
      crewMemberUserIds: new Set(['u2', 'u3']),
      myUserId: 'me',
    });
    expect(out).toHaveLength(1);
    const [pickA, pickB] = out[0]!.picks;
    expect(pickA!.set.id).toBe('a');
    expect(pickA!.crewCount).toBe(2);
    expect(pickA!.crewBreakdown).toBe('1 must, 1 want');
    expect(pickB!.set.id).toBe('b');
    expect(pickB!.crewCount).toBe(1);
    expect(pickB!.crewBreakdown).toBe('1 maybe');
  });

  it('leaves crew fields undefined when crew context is absent', () => {
    const sets = [
      makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
      makeSet({ id: 'b', startTime: '14:30', endTime: '15:30' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'must', b: 'maybe' },
      selectedDay: 0,
      days: DAYS,
    });
    expect(out[0]!.picks[0]!.crewCount).toBeUndefined();
    expect(out[0]!.picks[0]!.crewBreakdown).toBeUndefined();
  });

  it('sorts groups by their earliest start time', () => {
    const sets = [
      // Later clash
      makeSet({ id: 'late1', startTime: '20:00', endTime: '21:00' }),
      makeSet({ id: 'late2', startTime: '20:30', endTime: '21:30' }),
      // Earlier clash
      makeSet({ id: 'early1', startTime: '10:00', endTime: '11:00' }),
      makeSet({ id: 'early2', startTime: '10:30', endTime: '11:30' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { late1: 'must', late2: 'must', early1: 'must', early2: 'must' },
      selectedDay: 0,
      days: DAYS,
    });
    expect(out).toHaveLength(2);
    expect(out[0]!.picks.map((p) => p.set.id)).toEqual(['early1', 'early2']);
    expect(out[1]!.picks.map((p) => p.set.id)).toEqual(['late1', 'late2']);
  });

  it('computes durationMin and reports the MAX pairwise overlap', () => {
    const sets = [
      makeSet({ id: 'a', startTime: '14:00', endTime: '16:00' }), // 120m, spans both
      makeSet({ id: 'b', startTime: '14:30', endTime: '15:00' }), // overlaps a by 30m
      makeSet({ id: 'c', startTime: '15:00', endTime: '15:45' }), // overlaps a by 45m
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'must', b: 'maybe', c: 'maybe' },
      selectedDay: 0,
      days: DAYS,
    });
    expect(out).toHaveLength(1);
    const dur = Object.fromEntries(out[0]!.picks.map((p) => [p.set.id, p.durationMin]));
    expect(dur.a).toBe(120);
    expect(dur.b).toBe(30);
    expect(dur.c).toBe(45);
    // Max pairwise overlap is a∩c = 45m (a∩b is 30m; b and c only touch at 15:00).
    expect(out[0]!.overlapMin).toBe(45);
  });
});

describe('buildFestivalPickConflicts', () => {
  const sets = [
    makeSet({ id: 'a1', dayIndex: 0, startTime: '14:00', endTime: '15:00' }),
    makeSet({ id: 'a2', dayIndex: 0, startTime: '14:30', endTime: '15:30' }),
    makeSet({ id: 'b1', dayIndex: 1, startTime: '16:00', endTime: '17:00' }),
    makeSet({ id: 'b2', dayIndex: 1, startTime: '16:30', endTime: '17:30' }),
  ];
  const myPicks: Record<string, Priority> = { a1: 'must', a2: 'maybe', b1: 'must', b2: 'maybe' };

  it('finds a clash on each day in one call', () => {
    const out = buildFestivalPickConflicts({ sets, myPicks, days: DAYS });
    expect(out).toHaveLength(2);
    expect(out.map((g) => g.picks[0]!.set.id)).toEqual(['a1', 'b1']);
  });

  it('returns [] with no days', () => {
    expect(buildFestivalPickConflicts({ sets, myPicks })).toEqual([]);
    expect(buildFestivalPickConflicts({ sets, myPicks, days: [] })).toEqual([]);
  });

  it('conflictSetIds lists every set in the groups', () => {
    const out = buildFestivalPickConflicts({ sets, myPicks, days: DAYS });
    expect([...conflictSetIds(out)].sort()).toEqual(['a1', 'a2', 'b1', 'b2']);
  });
});

describe('buildCrewTogether', () => {
  const sets = [
    makeSet({ id: 'a', startTime: '14:00', endTime: '15:00' }),
    makeSet({ id: 'b', startTime: '14:30', endTime: '15:30' }),
    makeSet({ id: 'c', startTime: '16:00', endTime: '17:00' }),
    makeSet({ id: 'd', startTime: '17:00', endTime: '18:00' }),
    makeSet({ id: 'e', startTime: '16:30', endTime: '17:30', dayIndex: 1 }),
  ];
  const crew = (picks: Record<string, Record<string, Priority>>) =>
    Object.entries(picks).map(([id, p]) => ({ id, picks: p }));

  it('lists together sets with no clash', () => {
    const out = buildCrewTogether({
      sets,
      days: DAYS,
      dayIndex: 0,
      profiles: crew({ ana: { a: 'must', c: 'want-to-see' }, ben: { b: 'want-to-see', c: 'must', d: 'maybe' } }),
    });
    // c touches d back-to-back, so ben has no clash at c.
    expect(out.map((t) => [t.set.id, t.memberIds])).toEqual([['c', ['ana', 'ben']]]);
  });

  it('drops a together set when one of its pickers has an overlapping pick', () => {
    const out = buildCrewTogether({
      sets,
      days: DAYS,
      dayIndex: 0,
      profiles: crew({ ana: { a: 'must', b: 'want-to-see' }, ben: { a: 'must' } }),
    });
    expect(out).toEqual([]);
  });

  it('is empty for a crew of one', () => {
    expect(
      buildCrewTogether({ sets, days: DAYS, dayIndex: 0, profiles: crew({ ana: { a: 'must', b: 'must' } }) }),
    ).toEqual([]);
  });
});

describe('buildPickConflicts with stage pins', () => {
  // 0.009 degrees of latitude is about 1 km; 0.0009 is about 100 m.
  const STAGES = [
    { id: 'stage-1', latitude: 40.0, longitude: -74.0 },
    { id: 'stage-2', latitude: 40.009, longitude: -74.0 },
    { id: 'stage-near', latitude: 40.0009, longitude: -74.0 },
  ];

  it('flags a tight change when the walk is longer than the gap', () => {
    const sets = [
      makeSet({ id: 'a', stageId: 'stage-1', startTime: '20:00', endTime: '21:00' }),
      makeSet({ id: 'b', stageId: 'stage-2', startTime: '21:05', endTime: '22:00' }),
    ];
    const input = { sets, myPicks: { a: 'must', b: 'must' } as Record<string, Priority>, selectedDay: 0, days: DAYS };
    const out = buildPickConflicts({ ...input, stages: STAGES });
    expect(out).toHaveLength(1);
    expect(out[0]!.tight).toBe(true);
    expect(out[0]!.overlapMin).toBe(0);
    expect(out[0]!.pairs).toHaveLength(1);
    expect(out[0]!.pairs[0]).toMatchObject({
      setA: sets[0],
      setB: sets[1],
      overlapMinutes: 0,
      gapMinutes: 5,
      walkMinutes: 14,
      tight: true,
    });

    // Without stages, walking time does not count.
    expect(buildPickConflicts(input)).toEqual([]);
  });

  it('does not flag back-to-back sets on nearby stages', () => {
    const sets = [
      makeSet({ id: 'a', stageId: 'stage-1', startTime: '20:00', endTime: '21:00' }),
      makeSet({ id: 'b', stageId: 'stage-near', startTime: '21:00', endTime: '22:00' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'must', b: 'must' },
      selectedDay: 0,
      days: DAYS,
      stages: STAGES,
    });
    expect(out).toEqual([]);
  });

  it('lists overlap pairs with the walk only when stages are given', () => {
    const sets = [
      makeSet({ id: 'b', stageId: 'stage-2', startTime: '14:30', endTime: '15:30' }),
      makeSet({ id: 'a', stageId: 'stage-1', startTime: '14:00', endTime: '15:00' }),
    ];
    const input = { sets, myPicks: { a: 'maybe', b: 'must' } as Record<string, Priority>, selectedDay: 0, days: DAYS };
    const expectedPair = { setA: sets[1], setB: sets[0], overlapMinutes: 30, gapMinutes: 0, tight: false };

    const withStages = buildPickConflicts({ ...input, stages: STAGES });
    expect(withStages[0]!.tight).toBe(false);
    expect(withStages[0]!.pairs).toEqual([{ ...expectedPair, walkMinutes: 14 }]);

    const without = buildPickConflicts(input);
    expect(without[0]!.pairs).toEqual([{ ...expectedPair, walkMinutes: null }]);
    expect(without[0]!.tight).toBe(false);
  });

  it('joins an overlap and a tight change into one group that is not tight', () => {
    const sets = [
      makeSet({ id: 'a', stageId: 'stage-1', startTime: '20:00', endTime: '21:00' }),
      makeSet({ id: 'b', stageId: 'stage-1', startTime: '20:30', endTime: '21:00' }),
      makeSet({ id: 'c', stageId: 'stage-2', startTime: '21:05', endTime: '22:00' }),
    ];
    const out = buildPickConflicts({
      sets,
      myPicks: { a: 'must', b: 'maybe', c: 'want-to-see' },
      selectedDay: 0,
      days: DAYS,
      stages: STAGES,
    });
    expect(out).toHaveLength(1);
    expect(out[0]!.picks.map((p) => p.set.id)).toEqual(['a', 'b', 'c']);
    expect(out[0]!.pairs.map((p) => `${p.setA.id}-${p.setB.id}:${p.tight}`)).toEqual([
      'a-b:false',
      'a-c:true',
      'b-c:true',
    ]);
    expect(out[0]!.tight).toBe(false);
    expect(out[0]!.overlapMin).toBe(30);
  });
});
