/**
 * location:share and location:sync event limits. No database: the handlers are
 * built with a fake io, fake stores and the real consumeSocketRateLimit.
 */
import assert from 'node:assert/strict';
import { describe, test, mock } from 'node:test';

import { createRateLimiters } from '../lib/rate-limiting.js';

const noop = () => {};
const SOCKET_JOIN_RATE_LIMIT = 12;
const SOCKET_LOCATION_SHARE_RATE_LIMIT = 5;
const SOCKET_LOCATION_SYNC_RATE_LIMIT = 7;

function buildDeps() {
  const config = {
    NODE_ENV: 'test',
    CLUSTER_SIZE: 1,
    MAX_RATE_LIMIT_ENTRIES: 10000,
    SOCKET_EVENT_WINDOW: 10_000,
    SOCKET_JOIN_RATE_LIMIT,
    SOCKET_LOCATION_SHARE_RATE_LIMIT,
    SOCKET_LOCATION_SYNC_RATE_LIMIT,
    LIVE_LOCATION_ENABLED: true,
    SOCKET_LEAVE_RATE_LIMIT: 100,
    USER_SESSION_COOKIE: 'session',
  };
  const state = {
    socketRateLimits: new Map(),
    metrics: { socketConnections: 0, peakConnections: 0, socketDisconnections: 0, socketErrors: 0 },
  };
  const { consumeSocketRateLimit } = createRateLimiters({ config, state, log: { warn: noop } });
  return {
    config,
    log: { info: noop, warn: noop, error: noop, debug: noop },
    state,
    io: {
      to: () => ({ emit: noop }),
      sockets: { adapter: { rooms: new Map() } },
      engine: { clientsCount: 1 },
      on: noop as any,
    },
    resolveSocketToken: () => 'session-tok',
    validateUserSession: mock.fn(async () => ({ userId: 'user-1', username: 'alice' })),
    stores: {
      crews: { getMember: mock.fn(async () => ({ role: 'member' })) },
      moderation: {
        blockedIds: mock.fn(async (_userId: string): Promise<string[]> => []),
        blockerIds: mock.fn(async (_userId: string): Promise<string[]> => []),
      },
    },
    disconnectSocket: noop,
    consumeSocketRateLimit,
    redis: null,
  };
}

async function connectSocket(deps: any, errors: any[] = [], broadcasts: any[] = []) {
  const { default: setupSocketHandlers } = await import('../routes/socket.js');
  let onConnection: any;
  deps.io.on = (event: string, handler: any) => {
    if (event === 'connection') onConnection = handler;
  };
  setupSocketHandlers(deps);
  const handlers: Record<string, any> = {};
  const socket = {
    id: 'socket-1',
    data: { crewId: 'crew-1', userId: 'user-1' } as any,
    handshake: { headers: {} },
    on: (event: string, handler: any) => { handlers[event] = handler; },
    to: (room: string) => ({
      emit: noop,
      except: (rooms: string[]) => ({ emit: (event: string) => broadcasts.push({ room, except: rooms, event }) }),
    }),
    emit: (event: string, payload: any) => { if (event === 'error') errors.push(payload); },
  };
  onConnection(socket);
  return handlers;
}

function emit(handler: any, data: any) {
  return new Promise<any>((resolve) => { handler(data, resolve); });
}

describe('socket event limits', () => {
  test('the 8th location:sync in one window is refused before any store call', async () => {
    const deps = buildDeps();
    const handlers = await connectSocket(deps);
    for (let i = 0; i < SOCKET_LOCATION_SYNC_RATE_LIMIT; i++) {
      const ack = await emit(handlers['location:sync'], { crewId: 'crew-1' });
      assert.equal(ack.ok, true);
    }
    const lookups = deps.validateUserSession.mock.callCount();
    const members = deps.stores.crews.getMember.mock.callCount();

    const ack = await emit(handlers['location:sync'], { crewId: 'crew-1' });
    assert.deepEqual(ack, { ok: false, peers: [], error: 'RATE_LIMITED', code: 'RATE_LIMITED' });
    assert.equal(deps.validateUserSession.mock.callCount(), lookups);
    assert.equal(deps.stores.crews.getMember.mock.callCount(), members);
  });

  test('the location:sync snapshot omits peers the requester blocked', async () => {
    const deps = buildDeps();
    const fix = (userId: string) => JSON.stringify({ crewId: 'crew-1', userId, username: userId, lat: 1, lng: 2, serverAt: new Date().toISOString() });
    (deps as any).redis = { hgetall: async () => ({ blocked: fix('blocked'), friend: fix('friend') }) };
    deps.stores.moderation.blockedIds = mock.fn(async () => ['blocked']);
    const handlers = await connectSocket(deps);
    const ack = await emit(handlers['location:sync'], { crewId: 'crew-1' });
    assert.equal(ack.ok, true);
    assert.deepEqual(ack.peers.map((peer: any) => peer.userId), ['friend']);
    assert.deepEqual((deps.stores.moderation.blockedIds.mock.calls[0] as any).arguments, ['user-1']);
  });

  test('the location:sync snapshot also omits peers who blocked the requester', async () => {
    const deps = buildDeps();
    const fix = (userId: string) => JSON.stringify({ crewId: 'crew-1', userId, username: userId, lat: 1, lng: 2, serverAt: new Date().toISOString() });
    (deps as any).redis = { hgetall: async () => ({ blocker: fix('blocker'), friend: fix('friend') }) };
    deps.stores.moderation.blockerIds = mock.fn(async () => ['blocker']);
    const handlers = await connectSocket(deps);
    const ack = await emit(handlers['location:sync'], { crewId: 'crew-1' });
    assert.deepEqual(ack.peers.map((peer: any) => peer.userId), ['friend']);
    assert.deepEqual((deps.stores.moderation.blockerIds.mock.calls[0] as any).arguments, ['user-1']);
  });

  test('a first fix on location:share leaves out the members the sharer blocked', async () => {
    const deps = buildDeps();
    deps.stores.moderation.blockedIds = mock.fn(async () => ['blocked']);
    const broadcasts: any[] = [];
    const handlers = await connectSocket(deps, [], broadcasts);
    const ack = await emit(handlers['location:share'], { crewId: 'crew-1', position: { lat: 1, lng: 2, capturedAt: new Date().toISOString() } });
    assert.deepEqual(ack, { ok: true });
    assert.deepEqual(broadcasts, [{ room: 'crew:crew-1', except: ['user:blocked'], event: 'location:peer-update' }]);
  });

  test('the 6th location:share in one window answers RATE_LIMITED before any store call', async () => {
    const deps = buildDeps();
    const handlers = await connectSocket(deps);
    for (let i = 0; i < SOCKET_LOCATION_SHARE_RATE_LIMIT; i++) {
      const ack = await emit(handlers['location:share'], { crewId: 'crew-1' });
      assert.equal(ack.ok, true);
    }
    const members = deps.stores.crews.getMember.mock.callCount();

    const ack = await emit(handlers['location:share'], { crewId: 'crew-1' });
    assert.deepEqual(ack, { ok: false, error: 'RATE_LIMITED', code: 'RATE_LIMITED' });
    assert.equal(deps.stores.crews.getMember.mock.callCount(), members);
  });

  test('location:share refuses an expired or over-long expiresAt', async () => {
    const deps = buildDeps();
    const handlers = await connectSocket(deps);
    const past = new Date(Date.now() - 1000).toISOString();
    const far = new Date(Date.now() + 13 * 3_600_000).toISOString();
    for (const expiresAt of [past, far]) {
      const ack = await emit(handlers['location:share'], { crewId: 'crew-1', expiresAt });
      assert.deepEqual(ack, { ok: false, error: 'INVALID_EXPIRY', code: 'INVALID_EXPIRY' });
    }
    const ok = await emit(handlers['location:share'], {
      crewId: 'crew-1',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    assert.equal(ok.ok, true);
  });

  test('a rejected sharing socket is removed from the per-user set', async () => {
    const deps: any = buildDeps();
    const zrem = mock.fn(async () => 1);
    deps.redis = {
      pipeline: () => {
        const p: any = { zremrangebyscore: () => p, zadd: () => p, pexpire: () => p, zcard: () => p };
        p.exec = async () => [[null, 0], [null, 1], [null, 4], [null, 1]];
        return p;
      },
      zrem,
      hset: async () => 1,
      hgetall: async () => ({}),
      expire: async () => 1,
      pexpire: async () => 1,
    };
    const handlers = await connectSocket(deps);
    const ack = await emit(handlers['location:share'], { crewId: 'crew-1' });
    assert.deepEqual(ack, { ok: false, error: 'TOO_MANY_SHARING_SOCKETS', code: 'TOO_MANY_SHARING_SOCKETS' });
    assert.equal(zrem.mock.callCount(), 1);
  });

  describe('a fix older than STALE_MS', () => {
    const minutesAgo = (n: number) => ({ lat: 1, lng: 2, capturedAt: new Date(Date.now() - n * 60_000).toISOString() });
    const sharing = async (clockKnown: boolean) => {
      const deps: any = buildDeps();
      const kv = new Map<string, string>();
      if (clockKnown) kv.set('loc:clock:user-1', '1');
      deps.redis = { get: async (k: string) => kv.get(k) ?? null, set: async (k: string, v: string) => (kv.set(k, v), 'OK') };
      const broadcasts: any[] = [];
      return { broadcasts, handlers: await connectSocket(deps, [], broadcasts) };
    };

    test('never reaches the crew once the server has seen a current fix from that person', async () => {
      const { handlers, broadcasts } = await sharing(false);
      await emit(handlers['location:share'], { crewId: 'crew-1' });
      await handlers['location:update']({ crewId: 'crew-1', ...minutesAgo(0) });
      assert.equal(broadcasts.length, 1);
      await handlers['location:update']({ crewId: 'crew-1', ...minutesAgo(40) });
      assert.equal(broadcasts.length, 1);
      const ack = await emit(handlers['location:share'], { crewId: 'crew-1', position: minutesAgo(40) });
      assert.deepEqual(ack, { ok: true });
      assert.equal(broadcasts.length, 1);
      await handlers['location:update']({ crewId: 'crew-1', ...minutesAgo(1) });
      assert.equal(broadcasts.length, 2);
    });

    test('still reaches the crew from a phone whose clock is slow', async () => {
      const { handlers, broadcasts } = await sharing(false);
      await emit(handlers['location:share'], { crewId: 'crew-1', position: minutesAgo(5) });
      await handlers['location:update']({ crewId: 'crew-1', ...minutesAgo(5) });
      assert.equal(broadcasts.length, 2);
    });

    test('is held back on a new connection too', async () => {
      const { handlers, broadcasts } = await sharing(true);
      assert.deepEqual(await emit(handlers['location:share'], { crewId: 'crew-1' }), { ok: true });
      await handlers['location:update']({ crewId: 'crew-1', ...minutesAgo(40) });
      assert.deepEqual(broadcasts, []);
    });
  });

  describe('location:update after location:share', () => {
    const fix = { crewId: 'crew-1', lat: 1, lng: 2, capturedAt: new Date().toISOString() };

    test('an update past the window accepted at share is refused', async () => {
      const deps = buildDeps();
      const errors: any[] = [];
      const handlers = await connectSocket(deps, errors);
      const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
      assert.equal((await emit(handlers['location:share'], { crewId: 'crew-1', expiresAt })).ok, true);
      const realNow = Date.now;
      Date.now = () => realNow() + 2 * 3_600_000;
      try {
        await handlers['location:update'](fix);
      } finally {
        Date.now = realNow;
      }
      assert.equal(errors.at(-1)?.code, 'INVALID_EXPIRY');
    });

    test('an update that claims a later expiresAt than the share is refused', async () => {
      const deps = buildDeps();
      const errors: any[] = [];
      const handlers = await connectSocket(deps, errors);
      const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
      await emit(handlers['location:share'], { crewId: 'crew-1', expiresAt });
      await handlers['location:update']({ ...fix, expiresAt: new Date(Date.now() + 7_200_000).toISOString() });
      assert.equal(errors.at(-1)?.code, 'INVALID_EXPIRY');
      await handlers['location:update']({ ...fix, expiresAt });
      assert.equal(errors.length, 1);
    });

    test('a share without expiresAt is bounded by the maximum window', async () => {
      const deps = buildDeps();
      const errors: any[] = [];
      const handlers = await connectSocket(deps, errors);
      await emit(handlers['location:share'], { crewId: 'crew-1' });
      const realNow = Date.now;
      Date.now = () => realNow() + 13 * 3_600_000;
      try {
        await handlers['location:update'](fix);
      } finally {
        Date.now = realNow;
      }
      assert.equal(errors.at(-1)?.code, 'INVALID_EXPIRY');
    });

    test('an accepted update refreshes the sharing-socket slot', async () => {
      const deps: any = buildDeps();
      const zadd = mock.fn();
      deps.redis = {
        pipeline: () => {
          const p: any = { zremrangebyscore: () => p, zadd: (...a: any[]) => { zadd(...a); return p; }, pexpire: () => p, zcard: () => p };
          p.exec = async () => [[null, 0], [null, 1], [null, 1], [null, 1]];
          return p;
        },
        zrem: async () => 1,
        eval: async () => [1, 0],
        hset: async () => 1,
        hgetall: async () => ({}),
        expire: async () => 1,
        pexpire: async () => 1,
        incr: async () => 1,
        set: async () => 'OK',
      };
      const errors: any[] = [];
      const handlers = await connectSocket(deps, errors);
      await emit(handlers['location:share'], { crewId: 'crew-1' });
      const afterShare = zadd.mock.callCount();
      await handlers['location:update'](fix);
      assert.equal(zadd.mock.callCount(), afterShare + 1);
    });
  });
});
