/**
 * Push fan-out latency (perf round 3): bounded parallel sends, batched unread counts, coalesced silent syncs,
 * and the reminder scheduler's archived-festival filter. No database: fake stores and fake providers with
 * timers, so a serial send shows up as a longer span and an unbounded one as a higher peak.
 */

import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import { createLimiter, settleWithLimit } from '../lib/concurrency';
import { createSendService } from '../lib/notifications/send';
import { createAnnouncer } from '../lib/announcements';
import { createSocketEmitter, SILENT_SYNC_COALESCE_MS } from '../lib/emitter';
import { deliverScheduleAlert } from '../lib/alert-hold';
import { createCrewNotifier } from '../lib/notifications/crew-notify';
import { createReminderScheduler } from '../lib/reminder-scheduler';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const quietLog = () => ({ debug() {}, info: mock.fn(), warn: mock.fn(), error() {} });

/** Tracks how many calls overlap, so a test can assert a cap or a real overlap. */
function tracker() {
  const state = { active: 0, peak: 0 };
  return {
    state,
    async run<T>(ms: number, value: T): Promise<T> {
      state.active += 1;
      state.peak = Math.max(state.peak, state.active);
      await sleep(ms);
      state.active -= 1;
      return value;
    },
  };
}

describe('lib/concurrency', () => {
  it('createLimiter never runs more than the limit at once and runs every task', async () => {
    const run = createLimiter(3);
    const t = tracker();
    const done = await Promise.all(Array.from({ length: 10 }, (_, i) => run(() => t.run(5, i))));
    assert.deepEqual(done, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.equal(t.state.peak, 3);
  });

  it('createLimiter frees the slot when a task throws', async () => {
    const run = createLimiter(1);
    await assert.rejects(run(async () => Promise.reject(new Error('boom'))), /boom/);
    assert.equal(await run(async () => 'next'), 'next');
  });

  it('settleWithLimit keeps input order and reports each failure', async () => {
    const results = await settleWithLimit([1, 2, 3, 4], 2, async (n) => {
      await sleep(5 - n);
      if (n === 3) throw new Error('three');
      return n * 10;
    });
    assert.deepEqual(
      results.map((r) => (r.status === 'fulfilled' ? r.value : (r.reason as Error).message)),
      [10, 20, 'three', 40],
    );
  });
});

// ---------------------------------------------------------------------------
// send service
// ---------------------------------------------------------------------------

const token = (id: string) => `${id}-`.padEnd(40, 'x');

function makeService({ users, providerMs = 20, incrementMany = true, insertMany = false }: { users: Record<string, string[]>; providerMs?: number; incrementMany?: boolean; insertMany?: boolean | 'fails' }) {
  const t = tracker();
  const logged: any[] = [];
  const observed: [{ type: string; provider: string }, number][] = [];
  const increments: string[][] = [];
  const insertManyCalls: any[][] = [];
  const singleIncrements: string[] = [];
  const unregistered: string[] = [];
  const queued: { userId: string; sendFn: () => Promise<unknown> }[] = [];
  const log = quietLog();
  const tokenRows = Object.entries(users).flatMap(([userId, platforms]) =>
    platforms.map((platform, i) => ({ userId, token: token(`${userId}-${platform}-${i}`), platform })),
  );
  const stores: any = {
    profiles: { userIdsByFestival: async () => Object.keys(users) },
    notificationPrefs: { get: async () => null, getMany: async (ids: string[]) => new Map(ids.map((id) => [id, null])) },
    deviceTokens: {
      listByUser: async (userId: string) => tokenRows.filter((r) => r.userId === userId),
      listByUsers: async (ids: string[]) => tokenRows.filter((r) => ids.includes(r.userId)),
      unregister: async (tok: string) => void unregistered.push(tok),
    },
    notificationCounts: {
      getByUser: async () => [],
      unreadTotals: async () => new Map(),
      increment: async (userId: string) => void singleIncrements.push(userId),
      ...(incrementMany ? { incrementMany: async (ids: string[]) => void increments.push(ids) } : {}),
    },
    notificationLog: {
      insert: async (row: any) => void logged.push(row),
      ...(insertMany
        ? {
            insertMany: async (rows: any[]) => {
              insertManyCalls.push(rows);
              if (insertMany === 'fails') throw new Error('bad row');
              logged.push(...rows);
            },
          }
        : {}),
    },
  };
  const messaging = {
    send: mock.fn(async (_message: any) => t.run(providerMs, 'id')),
    sendEach: mock.fn(async (batch: any[]) => t.run(providerMs, { responses: batch.map(() => ({ success: true })) })),
  };
  const apnsProvider = { send: mock.fn(async () => t.run(providerMs, { sent: true, stale: false })) };
  const webPush = { publicKey: 'x', send: mock.fn(async () => t.run(providerMs, { sent: true, stale: false })) };
  const svc = createSendService({
    stores,
    config: { PUBLIC_ORIGIN: 'https://festie.example', APNS_KEY_PATH: 'x', APNS_KEY_ID: 'x', APNS_TEAM_ID: 'x', APNS_BUNDLE_ID: 'x' } as any,
    log,
    messaging,
    retryQueue: { enqueue: (entry) => void queued.push(entry) },
    apnsProvider: apnsProvider as any,
    webPush: webPush as any,
    promMetrics: { pushSendHistogram: { observe: (labels: any, seconds: number) => void observed.push([labels, seconds]) } },
  });
  return { svc, t, stores, queued, logged, insertManyCalls, observed, increments, singleIncrements, unregistered, log, messaging, apnsProvider, webPush };
}

describe('send service: sendToOfflineUsers fan-out', () => {
  const users = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`u${i}`, [i % 2 ? 'ios' : 'web']]));
  const announce = { festivalId: 'f1', type: 'festival_announcement', title: 't', body: 'b', data: { festivalId: 'f1' } };

  it('sends iOS and web devices in parallel, capped below the DB pool', async () => {
    const { svc, t, apnsProvider, webPush, logged } = makeService({ users, providerMs: 15 });
    const started = Date.now();
    const result = await svc.sendToOfflineUsers(announce);
    const elapsed = Date.now() - started;
    assert.equal(result.sent, 60);
    assert.equal(apnsProvider.send.mock.callCount() + webPush.send.mock.callCount(), 60);
    assert.ok(t.state.peak > 1, `sends overlapped (peak ${t.state.peak})`);
    assert.ok(t.state.peak <= 16, `per-device sends stay under PG_POOL_MAX (peak ${t.state.peak})`);
    // 60 serial sends would take 900 ms; 16 wide takes four rounds.
    assert.ok(elapsed < 600, `took ${elapsed} ms`);
    assert.equal(logged.filter((r) => r.platform === 'ios' || r.platform === 'web').length, 60, 'one log row per device');
  });

  it('runs FCM sendEach beside the APNs sends, and batches the unread increment', async () => {
    const mixed = { a1: ['android'], a2: ['android'], i1: ['ios'], w1: ['web'] };
    const { svc, increments, singleIncrements, messaging, observed } = makeService({ users: mixed, providerMs: 30 });
    const started = Date.now();
    const result = await svc.sendToOfflineUsers(announce);
    assert.ok(Date.now() - started < 85, 'three providers ran side by side, not back to back');
    assert.equal(result.sent, 4);
    assert.equal(messaging.sendEach.mock.callCount(), 1);
    assert.equal(increments.length, 1, 'one batched statement');
    assert.deepEqual([...increments[0]!].sort(), ['a1', 'a2', 'i1', 'w1']);
    assert.deepEqual(singleIncrements, []);
    assert.deepEqual(
      [...new Set(observed.map(([labels]) => labels.provider))].sort(),
      ['apns', 'fcm', 'web'],
      'every provider records fp_push_send_seconds',
    );
    assert.ok(observed.every(([labels, seconds]) => labels.type === 'festival_announcement' && seconds >= 0));
  });

  it('falls back to one increment per user when the store has no incrementMany', async () => {
    const { svc, singleIncrements } = makeService({ users: { a1: ['android'], i1: ['ios'] }, incrementMany: false });
    await svc.sendToOfflineUsers(announce);
    assert.deepEqual(singleIncrements.sort(), ['a1', 'i1']);
  });

  it('writes the inbox rows in one statement and the per-device rows in a second', async () => {
    const { svc, insertManyCalls, logged } = makeService({ users, insertMany: true, providerMs: 1 });
    await svc.sendToOfflineUsers(announce);
    assert.equal(insertManyCalls.length, 2);
    const [inbox, devices] = insertManyCalls as [any[], any[]];
    assert.deepEqual(inbox.map((r) => r.userId), Object.keys(users), 'inbox rows keep batch order');
    assert.ok(inbox.every((r) => r.platform === 'inbox' && r.status === 'inbox' && r.type === 'festival_announcement'));
    assert.equal(devices.length, 60, 'one row per device');
    assert.ok(devices.every((r) => (r.platform === 'ios' || r.platform === 'web') && r.status === 'sent'));
    assert.equal(logged.length, 120);
  });

  it('retries the inbox rows one by one when the batch statement fails', async () => {
    const { svc, insertManyCalls, logged } = makeService({ users, insertMany: 'fails', providerMs: 1 });
    await svc.sendToOfflineUsers(announce);
    assert.equal(insertManyCalls.length, 2);
    assert.equal(logged.filter((r) => r.platform === 'inbox').length, 60, 'every inbox row still lands');
    assert.equal(logged.length, 120, 'and every device row');
  });

  const fcmRows = (logged: any[]) =>
    logged.filter((r) => r.platform === 'android').map((r) => [r.userId, r.status, r.errorMessage]);

  it('queues each Android failure that can pass and logs one row per Android device', async () => {
    const { svc, messaging, queued, logged } = makeService({
      users: { ok: ['android'], down: ['android'], slow: ['android'], gone: ['android'], bad: ['android'] },
      insertMany: true,
      providerMs: 1,
    });
    const codes = [null, 'messaging/server-unavailable', 'app/network-timeout', 'messaging/registration-token-not-registered', 'messaging/invalid-argument'];
    messaging.sendEach.mock.mockImplementation(async (batch: any[]) => ({
      responses: batch.map((_, i) => (codes[i] ? { success: false, error: { code: codes[i], message: `failed: ${codes[i]}` } } : { success: true })),
    }));
    assert.equal((await svc.sendToOfflineUsers(announce)).sent, 1);
    assert.deepEqual(queued.map((entry) => entry.userId), ['down', 'slow']);
    assert.deepEqual(fcmRows(logged), [
      ['ok', 'sent', null],
      ['down', 'failed', 'failed: messaging/server-unavailable'],
      ['slow', 'failed', 'failed: app/network-timeout'],
      ['gone', 'failed', 'failed: messaging/registration-token-not-registered'],
      ['bad', 'failed', 'failed: messaging/invalid-argument'],
    ]);
    await queued[0]!.sendFn();
    assert.deepEqual(
      messaging.send.mock.calls[0]!.arguments[0],
      messaging.sendEach.mock.calls[0]!.arguments[0][1],
      'the retry sends the same message to the same device',
    );
  });

  it('queues every Android device when the whole FCM batch throws', async () => {
    const { svc, messaging, queued, logged } = makeService({ users: { a1: ['android'], a2: ['android'] }, insertMany: true, providerMs: 1 });
    messaging.sendEach.mock.mockImplementation(async () => {
      throw new Error('socket hang up');
    });
    assert.equal((await svc.sendToOfflineUsers(announce)).sent, 0);
    assert.deepEqual(queued.map((entry) => entry.userId), ['a1', 'a2']);
    assert.deepEqual(fcmRows(logged), [['a1', 'failed', 'socket hang up'], ['a2', 'failed', 'socket hang up']]);
  });

  it('costs 7 store calls for 200 Android users, not 7 for each user', async () => {
    const audience = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`u${i}`, ['android']]));
    const { svc, stores } = makeService({ users: audience, insertMany: true, providerMs: 1 });
    stores.notificationLog.countRecentPushes = async () => new Map();
    let calls = 0;
    for (const store of Object.values<any>(stores)) {
      for (const [name, fn] of Object.entries<any>(store)) store[name] = (...args: any[]) => ((calls += 1), fn(...args));
    }
    const push = { festivalId: 'f1', type: 'lineup_drop', title: 't', body: 'b', data: { festivalId: 'f1' } };
    assert.equal((await svc.sendToOfflineUsers({ ...push, userIds: Object.keys(audience) })).sent, 200);
    assert.equal(calls, 7);
  });

  it('queues an iOS failure that can pass, as a single send does', async () => {
    const { svc, apnsProvider, queued } = makeService({ users: { i1: ['ios'], i2: ['ios'] }, providerMs: 1 });
    const results = [{ sent: false, stale: false, error: 'HTTP 503', retryable: true }, { sent: false, stale: true, error: 'Unregistered' }];
    apnsProvider.send.mock.mockImplementation(async () => results.shift() as any);
    await svc.sendToOfflineUsers(announce);
    assert.deepEqual(queued.map((entry) => entry.userId), ['i1']);
  });

  it('writes no inbox row when the token read fails, so a caller that dedups on the rows can send again', async () => {
    const { svc, stores, logged } = makeService({ users: { a1: ['android'] }, insertMany: true });
    stores.deviceTokens.listByUsers = async () => {
      throw new Error('db down');
    };
    await assert.rejects(svc.sendToOfflineUsers(announce), /db down/);
    await sleep(5);
    assert.deepEqual(logged, []);
  });

  it('logs the batch duration', async () => {
    const { svc, log } = makeService({ users: { a1: ['android'] }, providerMs: 5 });
    await svc.sendToOfflineUsers(announce);
    const entry = (log.info.mock.calls as any[]).find((c) => c.arguments[0] === 'sendToOfflineUsers: batch complete');
    assert.equal(typeof entry.arguments[1].durationMs, 'number');
    assert.equal(entry.arguments[1].sent, 1);
  });
});

describe('send service: one user, several devices', () => {
  it('sends the devices together, not one after another', async () => {
    const { svc, t } = makeService({ users: { u1: ['android', 'ios', 'web'] }, providerMs: 40 });
    const started = Date.now();
    const result = await svc.send({ userId: 'u1', type: 'crew_update', title: 't', body: 'b', data: { festivalId: 'f1' } });
    assert.equal(result.sent, 3);
    assert.equal(t.state.peak, 3);
    assert.ok(Date.now() - started < 110, 'about one provider round trip, not three');
  });

  it('keeps the on-device reminder skip and still sends the user\'s other devices', async () => {
    const apns = { send: mock.fn(async () => ({ sent: true, stale: false })) };
    const fcm = { send: mock.fn(async () => 'id'), sendEach: async () => ({ responses: [] }) };
    const tokens = [
      { token: token('ios'), platform: 'ios', localRemindersFestivalId: 'f1', localRemindersCoversUntil: null },
      { token: token('and'), platform: 'android' },
    ];
    const svc = createSendService({
      stores: {
        notificationPrefs: { get: async () => null },
        deviceTokens: { listByUser: async () => tokens, unregister: async () => {} },
        notificationLog: { insert: async () => {} },
      } as any,
      config: { PUBLIC_ORIGIN: 'https://festie.example', APNS_KEY_PATH: 'x', APNS_KEY_ID: 'x', APNS_TEAM_ID: 'x', APNS_BUNDLE_ID: 'x' } as any,
      log: quietLog(),
      messaging: fcm,
      retryQueue: { enqueue() {} },
      apnsProvider: apns as any,
    });
    const result = await svc.send({ userId: 'u1', type: 'set_reminder', title: 't', body: 'b', data: { festivalId: 'f1', fireAtMs: '1' } });
    assert.equal(result.sent, 1, 'the android device is sent');
    assert.equal(result.localCovered, 1, 'the covered ios device is skipped');
    assert.equal(apns.send.mock.callCount(), 0);
  });
});

describe('send service: sendSilentSync', () => {
  it('sends Android devices with one sendEach per 500 and keeps the payload', async () => {
    const users = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`u${i}`, ['android']]));
    const { svc, messaging } = makeService({ users, providerMs: 30 });
    const started = Date.now();
    const result = await svc.sendSilentSync({ festivalId: 'f1', syncType: 'festival' });
    assert.equal(result.sent, 200);
    assert.equal(messaging.sendEach.mock.callCount(), 1);
    assert.ok(Date.now() - started < 150, 'one round trip, not 200');
    const message = (messaging.sendEach.mock.calls as any[])[0].arguments[0][0];
    assert.deepEqual(Object.keys(message).sort(), ['android', 'apns', 'data', 'token']);
    assert.deepEqual(
      { ...message.data, timestamp: 'ts' },
      { type: 'silent_sync', syncType: 'festival', festivalId: 'f1', timestamp: 'ts' },
    );
    assert.deepEqual(message.android, { priority: 'high' });
  });

  it('sends iOS devices in parallel under the cap and unregisters dead Android tokens', async () => {
    const users: Record<string, string[]> = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`i${i}`, ['ios']]));
    users.dead = ['android'];
    const { svc, t, messaging, unregistered } = makeService({ users, providerMs: 10 });
    messaging.sendEach.mock.mockImplementation(async (batch: any[]) => ({
      responses: batch.map(() => ({ success: false, error: { code: 'messaging/registration-token-not-registered' } })),
    }));
    const result = await svc.sendSilentSync({ festivalId: 'f1', syncType: 'festival' });
    assert.equal(result.sent, 40);
    assert.ok(t.state.peak > 1 && t.state.peak <= 16, `peak ${t.state.peak}`);
    assert.equal(unregistered.length, 1);
  });
});

// ---------------------------------------------------------------------------
// announcements
// ---------------------------------------------------------------------------

describe('announcements: chunks in flight', () => {
  function build(sendToOfflineUsers: any, audience: string[]) {
    const stores = {
      announcements: {
        expireLate: async () => 0,
        claimDue: async () => [{ id: 'a1', festivalId: 'f1', screen: 'map', title: 't', body: 'b', push: true }],
        setRecipientCount: mock.fn(async () => {}),
      },
      festivals: { getById: async () => ({ publishedAt: 'x' }) },
      profiles: { userIdsByFestival: async () => audience },
    };
    const log = { warn: mock.fn() };
    return { stores, log, announcer: createAnnouncer({ stores, notificationService: { sendToOfflineUsers } as any, config: {}, log }) };
  }
  const audience = Array.from({ length: 1000 }, (_, i) => `u${i}`);

  it('keeps three 200-user chunks in flight and reaches every user once', async () => {
    const t = tracker();
    const seen: string[] = [];
    const { announcer, stores } = build(async (args: any) => {
      seen.push(...args.userIds);
      assert.ok(args.userIds.length <= 200);
      return t.run(10, { sent: args.userIds.length });
    }, audience);
    await announcer.deliverDue();
    assert.equal(t.state.peak, 3);
    assert.deepEqual(seen.sort(), [...audience].sort());
    assert.deepEqual((stores.announcements.setRecipientCount.mock.calls as any[])[0].arguments, ['a1', 1000]);
  });

  it('tries every chunk when one fails, logs it, and skips the recipient count', async () => {
    let calls = 0;
    const { announcer, stores, log } = build(async () => {
      calls += 1;
      if (calls === 2) throw new Error('chunk down');
      return { sent: 1 };
    }, audience);
    await announcer.deliverDue();
    assert.equal(calls, 5);
    assert.equal(stores.announcements.setRecipientCount.mock.callCount(), 0);
    assert.ok((log.warn.mock.calls as any[]).some((c) => c.arguments[0] === 'announcement delivery failed'));
  });
});

// ---------------------------------------------------------------------------
// emitter
// ---------------------------------------------------------------------------

function makeEmitter(notificationService: any, stores: any = {}) {
  const io = { emit() {}, to: () => ({ emit() {}, except() { return this; } }), in: () => ({ fetchSockets: async () => [] }) };
  const log = quietLog();
  const emitter = createSocketEmitter({
    io: io as any,
    log: log as any,
    notificationService,
    buildAvatarUrl: () => null,
    stores,
    config: { PUBLIC_ORIGIN: 'https://festie.example' } as any,
  });
  return { emitter, log };
}

describe('emitter: scheduleChanged fan-out', () => {
  const changes = [
    {
      kind: 'moved',
      setId: 's1',
      artist: 'Act',
      before: { dayKey: '2026-12-18', dayLabel: 'Fri', startTime: '21:00', endTime: '22:00', stageId: 'a', stageName: 'Main' },
      after: { dayKey: '2026-12-18', dayLabel: 'Fri', startTime: '22:00', endTime: '23:00', stageId: 'a', stageName: 'Main' },
    },
  ] as any;
  const pickers = Array.from({ length: 120 }, (_, i) => `u${i}`);

  it('sends every picker with a sliding window of up to 20 in flight', async () => {
    const t = tracker();
    const sent: string[] = [];
    const send = async (args: any) => {
      sent.push(args.userId);
      return t.run(10, { sent: 1 });
    };
    const { emitter } = makeEmitter({ isConfigured: true, send });
    const result = await emitter.scheduleChanged({ festival: { id: 'f1', name: 'Fest' }, changes, pickersBySet: new Map([['s1', pickers]]) });
    assert.deepEqual(result, { ok: true });
    assert.equal(new Set(sent).size, 120);
    assert.ok(t.state.peak > 15 && t.state.peak <= 20, `peak ${t.state.peak}`);
  });

  it('still drops muted users and reports ok:false when every push fails', async () => {
    const sent: string[] = [];
    const { emitter } = makeEmitter(
      { isConfigured: true, send: async (args: any) => (sent.push(args.userId), Promise.reject(new Error('down'))) },
      { topicSubscriptions: { getUnsubscribedUsers: async () => ['u0', 'u1'] } },
    );
    const result = await emitter.scheduleChanged({ festival: { id: 'f1', name: 'Fest' }, changes, pickersBySet: new Map([['s1', ['u0', 'u1', 'u2']]]) });
    assert.deepEqual(sent, ['u2']);
    assert.deepEqual(result, { ok: false });
  });
});

describe('emitter: festivalUpdated silent sync', () => {
  it('syncs at once, then sends one trailing sync for every edit inside the window', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const sendSilentSync = mock.fn(async (_a: any) => ({ sent: 0 }));
    const { emitter } = makeEmitter({ isConfigured: true, sendSilentSync });
    const edit = (id = 'f1') => emitter.festivalUpdated({ festival: { id } });

    edit();
    assert.equal(sendSilentSync.mock.callCount(), 1, 'the first edit syncs at once');
    assert.deepEqual((sendSilentSync.mock.calls as any[])[0].arguments[0], { festivalId: 'f1', syncType: 'festival' });
    edit();
    edit();
    edit('f2');
    assert.equal(sendSilentSync.mock.callCount(), 2, 'f2 has its own window; the repeat edits of f1 wait');
    t.mock.timers.tick(SILENT_SYNC_COALESCE_MS);
    await settle();
    assert.equal(sendSilentSync.mock.callCount(), 3, 'one trailing sync covers both repeat edits of f1');
    t.mock.timers.tick(SILENT_SYNC_COALESCE_MS);
    await settle();
    assert.equal(sendSilentSync.mock.callCount(), 3, 'no edit in the trailing window, so no further sync');
    edit();
    assert.equal(sendSilentSync.mock.callCount(), 4, 'a later edit syncs at once again');
    await emitter.flushAll();
  });
});

// ---------------------------------------------------------------------------
// alert-hold
// ---------------------------------------------------------------------------

describe('alert-hold: a platform admin save', () => {
  it('returns before the push fan-out ends and logs a fan-out that throws', async () => {
    let fanOutDone = false;
    const fanOut = sleep(60).then(() => {
      fanOutDone = true;
      throw new Error('push down');
    });
    const emitter = { scheduleChanged: mock.fn(() => fanOut) };
    const log = { warn: mock.fn() };
    const result = await deliverScheduleAlert({
      stores: {},
      emitter,
      festival: { id: 'f1', name: 'Fest' },
      alert: { changes: [], pickersBySet: new Map() } as any,
      organizer: false,
      log,
    });
    assert.deepEqual(result, { held: false, changes: 0, people: 0 });
    assert.equal(fanOutDone, false, 'the fan-out was still running');
    assert.equal(emitter.scheduleChanged.mock.callCount(), 1);
    await sleep(80);
    assert.deepEqual((log.warn.mock.calls as any[])[0].arguments, ['schedule alert failed', { festivalId: 'f1', error: 'push down' }]);
  });
});

// ---------------------------------------------------------------------------
// crew digest
// ---------------------------------------------------------------------------

describe('crew notifier: digest flush reads', () => {
  function build({ blockedIdsByBlockers = true, prefs = {} as Record<string, any>, prefsFail = false } = {}) {
    const members = Array.from({ length: 20 }, (_, i) => ({ userId: `u${i}` }));
    const calls = { getMany: 0, get: 0, blockedIdsByBlockers: 0, blockedIds: 0 };
    const blocks: Record<string, string[]> = { u5: ['u0'] };
    const send = mock.fn(async (_a: any) => ({ sent: 1 }));
    const stores: any = {
      crews: { getById: async () => ({ id: 'c1', name: 'Crew' }), getMembers: async () => members },
      notificationPrefs: {
        get: async (id: string) => (calls.get++, prefs[id] ?? null),
        getMany: async (ids: string[]) => {
          calls.getMany++;
          if (prefsFail) throw new Error('prefs down');
          return new Map(ids.map((id) => [id, prefs[id] ?? null]));
        },
      },
      moderation: {
        blockedIds: async (id: string) => (calls.blockedIds++, blocks[id] ?? []),
        ...(blockedIdsByBlockers
          ? { blockedIdsByBlockers: async (ids: string[]) => (calls.blockedIdsByBlockers++, new Map(ids.map((id) => [id, new Set(blocks[id] ?? [])]))) }
          : {}),
      },
    };
    const notifier = createCrewNotifier({ stores, notificationService: { send }, log: { warn() {} }, config: { PUBLIC_ORIGIN: 'https://festie.example' } });
    return { notifier, send, calls };
  }
  const queueItems = (notifier: any) => {
    for (const k of [0, 1, 2]) notifier.queue({ crewId: 'c1', actorId: 'u0', kind: 'poll', text: `p${k}` });
  };

  it('reads blocks and prefs once for the whole crew, and still drops a blocked actor', async () => {
    const { notifier, send, calls } = build({ prefs: { u7: { crewUpdates: 0 } } });
    queueItems(notifier);
    await notifier.flushAll();
    assert.deepEqual(calls, { getMany: 1, get: 0, blockedIdsByBlockers: 1, blockedIds: 0 });
    const recipients = (send.mock.calls as any[]).map((c) => c.arguments[0].userId);
    assert.ok(!recipients.includes('u0'), 'the actor gets nothing');
    assert.ok(!recipients.includes('u5'), 'u5 blocked the actor');
    assert.ok(!recipients.includes('u7'), 'u7 turned crew updates off');
    assert.equal(recipients.length, 17, 'a member with no prefs row is allowed');
    assert.equal((send.mock.calls as any[])[0].arguments[0].body, 'p0 · p1 · +1 more');
  });

  it('falls back to per-member reads for a store without the batched methods', async () => {
    const { notifier, send, calls } = build({ blockedIdsByBlockers: false });
    queueItems(notifier);
    await notifier.flushAll();
    assert.equal(calls.blockedIds, 20);
    assert.ok(!(send.mock.calls as any[]).some((c) => c.arguments[0].userId === 'u5'));
  });

  it('reads prefs once for an instant meeting-point push, in member order', async () => {
    const { notifier, send, calls } = build({ prefs: { u3: { crewMeetingPoints: 0 } } });
    await notifier.now({
      crewId: 'c1',
      actorId: 'u0',
      kind: 'meeting-point',
      key: 'mp:1',
      text: 'Maya set a meeting point: Gate',
      userIds: ['u4', 'u3', 'u2', 'u0'],
    });
    assert.equal(calls.getMany, 1);
    assert.equal(calls.get, 0);
    assert.deepEqual((send.mock.calls as any[]).map((c) => c.arguments[0].userId), ['u2', 'u4']);
  });

  it('still sends an instant meeting-point push when the prefs read fails', async () => {
    const { notifier, send } = build({ prefsFail: true });
    await notifier.now({ crewId: 'c1', actorId: 'u0', kind: 'meeting-point', key: 'mp:2', text: 'Maya set a meeting point: Gate', userIds: ['u4', 'u2', 'u0'] });
    assert.deepEqual((send.mock.calls as any[]).map((c) => c.arguments[0].userId), ['u2', 'u4']);
  });
});

// ---------------------------------------------------------------------------
// reminder scheduler
// ---------------------------------------------------------------------------

describe('reminder scheduler: festival query', () => {
  it('skips archived festivals in the SQL', async () => {
    const queries: string[] = [];
    const scheduler = createReminderScheduler({
      pool: { query: async (sql: string) => (queries.push(sql), { rows: [] }) },
      stores: { notificationPrefs: { get: async () => null } },
      notificationService: { send: async () => ({ sent: 0 }) },
      log: quietLog(),
      config: { REMINDER_TICK_INTERVAL_MS: 15_000, REMINDER_FIRE_WINDOW_MS: 20_000, REMINDER_DEDUP_TTL_MS: 3_600_000, PUBLIC_ORIGIN: 'https://x' },
    });
    await scheduler.tick();
    assert.match(queries[0]!, /FROM festivals WHERE deleted_at IS NULL AND archived_at IS NULL/);
  });
});
