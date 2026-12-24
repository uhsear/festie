import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, mock } from 'node:test';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import request from 'supertest';

// middleware.js exports configureMiddleware which requires a full Express app + context.
// Instead of testing the monolith with a live DB (see tests/_integration-helpers.ts), we
// mount it on a real (DB-less) Express app with stubbed deps -- see makeMiddlewareApp below
// -- so CORS and the request-timeout block run the actual registered handlers, not copies.
//   - audit-middleware (factory function, testable in isolation)
//   - CORS logic (real configureMiddleware registration, via makeMiddlewareApp)
//   - JSON body parser error handling
//   - Idempotency key logic (real createIdempotencyMiddleware export)
//   - Per-endpoint latency metrics (real configureMiddleware registration, via makeMiddlewareApp)
//   - Request timeout (real configureMiddleware registration, via makeMiddlewareApp)
// We also test the tracing middleware that configureMiddleware uses.

import createAuditMiddleware from '../lib/audit-middleware.js';
import { configureMiddleware, createIdempotencyMiddleware } from '../lib/middleware.js';
import { sendError, ErrorCodes } from '../lib/response.js';
import { makeFakeRedis } from './_fake-redis.js';
import { createRequestHelpers } from '../lib/app-context/request-helpers.js';
import { createSessionHelpers } from '../lib/app-context/session.js';
import { createArchivedGuard } from '../lib/archived-guard.js';
import { LEGAL_PAGES } from '../lib/legal-pages.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

/**
 * Mounts the REAL configureMiddleware on a fresh, DB-less Express app so CORS
 * and the request-timeout block can be exercised as actually registered,
 * instead of via a hand-copied reimplementation of their logic.
 */
function makeMiddlewareApp(overrides: { isAllowedOrigin?: (origin: string, host?: string) => boolean; config?: Record<string, any>; ctx?: Record<string, any> } = {}) {
  const app = express();
  const ctx = {
    express,
    config: {
      TRUST_PROXY: false,
      PUBLIC_ORIGIN: '',
      NODE_ENV: 'production', // skips OpenAPI/Swagger UI mounting -- out of scope here
      PUBLIC_DIR,
      WEB_DIST: path.join(PUBLIC_DIR, '__no-build__'), // guaranteed absent -> skip SPA static mount
      JSON_LIMIT: '1mb',
      API_VERSION: '1',
      REQUEST_TIMEOUT_MS: 10_000,
      MOBILE_ORIGINS: ['app://festie'],
      PROFILE_RATE_LIMIT_MAX: 100,
      OVERLAP_RATE_LIMIT_MAX: 100,
      ...overrides.config,
    },
    log: { info() {}, warn() {}, error() {} },
    state: {
      metrics: { totalRequests: 0, totalDuration: 0, requestCount: 0, totalErrors: 0, statusCodes: {}, endpointLatency: {} },
      timers: [],
    },
    contentSecurityPolicy: "default-src 'self'",
    enforceAllowedOrigin: (req: any, res: any, next: any) => next(),
    avatarDirPath: () => path.join(PUBLIC_DIR, 'uploads', 'avatars'),
    isAllowedOrigin: overrides.isAllowedOrigin || (() => false),
    setNoStore: () => {},
    getRequestIp: (req: any) => req.ip || '127.0.0.1',
    rateLimit: (..._args: any[]) => (req: any, res: any, next: any) => next(),
    authRateLimit: (req: any, res: any, next: any) => next(),
    loginIpRateLimit: (req: any, res: any, next: any) => next(),
    sendError,
    ErrorCodes,
    generateOpenAPISpec: () => ({}),
    stores: { auditLog: { insert: async () => {} } },
    ...overrides.ctx,
  };
  const result = configureMiddleware(app as any, ctx as any);
  return { app, ...result };
}

// ── audit-middleware ────────────────────────────────────────────────────

describe('middleware: audit-middleware', () => {
  function makeDeps() {
    return {
      stores: {
        auditLog: { insert: mock.fn(async () => {}) },
      },
      log: { info() {}, warn() {}, error: mock.fn() },
      getRequestIp: (req: any) => req.ip || '127.0.0.1',
    };
  }

  function mockReq(overrides: any = {}) {
    return {
      method: 'POST',
      path: '/api/v1/test',
      originalUrl: '/api/v1/test',
      ip: '10.0.0.1', // secret-scan: allow test address in a documentation range
      id: 'req-123',
      headers: {},
      get: (h: string) => overrides.headers?.[h] || '',
      user: null,
      ...overrides,
    };
  }

  function mockRes() {
    const listeners: Record<string, any> = {};
    let _statusCode = 200;
    let _jsonFn = (data: any) => data;
    return {
      get statusCode() { return _statusCode; },
      set statusCode(v: number) { _statusCode = v; },
      json: function (data: any) { return _jsonFn(data); },
      on(event: string, fn: any) {
        listeners[event] = fn;
      },
      _emit(event: string) {
        if (listeners[event]) listeners[event]();
      },
      _setOriginalJson(fn: any) { _jsonFn = fn; },
    };
  }

  it('skips GET requests', () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'GET' });
    let nextCalled = false;
    middleware(req, mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('skips HEAD requests', () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'HEAD' });
    let nextCalled = false;
    middleware(req, mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('skips OPTIONS requests', () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'OPTIONS' });
    let nextCalled = false;
    middleware(req, mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('calls next for POST requests', () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'POST' });
    let nextCalled = false;
    middleware(req, mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('calls next for PUT requests', () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'PUT' });
    let nextCalled = false;
    middleware(req, mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('calls next for DELETE requests', () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'DELETE' });
    let nextCalled = false;
    middleware(req, mockRes(), () => { nextCalled = true; });
    assert.ok(nextCalled);
  });

  it('logs audit entry on finish event for mutating request', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'POST', user: { userId: 'user-42' } });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    // Wait for async audit log
    await new Promise((r) => setImmediate(r));
    assert.ok(deps.stores.auditLog.insert.mock.calls.length >= 1);
  });

  it('names the resource from the mount path when the route is only /:id (FND-019)', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({
      method: 'DELETE',
      baseUrl: '/api/v1/profiles',
      route: { path: '/:id' },
      params: { id: 'prof-1' },
      user: { userId: 'admin-1' },
    });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    const entry = (deps.stores.auditLog.insert.mock.calls[0] as any).arguments[0];
    assert.equal(entry.action, 'profiles.deleted');
    assert.equal(entry.target_type, 'profiles');
    assert.equal(entry.target_id, 'prof-1');
  });

  it('handles audit log insert errors gracefully', async () => {
    const deps = makeDeps();
    deps.stores.auditLog.insert = mock.fn(async () => { throw new Error('db down'); });
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'DELETE' });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    // Should log error, not throw
    assert.ok(deps.log.error.mock.calls.length >= 1);
  });

  it('extracts admin actor when adminAuth marked the request', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'PATCH', isAdmin: true, user: { userId: 'admin-1' } });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    const entry = (deps.stores.auditLog.insert.mock.calls as any[])[0]?.arguments[0];
    assert.equal(entry.actor_type, 'admin');
    assert.equal(entry.actor_id, 'admin-1');
  });

  it('extracts system actor when no user and no admin', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'POST', user: null });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    const entry = (deps.stores.auditLog.insert.mock.calls as any[])[0]?.arguments[0];
    assert.equal(entry.actor_type, 'system');
    assert.equal(entry.actor_id, null);
  });

  it('extracts target from route path and params', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({
      method: 'PUT',
      route: { path: '/festivals/:id' },
      params: { id: 'fest-1' },
    });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    const entry = (deps.stores.auditLog.insert.mock.calls as any[])[0]?.arguments[0];
    assert.equal(entry.target_type, 'festivals');
    assert.equal(entry.target_id, 'fest-1');
    assert.equal(entry.action, 'festivals.replaced');
  });

  it('extracts target and action for nested crew sub-routes', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({
      method: 'POST',
      route: { path: '/:crewId/polls' },
      params: { crewId: 'crew-1' },
    });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    const entry = (deps.stores.auditLog.insert.mock.calls as any[])[0]?.arguments[0];
    assert.equal(entry.target_type, 'polls');
    assert.equal(entry.target_id, 'crew-1');
    assert.equal(entry.action, 'polls.created');
  });

  it('handles missing route in extractTarget', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'DELETE', route: null });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    const entry = (deps.stores.auditLog.insert.mock.calls as any[])[0]?.arguments[0];
    assert.equal(entry.target_type, 'unknown');
  });

  it('handles route with param-only path', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({
      method: 'PATCH',
      route: { path: '/:id' },
      params: { id: 'abc' },
    });
    const res = mockRes();
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    const entry = (deps.stores.auditLog.insert.mock.calls as any[])[0]?.arguments[0];
    assert.equal(entry.action, 'unknown.updated');
  });

  it('captures failure status for 4xx responses', async () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'POST' });
    const res = mockRes();
    res.statusCode = 403;
    middleware(req, res, () => {});
    res._emit('finish');
    await new Promise((r) => setImmediate(r));
    const entry = (deps.stores.auditLog.insert.mock.calls as any[])[0]?.arguments[0];
    assert.equal(entry.status, 'failure');
  });

  it('wraps res.json to capture response body', () => {
    const deps = makeDeps();
    const middleware = createAuditMiddleware(deps);
    const req = mockReq({ method: 'POST' });
    const res = mockRes();
    let jsonCalled = false;
    res._setOriginalJson(() => { jsonCalled = true; });
    middleware(req, res, () => {});
    res.json({ ok: true });
    assert.ok(jsonCalled);
  });
});

// ── CORS logic (real configureMiddleware registration) ───────────────────

describe('middleware: CORS logic (real configureMiddleware)', () => {
  it('passes through when no origin header', async () => {
    const { app } = makeMiddlewareApp();
    const res = await request(app).get('/health/live');
    assert.equal(res.status, 200);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });

  it('sets CORS headers for allowed origin', async () => {
    const { app } = makeMiddlewareApp({ isAllowedOrigin: () => true });
    const res = await request(app).get('/health/live').set('Origin', 'https://festie.us');
    assert.equal(res.headers['access-control-allow-origin'], 'https://festie.us');
    assert.equal(res.headers['access-control-allow-credentials'], 'true');
    // Real stack note: `compression` (mounted first in configureMiddleware) also
    // appends 'Accept-Encoding' to Vary, so check the 'Origin' token rather than
    // an exact string -- the hand-copied fake this replaced never surfaced that.
    assert.ok(res.headers['vary']?.split(',').map((s: string) => s.trim()).includes('Origin'));
    assert.equal(res.headers['access-control-allow-methods'], 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    assert.equal(res.headers['access-control-max-age'], '86400');
    assert.ok(res.headers['access-control-allow-headers']?.includes('Idempotency-Key'));
  });

  it('does not set CORS headers for disallowed origin', async () => {
    const { app } = makeMiddlewareApp({ isAllowedOrigin: () => false });
    const res = await request(app).get('/health/live').set('Origin', 'https://evil.com');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });

  it('returns 204 for OPTIONS preflight with allowed origin', async () => {
    const { app } = makeMiddlewareApp({ isAllowedOrigin: () => true });
    const res = await request(app).options('/health/live').set('Origin', 'https://festie.us');
    assert.equal(res.status, 204);
  });

  it('returns 403 for OPTIONS preflight with disallowed origin', async () => {
    const { app } = makeMiddlewareApp({ isAllowedOrigin: () => false });
    const res = await request(app).options('/health/live').set('Origin', 'https://evil.com');
    assert.equal(res.status, 403);
  });

  it('allows mobile origins', async () => {
    const { app } = makeMiddlewareApp({ isAllowedOrigin: () => false });
    const res = await request(app).get('/health/live').set('Origin', 'app://festie');
    assert.equal(res.headers['access-control-allow-origin'], 'app://festie');
  });
});

// ── Idempotency key logic (unit test of pattern) ────────────────────────

describe('middleware: idempotency key logic', () => {
  // Exercises the REAL exported factory from lib/middleware.ts — the previous
  // local reimplementation here could (and did) drift from shipped behavior.
  const makeIdem = () => createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 5000 });

  it('passes through GET requests', () => {
    const { middleware } = makeIdem();
    let nextCalled = false;
    middleware(
      { method: 'GET', headers: { 'idempotency-key': 'abc' } },
      {},
      () => { nextCalled = true; },
    );
    assert.ok(nextCalled);
  });

  it('passes through POST without idempotency key', () => {
    const { middleware } = makeIdem();
    let nextCalled = false;
    middleware(
      { method: 'POST', headers: {}, ip: '1.2.3.4' },
      {},
      () => { nextCalled = true; },
    );
    assert.ok(nextCalled);
  });

  it('caches and replays POST response', () => {
    const { middleware } = makeIdem();

    // First request
    let calledBody1: any = null;
    const res1: any = {
      statusCode: 200,
      setHeader() {},
      json(body: any) { calledBody1 = body; },
      // Real Express responses always emit finish/close; the middleware
      // registers a reservation-release listener on them.
      on() {},
    };
    middleware(
      { method: 'POST', headers: { 'idempotency-key': 'key-1' }, ip: '1.2.3.4' },
      res1,
      () => { res1.json({ ok: true, id: 'created' }); },
    );
    assert.deepEqual(calledBody1, { ok: true, id: 'created' });

    // Second request with same key -- should replay
    let replayed: any = null;
    let replayedStatus: any = null;
    const res2: any = {
      statusCode: 200,
      setHeader(k: string, v: string) { if (k === 'X-Idempotency-Replayed') replayed = v; },
      status(s: number) { replayedStatus = s; return { json(body: any) { replayed = body; } }; },
    };
    middleware(
      { method: 'POST', headers: { 'idempotency-key': 'key-1' }, ip: '1.2.3.4' },
      res2,
      () => { throw new Error('next should not be called on replay'); },
    );
    assert.ok(replayed);
  });

  it('rejects idempotency key longer than 128 chars', () => {
    const { middleware } = makeIdem();
    let nextCalled = false;
    middleware(
      { method: 'POST', headers: { 'idempotency-key': 'a'.repeat(129) }, ip: '1.2.3.4' },
      {},
      () => { nextCalled = true; },
    );
    assert.ok(nextCalled, 'should pass through (ignore long key)');
  });

  it('does not re-execute the handler for a concurrent duplicate key', async () => {
    const { middleware } = makeIdem();
    const req = { method: 'POST', headers: { 'idempotency-key': 'dup-1' }, ip: '1.2.3.4' };
    let executions = 0;
    let finishA: any;

    function mkRes() {
      const res: any = {
        statusCode: 200,
        headersSent: false,
        body: null,
        replayed: null,
        setHeader(k: string, v: string) { if (k === 'X-Idempotency-Replayed') res.replayed = v; },
        status(s: number) { res.statusCode = s; return res; },
        json(b: any) { res.body = b; res.headersSent = true; return b; },
        on() {},
      };
      return res;
    }

    // A: handler starts the mutation but has not responded yet.
    const resA = mkRes();
    middleware(req, resA, () => {
      executions += 1;
      finishA = () => resA.json({ ok: true, id: 'expense-1' });
    });

    // B: same key, arrives while A is still in flight.
    const resB = mkRes();
    middleware(req, resB, () => {
      executions += 1;
      resB.json({ ok: true, id: 'expense-2' });
    });

    assert.equal(executions, 1, 'concurrent duplicate must not re-execute the mutation');

    finishA();
    await new Promise((r) => setImmediate(r));   // let B's waiter resolve
    assert.equal(resB.replayed, 'true');
    assert.deepEqual(resB.body, { ok: true, id: 'expense-1' });
  });

  it('lets a waiting duplicate execute when the original ends without a response', async () => {
    const { middleware } = makeIdem();
    const req = { method: 'POST', headers: { 'idempotency-key': 'dc-1' }, ip: '1.2.3.4' };
    let executions = 0;

    function mkRes() {
      const listeners: Record<string, any> = {};
      const res: any = {
        statusCode: 200,
        replayed: null,
        body: null,
        setHeader(k: string, v: string) { if (k === 'X-Idempotency-Replayed') res.replayed = v; },
        status(s: number) { res.statusCode = s; return res; },
        json(b: any) { res.body = b; return b; },
        on(ev: string, fn: any) { listeners[ev] = fn; },
        emit(ev: string) { listeners[ev]?.(); },
      };
      return res;
    }

    // A reserves the key; its handler is in flight (no res.json yet).
    const resA = mkRes();
    middleware(req, resA, () => { executions += 1; });

    // B arrives with the same key and waits on A's reservation.
    const resB = mkRes();
    middleware(req, resB, () => { executions += 1; resB.json({ ok: true }); });

    // A disconnects mid-handler: 'close' fires with no JSON body.
    resA.emit('close');
    await new Promise((r) => setImmediate(r));   // let B's waiter resolve

    assert.equal(executions, 2, 'duplicate must execute after the original disconnects');
    assert.equal(resB.body?.ok, true);
    assert.equal(resB.replayed, null, 'nothing to replay from a disconnected original');
  });

  function mkIdemRes() {
    const res: any = {
      statusCode: 200,
      replayed: null,
      body: null,
      setHeader(k: string, v: string) { if (k === 'X-Idempotency-Replayed') res.replayed = v; },
      status(s: number) { res.statusCode = s; return res; },
      json(b: any) { res.body = b; return b; },
      on() {},
    };
    return res;
  }

  it('two users on one IP with the same key both execute', async () => {
    const users = ['u1', 'u2'];
    const { middleware } = createIdempotencyMiddleware({
      ttl: 5 * 60 * 1000,
      maxEntries: 5000,
      resolveUserId: async () => users.shift() ?? null,
    });
    const req = { method: 'POST', headers: { 'idempotency-key': 'POST:/crews/join:join-ABC' }, ip: '1.2.3.4' };
    let executions = 0;
    const res1 = mkIdemRes();
    await middleware(req, res1, () => { executions += 1; res1.json({ joined: 'u1' }); });
    const res2 = mkIdemRes();
    await middleware(req, res2, () => { executions += 1; res2.json({ joined: 'u2' }); });
    assert.equal(executions, 2);
    assert.deepEqual(res1.body, { joined: 'u1' });
    assert.deepEqual(res2.body, { joined: 'u2' });
    assert.equal(res2.replayed, null);
  });

  it('one user on two IPs replays', async () => {
    const { middleware } = createIdempotencyMiddleware({
      ttl: 5 * 60 * 1000,
      maxEntries: 5000,
      resolveUserId: async () => 'u1',
    });
    let executions = 0;
    const res1 = mkIdemRes();
    await middleware({ method: 'POST', headers: { 'idempotency-key': 'k-ip' }, ip: '192.0.2.1' }, res1, () => {
      executions += 1;
      res1.json({ id: 'e1' });
    });
    const res2 = mkIdemRes();
    await middleware({ method: 'POST', headers: { 'idempotency-key': 'k-ip' }, ip: '198.51.100.9' }, res2, () => {
      executions += 1;
      res2.json({ id: 'e2' });
    });
    assert.equal(executions, 1);
    assert.equal(res2.replayed, 'true');
    assert.deepEqual(res2.body, { id: 'e1' });
  });

  it('the same key on a different route executes instead of replaying', () => {
    const { middleware } = makeIdem();
    const headers = { 'idempotency-key': 'k-route' };
    let executions = 0;
    const res1 = mkIdemRes();
    middleware({ method: 'POST', path: '/expenses', headers, ip: '1.2.3.4' }, res1, () => { executions += 1; res1.json({ route: 'expenses' }); });
    const res2 = mkIdemRes();
    middleware({ method: 'POST', path: '/picks', headers, ip: '1.2.3.4' }, res2, () => { executions += 1; res2.json({ route: 'picks' }); });
    assert.equal(executions, 2);
    assert.equal(res2.replayed, null);
    assert.deepEqual(res2.body, { route: 'picks' });
  });

  it('a response stored in Redis replays in a fresh process without executing', async () => {
    const store = new Map<string, string>();
    const redis: any = {
      get: async (k: string) => store.get(k) ?? null,
      set: async (k: string, v: string) => { store.set(k, v); return 'OK'; },
    };
    const req = { method: 'POST', path: '/expenses', headers: { 'idempotency-key': 'k-redis' }, ip: '1.2.3.4' };
    const first = createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 5000, redis });
    const res1 = mkIdemRes();
    first.middleware(req, res1, () => res1.json({ id: 'e1' }));
    await new Promise((r) => setImmediate(r));
    assert.equal(store.size, 1);
    // A restart empties the in-process cache; Redis keeps the record.
    const second = createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 5000, redis });
    const res2 = mkIdemRes();
    let executions = 0;
    second.middleware(req, res2, () => { executions += 1; res2.json({ id: 'e2' }); });
    await new Promise((r) => setImmediate(r));
    assert.equal(executions, 0);
    assert.equal(res2.replayed, 'true');
    assert.deepEqual(res2.body, { id: 'e1' });
  });

  const MINUTE = 60 * 1000;
  for (const [method, status, px] of [
    ['POST', 200, 24 * 60 * MINUTE],
    ['POST', 201, 24 * 60 * MINUTE],
    ['POST', 302, 5 * MINUTE],
    ['POST', 408, 5 * MINUTE],
    ['POST', 422, 5 * MINUTE],
    ['PUT', 200, 5 * MINUTE],
    ['PATCH', 200, 5 * MINUTE],
    ['DELETE', 200, 5 * MINUTE],
  ] as const) {
    it(`Redis keeps a ${method} ${status} reply for ${px / MINUTE} minutes`, () => {
      const redis = makeFakeRedis();
      const { middleware } = createIdempotencyMiddleware({ ttl: 5 * MINUTE, maxEntries: 5000, redis });
      const res = mkIdemRes();
      res.statusCode = status;
      middleware({ method, headers: { 'idempotency-key': randomUUID() }, ip: '1.2.3.4' }, res, () => {});
      res.json({ ok: true });
      assert.deepEqual([...redis.ttls.values()], [px]);
    });
  }

  it('Redis keeps a create for a day with the key of a phone that has no crypto', () => {
    const redis = makeFakeRedis();
    const { middleware } = createIdempotencyMiddleware({ ttl: 5 * MINUTE, maxEntries: 5000, redis });
    const res = mkIdemRes();
    res.statusCode = 201;
    const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    middleware({ method: 'POST', headers: { 'idempotency-key': key }, ip: '1.2.3.4' }, res, () => {});
    res.json({ id: 'e1' });
    assert.deepEqual([...redis.ttls.values()], [24 * 60 * MINUTE]);
  });

  for (const [name, key, body] of [
    ['a key that is not random, as old app versions send', 'rate-set-1', { ok: true }],
    ['a large reply', '0b0f6f0e-3c1d-4a55-9a7e-1f2d3c4b5a69', { notes: 'x'.repeat(9 * 1024) }],
  ] as const) {
    it(`Redis keeps a create with ${name} only for the short time`, () => {
      const redis = makeFakeRedis();
      const { middleware } = createIdempotencyMiddleware({ ttl: 5 * MINUTE, maxEntries: 5000, redis });
      const res = mkIdemRes();
      res.statusCode = 200;
      middleware({ method: 'POST', headers: { 'idempotency-key': key }, ip: '1.2.3.4' }, res, () => {});
      res.json(body);
      assert.deepEqual([...redis.ttls.values()], [5 * MINUTE]);
    });
  }

  it('a create whose reply was lost replays from Redis after the memory entry expired', async (t) => {
    t.mock.timers.enable({ apis: ['Date'] });
    const redis = makeFakeRedis();
    const { middleware } = createIdempotencyMiddleware({ ttl: 5 * MINUTE, maxEntries: 5000, redis });
    const req = { method: 'POST', path: '/expenses', headers: { 'idempotency-key': randomUUID() }, ip: '1.2.3.4' };
    let executions = 0;
    const res1 = mkIdemRes();
    middleware(req, res1, () => { executions += 1; res1.status(201).json({ id: 'e1' }); });
    await new Promise((r) => setImmediate(r));

    const offline = 6 * 60 * MINUTE;
    t.mock.timers.tick(offline);
    const [key] = [...redis.strings.keys()];
    assert.ok(redis.ttls.get(key)! > offline, 'Redis still holds the reply');
    redis.ttls.clear();
    const res2 = mkIdemRes();
    middleware(req, res2, () => { executions += 1; res2.status(201).json({ id: 'e2' }); });
    await new Promise((r) => setImmediate(r));
    assert.equal(executions, 1);
    assert.equal(res2.replayed, 'true');
    assert.equal(res2.statusCode, 201);
    assert.deepEqual(res2.body, { id: 'e1' });
    assert.equal(redis.ttls.size, 0, 'a replay does not renew the Redis lifetime');
  });

  for (const corrupt of ['{not json', '1', '"x"', '{}']) {
  it(`a corrupt Redis replay (${corrupt}) is a cache miss: the handler runs and nothing is rejected`, async () => {
    const redis = makeFakeRedis();
    const req = { method: 'POST', path: '/expenses', headers: { 'idempotency-key': 'k-corrupt' }, ip: '1.2.3.4' };
    const first = createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 5000, redis });
    const res1 = mkIdemRes();
    first.middleware(req, res1, () => res1.json({ id: 'e1' }));
    await new Promise((r) => setImmediate(r));
    const [key] = [...redis.strings.keys()];
    redis.strings.set(key, corrupt);
    const rejections: unknown[] = [];
    const onRejection = (e: unknown) => rejections.push(e);
    process.on('unhandledRejection', onRejection);
    try {
      const second = createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 5000, redis });
      const res2 = mkIdemRes();
      let executions = 0;
      second.middleware(req, res2, () => { executions += 1; res2.json({ id: 'e2' }); });
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(executions, 1);
      assert.deepEqual(res2.body, { id: 'e2' });
      assert.deepEqual(rejections, []);
    } finally {
      process.off('unhandledRejection', onRejection);
    }
  });
  }

  it('a 500 is not cached', () => {
    const { middleware } = makeIdem();
    const req = { method: 'POST', headers: { 'idempotency-key': 'k-500' }, ip: '1.2.3.4' };
    let executions = 0;
    const res1 = mkIdemRes();
    res1.statusCode = 500;
    middleware(req, res1, () => { executions += 1; res1.json({ error: 'boom' }); });
    const res2 = mkIdemRes();
    middleware(req, res2, () => { executions += 1; res2.json({ ok: true }); });
    assert.equal(executions, 2);
    assert.deepEqual(res2.body, { ok: true });
    assert.equal(res2.replayed, null);
  });

  it('a 429 is not cached, so the retry of a queued write runs', async () => {
    const redis = makeFakeRedis();
    const { middleware, cache } = createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 5000, redis });
    const req = { method: 'POST', headers: { 'idempotency-key': 'k-429' }, ip: '1.2.3.4' };
    let executions = 0;
    const res1 = mkIdemRes();
    middleware(req, res1, () => { executions += 1; res1.status(429).json({ error: 'slow down' }); });
    await new Promise((r) => setImmediate(r));
    assert.equal(res1.statusCode, 429);
    assert.equal(cache.size, 0);
    assert.equal(redis.strings.size, 0);
    const res2 = mkIdemRes();
    middleware(req, res2, () => { executions += 1; res2.json({ ok: true }); });
    await new Promise((r) => setImmediate(r));
    assert.equal(executions, 2);
    assert.deepEqual(res2.body, { ok: true });
    assert.equal(res2.replayed, null);
  });

  it('a 408 stays cached, because its handler may still commit', () => {
    const { middleware } = makeIdem();
    const req = { method: 'POST', headers: { 'idempotency-key': 'k-408' }, ip: '1.2.3.4' };
    let executions = 0;
    const res1 = mkIdemRes();
    middleware(req, res1, () => { executions += 1; res1.status(408).json({ error: 'timeout' }); });
    const res2 = mkIdemRes();
    middleware(req, res2, () => { executions += 1; });
    assert.equal(executions, 1);
    assert.equal(res2.statusCode, 408);
    assert.equal(res2.replayed, 'true');
  });

  it('a waiting duplicate of a 500 runs itself', async () => {
    const { middleware } = makeIdem();
    const req = { method: 'POST', headers: { 'idempotency-key': 'k-500-dup' }, ip: '1.2.3.4' };
    let executions = 0;
    let finishA: any;
    const resA = mkIdemRes();
    middleware(req, resA, () => {
      executions += 1;
      finishA = () => resA.status(503).json({ error: 'unavailable' });
    });
    const resB = mkIdemRes();
    middleware(req, resB, () => { executions += 1; resB.json({ ok: true, id: 'expense-1' }); });
    assert.equal(executions, 1, 'B waits while A is in flight');

    finishA();
    await new Promise((r) => setImmediate(r));   // let B's waiter resolve
    assert.equal(executions, 2, 'B executes after A failed with a 5xx');
    assert.deepEqual(resB.body, { ok: true, id: 'expense-1' });
    assert.equal(resB.replayed, null);
  });

  for (const status of [503, 429]) {
    it(`only one of two waiting duplicates of a ${status} runs, and the other replays it`, async () => {
      const { middleware } = makeIdem();
      const req = { method: 'POST', headers: { 'idempotency-key': `k-${status}-two` }, ip: '1.2.3.4' };
      let executions = 0;
      let finishA: any;
      let finishB: any;
      const resA = mkIdemRes();
      middleware(req, resA, () => {
        executions += 1;
        finishA = () => resA.status(status).json({ error: 'failed' });
      });
      const resB = mkIdemRes();
      middleware(req, resB, () => {
        executions += 1;
        finishB = () => resB.json({ id: 'expense-1' });
      });
      const resC = mkIdemRes();
      middleware(req, resC, () => { executions += 1; });

      finishA();
      await new Promise((r) => setImmediate(r));
      assert.equal(executions, 2, 'only B executes after A failed');

      finishB();
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(resC.body, { id: 'expense-1' });
      assert.equal(resC.replayed, 'true');
    });
  }

  it('an entry older than ttl re-executes', async (t) => {
    t.mock.timers.enable({ apis: ['Date'] });
    const { middleware } = createIdempotencyMiddleware({ ttl: 50, maxEntries: 5000 });
    const req = { method: 'POST', headers: { 'idempotency-key': 'k-ttl' }, ip: '1.2.3.4' };
    let executions = 0;
    const res1 = mkIdemRes();
    middleware(req, res1, () => { executions += 1; res1.json({ ok: 1 }); });
    t.mock.timers.tick(60);
    const res2 = mkIdemRes();
    middleware(req, res2, () => { executions += 1; res2.json({ ok: 2 }); });
    assert.equal(executions, 2);
    assert.equal(res2.replayed, null);
  });

  it('a replay refreshes the entry, so the least recently used one is evicted at the cap', () => {
    const { middleware, cache } = createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 3 });
    const post = (k: string) => {
      const res = mkIdemRes();
      middleware({ method: 'POST', headers: { 'idempotency-key': k }, ip: '1.2.3.4' }, res, () => res.json({ k }));
    };
    post('a'); post('b'); post('a'); post('c');
    assert.deepEqual([...cache.keys()].map((k) => k.split(':').pop()), ['a', 'c']);
  });

  it('a resolver throw falls back to IP and still dedups', async () => {
    const { middleware } = createIdempotencyMiddleware({
      ttl: 5 * 60 * 1000,
      maxEntries: 5000,
      resolveUserId: async () => { throw new Error('db down'); },
    });
    const req = { method: 'POST', headers: { 'idempotency-key': 'k-throw' }, ip: '1.2.3.4' };
    let executions = 0;
    const res1 = mkIdemRes();
    await middleware(req, res1, () => { executions += 1; res1.json({ id: 'e1' }); });
    const res2 = mkIdemRes();
    await middleware(req, res2, () => { executions += 1; res2.json({ id: 'e2' }); });
    assert.equal(executions, 1);
    assert.equal(res2.replayed, 'true');
    assert.deepEqual(res2.body, { id: 'e1' });
  });

  it('passes through HEAD and OPTIONS, and a key that is not a string', () => {
    const { middleware, cache } = makeIdem();
    for (const req of [
      { method: 'HEAD', headers: { 'idempotency-key': 'k-head' } },
      { method: 'OPTIONS', headers: { 'idempotency-key': 'k-opt' } },
      { method: 'POST', headers: { 'idempotency-key': ['a', 'b'] }, ip: '1.2.3.4' },
      { method: 'POST', headers: { 'idempotency-key': '' }, ip: '1.2.3.4' },
    ]) {
      let nextCalled = false;
      middleware(req, {}, () => { nextCalled = true; });
      assert.ok(nextCalled);
    }
    assert.equal(cache.size, 0);
  });

  it('accepts a key of exactly 128 chars', () => {
    const { middleware, cache } = makeIdem();
    const res = mkIdemRes();
    middleware({ method: 'POST', headers: { 'idempotency-key': 'a'.repeat(128) }, ip: '1.2.3.4' }, res, () => { res.json({ ok: true }); });
    assert.deepEqual([...cache.keys()], [`1.2.3.4:POST::${'a'.repeat(128)}`]);
  });

  it('a 4xx is cached and replays with its original status', () => {
    const { middleware } = makeIdem();
    const req = { method: 'POST', headers: { 'idempotency-key': 'k-422' }, ip: '1.2.3.4' };
    let executions = 0;
    const res1 = mkIdemRes();
    res1.statusCode = 422;
    middleware(req, res1, () => { executions += 1; res1.json({ error: 'invalid' }); });
    const res2 = mkIdemRes();
    middleware(req, res2, () => { executions += 1; });
    assert.equal(executions, 1);
    assert.equal(res2.statusCode, 422);
    assert.equal(res2.replayed, 'true');
    assert.deepEqual(res2.body, { error: 'invalid' });
  });

  it('the same key on a different principal or key value does not replay', () => {
    const { middleware } = makeIdem();
    let executions = 0;
    for (const [ip, key] of [['1.2.3.4', 'k-a'], ['5.6.7.8', 'k-a'], ['1.2.3.4', 'k-b']]) {
      const res = mkIdemRes();
      middleware({ method: 'POST', headers: { 'idempotency-key': key }, ip }, res, () => { executions += 1; res.json({ ok: true }); });
    }
    assert.equal(executions, 3);
  });

  it('a finished request with no JSON body drops its reservation so a retry executes', () => {
    const { middleware, cache } = makeIdem();
    const req = { method: 'POST', headers: { 'idempotency-key': 'k-nobody' }, ip: '1.2.3.4' };
    const listeners: Record<string, any> = {};
    const resA = mkIdemRes();
    resA.on = (ev: string, fn: any) => { listeners[ev] = fn; };
    middleware(req, resA, () => {});
    assert.equal(cache.size, 1);
    listeners['finish']();
    assert.equal(cache.size, 0);
    let executions = 0;
    middleware(req, mkIdemRes(), () => { executions += 1; });
    assert.equal(executions, 1);
  });

  it('evicts the oldest entry once maxEntries is reached', () => {
    const { middleware, cache } = createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 2 });
    const send = (key: string) => {
      const res = mkIdemRes();
      middleware({ method: 'POST', headers: { 'idempotency-key': key }, ip: '1.2.3.4' }, res, () => { res.json({ key }); });
    };
    send('k1');
    send('k2');
    send('k3');
    // The in-flight reservation counts toward the cap, so a cap of 2 keeps one finished entry.
    assert.deepEqual([...cache.keys()], ['1.2.3.4:POST::k3']);
    let executions = 0;
    middleware({ method: 'POST', headers: { 'idempotency-key': 'k1' }, ip: '1.2.3.4' }, mkIdemRes(), () => { executions += 1; });
    assert.equal(executions, 1, 'the evicted key executes again');
  });

  it('the mount uses getRequestIp', async () => {
    // T57 F1: under TRUST_PROXY, req.ip follows a forgeable X-Forwarded-For.
    const config = { TRUST_PROXY: true, IDEMPOTENCY_TTL: 300_000, IDEMPOTENCY_MAX_ENTRIES: 5000 };
    const { getRequestIp } = createRequestHelpers({ config, log: { warn() {} }, sendError, ErrorCodes });
    const { app } = makeMiddlewareApp({ config, ctx: { getRequestIp } });
    let executions = 0;
    app.post('/api/v1/__idem__', (_req: any, res: any) => { executions += 1; res.json({ n: executions }); });

    const send = (xff: string) =>
      request(app)
        .post('/api/v1/__idem__')
        .set('Idempotency-Key', 'k-mount')
        .set('cf-connecting-ip', '203.0.113.7')
        .set('X-Forwarded-For', xff);
    const first = await send('198.51.100.1');
    const second = await send('198.51.100.2');
    assert.equal(executions, 1);
    assert.equal(second.headers['x-idempotency-replayed'], 'true');
    assert.deepEqual(second.body, first.body);
  });

  it('the mount keys by the session user', async () => {
    const sessions: Record<string, string> = { ['a'.repeat(64)]: 'u1', ['b'.repeat(64)]: 'u2' };
    const { app } = makeMiddlewareApp({
      config: { IDEMPOTENCY_TTL: 300_000, IDEMPOTENCY_MAX_ENTRIES: 5000, USER_SESSION_COOKIE: 'sid' },
      ctx: {
        resolveUserRequestSession: async (req: any) => {
          const token = req.get('X-User-Token');
          return sessions[token] ? { token, source: 'header', session: { userId: sessions[token] } } : null;
        },
      },
    });
    let executions = 0;
    app.post('/api/v1/__idem__', (_req: any, res: any) => { executions += 1; res.json({ n: executions }); });

    const send = (token: string) =>
      request(app).post('/api/v1/__idem__').set('Idempotency-Key', 'k-user').set('X-User-Token', token);
    await send('a'.repeat(64));
    await send('b'.repeat(64));
    const again = await send('a'.repeat(64));
    assert.equal(executions, 2, 'two users on one IP each execute');
    assert.equal(again.headers['x-idempotency-replayed'], 'true');
    assert.deepEqual(again.body, { n: 1 });
  });
});

describe('middleware: per-endpoint latency', () => {
  it('records a matched route by its pattern and never keys by an unmatched path', async () => {
    const metrics: any = { totalRequests: 0, totalDuration: 0, requestCount: 0, totalErrors: 0, statusCodes: {}, endpointLatency: {} };
    const { app } = makeMiddlewareApp({ ctx: { state: { metrics, timers: [] } } });
    app.get('/api/v1/things/:id', (_req: any, res: any) => res.json({ ok: true }));
    app.use('/api', (_req: any, res: any) => sendError(res, 404, 'Not found', ErrorCodes.NOT_FOUND));

    for (let i = 0; i < 5; i += 1) await request(app).get(`/api/v1/z${i}`).expect(404);
    assert.deepEqual(metrics.endpointLatency, {});
    // The unmatched requests still count in the totals.
    assert.equal(metrics.totalRequests, 5);
    assert.equal(metrics.statusCodes['4xx'], 5);

    await request(app).get('/api/v1/things/a').expect(200);
    await request(app).get('/api/v1/things/b').expect(200);
    assert.deepEqual(Object.keys(metrics.endpointLatency), ['GET /api/v1/things/:id']);
    assert.equal(metrics.endpointLatency['GET /api/v1/things/:id'].count, 2);
  });
});

describe('middleware: response listener cap', () => {
  it('raises the ServerResponse max listeners to 20 before any other middleware', async () => {
    const { app } = makeMiddlewareApp();
    app.get('/__cap__', (_req: any, res: any) => res.json({ cap: res.getMaxListeners() }));
    const res = await request(app).get('/__cap__');
    assert.equal(res.body.cap, 20);
  });
});

// ── Request timeout (real configureMiddleware registration) ──────────────

describe('middleware: request timeout (real configureMiddleware)', () => {
  it('returns 408 via the real sendError/ErrorCodes wiring once the real timeout fires', async () => {
    const { app } = makeMiddlewareApp({ config: { REQUEST_TIMEOUT_MS: 50 } });
    // Nothing under /api responds, so the real timeout middleware's setTimeout
    // wins the race and calls the real sendError(res, 408, ..., ErrorCodes.INTERNAL_ERROR).
    app.use('/api', (_req: any, _res: any) => {});
    const res = await request(app).get('/api/v1/__hang__');
    assert.equal(res.status, 408);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });

  it('does not double-respond once the response already finished', async () => {
    const { app } = makeMiddlewareApp({ config: { REQUEST_TIMEOUT_MS: 50 } });
    app.get('/api/v1/__fast__', (_req: any, res: any) => res.json({ ok: true }));
    const res = await request(app).get('/api/v1/__fast__');
    assert.equal(res.status, 200);
    // Wait past the timeout window: if the real code's headersSent guard (and
    // clearTimeout) were broken, the stale timer would try to write a second,
    // now-invalid response here.
    await new Promise((r) => setTimeout(r, 120));
  });
});

describe('middleware: crews rate limit', () => {
  it('limits crew writes but never spends the budget on reads (FND-002)', async () => {
    const calls: string[] = [];
    const { app } = makeMiddlewareApp({
      ctx: {
        rateLimit: (_max: number, scope: string) => (req: any, res: any, next: any) => {
          if (scope !== 'crews') return next();
          calls.push(req.method);
          return sendError(res, 429, 'Too many requests', ErrorCodes.RATE_LIMITED);
        },
      },
    });
    app.all('/api/v1/crews/:id/days', (_req: any, res: any) => res.json({ ok: true }));

    await request(app).get('/api/v1/crews/abc/days').expect(200);
    await request(app).post('/api/v1/crews/abc/days').expect(429);
    assert.deepEqual(calls, ['POST']);
  });
});

describe('middleware: global rate limit skip', () => {
  it('skips only the POST web-vitals beacon, not other methods on that path', async () => {
    const counted: string[] = [];
    const { app } = makeMiddlewareApp({
      ctx: {
        rateLimit: (...args: any[]) => (req: any, _res: any, next: any) => {
          if (args.length === 0) counted.push(req.method);
          next();
        },
      },
    });
    app.all('/api/v1/metrics/web-vitals', (_req: any, res: any) => res.json({ ok: true }));

    await request(app).post('/api/v1/metrics/web-vitals').expect(200);
    await request(app).get('/api/v1/metrics/web-vitals').expect(200);
    assert.deepEqual(counted, ['GET']);
  });
});

describe('middleware: request log error detail', () => {
  it('adds the error code and message to a 5xx request log line (FND-096)', async () => {
    const lines: any[] = [];
    const { app } = makeMiddlewareApp({
      ctx: { log: { info() {}, warn() {}, error: (_m: string, meta: any) => lines.push(meta) } },
    });
    app.get('/api/v1/boom', (_req: any, res: any) => sendError(res, 500, 'Could not load', ErrorCodes.INTERNAL_ERROR));

    await request(app).get('/api/v1/boom').expect(500);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].errorCode, ErrorCodes.INTERNAL_ERROR);
    assert.equal(lines[0].errorMessage, 'Could not load');
  });
});

describe('middleware: NUL in input (SEC-NUL-500)', () => {
  const makeApp = () => {
    const { app } = makeMiddlewareApp();
    app.all('/api/v1/echo/:id', (_req: any, res: any) => res.json({ ok: true }));
    return app;
  };

  it('answers 400 INVALID_INPUT for an encoded NUL in the path', async () => {
    const res = await request(makeApp()).get('/api/v1/echo/ab%00cd').expect(400);
    assert.equal(res.body.error.code, ErrorCodes.INVALID_INPUT);
  });

  it('answers 400 for an encoded NUL in the query string', async () => {
    await request(makeApp()).get('/api/v1/echo/x?q=a%00b').expect(400);
  });

  it('answers 400 for a NUL in a top-level body string, so the unauthenticated login body is covered', async () => {
    await request(makeApp()).post('/api/v1/echo/x').send({ username: 'bad\u0000name', password: 'x' }).expect(400);
  });

  it('answers 400 for a NUL nested in arrays and objects, and in a key', async () => {
    const app = makeApp();
    await request(app).post('/api/v1/echo/x').send({ question: 'q', options: ['a', 'b\u0000'] }).expect(400);
    await request(app).post('/api/v1/echo/x').send({ a: { b: [{ c: 'd\u0000' }] } }).expect(400);
    await request(app).post('/api/v1/echo/x').send({ 'k\u0000': 'v' }).expect(400);
  });

  it('walks a large flat array without a stack overflow, and still finds a NUL at its end', async () => {
    const { app } = makeMiddlewareApp({ config: { JSON_LIMIT: '8mb' } });
    app.post('/api/v1/echo/x', (_req: any, res: any) => res.json({ ok: true }));
    const zeros = new Array(1_500_000).fill(0);
    await request(app).post('/api/v1/echo/x').send(zeros).expect(200);
    await request(app).post('/api/v1/echo/x').send([...zeros, 'a b']).expect(400);
  });

  it('logs and counts a rejected request', async () => {
    const lines: any[] = [];
    const { app } = makeMiddlewareApp({ ctx: { log: { info() {}, warn: (m: string, meta: any) => m === 'request' && lines.push(meta), error() {} } } });
    app.all('/api/v1/echo/:id', (_req: any, res: any) => res.json({ ok: true }));

    await request(app).post('/api/v1/echo/x').send({ a: 'b ' }).expect(400);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].status, 400);
  });

  it('lets ordinary input, including an escaped backslash-zero, through', async () => {
    const app = makeApp();
    await request(app).get('/api/v1/echo/ab%2500cd?q=%E2%9C%93').expect(200);
    await request(app).post('/api/v1/echo/x').send({ note: 'a\\u0000b', n: 1, ok: true, nothing: null, list: ['x'] }).expect(200);
  });
});

describe('middleware: request log path (SEC-LOG-PII)', () => {
  it('logs a join-preview invite code as a placeholder', async () => {
    const lines: any[] = [];
    const { app } = makeMiddlewareApp({ ctx: { log: { info: (_m: string, meta: any) => lines.push(meta), warn() {}, error() {} } } });
    app.get('/api/v1/crews/join-preview/:code', (_req: any, res: any) => res.json({ ok: true }));

    await request(app).get('/api/v1/crews/join-preview/SECRETCODE1?x=1').expect(200);
    assert.equal(lines[0].path, '/api/v1/crews/join-preview/:code');
  });

  it('logs the legacy /crews/join invite code as a placeholder', async () => {
    const lines: any[] = [];
    const { app } = makeMiddlewareApp({ ctx: { log: { info: (_m: string, meta: any) => lines.push(meta), warn() {}, error() {} } } });
    app.get('/api/v1/crews/join/:code', (_req: any, res: any) => res.redirect(301, '/'));

    await request(app).get('/api/v1/crews/join/SECRETCODE1').redirects(0).expect(301);
    assert.equal(lines[0].path, '/api/v1/crews/join/:code');
  });

  it('keeps the invite code out of the request timeout log', async () => {
    const lines: any[] = [];
    const { app } = makeMiddlewareApp({
      config: { REQUEST_TIMEOUT_MS: 50 },
      ctx: { log: { info() {}, warn: (m: string, meta: any) => m === 'request timeout' && lines.push(meta), error() {} } },
    });
    app.use('/api', (_req: any, _res: any) => {});

    await request(app).get('/api/v1/crews/join-preview/SECRETCODE1').expect(408);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].path, '/v1/crews/join-preview/:code');
  });
});

describe('middleware: idempotency skips auth routes (SEC-IDEMP-TOKEN-CACHE)', () => {
  it('never stores or replays a response from /api/v1/auth', async () => {
    const { app } = makeMiddlewareApp();
    let runs = 0;
    app.post('/api/v1/auth/login', (_req: any, res: any) => res.json({ token: `t${++runs}` }));
    app.post('/api/v1/other', (_req: any, res: any) => res.json({ n: ++runs }));

    const first = await request(app).post('/api/v1/auth/login').set('Idempotency-Key', 'k1').send({});
    const second = await request(app).post('/api/v1/auth/login').set('Idempotency-Key', 'k1').send({});
    assert.notEqual(first.body.token, second.body.token);
    assert.equal(second.headers['x-idempotency-replayed'], undefined);

    await request(app).post('/api/v1/other').set('Idempotency-Key', 'k2').send({});
    const replay = await request(app).post('/api/v1/other').set('Idempotency-Key', 'k2').send({});
    assert.equal(replay.headers['x-idempotency-replayed'], 'true');
  });

  it('matches the auth prefix in any case, as Express routing does', async () => {
    const { app } = makeMiddlewareApp();
    let runs = 0;
    app.post('/api/v1/auth/login', (_req: any, res: any) => res.json({ token: `t${++runs}` }));

    const first = await request(app).post('/api/v1/AUTH/login').set('Idempotency-Key', 'k3').send({});
    const second = await request(app).post('/api/v1/AUTH/login').set('Idempotency-Key', 'k3').send({});
    assert.notEqual(first.body.token, second.body.token);
    assert.equal(second.headers['x-idempotency-replayed'], undefined);
  });
});

describe('middleware: keyed write looks up the session once', () => {
  const token = 'a'.repeat(64);
  function makeCountingApp() {
    let lookups = 0;
    const sessionsStore = {
      validateUserSession: async () => { lookups += 1; return { userId: 'u1', username: 'Alice' }; },
    };
    const stores: any = {
      sessions: sessionsStore,
      roles: { hasRole: async () => false },
      pool: { query: async () => ({ rows: [] }) },
      auditLog: { insert: async () => {} },
    };
    const helpers = createSessionHelpers({
      config: { SESSION_TTL: 86_400_000, USER_SESSION_MAX: 5, USER_SESSION_COOKIE: 'sid' },
      stores,
      getIO: () => null,
      resolveRequestToken: (req: any, header: string) => ({ token: req.get(header) || null, source: 'header' }),
      disconnectSocket: () => {},
      emitPresence: () => {},
      disconnectUserSockets: () => {},
      fetchRevocationSockets: async () => [],
      sendError,
      ErrorCodes,
    });
    const { app } = makeMiddlewareApp({
      config: { IDEMPOTENCY_TTL: 300_000, IDEMPOTENCY_MAX_ENTRIES: 5000, USER_SESSION_COOKIE: 'sid' },
      ctx: { stores, resolveUserRequestSession: helpers.resolveUserRequestSession },
    });
    const guard = createArchivedGuard({
      stores, resolveUserRequestSession: helpers.resolveUserRequestSession, log: { error() {} }, sendError, ErrorCodes,
    });
    const router = express.Router();
    // The archived guard reads req.path, so mount it as the real app does, under /api/v1.
    router.put('/profiles/:id', guard, helpers.userAuth, (req: any, res: any) => res.json({ user: req.user.userId }));
    app.use('/api/v1', router);
    return { app, lookups: () => lookups };
  }

  it('does one user_sessions lookup for a keyed PUT through idempotency, archived guard and userAuth', async () => {
    const { app, lookups } = makeCountingApp();
    const res = await request(app).put('/api/v1/profiles/p1').set('Idempotency-Key', 'k-1').set('X-User-Token', token);
    assert.equal(res.status, 200);
    assert.equal(lookups(), 1);
  });

  it('does one lookup for an unkeyed PUT', async () => {
    const { app, lookups } = makeCountingApp();
    const res = await request(app).put('/api/v1/profiles/p1').set('X-User-Token', token);
    assert.equal(res.status, 200);
    assert.equal(lookups(), 1);
  });

  it('looks up again for the next request', async () => {
    const { app, lookups } = makeCountingApp();
    await request(app).put('/api/v1/profiles/p1').set('X-User-Token', token);
    await request(app).put('/api/v1/profiles/p1').set('X-User-Token', token);
    assert.equal(lookups(), 2);
  });
});

describe('middleware: legal pages revalidate, other HTML stays no-store', () => {
  const { app } = makeMiddlewareApp({ ctx: { setNoStore: (res: any) => res.setHeader('Cache-Control', 'no-store') } });

  for (const file of LEGAL_PAGES) {
    it(`/${file} sends no-cache with an ETag`, async () => {
      const res = await request(app).get(`/${file}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers['cache-control'], 'no-cache');
      assert.ok(res.headers['etag']);
    });
  }

  it('answers a matching If-None-Match on /privacy.html with 304', async () => {
    const first = await request(app).get('/privacy.html');
    const second = await request(app).get('/privacy.html').set('If-None-Match', String(first.headers['etag']));
    assert.equal(second.status, 304);
    assert.equal(second.text, '');
    assert.equal(second.headers['cache-control'], 'no-cache');
  });

  it('keeps no-store on the other HTML files', async () => {
    const res = await request(app).get('/offline.html');
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
  });
});

describe('middleware: requests in flight', () => {
  it('counts a request until its response is sent', async () => {
    const { app, inFlightRequests } = makeMiddlewareApp();
    let during = -1;
    app.get('/api/v1/held', (_req: any, res: any) => {
      during = inFlightRequests.count;
      res.json({});
    });
    await request(app).get('/api/v1/held');
    assert.equal(during, 1);
    assert.equal(inFlightRequests.count, 0);
  });

  it('does not count a request whose client left before the counter ran', async () => {
    // A slow rate limit check: the client is gone by the time it lets the request through.
    let passed!: () => void;
    const through = new Promise<void>((resolve) => { passed = resolve; });
    const waitForClose = (_req: any, res: any, next: any) => res.once('close', () => { next(); passed(); });
    const { app, inFlightRequests } = makeMiddlewareApp({ ctx: { rateLimit: (...args: any[]) => (args.length === 0 ? waitForClose : (_q: any, _s: any, n: any) => n()) } });

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const client = http.get({ port: (server.address() as AddressInfo).port, host: '127.0.0.1', path: '/api/v1/anything' });
    client.on('error', () => {});
    await once(server, 'request');
    client.destroy();
    await through;
    // Shutdown waits for this count to reach 0, up to its 30 s limit.
    assert.equal(inFlightRequests.count, 0);
    server.close();
  });
});
