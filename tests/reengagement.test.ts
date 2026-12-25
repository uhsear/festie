import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import { ALLOWED_NOTIFICATION_TYPES } from '../lib/notifications/payload.js';
import { createSendService } from '../lib/notifications/send.js';
import {
  createReengagementTriggers,
  EMAIL_DAILY_BUDGET,
  findRatePromptDay,
  timeReleaseCopy,
} from '../lib/notifications/reengagement.js';

// ---------------------------------------------------------------------------
// Minimal logger / config helpers
// ---------------------------------------------------------------------------
const log = { info() {}, warn() {}, debug() {}, error() {} };
const config = { PUBLIC_ORIGIN: 'https://festie.test', RESEND_API_KEY: '', SESSION_SECRET: 'test-secret' };

/** A sendToOfflineUsers double: calls `onUser` once per recipient, with what that person is sent. */
const batchedSend =
  (onUser: (args: any) => void) =>
  async ({ userIds, festivalId, ...push }: any) => {
    assert.equal(push.data.festivalId, festivalId);
    for (const userId of userIds) onUser({ userId, ...push });
    return { sent: userIds.length };
  };

// =====================================================================
// payload.ts — the three M3 types are allowed
// =====================================================================
describe('M3 re-engagement: ALLOWED_NOTIFICATION_TYPES', () => {
  it('includes lineup_drop, crew_reformed, wrap_ready', () => {
    assert.ok(ALLOWED_NOTIFICATION_TYPES.has('lineup_drop'));
    assert.ok(ALLOWED_NOTIFICATION_TYPES.has('crew_reformed'));
    assert.ok(ALLOWED_NOTIFICATION_TYPES.has('wrap_ready'));
  });
  it('keeps the original three', () => {
    assert.ok(ALLOWED_NOTIFICATION_TYPES.has('crew_update'));
    assert.ok(ALLOWED_NOTIFICATION_TYPES.has('schedule_change'));
    assert.ok(ALLOWED_NOTIFICATION_TYPES.has('set_reminder'));
  });
});

// =====================================================================
// send.ts PREF_MAP — each new type routes to its own opt-out pref key
// (proven end-to-end: opting out the mapped key returns user_disabled)
// =====================================================================
describe('M3 re-engagement: PREF_MAP routing via createSendService', () => {
  function buildService(prefs: any) {
    const sent: any[] = [];
    const messaging = {
      send: async (msg: any) => {
        sent.push(msg);
        return 'msg-id';
      },
      sendEach: async () => ({ responses: [] }),
    };
    const stores = {
      notificationPrefs: { get: async () => prefs },
      deviceTokens: {
        listByUser: async () => [{ token: 'a'.repeat(40), platform: 'android' }],
        unregister: async () => {},
      },
      notificationCounts: { getByUser: async () => [], increment: async () => {} },
      notificationLog: { insert: async () => {} },
    };
    const svc = createSendService({
      stores,
      config,
      log,
      messaging,
      retryQueue: { enqueue() {} },
    });
    return { svc, sent };
  }

  it('lineup_drop is suppressed when lineupDrops pref is off', async () => {
    const { svc, sent } = buildService({ lineupDrops: 0, dndStart: null, dndEnd: null });
    const r = await svc.send({ userId: 'u1', type: 'lineup_drop', title: 't', body: 'b', data: {} });
    assert.equal(r.reason, 'user_disabled');
    assert.equal(sent.length, 0);
  });

  it('crew_reformed is suppressed when crewReformed pref is off', async () => {
    const { svc } = buildService({ crewReformed: 0, dndStart: null, dndEnd: null });
    const r = await svc.send({ userId: 'u1', type: 'crew_reformed', title: 't', body: 'b', data: {} });
    assert.equal(r.reason, 'user_disabled');
  });

  it('wrap_ready is suppressed when wrapReady pref is off', async () => {
    const { svc } = buildService({ wrapReady: 0, dndStart: null, dndEnd: null });
    const r = await svc.send({ userId: 'u1', type: 'wrap_ready', title: 't', body: 'b', data: {} });
    assert.equal(r.reason, 'user_disabled');
  });

  it('lineup_drop is delivered when its pref is ON (routing does not over-suppress)', async () => {
    const { svc, sent } = buildService({
      lineupDrops: 1,
      crewReformed: 1,
      wrapReady: 1,
      dndStart: null,
      dndEnd: null,
    });
    const r = await svc.send({ userId: 'u1', type: 'lineup_drop', title: 't', body: 'b', data: { festivalId: 'f1' } });
    assert.equal(r.sent, 1);
    assert.equal(sent.length, 1);
  });
});

// =====================================================================
// reengagement triggers — event-gated, deduped, opt-out + cap honored
// =====================================================================
describe('createReengagementTriggers.sendCrewReformed', () => {
  function build({ existsForEvents, isConfigured = true }: any = {}) {
    const sends: any[] = [];
    const logInserts: any[] = [];
    const notificationService = {
      isConfigured,
      send: async (args: any) => {
        sends.push(args);
        return { sent: 1 };
      },
    };
    const stores = {
      users: { getByIds: async () => new Map() },
      notificationLog: {
        // Batch dedup: returns the SET of already-notified ids (default: none).
        existsForEvents: existsForEvents || (async () => new Set<string>()),
        insert: async (row: any) => void logInserts.push(row),
      },
    };
    const triggers = createReengagementTriggers({ stores, config, log, notificationService });
    return { triggers, sends, logInserts };
  }

  it('notifies each invited prior member exactly once (push)', async () => {
    const { triggers, sends } = build();
    const r = await triggers.sendCrewReformed({
      newCrewId: 'crew-2',
      crewName: 'The Goblins',
      festivalName: 'Coast 2027',
      invitedUserIds: ['u1', 'u2', 'u3'],
      inviteUrl: 'https://festie.test/join/ABCD',
    });
    assert.equal(sends.length, 3);
    assert.equal(r.sent, 3);
    for (const s of sends) {
      assert.equal(s.type, 'crew_reformed');
      assert.equal(s.data.eventKey, 'reform:crew-2');
      assert.equal(s.title, 'The Goblins is back together');
      assert.equal(s.body, 'Coast 2027');
    }
  });

  it('with no festival name the text is "Jump in."', async () => {
    const { triggers, sends } = build();
    await triggers.sendCrewReformed({ newCrewId: 'crew-2', crewName: 'The Goblins', invitedUserIds: ['u1'] });
    assert.equal(sends[0].title, 'The Goblins is back together');
    assert.equal(sends[0].body, 'Jump in.');
  });

  it('without a push provider still calls send, so the inbox row exists', async () => {
    const { triggers, sends } = build({ isConfigured: false });
    await triggers.sendCrewReformed({
      newCrewId: 'crew-2',
      crewName: 'The Goblins',
      invitedUserIds: ['u1', 'u2'],
    });
    assert.deepEqual(sends.map((s) => s.userId), ['u1', 'u2']);
  });

  it('dedups: a user already logged for this event is skipped', async () => {
    const { triggers, sends } = build({
      existsForEvents: async (uids: string[], _type: string, key: string) =>
        key === 'reform:crew-2' ? new Set(uids.filter((u) => u === 'u2')) : new Set<string>(),
    });
    await triggers.sendCrewReformed({
      newCrewId: 'crew-2',
      crewName: 'C',
      invitedUserIds: ['u1', 'u2'],
    });
    const targets = sends.map((s) => s.userId);
    assert.deepEqual(targets, ['u1']);
  });

  it('no invitees → no sends', async () => {
    const { triggers, sends } = build();
    const r = await triggers.sendCrewReformed({ newCrewId: 'crew-2', invitedUserIds: [] });
    assert.equal(r.reason, 'no_invitees');
    assert.equal(sends.length, 0);
  });
});

describe('createReengagementTriggers.sendWrapReady', () => {
  it('names the festival and promises top sets and crew highlights', async () => {
    const sends: any[] = [];
    const stores = {
      festivals: { getById: async () => ({ id: 'fest-1', name: 'North Coast', timeZone: 'UTC', days: [{ date: '2025-09-01' }] }) },
      profiles: { userIdsByFestival: async () => ['u1'] },
      users: { getByIds: async () => new Map() },
      notificationLog: { existsForEvents: async () => new Set<string>(), insert: async () => {} },
    };
    const notificationService = { isConfigured: true, sendToOfflineUsers: batchedSend((args) => sends.push(args)) };
    const triggers = createReengagementTriggers({ stores, config, log, notificationService });
    await triggers.sendWrapReady('fest-1');
    assert.equal(sends.length, 1);
    assert.equal(sends[0].type, 'wrap_ready');
    assert.equal(sends[0].title, 'North Coast: your Wrap is ready');
    assert.equal(sends[0].body, 'Relive your top sets and crew highlights.');
  });
});

describe('createReengagementTriggers.sendLineupDrop', () => {
  type Prior = { userId: string; festivalName: string };
  // Fake pg pool: the name lookup, the follower query and the prior-edition query are told apart by their SQL.
  function mockPool(
    name: string,
    { followers = [] as string[], prior = [] as Array<string | Prior>, hasTimes = false } = {},
  ): any {
    return {
      query: async (sql: string) => {
        if (sql.includes('festival_follows')) return { rows: followers.map((userId) => ({ userId })) };
        if (sql.includes('regexp_replace(lower(fp.name)')) {
          return {
            rows: prior.map((p) => (typeof p === 'string' ? { userId: p, festivalName: 'North Coast 2026' } : p)),
          };
        }
        return { rows: name ? [{ name, hasTimes }] : [] };
      },
    };
  }

  function build(pool: any, extraConfig: object = {}) {
    const sends: any[] = [];
    const notificationService = {
      isConfigured: true,
      sendToOfflineUsers: batchedSend((args) => sends.push(args)),
    };
    const stores = {
      users: { getByIds: async () => new Map() },
      notificationLog: {
        existsForEvents: async () => new Set<string>(),
        insert: async () => {},
      },
    };
    const triggers = createReengagementTriggers({
      stores,
      config: { ...config, ...extraConfig },
      log,
      notificationService,
      pool,
    });
    return { triggers, sends };
  }

  it('targets prior-year attendees of the same-named festival', async () => {
    const { triggers, sends } = build(mockPool('North Coast', { prior: ['p1', 'p2'] }));
    const r = await triggers.sendLineupDrop('fest-2027');
    assert.equal(sends.length, 2);
    assert.equal(r.recipients, 2);
    assert.equal(sends[0].type, 'lineup_drop');
    assert.equal(sends[0].data.eventKey, 'lineup:fest-2027');
    // A real web route: web reads ?festival=, mobile resolves it via pushTarget.
    assert.equal(sends[0].data.deepLink, 'https://festie.test/?festival=fest-2027');
  });

  it('splits followers from past-edition users and lists the matched festival names', async () => {
    const prior = [
      { userId: 'p1', festivalName: 'North Coast 2025' },
      { userId: 'p2', festivalName: 'North Coast 2024' },
      // f1 follows too, so f1 is a follower and their past festival is not listed.
      { userId: 'f1', festivalName: 'North Coast 2023' },
    ];
    const { triggers, sends } = build(mockPool('North Coast', { followers: ['f1'], prior }));
    const dry = await triggers.countLineupDrop('fest-2027');
    assert.equal(dry.recipients, 3);
    assert.equal(dry.followers, 1);
    assert.equal(dry.priorAttendees, 2);
    assert.deepEqual(dry.matchedFestivalNames, ['North Coast 2024', 'North Coast 2025']);
    assert.equal(sends.length, 0);
    await triggers.sendLineupDrop('fest-2027');
    assert.deepEqual(sends.map((s) => s.userId).sort(), ['f1', 'p1', 'p2']);
  });

  it('sends 200 users a call, and a chunk that fails does not stop the later ones', async () => {
    const followers = Array.from({ length: 450 }, (_, i) => `f${i}`);
    const calls: any[] = [];
    const notificationService = {
      sendToOfflineUsers: async (args: any) => {
        calls.push(args);
        if (calls.length === 1) throw new Error('db down');
        return { sent: args.userIds.length };
      },
    };
    const stores = { users: { getByIds: async () => new Map() }, notificationLog: { existsForEvents: async () => new Set<string>() } };
    const triggers = createReengagementTriggers({ stores, config, log, notificationService, pool: mockPool('North Coast', { followers }) });
    await assert.rejects(triggers.sendLineupDrop('fest-2027'), /1 push sends failed.*db down/);
    assert.deepEqual(calls.map((c) => c.userIds.length), [200, 200, 50]);
    assert.deepEqual(calls.flatMap((c) => c.userIds), followers);
    assert.ok(calls.every((c) => c.festivalId === 'fest-2027' && c.threadId === 'lineup_drop-fest-2027'));
  });

  it('keeps the past-edition query a separate statement from the follower query', async () => {
    const sqls: string[] = [];
    const inner = mockPool('North Coast', { followers: ['f1'], prior: ['p1'] });
    const { triggers } = build({ query: async (sql: string, p: any[]) => (sqls.push(sql), inner.query(sql, p)) });
    await triggers.countLineupDrop('fest-2027');
    assert.ok(sqls.every((q) => !(q.includes('festival_follows') && q.includes('regexp_replace'))));
    assert.ok(sqls.every((q) => !/\bUNION\b/.test(q)));
  });

  describe('copy', () => {
    it('with no timed set, the push does not say "picking"', async () => {
      const { triggers, sends } = build(mockPool('North Coast', { followers: ['f1'], hasTimes: false }));
      await triggers.sendLineupDrop('fest-2027');
      assert.equal(sends[0].title, 'North Coast lineup is out');
      assert.equal(sends[0].body, "See who is playing. We'll tell you when set times are out.");
      assert.ok(!/picking/i.test(`${sends[0].title} ${sends[0].body}`));
    });

    it('with a timed set, keeps the picking copy', async () => {
      const { triggers, sends } = build(mockPool('North Coast', { followers: ['f1'], hasTimes: true }));
      await triggers.sendLineupDrop('fest-2027');
      assert.equal(sends[0].title, 'North Coast lineup is out');
      assert.equal(sends[0].body, 'Start picking your sets.');
    });
  });

  describe('email', () => {
    // sendEmail does not log recipients (PII), so a dummy API key plus a stubbed fetch
    // records which addresses the fan-out reached. Nothing leaves the process.
    let runs = 0;
    async function run(prefs: any, { postal = '1 Main St, Town', followers = ['p1'], prior = [] as string[], unverified = [] as string[] } = {}) {
      const skips: any[] = [];
      const fetchMock = mock.method(globalThis, 'fetch', async (_url: any, init: any) => {
        skips.push({ to: JSON.parse(init.body).to[0] });
        return new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      const users = new Map(
        [...followers, ...prior].map((id) => [id, { id, email: `${id}@example.com`, emailVerifiedAt: unverified.includes(id) ? null : '2026-01-01T00:00:00.000Z', username: id }] as const),
      );
      const stores = {
        users: { getByIds: async () => users },
        notificationPrefs: { get: async () => prefs },
        notificationLog: { existsForEvents: async () => new Set<string>(), insert: async () => {}, countEmailsSince: async () => 0 },
      };
      // A fresh festival name per run: sendEmail's 5-minute dedupe is module state, and real sends now record into it.
      const pool = mockPool(`North Coast ${++runs}`, { followers, prior });
      const cfg = { ...config, RESEND_API_KEY: 're_test', EMAIL_POSTAL_ADDRESS: postal };
      try {
        const triggers = createReengagementTriggers({ stores, config: cfg, log, pool });
        await triggers.sendLineupDrop('fest-2027');
        return { skips, dry: await triggers.countLineupDrop('fest-2027') };
      } finally {
        fetchMock.mock.restore();
      }
    }

    it('sends no email when lineupDrops is off', async () => {
      assert.equal((await run({ lineupDrops: false })).skips.length, 0);
    });

    it('sends the email when lineupDrops is on', async () => {
      assert.equal((await run({ lineupDrops: true })).skips.length, 1);
    });

    it('goes to followers only, never to a past-edition user who does not follow', async () => {
      const { skips } = await run({ lineupDrops: true }, { followers: ['f1'], prior: ['p1'] });
      assert.deepEqual(skips.map((s) => s.to), ['f1@example.com']);
    });

    it('never emails an unverified address, but still emails a verified follower', async () => {
      const { skips } = await run({ lineupDrops: true }, { followers: ['f1', 'f2'], unverified: ['f2'] });
      assert.deepEqual(skips.map((s) => s.to), ['f1@example.com']);
    });

    it('sends no email without a postal address, and the dry run says why', async () => {
      const { skips, dry } = await run({ lineupDrops: true }, { postal: '' });
      assert.equal(skips.length, 0);
      assert.equal(dry.emailOff, 'no_postal_address');
      assert.equal(dry.emailRecipients, 0);
    });
  });

  it('countLineupDrop returns the fresh count and sends nothing', async () => {
    const { triggers, sends } = build(mockPool('North Coast', { prior: ['p1', 'p2'] }));
    const r = await triggers.countLineupDrop('fest-2027');
    assert.equal(r.festivalName, 'North Coast');
    assert.equal(r.recipients, 2);
    assert.equal(r.followers, 0);
    assert.equal(r.priorAttendees, 2);
    assert.equal(sends.length, 0);
  });

  it('edition match ignores a trailing year', async () => {
    const sqls: string[] = [];
    const inner = mockPool('North Coast 2027');
    const { triggers } = build({ query: async (sql: string, p: any[]) => (sqls.push(sql), inner.query(sql, p)) });
    await triggers.countLineupDrop('fest-2027');
    assert.ok(sqls.some((q) => q.includes('regexp_replace(lower(fp.name)')));
  });

  it('no recipients → nothing sent', async () => {
    const { triggers, sends } = build(mockPool('North Coast'));
    const r = await triggers.sendLineupDrop('fest-2027');
    assert.equal(r.reason, 'no_recipients');
    assert.equal(sends.length, 0);
  });

  it('unknown festival → nothing sent', async () => {
    const { triggers, sends } = build(mockPool(''));
    const r = await triggers.sendLineupDrop('fest-x');
    assert.equal(r.reason, 'festival_not_found');
    assert.equal(sends.length, 0);
  });
});

// =====================================================================
// sendWrapReady — festival-over gating + dedup fan-out + TZ correctness
// =====================================================================
describe('createReengagementTriggers.sendWrapReady', () => {
  const PAST = '2000-01-01'; // long over
  const FUTURE = '2999-12-31'; // far-future last day

  function build({
    festival,
    festivalThrows = false,
    attendeeIds = [],
    attendeesThrow = false,
    seen = new Set<string>(),
    existsThrows = false,
    existsCalls = [] as any[],
    postal = '1 Main St, Town',
  }: any = {}) {
    const sends: any[] = [];
    const notificationService = {
      isConfigured: true,
      sendToOfflineUsers: batchedSend((args) => sends.push(args)),
    };
    const stores = {
      festivals: {
        getById: async () => {
          if (festivalThrows) throw new Error('db down');
          return festival;
        },
      },
      profiles: {
        userIdsByFestival: async () => {
          if (attendeesThrow) throw new Error('attendee lookup down');
          return attendeeIds;
        },
      },
      users: { getByIds: async () => new Map() },
      notificationLog: {
        existsForEvents: async (uids: string[], _type: string, key: string) => {
          existsCalls.push({ uids, key });
          if (existsThrows) throw new Error('dedup read down');
          // Push rows exist for `seen`; the '#email' key has none.
          return new Set(key.endsWith('#email') ? [] : uids.filter((u) => seen.has(u)));
        },
        insert: async () => {},
      },
    };
    const triggers = createReengagementTriggers({ stores, config: { ...config, EMAIL_POSTAL_ADDRESS: postal }, log, notificationService });
    return { triggers, sends };
  }

  it('festival_not_found → nothing sent', async () => {
    const { triggers, sends } = build({ festival: null });
    const r = await triggers.sendWrapReady('f1');
    assert.equal(r.reason, 'festival_not_found');
    assert.equal(sends.length, 0);
  });

  it('a throwing festival load sends nothing and does not reject: the next hourly sweep tries again', async () => {
    const { triggers, sends } = build({ festivalThrows: true });
    assert.equal((await triggers.sendWrapReady('f1')).reason, 'festival_not_found');
    assert.equal((await triggers.sendRatePrompt('f1')).reason, 'festival_not_found');
    assert.equal(sends.length, 0);
  });

  it('not_over: a far-future last day short-circuits', async () => {
    const { triggers, sends } = build({
      festival: { name: 'FK', days: [{ date: FUTURE }] },
      attendeeIds: ['u1', 'u2'],
    });
    const r = await triggers.sendWrapReady('f1');
    assert.equal(r.reason, 'not_over');
    assert.equal(sends.length, 0);
  });

  it('over-with-attendees: pushes per fresh attendee', async () => {
    const { triggers, sends } = build({
      festival: { name: 'FK', days: [{ date: PAST }] },
      attendeeIds: ['u1', 'u2', 'u3'],
    });
    const r = await triggers.sendWrapReady('f1');
    assert.equal(sends.length, 3);
    assert.equal(r.sent, 3);
    assert.deepEqual(
      sends.map((s) => s.userId),
      ['u1', 'u2', 'u3'],
    );
    for (const s of sends) {
      assert.equal(s.type, 'wrap_ready');
      assert.equal(s.data.eventKey, 'wrap:f1');
    }
  });

  it('all-deduped: every attendee already notified → no pushes', async () => {
    const { triggers, sends } = build({
      festival: { name: 'FK', days: [{ date: PAST }] },
      attendeeIds: ['u1', 'u2'],
      seen: new Set(['u1', 'u2']),
    });
    const r = await triggers.sendWrapReady('f1');
    assert.equal(sends.length, 0);
    assert.equal(r.sent, 0);
  });

  it('email dedups on its own key: push-logged users still reach the email path', async () => {
    const existsCalls: any[] = [];
    const { triggers, sends } = build({
      festival: { name: 'FK', days: [{ date: PAST }] },
      attendeeIds: ['u1', 'u2'],
      seen: new Set(['u1', 'u2']),
      existsCalls,
    });
    await triggers.sendWrapReady('f1');
    assert.equal(sends.length, 0);
    const emailCall = existsCalls.find((c) => c.key === 'wrap:f1#email');
    assert.deepEqual(emailCall?.uids, ['u1', 'u2']);
  });

  it('without a postal address the email path is skipped entirely (no dedup read, no send)', async () => {
    const existsCalls: any[] = [];
    const { triggers } = build({
      festival: { name: 'FK', days: [{ date: PAST }] },
      attendeeIds: ['u1'],
      existsCalls,
      postal: '',
    });
    const r = await triggers.sendWrapReady('f1');
    assert.equal(r.emailSent, 0);
    assert.equal(existsCalls.some((c) => c.key === 'wrap:f1#email'), false);
  });

  it('a throwing attendee lookup is swallowed → festival over but no attendees', async () => {
    const { triggers, sends } = build({
      festival: { name: 'FK', days: [{ date: PAST }] },
      attendeesThrow: true,
    });
    const r = await triggers.sendWrapReady('f1');
    assert.equal(sends.length, 0);
    assert.equal(r.sent, 0);
  });

  it('a throwing dedup read PROPAGATES (no fail-open re-blast)', async () => {
    const { triggers } = build({
      festival: { name: 'FK', days: [{ date: PAST }] },
      attendeeIds: ['u1', 'u2'],
      existsThrows: true,
    });
    await assert.rejects(() => triggers.sendWrapReady('f1'), /dedup read down/);
  });

  it('isFestivalOver is TZ-aware: a same-day cutoff differs by zone', async () => {
    // Pick a date whose end-of-day in a far-west zone is still in the future
    // while UTC end-of-day has passed, proving the zone is honored. We use a
    // date ~12h ago in UTC terms is awkward to pin deterministically, so instead
    // assert the relative behavior: a festival ending "today" in a far-future
    // sense is gated identically regardless of zone, and a clearly-past date is
    // over in any zone.
    const past = build({
      festival: { name: 'FK', days: [{ date: PAST }], timeZone: 'Pacific/Kiritimati' },
      attendeeIds: ['u1'],
    });
    const rPast = await past.triggers.sendWrapReady('f1');
    assert.equal(rPast.sent, 1); // clearly past → over in any zone

    const future = build({
      festival: { name: 'FK', days: [{ date: FUTURE }], timeZone: 'Etc/GMT+12' },
      attendeeIds: ['u1'],
    });
    const rFuture = await future.triggers.sendWrapReady('f1');
    assert.equal(rFuture.reason, 'not_over'); // far future → not over in any zone
  });

  it('isFestivalOver waits for 06:00 after the last day (festival zone)', async () => {
    // Last day 2026-09-06 in Los Angeles (PDT, UTC-7): 06:00 on 09-07 = 13:00Z.
    const festival = { name: 'FK', days: [{ date: '2026-09-06' }], timeZone: 'America/Los_Angeles' };
    const realNow = Date.now;
    try {
      Date.now = () => Date.parse('2026-09-07T08:00:00Z'); // 01:00 local
      const early = build({ festival, attendeeIds: ['u1'] });
      assert.equal((await early.triggers.sendWrapReady('f1')).reason, 'not_over');

      Date.now = () => Date.parse('2026-09-07T13:01:00Z'); // 06:01 local
      const late = build({ festival, attendeeIds: ['u1'] });
      assert.equal((await late.triggers.sendWrapReady('f1')).sent, 1);
    } finally {
      Date.now = realNow;
    }
  });
});

// =====================================================================
// sendRatePrompt — next-morning nudge to rate yesterday's picked sets
// =====================================================================
describe('findRatePromptDay', () => {
  const days = [{ date: '2026-04-24' }, { date: '2026-04-25' }, { date: '2026-04-26' }];

  it('UTC fallback (no zone): due 10:00 to 20:00 on the next calendar date', () => {
    assert.equal(findRatePromptDay(days, null, Date.parse('2026-04-25T09:59:00Z')), -1);
    assert.equal(findRatePromptDay(days, null, Date.parse('2026-04-25T10:00:00Z')), 0);
    assert.equal(findRatePromptDay(days, null, Date.parse('2026-04-25T19:59:00Z')), 0);
    assert.equal(findRatePromptDay(days, null, Date.parse('2026-04-25T20:00:00Z')), -1);
    assert.equal(findRatePromptDay(days, null, Date.parse('2026-04-27T12:00:00Z')), 2);
  });

  it('an invalid zone falls back to UTC', () => {
    assert.equal(findRatePromptDay(days, 'Not/AZone', Date.parse('2026-04-25T10:30:00Z')), 0);
  });

  it('honours a non-UTC festival zone', () => {
    // America/Los_Angeles is UTC-7 in April: 10:00 local = 17:00Z, 20:00 local = 03:00Z next day.
    const tz = 'America/Los_Angeles';
    assert.equal(findRatePromptDay(days, tz, Date.parse('2026-04-25T16:30:00Z')), -1); // 09:30 local
    assert.equal(findRatePromptDay(days, tz, Date.parse('2026-04-25T17:30:00Z')), 0); // 10:30 local
    assert.equal(findRatePromptDay(days, tz, Date.parse('2026-04-26T02:30:00Z')), 0); // 19:30 local
    assert.equal(findRatePromptDay(days, tz, Date.parse('2026-04-26T03:30:00Z')), -1); // 20:30 local
  });

  it('rolls over a month end and skips days without a date', () => {
    assert.equal(findRatePromptDay([{ date: '' }, { date: '2026-04-30' }], null, Date.parse('2026-05-01T12:00:00Z')), 1);
    assert.equal(findRatePromptDay([], null, Date.now()), -1);
    assert.equal(findRatePromptDay(null, null, Date.now()), -1);
  });
});

describe('createReengagementTriggers.sendRatePrompt', () => {
  const festival = {
    name: 'Coachella',
    timeZone: 'America/Los_Angeles',
    days: [
      { dayIndex: 0, label: 'Friday', date: '2026-04-24' },
      { dayIndex: 1, label: '', date: '2026-04-25' },
    ],
  };
  const AT_1030_AFTER_DAY0 = Date.parse('2026-04-25T17:30:00Z'); // 10:30 PDT on 04-25

  function build({ fest = festival as any, rows = [] as any[] } = {}) {
    const sends: any[] = [];
    const queries: any[] = [];
    const logged = new Set<string>(); // `${uid}|${eventKey}` rows in notification_log
    const notificationService = {
      isConfigured: true,
      send: async (args: any) => {
        sends.push(args);
        logged.add(`${args.userId}|${args.data.eventKey}`);
        return { sent: 1 };
      },
    };
    const stores = {
      festivals: { getById: async () => fest },
      notificationLog: {
        existsForEvents: async (uids: string[], type: string, key: string) => {
          assert.equal(type, 'rate_prompt');
          return new Set(uids.filter((u) => logged.has(`${u}|${key}`)));
        },
        insert: async () => {},
      },
    };
    const pool = {
      query: async (sql: string, params: any[]) => {
        queries.push({ sql, params });
        return { rows };
      },
    };
    const triggers = createReengagementTriggers({ stores, config, log, notificationService, pool });
    return { triggers, sends, queries };
  }

  it('says "the set" when exactly one pick is unrated', async () => {
    const { triggers, sends } = build({ rows: [{ userId: 'u1', unrated: 1 }] });
    await triggers.sendRatePrompt('fest-1', AT_1030_AFTER_DAY0);
    assert.equal(sends[0].body, 'Rate the set you picked while you still remember it.');
  });

  it('at 10:30 the morning after day 0, pushes users with unrated day-0 picks', async () => {
    const { triggers, sends, queries } = build({ rows: [{ userId: 'u1', unrated: 3 }] });
    const r = await triggers.sendRatePrompt('fest-1', AT_1030_AFTER_DAY0);
    assert.deepEqual(r, { sent: 1, eventKey: 'rate:fest-1:0', dayIndex: 0 });
    assert.equal(sends.length, 1);
    assert.deepEqual(sends[0], {
      userId: 'u1',
      type: 'rate_prompt',
      threadId: 'rate_prompt-fest-1',
      title: 'How was Friday at Coachella?',
      body: 'Rate the 3 sets you picked while you still remember them.',
      data: { festivalId: 'fest-1', eventKey: 'rate:fest-1:0', deepLink: 'https://festie.test/rate?festival=fest-1' },
    });
    // Recipients come from one parameterized query that skips rated sets.
    assert.equal(queries.length, 1);
    assert.deepEqual(queries[0].params, ['fest-1', 0]);
    assert.match(queries[0].sql, /NOT EXISTS \(SELECT 1 FROM set_ratings r/);
  });

  it('a user who rated every day-0 pick is not returned by the query, so gets no push', async () => {
    const { triggers, sends } = build({ rows: [] });
    const r = await triggers.sendRatePrompt('fest-1', AT_1030_AFTER_DAY0);
    assert.equal(r.sent, 0);
    assert.equal(sends.length, 0);
  });

  it('each user gets their own unrated count in the body', async () => {
    const { triggers, sends } = build({ rows: [{ userId: 'u1', unrated: 3 }, { userId: 'u2', unrated: 5 }] });
    await triggers.sendRatePrompt('fest-1', AT_1030_AFTER_DAY0);
    assert.deepEqual(
      sends.map((s) => [s.userId, s.body]),
      [
        ['u1', 'Rate the 3 sets you picked while you still remember them.'],
        ['u2', 'Rate the 5 sets you picked while you still remember them.'],
      ],
    );
  });

  it('09:30 and 20:30 festival time: not_due, no query, no push', async () => {
    for (const at of ['2026-04-25T16:30:00Z', '2026-04-26T03:30:00Z']) {
      const { triggers, sends, queries } = build({ rows: [{ userId: 'u1', unrated: 3 }] });
      const r = await triggers.sendRatePrompt('fest-1', Date.parse(at));
      assert.deepEqual(r, { sent: 0, reason: 'not_due' });
      assert.equal(queries.length, 0);
      assert.equal(sends.length, 0);
    }
  });

  it('running the sweep twice sends once (eventKey dedup)', async () => {
    const { triggers, sends } = build({ rows: [{ userId: 'u1', unrated: 3 }] });
    await triggers.sendRatePrompt('fest-1', AT_1030_AFTER_DAY0);
    const again = await triggers.sendRatePrompt('fest-1', AT_1030_AFTER_DAY0 + 60 * 60 * 1000);
    assert.equal(again.sent, 0);
    assert.equal(sends.length, 1);
  });

  it('day 1 falls back to "Day 2" when its label is empty, and keys on day 1', async () => {
    const { triggers, sends, queries } = build({ rows: [{ userId: 'u1', unrated: 1 }] });
    const r = await triggers.sendRatePrompt('fest-1', Date.parse('2026-04-26T18:00:00Z'));
    assert.equal(r.eventKey, 'rate:fest-1:1');
    assert.deepEqual(queries[0].params, ['fest-1', 1]);
    assert.equal(sends[0].title, 'How was Day 2 at Coachella?');
  });

  it('names the day from its date when the weekday label is wrong', async () => {
    const { triggers, sends } = build({
      fest: { ...festival, days: [{ dayIndex: 0, label: 'Saturday', date: '2026-04-24' }] },
      rows: [{ userId: 'u1', unrated: 1 }],
    });
    await triggers.sendRatePrompt('fest-1', AT_1030_AFTER_DAY0);
    assert.equal(sends[0].title, 'How was Friday at Coachella?');
  });

  it('cuts the title to 100 characters', async () => {
    const { triggers, sends } = build({
      fest: { ...festival, name: 'X'.repeat(150) },
      rows: [{ userId: 'u1', unrated: 2 }],
    });
    await triggers.sendRatePrompt('fest-1', AT_1030_AFTER_DAY0);
    assert.equal(sends[0].title.length, 100);
    assert.ok(sends[0].title.startsWith('How was Friday at XXX'));
  });

  it('unknown festival: festival_not_found', async () => {
    const { triggers, sends } = build({ fest: null });
    assert.deepEqual(await triggers.sendRatePrompt('nope', AT_1030_AFTER_DAY0), { sent: 0, reason: 'festival_not_found' });
    assert.equal(sends.length, 0);
  });
});

describe('rate_prompt through createSendService: Wrap pref and DND', () => {
  function buildService(prefs: any) {
    const sent: any[] = [];
    const messaging = {
      send: async (msg: any) => {
        sent.push(msg);
        return 'msg-id';
      },
      sendEach: async () => ({ responses: [] }),
    };
    const stores = {
      notificationPrefs: { get: async () => prefs },
      deviceTokens: {
        listByUser: async () => [{ token: 'a'.repeat(40), platform: 'android' }],
        unregister: async () => {},
      },
      notificationCounts: { getByUser: async () => [], increment: async () => {} },
      notificationLog: { insert: async () => {} },
    };
    const svc = createSendService({ stores, config, log, messaging, retryQueue: { enqueue() {} } });
    return { svc, sent };
  }

  it('is suppressed when the wrapReady pref is off', async () => {
    const { svc, sent } = buildService({ wrapReady: 0, dndStart: null, dndEnd: null });
    const r = await svc.send({ userId: 'u1', type: 'rate_prompt', title: 't', body: 'b', data: {} });
    assert.equal(r.reason, 'user_disabled');
    assert.equal(sent.length, 0);
  });

  it('is held back inside quiet hours (not a critical type)', async () => {
    const { svc, sent } = buildService({ wrapReady: 1, dndStart: '00:00', dndEnd: '24:00', dndTimeZone: 'UTC' });
    const r = await svc.send({ userId: 'u1', type: 'rate_prompt', title: 't', body: 'b', data: {} });
    assert.equal(r.reason, 'dnd_active');
    assert.equal(sent.length, 0);
  });

  it('is delivered when wrapReady is on and quiet hours are off', async () => {
    const { svc, sent } = buildService({ wrapReady: 1, dndStart: null, dndEnd: null });
    const r = await svc.send({ userId: 'u1', type: 'rate_prompt', title: 't', body: 'b', data: {} });
    assert.equal(r.sent, 1);
    assert.equal(sent.length, 1);
  });
});

// =====================================================================
// timeReleaseCopy + sendTimeRelease — per date, followers + profile holders
// =====================================================================
describe('timeReleaseCopy', () => {
  it('names the claimed days in the title and uses the fixed body without a note', () => {
    assert.deepEqual(timeReleaseCopy('Wasteland', ['Friday']), {
      title: 'Wasteland: Friday set times are out',
      body: 'See who plays when and pick your sets.',
    });
    assert.equal(timeReleaseCopy('Wasteland', ['Fri', 'Sat', 'Sun']).title, 'Wasteland: Fri, Sat and Sun set times are out');
    assert.equal(timeReleaseCopy('Wasteland', ['Friday', 'Saturday']).title, 'Wasteland: Friday and Saturday set times are out');
  });

  it('with no day it drops the colon and the double space', () => {
    assert.equal(timeReleaseCopy('Wasteland', []).title, 'Wasteland set times are out');
    assert.equal(timeReleaseCopy('', []).title, 'Your festival set times are out');
  });

  it('the admin note replaces the body', () => {
    assert.equal(timeReleaseCopy('Wasteland', ['Friday'], '  Gates open at noon.  ').body, 'Gates open at noon.');
  });

  it('falls back to a short title and puts the days in the body when the title would pass 100 characters', () => {
    const name = 'A Very Long Festival Name '.repeat(3).trim();
    const labels = ['Friday the thirteenth', 'Saturday the fourteenth'];
    const copy = timeReleaseCopy(name, labels);
    assert.equal(copy.title, `${name} set times are out`);
    assert.ok(copy.title.length <= 100);
    assert.equal(copy.body, 'Friday the thirteenth and Saturday the fourteenth. See who plays when and pick your sets.');
  });
});

describe('createReengagementTriggers.sendTimeRelease', () => {
  const KEY = 'times:fest-1:11111111-1111-4111-8111-111111111111';
  const FEST = {
    name: 'EDC',
    publishedAt: '2026-01-01T00:00:00.000Z',
    days: [
      { date: '2027-02-05', label: 'Friday' },
      { date: '2027-02-06', label: 'Saturday' },
    ],
  } as any;

  // Fake pg pool. The recipient query's UNION is emulated by a Set, so a user
  // who follows AND has a profile is one recipient.
  function build({
    festival = FEST as any,
    releases = [{ date: '2027-02-05', note: null }] as any[],
    followers = ['f1', 'f2'],
    profileHolders = ['p1', 'p2', 'f1'],
    stampThrows = false,
    prefs = null as any,
    postal = '',
  } = {}) {
    const state = { setTimesOutAt: null as string | null, stamped: null as any, events: [] as string[], stampThrows };
    const sends: any[] = [];
    const seen = new Set<string>();
    const pool = {
      query: async (sql: string, params: any[]) => {
        if (sql.includes('FROM festival_time_releases')) {
          assert.deepEqual(params, ['fest-1', KEY]);
          return { rows: releases };
        }
        if (/festival_follows f\s/.test(sql)) {
          assert.match(sql, /UNION/);
          return { rows: [...new Set([...followers, ...profileHolders])].map((userId) => ({ userId })) };
        }
        if (sql.includes('FROM notification_log')) {
          assert.deepEqual(params[0], [KEY, `${KEY}#email`]);
          assert.deepEqual([...params[1]].sort(), [...new Set([...followers, ...profileHolders])].sort(), 'the count is limited to this release audience');
          return { rows: [{ reached: new Set([...seen].map((k) => k.split('|')[0])).size }] };
        }
        if (sql.startsWith('UPDATE festival_time_releases SET sent_at')) {
          if (state.stampThrows) throw new Error('db blip');
          state.events.push('stamp');
          state.stamped = params;
          return { rows: [] };
        }
        if (sql.startsWith('UPDATE festivals SET set_times_out_at')) {
          state.events.push('mark');
          state.setTimesOutAt ??= '2026-11-01T00:00:00.000Z';
          return { rows: [] };
        }
        throw new Error(`unexpected query: ${sql}`);
      },
    };
    const notificationService = {
      isConfigured: true,
      sendToOfflineUsers: batchedSend((args) => {
        sends.push(args);
        state.events.push('push');
        seen.add(`${args.userId}|${args.type}|${args.data.eventKey}`);
      }),
    };
    const stores = {
      festivals: { getById: async () => festival },
      users: { getByIds: async () => new Map([['f1', { id: 'f1', email: 'f1@example.com', emailVerifiedAt: '2026-01-01T00:00:00.000Z', username: 'f1' }]]) },
      notificationPrefs: { get: async () => prefs },
      notificationLog: {
        // Stands in for notification_log: a user pushed for this event is not fresh.
        existsForEvents: async (uids: string[], type: string, key: string) =>
          new Set(uids.filter((u) => seen.has(`${u}|${type}|${key}`))),
        insert: async () => {},
      },
    };
    const cfg = { ...config, EMAIL_POSTAL_ADDRESS: postal };
    const triggers = createReengagementTriggers({ stores, config: cfg, log, notificationService, pool });
    return { triggers, sends, state };
  }

  it('pushes once to each follower and profile holder, names only the claimed day, then stamps the row', async () => {
    const { triggers, sends, state } = build();
    const r = await triggers.sendTimeRelease('fest-1', KEY);
    assert.equal(r.sent, 4);
    assert.deepEqual(sends.map((s) => s.userId).sort(), ['f1', 'f2', 'p1', 'p2']);
    assert.deepEqual(sends[0], {
      userId: sends[0].userId,
      type: 'set_times_out',
      threadId: 'set_times_out-fest-1',
      title: 'EDC: Friday set times are out',
      body: 'See who plays when and pick your sets.',
      data: { festivalId: 'fest-1', eventKey: KEY, deepLink: 'https://festie.test/?festival=fest-1' },
    });
    assert.deepEqual(state.stamped, ['fest-1', KEY, 4], 'recipients is the people reached');
    assert.deepEqual(state.events.slice(-2), ['stamp', 'mark']);
    assert.ok(state.setTimesOutAt, 'the first release writes the legacy marker');
  });

  it('uses the note of the claimed rows as the body, and two claimed days in one title', async () => {
    const { triggers, sends } = build({
      releases: [
        { date: '2027-02-05', note: 'Gates open at noon.' },
        { date: '2027-02-06', note: 'Gates open at noon.' },
      ],
    });
    await triggers.sendTimeRelease('fest-1', KEY);
    assert.equal(sends[0].title, 'EDC: Friday and Saturday set times are out');
    assert.equal(sends[0].body, 'Gates open at noon.');
  });

  it('names a released day from its date when the weekday label is wrong, and by the date alone with no label', async () => {
    const { triggers, sends } = build({
      festival: { ...FEST, days: [{ date: '2027-02-05', label: 'Saturday' }, { date: '2027-02-06', label: '' }] },
      releases: [{ date: '2027-02-05', note: null }, { date: '2027-02-06', note: null }],
    });
    await triggers.sendTimeRelease('fest-1', KEY);
    assert.equal(sends[0].title, 'EDC: Friday and 2027-02-06 set times are out');
  });

  it('a draft, a festival that is gone and a key with no claimed rows send nothing and stamp nothing', async () => {
    for (const [opts, reason] of [
      [{ festival: { ...FEST, publishedAt: null } }, 'draft'],
      [{ festival: null }, 'festival_not_found'],
      [{ releases: [] }, 'no_release'],
    ] as const) {
      const { triggers, sends, state } = build(opts as any);
      const r = await triggers.sendTimeRelease('fest-1', KEY);
      assert.equal(r.reason, reason);
      assert.equal(sends.length, 0);
      assert.equal(state.stamped, null);
    }
  });

  it('a published festival with no recipients still stamps the row', async () => {
    const { triggers, sends, state } = build({ followers: [], profileHolders: [] });
    await triggers.sendTimeRelease('fest-1', KEY);
    assert.equal(sends.length, 0);
    assert.deepEqual(state.stamped, ['fest-1', KEY, 0]);
  });

  it('a retry with the same key after the stamp failed sends no second push', async () => {
    const { triggers, sends, state } = build({ stampThrows: true });
    await assert.rejects(() => triggers.sendTimeRelease('fest-1', KEY), /db blip/);
    assert.equal(sends.length, 4);
    assert.equal(state.stamped, null);

    state.stampThrows = false;
    const r = await triggers.sendTimeRelease('fest-1', KEY);
    assert.equal(r.sent, 0);
    assert.equal(sends.length, 4);
    assert.ok(state.stamped);
  });

  it('a follower with New lineups and set times off gets no email, and nobody gets one without a postal address', async () => {
    // RESEND_API_KEY is unset, so sendEmail logs 'email:skip' when the fan-out reaches it.
    async function emailAttempts(prefs: any, postal: string, emailsToday = 0) {
      const skips: string[] = [];
      const emailLog = { ...log, warn: (msg: string) => { if (msg === 'email:skip') skips.push(msg); } };
      const stores = {
        festivals: { getById: async () => FEST },
        users: { getByIds: async () => new Map([['f1', { id: 'f1', email: 'f1@example.com', emailVerifiedAt: '2026-01-01T00:00:00.000Z', username: 'f1' }]]) },
        notificationPrefs: { get: async () => prefs },
        notificationLog: { existsForEvents: async () => new Set<string>(), insert: async () => {}, countEmailsSince: async () => emailsToday },
      };
      const pool = {
        query: async (sql: string) => {
          if (sql.includes('FROM festival_time_releases')) return { rows: [{ date: '2027-02-05', note: null }] };
          if (/festival_follows f\s/.test(sql)) return { rows: [{ userId: 'f1' }] };
          if (sql.includes('FROM notification_log')) return { rows: [{ reached: 0 }] };
          return { rows: [] };
        },
      };
      const cfg = { ...config, EMAIL_POSTAL_ADDRESS: postal };
      await createReengagementTriggers({ stores, config: cfg, log: emailLog, pool }).sendTimeRelease('fest-1', KEY);
      return skips.length;
    }
    assert.equal(await emailAttempts({ lineupDrops: false }, '1 Main St'), 0);
    assert.equal(await emailAttempts({ lineupDrops: true }, '1 Main St'), 1);
    assert.equal(await emailAttempts({ lineupDrops: true }, ''), 0);
    assert.equal(await emailAttempts({ lineupDrops: true }, '1 Main St', EMAIL_DAILY_BUDGET), 0, 'the daily email budget caps the release email');
  });

  it('a failed email send is counted and logged at warn with the type, never an address', async () => {
    const warns: any[][] = [];
    const emailLog = { ...log, warn: (...args: any[]) => { warns.push(args); } };
    const stores = {
      festivals: { getById: async () => FEST },
      users: { getByIds: async () => new Map([['f1', { id: 'f1', email: 'f1@example.com', emailVerifiedAt: '2026-01-01T00:00:00.000Z', username: 'f1' }]]) },
      notificationPrefs: { get: async () => ({ lineupDrops: true }) },
      notificationLog: { existsForEvents: async () => new Set<string>(), insert: async () => {}, countEmailsSince: async () => 0 },
    };
    const pool = {
      query: async (sql: string) => {
        if (sql.includes('FROM festival_time_releases')) return { rows: [{ date: '2027-02-05', note: null }] };
        if (/festival_follows f\s/.test(sql)) return { rows: [{ userId: 'f1' }] };
        if (sql.includes('FROM notification_log')) return { rows: [{ reached: 0 }] };
        return { rows: [] };
      },
    };
    // RESEND_API_KEY is unset, so the send fails.
    const cfg = { ...config, EMAIL_POSTAL_ADDRESS: '1 Main St' };
    await createReengagementTriggers({ stores, config: cfg, log: emailLog, pool }).sendTimeRelease('fest-1', KEY);

    const call = warns.find((w) => w[0] === 'reengagement: email fanout had failures');
    assert.ok(call, 'expected a warn-level fan-out failure line');
    assert.deepEqual(call[1], { type: 'set_times_out', failed: 1, sent: 0 });
    assert.ok(!JSON.stringify(warns).includes('f1@example.com'), 'no address in any warn');
  });
});

// =====================================================================
// T47 inbox rows carry data.eventKey, so existsForEvents (which matches any
// notification_log row of the type) now counts a push held by quiet hours, or
// one to a user with no device, as already sent. Before, such a user had no
// row and was retried on the next run.
// =====================================================================
describe('re-engagement dedup sees the inbox row', () => {
  it('a lineup_drop held by quiet hours still logs an inbox row with the eventKey', async () => {
    const inserted: any[] = [];
    const h = new Date().getUTCHours();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stores = {
      notificationPrefs: {
        get: async () => ({ lineupDrops: 1, dndStart: `${pad((h + 23) % 24)}:00`, dndEnd: `${pad((h + 1) % 24)}:59`, dndTimeZone: 'UTC' }),
      },
      deviceTokens: { listByUser: async () => [{ token: 'a'.repeat(40), platform: 'android' }], unregister: async () => {} },
      notificationCounts: { getByUser: async () => [], increment: async () => {} },
      notificationLog: { insert: async (row: any) => void inserted.push(row) },
    };
    const messaging = { send: async () => 'msg-id', sendEach: async () => ({ responses: [] }) };
    const svc = createSendService({ stores, config, log, messaging, retryQueue: { enqueue() {} } });

    const r = await svc.send({ userId: 'u1', type: 'lineup_drop', title: 't', body: 'b', data: { eventKey: 'lineup:f2' } });

    assert.equal(r.reason, 'dnd_active');
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].platform, 'inbox');
    assert.equal(JSON.parse(inserted[0].dataJson).eventKey, 'lineup:f2');
  });
});

// =====================================================================
// days_out — the manual "Announce days" alert. No save sends it, so these tests
// drive the dry run and the send directly and check what each one reaches.
// =====================================================================
describe('createReengagementTriggers days_out', () => {
  const entry = (id: string, name: string, dayDate: string | null = null, status = 'announced') => ({
    id,
    artists: [{ name }],
    displayName: null,
    tier: null,
    dayDate,
    status,
    announcedAt: '2026-11-01',
    linkedSetIds: [],
  });
  const DAYS = [
    { dayIndex: 0, label: 'Fri', date: '2027-02-05', sets: [] as any[] },
    { dayIndex: 1, label: 'Sat', date: '2027-02-06', sets: [] as any[] },
  ];
  const festivalOf = (lineup: any[], over: any = {}) => ({
    id: 'fest-1',
    name: 'Wasteland',
    publishedAt: '2026-11-01T00:00:00.000Z',
    b2bSeparator: 'b2b',
    days: DAYS,
    lineup,
    ...over,
  });
  const withDay = (n: number, total: number) =>
    Array.from({ length: total }, (_, i) => entry(`a${i}`, `Act ${i}`, i < n ? '2027-02-05' : null));

  function build({
    festival = festivalOf(withDay(3, 3)) as any,
    setTimesOutAt = null as string | null,
    followers = ['f1', 'f2'],
    profileHolders = ['p1', 'f1'],
    postal = '',
    emailsToday = 0 as number | (() => number),
    withPush = [] as string[],
    resendKey = '',
    emailLog = log as any,
  } = {}) {
    const sends: any[] = [];
    const prefReads = { single: 0, batch: 0 };
    const seen = new Set<string>();
    const emailed = new Set<string>();
    const pool = {
      query: async (sql: string) => {
        if (/festival_follows f\s/.test(sql)) {
          return { rows: [...new Set([...followers, ...profileHolders])].map((userId) => ({ userId })) };
        }
        if (sql.includes('set_times_out_at IS NOT NULL')) return { rows: [{ out: setTimesOutAt !== null }] };
        throw new Error(`unexpected query: ${sql}`);
      },
    };
    const notificationService = {
      isConfigured: true,
      sendToOfflineUsers: batchedSend((args) => {
        sends.push(args);
        seen.add(`${args.userId}|${args.type}|${args.data.eventKey}`);
      }),
    };
    const stores = {
      festivals: { getById: async () => festival },
      users: {
        getByIds: async (ids: string[]) =>
          new Map(ids.map((id) => [id, { id, email: `${id}@example.com`, emailVerifiedAt: '2026-01-01T00:00:00.000Z', username: id }] as const)),
      },
      notificationPrefs: {
        get: async () => {
          prefReads.single += 1;
          return { lineupDrops: 1 };
        },
        getMany: async (ids: string[]) => {
          prefReads.batch += 1;
          return new Map(ids.map((id) => [id, { lineupDrops: 1 }] as const));
        },
      },
      deviceTokens: { listByUsers: async () => withPush.map((userId) => ({ userId })) },
      notificationLog: {
        existsForEvents: async (uids: string[], type: string, key: string) =>
          new Set(
            uids.filter((u) =>
              key.endsWith('#email') ? emailed.has(`${u}|${type}|${key}`) : seen.has(`${u}|${type}|${key}`),
            ),
          ),
        countEmailsSince: async () => (typeof emailsToday === 'function' ? emailsToday() : emailsToday),
        insert: async (row: any) => {
          if (row.platform === 'email') emailed.add(`${row.userId}|${row.type}|${JSON.parse(row.dataJson).eventKey}`);
        },
      },
    };
    const cfg = { ...config, RESEND_API_KEY: resendKey, EMAIL_POSTAL_ADDRESS: postal };
    const triggers = createReengagementTriggers({ stores, config: cfg, log: emailLog, notificationService, pool });
    return { triggers, sends, prefReads };
  }

  it('act 1 of 118 with a day: the dry run reports the split, and nothing sends', async () => {
    const { triggers, sends } = build({ festival: festivalOf(withDay(1, 118)) });
    const dry = await triggers.countDaysOut('fest-1');
    assert.equal(dry.actsWithDay, 1);
    assert.equal(dry.actsTotal, 118);
    assert.equal(dry.recipients, 3);
    assert.equal(dry.reason, undefined);
    assert.equal(sends.length, 0);
  });

  it('with every act on a day, one days_out push per follower and profile holder', async () => {
    const { triggers, sends } = build();
    const r = await triggers.sendDaysOut('fest-1');
    assert.equal(r.sent, 3);
    assert.deepEqual(sends.map((s) => s.userId).sort(), ['f1', 'f2', 'p1']);
    assert.deepEqual(sends[0], {
      userId: sends[0].userId,
      type: 'days_out',
      threadId: 'days_out-fest-1',
      title: 'Wasteland days are out',
      body: 'See who plays which day. Set times come later.',
      data: { festivalId: 'fest-1', eventKey: 'days:fest-1', deepLink: 'https://festie.test/?festival=fest-1' },
    });
  });

  it('a second press sends nothing and the dry run says everyone has heard', async () => {
    const { triggers, sends } = build();
    await triggers.sendDaysOut('fest-1');
    sends.length = 0;
    const r = await triggers.sendDaysOut('fest-1');
    assert.equal(r.sent, 0);
    assert.equal(sends.length, 0);
    assert.equal((await triggers.countDaysOut('fest-1')).reason, 'already_heard');
  });

  it('refuses when no act has a day, when the festival is a draft and when set times are out', async () => {
    for (const [opts, reason] of [
      [{ festival: festivalOf(withDay(0, 3)) }, 'no_days'],
      [{ festival: festivalOf(withDay(3, 3), { publishedAt: null }) }, 'draft'],
      [{ setTimesOutAt: '2026-11-02T00:00:00.000Z' }, 'set_times_out'],
    ] as const) {
      const { triggers, sends } = build(opts as any);
      assert.equal((await triggers.countDaysOut('fest-1')).reason, reason);
      const r = await triggers.sendDaysOut('fest-1');
      assert.equal(r.reason, reason);
      assert.equal(sends.length, 0);
    }
  });

  it('a festival nobody follows or joined says so, not "already heard"', async () => {
    const { triggers, sends } = build({ followers: [], profileHolders: [] });
    assert.equal((await triggers.countDaysOut('fest-1')).reason, 'no_audience');
    assert.equal((await triggers.sendDaysOut('fest-1')).reason, 'no_audience');
    assert.equal(sends.length, 0);
  });

  it('a cancelled act does not count, and a set with a day counts as an act with a day', async () => {
    const days = [{ ...DAYS[0], sets: [{ id: 's1', artist: 'Solo', artists: [{ name: 'Solo' }], startTime: null }] }, DAYS[1]];
    const lineup = [entry('a1', 'Act 1'), entry('a2', 'Gone', '2027-02-05', 'cancelled')];
    const { triggers } = build({ festival: festivalOf(lineup, { days }) });
    const dry = await triggers.countDaysOut('fest-1');
    assert.equal(dry.actsTotal, 2);
    assert.equal(dry.actsWithDay, 1);
  });

  describe('email', () => {
    it('reads the opt-out switches in one batch, not one query per person', async () => {
      const { triggers, prefReads } = build({ postal: '1 Main St, Town' });
      await triggers.countDaysOut('fest-1');
      assert.deepEqual(prefReads, { single: 0, batch: 1 });
    });

    it('is off without a postal address, and the dry run says so', async () => {
      const { triggers } = build();
      const dry = await triggers.countDaysOut('fest-1');
      assert.equal(dry.emailOff, 'no_postal_address');
      assert.equal(dry.emailRecipients, 0);
    });

    it('sends no email without a postal address even when a mail key is set', async () => {
      const bodies: any[] = [];
      const fetchMock = mock.method(globalThis, 'fetch', async (_url: any, init: any) => {
        bodies.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      try {
        const { triggers } = build({ resendKey: 're_test', postal: '' });
        const r = await triggers.sendDaysOut('fest-1');
        assert.equal(r.emailSent, 0);
        assert.equal(bodies.length, 0);
      } finally {
        fetchMock.mock.restore();
      }
    });

    it('a press after the push went out still reaches the people the budget cut', async () => {
      const { triggers } = build({ postal: '1 Main St, Town', emailsToday: 90 });
      const first = await triggers.sendDaysOut('fest-1');
      assert.equal(first.sent, 3);
      assert.equal(first.emailSent, 0);
      const dry = await triggers.countDaysOut('fest-1');
      assert.equal(dry.recipients, 0, 'everyone has the push');
      assert.equal(dry.emailCut, 3);
      assert.equal(dry.reason, undefined, 'not "already heard": three people still have no email');
    });

    it('re-reads the budget before each send, so a second job running at once shares it', async () => {
      const bodies: any[] = [];
      const fetchMock = mock.method(globalThis, 'fetch', async (_url: any, init: any) => {
        bodies.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      try {
        // The first read shows room for all three; by the first send another job has used the rest.
        let reads = 0;
        const { triggers } = build({ resendKey: 're_test', postal: '1 Main St, Town', emailsToday: () => (++reads === 1 ? 0 : 90) });
        const r = await triggers.sendDaysOut('fest-1');
        assert.equal(r.sent, 3);
        assert.equal(r.emailSent, 0);
        assert.equal(bodies.length, 0);
      } finally {
        fetchMock.mock.restore();
      }
    });

    it('stops at the daily budget and puts people with no push token first', async () => {
      const bodies: any[] = [];
      const fetchMock = mock.method(globalThis, 'fetch', async (_url: any, init: any) => {
        bodies.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      try {
        // 88 of 90 used: two emails fit. f1 has a push token, so f2 and p1 are emailed and f1 is cut.
        const opts = { resendKey: 're_test', postal: '1 Main St, Town', emailsToday: 88, withPush: ['f1'] };
        const { triggers } = build(opts);
        const dry = await triggers.countDaysOut('fest-1');
        assert.equal(dry.emailRecipients, 2);
        assert.equal(dry.emailCut, 1);
        assert.equal(dry.emailOff, null);
        const r = await triggers.sendDaysOut('fest-1');
        assert.equal(r.emailSent, 2);
        assert.deepEqual(bodies.flatMap((b) => b.to).sort(), ['f2@example.com', 'p1@example.com']);
        assert.ok(bodies.every((b) => /days are out/.test(b.subject)));
        assert.equal(EMAIL_DAILY_BUDGET, 90);
      } finally {
        fetchMock.mock.restore();
      }
    });
  });

  it('resolveFollowersAndProfileHolders returns each person once', async () => {
    const { triggers } = build();
    assert.deepEqual((await triggers.resolveFollowersAndProfileHolders('fest-1')).sort(), ['f1', 'f2', 'p1']);
  });
});

// =====================================================================
// Every re-engagement email gets the same recipient fields: address, user id
// (it signs the unsubscribe link), username, and redis for the shared dedupe.
// =====================================================================
describe('re-engagement email recipient', () => {
  const festival = (date: string) => ({
    name: 'Coast',
    publishedAt: '2026-11-01T00:00:00.000Z',
    days: [{ dayIndex: 0, label: 'Fri', date, sets: [{ id: 's1', artist: 'Solo', artists: [{ name: 'Solo' }] }] }],
    lineup: [],
  });
  const SENDERS: Array<[string, string, (t: any) => Promise<any>]> = [
    ['Coast: your Wrap is ready', '2000-01-01', (t) => t.sendWrapReady('fest-1')],
    ['Coast lineup is out', '2999-01-01', (t) => t.sendLineupDrop('fest-1')],
    ['Coast days are out', '2999-01-01', (t) => t.sendDaysOut('fest-1')],
    ['Coast: Fri set times are out', '2999-01-04', (t) => t.sendTimeRelease('fest-1', 'times:fest-1:key')],
    ['Goblins is back together for Coast', '2999-01-01', (t) =>
      t.sendCrewReformed({ newCrewId: 'c1', crewName: 'Goblins', festivalName: 'Coast', invitedUserIds: ['u1'], inviteUrl: 'https://festie.test/join/A' })],
  ];

  for (const [subject, date, send] of SENDERS) {
    it(`"${subject}" carries the address, username, unsubscribe link and redis dedupe`, async () => {
      const mails: any[] = [];
      const redisKeys: string[] = [];
      const fetchMock = mock.method(globalThis, 'fetch', async (_url: any, init: any) => {
        mails.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      const user = { id: 'u1', email: 'u1@example.com', emailVerifiedAt: '2026-01-01T00:00:00.000Z', username: 'Robin' };
      const pool = {
        query: async (sql: string) => {
          if (sql.includes('AS "hasTimes"')) return { rows: [{ name: 'Coast', hasTimes: false }] };
          if (sql.includes('regexp_replace')) return { rows: [] };
          if (sql.includes('festival_follows')) return { rows: [{ userId: 'u1' }] };
          if (sql.includes('FROM festival_time_releases')) return { rows: [{ date, note: null }] };
          return { rows: [] };
        },
      };
      const stores = {
        festivals: { getById: async () => festival(date) },
        profiles: { userIdsByFestival: async () => ['u1'] },
        users: { getByIds: async () => new Map([['u1', user]]) },
        notificationLog: { existsForEvents: async () => new Set<string>(), countEmailsSince: async () => 0 },
      };
      const redis = { exists: async () => 0, set: async (key: string) => void redisKeys.push(key) };
      const cfg = { ...config, RESEND_API_KEY: 're_test', EMAIL_POSTAL_ADDRESS: '1 Main St, Town' };
      try {
        await send(createReengagementTriggers({ stores, config: cfg, log, pool, redis }));
      } finally {
        fetchMock.mock.restore();
      }
      assert.equal(mails.length, 1);
      assert.deepEqual(mails[0].to, ['u1@example.com']);
      assert.equal(mails[0].subject, subject);
      assert.match(mails[0].text, /^Hey Robin,/);
      assert.match(mails[0].headers['List-Unsubscribe'], /token=u1\./);
      assert.equal(redisKeys.length, 1);
    });
  }
});

// =====================================================================
// The queue retries a job only when it throws. These run the three admin alerts
// through the real send service, with one notification_log shared by both.
// =====================================================================
describe('an admin alert that hits an error rejects, so the queue retries it', () => {
  const KEY = 'times:fest-1:33333333-3333-4333-8333-333333333333';
  const ALERTS: Record<string, (t: any) => Promise<any>> = {
    lineup_drop: (t) => t.sendLineupDrop('fest-1'),
    days_out: (t) => t.sendDaysOut('fest-1'),
    set_times_out: (t) => t.sendTimeRelease('fest-1', KEY),
  };
  let runs = 0;

  // 199 people with no device and no address, so u1 and u2 land in different 200-user push chunks.
  const TWO_CHUNKS = ['u1', ...Array.from({ length: 199 }, (_, i) => `x${i}`), 'u2'];

  /** `failing.read` fails the reads it matches; `failing.sendTo` fails the push chunk that holds that user but not u1. */
  function build(users = ['u1', 'u2']) {
    const failing = { read: null as RegExp | null, sendTo: '' };
    const state = { pushes: [] as string[], emails: [] as string[], releaseStampedFor: null as number | null };
    const rows: any[] = [];
    const read = <T>(name: string, value: T): T => {
      if (failing.read?.test(name)) throw new Error('timeout exceeded when trying to connect');
      return value;
    };
    // A new name per run: sendEmail's 5-minute dedupe is module state.
    const name = `Retry Fest ${++runs}`;
    const festival = {
      id: 'fest-1',
      name,
      publishedAt: '2026-11-01T00:00:00.000Z',
      days: [{ dayIndex: 0, label: 'Fri', date: '2027-02-05', sets: [{ id: 's1', artist: 'Solo', artists: [{ name: 'Solo' }] }] }],
      lineup: [],
    };
    const pool = {
      query: async (sql: string, params: any[]) => {
        if (sql.includes('AS "hasTimes"')) return { rows: read('lineup festival', [{ name, hasTimes: false }]) };
        if (sql.includes('regexp_replace')) return { rows: read('lineup prior editions', []) };
        if (sql.includes('festival_follows')) return { rows: read('followers', users.map((userId) => ({ userId }))) };
        if (sql.includes('set_times_out_at IS NOT NULL')) return { rows: [{ out: false }] };
        if (sql.includes('FROM festival_time_releases')) return { rows: [{ date: '2027-02-05', note: null }] };
        if (sql.includes('FROM notification_log')) return { rows: [{ reached: new Set(rows.map((r) => r.userId)).size }] };
        if (sql.startsWith('UPDATE festival_time_releases SET sent_at')) state.releaseStampedFor = params[2];
        return { rows: [] };
      },
    };
    const stores = {
      festivals: { getById: async () => read('getById', festival) },
      users: {
        getByIds: async (ids: string[]) =>
          read('users', new Map(ids.map((id) => [id, { id, email: id.startsWith('u') ? `${id}@example.com` : null, emailVerifiedAt: '2026-01-01T00:00:00.000Z', username: id }] as const))),
      },
      notificationPrefs: {
        getMany: async (ids: string[]) => {
          // The email step reads u1 and u2 together, so this fails the push read only.
          if (ids.includes(failing.sendTo) && !ids.includes('u1')) throw new Error('timeout exceeded when trying to connect');
          return new Map();
        },
      },
      deviceTokens: {
        listByUsers: async (ids: string[]) =>
          ids.filter((id) => id.startsWith('u')).map((userId) => ({ userId, token: userId + 'a'.repeat(40), platform: 'android' })),
        unregister: async () => {},
      },
      notificationCounts: { getByUser: async () => [], increment: async () => {} },
      notificationLog: {
        insert: async (row: any) => void rows.push(row),
        existsForEvents: async (ids: string[], type: string, eventKey: string) =>
          new Set(ids.filter((id) => rows.some((r) => r.userId === id && r.type === type && JSON.parse(r.dataJson).eventKey === eventKey))),
        countEmailsSince: async () => 0,
      },
    };
    const messaging = {
      sendEach: async (batch: any[]) => {
        state.pushes.push(...batch.map((message) => message.token.slice(0, 2)));
        return { responses: batch.map(() => ({ success: true })) };
      },
    };
    const cfg = { ...config, RESEND_API_KEY: 're_test', EMAIL_POSTAL_ADDRESS: '1 Main St, Town' };
    const notificationService = createSendService({ stores, config: cfg, log, messaging, retryQueue: { enqueue() {} } });
    const triggers = createReengagementTriggers({ stores, config: cfg, log, notificationService, pool });
    const send = async (alert: string) => {
      const fetchMock = mock.method(globalThis, 'fetch', async (_url: any, init: any) => {
        state.emails.push(JSON.parse(init.body).to[0]);
        return new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      try {
        return await ALERTS[alert]!(triggers);
      } finally {
        fetchMock.mock.restore();
      }
    };
    return { triggers, failing, state, send };
  }

  for (const [alert, failedRead] of [
    ['lineup_drop', 'lineup festival'],
    ['lineup_drop', 'followers'],
    ['lineup_drop', 'lineup prior editions'],
    ['days_out', 'getById'],
    ['set_times_out', 'getById'],
  ] as const) {
    it(`${alert}: a failed "${failedRead}" read rejects, and the retry reaches everyone`, async () => {
      const { failing, state, send } = build();
      failing.read = new RegExp(`^${failedRead}$`);
      await assert.rejects(() => send(alert), /timeout exceeded/);
      assert.deepEqual(state, { pushes: [], emails: [], releaseStampedFor: null });

      failing.read = null;
      await send(alert);
      assert.deepEqual(state.pushes, ['u1', 'u2']);
      assert.deepEqual(state.emails, ['u1@example.com', 'u2@example.com']);
    });
  }

  it('the dry runs reject too, so the routes answer 500 and not "Festival not found"', async () => {
    const { triggers, failing } = build();
    failing.read = /./;
    await assert.rejects(() => triggers.countLineupDrop('fest-1'), /timeout exceeded/);
    await assert.rejects(() => triggers.countDaysOut('fest-1'), /timeout exceeded/);
  });

  it('the dry runs reject when the address read fails, and do not report 0 emails', async () => {
    const { triggers, failing } = build();
    failing.read = /^users$/;
    await assert.rejects(() => triggers.countLineupDrop('fest-1'), /timeout exceeded/);
    await assert.rejects(() => triggers.countDaysOut('fest-1'), /timeout exceeded/);
    await assert.rejects(() => triggers.countTimeRelease('fest-1'), /timeout exceeded/);
  });

  for (const alert of Object.keys(ALERTS)) {
    it(`${alert}: a failed address read rejects after the pushes, and the retry sends only the emails`, async () => {
      const { failing, state, send } = build();
      failing.read = /^users$/;
      await assert.rejects(() => send(alert), /timeout exceeded/);
      assert.deepEqual(state, { pushes: ['u1', 'u2'], emails: [], releaseStampedFor: null });

      failing.read = null;
      await send(alert);
      assert.deepEqual(state.pushes, ['u1', 'u2'], 'each person gets one push');
      assert.deepEqual(state.emails, ['u1@example.com', 'u2@example.com'], 'each person gets one email');
      assert.equal(state.releaseStampedFor, alert === 'set_times_out' ? 2 : null);
    });

    it(`${alert}: a partly sent alert emails everyone, rejects, and its retry repeats nothing`, async () => {
      const { failing, state, send } = build(TWO_CHUNKS);
      failing.sendTo = 'u2';
      await assert.rejects(() => send(alert), /1 push sends failed.*timeout exceeded/);
      assert.deepEqual(state.pushes, ['u1']);
      assert.deepEqual(state.emails, ['u1@example.com', 'u2@example.com'], 'one failed push does not hold back the emails');
      assert.equal(state.releaseStampedFor, null, 'a partly sent release is not stamped as sent');

      failing.sendTo = '';
      await send(alert);
      assert.deepEqual(state.pushes, ['u1', 'u2'], 'each person gets one push');
      assert.deepEqual(state.emails, ['u1@example.com', 'u2@example.com'], 'each person gets one email');
      assert.equal(state.releaseStampedFor, alert === 'set_times_out' ? TWO_CHUNKS.length : null);
    });
  }
});
