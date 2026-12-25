import { describe, it, expect } from 'vitest';
import { buildLeaveAtPlan, leaveAtLine, undecidedClashes } from './leaveAtPlan';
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
  it('sees all of the first of two equal sets and uses the real walk time', () => {
    const r = buildLeaveAtPlan({ a: longA, b: longB, days, timeZone: CHI, nowMs: BEFORE, stages });
    // The same priority and length: the first set is kept, so leave when it ends.
    expect(r).toMatchObject({
      kind: 'plan', walkMin: 7, walkEstimated: false, leaveAtLabel: '10:30 PM', catchMin: 23,
      leaveAtMs: Date.UTC(2026, 4, 2, 3, 30),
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

  it('sees the stronger priority from its start', () => {
    const base = { a: longA, b: longB, days, timeZone: CHI, nowMs: BEFORE, stages };
    // A strong first set is seen to its end; a strong second set starts at 21:30, 7 min away.
    expect(buildLeaveAtPlan({ ...base, priorityA: 'must', priorityB: 'maybe' }))
      .toMatchObject({ kind: 'plan', leaveAtLabel: '10:30 PM' });
    expect(buildLeaveAtPlan({ ...base, priorityA: 'maybe', priorityB: 'must' }))
      .toMatchObject({ kind: 'plan', leaveAtLabel: '9:23 PM' });
  });

  it('counts no walk when a stage has no pin, as Picks does', () => {
    const r = buildLeaveAtPlan({ a: longA, b: set({ ...longB, stageId: 'sz' }), days, timeZone: CHI, nowMs: BEFORE, stages });
    expect(r).toMatchObject({ kind: 'plan', walkMin: 0, walkEstimated: true });
  });

  it('uses zero walk on the same stage', () => {
    const r = buildLeaveAtPlan({ a: longA, b: set({ ...longB, stageId: 'sa' }), days, timeZone: CHI, nowMs: BEFORE, stages });
    expect(r).toMatchObject({ kind: 'plan', walkMin: 0, walkEstimated: false });
  });

  it('is a hard choice when too little of the split set is left', () => {
    const a = set({ id: 'a', endTime: '21:54' });
    // The longer first set is kept. Exactly 10 min of the second are left: still a plan.
    expect(buildLeaveAtPlan({ a, b: set({ id: 'b', startTime: '21:30', endTime: '22:04' }), days, timeZone: CHI, nowMs: BEFORE })?.kind).toBe('plan');
    expect(buildLeaveAtPlan({ a, b: set({ id: 'b', startTime: '21:30', endTime: '22:03' }), days, timeZone: CHI, nowMs: BEFORE }))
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

  it('leaves for the start of the higher pick when both end together', () => {
    const b = set({ id: 'b', stageId: 'sb', startTime: '22:00', endTime: '23:00' });
    expect(buildLeaveAtPlan({ a: set({ id: 'a', endTime: '23:00' }), b, days, timeZone: CHI, nowMs: BEFORE, stages, priorityA: 'want-to-see', priorityB: 'must' }))
      .toMatchObject({ kind: 'plan', leaveAtLabel: '9:53 PM', walkMin: 7, catchMin: 60 });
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
    // The first of two equal sets ends at 01:00 on the next calendar day.
    expect(r).toMatchObject({ kind: 'plan', leaveAtLabel: '1:00 AM', leaveAtMs: Date.UTC(2026, 4, 2, 6, 0) });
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
    // The first of two equal sets ends at 22:30 wall time in each zone.
    expect(chi.leaveAtLabel).toBe('10:30 PM');
    expect(la.leaveAtLabel).toBe('10:30 PM');
    expect(la.leaveAtMs - chi.leaveAtMs).toBe(2 * 3600_000);
  });
});

describe('leave-at copy', () => {
  it('reads as a plan and never says conflict', () => {
    const o = { stayName: 'A', thenName: 'B', leaveAt: '10:14 PM', walk: '6 min', catchFor: '40 min' };
    expect(leaveAtCopy(o)).toBe('Stay at A until 10:14 PM, walk about 6 min, catch the last 40 min of B.');
    expect(leaveAtCopy({ ...o, walk: 'now' })).toContain('head over');
    expect(leaveAtHardCopy(20).toLowerCase()).not.toContain('conflict');
    expect(leaveAtHardCopy(60).toLowerCase()).not.toContain('conflict');
  });

  it('blames a short overlap only when the overlap is under an hour', () => {
    expect(leaveAtHardCopy(59)).toBe('Only 59 min of overlap leaves too little for both after the walk. Keep one.');
    for (const min of [60, 120]) expect(leaveAtHardCopy(min)).toBe('You cannot see enough of both. Keep one.');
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
  const kilo = set({ id: 'kilo', artist: 'Kilo', stageId: 'main', startTime: '17:30', endTime: '18:45' });
  const papa = set({ id: 'papa', artist: 'Papa', stageId: 'forest', startTime: '18:05', endTime: '19:05' });
  const at = (h: number, m: number, s = 0) => Date.UTC(2026, 11, 24, h + 5, m, s);
  /** Papa is the higher pick, so the plan is to leave Kilo in time for the start of Papa. */
  const pick = (s: FestivalSet) => (s.id === 'papa' ? 'must' : 'want-to-see');
  const line = (nowMs: number, a = kilo, b = papa, on = thu, spots = pins) => {
    const plan = buildLeaveAtPlan({ a, b, days: on, timeZone: NY, stages: spots, nowMs, priorityA: pick(a), priorityB: pick(b) });
    return plan && leaveAtLine(plan, (s) => s.artist ?? '');
  };
  const STAY = 'Stay at Kilo until 6:03 PM, walk about 2 min, catch the last 1 h of Papa.';

  it('keeps the plan while its leaving time is still to come', () => {
    expect(line(at(12, 0))).toBe(STAY);
    expect(line(at(18, 2, 59))).toBe(STAY);
  });

  it('says leave now from the leaving time on, whichever set is open', () => {
    expect(line(at(18, 3))).toBe('Leave now and you catch the last 1 h of Papa.');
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
    const plan = buildLeaveAtPlan({ a: long, b: late, days: thu, timeZone: NY, stages: far, nowMs: BEFORE, priorityA: pick(long), priorityB: pick(late) });
    if (plan?.kind !== 'plan') throw new Error('expected a plan');
    const lastStart = at(19, 45) - (plan.walkMin + 10) * 60_000;
    expect(line(lastStart, long, late, thu, far)).toBe('Leave now and you catch the last 10 min of Papa.');
    expect(line(lastStart + 60_000, long, late, thu, far)).toBeNull();
    expect(line(at(19, 44), long, late, thu, far)).toBeNull();
  });

  it('works without a walk time and on one stage', () => {
    // No pins: no walk is counted.
    expect(line(at(18, 30), kilo, papa, thu, [])).toBe('Leave now and you catch the last 35 min of Papa.');
    expect(line(at(18, 30), kilo, { ...papa, stageId: 'main' })).toBe('Leave now and you catch the last 35 min of Papa.');
  });

  it('writes an hour and more like every other time', () => {
    expect(line(at(17, 0), kilo, { ...papa, endTime: '19:26' })).toBe('Stay at Kilo until 6:03 PM, walk about 2 min, catch the last 1 h 21 min of Papa.');
    expect(line(at(18, 50), { ...kilo, endTime: '19:30' }, { ...papa, endTime: '19:53' })).toBe('Leave now and you catch the last 1 h 1 min of Papa.');
    expect(line(at(18, 50), { ...kilo, endTime: '19:30' }, { ...papa, endTime: '19:52' })).toBe('Leave now and you catch the last 1 h of Papa.');
  });

  it('drops a hard choice when one of the two is over', () => {
    // Only 3 min of Kilo before the walk to Papa.
    const short = { ...papa, startTime: '17:35' };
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

  it('has no leaving time for two sets with the same start', () => {
    const twin = { ...kilo, id: 'a-twin', artist: 'Twin', startTime: '18:00' };
    const same = { ...papa, startTime: '18:00' };
    expect(line(at(17, 0), twin, same)).toBe('Only 45 min of overlap leaves too little for both after the walk. Keep one.');
    expect(line(at(18, 21), twin, same)).toBe('Only 45 min of overlap leaves too little for both after the walk. Keep one.');
  });

  it('follows a set that moved', () => {
    const moved = { ...papa, startTime: '18:20', endTime: '19:20' };
    expect(line(at(18, 10), kilo, moved)).toBe('Stay at Kilo until 6:18 PM, walk about 2 min, catch the last 1 h of Papa.');
  });

  it('is right after midnight', () => {
    const a = { ...kilo, startTime: '23:30', endTime: '01:00' };
    const b = { ...papa, startTime: '00:10', endTime: '01:30' };
    const night = (h: number, m: number) => Date.UTC(2026, 11, 25, h + 5, m);
    expect(line(night(0, 5), a, b)).toBe('Stay at Kilo until 12:08 AM, walk about 2 min, catch the last 1 h 20 min of Papa.');
    expect(line(night(0, 40), a, b)).toBe('Leave now and you catch the last 48 min of Papa.');
  });

  it('is right in the night the clocks change', () => {
    // 2026-11-01, 2 AM EDT becomes 1 AM EST, so 11:30 PM to 3 AM is 4 h 30 min.
    const oct31 = [{ id: 'd0', festivalId: 'f', date: '2026-10-31' }] as unknown as FestivalDay[];
    const a = { ...kilo, startTime: '23:30', endTime: '03:00' };
    const b = { ...papa, startTime: '02:00', endTime: '04:00' };
    const plan = buildLeaveAtPlan({ a, b, days: oct31, timeZone: NY, stages: pins, nowMs: BEFORE, priorityA: pick(a), priorityB: pick(b) });
    if (plan?.kind !== 'plan') throw new Error('expected a plan');
    expect(plan.leaveAtMs).toBe(Date.UTC(2026, 10, 1, 6, 58)); // 1:58 AM, the second time
    expect(line(plan.leaveAtMs - 1, a, b, oct31)).toContain('until 1:58 AM');
    expect(line(plan.leaveAtMs, a, b, oct31)).toBe('Leave now and you catch the last 2 h of Papa.');
  });
});
