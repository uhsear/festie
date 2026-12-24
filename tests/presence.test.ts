import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it, beforeEach, mock } from 'node:test';

import { createPresenceManager } from '../lib/presence';

// ---------------------------------------------------------------------------
// Helpers — mock factories
// ---------------------------------------------------------------------------

function makeState() {
  return { onlineUsers: new Map() };
}

function makeLog() {
  return {
    info: mock.fn(),
    warn: mock.fn(),
    debug: mock.fn(),
    error: mock.fn(),
  };
}

function makeSocket(overrides: any = {}) {
  const socket: any = {
    id: overrides.id || 'sock-1',
    data: {
      userId: overrides.userId || null,
      username: overrides.username || null,
      festivalId: overrides.festivalId || null,
      profileId: overrides.profileId || null,
      userSessionToken: overrides.userSessionToken || null,
    },
    _rooms: new Set(),
    join(room: any) { socket._rooms.add(room); },
    leave(room: any) { socket._rooms.delete(room); },
    emit: mock.fn(),
    disconnect: mock.fn(),
  };
  return socket;
}

function makeIo(sockets: any[] = []) {
  const socketMap = new Map(sockets.map((s: any) => [s.id, s]));
  const _emitted: any[] = [];
  const _byRoom: { room: any; event: string; payload: any; except?: string }[] = [];
  return {
    _emitted,
    _byRoom,
    to: mock.fn((room: any) => ({
      emit: mock.fn((...args: any[]) => {
        _emitted.push(args);
        _byRoom.push({ room, event: args[0], payload: args[1] });
      }),
      except: (except: string) => ({
        emit: (...args: any[]) => {
          _emitted.push(args);
          _byRoom.push({ room, event: args[0], payload: args[1], except });
        },
      }),
    })),
    emit: mock.fn(),
    of: mock.fn(() => ({ sockets: socketMap })),
  };
}

function makeRedisPresence(overrides: any = {}) {
  return {
    setOnline: overrides.setOnline || mock.fn(async () => {}),
    setOffline: overrides.setOffline || mock.fn(async () => {}),
    getOnline: overrides.getOnline || mock.fn(async () => []),
  };
}

function makeStores(users: any[] = [], profiles: any[] = [], membersByCrew: Record<string, string[]> = {}) {
  const byId = new Map(users.map((u: any) => [u.id, u]));
  return {
    users: {
      getAvatarsByIds: mock.fn(async (ids: string[]) => new Map(ids.filter((id) => byId.has(id)).map((id) => [id, byId.get(id)]))),
    },
    profiles: {
      getByUserId: mock.fn(async (userId: string) => profiles.filter((p: any) => p.userId === userId)),
      readAll: mock.fn(async () => profiles),
    },
    crews: {
      listByFestival: mock.fn(async () => {
        throw new Error('presence must not load every crew in the festival');
      }),
      listByUserAndFestival: mock.fn(async (userId: string) =>
        Object.keys(membersByCrew).filter((id) => membersByCrew[id]!.includes(userId)).map((id) => ({ id }))),
      listCrewmateIds: mock.fn(async (userIds: string[]) => {
        const mates = new Map<string, string[]>();
        for (const members of Object.values(membersByCrew)) {
          for (const userId of members) {
            if (userIds.includes(userId)) mates.set(userId, [...(mates.get(userId) ?? []), ...members]);
          }
        }
        return mates;
      }),
    },
  };
}

function defaultDeps(overrides: any = {}) {
  return {
    state: overrides.state || makeState(),
    redisPresence: overrides.redisPresence || null,
    redis: overrides.redis || null,
    log: overrides.log || makeLog(),
    stores: overrides.stores || makeStores(),
    buildAvatarUrl: overrides.buildAvatarUrl || ((user: any) => user?.avatarKey ? `/avatar/${user.avatarKey}` : null),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('presence: setSocketPresence', () => {
  it('adds a user to a new festival room', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');

    const room = deps.state.onlineUsers.get('fest-1');
    assert.ok(room, 'room should exist');
    assert.equal(room.size, 1);
    assert.deepEqual(room.get('sock-1'), { userId: 'user-1', username: 'alice' });
  });

  it('adds multiple users to the same festival room', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    await pm.setSocketPresence('fest-1', 'user-2', 'bob', 'sock-2');

    const room = deps.state.onlineUsers.get('fest-1');
    assert.equal(room.size, 2);
  });

  it('writes to redisPresence when available', async () => {
    const rp = makeRedisPresence();
    const deps = defaultDeps({ redisPresence: rp });
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    assert.equal(rp.setOnline.mock.callCount(), 1);
    assert.deepEqual(rp.setOnline.mock.calls[0].arguments, ['fest-1', 'user-1', 'alice', 'sock-1']);
  });

  it('rejects when redisPresence.setOnline fails but keeps in-memory state', async () => {
    const rp = makeRedisPresence({
      setOnline: mock.fn(async () => { throw new Error('redis down'); }),
    });
    const log = makeLog();
    const deps = defaultDeps({ redisPresence: rp, log });
    const pm = createPresenceManager(deps);

    await assert.rejects(pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1'), /redis down/);

    const room = deps.state.onlineUsers.get('fest-1');
    assert.equal(room.size, 1);
  });
});

describe('presence: removeSocketPresence', () => {
  it('removes a socket from the festival room and returns festivalId', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');

    const socket = makeSocket({ id: 'sock-1', festivalId: 'fest-1', userId: 'user-1' });
    const result = pm.removeSocketPresence(socket);

    assert.equal(result, 'fest-1');
    assert.equal(deps.state.onlineUsers.has('fest-1'), false, 'room should be cleaned up when empty');
    assert.equal(socket.data.festivalId, null);
  });

  it('returns null when socket has no festivalId', () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    const socket = makeSocket({ festivalId: null });
    const result = pm.removeSocketPresence(socket);
    assert.equal(result, null);
  });

  it('cleans up room map when last socket leaves', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    const socket = makeSocket({ id: 'sock-1', festivalId: 'fest-1' });
    pm.removeSocketPresence(socket);

    assert.equal(deps.state.onlineUsers.has('fest-1'), false);
  });

  it('keeps room map when other sockets remain', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    await pm.setSocketPresence('fest-1', 'user-2', 'bob', 'sock-2');

    const socket = makeSocket({ id: 'sock-1', festivalId: 'fest-1' });
    pm.removeSocketPresence(socket);

    const room = deps.state.onlineUsers.get('fest-1');
    assert.ok(room, 'room should still exist');
    assert.equal(room.size, 1);
    assert.ok(room.has('sock-2'));
  });

  it('calls redisPresence.setOffline when available', async () => {
    const rp = makeRedisPresence();
    const deps = defaultDeps({ redisPresence: rp });
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    const socket = makeSocket({ id: 'sock-1', festivalId: 'fest-1' });
    pm.removeSocketPresence(socket);

    // setOffline is fire-and-forget, give it a tick
    await new Promise((r) => setImmediate(r));
    assert.equal(rp.setOffline.mock.callCount(), 1);
  });
});

describe('presence: getPresenceList', () => {
  it('returns empty array for unknown festival', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    const result = await pm.getPresenceList('nonexistent');
    assert.deepEqual(result, []);
  });

  it('returns online users for a festival (in-memory path)', async () => {
    const deps = defaultDeps({ stores: makeStores([{ id: 'user-1', avatarKey: 'abc' }]) });
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');

    const result = await pm.getPresenceList('fest-1');
    assert.equal(result.length, 1);
    assert.equal(result[0]!.userId, 'user-1');
    assert.equal(result[0]!.username, 'alice');
    assert.equal(result[0]!.avatarUrl, '/avatar/abc');
  });

  it('deduplicates users with multiple sockets', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-2');

    const result = await pm.getPresenceList('fest-1');
    assert.equal(result.length, 1);
  });

  it('uses redis path when redisPresence is configured', async () => {
    const rp = makeRedisPresence({
      getOnline: mock.fn(async () => [{ userId: 'user-1', username: 'alice' }]),
    });
    const deps = defaultDeps({ redisPresence: rp, stores: makeStores([{ id: 'user-1', avatarKey: 'key1' }]) });
    const pm = createPresenceManager(deps);

    const result = await pm.getPresenceList('fest-1');
    assert.equal(rp.getOnline.mock.callCount(), 1);
    assert.equal(result.length, 1);
    assert.equal(result[0]!.userId, 'user-1');
    assert.equal(result[0]!.avatarUrl, '/avatar/key1');
  });

  it('falls back to local state when redis getOnline fails', async () => {
    const rp = makeRedisPresence({
      getOnline: mock.fn(async () => { throw new Error('redis down'); }),
    });
    const deps = defaultDeps({ redisPresence: rp });
    const pm = createPresenceManager(deps);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    const result = await pm.getPresenceList('fest-1');

    assert.equal(result.length, 1);
    assert.equal(result[0]!.userId, 'user-1');
  });
});

describe('presence: getPresenceList reads avatars in one batch', () => {
  const users = Array.from({ length: 50 }, (_, i) => ({ id: `user-${i}`, avatarKey: i % 2 ? `k${i}` : null }));
  const expected = users.map((u, i) => ({
    userId: u.id,
    username: `name-${i}`,
    avatarUrl: u.avatarKey ? `/avatar/${u.avatarKey}` : null,
  }));

  it('in-memory path: one getAvatarsByIds call, no getUserMap, same list as before', async () => {
    const stores = makeStores(users);
    const getUserMap = mock.fn(async () => new Map());
    const pm = createPresenceManager(Object.assign(defaultDeps({ stores }), { getUserMap }));
    for (let i = 0; i < 50; i++) await pm.setSocketPresence('fest-1', `user-${i}`, `name-${i}`, `sock-${i}`);
    // A second socket for one user must not duplicate the entry.
    await pm.setSocketPresence('fest-1', 'user-3', 'name-3', 'sock-3b');

    const result = await pm.getPresenceList('fest-1');
    assert.equal(stores.users.getAvatarsByIds.mock.callCount(), 1);
    assert.equal(getUserMap.mock.callCount(), 0);
    assert.equal(stores.users.getAvatarsByIds.mock.calls[0]!.arguments[0].length, 50);
    assert.deepEqual(result, expected);
  });

  it('redis path: one getAvatarsByIds call with unique ids, same list as before', async () => {
    const stores = makeStores(users);
    const rp = makeRedisPresence({
      getOnline: mock.fn(async () => users.map((u, i) => ({ userId: u.id, username: `name-${i}` }))),
    });
    const pm = createPresenceManager(defaultDeps({ stores, redisPresence: rp }));
    const result = await pm.getPresenceList('fest-1');
    assert.equal(stores.users.getAvatarsByIds.mock.callCount(), 1);
    assert.deepEqual(result, expected);
  });

  it('a user without a row (deleted) gets a null avatar', async () => {
    const pm = createPresenceManager(defaultDeps({ stores: makeStores([]) }));
    await pm.setSocketPresence('fest-1', 'user-gone', 'gone', 'sock-1');
    assert.deepEqual(await pm.getPresenceList('fest-1'), [{ userId: 'user-gone', username: 'gone', avatarUrl: null }]);
  });
});

describe('presence: socket join source check', () => {
  it('routes/socket.ts has no always-false existingPresence check', () => {
    const src = readFileSync(new URL('../routes/socket.ts', import.meta.url), 'utf8');
    assert.equal(src.includes('existingPresence'), false);
  });
});

describe('presence: location:update when the socket drops', () => {
  async function sendUpdate(interruptDuring: 'rate limit' | 'last lookup' | null, interruption: 'drop' | 'stop' | 'switch' = 'drop') {
    const { default: setupSocketHandlers } = await import('../routes/socket');
    const slots = new Set<string>();
    const positions = new Set<string>();
    const broadcast = mock.fn();
    const socketHandlers: Record<string, any> = {};
    const socket = Object.assign(makeSocket({ userId: 'user-1', username: 'alice' }), {
      handshake: { headers: {} },
      disconnected: false,
      on: (event: string, handler: any) => { socketHandlers[event] = handler; },
      to: () => ({ emit: () => {}, except: () => ({ emit: broadcast }) }),
    });
    const reach = (step: 'rate limit' | 'last lookup') => {
      if (step !== interruptDuring) return;
      if (interruption === 'drop') {
        socket.disconnected = true;
        socketHandlers.disconnect('transport close');
        return;
      }
      socketHandlers['location:stop']({ crewId: 'crew-1' });
      if (interruption === 'switch') {
        // What location:share leaves behind for the next crew.
        socket.data.sharingCrewId = 'crew-2';
        slots.add(socket.id);
      }
    };
    const redis = {
      pipeline() {
        const results: [null, unknown][] = [];
        const command = (run: (...args: any[]) => unknown) => (...args: any[]) => results.push([null, run(...args)]);
        return {
          incr: command(() => { reach('rate limit'); return 1; }),
          pttl: command(() => 60_000),
          zremrangebyscore: command(() => 0),
          zadd: command((_key, _score, socketId) => slots.add(socketId)),
          zcard: command(() => slots.size),
          pexpire: command(() => 1),
          hset: command((_key, userId) => positions.add(userId)),
          exec: async () => results,
        };
      },
      pexpire: async () => 1,
      zrem: async (_key: string, socketId: string) => slots.delete(socketId),
      hdel: async (_key: string, userId: string) => positions.delete(userId),
    };
    const deps = defaultDeps({ redis });
    const io = { on: (_event: string, connect: any) => connect(socket) };
    setupSocketHandlers({
      ...deps,
      ...createPresenceManager(deps),
      config: {},
      io,
      stores: {
        crews: { getMember: async () => ({ role: 'member' }) },
        moderation: { blockedIds: async () => { reach('last lookup'); return []; } },
      },
    } as any);
    Object.assign(socket.data, { crewId: 'crew-1', sharingCrewId: 'crew-1', sharingUntil: Date.now() + 60_000 });
    await socketHandlers['location:update']({ crewId: 'crew-1', lat: 41.9, lng: -87.6, capturedAt: new Date().toISOString() });
    await new Promise((r) => setImmediate(r));
    assert.equal(deps.log.error.mock.callCount(), 0);
    return { broadcasts: broadcast.mock.calls.map((c) => c.arguments[0]), positions: [...positions], slots: [...slots] };
  }

  it('a connected sharer sends and stores the position and keeps the sharing slot', async () => {
    assert.deepEqual(await sendUpdate(null), { broadcasts: ['location:peer-update'], positions: ['user-1'], slots: ['sock-1'] });
  });

  for (const step of ['rate limit', 'last lookup'] as const) {
    it(`a drop during the ${step} sends and stores nothing and leaves no sharing slot`, async () => {
      assert.deepEqual(await sendUpdate(step), { broadcasts: [], positions: [], slots: [] });
    });

    it(`a stop during the ${step} sends and stores nothing and leaves no sharing slot`, async () => {
      assert.deepEqual(await sendUpdate(step, 'stop'), { broadcasts: [], positions: [], slots: [] });
    });
  }

  it('a new share to another crew during the last lookup sends nothing to the old crew and keeps its sharing slot', async () => {
    assert.deepEqual(await sendUpdate('last lookup', 'switch'), { broadcasts: [], positions: [], slots: ['sock-1'] });
  });
});

describe('presence: clearSocketSession', () => {
  it('nullifies all session fields on a socket', () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const socket = makeSocket({
      userId: 'user-1',
      username: 'alice',
      festivalId: 'fest-1',
      profileId: 'prof-1',
      userSessionToken: 'tok-1',
    });

    pm.clearSocketSession(socket);

    assert.equal(socket.data.userId, null);
    assert.equal(socket.data.username, null);
    assert.equal(socket.data.festivalId, null);
    assert.equal(socket.data.profileId, null);
    assert.equal(socket.data.userSessionToken, null);
  });
});

describe('presence: leaveFestivalRealtime', () => {
  it('removes presence and leaves the socket.io room', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const io = makeIo();

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    const socket = makeSocket({ id: 'sock-1', festivalId: 'fest-1' });
    socket._rooms.add('fest-1');

    const result = pm.leaveFestivalRealtime(socket, io);
    assert.equal(result, 'fest-1');
    assert.equal(socket._rooms.has('fest-1'), false);
    assert.equal(socket.data.profileId, null);
  });

  it('returns null when socket has no festival', () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const io = makeIo();
    const socket = makeSocket({});

    const result = pm.leaveFestivalRealtime(socket, io);
    assert.equal(result, null);
  });

  it('adds festivalId to presenceTargets when provided', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const io = makeIo();
    const targets = new Set<string>();

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    const socket = makeSocket({ id: 'sock-1', festivalId: 'fest-1' });

    pm.leaveFestivalRealtime(socket, io, targets);
    assert.ok(targets.has('fest-1'));
  });
});

describe('presence: disconnectSocket', () => {
  it('leaves festival, clears session, and disconnects', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const io = makeIo();

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    const socket = makeSocket({
      id: 'sock-1',
      festivalId: 'fest-1',
      userId: 'user-1',
      username: 'alice',
      userSessionToken: 'tok-1',
    });

    pm.disconnectSocket(socket, io);

    assert.equal(socket.data.userId, null);
    assert.equal(socket.data.festivalId, null);
    assert.equal(socket.disconnect.mock.callCount(), 1);
    assert.deepEqual(socket.disconnect.mock.calls[0].arguments, [true]);
  });

  it('keeps the sharer id for the disconnect handler while a live share is active', () => {
    const pm = createPresenceManager(defaultDeps());
    const socket = makeSocket({ id: 'sock-1', userId: 'user-1' });
    socket.data.sharingCrewId = 'crew-1';

    pm.disconnectSocket(socket, makeIo());

    assert.equal(socket.data.userId, null);
    assert.equal(socket.data.sharingUserId, 'user-1');
  });

  it('sets no sharer id when the socket is not sharing', () => {
    const pm = createPresenceManager(defaultDeps());
    const socket = makeSocket({ id: 'sock-1', userId: 'user-1' });

    pm.disconnectSocket(socket, makeIo());

    assert.equal(socket.data.sharingUserId, undefined);
  });
});

describe('presence: disconnectUserSockets', () => {
  it('disconnects all sockets belonging to a user', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    const s1 = makeSocket({ id: 'sock-1', userId: 'user-1', festivalId: 'fest-1' });
    const s2 = makeSocket({ id: 'sock-2', userId: 'user-1', festivalId: 'fest-2' });
    const s3 = makeSocket({ id: 'sock-3', userId: 'user-2', festivalId: 'fest-1' });
    const io = makeIo([s1, s2, s3]);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    await pm.setSocketPresence('fest-2', 'user-1', 'alice', 'sock-2');

    await pm.disconnectUserSockets('user-1', io);

    assert.equal(s1.disconnect.mock.callCount(), 1);
    assert.equal(s2.disconnect.mock.callCount(), 1);
    assert.equal(s3.disconnect.mock.callCount(), 0, 'should not disconnect other users');
  });
});

describe('presence: revocation across the adapter', () => {
  it('disconnects sockets that only fetchSockets() returns', async () => {
    const pm = createPresenceManager(defaultDeps());
    const remote = makeSocket({ id: 'remote-1', userId: 'user-1' });
    const io: any = makeIo();
    io.of = mock.fn(() => ({ sockets: new Map(), fetchSockets: async () => [remote] }));

    await pm.disconnectUserSockets('user-1', io);

    assert.equal(remote.disconnect.mock.callCount(), 1);
  });

  it('falls back to local sockets when fetchSockets fails', async () => {
    const pm = createPresenceManager(defaultDeps());
    const local = makeSocket({ id: 'local-1', userId: 'user-1' });
    const io: any = makeIo([local]);
    io.of = mock.fn(() => ({
      sockets: new Map([[local.id, local]]),
      fetchSockets: async () => { throw new Error('redis down'); },
    }));

    await pm.disconnectUserSockets('user-1', io);

    assert.equal(local.disconnect.mock.callCount(), 1);
  });
});

describe('presence: disconnectUserSockets exceptToken', () => {
  it('spares the socket holding the excepted session token', async () => {
    const pm = createPresenceManager(defaultDeps());
    const keep = makeSocket({ id: 'sock-1', userId: 'user-1', festivalId: 'fest-1' });
    const drop = makeSocket({ id: 'sock-2', userId: 'user-1', festivalId: 'fest-1' });
    keep.data.userSessionToken = 'keep-token';
    drop.data.userSessionToken = 'other-token';

    await pm.disconnectUserSockets('user-1', makeIo([keep, drop]), 'keep-token');

    assert.equal(keep.disconnect.mock.callCount(), 0);
    assert.equal(drop.disconnect.mock.callCount(), 1);
  });
});

describe('presence: disconnectSessionTokens', () => {
  it('disconnects sockets matching given tokens', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    const s1 = makeSocket({ id: 'sock-1', userId: 'user-1', userSessionToken: 'tok-a', festivalId: 'fest-1' });
    const s2 = makeSocket({ id: 'sock-2', userId: 'user-1', userSessionToken: 'tok-b', festivalId: 'fest-1' });
    const io = makeIo([s1, s2]);

    await pm.disconnectSessionTokens(['tok-a'], io);

    assert.equal(s1.disconnect.mock.callCount(), 1);
    assert.equal(s2.disconnect.mock.callCount(), 0);
  });

  it('no-ops when tokens array is empty', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    const s1 = makeSocket({ id: 'sock-1', userSessionToken: 'tok-a' });
    const io = makeIo([s1]);

    await pm.disconnectSessionTokens([], io);
    assert.equal(s1.disconnect.mock.callCount(), 0);
  });

  it('no-ops when tokens is null', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    const s1 = makeSocket({ id: 'sock-1', userSessionToken: 'tok-a' });
    const io = makeIo([s1]);

    await pm.disconnectSessionTokens(null, io);
    assert.equal(s1.disconnect.mock.callCount(), 0);
  });
});

describe('presence: removeFestivalSockets', () => {
  it('removes all sockets from a given festival and cleans up state', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    const s1 = makeSocket({ id: 'sock-1', userId: 'user-1', festivalId: 'fest-1' });
    const s2 = makeSocket({ id: 'sock-2', userId: 'user-2', festivalId: 'fest-1' });
    const s3 = makeSocket({ id: 'sock-3', userId: 'user-3', festivalId: 'fest-2' });
    const io = makeIo([s1, s2, s3]);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    await pm.setSocketPresence('fest-1', 'user-2', 'bob', 'sock-2');

    await pm.removeFestivalSockets('fest-1', io);

    // Both fest-1 sockets should have received the revoked event
    assert.equal(s1.emit.mock.callCount(), 1);
    assert.deepEqual(s1.emit.mock.calls[0].arguments[0], 'festival:access-revoked');
    assert.equal(s2.emit.mock.callCount(), 1);
    assert.equal(s3.emit.mock.callCount(), 0);

    // State should be cleaned up
    assert.equal(deps.state.onlineUsers.has('fest-1'), false);
  });

  it('cleans up redis presence key when redis is available', async () => {
    const redis = { del: mock.fn(async () => {}) };
    const rp = makeRedisPresence();
    const deps = defaultDeps({ redis, redisPresence: rp });
    const pm = createPresenceManager(deps);

    const io = makeIo([]);
    await pm.removeFestivalSockets('fest-1', io);

    assert.equal(redis.del.mock.callCount(), 1);
    assert.deepEqual(redis.del.mock.calls[0]!.arguments, ['presence:fest-1']);
  });
});

describe('presence: removeProfileSockets', () => {
  it('removes sockets for a specific user+festival profile', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);

    const s1 = makeSocket({ id: 'sock-1', userId: 'user-1', festivalId: 'fest-1' });
    const s2 = makeSocket({ id: 'sock-2', userId: 'user-1', festivalId: 'fest-2' });
    const io = makeIo([s1, s2]);

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');

    await pm.removeProfileSockets({ userId: 'user-1', festivalId: 'fest-1', id: 'prof-1' }, io);

    assert.equal(s1.emit.mock.callCount(), 1);
    assert.deepEqual(s1.emit.mock.calls[0].arguments[0], 'festival:access-revoked');
    assert.equal(s2.emit.mock.callCount(), 0, 'other festival socket should not be affected');
  });

  it('no-ops when profile is null', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const io = makeIo([]);

    // Should not throw
    await pm.removeProfileSockets(null, io);
    await pm.removeProfileSockets({}, io);
  });
});

describe('presence: clearPresenceTimers', () => {
  it('clears all debounce timers without error', async () => {
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const io = makeIo();

    // Trigger debounced emitPresence to create timers
    pm.emitPresence('fest-1', io);
    pm.emitPresence('fest-2', io);

    pm.clearPresenceTimers();

    // Cleared timers must never fire the debounced emit
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(io.to.mock.callCount(), 0);
  });
});

describe('presence: emitPresence', () => {
  it('emits presence:update to the festival room after debounce', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const io = makeIo();

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');

    pm.emitPresence('fest-1', io);

    // Cross the debounce (200ms)
    t.mock.timers.tick(200);
    for (let i = 0; i < 20; i++) await Promise.resolve();

    assert.deepEqual(io._byRoom.map((c) => c.room), ['user:user-1']);
    assert.equal(io._byRoom[0]!.event, 'presence:update');
    pm.clearPresenceTimers();
  });

  it('sends each viewer only themselves and online crew mates', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const stores = makeStores([], [], { c1: ['alice', 'bob'], c2: ['cara', 'dan'] });
    const pm = createPresenceManager(defaultDeps({ stores }));
    const io = makeIo();

    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await pm.setSocketPresence('fest-1', 'cara', 'cara', 's3');
    await pm.setSocketPresence('fest-1', 'eve', 'eve', 's4');

    pm.emitPresence('fest-1', io);
    t.mock.timers.tick(200);
    for (let i = 0; i < 20; i++) await Promise.resolve();

    const seenBy = (room: string) => io._byRoom.find((c) => c.room === room)!.payload.online.map((u: any) => u.userId).sort();
    assert.deepEqual(seenBy('user:alice'), ['alice', 'bob']);
    assert.deepEqual(seenBy('user:bob'), ['alice', 'bob']);
    assert.deepEqual(seenBy('user:cara'), ['cara']);
    assert.deepEqual(seenBy('user:eve'), ['eve']);
    assert.ok(io._byRoom.every((c) => c.room !== 'fest-1'), 'never broadcast to the festival room');
    assert.ok(io._byRoom.every((c) => c.payload.festivalId === 'fest-1'), 'payload names its festival');
    pm.clearPresenceTimers();
  });

  it('coalesces rapid calls via debounce', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const deps = defaultDeps();
    const pm = createPresenceManager(deps);
    const io = makeIo();

    await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');
    pm.emitPresence('fest-1', io);
    pm.emitPresence('fest-1', io);
    pm.emitPresence('fest-1', io);

    // Cross the debounce
    t.mock.timers.tick(200);
    for (let i = 0; i < 20; i++) await Promise.resolve();

    // Should only fire once despite three calls
    assert.equal(io.to.mock.callCount(), 1, 'debounce should coalesce multiple calls');
    pm.clearPresenceTimers();
  });
});

describe('presence: emitProfileIdentity', () => {
  it('emits profile:identity to all festivals the user belongs to', async () => {
    const profiles = [
      { userId: 'user-1', festivalId: 'fest-1', id: 'prof-1' },
      { userId: 'user-1', festivalId: 'fest-2', id: 'prof-2' },
      { userId: 'user-2', festivalId: 'fest-1', id: 'prof-3' },
    ];
    const stores = makeStores([], profiles, { c1: ['user-1', 'user-2'] });
    const pm = createPresenceManager(defaultDeps({ stores }));
    const io = makeIo();

    const user = { id: 'user-1', username: 'alice', displayName: 'Alice', avatarKey: 'abc' };

    await pm.emitProfileIdentity(user, io);

    assert.equal(stores.profiles.readAll.mock.callCount(), 0);
    assert.equal(stores.profiles.getByUserId.mock.callCount(), 1);
    assert.deepEqual(stores.profiles.getByUserId.mock.calls[0]!.arguments, ['user-1']);
    const identity = { username: 'alice', name: 'Alice', avatarUrl: '/avatar/abc' };
    assert.deepEqual(io._emitted, [
      ['profile:identity', { festivalId: 'fest-1', profileId: 'prof-1', ...identity }],
      ['profile:identity', { festivalId: 'fest-2', profileId: 'prof-2', ...identity }],
    ]);
    assert.ok(io._byRoom.every((c) => Array.isArray(c.room) && c.room.includes('user:user-1') && c.room.includes('crew:c1')));
    assert.ok(io._byRoom.every((c) => c.room !== 'fest-1' && c.room !== 'fest-2'), 'never the festival room');
    pm.clearPresenceTimers();
  });
});

describe('presence: heartbeat', () => {
  it('re-stamps local sockets on an interval until timers are cleared', async () => {
    mock.timers.enable({ apis: ['setInterval'] });
    try {
      const rp: any = makeRedisPresence({});
      rp.heartbeat = mock.fn(async () => {});
      const pm = createPresenceManager(defaultDeps({ redisPresence: rp }));
      await pm.setSocketPresence('fest-1', 'user-1', 'alice', 'sock-1');

      mock.timers.tick(40_000);
      assert.equal(rp.heartbeat.mock.callCount(), 1);
      assert.deepEqual(rp.heartbeat.mock.calls[0].arguments, [
        'fest-1',
        [{ socketId: 'sock-1', userId: 'user-1', username: 'alice' }],
      ]);

      pm.clearPresenceTimers();
      mock.timers.tick(40_000);
      assert.equal(rp.heartbeat.mock.callCount(), 1);
    } finally {
      mock.timers.reset();
    }
  });

  it('falls back to the own-device room when the crew lookup fails', async () => {
    const stores = makeStores([], [{ userId: 'user-1', festivalId: 'fest-1', id: 'prof-1' }]);
    stores.crews.listByUserAndFestival = mock.fn(async () => {
      throw new Error('db down');
    });
    const pm = createPresenceManager(defaultDeps({ stores }));
    const io = makeIo();

    await pm.emitProfileIdentity({ id: 'user-1', username: 'alice', displayName: null }, io);

    assert.deepEqual(io._byRoom[0]!.room, ['user:user-1']);
    pm.clearPresenceTimers();
  });
});

describe('presence: deltas', () => {
  const ids = (list: any[]) => list.map((u: any) => u.userId).sort();

  async function setup(t: any, membersByCrew: Record<string, string[]> = { c1: ['alice', 'bob', 'cara'] }) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const stores = makeStores([], [], membersByCrew);
    const deps = defaultDeps({ stores });
    const pm = createPresenceManager(deps);
    const io = makeIo();
    const flush = async (joined?: string) => {
      io._byRoom.length = 0;
      pm.emitPresence('fest-1', io, joined);
      t.mock.timers.tick(200);
      for (let i = 0; i < 20; i++) await Promise.resolve();
      return io._byRoom;
    };
    t.after(() => pm.clearPresenceTimers());
    return { pm, io, flush, stores, deps, membersByCrew };
  }
  const to = (calls: any[], room: string, event: string, except?: string) =>
    calls.filter((c) => c.room === room && c.event === event && c.except === except);

  it('sends a snapshot to every viewer on the first flush, with no delta', async (t) => {
    const { pm, flush } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    const calls = await flush();
    assert.equal(calls.length, 2);
    assert.ok(calls.every((c) => c.event === 'presence:update' && c.except === undefined));
    assert.deepEqual(ids(calls.find((c) => c.room === 'user:alice')!.payload.online), ['alice', 'bob']);
  });

  it('a join sends the joiner a snapshot and crew mates a delta', async (t) => {
    const { pm, flush } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await flush();
    await pm.setSocketPresence('fest-1', 'cara', 'cara', 's3');
    const calls = await flush('cara');

    const caraSnapshot = to(calls, 'user:cara', 'presence:update');
    assert.equal(caraSnapshot.length, 1);
    assert.deepEqual(ids(caraSnapshot[0]!.payload.online), ['alice', 'bob', 'cara']);
    for (const mate of ['alice', 'bob']) {
      const [delta] = to(calls, `presence-delta:${mate}`, 'presence:delta');
      assert.deepEqual(delta!.payload, { festivalId: 'fest-1', online: [{ userId: 'cara', username: 'cara', avatarUrl: null }], offline: [] });
      // Legacy devices of the same viewer still get the full list.
      const [legacy] = to(calls, `user:${mate}`, 'presence:update', `presence-delta:${mate}`);
      assert.deepEqual(ids(legacy!.payload.online), ['alice', 'bob', 'cara']);
    }
  });

  it('a leave sends crew mates the id that went offline', async (t) => {
    const { pm, flush } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await flush();
    pm.removeSocketPresence({ id: 's2', data: { festivalId: 'fest-1', userId: 'bob' } } as any);
    const calls = await flush();

    const [delta] = to(calls, 'presence-delta:alice', 'presence:delta');
    assert.deepEqual(delta!.payload, { festivalId: 'fest-1', online: [], offline: ['bob'] });
    assert.equal(calls.filter((c) => c.room.includes('bob')).length, 0, 'bob is offline and gets nothing');
  });

  it('sends nothing to viewers whose list did not change', async (t) => {
    const { pm, flush } = await setup(t, { c1: ['alice', 'bob'], c2: ['cara', 'dan'] });
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'cara', 'cara', 's3');
    await flush();
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    const calls = await flush('bob');
    assert.ok(calls.every((c) => !c.room.includes('cara')), 'cara shares no crew with bob');
    assert.equal(to(calls, 'presence-delta:alice', 'presence:delta').length, 1);
    assert.equal(calls.length, 3, 'alice legacy + alice delta + bob snapshot');
  });

  it('a second tab of an online user changes nothing for crew mates', async (t) => {
    const { pm, flush } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await flush();
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2b');
    const calls = await flush('bob');
    // Only the new tab's owner gets a snapshot, so the new socket has a baseline.
    assert.deepEqual(calls.map((c) => [c.room, c.event]), [['user:bob', 'presence:update']]);
  });

  it('closing one of two tabs sends no delta', async (t) => {
    const { pm, flush } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2b');
    await flush();
    pm.removeSocketPresence({ id: 's2b', data: { festivalId: 'fest-1', userId: 'bob' } } as any);
    assert.deepEqual(await flush(), []);
  });

  it('a reconnect inside the debounce window leaves mates untouched and re-baselines the user', async (t) => {
    const { pm, flush } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await flush();
    pm.removeSocketPresence({ id: 's2', data: { festivalId: 'fest-1', userId: 'bob' } } as any);
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2-new');
    const calls = await flush('bob');
    assert.deepEqual(calls.map((c) => [c.room, c.event]), [['user:bob', 'presence:update']]);
  });

  it('a reconnect after the leave flushed announces bob again', async (t) => {
    const { pm, flush } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await flush();
    pm.removeSocketPresence({ id: 's2', data: { festivalId: 'fest-1', userId: 'bob' } } as any);
    await flush();
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2-new');
    const calls = await flush('bob');
    assert.deepEqual(ids(to(calls, 'user:bob', 'presence:update')[0]!.payload.online), ['alice', 'bob']);
    assert.deepEqual(to(calls, 'presence-delta:alice', 'presence:delta')[0]!.payload.online.map((u: any) => u.userId), ['bob']);
  });

  it('a name or avatar change reaches mates as an upsert', async (t) => {
    const users = [{ id: 'bob', avatarKey: 'v1' }];
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const deps = defaultDeps({ stores: makeStores(users, [], { c1: ['alice', 'bob'] }) });
    const pm = createPresenceManager(deps);
    t.after(() => pm.clearPresenceTimers());
    const io = makeIo();
    const flush = async () => {
      io._byRoom.length = 0;
      pm.emitPresence('fest-1', io);
      t.mock.timers.tick(200);
      for (let i = 0; i < 20; i++) await Promise.resolve();
      return io._byRoom;
    };
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await flush();
    users[0]!.avatarKey = 'v2';
    const calls = await flush();
    const [delta] = to(calls, 'presence-delta:alice', 'presence:delta');
    assert.deepEqual(delta!.payload.online, [{ userId: 'bob', username: 'bob', avatarUrl: '/avatar/v2' }]);
    assert.deepEqual(delta!.payload.offline, []);
  });

  it('a crew change adds or drops mates in the viewer delta without any presence churn', async (t) => {
    const { pm, flush, membersByCrew } = await setup(t, { c1: ['alice', 'bob'] });
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await pm.setSocketPresence('fest-1', 'cara', 'cara', 's3');
    await flush();
    membersByCrew.c1 = ['alice', 'bob', 'cara'];
    let calls = await flush();
    assert.deepEqual(to(calls, 'presence-delta:alice', 'presence:delta')[0]!.payload.online.map((u: any) => u.userId), ['cara']);
    membersByCrew.c1 = ['alice', 'bob'];
    calls = await flush();
    assert.deepEqual(to(calls, 'presence-delta:alice', 'presence:delta')[0]!.payload.offline, ['cara']);
  });

  it('a failed flush forgets the baseline so the next flush sends snapshots', async (t) => {
    const { pm, flush, stores } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await pm.setSocketPresence('fest-1', 'bob', 'bob', 's2');
    await flush();
    const real = stores.crews.listCrewmateIds;
    stores.crews.listCrewmateIds = mock.fn(async () => {
      throw new Error('db down');
    });
    await flush();
    stores.crews.listCrewmateIds = real;
    const calls = await flush();
    assert.deepEqual(calls.map((c) => c.event), ['presence:update', 'presence:update']);
    assert.ok(calls.every((c) => c.except === undefined));
  });

  it('forgets a festival once nobody is online', async (t) => {
    const { pm, flush } = await setup(t);
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1');
    await flush();
    pm.removeSocketPresence({ id: 's1', data: { festivalId: 'fest-1', userId: 'alice' } } as any);
    await flush();
    await pm.setSocketPresence('fest-1', 'alice', 'alice', 's1b');
    const calls = await flush();
    assert.deepEqual(calls.map((c) => [c.room, c.event]), [['user:alice', 'presence:update']]);
  });
});
