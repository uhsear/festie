import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it, beforeEach, mock } from 'node:test';
import express from 'express';

import {
  createRateLimiters,
  createPasswordResetRateLimit,
  createEmailWindowLimit,
  createAdminWriteRateLimit,
  PICK_SET_LIMIT,
  NOTE_ADD_LIMIT,
  STATUS_UPDATE_LIMIT,
  PRESENCE_UPDATE_LIMIT,
  socketEventLimits,
  clearSosActive,
  listActiveSos,
} from '../lib/rate-limiting.js';
import { redisRateCheck as realRedisRateCheck } from '../lib/redis.js';
import { sendError, ErrorCodes } from '../lib/response.js';

// Factory to create minimal deps for createRateLimiters
function makeDeps(overrides: any = {}) {
  return {
    config: {
      CLUSTER_SIZE: 1,
      RATE_LIMIT_WINDOW: 60000,
      RATE_LIMIT_MAX: 10,
      MAX_RATE_LIMIT_ENTRIES: 10000,
      AUTH_RATE_LIMIT_WINDOW: 300000,
      AUTH_RATE_LIMIT_MAX: 5,
      SOCKET_EVENT_WINDOW: 10000,
      SOCKET_CONNECT_WINDOW: 60000,
      SOCKET_CONNECT_RATE_LIMIT: 30,
      USER_SESSION_COOKIE: 'festie_session',
      ...overrides.config,
    },
    state: {
      rateLimits: new Map(),
      authRateLimits: new Map(),
      adminAuthRateLimits: new Map(),
      loginIpRateLimits: new Map(),
      routeRateLimits: new Map(),
      socketRateLimits: new Map(),
      socketConnectRateLimits: new Map(),
      userAuthRateLimits: new Map(),
      metrics: { totalRequests: 0, totalErrors: 0 },
      ...overrides.state,
    },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    getRequestIp: (req: any) => req.ip || '127.0.0.1',
    sendError: mock.fn((res: any, status: any, message: any, code: any) => {
      res._status = status;
      res._body = { message, code };
      return res;
    }),
    ErrorCodes: { RATE_LIMITED: 'RATE_LIMITED' },
    hashSessionToken: (t: string) => `hash:${t}`,
    resolveRequestToken: () => ({ token: null }),
    redisRateLimiter: null,
    redisAuthRateLimiter: null,
    redisSocketConnectLimiter: null,
    redis: null,
    redisRateCheck: null,
    ...overrides,
  };
}

// Mock request/response objects
function mockReq(overrides: any = {}) {
  return { ip: '1.2.3.4', user: null, headers: {}, path: '/api/test', ...overrides };
}

function mockRes() {
  const headers: Record<string, any> = {};
  return {
    _status: null as any,
    _body: null as any,
    _headers: headers,
    setHeader(k: string, v: any) { headers[k] = v; },
    set(k: string, v: any) { headers[k] = v; },
    status(s: number) { this._status = s; return this; },
    json(body: any) { this._body = body; return this; },
  };
}

describe('rate-limiting: createRateLimiters', () => {
  it('returns an object with expected functions', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    assert.equal(typeof rl.rateLimit, 'function');
    assert.equal(typeof rl.authRateLimit, 'function');
    assert.equal(typeof rl.loginIpRateLimit, 'function');
    assert.equal(typeof rl.adminAuthRateLimit, 'function');
    assert.equal(typeof rl.consumeSocketRateLimit, 'function');
    assert.equal(typeof rl.consumeUserAuthRateLimit, 'function');
    assert.equal(typeof rl.consumeSocketConnectRateLimit, 'function');
    assert.equal(typeof rl._getFallbackStats, 'function');
    assert.equal(typeof rl._getClusterSize, 'function');
  });

  it('reports cluster size 1 by default', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    assert.equal(rl._getClusterSize(), 1);
  });

  it('reports cluster size from config', () => {
    const deps = makeDeps({ config: { CLUSTER_SIZE: 4 } });
    const rl = createRateLimiters(deps);
    assert.equal(rl._getClusterSize(), 4);
  });

  it('initializes fallback stats to zero', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    const stats = rl._getFallbackStats();
    assert.equal(stats.global, 0);
    assert.equal(stats.scoped, 0);
    assert.equal(stats.auth, 0);
    assert.equal(stats.socket, 0);
  });
});

describe('rate-limiting: rateLimit middleware (global, in-memory fallback)', () => {
  it('allows requests under the limit', async () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit();
    const req = mockReq();
    const res = mockRes();
    let nextCalled = false;
    await middleware(req, res, () => { nextCalled = true; });
    assert.ok(nextCalled);
    assert.ok(res._headers['X-RateLimit-Limit']);
    assert.ok(res._headers['X-RateLimit-Remaining']);
  });

  it('blocks requests over the limit', async () => {
    const deps = makeDeps({ config: { RATE_LIMIT_MAX: 2 } });
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit();

    // Exhaust the limit
    for (let i = 0; i < 2; i++) {
      await middleware(mockReq(), mockRes(), () => {});
    }
    // Third request should be blocked
    const res = mockRes();
    let nextCalled = false;
    await middleware(mockReq(), res, () => { nextCalled = true; });
    assert.ok(!nextCalled);
    assert.ok(deps.sendError.mock.calls.length > 0);
  });

  it('sets Retry-After header when blocked', async () => {
    const deps = makeDeps({ config: { RATE_LIMIT_MAX: 1 } });
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit();

    await middleware(mockReq(), mockRes(), () => {});
    const res = mockRes();
    await middleware(mockReq(), res, () => {});
    assert.ok(res._headers['Retry-After']);
  });

  it('uses userId for rate limit key when user is authenticated', async () => {
    const deps = makeDeps({ config: { RATE_LIMIT_MAX: 1 } });
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit();

    // User A uses their limit
    const reqA = mockReq({ user: { userId: 'user-a' } });
    await middleware(reqA, mockRes(), () => {});

    // User B should still be allowed (different key)
    const reqB = mockReq({ user: { userId: 'user-b' } });
    let nextCalled = false;
    await middleware(reqB, mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });
});

describe('rate-limiting: scoped rateLimit middleware', () => {
  it('allows requests under scoped limit', async () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit(5, 'profiles');
    const req = mockReq();
    const res = mockRes();
    let nextCalled = false;
    await middleware(req, res, () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('blocks when scoped limit exceeded', async () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit(2, 'profiles');

    for (let i = 0; i < 2; i++) {
      await middleware(mockReq(), mockRes(), () => {});
    }
    let nextCalled = false;
    await middleware(mockReq(), mockRes(), () => { nextCalled = true; });
    assert.ok(!nextCalled);
  });
});

describe('rate-limiting: keyFromBody (per-account bucket behind a shared IP)', () => {
  const keyFromBody = (req: any) => req.body?.username;
  const run = async (mw: any, body: any) => {
    const res = mockRes();
    let passed = false;
    await mw(mockReq({ body }), res, () => { passed = true; });
    return { passed, res };
  };

  it('lets one IP try max+1 different accounts', async () => {
    const mw = createRateLimiters(makeDeps()).rateLimit(10, 'login', { keyFromBody });
    for (let i = 0; i < 11; i++) assert.ok((await run(mw, { username: `user${i}` })).passed);
  });

  it('blocks the max+1th attempt on the same account, case-insensitively', async () => {
    const mw = createRateLimiters(makeDeps()).rateLimit(10, 'login', { keyFromBody });
    for (let i = 0; i < 10; i++) assert.ok((await run(mw, { username: i % 2 ? 'Alice' : 'alice' })).passed);
    const { passed, res } = await run(mw, { username: 'ALICE' });
    assert.ok(!passed);
    assert.equal(res._body.code, 'RATE_LIMITED');
  });

  it('caps the whole IP at max * 10 across accounts', async () => {
    const mw = createRateLimiters(makeDeps()).rateLimit(10, 'login', { keyFromBody });
    for (let i = 0; i < 100; i++) assert.ok((await run(mw, { username: `user${i}` })).passed);
    assert.ok(!(await run(mw, { username: 'user-extra' })).passed);
  });

  it('falls back to the per-IP bucket when the body has no identifier', async () => {
    const mw = createRateLimiters(makeDeps()).rateLimit(10, 'login', { keyFromBody });
    for (let i = 0; i < 10; i++) assert.ok((await run(mw, {})).passed);
    assert.ok(!(await run(mw, {})).passed);
    assert.ok(!(await run(mw, { username: '   ' })).passed);
  });
});

describe('rate-limiting: enforceRateLimitMapCap', () => {
  it('evicts oldest entries when map exceeds cap', () => {
    const deps = makeDeps({ config: { MAX_RATE_LIMIT_ENTRIES: 3 } });
    const rl = createRateLimiters(deps);
    const map = new Map();
    map.set('a', { start: 1, count: 1 });
    map.set('b', { start: 2, count: 1 });
    map.set('c', { start: 3, count: 1 });
    map.set('d', { start: 4, count: 1 });
    rl.enforceRateLimitMapCap(map);
    assert.ok(map.size <= 3);
  });
});

describe('rate-limiting: consumeSocketRateLimit', () => {
  it('allows events under the limit', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    const allowed = rl.consumeSocketRateLimit('user:u1:pick', 5);
    assert.ok(allowed);
  });

  it('blocks events over the limit', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    for (let i = 0; i < 5; i++) {
      rl.consumeSocketRateLimit('user:u1:test', 5);
    }
    const allowed = rl.consumeSocketRateLimit('user:u1:test', 5);
    assert.ok(!allowed);
  });
});

describe('rate-limiting: consumeUserAuthRateLimit', () => {
  it('allows attempts under the limit', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    assert.ok(rl.consumeUserAuthRateLimit('user-1', 3));
    assert.ok(rl.consumeUserAuthRateLimit('user-1', 3));
  });

  it('blocks attempts over the limit', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    for (let i = 0; i < 3; i++) rl.consumeUserAuthRateLimit('u1', 3);
    assert.ok(!rl.consumeUserAuthRateLimit('u1', 3));
  });
});

describe('rate-limiting: consumeSocketConnectRateLimit', () => {
  it('allows connections under the limit', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    assert.ok(rl.consumeSocketConnectRateLimit('10.0.0.1')); // secret-scan: allow test address in a documentation range
  });

  it('blocks connections over the limit', () => {
    const deps = makeDeps({ config: { SOCKET_CONNECT_RATE_LIMIT: 2 } });
    const rl = createRateLimiters(deps);
    rl.consumeSocketConnectRateLimit('10.0.0.1'); // secret-scan: allow test address in a documentation range
    rl.consumeSocketConnectRateLimit('10.0.0.1'); // secret-scan: allow test address in a documentation range
    assert.ok(!rl.consumeSocketConnectRateLimit('10.0.0.1')); // secret-scan: allow test address in a documentation range
  });
});

describe('rate-limiting: cluster-aware fallback divisor', () => {
  it('divides effective max by cluster size', async () => {
    const deps = makeDeps({ config: { CLUSTER_SIZE: 4, RATE_LIMIT_MAX: 12 } });
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit();

    // 12 / 4 = 3 effective max
    for (let i = 0; i < 3; i++) {
      await middleware(mockReq(), mockRes(), () => {});
    }
    let nextCalled = false;
    await middleware(mockReq(), mockRes(), () => { nextCalled = true; });
    assert.ok(!nextCalled, 'should block after effective max reached');
  });
});

// ── Password reset rate limiter ─────────────────────────────────────────

describe('rate-limiting: createPasswordResetRateLimit', () => {
  it('allows requests under the limit', async () => {
    const limiter = createPasswordResetRateLimit({});
    const req = { body: { email: 'test@example.com' }, query: {} };
    const res = mockRes();
    let nextCalled = false;
    await limiter(req, res, () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('passes through when email is missing', async () => {
    const limiter = createPasswordResetRateLimit({});
    const req = { body: {}, query: {} };
    let nextCalled = false;
    await limiter(req, mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('keys on a URL param when paramKey is set (FND-020)', async () => {
    const limiter = createPasswordResetRateLimit({}, { paramKey: 'id' });
    const req = (id: string) => ({ body: {}, query: {}, params: { id } });
    for (let i = 0; i < 3; i++) await limiter(req('u1'), mockRes(), () => {});
    const res = mockRes();
    let nextCalled = false;
    await limiter(req('u1'), res, () => { nextCalled = true; });
    assert.ok(!nextCalled);
    assert.equal(res._status, 429);
    await limiter(req('u2'), mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('blocks after 3 attempts for same email', async () => {
    const log = { warn: mock.fn() };
    const limiter = createPasswordResetRateLimit({}, { log });
    const req = () => ({ body: { email: 'spam@test.com' }, query: {} });

    for (let i = 0; i < 3; i++) {
      await limiter(req(), mockRes(), () => {});
    }
    const res = mockRes();
    let nextCalled = false;
    await limiter(req(), res, () => { nextCalled = true; });
    assert.ok(!nextCalled);
    assert.equal(res._status, 429);
  });

  it('normalizes email to lowercase', async () => {
    const limiter = createPasswordResetRateLimit({});
    const req1 = { body: { email: 'Test@Example.com' }, query: {} };
    const req2 = { body: { email: 'test@example.com' }, query: {} };

    await limiter(req1, mockRes(), () => {});
    await limiter(req2, mockRes(), () => {});

    // Both should count toward the same bucket (2 of 3 used)
    await limiter(req1, mockRes(), () => {});
    // 4th attempt should be blocked
    let nextCalled = false;
    await limiter(req2, mockRes(), () => { nextCalled = true; });
    assert.ok(!nextCalled);
  });
});

// ── Socket event limiters ───────────────────────────────────────────────

describe('rate-limiting: socket event limiters', () => {
  beforeEach(() => {
    PICK_SET_LIMIT._reset();
    NOTE_ADD_LIMIT._reset();
    STATUS_UPDATE_LIMIT._reset();
    PRESENCE_UPDATE_LIMIT._reset();
  });

  it('PICK_SET_LIMIT allows up to 30 events', () => {
    for (let i = 0; i < 30; i++) {
      const r = PICK_SET_LIMIT.consume('user-1');
      assert.ok(r.allowed);
    }
    const r = PICK_SET_LIMIT.consume('user-1');
    assert.ok(!r.allowed);
  });

  it('NOTE_ADD_LIMIT allows up to 20 events', () => {
    for (let i = 0; i < 20; i++) {
      assert.ok(NOTE_ADD_LIMIT.consume('user-1').allowed);
    }
    assert.ok(!NOTE_ADD_LIMIT.consume('user-1').allowed);
  });

  it('each limiter is independent per userId', () => {
    for (let i = 0; i < 30; i++) PICK_SET_LIMIT.consume('user-1');
    // user-2 should still be allowed
    assert.ok(PICK_SET_LIMIT.consume('user-2').allowed);
  });

  it('returns remaining count', () => {
    const r = PICK_SET_LIMIT.consume('user-1');
    assert.equal(r.remaining, 29);
  });

  it('returns resetAt timestamp', () => {
    const r = PICK_SET_LIMIT.consume('user-1');
    assert.ok(r.resetAt > Date.now());
  });

  it('allows events when userId is null', () => {
    const r = PICK_SET_LIMIT.consume(null);
    assert.ok(r.allowed);
  });

  it('socketEventLimits exports all limiters', () => {
    assert.ok(socketEventLimits.PICK_SET_LIMIT);
    assert.ok(socketEventLimits.NOTE_ADD_LIMIT);
    assert.ok(socketEventLimits.STATUS_UPDATE_LIMIT);
    assert.ok(socketEventLimits.PRESENCE_UPDATE_LIMIT);
  });
});

// ── Admin write rate limit ──────────────────────────────────────────────

describe('rate-limiting: createAdminWriteRateLimit', () => {
  it('throws without rateLimiters', () => {
    assert.throws(() => createAdminWriteRateLimit({}, null));
    assert.throws(() => createAdminWriteRateLimit({}, {}));
  });

  it('returns a middleware function', () => {
    const deps = makeDeps();
    const rl = createRateLimiters(deps);
    const middleware = createAdminWriteRateLimit(
      { ADMIN_WRITE_RATE_LIMIT_MAX: 30 },
      rl,
    );
    assert.equal(typeof middleware, 'function');
  });
});

// ── SOS per-raiser state ────────────────────────────────────────────────

describe('rate-limiting: SOS active state', () => {
  it('listActiveSos skips an unparseable value and sorts newest first', async () => {
    const now = Date.parse('2026-07-11T22:00:00.000Z');
    const redis = {
      hgetall: async () => ({
        'user-a': JSON.stringify({ userId: 'user-a', raisedAt: '2026-07-11T21:50:00.000Z' }),
        'user-bad': '{not json',
        'user-b': JSON.stringify({ userId: 'user-b', raisedAt: '2026-07-11T21:55:00.000Z' }),
      }),
    };
    const list = await listActiveSos(redis, 'crew-1', now);
    assert.deepEqual(
      list.map((e: any) => e.userId),
      ['user-b', 'user-a'],
    );
  });

  it('listActiveSos returns [] when Redis is missing or throws', async () => {
    assert.deepEqual(await listActiveSos(null, 'crew-1', Date.now()), []);
    const redis = {
      hgetall: async () => {
        throw new Error('down');
      },
    };
    assert.deepEqual(await listActiveSos(redis, 'crew-1', Date.now()), []);
  });

  it('clearSosActive returns { unknown: true } when Redis throws', async () => {
    const redis = {
      hdel: async () => {
        throw new Error('down');
      },
    };
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-a'), { unknown: true });
  });

  it('clearSosActive reports whether that raiser was active', async () => {
    const redis = { hdel: mock.fn(async (_key: string, field: string) => (field === 'user-a' ? 1 : 0)) };
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-a'), { wasActive: true });
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-b'), { wasActive: false });
    assert.deepEqual((redis.hdel.mock.calls as any[])[0].arguments, ['sos:raisers:crew-1', 'user-a']);
  });
});

describe('rate-limiting: scoped rateLimit with unvalidated tokens', () => {
  const tokenDeps = () =>
    makeDeps({ resolveRequestToken: (req: any) => ({ token: req.headers['x-user-token'] || null }) });
  const tokenReq = (token: string) => mockReq({ headers: { 'x-user-token': token } });
  const freshToken = () => crypto.randomUUID();

  it('caps one IP that sends a new random token on every request', async () => {
    const max = 5;
    const middleware = createRateLimiters(tokenDeps()).rateLimit(max, 'join-preview');
    const statuses: any[] = [];
    for (let i = 0; i < 11 * max; i++) {
      const res = mockRes();
      await middleware(tokenReq(freshToken()), res, () => {});
      statuses.push(res._status);
    }
    assert.ok(statuses.slice(-max).every((s) => s === 429), 'last max requests are limited');
    assert.equal(statuses.slice(0, 10 * max).filter((s) => s === 429).length, 0);
  });

  it('keeps per-token buckets for many guests behind one IP', async () => {
    const max = 10;
    const middleware = createRateLimiters(tokenDeps()).rateLimit(max, 'join-preview');
    const tokens = Array.from({ length: 20 }, freshToken);
    let passed = 0;
    let lastRes: any = null;
    for (let round = 0; round < max / 2; round++) {
      for (const token of tokens) {
        lastRes = mockRes();
        await middleware(tokenReq(token), lastRes, () => { passed += 1; });
      }
    }
    assert.equal(passed, tokens.length * (max / 2));
    // The IP bucket (100 of 100 used) is closer to its limit than any token bucket.
    assert.equal(lastRes._headers['X-RateLimit-Limit'], String(max * 10));
    assert.equal(lastRes._headers['X-RateLimit-Remaining'], '0');
  });

  it('still limits a single token at max', async () => {
    const middleware = createRateLimiters(tokenDeps()).rateLimit(2, 'join-preview');
    const token = freshToken();
    for (let i = 0; i < 2; i++) await middleware(tokenReq(token), mockRes(), () => {});
    const res = mockRes();
    await middleware(tokenReq(token), res, () => {});
    assert.equal(res._status, 429);
    assert.equal(res._headers['X-RateLimit-Limit'], '2');
  });

  it('keys a signed-in user by user id, ignoring the IP ceiling', async () => {
    const deps = tokenDeps();
    const middleware = createRateLimiters(deps).rateLimit(2, 'join-preview');
    const req = () => mockReq({ user: { userId: 'u1' }, headers: { 'x-user-token': freshToken() } });
    for (let i = 0; i < 2; i++) await middleware(req(), mockRes(), () => {});
    const res = mockRes();
    await middleware(req(), res, () => {});
    assert.equal(res._status, 429);
    assert.deepEqual([...deps.state.routeRateLimits.keys()], ['join-preview:user:u1']);
  });

  it('skips the IP ceiling at an app-level mount, where signed-in sessions arrive without req.user', async () => {
    const max = 3;
    const deps = tokenDeps();
    // Mounted as lib/middleware.ts mounts /api/v1/crews: before userAuth, so req.user is unset.
    const middleware = createRateLimiters(deps).rateLimit(max, 'crews', { anonIpCap: false });
    const tokens = Array.from({ length: 12 }, freshToken);
    let passed = 0;
    for (let round = 0; round < max; round++) {
      for (const token of tokens) await middleware(tokenReq(token), mockRes(), () => { passed += 1; });
    }
    assert.equal(passed, tokens.length * max);
    assert.ok(passed > 10 * max);
    assert.ok(![...deps.state.routeRateLimits.keys()].some((k: string) => k.startsWith('crews:ip:')));
    const res = mockRes();
    await middleware(tokenReq(tokens[0]!), res, () => {});
    assert.equal(res._status, 429, 'each session keeps its own max');
  });
});

describe('rate-limiting: global limiter with rotating tokens', () => {
  it('caps one IP that sends a new token on every request at max * the IP multiplier', async () => {
    const max = 3;
    const deps = makeDeps({
      resolveRequestToken: (req: any) => ({ token: req.headers['x-user-token'] || null }),
    });
    const middleware = createRateLimiters(deps).rateLimit(max);
    let passed = 0;
    for (let i = 0; i < 20 * max; i++) {
      const req = mockReq({ headers: { 'x-user-token': crypto.randomUUID() } });
      await middleware(req, mockRes(), () => { passed += 1; });
    }
    assert.equal(passed, max * 10);
  });

  it('does not cap two IPs that each send many distinct tokens under the IP ceiling', async () => {
    const max = 3;
    const deps = makeDeps({
      resolveRequestToken: (req: any) => ({ token: req.headers['x-user-token'] || null }),
    });
    const middleware = createRateLimiters(deps).rateLimit(max);
    let passed = 0;
    for (const ip of ['1.2.3.4', '5.6.7.8']) {
      for (let i = 0; i < max * 10; i++) {
        const req = mockReq({ ip, headers: { 'x-user-token': crypto.randomUUID() } });
        await middleware(req, mockRes(), () => { passed += 1; });
      }
    }
    assert.equal(passed, max * 10 * 2);
  });

  it('limits a repeated token at max', async () => {
    const deps = makeDeps({
      config: { RATE_LIMIT_MAX: 2 },
      resolveRequestToken: () => ({ token: 'a'.repeat(32) }),
    });
    const middleware = createRateLimiters(deps).rateLimit();
    for (let i = 0; i < 2; i++) await middleware(mockReq(), mockRes(), () => {});
    const res = mockRes();
    await middleware(mockReq(), res, () => {});
    assert.equal(res._status, 429);
  });
});

describe('rate-limiting: global limiter on the Redis path honours the per-call max', () => {
  // Counting stubs: the fixed-max limiter caps every key at the base max; redisRateCheck takes max per call.
  function makeRedisStubs(baseMax: number) {
    const counts = new Map<string, number>();
    const bump = (key: string) => counts.set(key, (counts.get(key) || 0) + 1).get(key)!;
    return {
      redisRateLimiter: {
        check: async (key: string) => {
          const count = bump(`api:${key}`);
          return { limited: count > baseMax, remaining: Math.max(0, baseMax - count), resetMs: 1000 };
        },
      },
      redisRateCheck: async (_redis: any, key: string, max: number) => {
        const count = bump(key);
        return { limited: count > max, count, remaining: Math.max(0, max - count), resetMs: 1000 };
      },
    };
  }

  it('lets one IP rotating tokens reach max * the IP multiplier, not just max', async () => {
    const max = 3;
    const deps = makeDeps({
      redis: {},
      ...makeRedisStubs(max),
      resolveRequestToken: (req: any) => ({ token: req.headers['x-user-token'] || null }),
    });
    const middleware = createRateLimiters(deps).rateLimit(max);
    let passed = 0;
    for (let i = 0; i < 20 * max; i++) {
      const req = mockReq({ headers: { 'x-user-token': crypto.randomUUID() } });
      await middleware(req, mockRes(), () => { passed += 1; });
    }
    assert.equal(passed, max * 10);
    assert.equal(deps.state.rateLimits.size, 0);
  });

  it('skips the IP-wide ceiling when the IP is unresolved', async () => {
    const max = 3;
    const deps = makeDeps({
      getRequestIp: () => 'unknown',
      resolveRequestToken: (req: any) => ({ token: req.headers['x-user-token'] || null }),
    });
    const middleware = createRateLimiters(deps).rateLimit(max);
    let passed = 0;
    for (let i = 0; i < 20 * max; i++) {
      const req = mockReq({ headers: { 'x-user-token': crypto.randomUUID() } });
      await middleware(req, mockRes(), () => { passed += 1; });
    }
    assert.equal(passed, 20 * max);
  });
});

describe('rate-limiting: Redis failure paths (characterization)', () => {
  const redisOk = (limited: boolean) => async () => ({ limited, remaining: limited ? 0 : 7, resetMs: 4500, fallback: false });

  it('scoped: uses the Redis result and skips the in-memory map', async () => {
    const deps = makeDeps({ redis: {}, redisRateCheck: redisOk(true) });
    const res = mockRes();
    let nextCalled = false;
    await createRateLimiters(deps).rateLimit(5, 'scope-a')(mockReq(), res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(res._status, 429);
    assert.equal(res._headers['Retry-After'], '5');
    assert.equal(res._headers['X-RateLimit-Limit'], '5');
    assert.equal(deps.state.routeRateLimits.size, 0);
  });

  it('scoped: a Redis throw falls back to memory, counts the fallback and still limits', async () => {
    const deps = makeDeps({
      redis: {},
      redisRateCheck: async () => { throw new Error('ECONNRESET'); },
    });
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit(2, 'scope-b');
    for (let i = 0; i < 2; i++) await middleware(mockReq(), mockRes(), () => {});
    const res = mockRes();
    await middleware(mockReq(), res, () => {});
    assert.equal(res._status, 429);
    assert.equal(rl._getFallbackStats().scoped, 3);
    assert.equal(rl._getFallbackStats().global, 0);
    assert.equal(deps.state.routeRateLimits.size, 1);
  });

  it('scoped: a Redis result that signals fallback is served from memory', async () => {
    const deps = makeDeps({
      redis: {},
      redisRateCheck: async () => ({ fallback: true }),
    });
    const rl = createRateLimiters(deps);
    let nextCalled = false;
    await rl.rateLimit(2, 'scope-c')(mockReq(), mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
    assert.equal(rl._getFallbackStats().scoped, 1);
  });

  it('global: a Redis limiter throw falls back to memory and counts the fallback', async () => {
    const deps = makeDeps({
      config: { RATE_LIMIT_MAX: 1 },
      redisRateLimiter: { check: async () => { throw new Error('redis down'); } },
    });
    const rl = createRateLimiters(deps);
    const middleware = rl.rateLimit();
    await middleware(mockReq(), mockRes(), () => {});
    const res = mockRes();
    await middleware(mockReq(), res, () => {});
    assert.equal(res._status, 429);
    assert.equal(rl._getFallbackStats().global, 2);
  });

  it('global: a Redis limiter that signals fallback is served from memory', async () => {
    const deps = makeDeps({ redisRateLimiter: { check: async () => ({ fallback: true }) } });
    const rl = createRateLimiters(deps);
    let nextCalled = false;
    await rl.rateLimit()(mockReq(), mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
    assert.equal(rl._getFallbackStats().global, 1);
  });

  it('the in-memory fallback map stays at MAX_RATE_LIMIT_ENTRIES, evicting the oldest key', async () => {
    const deps = makeDeps({ config: { MAX_RATE_LIMIT_ENTRIES: 3 } });
    const middleware = createRateLimiters(deps).rateLimit();
    for (let i = 1; i <= 5; i++) await middleware(mockReq({ ip: `203.0.113.${i}` }), mockRes(), () => {});
    assert.deepEqual([...deps.state.rateLimits.keys()], ['203.0.113.3', '203.0.113.4', '203.0.113.5']);
  });

  it('a hit refreshes the key, so the least recently used key is evicted', async () => {
    const deps = makeDeps({ config: { MAX_RATE_LIMIT_ENTRIES: 3 } });
    const middleware = createRateLimiters(deps).rateLimit();
    for (const n of [1, 2, 3, 1, 4]) await middleware(mockReq({ ip: `203.0.113.${n}` }), mockRes(), () => {});
    assert.deepEqual([...deps.state.rateLimits.keys()], ['203.0.113.3', '203.0.113.1', '203.0.113.4']);
  });
});

describe('rate-limiting: createEmailWindowLimit', () => {
  it('limits after max in memory when no Redis is given', async () => {
    const check = createEmailWindowLimit({}, { scope: 't', max: 2, windowMs: 60_000 });
    assert.equal((await check('A@x.com')).limited, false);
    assert.equal((await check('a@x.com')).limited, false);
    const third = await check('a@x.com');
    assert.equal(third.limited, true);
    assert.ok(third.resetMs > 0);
    assert.equal((await check('b@x.com')).limited, false);
  });

  it('counts in Redis, and falls back to memory when Redis fails', async () => {
    const counts = new Map<string, number>();
    const redis: any = {
      pipeline: () => {
        let key = '';
        const p: any = {
          incr: (k: string) => { key = k; counts.set(k, (counts.get(k) || 0) + 1); return p; },
          pttl: () => p,
          exec: async () => [[null, counts.get(key)], [null, 1000]],
        };
        return p;
      },
      pexpire: async () => 1,
    };
    const check = createEmailWindowLimit({}, { redis, scope: 't', max: 1, windowMs: 60_000 });
    assert.equal((await check('r@x.com')).limited, false);
    assert.equal((await check('r@x.com')).limited, true);
    assert.equal([...counts.keys()].length, 1);
    assert.ok(![...counts.keys()][0]!.includes('r@x.com'));

    const down: any = { pipeline: () => { throw new Error('down'); } };
    const fb = createEmailWindowLimit({}, { redis: down, scope: 't', max: 1, windowMs: 60_000 });
    assert.equal((await fb('r@x.com')).limited, false);
    assert.equal((await fb('r@x.com')).limited, true);
  });
});

describe('rate-limiting: token and IP checks (characterization)', () => {
  const TOKEN = 't'.repeat(32);
  const stubResult = (limited: boolean, remaining: number, resetMs = 4500) => ({ limited, count: 0, remaining, resetMs });

  // A Redis check stub that answers from a per-key script and records every call it receives.
  function scripted(script: Record<string, any>) {
    const calls: Array<{ key: string; max: number }> = [];
    const redisRateCheck = async (_r: any, key: string, max: number) => {
      calls.push({ key, max });
      return script[key] ?? stubResult(false, max - 1);
    };
    return { calls, redisRateCheck };
  }

  async function run({ script = {}, scope = '', max = 10, req = {}, deps = {} }: any) {
    const s = scripted(script);
    const warns: any[] = [];
    const d = makeDeps({
      redis: {},
      redisRateCheck: s.redisRateCheck,
      resolveRequestToken: () => ({ token: TOKEN }),
      log: { info() {}, error() {}, debug() {}, warn: (_m: string, meta: any) => warns.push(meta) },
      ...deps,
    });
    const res = mockRes();
    let passed = false;
    await createRateLimiters(d).rateLimit(max, scope)(mockReq(req), res, () => { passed = true; });
    const h = res._headers;
    return {
      calls: s.calls, warns, passed, status: res._status,
      headers: { limit: h['X-RateLimit-Limit'], remaining: h['X-RateLimit-Remaining'], retryAfter: h['Retry-After'] },
      state: d.state,
    };
  }

  const tokKey = `api:tok:hash:${TOKEN}`;
  const ipKey = 'api:ip:1.2.3.4';

  it('checks the token key at max and the IP key at max * 10, both in the global tier', async () => {
    const r = await run({});
    assert.deepEqual(r.calls.map((c) => [c.key, c.max]).sort(), [[ipKey, 100], [tokKey, 10]]);
    assert.equal(r.passed, true);
  });

  it('uses the rl:<scope>: prefix for both keys in a scoped tier', async () => {
    const r = await run({ scope: 'crews', max: 4 });
    assert.deepEqual(r.calls.map((c) => [c.key, c.max]).sort(), [[`rl:crews:ip:1.2.3.4`, 40], [`rl:crews:${'tok:hash:' + TOKEN}`, 4]]);
  });

  it('skips the IP check for a signed-in user and for an unresolved IP', async () => {
    const user = await run({ req: { user: { userId: 'u1' } } });
    assert.deepEqual(user.calls.map((c) => c.key), ['api:user:u1']);
    const unknown = await run({ deps: { getRequestIp: () => 'unknown' } });
    assert.deepEqual(unknown.calls.map((c) => c.key), ['api:tok:hash:' + TOKEN]);
  });

  // [name, token result, ip result, expected headers, expected status, expected logged scope]
  const decisions: Array<[string, any, any, any, number, string | undefined]> = [
    ['token has the lower remaining ratio: token headers', stubResult(false, 5), stubResult(false, 90), { limit: '10', remaining: '5' }, 200, undefined],
    ['ip has the lower remaining ratio: ip headers', stubResult(false, 5), stubResult(false, 3), { limit: '100', remaining: '3' }, 200, undefined],
    ['equal ratios keep the token result', stubResult(false, 5), stubResult(false, 50), { limit: '10', remaining: '5' }, 200, undefined],
    ['only the token is limited: token 429', stubResult(true, 0, 7000), stubResult(false, 90), { limit: '10', remaining: '0', retryAfter: '7' }, 429, 'tok:hash:' + TOKEN],
    ['only the ip is limited: ip 429 reported as ip:', stubResult(false, 9), stubResult(true, 0, 12000), { limit: '100', remaining: '0', retryAfter: '12' }, 429, 'ip:1.2.3.4'],
    ['ip limited while the token is at remaining 0 but not limited: ip 429 (limited beats ratio)', stubResult(false, 0), stubResult(true, 0, 9000), { limit: '100', remaining: '0', retryAfter: '9' }, 429, 'ip:1.2.3.4'],
    ['both limited keep the token result', stubResult(true, 0, 7000), stubResult(true, 0, 12000), { limit: '10', remaining: '0', retryAfter: '7' }, 429, 'tok:hash:' + TOKEN],
  ];
  for (const [name, tok, ip, expected, status, scope] of decisions) {
    it(`global: ${name}`, async () => {
      const r = await run({ script: { [tokKey]: tok, [ipKey]: ip } });
      assert.equal(r.status ?? 200, status);
      assert.equal(r.passed, status === 200);
      assert.equal(r.headers.limit, expected.limit);
      assert.equal(r.headers.remaining, expected.remaining);
      assert.equal(r.headers.retryAfter, expected.retryAfter);
      assert.equal(r.warns[0]?.scope, scope);
    });
  }

  it('scoped: an ip-only limit is reported as <scope>:ip:<ip>', async () => {
    const r = await run({ scope: 'crews', max: 4, script: { 'rl:crews:ip:1.2.3.4': stubResult(true, 0, 3000) } });
    assert.equal(r.status, 429);
    assert.equal(r.headers.limit, '40');
    assert.equal(r.warns[0].scope, 'crews:ip:1.2.3.4');
  });

  it('a fallback result for one key is served from memory and still compared with the other', async () => {
    const r = await run({ script: { [tokKey]: { fallback: true }, [ipKey]: stubResult(true, 0, 2000) } });
    assert.equal(r.status, 429);
    assert.equal(r.headers.limit, '100');
    // Only the token key fell back, so exactly one in-memory entry exists.
    assert.deepEqual([...r.state.rateLimits.keys()], ['tok:hash:' + TOKEN]);
  });

  it('a throwing check for one key falls back to memory and does not hide the other result', async () => {
    const redisRateCheck = async (_r: any, key: string) => {
      if (key === ipKey) throw new Error('ECONNRESET');
      return stubResult(true, 0, 5000);
    };
    const r = await run({ deps: { redisRateCheck } });
    assert.equal(r.status, 429);
    assert.equal(r.headers.limit, '10');
    assert.deepEqual([...r.state.rateLimits.keys()], ['ip:1.2.3.4']);
  });

  it('divides both in-memory limits by CLUSTER_SIZE when both Redis checks fall back, and returns 429', async () => {
    const redisRateCheck = async () => ({ fallback: true });
    let token = TOKEN;
    const d = makeDeps({
      config: { CLUSTER_SIZE: 4 },
      redis: {},
      redisRateCheck,
      resolveRequestToken: () => ({ token }),
    });
    const limiter = createRateLimiters(d).rateLimit(10);
    const hit = async () => {
      const res = mockRes();
      let passed = false;
      await limiter(mockReq(), res, () => { passed = true; });
      return { res, passed };
    };

    // Token cap is ceil(10 / 4) = 3: three pass, the fourth is limited.
    for (let i = 1; i <= 3; i++) {
      const r = await hit();
      assert.equal(r.passed, true);
      assert.equal(r.res._headers['X-RateLimit-Limit'], '3');
      assert.equal(r.res._headers['X-RateLimit-Remaining'], String(3 - i));
    }
    const blocked = await hit();
    assert.equal(blocked.passed, false);
    assert.equal(blocked.res._status, 429);
    assert.equal(blocked.res._headers['X-RateLimit-Limit'], '3');

    // IP cap is ceil(10 * 10 / 4) = 25. Fresh tokens keep the token buckets empty, so the IP bucket decides.
    // The IP bucket already holds 4 hits; 21 more reach 25, and the next one is limited.
    for (let i = 0; i < 21; i++) {
      token = `${i}`.padStart(32, 'a');
      assert.equal((await hit()).passed, true);
    }
    token = 'z'.repeat(32);
    const ipBlocked = await hit();
    assert.equal(ipBlocked.res._status, 429);
    assert.equal(ipBlocked.res._headers['X-RateLimit-Limit'], '25');
    assert.ok(d.state.rateLimits.has('ip:1.2.3.4'));
  });

  it('starts the token and the IP check before either one answers', async () => {
    const started: string[] = [];
    const release: Array<() => void> = [];
    const redisRateCheck = (_r: any, key: string, max: number) => {
      started.push(key);
      return new Promise((resolve) => release.push(() => resolve(stubResult(false, max - 1))));
    };
    const d = makeDeps({ redis: {}, redisRateCheck, resolveRequestToken: () => ({ token: TOKEN }) });
    let passed = false;
    const pending = createRateLimiters(d).rateLimit(10)(mockReq(), mockRes(), () => { passed = true; });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(started.sort(), [ipKey, tokKey]);
    release.forEach((fn) => fn());
    await pending;
    assert.equal(passed, true);
  });
});

describe('rate-limiting: 429 over HTTP with the real Redis check', () => {
  function semanticRedis(now: () => number) {
    const keys = new Map<string, { count: number; expiresAt: number | null }>();
    const live = (k: string) => {
      const e = keys.get(k);
      if (e && e.expiresAt !== null && e.expiresAt <= now()) keys.delete(k);
      return keys.get(k);
    };
    return {
      keys,
      pipeline() {
        const q: Array<() => number> = [];
        const p = {
          incr: (k: string) => (q.push(() => { const e = live(k) ?? { count: 0, expiresAt: null }; e.count += 1; keys.set(k, e); return e.count; }), p),
          pttl: (k: string) => (q.push(() => { const e = live(k); return !e ? -2 : e.expiresAt === null ? -1 : e.expiresAt - now(); }), p),
          exec: async () => q.map((f) => [null, f()]),
        };
        return p;
      },
      async pexpire(k: string, ms: number) { const e = live(k); if (e) e.expiresAt = now() + ms; return e ? 1 : 0; },
    };
  }

  it('answers the request after the limit with the same status, headers and body', async () => {
    const redis = semanticRedis(Date.now);
    const d = makeDeps({
      redis,
      redisRateCheck: realRedisRateCheck,
      sendError,
      ErrorCodes,
      getRequestIp: (req: any) => req.ip,
      hashSessionToken: (t: string) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 16),
      resolveRequestToken: (req: any) => ({ token: req.get('x-user-token') || null }),
    });
    const app = express();
    app.use(createRateLimiters(d).rateLimit(2));
    app.get('/x', (_req, res) => res.json({ ok: true }));
    const server = await new Promise<any>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
      const url = `http://127.0.0.1:${server.address().port}/x`;
      const hit = () => fetch(url, { headers: { 'x-user-token': 'k'.repeat(32) } });
      const first = await hit();
      assert.equal(first.status, 200);
      assert.equal(first.headers.get('x-ratelimit-limit'), '2');
      assert.equal(first.headers.get('x-ratelimit-remaining'), '1');
      assert.equal((await hit()).status, 200);
      const limited = await hit();
      assert.equal(limited.status, 429);
      assert.equal(limited.headers.get('x-ratelimit-limit'), '2');
      assert.equal(limited.headers.get('x-ratelimit-remaining'), '0');
      const retryAfter = Number(limited.headers.get('retry-after'));
      assert.ok(retryAfter >= 59 && retryAfter <= 60, `Retry-After ${retryAfter}`);
      assert.ok(Math.abs(Number(limited.headers.get('x-ratelimit-reset')) - (Date.now() / 1000 + 60)) < 3);
      assert.deepEqual(await limited.json(), {
        data: null,
        error: { message: 'Too many requests', status: 429, code: 'RATE_LIMITED', retryable: true },
      });
      // Both counters exist, carry the window, and the IP counter saw every request.
      const ttl = (k: string) => redis.keys.get(k)!.expiresAt! - Date.now();
      const counts = Object.fromEntries([...redis.keys].map(([k, v]) => [k.replace(/tok:[0-9a-f]+/, 'tok:H'), v.count]));
      assert.deepEqual(counts, { 'api:tok:H': 3, 'api:ip:127.0.0.1': 3 });
      for (const k of redis.keys.keys()) assert.ok(ttl(k) > 59_000 && ttl(k) <= 60_000);
    } finally {
      server.close();
    }
  });
});
