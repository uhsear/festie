import { describe, it, expect } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import {
  buildReminderPlan,
  diffReminderPlan,
  reminderIdentifier,
  MAX_LOCAL_REMINDERS,
  DEFAULT_REMINDER_LEAD_MINUTES,
  effectiveReminders,
  reminderCanFire,
  reminderLeadForSet,
  soonestReminders,
} from './reminderSchedule';
import { getSetTimeBounds } from './setStatus';
import type { FestivalSet, FestivalDay, Priority } from '../types/domain';

// A fixed "now" the local-frame helpers anchor against. The planner builds set
// times via getSetTimeBounds (local frame), so we compute expectations the same
// way the impl does rather than hardcoding a TZ-specific epoch.
const DAY = '2026-08-15';
const days: FestivalDay[] = [
  {
    id: 'd0',
    festivalId: 'f1',
    date: DAY,
    dayIndex: 0,
    createdAt: '',
    updatedAt: '',
  },
];

function makeSet(id: string, startTime: string, endTime = ''): FestivalSet {
  return makeFestivalSet({ id, festivalId: 'f1', stageId: 's1', dayIndex: 0, startTime, endTime, createdAt: '', updatedAt: '' });
}

// Local-frame epoch for a wall-clock on the festival day (mirrors createDateInLocalFrame).
function localMs(hh: number, mm: number): number {
  const [y, m, d] = DAY.split('-').map((x) => parseInt(x, 10));
  const dt = new Date();
  dt.setFullYear(y!, m! - 1, d!);
  dt.setHours(hh, mm, 0, 0);
  return dt.getTime();
}

describe('buildReminderPlan', () => {
  it('schedules a reminder at start − lead with the deterministic id', () => {
    const sets = [makeSet('a', '20:00')];
    const reminders = { a: 15 };
    const picks: Record<string, Priority> = { a: 'must' };
    const nowMs = localMs(10, 0); // well before the set

    const plan = buildReminderPlan({ reminders, picks, sets, days, nowMs });
    expect(plan).toHaveLength(1);
    expect(plan[0]!.identifier).toBe('festie-reminder-a');
    expect(plan[0]!.fireAtMs).toBe(localMs(20, 0) - 15 * 60_000);
    expect(plan[0]!.leadMinutes).toBe(15);
    expect(plan[0]!.startMs).toBe(localMs(20, 0));
  });

  it('drops reminders whose fire time is already past', () => {
    const sets = [makeSet('a', '20:00')];
    const reminders = { a: 15 };
    // now is after 19:45 (the fire time) — should be dropped.
    const nowMs = localMs(19, 50);
    const plan = buildReminderPlan({ reminders, picks: {}, sets, days, nowMs });
    expect(plan).toHaveLength(0);
  });

  it('skips TBA sets (no start time) and unknown setIds', () => {
    const sets = [makeSet('a', ''), makeSet('b', '21:00')];
    const reminders = { a: 10, missing: 10, b: 10 };
    const plan = buildReminderPlan({ reminders, picks: {}, sets, days, nowMs: localMs(8, 0) });
    expect(plan.map((e) => e.setId)).toEqual(['b']);
  });

  it('prioritizes must > want-to-see > maybe when capping', () => {
    // Three sets, all reminded; cap to 2 — must + want kept, maybe dropped.
    const sets = [makeSet('m', '22:00'), makeSet('w', '21:00'), makeSet('y', '20:00')];
    const reminders = { m: 10, w: 10, y: 10 };
    const picks: Record<string, Priority> = { m: 'must', w: 'want-to-see', y: 'maybe' };
    const plan = buildReminderPlan({ reminders, picks, sets, days, nowMs: localMs(8, 0), max: 2 });
    const ids = plan.map((e) => e.setId);
    expect(ids).toContain('m');
    expect(ids).toContain('w');
    expect(ids).not.toContain('y');
  });

  it('within the same priority, earlier fire times win', () => {
    const sets = [makeSet('late', '22:00'), makeSet('early', '20:00')];
    const reminders = { late: 10, early: 10 };
    const picks: Record<string, Priority> = { late: 'must', early: 'must' };
    const plan = buildReminderPlan({ reminders, picks, sets, days, nowMs: localMs(8, 0), max: 1 });
    expect(plan.map((e) => e.setId)).toEqual(['early']);
  });

  it('soonestReminders keeps the earliest fire times regardless of priority', () => {
    const sets = [makeSet('m', '22:00'), makeSet('y', '20:00'), makeSet('w', '21:00')];
    const reminders = { m: 10, y: 10, w: 10 };
    const picks: Record<string, Priority> = { m: 'must', w: 'want-to-see', y: 'maybe' };
    const upcoming = buildReminderPlan({ reminders, picks, sets, days, nowMs: localMs(8, 0), max: Infinity });
    expect(soonestReminders(upcoming, 2).map((e) => e.setId)).toEqual(['y', 'w']);
  });

  it('caps to the iOS limit by default', () => {
    expect(MAX_LOCAL_REMINDERS).toBe(64);
  });

  it('defaults the reminder lead to 30 minutes', () => {
    expect(DEFAULT_REMINDER_LEAD_MINUTES).toBe(30);
  });

  it('anchors fire times in the festival zone when timeZone is supplied', () => {
    // 20:00 UTC start − 30m lead = 19:30 UTC, regardless of the host's zone.
    const sets = [makeSet('a', '20:00')];
    const reminders = { a: DEFAULT_REMINDER_LEAD_MINUTES };
    const plan = buildReminderPlan({
      reminders,
      picks: { a: 'must' },
      sets,
      days,
      nowMs: Date.UTC(2026, 7, 15, 8, 0, 0),
      timeZone: 'UTC',
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]!.startMs).toBe(Date.UTC(2026, 7, 15, 20, 0, 0));
    expect(plan[0]!.fireAtMs).toBe(Date.UTC(2026, 7, 15, 19, 30, 0));
  });

  it('returns empty when reminders is null/undefined', () => {
    const sets = [makeSet('a', '20:00')];
    expect(buildReminderPlan({ reminders: null, picks: {}, sets, days })).toEqual([]);
    expect(buildReminderPlan({ reminders: undefined, picks: {}, sets, days })).toEqual([]);
  });

  it('ignores negative / non-finite lead minutes', () => {
    const sets = [makeSet('a', '20:00')];
    const reminders = { a: -5 } as Record<string, number>;
    expect(buildReminderPlan({ reminders, picks: {}, sets, days, nowMs: localMs(8, 0) })).toEqual([]);
  });
});

describe('reminderCanFire', () => {
  const start = Date.UTC(2026, 7, 15, 20, 0);
  const MIN = 60_000;

  it('needs a fire time later than now, on the same boundary as the plan', () => {
    const sets = [makeSet('a', '20:00')];
    for (const [nowMs, fires] of [
      [start - 30 * MIN - 1, true],
      [start - 30 * MIN, false],
      [start - 20 * MIN, false],
    ] as const) {
      expect(reminderCanFire(start, 30, nowMs)).toBe(fires);
      const plan = buildReminderPlan({ reminders: { a: 30 }, picks: {}, sets, days, nowMs, timeZone: 'UTC' });
      expect(plan).toHaveLength(fires ? 1 : 0);
    }
  });

  it('counts a set after midnight from the next calendar date, in the festival zone', () => {
    // 00:30 on the 15 August line-up is 04:30 UTC on 16 August in New York.
    const startMs = getSetTimeBounds(makeSet('late', '00:30'), days, 'America/New_York')?.startMs;
    expect(reminderCanFire(startMs, 60, Date.UTC(2026, 7, 16, 3, 29))).toBe(true);
    expect(reminderCanFire(startMs, 60, Date.UTC(2026, 7, 16, 3, 30))).toBe(false);
    expect(reminderCanFire(startMs, 15, Date.UTC(2026, 7, 16, 3, 30))).toBe(true);
  });

  it('does not rule out a reminder while the start is unknown', () => {
    expect(reminderCanFire(undefined, 60, start)).toBe(true);
  });
});

describe('diffReminderPlan', () => {
  it('cancels festie reminders no longer in the plan, keeps foreign ids', () => {
    const sets = [makeSet('a', '20:00')];
    const plan = buildReminderPlan({ reminders: { a: 10 }, picks: {}, sets, days, nowMs: localMs(8, 0) });
    const scheduled = ['festie-reminder-a', 'festie-reminder-old', 'some-other-app-notif'];

    const { toSchedule, toCancel } = diffReminderPlan(plan, scheduled);
    expect(toSchedule).toBe(plan);
    expect(toCancel).toEqual(['festie-reminder-old']);
  });
});

describe('effectiveReminders', () => {
  const picks: Record<string, Priority> = { a: 'must', b: 'must', c: 'maybe' };

  it('adds the default lead for a must pick and ignores maybe picks', () => {
    expect(effectiveReminders({}, picks, 15)).toEqual({ a: 15, b: 15 });
  });

  it('keeps an explicit reminder', () => {
    expect(effectiveReminders({ a: 5 }, picks, 15)).toEqual({ a: 5, b: 15 });
  });

  it('applies a 0-minute lead', () => {
    expect(effectiveReminders({ c: 45 }, { a: 'must' }, 0)).toEqual({ c: 45, a: 0 });
  });

  it('returns an empty map with no reminders and no picks', () => {
    expect(effectiveReminders({}, {}, 30)).toEqual({});
  });

  it('is a no-op with a null lead', () => {
    const reminders = { c: 10 };
    expect(effectiveReminders(reminders, picks, null)).toBe(reminders);
    expect(effectiveReminders(undefined, picks, null)).toEqual({});
  });
});

describe('reminderLeadForSet', () => {
  const picks: Record<string, Priority> = { a: 'must', c: 'maybe' };

  it('reports the must default as a default', () => {
    expect(reminderLeadForSet('a', {}, picks, 15)).toEqual({ minutes: 15, isDefault: true });
  });

  it('prefers an explicit reminder', () => {
    expect(reminderLeadForSet('a', { a: 5 }, picks, 15)).toEqual({ minutes: 5, isDefault: false });
  });

  it('has no reminder for non-must picks or a null default', () => {
    expect(reminderLeadForSet('c', {}, picks, 15)).toEqual({ minutes: undefined, isDefault: false });
    expect(reminderLeadForSet('a', undefined, picks, null)).toEqual({ minutes: undefined, isDefault: false });
  });
});

describe('reminderIdentifier', () => {
  it('is deterministic', () => {
    expect(reminderIdentifier('xyz')).toBe('festie-reminder-xyz');
  });
});
