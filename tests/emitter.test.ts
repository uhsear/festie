import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach, mock } from 'node:test';

import { createSocketEmitter, SILENT_SYNC_COALESCE_MS } from '../lib/emitter';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function flushMicrotasks() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** Moves mocked time forward, then lets the async crew lookups settle. */
async function advance(t: { mock: { timers: { tick(ms: number): void } } }, ms: number) {
  t.mock.timers.tick(ms);
  await flushMicrotasks();
}

function makeIo() {
  const rooms: any = {};
  const globalEmits: any[] = [];
  const excludedFrom: any[] = [];
  return {
    _globalEmits: globalEmits,
    _excludedFrom: excludedFrom,
    _rooms: rooms,
    to: mock.fn((room: any) => {
      if (!rooms[room]) rooms[room] = [];
      const emit = mock.fn((...args: any[]) => rooms[room].push(args));
      return {
        emit,
        except: mock.fn((excluded: any) => {
          excludedFrom.push([room, excluded]);
          return { emit };
        }),
      };
    }),
    emit: mock.fn((...args: any[]) => globalEmits.push(args)),
  };
}

function makeLog() {
  return {
    info: mock.fn(),
    warn: mock.fn(),
    debug: mock.fn(),
    error: mock.fn(),
  };
}

function defaultDeps(overrides: any = {}) {
  return {
    io: overrides.io || makeIo(),
    log: overrides.log || makeLog(),
    notificationService: overrides.notificationService || null,
    buildAvatarUrl: overrides.buildAvatarUrl || ((user: any) => user?.avatarKey ? `/avatar/${user.avatarKey}` : null),
    _getUserById: overrides._getUserById || (async () => null),
    stores: overrides.stores || null,
    config: overrides.config || { PUBLIC_ORIGIN: 'https://festie.example' },
  };
}

function crewStores(membersByCrew: Record<string, string[]>) {
  return {
    crews: {
      listByUserAndFestival: mock.fn(async () => Object.keys(membersByCrew).map((id) => ({ id }))),
      getMembersForCrews: mock.fn(
        async (ids: string[]) => new Map(ids.map((id) => [id, (membersByCrew[id] || []).map((userId) => ({ userId }))])),
      ),
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('emitter: profileCreated', () => {
  it('emits profile:created to the joiner and their crews, never the festival room', async () => {
    const io = makeIo();
    const stores = crewStores({ c1: ['user-1', 'bob'] });
    const emitter = createSocketEmitter(defaultDeps({ io, stores }));

    await emitter.profileCreated({
      festivalId: 'fest-1',
      profile: { id: 'prof-1', name: 'Alice', userId: 'user-1' },
      user: { avatarKey: 'abc' },
    });

    assert.equal(io.to.mock.callCount(), 1);
    assert.deepEqual(io.to.mock.calls[0]!.arguments, [['user:user-1', 'crew:c1']]);
    assert.equal(io._rooms['fest-1'], undefined);
    const emitted = io._rooms['user:user-1,crew:c1'];
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0][0], 'profile:created');
    assert.equal(emitted[0][1]._v, 1);
    assert.equal(emitted[0][1].profile.name, 'Alice');
  });
});

describe('emitter: profileUpdated', () => {
  it('sends picks to the author devices and the crew rooms, never the festival room', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const stores = crewStores({ c1: ['user-1', 'bob'], c2: ['user-1', 'cara'] });
    const emitter = createSocketEmitter(defaultDeps({ io, stores }));

    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: 'Alice', picks: { s1: 'must' }, updatedAt: new Date().toISOString() },
      user: { avatarKey: 'abc' },
    });

    // Cross the batch window (200ms)
    await advance(t, 300);

    assert.equal(io._rooms['fest-1'], undefined, 'never broadcast picks to the whole festival room');
    assert.deepEqual(io._rooms['user:user-1'].map((e: any) => e[0]), ['profile:updated']);
    assert.deepEqual(io._rooms['user:user-1'][0][1].picks, { s1: 'must' });
    const crewKey = 'crew:c1,crew:c2';
    assert.equal(io._rooms[crewKey].length, 1);
    assert.equal(io._rooms[crewKey][0][1].profileId, 'prof-1');
    assert.deepEqual(io._rooms[crewKey][0][1].picks, { s1: 'must' });
    assert.equal(io._rooms[crewKey][0][1].userId, undefined);
    assert.deepEqual(io._excludedFrom, [[['crew:c1', 'crew:c2'], 'user:user-1']], 'the author sockets in a crew room are excluded');
    emitter.flushAll();
  });

  it('flags an interest change to the author only, and a later pick write does not hide it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io, stores: crewStores({ c1: ['user-1', 'bob'] }) }));
    const profile = {
      festivalId: 'fest-1',
      id: 'prof-1',
      userId: 'user-1',
      name: 'Alice',
      picks: { s1: 'must' },
      interests: { 'lu-1': { state: 'open' } },
      updatedAt: new Date().toISOString(),
    };
    emitter.profileUpdated({ profile, user: {}, changedFields: { interests: true } });
    emitter.profileUpdated({ profile, user: {}, changedFields: { picks: true } });

    await advance(t, 300);
    const payload = io._rooms['user:user-1'][0][1];
    assert.equal(payload.interestsChanged, true);
    assert.equal(JSON.stringify(payload).includes('lu-1'), false, 'the payload also reaches crew rooms');
    assert.equal(io._rooms['crew:c1'][0][1].interestsChanged, false, 'a crew mate never gets the flag');
    emitter.flushAll();
  });

  it('sends interestsChanged false for a plain pick write', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io, stores: crewStores({}) }));
    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: 'Alice', picks: {}, updatedAt: new Date().toISOString() },
      user: {},
      changedFields: { picks: true },
    });
    await advance(t, 300);
    assert.equal(io._rooms['user:user-1'][0][1].interestsChanged, false);
    emitter.flushAll();
  });

  it('still emits to the author own devices when the author has no crew', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io, stores: crewStores({}) }));
    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: 'Alice', picks: { s1: 'must' } },
      user: {},
    });
    await advance(t, 300);
    assert.deepEqual(Object.keys(io._rooms), ['user:user-1']);
    assert.deepEqual(io._rooms['user:user-1'][0][1].picks, { s1: 'must' });
    emitter.flushAll();
  });

  it('still emits to the author own devices when the crew lookup fails', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const log = makeLog();
    const stores = { crews: { listByUserAndFestival: async () => { throw new Error('db down'); } } };
    const emitter = createSocketEmitter(defaultDeps({ io, log, stores }));
    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: 'Alice', picks: {} },
      user: {},
    });
    await advance(t, 300);
    assert.deepEqual(Object.keys(io._rooms), ['user:user-1']);
    assert.equal(log.warn.mock.calls[0]!.arguments[0], 'profile:updated crew lookup failed');
    emitter.flushAll();
  });

  it('coalesces rapid updates into one author echo and a leading plus trailing crew emit', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io, stores: crewStores({ c1: ['user-1'] }) }));

    for (let i = 0; i < 5; i++) {
      emitter.profileUpdated({
        profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: `Alice-${i}`, picks: {}, updatedAt: new Date().toISOString() },
        user: {},
      });
    }

    await advance(t, 300);

    const crew = io._rooms['crew:c1'] || [];
    assert.equal(crew.length, 2, 'one leading emit and one trailing flush');
    assert.equal(crew[0][1].name, 'Alice-0');
    assert.equal(crew[1][1].name, 'Alice-4', 'last update wins');
    const author = io._rooms['user:user-1'] || [];
    assert.equal(author.length, 1, 'the author gets one echo');
    assert.equal(author[0][1].name, 'Alice-4');
    emitter.flushAll();
  });

  it('holds the author echo until 200ms of quiet while a crew mate gets the first change at once', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io, stores: crewStores({ c1: ['user-1', 'bob'] }) }));
    const update = (picks: Record<string, string>) => emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: 'Alice', picks, updatedAt: new Date().toISOString() },
      user: {},
      changedFields: { picks: true },
    });
    const author = () => io._rooms['user:user-1'] || [];
    const crew = () => io._rooms['crew:c1'] || [];

    update({ s1: 'must' });
    await advance(t, 0);
    assert.equal(crew().length, 1, 'the crew leading emit needs no timer tick');
    assert.deepEqual(crew()[0][1].picks, { s1: 'must' });
    assert.equal(author().length, 0, 'the author echo waits for quiet');

    await advance(t, 10);
    update({ s1: 'must', s2: 'want' });
    await advance(t, 199);
    assert.equal(author().length, 0, 'each change resets the author debounce');
    await advance(t, 1);
    assert.equal(author().length, 1, 'exactly one echo, 200ms after the last change');
    assert.deepEqual(author()[0][1].picks, { s1: 'must', s2: 'want' }, 'the echo carries the latest picks');
    assert.equal(crew().length, 2, 'the crew trailing flush closed the window');
    assert.deepEqual(crew()[1][1].picks, { s1: 'must', s2: 'want' });

    await advance(t, 1000);
    assert.equal(author().length, 1);
    assert.equal(crew().length, 2, 'no further emit once the profile is quiet');
    update({});
    await advance(t, 0);
    assert.equal(crew().length, 3, 'a quiet profile leads again');
    emitter.flushAll();
  });

  it('sends the author nothing during a continuous burst and crews at most once per window', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io, stores: crewStores({ c1: ['user-1'] }) }));
    for (let i = 0; i < 20; i++) {
      emitter.profileUpdated({ profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: `Alice-${i}`, picks: {} }, user: {} });
      await advance(t, 50);
    }
    assert.equal((io._rooms['user:user-1'] || []).length, 0, 'the author echo waits out the burst');
    await advance(t, 300);
    const author = io._rooms['user:user-1'];
    assert.equal(author.length, 1);
    assert.equal(author[0][1].name, 'Alice-19');
    const crew = io._rooms['crew:c1'];
    assert.ok(crew.length <= 6, `one second of updates sent ${crew.length} crew events, expected at most 6`);
    assert.equal(crew.at(-1)[1].name, 'Alice-19');
    emitter.flushAll();
  });

  it('keeps an interest flag on the author echo only, and does not repeat one already sent', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io, stores: crewStores({ c1: ['user-1'] }) }));
    const profile = { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: 'Alice', picks: {} };
    emitter.profileUpdated({ profile, user: {}, changedFields: { interests: true } });
    emitter.profileUpdated({ profile, user: {}, changedFields: { interests: true } });
    emitter.profileUpdated({ profile, user: {}, changedFields: { picks: true } });
    for (let i = 0; i < 5; i++) await advance(t, 200);
    const got = io._rooms['user:user-1'];
    assert.deepEqual(got.map((e: any) => e[1].interestsChanged), [true], 'one echo keeps the earlier interest change');
    emitter.profileUpdated({ profile, user: {}, changedFields: { picks: true } });
    emitter.profileUpdated({ profile, user: {}, changedFields: { picks: true } });
    await advance(t, 300);
    assert.deepEqual(got.slice(1).map((e: any) => e[1].interestsChanged), [false]);
    assert.ok(io._rooms['crew:c1'].every((e: any) => e[1].interestsChanged === false), 'a crew mate never gets the flag');
    emitter.flushAll();
  });

  it('cancels the pending author echo and crew trailing flush when the profile is deleted', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io, stores: crewStores({ c1: ['user-1'] }) }));
    const profile = { festivalId: 'fest-1', id: 'prof-1', userId: 'user-1', name: 'Alice', picks: {} };
    emitter.profileUpdated({ profile, user: {} });
    emitter.profileUpdated({ profile, user: {} });
    emitter.profileDeleted({ festivalId: 'fest-1', profileId: 'prof-1' });
    await advance(t, 500);
    assert.equal(io._rooms['user:user-1'], undefined, 'no author echo after the delete');
    assert.equal(io._rooms['crew:c1'].length, 1, 'only the crew leading emit went out');
    emitter.flushAll();
  });

  it('digests crew pick pushes: one per crewmate, none for author or outsider', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const send = mock.fn(async (_a: any) => ({ sent: 1 }));
    const notificationService = { isConfigured: true, send };
    const stores = {
      crews: {
        listByUserAndFestival: mock.fn(async () => [{ id: 'c1' }, { id: 'c2' }]),
        getMembersForCrews: mock.fn(async () => new Map([
          ['c1', [{ userId: 'user-1' }, { userId: 'bob' }]],
          ['c2', [{ userId: 'user-1' }, { userId: 'bob' }, { userId: 'cara' }]],
        ])),
      },
      topicSubscriptions: { getUnsubscribedUsers: mock.fn(async () => ['cara']) },
    };
    const emitter = createSocketEmitter({ ...defaultDeps({ notificationService }), stores });
    stores.topicSubscriptions.getUnsubscribedUsers.mock.mockImplementation(async () => []);

    for (let i = 0; i < 10; i++) {
      emitter.profileUpdated({
        profile: { festivalId: 'fest-1', id: 'prof-1', name: `Alice${i}`, userId: 'user-1', picks: {} },
        user: {},
        changedFields: { picks: true },
      });
    }
    t.mock.timers.tick(4 * 60 * 1000);
    assert.equal(send.mock.callCount(), 0);
    t.mock.timers.tick(60 * 1000);
    for (let i = 0; i < 20; i++) await Promise.resolve();

    const calls = send.mock.calls.map((c: any) => c.arguments[0]);
    assert.deepEqual(calls.map((c: any) => c.userId).sort(), ['bob', 'cara']);
    assert.equal(calls[0].type, 'crew_update');
    assert.equal(calls[0].title, 'Crew update');
    assert.equal(calls[0].body, 'Alice9 updated their picks.');
    // send() drops the push for a crewmate who blocked the picker.
    assert.equal(calls[0].actorId, 'user-1');
    // Push links are absolute web URLs so one link opens on web and on mobile.
    assert.equal(calls[0].data.deepLink, 'https://festie.example/compare');
    assert.equal(calls[0].threadId, 'crew-fest-1');
    emitter.flushAll();
  });

  it('toCrew leaves out the user rooms it is given, and sends to the whole room without them', () => {
    const except = mock.fn((_rooms: string[]) => ({ emit: mock.fn() }));
    const emit = mock.fn();
    const io = { to: mock.fn(() => ({ emit, except })), emit: mock.fn() };
    const emitter = createSocketEmitter(defaultDeps({ io }));
    emitter.toCrew('c1', 'location:peer-update', { a: 1 }, ['u2', 'u3']);
    assert.deepEqual(except.mock.calls[0]!.arguments[0], ['user:u2', 'user:u3']);
    emitter.toCrew('c1', 'location:peer-update', { a: 1 });
    assert.equal(except.mock.callCount(), 1);
    assert.equal(emit.mock.callCount(), 1);
  });

  it('clearBlockCache drops the cached skip list on every socket of the user', async () => {
    const sockets = [{ data: { blockedRooms: ['user:x'] } }, { data: { blockedRooms: [] } }];
    const io = { to: mock.fn(), emit: mock.fn(), in: mock.fn(() => ({ fetchSockets: async () => sockets })) };
    const emitter = createSocketEmitter(defaultDeps({ io }));
    await emitter.clearBlockCache('u1');
    assert.equal((io.in.mock.calls[0] as any).arguments[0], 'user:u1');
    assert.ok(sockets.every((s) => !('blockedRooms' in s.data)));
  });

  it('queues the crew pick push without a provider but sends no silent sync', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const send = mock.fn(async (_a: any) => ({ sent: 0, reason: 'firebase_not_configured' }));
    const sendSilentSync = mock.fn(async () => ({ sent: 0 }));
    const stores = crewStores({ c1: ['user-1', 'user-2'] });
    const emitter = createSocketEmitter(
      defaultDeps({ notificationService: { isConfigured: false, send, sendSilentSync }, stores }),
    );
    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', name: 'Alice', userId: 'user-1', picks: {} },
      user: {},
      changedFields: { picks: true },
    });
    t.mock.timers.tick(10 * 60 * 1000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.deepEqual(send.mock.calls.map((c: any) => c.arguments[0].userId), ['user-2']);
    assert.equal(sendSilentSync.mock.callCount(), 0);
    emitter.flushAll();
  });

  it('skips crewmates who muted the festival crew topic and sends nothing without crews', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const send = mock.fn(async (_a: any) => ({ sent: 1 }));
    let crews: any[] = [{ id: 'c1' }];
    const stores = {
      crews: {
        listByUserAndFestival: async () => crews,
        getMembersForCrews: async () => new Map([['c1', [{ userId: 'user-1' }, { userId: 'bob' }, { userId: 'cara' }]]]),
      },
      topicSubscriptions: { getUnsubscribedUsers: async () => ['cara'] },
    };
    const emitter = createSocketEmitter({ ...defaultDeps({ notificationService: { isConfigured: true, send } }), stores });
    const save = () => emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', name: 'Alice', userId: 'user-1', picks: {} },
      user: {},
      changedFields: { picks: true },
    });
    save();
    t.mock.timers.tick(5 * 60 * 1000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.deepEqual(send.mock.calls.map((c: any) => c.arguments[0].userId), ['bob']);

    crews = [];
    save();
    t.mock.timers.tick(5 * 60 * 1000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.equal(send.mock.callCount(), 1);
    emitter.flushAll();
  });

  it('sends the picks push only to crew-mates, with a compare link', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const send = mock.fn(async (_a: any) => ({ sent: 1 }));
    const notificationService = { isConfigured: true, send };
    const stores = crewStores({ c1: ['user-1', 'user-2'], c2: ['user-2', 'user-3'] });
    const emitter = createSocketEmitter(defaultDeps({ io, notificationService, stores }));

    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', name: 'Alice', userId: 'user-1', picks: {} },
      user: {},
      changedFields: { picks: true },
    });

    t.mock.timers.tick(5 * 60 * 1000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const calls = send.mock.calls.map((c: any) => c.arguments[0]);
    assert.deepEqual(calls.map((c: any) => c.userId).sort(), ['user-2', 'user-3']);
    for (const call of calls) {
      assert.equal(call.type, 'crew_update');
      assert.equal(call.data.festivalId, 'fest-1');
      assert.equal(call.data.deepLink, 'https://festie.example/compare');
    }
    assert.deepEqual(stores.crews.listByUserAndFestival.mock.calls[0]!.arguments, ['user-1', 'fest-1']);
    emitter.flushAll();
  });

  it('sends no visible picks push when the user has no crew', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const send = mock.fn(async () => ({ sent: 1 }));
    const sendSilentSync = mock.fn(async () => {});
    const notificationService = { isConfigured: true, send, sendSilentSync };
    const emitter = createSocketEmitter(defaultDeps({ io, notificationService, stores: crewStores({}) }));

    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', name: 'Alice', userId: 'user-1', picks: {} },
      user: {},
      changedFields: { picks: true },
    });

    assert.equal(sendSilentSync.mock.callCount(), 0, 'silent sync waits for the coalesce window');
    t.mock.timers.tick(SILENT_SYNC_COALESCE_MS);
    assert.equal(sendSilentSync.mock.callCount(), 1, 'silent sync still runs');
    t.mock.timers.tick(5 * 60 * 1000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.equal(send.mock.callCount(), 0);
    assert.equal(sendSilentSync.mock.callCount(), 1);
    emitter.flushAll();
  });

  it('coalesces pick changes into one silent sync per festival per window', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const sendSilentSync = mock.fn(async (_a: any) => {});
    const emitter = createSocketEmitter(
      defaultDeps({ notificationService: { isConfigured: true, sendSilentSync }, stores: crewStores({}) }),
    );
    const pick = (festivalId: string, userId: string) =>
      emitter.profileUpdated({
        profile: { festivalId, id: `prof-${userId}`, name: userId, userId, picks: {} },
        user: {},
        changedFields: { picks: true },
      });

    for (let i = 0; i < 10; i++) pick('fest-1', ['u1', 'u2', 'u3'][i % 3]!);
    t.mock.timers.tick(SILENT_SYNC_COALESCE_MS - 1);
    assert.equal(sendSilentSync.mock.callCount(), 0);
    t.mock.timers.tick(1);
    assert.equal(sendSilentSync.mock.callCount(), 1);
    assert.deepEqual(sendSilentSync.mock.calls[0]!.arguments[0], { festivalId: 'fest-1', syncType: 'profiles' });

    pick('fest-1', 'u1');
    pick('fest-2', 'u4');
    pick('fest-2', 'u5');
    t.mock.timers.tick(SILENT_SYNC_COALESCE_MS);
    assert.deepEqual(
      sendSilentSync.mock.calls.slice(1).map((c: any) => c.arguments[0].festivalId).sort(),
      ['fest-1', 'fest-2'],
    );
    emitter.flushAll();
  });

  it('flushAll cancels a pending silent sync', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const sendSilentSync = mock.fn(async () => {});
    const emitter = createSocketEmitter(
      defaultDeps({ notificationService: { isConfigured: true, sendSilentSync }, stores: crewStores({}) }),
    );
    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', name: 'Alice', userId: 'user-1', picks: {} },
      user: {},
      changedFields: { picks: true },
    });
    emitter.flushAll();
    t.mock.timers.tick(SILENT_SYNC_COALESCE_MS);
    assert.equal(sendSilentSync.mock.callCount(), 0);
  });

  it('logs and never throws when the crew lookup fails', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const log = makeLog();
    const send = mock.fn(async () => ({ sent: 1 }));
    const stores = {
      crews: {
        listByUserAndFestival: mock.fn(async () => {
          throw new Error('db down');
        }),
      },
    };
    const emitter = createSocketEmitter(
      defaultDeps({ log, notificationService: { isConfigured: true, send }, stores }),
    );

    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', name: 'Alice', userId: 'user-1', picks: {} },
      user: {},
      changedFields: { picks: true },
    });

    t.mock.timers.tick(5 * 60 * 1000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.equal(send.mock.callCount(), 0);
    assert.ok(log.warn.mock.calls.some((c: any) => c.arguments[0] === 'crew push failed'));
    emitter.flushAll();
  });

  it('does not trigger push when picks did not change', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const sendToOfflineUsers = mock.fn(async () => {});
    const notificationService = { isConfigured: true, sendToOfflineUsers };
    const emitter = createSocketEmitter(defaultDeps({ io, notificationService }));

    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', name: 'Alice', userId: 'user-1' },
      user: {},
      changedFields: {},
    });

    await advance(t, 50);
    assert.equal(sendToOfflineUsers.mock.callCount(), 0);
    emitter.flushAll();
  });
});

describe('emitter: notes stay private', () => {
  it("sends a changed note to the author's devices only, and only when a note changed", async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const stores = { crews: { listByUserAndFestival: async () => [{ id: 'crew-1' }], getMembersForCrews: async () => new Map() } };
    const emitter = createSocketEmitter(defaultDeps({ io, stores }));
    const profile = { id: 'prof-1', festivalId: 'fest-1', userId: 'user-1', name: 'Alice', picks: { s1: 'must' }, notes: { s1: 'the tent key' } };
    const pickChange = { set: { s1: 'must' }, remove: [] };

    // A pick write inside the same batch must not hide the note change, on either crew frame.
    emitter.profileUpdated({ profile, user: {}, pickChange: { set: {}, remove: [] }, changedFields: { notes: true } });
    emitter.profileUpdated({ profile, user: {}, pickChange, changedFields: { picks: true } });
    emitter.profileUpdated({ profile, user: {}, changedFields: { notes: true } });
    await advance(t, 200);
    await advance(t, 200);
    assert.deepEqual(io._rooms['user:user-1'].map((args: any) => args[1].notes), [{ s1: 'the tent key' }]);

    emitter.profileUpdated({ profile, user: {}, pickChange, changedFields: { picks: true } });
    await advance(t, 200);
    assert.equal(io._rooms['user:user-1'].length, 2);
    assert.equal('notes' in JSON.parse(JSON.stringify(io._rooms['user:user-1'][1][1])), false);

    const others = Object.entries(io._rooms).filter(([room]) => room !== 'user:user-1');
    assert.ok(others.some(([, emits]: any) => emits.length > 0), 'the crew got its frames');
    assert.ok(!JSON.stringify(others).includes('tent key'));
    assert.ok(!JSON.stringify(others).includes('notes'));
  });

  it('keeps the note in a batch that ends with a pick write', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));
    const profile = { id: 'prof-1', festivalId: 'fest-1', userId: 'user-1', name: 'Alice', picks: { s1: 'must' }, notes: { s1: 'the tent key' } };

    emitter.profileUpdated({ profile, user: {}, pickChange: { set: {}, remove: [] }, changedFields: { notes: true } });
    emitter.profileUpdated({ profile, user: {}, pickChange: { set: { s1: 'must' }, remove: [] }, changedFields: { picks: true } });
    await advance(t, 200);
    assert.deepEqual(io._rooms['user:user-1'].map((args: any) => args[1].notes), [{ s1: 'the tent key' }]);
  });
});

describe('emitter: profileDeleted', () => {
  it('emits profile:deleted and cancels pending batch', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    // Queue an update (creates a pending batch)
    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', name: 'Alice', picks: {} },
      user: {},
    });

    // Immediately delete — should cancel the batch
    emitter.profileDeleted({ festivalId: 'fest-1', profileId: 'prof-1' });

    const emitted = io._rooms['fest-1'] || [];
    // Should have the delete event
    const deleteEvent = emitted.find((e: any) => e[0] === 'profile:deleted');
    assert.ok(deleteEvent, 'should emit profile:deleted');
    assert.equal(deleteEvent[1].profileId, 'prof-1');

    // Cross the window — the cancelled trailing flush should NOT fire
    await advance(t, 300);
    const updateEvents = (io._rooms['fest-1'] || []).filter((e: any) => e[0] === 'profile:updated');
    assert.equal(updateEvents.length, 0, 'batched update should have been cancelled');
    emitter.flushAll();
  });
});

describe('emitter: festivalCreated', () => {
  it('emits festival:created globally with event version', () => {
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    emitter.festivalCreated({ id: 'fest-1', name: 'Coachella' });

    assert.equal(io.emit.mock.callCount(), 1);
    const args = io.emit.mock.calls[0]!.arguments;
    assert.equal(args[0], 'festival:created');
    assert.equal(args[1]._v, 1);
    assert.equal(args[1].id, 'fest-1');
    assert.equal(args[1].name, 'Coachella');
  });
});

describe('emitter: festivalUpdated', () => {
  it('emits festival:updated globally', () => {
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    emitter.festivalUpdated({ festival: { id: 'fest-1', name: 'EDC' } });

    assert.equal(io.emit.mock.callCount(), 1);
    assert.equal(io._globalEmits[0][0], 'festival:updated');
    assert.equal(io._globalEmits[0][1].id, 'fest-1');
  });

  it('sends no visible push, only the silent sync', async () => {
    const sendToOfflineUsers = mock.fn(async () => {});
    const send = mock.fn(async () => {});
    const sendSilentSync = mock.fn(async () => {});
    const notificationService = { isConfigured: true, sendToOfflineUsers, send, sendSilentSync };
    const emitter = createSocketEmitter(defaultDeps({ notificationService }));

    emitter.festivalUpdated({ festival: { id: 'fest-1', name: 'EDC' } });

    await flushMicrotasks();
    assert.equal(sendToOfflineUsers.mock.callCount(), 0);
    assert.equal(send.mock.callCount(), 0);
    assert.equal(sendSilentSync.mock.callCount(), 1);
  });
});

describe('emitter: scheduleChanged', () => {
  const slot = (startTime: string) => ({ dayLabel: 'Sat', dayKey: 'sat', startTime, endTime: null, stageName: 'Sahara', stageId: 'sahara' });
  const festival = { id: 'fest-1', name: 'EDC' };

  it('skips topic-muted users and links one moved set to /set/{id}', async () => {
    const send = mock.fn(async (_args: any) => ({ sent: 1 }));
    const getUnsubscribedUsers = mock.fn(async () => new Set(['u2']));
    const emitter = createSocketEmitter(
      defaultDeps({
        notificationService: { isConfigured: true, send },
        stores: { topicSubscriptions: { getUnsubscribedUsers } },
      }),
    );

    await emitter.scheduleChanged({
      festival,
      changes: [{ kind: 'moved', setId: 'set-1', artist: 'Peggy Gou', before: slot('22:00'), after: slot('23:30') }],
      pickersBySet: new Map([['set-1', ['u1', 'u2']]]),
    });

    assert.deepEqual(getUnsubscribedUsers.mock.calls[0]!.arguments, ['fest-1', 'schedule']);
    assert.equal(send.mock.callCount(), 1);
    const call = send.mock.calls[0]!.arguments[0];
    assert.equal(call.userId, 'u1');
    assert.equal(call.type, 'schedule_change');
    assert.equal(call.title, 'Peggy Gou moved');
    assert.equal(call.threadId, 'schedule-set-1');
    assert.deepEqual(call.data, {
      festivalId: 'fest-1',
      setId: 'set-1',
      deepLink: 'https://festie.example/set/set-1',
    });
  });

  it('still sends the alert, which writes the inbox row, when no push provider is configured', async () => {
    const send = mock.fn(async (_args: any) => ({ sent: 0, reason: 'firebase_not_configured' }));
    const emitter = createSocketEmitter(defaultDeps({ notificationService: { isConfigured: false, send } }));

    const result = await emitter.scheduleChanged({
      festival,
      changes: [{ kind: 'moved', setId: 'set-1', artist: 'Peggy Gou', before: slot('22:00'), after: slot('23:30') }],
      pickersBySet: new Map([['set-1', ['u1']]]),
    });

    assert.equal(send.mock.callCount(), 1);
    assert.equal(send.mock.calls[0]!.arguments[0].userId, 'u1');
    assert.deepEqual(result, { ok: true });
  });

  it('links a removal to /picks', async () => {
    const send = mock.fn(async (_args: any) => ({ sent: 1 }));
    const emitter = createSocketEmitter(defaultDeps({ notificationService: { isConfigured: true, send } }));

    await emitter.scheduleChanged({
      festival,
      changes: [{ kind: 'removed', setId: 'set-1', artist: 'Peggy Gou' }],
      pickersBySet: new Map([['set-1', ['u1']]]),
    });

    assert.equal(send.mock.calls[0]!.arguments[0].data.deepLink, 'https://festie.example/picks');
    assert.equal(send.mock.calls[0]!.arguments[0].data.setId, undefined);
  });

  it('logs a failed send and keeps sending the rest', async () => {
    const log = makeLog();
    const send = mock.fn(async (args: any) => {
      if (args.userId === 'u1') throw new Error('fcm down');
      return { sent: 1 };
    });
    const emitter = createSocketEmitter(defaultDeps({ log, notificationService: { isConfigured: true, send } }));

    await emitter.scheduleChanged({
      festival,
      changes: [{ kind: 'removed', setId: 'set-1', artist: 'A' }],
      pickersBySet: new Map([['set-1', ['u1', 'u2']]]),
    });

    assert.equal(send.mock.callCount(), 2);
    assert.equal(log.warn.mock.callCount(), 1);
  });
});

describe('emitter: festivalDeleted', () => {
  it('emits festival:deleted globally', () => {
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    emitter.festivalDeleted({ id: 'fest-1' });

    assert.equal(io.emit.mock.callCount(), 1);
    assert.equal(io._globalEmits[0][0], 'festival:deleted');
    assert.equal(io._globalEmits[0][1].id, 'fest-1');
  });
});

describe('emitter: generic fan-out', () => {
  it('sends the caller payload unchanged to crew rooms, explicit rooms and everyone', () => {
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    emitter.toCrew('c1', 'crew:x', { crewId: 'c1' });
    emitter.toRoom('fest-1', 'profile:deleted', { profileId: 'p1' });
    emitter.broadcast('server:draining', { message: 'bye' });

    assert.deepEqual(io._rooms['crew:c1'], [['crew:x', { crewId: 'c1' }]]);
    assert.deepEqual(io._rooms['fest-1'], [['profile:deleted', { profileId: 'p1' }]]);
    assert.deepEqual(io._globalEmits, [['server:draining', { message: 'bye' }]]);
  });
});

describe('emitter: flushAll', () => {
  it('flushes all pending batched profile updates', async () => {
    const io = makeIo();
    const stores = {
      crews: { listByUserAndFestival: async (_userId: string, festivalId: string) => [{ id: `c-${festivalId}` }] },
    };
    const emitter = createSocketEmitter(defaultDeps({ io, stores }));

    // Queue two profile updates for different profiles
    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'u1', name: 'Alice', picks: {} },
      user: {},
    });
    emitter.profileUpdated({
      profile: { festivalId: 'fest-2', id: 'prof-2', userId: 'u2', name: 'Bob', picks: {} },
      user: {},
    });

    // Flush immediately (before the window closes); the crew lookup resolves on the next ticks.
    await emitter.flushAll();

    for (const [user, crew] of [['u1', 'c-fest-1'], ['u2', 'c-fest-2']]) {
      assert.equal((io._rooms['user:' + user] || []).length, 1, `${user} author devices should have been flushed`);
      assert.equal((io._rooms['crew:' + crew] || []).length, 1, `${crew} should have been flushed`);
    }
  });
});

describe('emitter: flushAll awaits the crew lookup', () => {
  it('resolves only after a slow lookup has emitted', async () => {
    const io = makeIo();
    const stores = {
      crews: {
        listByUserAndFestival: async () => {
          await new Promise((r) => setTimeout(r, 30));
          return [{ id: 'c1' }];
        },
      },
    };
    const emitter = createSocketEmitter(defaultDeps({ io, stores }));
    emitter.profileUpdated({
      profile: { festivalId: 'fest-1', id: 'prof-1', userId: 'u1', name: 'Alice', picks: {} },
      user: {},
    });
    await emitter.flushAll();
    assert.equal((io._rooms['crew:c1'] || []).length, 1);
    assert.equal((io._rooms['user:u1'] || []).length, 1);
  });
});

describe('emitter: crew events', () => {
  it('emits crew:expense-added to the crew room', () => {
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    emitter.crewExpenseAdded({ crewId: 'crew-1', expense: { amount: 50 } });

    assert.equal(io.to.mock.callCount(), 1);
    assert.deepEqual(io.to.mock.calls[0]!.arguments, ['crew:crew-1']);
  });

  it('emits crew:expense-deleted to the crew room', () => {
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    emitter.crewExpenseDeleted({ crewId: 'crew-1', expenseId: 'exp-1' });

    const emitted = io._rooms['crew:crew-1'];
    assert.ok(emitted);
    assert.equal(emitted[0][0], 'crew:expense-deleted');
    assert.equal(emitted[0][1].expenseId, 'exp-1');
  });

  it('emits crew:expense-updated to the crew room', () => {
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    emitter.crewExpenseUpdated({ crewId: 'crew-1', expense: { id: 'exp-1' } });

    const emitted = io._rooms['crew:crew-1'];
    assert.ok(emitted);
    assert.equal(emitted[0][0], 'crew:expense-updated');
    assert.deepEqual(emitted[0][1], { _v: 1, crewId: 'crew-1', expense: { id: 'exp-1' } });
  });

  it('emits crew:activity to the crew room', () => {
    const io = makeIo();
    const emitter = createSocketEmitter(defaultDeps({ io }));

    emitter.crewActivityLogged({ crewId: 'crew-1', item: { action: 'joined' } });

    const emitted = io._rooms['crew:crew-1'];
    assert.ok(emitted);
    assert.equal(emitted[0][0], 'crew:activity');
    assert.deepEqual(emitted[0][1].item, { action: 'joined' });
  });
});

describe('emitter: EVENT_VERSION', () => {
  it('is exposed as a property on the emitter', () => {
    const emitter = createSocketEmitter(defaultDeps());
    assert.equal(emitter.EVENT_VERSION, 1);
    emitter.flushAll();
  });
});
