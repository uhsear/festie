import assert from 'node:assert/strict';
import { describe, it, mock, beforeEach } from 'node:test';

// We test exported functions directly, mocking ioredis at the boundary.
import {
  createRedisClient,
  createRedisRateLimiter,
  createRedisPresenceStore,
  createCacheInvalidationBus,
  redisRateCheck,
  redisRetryDelay,
  shouldReconnectOnError,
  isTransientRedisError,
  COMMAND_TIMEOUT_MS,
} from '../lib/redis.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Build a fake Redis client with chainable pipeline. */
function fakePipeline(results: any) {
  return {
    incr() {
      return this;
    },
    pttl() {
      return this;
    },
    hdel() {
      return this;
    },
    async exec() {
      return results;
    },
  };
}

function fakeRedis(overrides: any = {}) {
  const store = new Map();
  return {
    pipeline(results: any) {
      return fakePipeline(
        overrides.pipelineResults || [
          [null, 1],
          [null, -1],
        ],
      );
    },
    async incr(key: string) {
      const v = (store.get(key) || 0) + 1;
      store.set(key, v);
      return v;
    },
    async pexpire() {
      return 1;
    },
    async hset(key: string, field: string, val: any) {
      if (!store.has(key)) store.set(key, {});
      store.get(key)[field] = val;
    },
    async hdel(key: string, field: string) {
      if (store.has(key)) delete store.get(key)[field];
    },
    async hgetall(key: string) {
      return store.get(key) || {};
    },
    async expire() {
      return 1;
    },
    async get(key: string) {
      return store.get(key) || null;
    },
    async setex(key: string, ttl: number, val: any) {
      store.set(key, val);
    },
    async del(key: string) {
      store.delete(key);
    },
    async publish() {
      return 1;
    },
    async subscribe() {},
    async unsubscribe() {},
    disconnect() {},
    duplicate(opts: any) {
      return {
        on(evt: string, cb: any) {
          if (evt === 'message') this._msgCb = cb;
        },
        subscribe(ch1: any, ch2: any, cb: any) {
          if (cb) cb(null);
        },
        async unsubscribe() {},
        disconnect() {},
        _msgCb: null as any,
      };
    },
    on() {},
    status: 'ready',
    _store: store,
    ...overrides,
  };
}

// ─── createRedisRateLimiter ──────────────────────────────────────────────────

describe('redis: createRedisRateLimiter', () => {
  it('returns null when redis is null', () => {
    const limiter = createRedisRateLimiter(null, { windowMs: 60000, maxRequests: 10 });
    assert.equal(limiter, null);
  });

  it('check returns not-limited for first request', async () => {
    const redis = fakeRedis({
      pipelineResults: [
        [null, 1],
        [null, -1],
      ],
    });
    const limiter = createRedisRateLimiter(redis, { windowMs: 60000, maxRequests: 10, prefix: 'test' });
    const result = await limiter!.check('127.0.0.1');
    assert.equal(result.limited, false);
    assert.equal(result.remaining, 9);
    assert.equal(result.resetMs, 60000);
  });

  it('check sets the expiry on the first request', async () => {
    const pexpireCalled: { key: string; ms: number }[] = [];
    const redis = fakeRedis({
      async pexpire(key: string, ms: number) {
        pexpireCalled.push({ key, ms });
        return 1;
      },
    });
    const limiter = createRedisRateLimiter(redis, { windowMs: 30000, maxRequests: 10, prefix: 'exp' });
    await limiter!.check('ip1');
    assert.ok(pexpireCalled.length > 0);
    assert.equal(pexpireCalled[0]!.ms, 30000);
  });

  it('counts repeated hits on one key with INCR then PTTL, setting the expiry once', async () => {
    const redis = semanticRedis({ now: 1_000 });
    const limiter = createRedisRateLimiter(redis as any, { windowMs: 60000, maxRequests: 2, prefix: 'test2' });
    const out = [];
    for (let hit = 1; hit <= 3; hit++) out.push(await limiter!.check('user1'));
    assert.deepEqual(
      out.map((r) => [r.limited, r.remaining]),
      [
        [false, 1],
        [false, 0],
        [true, 0],
      ],
    );
    const hit = [
      ['incr', 'test2:user1'],
      ['pttl', 'test2:user1'],
    ];
    assert.deepEqual(redis.calls, [...hit, ['pexpire', 'test2:user1', 60000], ...hit, ...hit]);
  });

  it('check returns limited when count exceeds max', async () => {
    const redis = fakeRedis({
      pipelineResults: [
        [null, 11],
        [null, 45000],
      ],
    });
    const limiter = createRedisRateLimiter(redis, { windowMs: 60000, maxRequests: 10, prefix: 'test' });
    const result = await limiter!.check('127.0.0.1');
    assert.equal(result.limited, true);
    assert.equal(result.remaining, 0);
  });

  it('check returns not-limited with resetMs from TTL', async () => {
    const redis = fakeRedis({
      pipelineResults: [
        [null, 5],
        [null, 30000],
      ],
    });
    const limiter = createRedisRateLimiter(redis, { windowMs: 60000, maxRequests: 10, prefix: 'rl' });
    const result = await limiter!.check('key1');
    assert.equal(result.limited, false);
    assert.equal(result.remaining, 5);
    assert.equal(result.resetMs, 30000);
  });

  it('check fails open on Redis error', async () => {
    const redis = fakeRedis({
      pipeline() {
        return {
          incr() {
            return this;
          },
          pttl() {
            return this;
          },
          async exec() {
            throw new Error('CONN');
          },
        };
      },
    });
    const limiter = createRedisRateLimiter(redis, { windowMs: 60000, maxRequests: 10 });
    const result = await limiter!.check('key');
    assert.equal(result.limited, false);
    assert.equal(result.fallback, true);
    assert.equal(result.remaining, 10);
  });

  it('uses default prefix when none supplied', async () => {
    const redis = fakeRedis({
      pipelineResults: [
        [null, 1],
        [null, -1],
      ],
    });
    const limiter = createRedisRateLimiter(redis, { windowMs: 1000, maxRequests: 5 });
    // Just ensure it works without explicit prefix
    const result = await limiter!.check('abc');
    assert.equal(result.limited, false);
  });
});

// ─── createRedisPresenceStore ────────────────────────────────────────────────

describe('redis: createRedisPresenceStore', () => {
  it('returns null when redis is null', () => {
    assert.equal(createRedisPresenceStore(null), null);
  });

  it('setOnline + getOnline round-trips user data', async () => {
    const redis = fakeRedis();
    const store = createRedisPresenceStore(redis)!;
    await store.setOnline('fest1', 'u1', 'Alice', 'sock1');
    const online = await store.getOnline('fest1');
    assert.equal(online.length, 1);
    assert.equal(online[0].userId, 'u1');
    assert.equal(online[0].username, 'Alice');
    assert.equal(online[0].socketId, 'sock1');
    const stored = JSON.parse((await redis.hgetall('presence:fest1')).sock1);
    assert.equal(stored.userId, 'u1');
    assert.equal(stored.username, 'Alice');
    assert.equal(stored.socketId, 'sock1');
  });

  it('getOnline deduplicates by userId', async () => {
    const redis = fakeRedis();
    const store = createRedisPresenceStore(redis)!;
    await store.setOnline('fest1', 'u1', 'Alice', 'sock1');
    await store.setOnline('fest1', 'u1', 'Alice', 'sock2');
    const online = await store.getOnline('fest1');
    assert.equal(online.length, 1);
    await store.setOnline('fest1', 'u2', 'Bob', 'sock3');
    assert.equal((await store.getOnline('fest1')).length, 2);
  });

  it('setOffline removes a socket', async () => {
    const redis = fakeRedis();
    const store = createRedisPresenceStore(redis)!;
    await store.setOnline('fest1', 'u1', 'Alice', 'sock1');
    await store.setOffline('fest1', 'sock1');
    const online = await store.getOnline('fest1');
    assert.equal(online.length, 0);
    assert.equal(Object.keys(await redis.hgetall('presence:fest1')).length, 0);
  });

  it('getOnline skips corrupt JSON entries', async () => {
    const redis = fakeRedis();
    // Manually inject corrupt data
    redis._store.set('presence:fest1', {
      sock1: 'not-json{{{',
      sock2: JSON.stringify({ userId: 'u2', username: 'Bob', socketId: 'sock2' }),
    });
    const store = createRedisPresenceStore(redis)!;
    const online = await store.getOnline('fest1');
    assert.equal(online.length, 1);
    assert.equal(online[0].userId, 'u2');
  });

  it('removeBySocketId clears from multiple festivals', async () => {
    const calls: any[] = [];
    let execCalls = 0;
    const redis = fakeRedis({
      pipeline() {
        return {
          hdel(key: string, field: string) {
            calls.push({ key, field });
            return this;
          },
          async exec() {
            execCalls += 1;
            return [];
          },
        };
      },
    });
    const store = createRedisPresenceStore(redis)!;
    await store.removeBySocketId('sock1', ['fest1', 'fest2', 'fest3']);
    assert.deepEqual(calls, [
      { key: 'presence:fest1', field: 'sock1' },
      { key: 'presence:fest2', field: 'sock1' },
      { key: 'presence:fest3', field: 'sock1' },
    ]);
    assert.equal(execCalls, 1);
  });

  it('getOnline drops entries whose heartbeat is older than the TTL', async () => {
    const redis = fakeRedis();
    redis._store.set('presence:fest1', {
      stale: JSON.stringify({ userId: 'u1', username: 'Ghost', socketId: 'stale', ts: Date.now() - 121_000 }),
      fresh: JSON.stringify({ userId: 'u2', username: 'Bob', socketId: 'fresh', ts: Date.now() }),
    });
    const store = createRedisPresenceStore(redis)!;
    const online = await store.getOnline('fest1');
    assert.deepEqual(
      online.map((u: any) => u.userId),
      ['u2'],
    );
  });

  it('heartbeat re-stamps sockets and extends TTL', async () => {
    const calls: string[] = [];
    const redis = fakeRedis({
      pipeline() {
        const p: any = {
          hset(_k: string, f: string) {
            calls.push(`hset:${f}`);
            return p;
          },
          expire() {
            calls.push('expire');
            return p;
          },
          async exec() {
            return [];
          },
        };
        return p;
      },
    });
    const store = createRedisPresenceStore(redis)!;
    await store.heartbeat('fest1', [{ socketId: 's1', userId: 'u1', username: 'A' }]);
    assert.deepEqual(calls, ['hset:s1', 'expire']);
  });

  it('refresh extends TTL', async () => {
    const expireCalls: { key: string; ttl: number }[] = [];
    const redis = fakeRedis({
      async expire(key: string, ttl: number) {
        expireCalls.push({ key, ttl });
        return 1;
      },
    });
    const store = createRedisPresenceStore(redis)!;
    await store.refresh('fest1');
    assert.equal(expireCalls.length, 1);
    assert.equal(expireCalls[0]!.ttl, 120);
  });
});

// ─── createCacheInvalidationBus ──────────────────────────────────────────────

describe('redis: createCacheInvalidationBus', () => {
  it('returns null when redis is null', () => {
    const bus = createCacheInvalidationBus(null, { log: { info() {}, error() {} } });
    assert.equal(bus, null);
  });

  it('publishUserInvalidation calls redis.publish', async () => {
    let publishedChannel: string | null = null;
    const redis = fakeRedis({
      async publish(ch: string) {
        publishedChannel = ch;
        return 1;
      },
      duplicate() {
        return {
          on() {},
          subscribe(ch1: any, ch2: any, cb: any) {
            if (cb) cb(null);
          },
          async unsubscribe() {},
          disconnect() {},
        };
      },
    });
    const log = { info() {}, error() {}, warn() {}, debug() {} };
    const bus = createCacheInvalidationBus(redis, { log, onInvalidateUsers() {}, onInvalidateFestivals() {} })!;
    bus.publishUserInvalidation();
    // Allow microtask to run
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(publishedChannel, 'cache:invalidate:users');
    await bus.close();
  });

  it('publishFestivalInvalidation calls redis.publish', async () => {
    let publishedChannel: string | null = null;
    const redis = fakeRedis({
      async publish(ch: string) {
        publishedChannel = ch;
        return 1;
      },
      duplicate() {
        return {
          on() {},
          subscribe(ch1: any, ch2: any, cb: any) {
            if (cb) cb(null);
          },
          async unsubscribe() {},
          disconnect() {},
        };
      },
    });
    const log = { info() {}, error() {}, warn() {}, debug() {} };
    const bus = createCacheInvalidationBus(redis, { log, onInvalidateUsers() {}, onInvalidateFestivals() {} })!;
    bus.publishFestivalInvalidation();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(publishedChannel, 'cache:invalidate:festivals');
    await bus.close();
  });

  it('close unsubscribes and disconnects', async () => {
    let unsubCalled = false;
    let disconnectCalled = false;
    const redis = fakeRedis({
      duplicate() {
        return {
          on() {},
          subscribe(ch1: any, ch2: any, cb: any) {
            if (cb) cb(null);
          },
          async unsubscribe() {
            unsubCalled = true;
          },
          disconnect() {
            disconnectCalled = true;
          },
        };
      },
    });
    const log = { info() {}, error() {}, warn() {}, debug() {} };
    const bus = createCacheInvalidationBus(redis, { log })!;
    await bus.close();
    assert.ok(unsubCalled);
    assert.ok(disconnectCalled);
  });

  it('close tolerates unsubscribe and disconnect errors', async () => {
    const redis = fakeRedis({
      duplicate() {
        return {
          on() {},
          subscribe(ch1: any, ch2: any, cb: any) {
            if (cb) cb(null);
          },
          async unsubscribe() {
            throw new Error('already unsubscribed');
          },
          disconnect() {
            throw new Error('already disconnected');
          },
        };
      },
    });
    const log = { info() {}, error() {}, warn() {}, debug() {} };
    const bus = createCacheInvalidationBus(redis, { log })!;
    // Should not throw
    await bus.close();
  });

  it('logs a subscribe error', () => {
    const log = { info() {}, error: mock.fn(), warn() {}, debug() {} };
    const redis = fakeRedis({
      duplicate() {
        return {
          on() {},
          subscribe(ch1: any, ch2: any, cb: any) {
            if (cb) cb(new Error('subscribe failed'));
          },
          async unsubscribe() {},
          disconnect() {},
        };
      },
    });
    createCacheInvalidationBus(redis, { log });
    assert.ok(log.error.mock.callCount() > 0);
  });

  it('message handler calls onInvalidateFestivals for the festivals channel', () => {
    let festivalsCalled = false;
    let messageHandler: ((channel: string, msg: string) => void) | undefined;
    const redis = fakeRedis({
      duplicate() {
        return {
          on(event: string, cb: (channel: string, msg: string) => void) {
            if (event === 'message') messageHandler = cb;
          },
          subscribe(ch1: any, ch2: any, cb: any) {
            if (cb) cb(null);
          },
          async unsubscribe() {},
          disconnect() {},
        };
      },
    });
    const log = { info() {}, error() {}, warn() {}, debug() {} };
    createCacheInvalidationBus(redis, {
      log,
      onInvalidateFestivals: () => {
        festivalsCalled = true;
      },
    });
    messageHandler!('cache:invalidate:festivals', String(Date.now()));
    assert.ok(festivalsCalled);
  });
});

// ─── redisRateCheck ──────────────────────────────────────────────────────────

describe('redis: redisRateCheck', () => {
  it('returns fallback when redis is null', async () => {
    const result = await redisRateCheck(null, 'key', 10, 60000);
    assert.equal(result.limited, false);
    assert.equal(result.fallback, true);
    assert.equal(result.remaining, 10);
  });

  it('returns not-limited for first request', async () => {
    const redis = fakeRedis({
      pipelineResults: [
        [null, 1],
        [null, -1],
      ],
    });
    const result = await redisRateCheck(redis, 'k1', 10, 60000);
    assert.equal(result.limited, false);
    assert.equal(result.count, 1);
    assert.equal(result.remaining, 9);
  });

  it('returns limited when count exceeds max', async () => {
    const redis = fakeRedis({
      pipelineResults: [
        [null, 6],
        [null, 30000],
      ],
    });
    const result = await redisRateCheck(redis, 'k1', 5, 60000);
    assert.equal(result.limited, true);
    assert.equal(result.count, 6);
    assert.equal(result.remaining, 0);
  });

  it('sets expiry on first request (ttl < 0)', async () => {
    let expireCalled = false;
    const redis = fakeRedis({
      pipelineResults: [
        [null, 1],
        [null, -1],
      ],
      async pexpire() {
        expireCalled = true;
        return 1;
      },
    });
    await redisRateCheck(redis, 'k1', 10, 5000);
    assert.equal(expireCalled, true);
  });

  it('fails open on pipeline error', async () => {
    const redis = fakeRedis({
      pipeline() {
        return {
          incr() {
            return this;
          },
          pttl() {
            return this;
          },
          async exec() {
            throw new Error('REDIS DOWN');
          },
        };
      },
    });
    const result = await redisRateCheck(redis, 'k1', 10, 60000);
    assert.equal(result.limited, false);
    assert.equal(result.fallback, true);
  });
});

/**
 * Redis stand-in with real INCR / PTTL / PEXPIRE semantics on a controllable clock, so the rate
 * check can be driven through a window, an expiry and a key that lost its TTL. `calls` records
 * every command with its first argument (the key) and `pexpire` arguments.
 */
function semanticRedis(clock: { now: number }) {
  const keys = new Map<string, { count: number; expiresAt: number | null }>();
  const calls: Array<[string, ...any[]]> = [];
  const live = (key: string) => {
    const e = keys.get(key);
    if (e && e.expiresAt !== null && e.expiresAt <= clock.now) keys.delete(key);
    return keys.get(key);
  };
  const incr = (key: string) => {
    calls.push(['incr', key]);
    const e = live(key) ?? { count: 0, expiresAt: null };
    e.count += 1;
    keys.set(key, e);
    return e.count;
  };
  const pttl = (key: string) => {
    calls.push(['pttl', key]);
    const e = live(key);
    return !e ? -2 : e.expiresAt === null ? -1 : e.expiresAt - clock.now;
  };
  return {
    keys,
    calls,
    pipeline() {
      const queue: Array<() => number> = [];
      const p = {
        incr(key: string) {
          queue.push(() => incr(key));
          return p;
        },
        pttl(key: string) {
          queue.push(() => pttl(key));
          return p;
        },
        async exec() {
          return queue.map((fn) => [null, fn()]);
        },
      };
      return p;
    },
    async pexpire(key: string, ms: number) {
      calls.push(['pexpire', key, ms]);
      const e = live(key);
      if (e) e.expiresAt = clock.now + ms;
      return e ? 1 : 0;
    },
  };
}

describe('redis: redisRateCheck behaviour table (characterization)', () => {
  const WINDOW = 60_000;

  it('counts hits 1..max+2 in one window: limited from max+1, TTL set once on the first hit', async () => {
    const clock = { now: 1_000_000 };
    const redis = semanticRedis(clock);
    const out = [];
    for (let hit = 1; hit <= 5; hit++) {
      out.push(await redisRateCheck(redis as any, 'rl:t:k', 3, WINDOW));
      clock.now += 1000;
    }
    assert.deepEqual(
      out.map((r) => [r.limited, r.count, r.remaining, r.resetMs, r.fallback]),
      [
        [false, 1, 2, 60_000, undefined],
        [false, 2, 1, 59_000, undefined],
        [false, 3, 0, 58_000, undefined],
        [true, 4, 0, 57_000, undefined],
        [true, 5, 0, 56_000, undefined],
      ],
    );
    assert.deepEqual(redis.calls.filter((c) => c[0] === 'pexpire'), [['pexpire', 'rl:t:k', WINDOW]]);
    assert.ok(redis.calls.every((c) => c[1] === 'rl:t:k'));
  });

  it('starts a new window after the key expires', async () => {
    const clock = { now: 5_000 };
    const redis = semanticRedis(clock);
    await redisRateCheck(redis as any, 'k', 1, WINDOW);
    const limited = await redisRateCheck(redis as any, 'k', 1, WINDOW);
    assert.equal(limited.limited, true);
    clock.now += WINDOW;
    const fresh = await redisRateCheck(redis as any, 'k', 1, WINDOW);
    assert.deepEqual([fresh.limited, fresh.count, fresh.remaining, fresh.resetMs], [false, 1, 0, WINDOW]);
    assert.equal(redis.calls.filter((c) => c[0] === 'pexpire').length, 2);
  });

  it('repairs a key that lost its TTL by setting the window again', async () => {
    const clock = { now: 9_000 };
    const redis = semanticRedis(clock);
    redis.keys.set('k', { count: 7, expiresAt: null });
    const r = await redisRateCheck(redis as any, 'k', 5, 30_000);
    assert.deepEqual([r.limited, r.count, r.remaining, r.resetMs, r.fallback], [true, 8, 0, 30_000, undefined]);
    assert.deepEqual(redis.calls.filter((c) => c[0] === 'pexpire'), [['pexpire', 'k', 30_000]]);
    assert.equal(redis.keys.get('k')!.expiresAt, clock.now + 30_000);
  });

  const FALLBACK = { limited: false, count: 0, remaining: 4, resetMs: WINDOW, fallback: true };
  const offline = new Error("Stream isn't writeable and enableOfflineQueue options is false");
  const failing = (exec: () => Promise<any>) =>
    ({
      pipeline: () => ({ incr() { return this; }, pttl() { return this; }, exec }),
      pexpire: async () => 1,
    }) as any;

  const fallbackCases: Array<[string, () => any]> = [
    ['exec rejects (disconnect)', () => failing(async () => { throw offline; })],
    ['exec resolves null', () => failing(async () => null)],
    ['error tuple on INCR', () => failing(async () => [[offline, null], [null, -1]])],
    ['error tuple on PTTL', () => failing(async () => [[null, 1], [offline, null]])],
    ['error tuples on both', () => failing(async () => [[offline, null], [offline, null]])],
    ['non-numeric count (string)', () => failing(async () => [[null, '1'], [null, -1]])],
    ['missing count', () => failing(async () => [[null, undefined], [null, 30_000]])],
    [
      'PEXPIRE rejects after the first hit',
      () => ({ ...failing(async () => [[null, 1], [null, -1]]), pexpire: async () => { throw offline; } }),
    ],
  ];
  for (const [name, make] of fallbackCases) {
    it(`signals fallback, never "not limited", when ${name}`, async () => {
      assert.deepEqual(await redisRateCheck(make(), 'k', 4, WINDOW), FALLBACK);
    });
  }

  it('signals fallback without a client', async () => {
    assert.deepEqual(await redisRateCheck(null, 'k', 4, WINDOW), FALLBACK);
  });
});

// ─── Connection tuning (pure helpers) ────────────────────────────────────────

describe('redis: redisRetryDelay', () => {
  it('never returns null — the client must not enter the terminal end state', () => {
    for (const times of [1, 5, 10, 11, 100, 10_000]) {
      assert.equal(typeof redisRetryDelay(times), 'number');
    }
  });

  it('is non-negative and capped at 5000ms', () => {
    for (const times of [-5, 0, 1, 2, 24, 25, 26, 1000]) {
      const delay = redisRetryDelay(times);
      assert.ok(delay >= 0, `delay ${delay} for attempt ${times} is negative`);
      assert.ok(delay <= 5000, `delay ${delay} for attempt ${times} exceeds the 5s cap`);
    }
  });

  it('backs off monotonically until it saturates', () => {
    assert.equal(redisRetryDelay(1), 200);
    assert.equal(redisRetryDelay(2), 400);
    assert.equal(redisRetryDelay(25), 5000);
    assert.equal(redisRetryDelay(26), 5000);
    let prev = 0;
    for (let times = 1; times <= 40; times++) {
      const delay = redisRetryDelay(times);
      assert.ok(delay >= prev, `attempt ${times} backed off less than attempt ${times - 1}`);
      prev = delay;
    }
  });

  it('treats a zero/negative attempt count as the first attempt', () => {
    assert.equal(redisRetryDelay(0), 200);
    assert.equal(redisRetryDelay(-3), 200);
  });
});

describe('redis: shouldReconnectOnError', () => {
  it('reconnects on READONLY (replica after failover)', () => {
    assert.equal(shouldReconnectOnError(new Error('READONLY You can not write against a read only replica.')), true);
    assert.equal(shouldReconnectOnError(new Error('-readonly')), true);
  });

  it('does not reconnect on ordinary command errors', () => {
    assert.equal(shouldReconnectOnError(new Error('WRONGTYPE Operation against a key holding the wrong kind of value')), false);
    assert.equal(shouldReconnectOnError(new Error('ERR unknown command')), false);
  });

  it('returns a boolean (never 2) so the failed command is not resent', () => {
    // Resending would double-count a rate-limit INCR.
    assert.equal(typeof shouldReconnectOnError(new Error('READONLY')), 'boolean');
  });

  it('tolerates a malformed error object', () => {
    assert.equal(shouldReconnectOnError(undefined as any), false);
    assert.equal(shouldReconnectOnError({} as any), false);
  });
});

describe('redis: isTransientRedisError', () => {
  it('classifies connection-level codes as transient (warn, not error)', () => {
    for (const code of ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN']) {
      const err: any = new Error('connect failed');
      err.code = code;
      assert.equal(isTransientRedisError(err), true, `${code} should be transient`);
    }
  });

  it('classifies reconnect-window messages as transient', () => {
    assert.equal(isTransientRedisError(new Error('Connection is closed.')), true);
    assert.equal(isTransientRedisError(new Error('Command timed out')), true);
    assert.equal(isTransientRedisError(new Error('READONLY You can not write against a read only replica.')), true);
  });

  it('does not mask real errors', () => {
    const err: any = new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
    err.code = 'WRONGTYPE';
    assert.equal(isTransientRedisError(err), false);
    assert.equal(isTransientRedisError(new Error('NOSCRIPT No matching script')), false);
  });

  it('tolerates null/empty errors', () => {
    assert.equal(isTransientRedisError(null), false);
    assert.equal(isTransientRedisError(undefined), false);
    assert.equal(isTransientRedisError({}), false);
  });
});

describe('redis: createRedisClient', () => {
  it('returns null when explicitly disabled (no connection attempted)', () => {
    assert.equal(createRedisClient({ enabled: false }), null);
  });

  it('bounds every command with a positive timeout so callers cannot hang', () => {
    // The fail-open catches in createRedisRateLimiter / redisRateCheck
    // are only reachable if commands actually settle.
    assert.equal(typeof COMMAND_TIMEOUT_MS, 'number');
    assert.ok(COMMAND_TIMEOUT_MS > 0 && COMMAND_TIMEOUT_MS <= 5000);
  });
});

// A disconnected ioredis resolves pipeline.exec() with per-command errors rather
// than throwing, so the old code read undefined as the count and answered
// "not limited" with no fallback flag — every Redis-backed limiter failed fully
// open for the duration of an outage. Callers gate on `fallback`, so returning
// it is what routes them to the in-memory path that still enforces.
describe('redisRateCheck: a dead connection must not read as "not limited"', () => {
  it('reports fallback when the pipeline resolves with command errors', async () => {
    const deadClient: any = {
      pipeline: () => ({
        incr() {
          return this;
        },
        pttl() {
          return this;
        },
        exec: async () => [
          [new Error("Stream isn't writeable and enableOfflineQueue options is false"), null],
          [new Error("Stream isn't writeable and enableOfflineQueue options is false"), null],
        ],
      }),
    };

    const result = await redisRateCheck(deadClient, 'rl:probe:dead', 3, 60_000);
    assert.equal(result.fallback, true, 'must flag no-answer so the caller enforces in memory');
    assert.equal(result.limited, false);
  });

  it('still reports a real limit decision when the pipeline succeeds', async () => {
    const liveClient: any = {
      pipeline: () => ({
        incr() {
          return this;
        },
        pttl() {
          return this;
        },
        exec: async () => [
          [null, 4],
          [null, 30_000],
        ],
      }),
      pexpire: async () => 1,
    };

    const result = await redisRateCheck(liveClient, 'rl:probe:live', 3, 60_000);
    assert.equal(result.fallback, undefined, 'a real answer must not be flagged as fallback');
    assert.equal(result.limited, true, '4 > max 3');
  });
});
