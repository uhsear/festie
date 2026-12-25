import { describe, it, expect } from 'vitest';
import { buildLeaveAtPlan, DEFAULT_WALK_MIN, leaveAtLine, undecidedClashes } from './leaveAtPlan';
import { leaveAtCopy, leaveAtHardCopy } from '../constants/copy';
import type { FestivalDay, FestivalSet } from '../types/domain';

const days = [
  { id: 'd0', festivalId: 'f', date: '2026-05-01' },
  { id: 'd1', festivalId: 'f', date: '2026-05-02' },
] as unknown as FestivalDay[];
const CHI = 'America/Chicago'; // CDT, UTC-5 in May
const BEFORE = 0; // a clock long before every set
const set = (o: Partial<FestivalSet> & { id: string }): FestivalSet =>
  ({ festivalId: 'f', stageId: 'sa', dayIndex: 0, startTime: '21:00', endTime: '22:00', ...o }) as FestivalSet;
// 0.0047 deg of latitude is ~523 m, a 7 min walk
const stages = [
  { id: 'sa', latitude: 41.0, longitude: -87.0 },
  { id: 'sb', latitude: 41.0047, longitude: -87.0 },
];
const longA = set({ id: 'a', startTime: '21:00', endTime: '22:30' });
const longB = set({ id: 'b', stageId: 'sb', startTime: '21:30', endTime: '23:00' });

describe('buildLeaveAtPlan', () => {
  it('splits a long overlap evenly and uses the real walk time', () => {
    const r = buildLeaveAtPlan({ a: longA, b: longB, days, timeZone: CHI, nowMs: BEFORE, stages });
    // overlap 60, walk 7, avail 53, first share 26 => leave 21:56 CDT
    expect(r).toMatchObject({
      kind: 'plan', walkMin: 7, walkEstimated: false, leaveAtLabel: '9:56 PM', catchMin: 57,
      leaveAtMs: Date.UTC(2026, 4, 2, 2, 56),
    });
    if (r?.kind !== 'plan') return;
    expect(r.stayAt.id).toBe('a');
    expect(r.thenSet.id).toBe('b');
  });

  it('gives the same plan whichever order the pair is passed in', () => {
    expect(buildLeaveAtPlan({ a: longB, b: longA, days, timeZone: CHI, nowMs: BEFORE, stages })).toEqual(
      buildLeaveAtPlan({ a: longA, b: longB, days, timeZone: CHI, nowMs: BEFORE, stages }),
    );
  });

  it('gives the stronger priority two thirds of the time', () => {
    const base = { a: longA, b: longB, days, timeZone: CHI, nowMs: BEFORE, stages };
    // avail 53: strong first set stays 36 min (22:06); strong second set leaves first after 17 (21:47)
    expect(buildLeaveAtPlan({ ...base, priorityA: 'must', priorityB: 'maybe' }))
      .toMatchObject({ kind: 'plan', leaveAtLabel: '10:06 PM' });
    expect(buildLeaveAtPlan({ ...base, priorityA: 'maybe', priorityB: 'must' }))
      .toMatchObject({ kind: 'plan', leaveAtLabel: '9:47 PM' });
  });

  it('falls back to a default walk when a stage has no pin', () => {
    const r = buildLeaveAtPlan({ a: longA, b: set({ ...longB, stageId: 'sz' }), days, timeZone: CHI, nowMs: BEFORE, stages });
    expect(r).toMatchObject({ kind: 'plan', walkMin: DEFAULT_WALK_MIN, walkEstimated: true });
  });

  it('uses zero walk on the same stage', () => {
    const r = buildLeaveAtPlan({ a: longA, b: set({ ...longB, stageId: 'sa' }), days, timeZone: CHI, nowMs: BEFORE, stages });
    expect(r).toMatchObject({ kind: 'plan', walkMin: 0, walkEstimated: false });
  });

  it('is a hard choice when the overlap is too short after walking', () => {
    const b = set({ id: 'b', stageId: 'sz', startTime: '21:30', endTime: '23:00' });
    // overlap 25 - walk 5 = 20: exactly 10 each, still a plan
    expect(buildLeaveAtPlan({ a: set({ id: 'a', endTime: '21:55' }), b, days, timeZone: CHI, nowMs: BEFORE })?.kind).toBe('plan');
    expect(buildLeaveAtPlan({ a: set({ id: 'a', endTime: '21:54' }), b, days, timeZone: CHI, nowMs: BEFORE }))
      .toEqual({ kind: 'hard', overlapMin: 24 });
  });

  it('is a hard choice when one set is nested in the other', () => {
    const r = buildLeaveAtPlan({
      a: set({ id: 'a', startTime: '20:00', endTime: '23:00' }),
      b: set({ id: 'b', startTime: '21:00', endTime: '22:00' }),
      days, timeZone: CHI, nowMs: BEFORE,
    });
    expect(r).toEqual({ kind: 'hard', overlapMin: 60 });
  });

  it('returns null for back-to-back sets, other days, or unresolvable times', () => {
    const a = set({ id: 'a' });
    expect(buildLeaveAtPlan({ a, b: set({ id: 'b', startTime: '22:00', endTime: '23:00' }), days, timeZone: CHI, nowMs: BEFORE })).toBeNull();
    expect(buildLeaveAtPlan({ a, b: set({ id: 'b', dayIndex: 1 }), days, timeZone: CHI, nowMs: BEFORE })).toBeNull();
    expect(buildLeaveAtPlan({ a, b: set({ id: 'b' }), days: [], nowMs: BEFORE })).toBeNull();
  });

  it('handles sets that run past midnight', () => {
    const r = buildLeaveAtPlan({
      a: set({ id: 'a', startTime: '23:00', endTime: '01:00' }),
      b: set({ id: 'b', stageId: 'sz', startTime: '23:30', endTime: '01:30' }),
      days, timeZone: CHI, nowMs: BEFORE,
    });
    // overlap 90, walk 5, avail 85, first share 42 => 00:12 on the next calendar day
    expect(r).toMatchObject({ kind: 'plan', leaveAtLabel: '12:12 AM', leaveAtMs: Date.UTC(2026, 4, 2, 5, 12) });
    // a 00:30 start belongs to the previous logical day (getSetTimeBounds 06:00 rule)
    const early = buildLeaveAtPlan({
      a: set({ id: 'a', startTime: '23:00', endTime: '02:00' }),
      b: set({ id: 'b', stageId: 'sz', startTime: '00:30', endTime: '03:00' }),
      days, timeZone: CHI, nowMs: BEFORE,
    });
    expect(early?.kind).toBe('plan');
  });

  it('labels the time in the festival zone, not the device zone', () => {
    const a = set({ id: 'a', endTime: '22:30' });
    const b = set({ id: 'b', startTime: '21:30', endTime: '23:00' });
    const chi = buildLeaveAtPlan({ a, b, days, timeZone: CHI, nowMs: BEFORE });
    const la = buildLeaveAtPlan({ a, b, days, timeZone: 'America/Los_Angeles', nowMs: BEFORE });
    if (chi?.kind !== 'plan' || la?.kind !== 'plan') throw new Error('expected plans');
    // overlap 60, same stage, first share 30 => 22:00 wall time in each zone
    expect(chi.leaveAtLabel).toBe('10:00 PM');
    expect(la.leaveAtLabel).toBe('10:00 PM');
    expect(la.leaveAtMs - chi.leaveAtMs).toBe(2 * 3600_000);
  });
});

describe('leave-at copy', () => {
  it('reads as a plan and never says conflict', () => {
    const o = { stayName: 'A', thenName: 'B', leaveAt: '10:14 PM', walk: '6 min', catchFor: '40 min' };
    expect(leaveAtCopy(o)).toBe('Stay at A until 10:14 PM, walk about 6 min, catch the last 40 min of B.');
    expect(leaveAtCopy({ ...o, walk: 'now' })).toContain('head over');
    expect(leaveAtHardCopy(20).toLowerCase()).not.toContain('conflict');
  });
});

describe('a plan never lies in the past', () => {
  const NY = 'America/New_York'; // EST, UTC-5 in December
  const thu = [{ id: 'd0', festivalId: 'f', date: '2026-12-24' }] as unknown as FestivalDay[];
  // 0.0013 deg of latitude is ~145 m, a 2 min walk
  const pins = [
    { id: 'main', latitude: 41.0, longitude: -87.0 },
    { id: 'forest', latitude: 41.0013, longitude: -87.0 },
  ];
  const kilo = set({ id: 'kilo', artist: 'Kilo', stageId: 'main', startTime: '18:00', endTime: '18:45' });
  const papa = set({ id: 'papa', artist: 'Papa', stageId: 'forest', startTime: '18:05', endTime: '19:05' });
  const at = (h: number, m: number, s = 0) => Date.UTC(2026, 11, 24, h + 5, m, s);
  const line = (nowMs: number, a = kilo, b = papa, on = thu, spots = pins) => {
    const plan = buildLeaveAtPlan({ a, b, days: on, timeZone: NY, stages: spots, nowMs });
    return plan && leaveAtLine(plan, (s) => s.artist ?? '');
  };
  const STAY = 'Stay at Kilo until 6:24 PM, walk about 2 min, catch the last 39 min of Papa.';

  it('keeps the plan while its leaving time is still to come', () => {
    expect(line(at(12, 0))).toBe(STAY);
    expect(line(at(18, 23, 59))).toBe(STAY);
  });

  it('says leave now from the leaving time on, whichever set is open', () => {
    expect(line(at(18, 24))).toBe('Leave now and you catch the last 39 min of Papa.');
    expect(line(at(18, 30))).toBe('Leave now and you catch the last 33 min of Papa.');
    expect(line(at(18, 30), papa, kilo)).toBe('Leave now and you catch the last 33 min of Papa.');
    // Whole minutes that are really left, never one more.
    expect(line(at(18, 30, 40))).toBe('Leave now and you catch the last 32 min of Papa.');
  });

  it('has no plan line once less than 10 minutes of the second set remain after the walk', () => {
    expect(line(at(18, 53))).toBe('Leave now and you catch the last 10 min of Papa.');
    expect(line(at(18, 53, 1))).toBeNull();
    expect(line(at(18, 54))).toBeNull();
    expect(line(at(19, 5))).toBeNull();
    expect(line(at(23, 0))).toBeNull();
  });

  it('counts the walk: a walk longer than the time left leaves no plan', () => {
    const far = [pins[0]!, { id: 'forest', latitude: 41.0135, longitude: -87.0 }]; // ~1.5 km, 21 min
    const long = { ...kilo, endTime: '19:30' };
    const late = { ...papa, endTime: '19:45' };
    const plan = buildLeaveAtPlan({ a: long, b: late, days: thu, timeZone: NY, stages: far, nowMs: BEFORE });
    if (plan?.kind !== 'plan') throw new Error('expected a plan');
    const lastStart = at(19, 45) - (plan.walkMin + 10) * 60_000;
    expect(line(lastStart, long, late, thu, far)).toBe('Leave now and you catch the last 10 min of Papa.');
    expect(line(lastStart + 60_000, long, late, thu, far)).toBeNull();
    expect(line(at(19, 44), long, late, thu, far)).toBeNull();
  });

  it('works without a walk time and on one stage', () => {
    // No pins: 5 min are assumed.
    expect(line(at(18, 30), kilo, papa, thu, [])).toBe('Leave now and you catch the last 30 min of Papa.');
    expect(line(at(18, 30), kilo, { ...papa, stageId: 'main' })).toBe('Leave now and you catch the last 35 min of Papa.');
  });

  it('writes an hour and more like every other time', () => {
    expect(line(at(17, 0), kilo, { ...papa, endTime: '19:26' })).toBe('Stay at Kilo until 6:24 PM, walk about 2 min, catch the last 1 h of Papa.');
    expect(line(at(18, 50), { ...kilo, endTime: '19:30' }, { ...papa, endTime: '19:53' })).toBe('Leave now and you catch the last 1 h 1 min of Papa.');
    expect(line(at(18, 50), { ...kilo, endTime: '19:30' }, { ...papa, endTime: '19:52' })).toBe('Leave now and you catch the last 1 h of Papa.');
  });

  it('drops a hard choice when one of the two is over', () => {
    const short = { ...papa, startTime: '18:30' };
    expect(buildLeaveAtPlan({ a: kilo, b: short, days: thu, timeZone: NY, stages: pins, nowMs: at(18, 44) })?.kind).toBe('hard');
    expect(line(at(18, 45), kilo, short)).toBeNull();
    const inside = { ...papa, startTime: '18:10', endTime: '18:30' };
    expect(buildLeaveAtPlan({ a: kilo, b: inside, days: thu, timeZone: NY, stages: pins, nowMs: at(18, 29) })?.kind).toBe('hard');
    expect(line(at(18, 30), kilo, inside)).toBeNull();
  });

  it('asks nothing about a set that has ended', () => {
    const lima = { ...papa, id: 'lima', startTime: '18:30', endTime: '19:30' };
    const open = (nowMs: number, s: FestivalSet, others: FestivalSet[]) =>
      undecidedClashes(s, others, { days: thu, timeZone: NY, nowMs }).map((c) => c.id);
    expect(open(at(18, 44, 59), kilo, [papa, lima])).toEqual(['papa', 'lima']);
    expect(open(at(18, 45), kilo, [papa, lima])).toEqual([]);
    // Kilo is over; Lima still plays.
    expect(open(at(18, 45), papa, [kilo, lima])).toEqual(['lima']);
    expect(open(at(19, 5), papa, [kilo, lima])).toEqual([]);
    // Without an end time a set counts as one hour, so this one ends at 7:30 PM.
    expect(open(at(19, 0), papa, [{ ...lima, endTime: '' }])).toEqual(['lima']);
    // Without a known day nothing is dropped.
    expect(undecidedClashes(kilo, [papa], { nowMs: at(23, 0) })).toEqual([papa]);
  });

  it('handles two sets with the same start', () => {
    const twin = { ...kilo, id: 'a-twin', artist: 'Twin' };
    const same = { ...papa, startTime: '18:00' };
    expect(line(at(17, 0), twin, same)).toBe('Stay at Twin until 6:21 PM, walk about 2 min, catch the last 42 min of Papa.');
    expect(line(at(18, 21), twin, same)).toBe('Leave now and you catch the last 42 min of Papa.');
  });

  it('follows a set that moved', () => {
    const moved = { ...papa, startTime: '18:20', endTime: '19:20' };
    expect(line(at(18, 24), kilo, moved)).toBe('Stay at Kilo until 6:31 PM, walk about 2 min, catch the last 47 min of Papa.');
  });

  it('is right after midnight', () => {
    const a = { ...kilo, startTime: '23:30', endTime: '01:00' };
    const b = { ...papa, startTime: '00:10', endTime: '01:30' };
    const night = (h: number, m: number) => Date.UTC(2026, 11, 25, h + 5, m);
    expect(line(night(0, 5), a, b)).toBe('Stay at Kilo until 12:34 AM, walk about 2 min, catch the last 54 min of Papa.');
    expect(line(night(0, 40), a, b)).toBe('Leave now and you catch the last 48 min of Papa.');
  });

  it('is right in the night the clocks change', () => {
    // 2026-11-01, 2 AM EDT becomes 1 AM EST, so 11:30 PM to 3 AM is 4 h 30 min.
    const oct31 = [{ id: 'd0', festivalId: 'f', date: '2026-10-31' }] as unknown as FestivalDay[];
    const a = { ...kilo, startTime: '23:30', endTime: '03:00' };
    const b = { ...papa, startTime: '00:30', endTime: '04:00' };
    const plan = buildLeaveAtPlan({ a, b, days: oct31, timeZone: NY, stages: pins, nowMs: BEFORE });
    if (plan?.kind !== 'plan') throw new Error('expected a plan');
    expect(plan.leaveAtMs).toBe(Date.UTC(2026, 10, 1, 6, 14)); // 1:14 AM, the second time
    expect(line(plan.leaveAtMs - 1, a, b, oct31)).toContain('until 1:14 AM');
    expect(line(plan.leaveAtMs, a, b, oct31)).toBe('Leave now and you catch the last 2 h 44 min of Papa.');
  });
});
