import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { createReminderScheduler } from '../lib/reminder-scheduler.js';

function makeDeps(overrides: any = {}) {
  return {
    pool: {
      query: mock.fn(async () => ({ rows: [] })),
      ...overrides.pool,
    },
    notificationService: {
      send: mock.fn(async () => ({ sent: 1 })),
      ...overrides.notificationService,
    },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    config: {
      REMINDER_TICK_INTERVAL_MS: 60_000,
      REMINDER_FIRE_WINDOW_MS: 65_000,
      REMINDER_DEDUP_TTL_MS: 7_200_000,
    },
    ...overrides,
  };
}

describe('reminder-scheduler: createReminderScheduler', () => {
  it('returns start, stop, tick, _timer functions', () => {
    const scheduler = createReminderScheduler(makeDeps());
    assert.equal(typeof scheduler.start, 'function');
    assert.equal(typeof scheduler.stop, 'function');
    assert.equal(typeof scheduler.tick, 'function');
    assert.equal(typeof scheduler._timer, 'function');
  });

  it('start and stop do not throw', () => {
    const scheduler = createReminderScheduler(makeDeps());
    assert.doesNotThrow(() => scheduler.start());
    assert.doesNotThrow(() => scheduler.stop());
  });

  it('tick queries for active festivals', async () => {
    const queryFn = mock.fn(async () => ({ rows: [] }));
    const scheduler = createReminderScheduler(makeDeps({ pool: { query: queryFn } }));
    await scheduler.tick();
    assert.ok(queryFn.mock.calls.length >= 1);
  });

  it('tick handles empty festivals gracefully', async () => {
    const scheduler = createReminderScheduler(makeDeps());
    await assert.doesNotReject(() => scheduler.tick());
  });

  it('tick handles query errors gracefully', async () => {
    const queryFn = mock.fn(async () => { throw new Error('db error'); });
    const scheduler = createReminderScheduler(makeDeps({ pool: { query: queryFn } }));
    // Should not throw -- catches internally
    await assert.doesNotReject(() => scheduler.tick());
  });

  it('timer is null before start', () => {
    const scheduler = createReminderScheduler(makeDeps());
    assert.equal(scheduler._timer(), null);
  });

  it('timer is set after start and cleared after stop', () => {
    const scheduler = createReminderScheduler(makeDeps());
    scheduler.start();
    assert.ok(scheduler._timer() !== null);
    scheduler.stop();
    assert.equal(scheduler._timer(), null);
  });

  it('start is idempotent', () => {
    const scheduler = createReminderScheduler(makeDeps());
    scheduler.start();
    const timer1 = scheduler._timer();
    scheduler.start(); // second call should not create a new timer
    assert.equal(scheduler._timer(), timer1);
    scheduler.stop();
  });
});

describe('reminder-scheduler: processProfileReminders (via tick)', () => {
  it('fires notification for a reminder within the fire window', async () => {
    const now = Date.now();
    const setStartMs = now + 15 * 60000 + 60000; // 16 min from now (fireAt ≈ now+60s, within 65s window even with HH:MM truncation)

    const notifyFn = mock.fn(async () => ({ sent: 1 }));

    // computeSetStartMs parses `${date}T${HH:MM}:00` as LOCAL time.
    // Use local date and local hours/minutes consistently so the computed
    // timestamp matches the expected setStartMs (within 1 minute due to
    // HH:MM truncation).
    // A start before 06:00 belongs to the previous logical day, so date the day row
    // on that day; otherwise the scheduler rolls the start 24 hours forward.
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const localDateStr = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const localHours = startClock.getHours();
    const localMinutes = startClock.getMinutes();

    // Build a festival query chain
    const callIndex = 0;
    const queryFn = mock.fn(async (sql: string, params: any) => {
      if (sql.includes('festivals')) {
        return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      }
      if (sql.includes('festival_days')) {
        return { rows: [{ day_index: 0, label: 'Day 1', date: localDateStr }] };
      }
      if (sql.includes('festival_stages')) {
        return { rows: [{ id: 'stage-1', name: 'Main Stage' }] };
      }
      if (sql.includes('festival_sets')) {
        const startTime = `${String(localHours).padStart(2, '0')}:${String(localMinutes).padStart(2, '0')}`;
        return {
          rows: [{
            id: 'set-1', day_index: 0, artist: 'DJ Alpha',
            artists: null, stage_id: 'stage-1',
            startTime, endTime: '23:00',
          }],
        };
      }
      if (sql.includes('festival_profiles')) {
        return {
          rows: [{
            id: 'fp-1',
            userId: 'user-1',
            remindersJson: JSON.stringify({ 'set-1': 15 }),
            picksJson: '{}',
          }],
        };
      }
      return { rows: [] };
    });

    const deps = makeDeps({
      pool: { query: queryFn },
      notificationService: { send: notifyFn },
    });

    const scheduler = createReminderScheduler(deps);
    await scheduler.tick();

    // The notification should have been called for the reminder
    assert.ok(notifyFn.mock.calls.length >= 1, 'notify should be called for the upcoming set');
    const call = (notifyFn.mock.calls as any[])[0]!.arguments[0];
    assert.equal(call!.userId, 'user-1');
    assert.equal(call!.type, 'set_reminder');
    assert.ok(call!.title.includes('DJ Alpha'));
    assert.ok(call!.title.includes('15'));
  });

  it('treats a device-covered reminder as delivered and does not retry', async () => {
    const now = Date.now();
    const setStartMs = now + 15 * 60000 + 60000; // 16 min from now (fireAt ≈ now+60s, within 65s window even with HH:MM truncation)

    const notifyFn = mock.fn(async () => ({ sent: 0, localCovered: 1 }));

    // computeSetStartMs parses `${date}T${HH:MM}:00` as LOCAL time.
    // Use local date and local hours/minutes consistently so the computed
    // timestamp matches the expected setStartMs (within 1 minute due to
    // HH:MM truncation).
    // A start before 06:00 belongs to the previous logical day, so date the day row
    // on that day; otherwise the scheduler rolls the start 24 hours forward.
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const localDateStr = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const localHours = startClock.getHours();
    const localMinutes = startClock.getMinutes();

    // Build a festival query chain
    const callIndex = 0;
    const queryFn = mock.fn(async (sql: string, params: any) => {
      if (sql.includes('festivals')) {
        return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      }
      if (sql.includes('festival_days')) {
        return { rows: [{ day_index: 0, label: 'Day 1', date: localDateStr }] };
      }
      if (sql.includes('festival_stages')) {
        return { rows: [{ id: 'stage-1', name: 'Main Stage' }] };
      }
      if (sql.includes('festival_sets')) {
        const startTime = `${String(localHours).padStart(2, '0')}:${String(localMinutes).padStart(2, '0')}`;
        return {
          rows: [{
            id: 'set-1', day_index: 0, artist: 'DJ Alpha',
            artists: null, stage_id: 'stage-1',
            startTime, endTime: '23:00',
          }],
        };
      }
      if (sql.includes('festival_profiles')) {
        return {
          rows: [{
            id: 'fp-1',
            userId: 'user-1',
            remindersJson: JSON.stringify({ 'set-1': 15 }),
            picksJson: '{}',
          }],
        };
      }
      return { rows: [] };
    });

    const deps = makeDeps({
      pool: { query: queryFn },
      notificationService: { send: notifyFn },
    });

    const scheduler = createReminderScheduler(deps);
    await scheduler.tick();
    await scheduler.tick();
    assert.equal(notifyFn.mock.calls.length, 1, 'second tick must not notify again');
  });

  it('treats a no_tokens reminder as delivered (the inbox row is written) and does not retry', async () => {
    const now = Date.now();
    const setStartMs = now + 15 * 60000 + 60000; // 16 min from now (fireAt ≈ now+60s, within 65s window even with HH:MM truncation)

    const notifyFn = mock.fn(async () => ({ sent: 0, reason: 'no_tokens' }));

    // computeSetStartMs parses `${date}T${HH:MM}:00` as LOCAL time.
    // Use local date and local hours/minutes consistently so the computed
    // timestamp matches the expected setStartMs (within 1 minute due to
    // HH:MM truncation).
    // A start before 06:00 belongs to the previous logical day, so date the day row
    // on that day; otherwise the scheduler rolls the start 24 hours forward.
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const localDateStr = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const localHours = startClock.getHours();
    const localMinutes = startClock.getMinutes();

    // Build a festival query chain
    const callIndex = 0;
    const queryFn = mock.fn(async (sql: string, params: any) => {
      if (sql.includes('festivals')) {
        return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      }
      if (sql.includes('festival_days')) {
        return { rows: [{ day_index: 0, label: 'Day 1', date: localDateStr }] };
      }
      if (sql.includes('festival_stages')) {
        return { rows: [{ id: 'stage-1', name: 'Main Stage' }] };
      }
      if (sql.includes('festival_sets')) {
        const startTime = `${String(localHours).padStart(2, '0')}:${String(localMinutes).padStart(2, '0')}`;
        return {
          rows: [{
            id: 'set-1', day_index: 0, artist: 'DJ Alpha',
            artists: null, stage_id: 'stage-1',
            startTime, endTime: '23:00',
          }],
        };
      }
      if (sql.includes('festival_profiles')) {
        return {
          rows: [{
            id: 'fp-1',
            userId: 'user-1',
            remindersJson: JSON.stringify({ 'set-1': 15 }),
            picksJson: '{}',
          }],
        };
      }
      return { rows: [] };
    });

    const deps = makeDeps({
      pool: { query: queryFn },
      notificationService: { send: notifyFn },
    });

    const scheduler = createReminderScheduler(deps);
    await scheduler.tick();
    await scheduler.tick();
    assert.equal(notifyFn.mock.calls.length, 1, 'second tick must not notify again');
  });

  it('skips reminders outside the fire window', async () => {
    const now = Date.now();
    const setStartMs = now + 2 * 60 * 60000; // 2 hours from now

    const notifyFn = mock.fn(async () => ({ sent: 1 }));

    const queryFn = mock.fn(async (sql: string) => {
      if (sql.includes('festivals')) {
        return { rows: [{ id: 'fest-1', name: 'Test' }] };
      }
      if (sql.includes('festival_days')) {
        const dateStr = new Date(setStartMs).toISOString().slice(0, 10);
        return { rows: [{ day_index: 0, label: 'Day 1', date: dateStr }] };
      }
      if (sql.includes('festival_stages')) {
        return { rows: [{ id: 's1', name: 'Stage' }] };
      }
      if (sql.includes('festival_sets')) {
        const hours = new Date(setStartMs).getHours();
        const minutes = new Date(setStartMs).getMinutes();
        return {
          rows: [{
            id: 'set-1', day_index: 0, artist: 'Artist',
            artists: null, stage_id: 's1',
            startTime: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
            endTime: '23:00',
          }],
        };
      }
      if (sql.includes('festival_profiles')) {
        return {
          rows: [{
            id: 'fp-1', userId: 'u1',
            remindersJson: JSON.stringify({ 'set-1': 15 }),
            picksJson: '{}',
          }],
        };
      }
      return { rows: [] };
    });

    const deps = makeDeps({
      pool: { query: queryFn },
      notificationService: { send: notifyFn },
    });
    const scheduler = createReminderScheduler(deps);
    await scheduler.tick();

    // Should NOT fire -- set is 2 hours away, reminder is 15 min before
    assert.equal(notifyFn.mock.calls.length, 0);
  });

  it('handles invalid JSON in remindersJson', async () => {
    const notifyFn = mock.fn(async () => ({ sent: 1 }));
    const logWarnFn = mock.fn();

    const queryFn = mock.fn(async (sql: string) => {
      if (sql.includes('festivals')) return { rows: [{ id: 'f1', name: 'F' }] };
      if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'D1', date: '2026-06-01' }] };
      if (sql.includes('festival_stages')) return { rows: [{ id: 's1', name: 'S' }] };
      if (sql.includes('festival_sets')) {
        return { rows: [{ id: 'set-1', day_index: 0, artist: 'A', artists: null, stage_id: 's1', startTime: '12:00', endTime: '13:00' }] };
      }
      if (sql.includes('festival_profiles')) {
        return {
          rows: [{ id: 'fp-1', userId: 'u1', remindersJson: '{invalid json', picksJson: '{}' }],
        };
      }
      return { rows: [] };
    });

    const deps = makeDeps({
      pool: { query: queryFn },
      notificationService: { send: notifyFn },
      log: { info() {}, warn: logWarnFn, error() {}, debug() {} },
    });
    const scheduler = createReminderScheduler(deps);
    await scheduler.tick();

    // Should not crash and not send notifications
    assert.equal(notifyFn.mock.calls.length, 0);
  });

  it('does not dedupe or mark delivered when notify resolves sent:0', async () => {
    const now = Date.now();
    const setStartMs = now + 15 * 60000 + 60000; // 16 min from now (fireAt ≈ now+60s, within 65s window)

    const notifyFn = mock.fn(async () => ({ sent: 0, localCovered: 0, staleRemoved: 0 }));

    // A start before 06:00 belongs to the previous logical day, so date the day row
    // on that day; otherwise the scheduler rolls the start 24 hours forward.
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const localDateStr = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const localHours = startClock.getHours();
    const localMinutes = startClock.getMinutes();

    const queryFn = mock.fn(async (sql: string) => {
      if (sql.includes('festivals')) {
        return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      }
      if (sql.includes('festival_days')) {
        return { rows: [{ day_index: 0, label: 'Day 1', date: localDateStr }] };
      }
      if (sql.includes('festival_stages')) {
        return { rows: [{ id: 'stage-1', name: 'Main Stage' }] };
      }
      if (sql.includes('festival_sets')) {
        const startTime = `${String(localHours).padStart(2, '0')}:${String(localMinutes).padStart(2, '0')}`;
        return {
          rows: [{
            id: 'set-1', day_index: 0, artist: 'DJ Alpha',
            artists: null, stage_id: 'stage-1',
            startTime, endTime: '23:00',
          }],
        };
      }
      if (sql.includes('festival_profiles')) {
        return {
          rows: [{
            id: 'fp-1',
            userId: 'user-1',
            remindersJson: JSON.stringify({ 'set-1': 15 }),
            picksJson: '{}',
          }],
        };
      }
      return { rows: [] };
    });

    const deps = makeDeps({
      pool: { query: queryFn },
      notificationService: { send: notifyFn },
    });

    const scheduler = createReminderScheduler(deps);
    await scheduler.tick();
    await scheduler.tick();

    assert.equal(notifyFn.mock.calls.length, 2, 'a zero-sent notify() must not be treated as delivered/deduped');
  });

  describe('dedup survives a restart', () => {
    function setup(logQuery: () => Promise<any>) {
      const setStartMs = Date.now() + 16 * 60000;
      const startClock = new Date(setStartMs);
      const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
      const dateStr = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
      const startTime = `${String(startClock.getHours()).padStart(2, '0')}:${String(startClock.getMinutes()).padStart(2, '0')}`;
      const queryFn = mock.fn(async (sql: string) => {
        if (sql.includes('notification_log')) return logQuery();
        if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'Day 1', date: dateStr }] };
        if (sql.includes('festival_stages')) return { rows: [] };
        if (sql.includes('festival_sets')) {
          return { rows: [{ id: 'set-1', day_index: 0, artist: 'DJ Alpha', artists: null, stage_id: null, startTime, endTime: '23:59' }] };
        }
        if (sql.includes('festival_profiles')) {
          return { rows: [{ id: 'fp-1', userId: 'user-1', remindersJson: JSON.stringify({ 'set-1': 15 }), picksJson: '{}' }] };
        }
        if (sql.includes('festivals')) return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
        return { rows: [] };
      });
      const notifyFn = mock.fn(async () => ({ sent: 1 }));
      const scheduler = createReminderScheduler(
        makeDeps({ pool: { query: queryFn }, notificationService: { send: notifyFn } }),
      );
      return { scheduler, notifyFn };
    }

    it('does not re-send a reminder already logged by a previous process', async () => {
      const { scheduler, notifyFn } = setup(async () => ({
        rows: [{ userId: 'user-1', setId: 'set-1', firedAt: new Date() }],
      }));
      await scheduler.tick();
      assert.equal(notifyFn.mock.calls.length, 0);
    });

    it('sends nothing while the log read fails, then sends once it recovers', async () => {
      let fail = true;
      const { scheduler, notifyFn } = setup(async () => {
        if (fail) throw new Error('db down');
        return { rows: [] };
      });
      await scheduler.tick();
      assert.equal(notifyFn.mock.calls.length, 0);
      fail = false;
      await scheduler.tick();
      assert.equal(notifyFn.mock.calls.length, 1);
    });

    it('sends a reminder that fell due during the restart once, unless the previous process logged it', async () => {
      const boot = Math.ceil(Date.now() / 60_000) * 60_000;
      for (const [loggedRows, expected] of [
        [[], 1],
        [[{ userId: 'user-1', setId: 'set-1', fireAtMs: String(boot + 60_000), firedAt: new Date(boot) }], 0],
      ] as const) {
        mock.timers.enable({ apis: ['Date'], now: boot });
        try {
          const { scheduler, notifyFn } = setup(async () => ({ rows: loggedRows })); // due at boot + 60 s
          for (const firstTicks of [65_000, 80_000]) {
            mock.timers.setTime(boot + firstTicks);
            await scheduler.tick();
          }
          assert.equal(notifyFn.mock.calls.length, expected);
        } finally {
          mock.timers.reset();
        }
      }
    });
  });

  describe('set_reminders opt-out', () => {
    // Reminders are due when the set starts 16 minutes from now (see the first test in this file).
    function setup(setReminders: number | null, notifyResult: any = { sent: 1 }) {
      const setStartMs = Date.now() + 16 * 60000;
      const startClock = new Date(setStartMs);
      const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
      const dateStr = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
      const startTime = `${String(startClock.getHours()).padStart(2, '0')}:${String(startClock.getMinutes()).padStart(2, '0')}`;
      const queryFn = mock.fn(async (sql: string) => {
        if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'D1', date: dateStr }] };
        if (sql.includes('festival_stages')) return { rows: [{ id: 's1', name: 'S' }] };
        if (sql.includes('festival_sets')) {
          return { rows: [{ id: 'set-1', day_index: 0, artist: 'A', artists: null, stage_id: 's1', startTime, endTime: '23:00' }] };
        }
        if (sql.includes('festival_profiles')) {
          return { rows: [{ id: 'fp-1', userId: 'u1', remindersJson: JSON.stringify({ 'set-1': 15 }), picksJson: '{}', setReminders }] };
        }
        if (sql.includes('festivals')) return { rows: [{ id: 'f1', name: 'F' }] };
        return { rows: [] };
      });
      const notifyFn = mock.fn(async () => notifyResult);
      const warn = mock.fn();
      const scheduler = createReminderScheduler(
        makeDeps({
          pool: { query: queryFn },
          notificationService: { send: notifyFn },
          log: { info() {}, warn, error() {}, debug() {} },
        }),
      );
      return { scheduler, notifyFn, warn, queryFn };
    }

    it('skips profiles with set_reminders 0 and logs no warning', async () => {
      const { scheduler, notifyFn, warn, queryFn } = setup(0, { sent: 0, reason: 'user_disabled' });
      await scheduler.tick();
      await scheduler.tick();
      assert.equal(notifyFn.mock.calls.length, 0);
      assert.equal(warn.mock.calls.length, 0);
      // The fake pool ignores the SQL, so pin that the query returns the column the skip reads.
      const profileSql = (queryFn.mock.calls as any[]).map((c) => c.arguments[0]).find((s) => s.includes('festival_profiles'));
      assert.match(profileSql, /np\.set_reminders AS "setReminders"/);
    });

    it('sends for set_reminders 1 and for a user with no preference row', async () => {
      for (const setReminders of [1, null]) {
        const { scheduler, notifyFn } = setup(setReminders);
        await scheduler.tick();
        assert.equal(notifyFn.mock.calls.length, 1, `set_reminders ${setReminders}`);
      }
    });
  });

  it('does not load the lineup of a festival with no reminder profiles', async () => {
    const queries: string[] = [];
    const query = async (sql: string) => {
      queries.push(sql);
      return { rows: sql.includes('FROM festivals') ? [{ id: 'f1', name: 'F' }] : [] };
    };
    await createReminderScheduler(makeDeps({ pool: { query } })).tick();
    assert.ok(queries.some((q) => q.includes('festival_profiles')), 'the profiles query ran');
    assert.deepEqual(queries.filter((q) => /festival_(days|stages|sets)/.test(q)), []);
  });
});

describe('reminder-scheduler: after-midnight sets', () => {
  // 00:30 on day 0 (2026-09-04, New York EDT = UTC-4) is 2026-09-05T04:30Z.
  async function runCase(stageRows: any[], startTimes: string[] = ['00:30']) {
    const startMs = Date.parse('2026-09-05T04:30:00Z');
    const mockNow = mock.method(Date, 'now', () => startMs - 15 * 60_000);
    const notifyFn = mock.fn(async () => ({ sent: 1 }));
    const queryFn = mock.fn(async (sql: string) => {
      if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'Fri', date: '2026-09-04' }] };
      if (sql.includes('festival_stages')) return { rows: stageRows };
      if (sql.includes('festival_sets')) {
        return { rows: startTimes.map((startTime, i) => ({ id: `set-${i + 1}`, day_index: 0, artist: 'Night Owl', artists: null, stage_id: 'stage-1', startTime, endTime: '02:00' })) };
      }
      if (sql.includes('festival_profiles')) {
        const reminders = Object.fromEntries(startTimes.map((_, i) => [`set-${i + 1}`, 15]));
        return { rows: [{ id: 'fp-1', userId: 'user-1', remindersJson: JSON.stringify(reminders), picksJson: '{}' }] };
      }
      if (sql.includes('festivals')) return { rows: [{ id: 'fest-1', name: 'Test Fest', timeZone: 'America/New_York' }] };
      return { rows: [] };
    });
    try {
      const scheduler = createReminderScheduler(
        makeDeps({ pool: { query: queryFn }, notificationService: { send: notifyFn } }),
      );
      await scheduler.tick();
    } finally {
      mockNow.mock.restore();
    }
    return notifyFn.mock.calls as any[];
  }

  it('fires on the next calendar day with a stage in the body', async () => {
    const calls = await runCase([{ id: 'stage-1', name: 'Sahara' }]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.arguments[0].body, '12:30 AM at Sahara');
  });

  it('says "Starts at" and never invents a stage when there is none', async () => {
    const calls = await runCase([]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.arguments[0].body, 'Starts at 12:30 AM');
  });

  it('skips a malformed start time without blocking the other sets', async () => {
    // ':30' reads as 00:30 here; 'ab:cd' is not a time.
    const calls = await runCase([], ['ab:cd', ':30', '00:30']);
    assert.equal(calls.length, 2);
  });
});

describe('reminder-scheduler: must-see reminders and set links', () => {
  async function runTick(profileRow: any) {
    const setStartMs = Date.now() + 16 * 60_000;
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const dateStr = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const startTime = `${String(startClock.getHours()).padStart(2, '0')}:${String(startClock.getMinutes()).padStart(2, '0')}`;
    const queryFn = mock.fn(async (sql: string) => {
      if (sql.includes('FROM festivals')) return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'Day 1', date: dateStr }] };
      if (sql.includes('festival_stages')) return { rows: [{ id: 'stage-1', name: 'Main Stage' }] };
      if (sql.includes('festival_sets')) {
        return { rows: [{ id: 'set-1', day_index: 0, artist: 'DJ Alpha', artists: null, stage_id: 'stage-1', startTime, endTime: '23:00' }] };
      }
      if (sql.includes('festival_profiles')) return { rows: [profileRow].flat() };
      return { rows: [] };
    });
    const notifyFn = mock.fn(async () => ({ sent: 1 }));
    const deps = makeDeps({ pool: { query: queryFn }, notificationService: { send: notifyFn } });
    deps.config.PUBLIC_ORIGIN = 'https://example.test/';
    await createReminderScheduler(deps).tick();
    return (notifyFn.mock.calls as any[]).map((c) => c.arguments[0]);
  }

  it('fires a default-lead reminder for a must pick with no explicit reminder', async () => {
    const calls = await runTick({ id: 'fp-1', userId: 'u1', remindersJson: {}, mustSeeLead: 15, mustSetIds: ['set-1'] });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].title.includes('15 min'));
  });

  it('lets an explicit reminder win over the must-see default', async () => {
    const calls = await runTick({ id: 'fp-1', userId: 'u1', remindersJson: { 'set-1': 5 }, mustSeeLead: 15, mustSetIds: ['set-1'] });
    assert.equal(calls.length, 0, '5-minute lead is not due yet; the 15-minute default must not fire');
  });

  it('skips a profile with malformed mustSetIds and still serves later profiles', async () => {
    // One bad row per send worker, so a rejection would leave no worker to reach the good profile.
    const bad = Array.from({ length: 10 }, (_, i) => ({ id: `fp-bad-${i}`, userId: `bad-${i}`, remindersJson: {}, mustSeeLead: 15, mustSetIds: '{not json' }));
    const calls = await runTick([
      ...bad,
      { id: 'fp-ok', userId: 'u2', remindersJson: {}, mustSeeLead: 15, mustSetIds: ['set-1'] },
    ]);
    assert.deepEqual(calls.map((c) => c.userId), ['u2']);
  });

  it('sends a deepLink on the public origin set route', async () => {
    const calls = await runTick({ id: 'fp-1', userId: 'u1', remindersJson: { 'set-1': 15 }, mustSeeLead: null, mustSetIds: [] });
    assert.equal(calls[0].data.deepLink, 'https://example.test/set/set-1');
  });
});

describe('reminder-scheduler: overlapping ticks', () => {
  it('skips a tick while the previous one is still running, so a due reminder is sent once', async () => {
    const now = Date.now();
    const setStartMs = now + 16 * 60000;
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const date = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const startTime = `${String(startClock.getHours()).padStart(2, '0')}:${String(startClock.getMinutes()).padStart(2, '0')}`;
    const queryFn = mock.fn(async (sql: string) => {
      if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'Day 1', date }] };
      if (sql.includes('festival_stages')) return { rows: [] };
      if (sql.includes('festival_sets')) {
        return { rows: [{ id: 'set-1', day_index: 0, artist: 'DJ Alpha', artists: null, stage_id: null, startTime }] };
      }
      if (sql.includes('festival_profiles')) {
        return { rows: [{ id: 'fp-1', userId: 'user-1', remindersJson: { 'set-1': 15 }, picksJson: '{}' }] };
      }
      if (sql.includes('festivals')) return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      return { rows: [] };
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let entered!: () => void;
    const notifyEntered = new Promise<void>((resolve) => { entered = resolve; });
    const notifyFn = mock.fn(async () => { entered(); await gate; return { sent: 1 }; });
    const warn = mock.fn();
    const scheduler = createReminderScheduler(makeDeps({
      pool: { query: queryFn },
      notificationService: { send: notifyFn },
      log: { info() {}, warn, error() {}, debug() {} },
    }));

    const first = scheduler.tick();
    await notifyEntered;
    await scheduler.tick();
    release();
    await first;

    assert.equal(notifyFn.mock.calls.length, 1);
    const skips = (warn.mock.calls as any[]).filter((c) => c.arguments[0] === 'reminder tick skipped: previous tick still running');
    assert.equal(skips.length, 1);

    // The guard is released afterwards: the next tick runs (the dedup cache then holds the send).
    await scheduler.tick();
    assert.equal((warn.mock.calls as any[]).length, 1);
    assert.ok(queryFn.mock.calls.length > 5);
  });
});

describe('reminder-scheduler: bounded parallel sends', () => {
  it('sends to several profiles concurrently, capped at 20 in flight', async () => {
    const now = Date.now();
    const setStartMs = now + 16 * 60000;
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const date = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const startTime = `${String(startClock.getHours()).padStart(2, '0')}:${String(startClock.getMinutes()).padStart(2, '0')}`;
    const profiles = Array.from({ length: 25 }, (_, i) => ({ id: `fp-${i}`, userId: `user-${i}`, remindersJson: { 'set-1': 15 }, picksJson: '{}' }));
    const queryFn = async (sql: string) => {
      if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'Day 1', date }] };
      if (sql.includes('festival_stages')) return { rows: [] };
      if (sql.includes('festival_sets')) return { rows: [{ id: 'set-1', day_index: 0, artist: 'DJ Alpha', artists: null, stage_id: null, startTime }] };
      if (sql.includes('festival_profiles')) return { rows: profiles };
      if (sql.includes('festivals')) return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      return { rows: [] };
    };
    let inFlight = 0;
    let peak = 0;
    const notifyFn = mock.fn(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return { sent: 1 };
    });
    const scheduler = createReminderScheduler(makeDeps({ pool: { query: queryFn }, notificationService: { send: notifyFn } }));
    await scheduler.tick();
    assert.equal(notifyFn.mock.calls.length, 25);
    assert.ok(peak > 1 && peak <= 20, `peak in flight was ${peak}`);
  });
});

describe('reminder-scheduler: quiet hours', () => {
  function setup(setReminders: number, notifyResult: any) {
    const setStartMs = Date.now() + 16 * 60000;
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const dateStr = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const startTime = `${String(startClock.getHours()).padStart(2, '0')}:${String(startClock.getMinutes()).padStart(2, '0')}`;
    const queryFn = mock.fn(async (sql: string) => {
      if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'Day 1', date: dateStr }] };
      if (sql.includes('festival_stages')) return { rows: [] };
      if (sql.includes('festival_sets')) {
        return { rows: [{ id: 'set-1', day_index: 0, artist: 'DJ Alpha', artists: null, stage_id: null, startTime, endTime: '23:59' }] };
      }
      if (sql.includes('festival_profiles')) {
        return { rows: [{ id: 'fp-1', userId: 'user-1', remindersJson: JSON.stringify({ 'set-1': 15 }), picksJson: '{}', setReminders }] };
      }
      if (sql.includes('festivals')) return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      return { rows: [] };
    });
    const notifyFn = mock.fn(async () => notifyResult);
    const scheduler = createReminderScheduler(
      makeDeps({ pool: { query: queryFn }, notificationService: { send: notifyFn } }),
    );
    return { scheduler, notifyFn };
  }

  it('hands a reminder due in quiet hours to notify() so send() writes the held inbox row', async () => {
    const { scheduler, notifyFn } = setup(1, { sent: 0, reason: 'dnd_active' });
    await scheduler.tick();
    assert.equal(notifyFn.mock.calls.length, 1);
  });

  it('writes the quiet-hours inbox row once: a later tick does not notify again', async () => {
    const { scheduler, notifyFn } = setup(1, { sent: 0, reason: 'dnd_active' });
    await scheduler.tick();
    await scheduler.tick();
    assert.equal(notifyFn.mock.calls.length, 1);
  });

  it('still honours the setReminders opt-out during quiet hours', async () => {
    const { scheduler, notifyFn } = setup(0, { sent: 0, reason: 'dnd_active' });
    await scheduler.tick();
    assert.equal(notifyFn.mock.calls.length, 0);
  });
});

describe('reminder-scheduler: catch-up after a failed tick', () => {
  it('fires a reminder that fell inside a failed tick once, and only once', async () => {
    // fireAt is minute-aligned: start = X + 15 min lead. Ticks run at X-90s, X-30s (fails), X+30s, X+90s.
    const fireAt = Math.ceil(Date.now() / 60_000) * 60_000;
    const setStartMs = fireAt + 15 * 60_000;
    const startClock = new Date(setStartMs);
    const setDate = new Date(startClock.getHours() < 6 ? setStartMs - 86_400_000 : setStartMs);
    const date = `${setDate.getFullYear()}-${String(setDate.getMonth() + 1).padStart(2, '0')}-${String(setDate.getDate()).padStart(2, '0')}`;
    const startTime = `${String(startClock.getHours()).padStart(2, '0')}:${String(startClock.getMinutes()).padStart(2, '0')}`;
    let poolDown = false;
    const queryFn = mock.fn(async (sql: string) => {
      if (poolDown) throw new Error('timeout exceeded when trying to connect');
      if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'Day 1', date }] };
      if (sql.includes('festival_stages')) return { rows: [] };
      if (sql.includes('festival_sets')) {
        return { rows: [{ id: 'set-1', day_index: 0, artist: 'DJ Alpha', artists: null, stage_id: null, startTime }] };
      }
      if (sql.includes('festival_profiles')) {
        return { rows: [{ id: 'fp-1', userId: 'user-1', remindersJson: { 'set-1': 15 }, picksJson: '{}' }] };
      }
      if (sql.includes('FROM festivals')) return { rows: [{ id: 'fest-1', name: 'Test Fest' }] };
      return { rows: [] };
    });
    const notifyFn = mock.fn(async () => ({ sent: 1 }));
    const scheduler = createReminderScheduler(makeDeps({
      pool: { query: queryFn },
      notificationService: { send: notifyFn },
    }));

    mock.timers.enable({ apis: ['Date'], now: fireAt - 90_000 });
    try {
      await scheduler.tick();
      assert.equal(notifyFn.mock.calls.length, 0);

      poolDown = true;
      mock.timers.setTime(fireAt - 30_000);
      await scheduler.tick();
      assert.equal(notifyFn.mock.calls.length, 0);

      poolDown = false;
      mock.timers.setTime(fireAt + 30_000); // fireAt is already past: only the catch-up window reaches it
      await scheduler.tick();
      assert.equal(notifyFn.mock.calls.length, 1);

      mock.timers.setTime(fireAt + 90_000);
      await scheduler.tick();
      assert.equal(notifyFn.mock.calls.length, 1);
    } finally {
      mock.timers.reset();
    }
  });
});

describe('reminder-scheduler: tick failure log level', () => {
  function setup(err: any) {
    let failure: any = err;
    const warn = mock.fn();
    const error = mock.fn();
    const scheduler = createReminderScheduler(makeDeps({
      pool: {
        query: mock.fn(async () => {
          if (failure) throw failure;
          return { rows: [] };
        }),
      },
      log: { info() {}, warn, error, debug() {} },
    }));
    return { scheduler, warn, error, fix: () => { failure = null; }, fail: (e: any) => { failure = e; } };
  }
  const connectTimeout = () => new Error('timeout exceeded when trying to connect');

  it('warns on an isolated connect timeout and errors on the 3rd consecutive one', async () => {
    const { scheduler, warn, error } = setup(connectTimeout());
    await scheduler.tick();
    assert.equal(warn.mock.calls.length, 1);
    assert.equal(error.mock.calls.length, 0);
    await scheduler.tick();
    assert.equal(warn.mock.calls.length, 2);
    assert.equal(error.mock.calls.length, 0);
    await scheduler.tick();
    assert.equal(error.mock.calls.length, 1);
    assert.equal((error.mock.calls[0] as any).arguments[0], 'reminder scheduler tick failed');
  });

  it('resets the count after a successful tick', async () => {
    const { scheduler, warn, error, fix, fail } = setup(connectTimeout());
    await scheduler.tick();
    await scheduler.tick();
    fix();
    await scheduler.tick();
    fail(connectTimeout());
    await scheduler.tick();
    await scheduler.tick();
    assert.equal(error.mock.calls.length, 0);
    assert.equal(warn.mock.calls.length, 4);
  });

  it('treats ECONNREFUSED and ECONNRESET as transient', async () => {
    for (const code of ['ECONNREFUSED', 'ECONNRESET']) {
      const { scheduler, warn, error } = setup(Object.assign(new Error('connect failed'), { code }));
      await scheduler.tick();
      assert.equal(warn.mock.calls.length, 1, code);
      assert.equal(error.mock.calls.length, 0, code);
    }
  });

  it('logs any other error at error immediately', async () => {
    const { scheduler, warn, error } = setup(new Error('relation does not exist'));
    await scheduler.tick();
    assert.equal(error.mock.calls.length, 1);
    assert.equal(warn.mock.calls.length, 0);
  });
});

describe('reminder-scheduler: a set that moves after its reminder fired', () => {
  const at = (hhmm: string) => Date.parse(`2027-06-05T${hhmm}:00Z`);

  // One user, one set with a 30 minute reminder, in UTC. Set lineup.startTime to move the set.
  function setup(loggedReminders: any[] = []) {
    const lineup = { startTime: '20:00' };
    const queryFn = mock.fn(async (sql: string) => {
      if (sql.includes('notification_log')) return { rows: loggedReminders };
      if (sql.includes('festival_days')) return { rows: [{ day_index: 0, label: 'Day 1', date: '2027-06-05' }] };
      if (sql.includes('festival_sets')) {
        return { rows: [{ id: 'set-1', day_index: 0, artist: 'DJ Alpha', artists: null, stage_id: null, startTime: lineup.startTime }] };
      }
      if (sql.includes('festival_profiles')) return { rows: [{ id: 'fp-1', userId: 'user-1', remindersJson: { 'set-1': 30 } }] };
      if (sql.includes('FROM festivals')) return { rows: [{ id: 'fest-1', name: 'Test Fest', timeZone: 'UTC' }] };
      return { rows: [] };
    });
    const notifyFn = mock.fn(async () => ({ sent: 1 }));
    const scheduler = createReminderScheduler(makeDeps({ pool: { query: queryFn }, notificationService: { send: notifyFn } }));
    const sentAfterTick = async (hhmm: string) => {
      mock.timers.setTime(at(hhmm));
      await scheduler.tick();
      return notifyFn.mock.calls.length;
    };
    return { lineup, sentAfterTick };
  }

  beforeEach(() => mock.timers.enable({ apis: ['Date'], now: at('19:00') }));
  afterEach(() => mock.timers.reset());

  it('reminds again, once, for the new time', async () => {
    const { lineup, sentAfterTick } = setup();
    assert.equal(await sentAfterTick('19:30'), 1);
    lineup.startTime = '21:00';
    assert.equal(await sentAfterTick('20:30'), 2);
    assert.equal(await sentAfterTick('20:30'), 2);
  });

  it('stays silent when the set shifts by a few minutes', async () => {
    const { lineup, sentAfterTick } = setup();
    assert.equal(await sentAfterTick('19:30'), 1);
    lineup.startTime = '20:05';
    assert.equal(await sentAfterTick('19:35'), 1);
  });

  it('after a restart, skips the logged fire time and reminds for a moved one', async () => {
    // data_json->>'fireAtMs' comes back as text.
    const { lineup, sentAfterTick } = setup([
      { userId: 'user-1', setId: 'set-1', fireAtMs: String(at('19:30')), firedAt: new Date(at('19:30')) },
    ]);
    assert.equal(await sentAfterTick('19:30'), 0);
    lineup.startTime = '21:00';
    assert.equal(await sentAfterTick('20:30'), 1);
  });
});
