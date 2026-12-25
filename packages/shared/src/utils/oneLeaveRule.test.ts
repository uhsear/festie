import { describe, it, expect } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import type { FestivalDay, FestivalSet, Priority } from '../types/domain';
import { buildSplitPlan } from './clashPlan';
import { clashingSets } from './conflicts';
import { fmtZonedClock } from './dayOf';
import { buildLeaveAtPlan, leaveAtLine } from './leaveAtPlan';
import { buildFestivalPickConflicts, openClashGroups } from './pickConflicts';
import { buildReminderPlan } from './reminderSchedule';

// Picks (clashPlan.ts) and the set page (leaveAtPlan.ts) name one time to leave for the same two sets.

const TZ = 'America/Chicago'; // UTC-5 in June
const days: FestivalDay[] = [{ id: 'd0', festivalId: 'f1', date: '2026-06-13', createdAt: '', updatedAt: '' }];
// Straight north of `home`, 75 m a minute. `lost` has no pin.
const stages = [
  { id: 'home', latitude: 40, longitude: -74 },
  { id: 'min6', latitude: 40.0036, longitude: -74 },
  { id: 'min15', latitude: 40.0099, longitude: -74 },
  { id: 'min21', latitude: 40.014, longitude: -74 },
];
const at = (h: number, m: number) => Date.UTC(2026, 5, 13, h + 5, m);

const act = (id: string, startTime: string, endTime: string, stageId = 'home'): FestivalSet =>
  makeFestivalSet({ id, festivalId: 'f1', dayIndex: 0, stageId, startTime, endTime, artist: id.toUpperCase() });

type Picks = Record<string, Priority>;

/** What each place says at `nowMs`: the instant to leave, 'now', or null for no plan. */
const picksPage = (sets: FestivalSet[], picks: Picks, nowMs: number) => {
  const all = buildFestivalPickConflicts({ sets, myPicks: picks, days, timeZone: TZ, stages });
  return openClashGroups(all, nowMs, { days, timeZone: TZ, stages }).map((group) => {
    const plan = buildSplitPlan(group, { timeZone: TZ, nowMs, stageName: (id) => id, stageNames: [] });
    if (!plan) return null;
    return plan.sentence.startsWith('Leave now') ? plan.sentence : plan.leaveAtMs;
  });
};
const setPage = (sets: FestivalSet[], picks: Picks, openId: string, nowMs: number) =>
  Object.fromEntries(
    clashingSets(sets, picks, openId).map((other) => {
      const plan = buildLeaveAtPlan({
        a: sets.find((s) => s.id === openId)!, b: other, days, timeZone: TZ, stages, nowMs,
        priorityA: picks[openId], priorityB: picks[other.id],
      });
      if (plan?.kind === 'now') return [other.id, leaveAtLine(plan, (s) => s.artist ?? '')];
      return [other.id, plan?.kind === 'plan' ? plan.leaveAtMs : null];
    }),
  );
const clock = (v: string | number | null | undefined) => (typeof v === 'number' ? fmtZonedClock(v, TZ) : v);

const M = 'must', W = 'want-to-see', Y = 'maybe';
const LATER: Array<[Priority, Priority]> = [[W, M], [Y, M], [Y, W]];
const FIRST: Array<[Priority, Priority]> = [[M, W], [M, Y], [W, Y]];
const SAME: Array<[Priority, Priority]> = [[M, M], [W, W], [Y, Y]];

type Row = [name: string, pairs: Array<[Priority, Priority]>, a: [string, string], b: [string, string, string], leave: string | null];
const ROWS: Row[] = [
  // The later set is the higher pick: leave in time for its start.
  ['later higher, same stage', LATER, ['21:00', '22:30'], ['21:30', '23:00', 'home'], '9:30 PM'],
  ['later higher, 6 min', LATER, ['21:00', '22:30'], ['21:30', '23:00', 'min6'], '9:24 PM'],
  ['later higher, 15 min', LATER, ['21:00', '22:30'], ['21:30', '23:00', 'min15'], '9:15 PM'],
  ['later higher, 21 min: 9 min of the first', LATER, ['21:00', '22:30'], ['21:30', '23:00', 'min21'], null],
  ['later higher, walk not known', LATER, ['21:00', '22:30'], ['21:30', '23:00', 'lost'], '9:30 PM'],
  ['later higher, over midnight', LATER, ['23:30', '01:00'], ['00:10', '01:30', 'min6'], '12:04 AM'],
  ['later higher, both after midnight', LATER, ['00:15', '01:30'], ['01:00', '02:00', 'min6'], '12:54 AM'],
  // The first set is the higher pick: see all of it. The same length counts the same way.
  ['first higher, same stage', [...FIRST, ...SAME], ['21:00', '22:30'], ['21:30', '23:00', 'home'], '10:30 PM'],
  ['first higher, 6 min', [...FIRST, ...SAME], ['21:00', '22:30'], ['21:30', '23:00', 'min6'], '10:30 PM'],
  ['first higher, 15 min', [...FIRST, ...SAME], ['21:00', '22:30'], ['21:30', '23:00', 'min15'], '10:30 PM'],
  ['first higher, 21 min: 9 min of the second', [...FIRST, ...SAME], ['21:00', '22:30'], ['21:30', '23:00', 'min21'], null],
  ['first higher, walk not known', [...FIRST, ...SAME], ['21:00', '22:30'], ['21:30', '23:00', 'lost'], '10:30 PM'],
  ['first higher, over midnight', [...FIRST, ...SAME], ['23:30', '01:00'], ['00:10', '01:30', 'min6'], '1:00 AM'],
  // Equal picks: the longer set is seen in full.
  ['equal, the second is longer', SAME, ['21:00', '22:30'], ['21:30', '23:30', 'min6'], '9:24 PM'],
  ['equal, the first is longer', SAME, ['21:00', '22:30'], ['21:30', '22:50', 'min6'], '10:30 PM'],
  // The later set ends with the first one or inside it: a higher pick is still seen from its start.
  ['later higher, same end', LATER, ['21:00', '22:30'], ['21:30', '22:30', 'min6'], '9:24 PM'],
  ['later higher, inside the other', LATER, ['21:00', '23:00'], ['21:30', '22:30', 'min6'], '9:24 PM'],
  ['later higher, ends one minute later', LATER, ['21:00', '23:00'], ['22:00', '23:01', 'min6'], '9:54 PM'],
  ['later higher, same end over midnight', LATER, ['23:30', '01:00'], ['00:10', '01:00', 'min6'], '12:04 AM'],
  ['later higher, inside, 21 min: 9 min of the first', LATER, ['21:00', '23:00'], ['21:30', '22:30', 'min21'], null],
  // Nothing to split.
  ['same start', [...LATER, ...FIRST, ...SAME], ['21:00', '22:00'], ['21:00', '22:30', 'min6'], null],
  ['same end', [...FIRST, ...SAME], ['21:00', '22:30'], ['21:30', '22:30', 'min6'], null],
  ['one inside the other', [...FIRST, ...SAME], ['21:00', '23:00'], ['21:30', '22:30', 'min6'], null],
];
const CASES = ROWS.flatMap(([name, pairs, a, b, leave]) =>
  pairs.map(([pa, pb]) => ({ name: `${name}, ${pa} and ${pb}`, sets: [act('a', ...a), act('b', ...b)], picks: { a: pa, b: pb } as Picks, leave })),
);

describe('one time to leave', () => {
  it('is 9:24 PM for a Want 9:00-10:30, a Must 9:30-11:00 and a 6 min walk', () => {
    const sets = [act('a', '21:00', '22:30'), act('b', '21:30', '23:00', 'min6')];
    const picks: Picks = { a: 'want-to-see', b: 'must' };
    expect(clock(picksPage(sets, picks, 0)[0])).toBe('9:24 PM');
    expect(clock(setPage(sets, picks, 'a', 0).b)).toBe('9:24 PM');
    expect(clock(setPage(sets, picks, 'b', 0).a)).toBe('9:24 PM');
  });

  it.each(CASES)('$name', ({ sets, picks, leave }) => {
    expect({
      picks: picksPage(sets, picks, 0).map(clock),
      setA: clock(setPage(sets, picks, 'a', 0).b),
      setB: clock(setPage(sets, picks, 'b', 0).a),
    }).toEqual({ picks: [leave], setA: leave, setB: leave });
  });

  it.each(CASES)('minute by minute: $name', ({ sets, picks }) => {
    for (let nowMs = at(20, 55); nowMs < at(26, 5); nowMs += 60_000) {
      // Once one of the two has ended there is no question on either page (openClashGroups, undecidedClashes).
      const [onPicks] = picksPage(sets, picks, nowMs);
      if (onPicks === undefined) continue;
      expect([nowMs, setPage(sets, picks, 'a', nowMs).b]).toEqual([nowMs, onPicks]);
      expect([nowMs, setPage(sets, picks, 'b', nowMs).a]).toEqual([nowMs, onPicks]);
      if (typeof onPicks === 'number') expect(onPicks).toBeGreaterThan(nowMs);
    }
  });

  // The app has one kind of reminder: some minutes before a set starts. Set to the walk, it fires when you must leave.
  it.each([['min6', 6], ['min15', 15]])('is when a reminder of the walk (%s) before the higher later set fires', (stage, lead) => {
    for (const b of [act('b', '21:30', '23:00', stage), act('b', '00:10', '01:30', stage)]) {
      const sets = [act('a', b.startTime === '21:30' ? '21:00' : '23:30', b.startTime === '21:30' ? '22:30' : '01:00'), b];
      const picks: Picks = { a: 'maybe', b: 'must' };
      const [reminder] = buildReminderPlan({ reminders: { b: lead }, picks, sets, days, timeZone: TZ, nowMs: 0 });
      expect(picksPage(sets, picks, 0)).toEqual([reminder!.fireAtMs]);
      expect(setPage(sets, picks, 'a', 0).b).toBe(reminder!.fireAtMs);
    }
  });

  it('is the same for two of three overlapping sets as for the two alone', () => {
    const sets = [act('a', '21:00', '22:30'), act('b', '21:30', '23:00', 'min6'), act('c', '22:20', '23:40', 'min15')];
    for (const [a, b, c] of [[W, M, Y], [M, W, M], [Y, Y, Y], [M, M, W]] as Priority[][]) {
      const picks = { a, b, c } as Picks;
      // Picks offers no split for three sets, so it names no time that could differ.
      expect(picksPage(sets, picks, 0)).toEqual([null]);
      for (const [x, y] of [['a', 'b'], ['a', 'c'], ['b', 'c']] as const) {
        const two = sets.filter((s) => s.id === x || s.id === y);
        const [alone] = picksPage(two, picks, 0);
        expect([x, y, setPage(sets, picks, x, 0)[y]]).toEqual([x, y, alone]);
        expect([x, y, setPage(sets, picks, y, 0)[x]]).toEqual([x, y, alone]);
      }
    }
  });

  it('stays the same when the first of three sets ends and two are left', () => {
    const sets = [act('a', '21:00', '21:45'), act('b', '21:30', '23:00', 'min6'), act('c', '22:20', '23:40', 'min15')];
    const picks: Picks = { a: 'must', b: 'want-to-see', c: 'must' };
    // 9 min between the two stages: 22:20 less the walk.
    expect(picksPage(sets, picks, at(21, 50)).map(clock)).toEqual([clock(setPage(sets, picks, 'b', at(21, 50)).c)]);
    expect(typeof setPage(sets, picks, 'b', at(21, 50)).c).toBe('number');
  });
});
