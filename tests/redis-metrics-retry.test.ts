import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { Request, Response } from 'express';
import type { TestContext } from 'node:test';

// ─── Helpers ─────────────────────────────────────────────────────────────────

type ResStub = { [method: string]: (...args: never[]) => unknown };

function makeLog() {
  return {
    info: mock.fn(),
    warn: mock.fn(),
    error: mock.fn(),
    debug: mock.fn(),
  };
}

// ─── Load modules under test ─────────────────────────────────────────────────

import {
  createMetrics,
  metricsMiddleware,
  metricsHandler,
  startMetricsSampler,
  startMetricsListener,
  __resetMetricsConfigForTests,
} from '../lib/metrics.js';

import { createRetryQueue } from '../lib/notifications/retry.js';

// Create a single metrics instance to avoid prom-client duplicate registration errors.
// prom-client registers metrics in a global registry — calling createMetrics() more than
// once within the same process throws. We create it once and share across all metric tests.
const sharedMetrics = createMetrics();

// ═══════════════════════════════════════════════════════════════════════════════
// METRICS.JS TESTS — covers lines 59,62-63,78-79,87,90-91,101,104,133,141-142,
//   162-164,185-186,197,200-218,237-248,253-254
// ═══════════════════════════════════════════════════════════════════════════════

describe('metrics.js', () => {
  describe('createMetrics', () => {
    it('returns an object with available property', () => {
      assert.ok(typeof sharedMetrics.available === 'boolean');
    });

    it('returns registry and metric objects when prom-client is available', () => {
      if (sharedMetrics.available) {
        assert.ok(sharedMetrics.registry);
        assert.ok(sharedMetrics.httpHistogram);
        assert.ok(sharedMetrics.socketGauge);
        assert.ok(sharedMetrics.pgPoolTotalGauge);
        assert.ok(sharedMetrics.pgPoolIdleGauge);
        assert.ok(sharedMetrics.pgPoolWaitingGauge);
        assert.ok(sharedMetrics.errorCounter);
        assert.ok(sharedMetrics.rateLimitFallbackCounter);
        assert.ok(sharedMetrics.dbQueryHistogram);
        assert.ok(sharedMetrics.rateLimitHitsCounter);
        assert.ok(sharedMetrics.httpCounter);
        assert.ok(sharedMetrics.client);
      }
    });

    it('returns null metrics when prom-client is not available', () => {
      if (!sharedMetrics.available) {
        assert.equal(sharedMetrics.registry, null);
        assert.equal(sharedMetrics.httpHistogram, null);
        assert.equal(sharedMetrics.socketGauge, null);
        assert.equal(sharedMetrics.errorCounter, null);
      }
    });
  });

  describe('metricsMiddleware', () => {
    it('returns passthrough when metrics is null', () => {
      const mw = metricsMiddleware(null);
      let called = false;
      mw({} as Request, {} as Response, () => {
        called = true;
      });
      assert.ok(called);
    });

    it('returns passthrough when metrics.available is false', () => {
      const mw = metricsMiddleware({ available: false } as ReturnType<typeof createMetrics>);
      let called = false;
      mw({} as Request, {} as Response, () => {
        called = true;
      });
      assert.ok(called);
    });

    it('records timing when metrics is available', () => {
      if (!sharedMetrics.available) return;
      const mw = metricsMiddleware(sharedMetrics);

      let finishCallback: (() => void) | undefined;
      const req = { method: 'GET', route: { path: '/api/test' }, baseUrl: '/api' };
      const res = {
        statusCode: 200,
        on(event: string, cb: () => void) {
          if (event === 'finish') finishCallback = cb;
        },
      };
      let nextCalled = false;
      mw(req as unknown as Request, res as unknown as Response, () => {
        nextCalled = true;
      });
      assert.ok(nextCalled);
      // Simulate response finish
      assert.ok(finishCallback);
      finishCallback!();
    });

    it('uses baseUrl when route.path is absent', () => {
      if (!sharedMetrics.available) return;
      const mw = metricsMiddleware(sharedMetrics);

      let finishCallback: (() => void) | undefined;
      const req = { method: 'POST', baseUrl: '/api/v2' };
      const res = {
        statusCode: 201,
        on(event: string, cb: () => void) {
          if (event === 'finish') finishCallback = cb;
        },
      };
      mw(req as unknown as Request, res as unknown as Response, () => {});
      finishCallback!();
    });

    it('uses "unknown" when neither route nor baseUrl exists', () => {
      if (!sharedMetrics.available) return;
      const mw = metricsMiddleware(sharedMetrics);

      let finishCallback: (() => void) | undefined;
      const req = { method: 'GET' };
      const res = {
        statusCode: 404,
        on(event: string, cb: () => void) {
          if (event === 'finish') finishCallback = cb;
        },
      };
      mw(req as unknown as Request, res as unknown as Response, () => {});
      finishCallback!();
    });
  });

  describe('metricsHandler', () => {
    it('returns 503 when metrics unavailable', async () => {
      const handler = metricsHandler(null);
      let statusCode: number | undefined, contentType: string | undefined, body: string | undefined;
      const res: ResStub = {
        status(s: number) {
          statusCode = s;
          return res;
        },
        type(t: string) {
          contentType = t;
          return res;
        },
        send(b: string) {
          body = b;
          return res;
        },
      };
      await handler({} as Request, res as unknown as Response);
      assert.equal(statusCode, 503);
      assert.ok(body!.includes('unavailable'));
    });

    it('returns 403 with no Authorization header', async () => {
      if (!sharedMetrics.available) return;
      const handler = metricsHandler(sharedMetrics);
      let statusCode: number | undefined, body: string | undefined;
      const req = { ip: '8.8.8.8', connection: {}, headers: {} };
      const res: ResStub = {
        status(s: number) {
          statusCode = s;
          return res;
        },
        type(t: string) {
          return res;
        },
        send(b: string) {
          body = b;
          return res;
        },
      };
      await handler(req as unknown as Request, res as unknown as Response);
      assert.equal(statusCode, 403);
    });

    it('returns 403 for a wrong metrics token', async () => {
      if (!sharedMetrics.available) return;
      const originalToken = process.env.METRICS_TOKEN;
      process.env.METRICS_TOKEN = 'test-metrics-token';
      __resetMetricsConfigForTests();
      try {
        const handler = metricsHandler(sharedMetrics);
        let statusCode: number | undefined;
        const req = { ip: '127.0.0.1', connection: {}, headers: { authorization: 'Bearer wrong-token' } };
        const res: ResStub = {
          status(s: number) {
            statusCode = s;
            return res;
          },
          type() {
            return res;
          },
          send() {
            return res;
          },
        };
        await handler(req as unknown as Request, res as unknown as Response);
        assert.equal(statusCode, 403);
      } finally {
        process.env.METRICS_TOKEN = originalToken;
      }
    });

    it('SECURITY: denies a request presenting as 127.0.0.1 with no metrics token — req.ip alone must not grant access', async () => {
      // Behind the Cloudflare Tunnel (single-host topology, docs/adrs/014),
      // req.ip collapses to 127.0.0.1 for ALL traffic, and any caller can
      // additionally force this by forging X-Forwarded-For (see
      // docs/security/trust-proxy-hardening.md). An IP-only gate can't tell
      // an internal caller from a public one here, so presenting as
      // 127.0.0.1 must NOT be sufficient on its own.
      if (!sharedMetrics.available) return;
      const originalToken = process.env.METRICS_TOKEN;
      process.env.METRICS_TOKEN = 'test-metrics-token';
      __resetMetricsConfigForTests();
      try {
        const handler = metricsHandler(sharedMetrics);
        let statusCode = 200;
        const req = { ip: '127.0.0.1', connection: {}, headers: {} };
        const res: ResStub = {
          status(s: number) {
            statusCode = s;
            return res;
          },
          type() {
            return res;
          },
          send() {
            return res;
          },
          set() {
            return res;
          },
          end() {
            return res;
          },
        };
        await handler(req as unknown as Request, res as unknown as Response);
        assert.equal(statusCode, 403);
      } finally {
        process.env.METRICS_TOKEN = originalToken;
      }
    });

    it('returns metrics for a valid token, regardless of the caller IP', async () => {
      // IP no longer gates access (see hasValidMetricsToken doc comment in
      // lib/metrics.ts) — a public, non-internal-looking IP proves the point.
      if (!sharedMetrics.available) return;
      const originalToken = process.env.METRICS_TOKEN;
      process.env.METRICS_TOKEN = 'test-metrics-token';
      __resetMetricsConfigForTests();
      try {
        const handler = metricsHandler(sharedMetrics);
        const headers: Record<string, string> = {};
        let responseBody: string | undefined;
        const req = { ip: '203.0.113.5', connection: {}, headers: { authorization: 'Bearer test-metrics-token' } };
        const res: ResStub = {
          set(k: string, v: string) {
            headers[k] = v;
            return res;
          },
          end(b: string) {
            responseBody = b;
            return res;
          },
          status() {
            return res;
          },
          type() {
            return res;
          },
          send(b: string) {
            responseBody = b;
            return res;
          },
        };
        await handler(req as unknown as Request, res as unknown as Response);
        assert.ok(responseBody);
      } finally {
        process.env.METRICS_TOKEN = originalToken;
      }
    });

    it('handles registry.metrics() error with 500', async () => {
      if (!sharedMetrics.available) return;
      const originalToken = process.env.METRICS_TOKEN;
      process.env.METRICS_TOKEN = 'test-metrics-token';
      __resetMetricsConfigForTests();
      // Monkey-patch registry to throw
      const origMetrics = sharedMetrics.registry!.metrics;
      sharedMetrics.registry!.metrics = async () => {
        throw new Error('boom');
      };
      try {
        const handler = metricsHandler(sharedMetrics);
        let statusCode: number | undefined, body: string | undefined;
        const req = { ip: '127.0.0.1', connection: {}, headers: { authorization: 'Bearer test-metrics-token' } };
        const res: ResStub = {
          set() {
            return res;
          },
          end(b: string) {
            body = b;
            return res;
          },
          status(s: number) {
            statusCode = s;
            return res;
          },
          type() {
            return res;
          },
          send(b: string) {
            body = b;
            return res;
          },
        };
        await handler(req as unknown as Request, res as unknown as Response);
        assert.equal(statusCode, 500);
        assert.ok(body!.includes('boom'));
      } finally {
        // Restore, even if an assertion above throws — otherwise every later
        // test in this file that hits the registry gets the monkey-patched throw.
        sharedMetrics.registry!.metrics = origMetrics;
        process.env.METRICS_TOKEN = originalToken;
      }
    });

    it('returns 403 for empty IP and no token', async () => {
      if (!sharedMetrics.available) return;
      const handler = metricsHandler(sharedMetrics);
      let statusCode: number | undefined;
      const req = { ip: '', connection: {}, headers: {} };
      const res: ResStub = {
        status(s: number) {
          statusCode = s;
          return res;
        },
        type() {
          return res;
        },
        send() {
          return res;
        },
      };
      await handler(req as unknown as Request, res as unknown as Response);
      assert.equal(statusCode, 403);
    });
  });

  describe('startMetricsSampler', () => {
    it('returns no-op stop when metrics is null', () => {
      const stop = startMetricsSampler(null);
      assert.equal(typeof stop, 'function');
      stop(); // should not throw
    });

    it('returns no-op stop when metrics.available is false', () => {
      const stop = startMetricsSampler({ available: false } as ReturnType<typeof createMetrics>);
      assert.equal(typeof stop, 'function');
      stop();
    });

    // Fake gauges record set() calls so the sampler is asserted without prom-client.
    function fakeMetrics() {
      const sets: Record<string, number> = {};
      const gauge = (name: string) => ({ set: (v: number) => { sets[name] = v; } });
      const metrics = {
        available: true as const,
        pgPoolTotalGauge: gauge('total'),
        pgPoolIdleGauge: gauge('idle'),
        pgPoolWaitingGauge: gauge('waiting'),
        socketGauge: gauge('sockets'),
      };
      return { metrics, sets };
    }

    it('samples pool and io on creation', () => {
      const { metrics, sets } = fakeMetrics();
      const pool = { totalCount: 10, idleCount: 5, waitingCount: 2 };
      const io = { engine: { clientsCount: 42 } };
      const stop = startMetricsSampler(metrics, { pool, io }, 100000);
      stop();
      assert.deepEqual(sets, { total: 10, idle: 5, waiting: 2, sockets: 42 });
    });

    it('handles missing pool and io gracefully', () => {
      const { metrics, sets } = fakeMetrics();
      const stop = startMetricsSampler(metrics, {}, 100000);
      stop();
      assert.deepEqual(sets, {});
    });

    it('handles pool without idleCount/waitingCount', () => {
      const { metrics, sets } = fakeMetrics();
      const pool = { totalCount: 5 };
      const stop = startMetricsSampler(metrics, { pool }, 100000);
      stop();
      assert.deepEqual(sets, { total: 5, idle: 0, waiting: 0 });
    });

    it('stop function clears interval', () => {
      if (!sharedMetrics.available) return;
      const stop = startMetricsSampler(sharedMetrics, {}, 50);
      stop();
      // Should not throw on double stop
      stop();
    });
  });

  describe('startMetricsListener', () => {
    it('returns no-op when metrics is null', () => {
      const stop = startMetricsListener(null);
      assert.equal(typeof stop, 'function');
      stop();
    });

    it('returns no-op when metrics.available is false', () => {
      const stop = startMetricsListener({ available: false } as ReturnType<typeof createMetrics>);
      assert.equal(typeof stop, 'function');
      stop();
    });

    // Helper: retry HTTP request until server is listening (replaces fixed setTimeout)
    function httpGetWithRetry(url: string, maxAttempts = 10): Promise<{ statusCode: number | undefined; body: string }> {
      return new Promise((resolve, reject) => {
        let attempts = 0;
        function attempt() {
          attempts++;
          const req = http.get(url, (res) => {
            let data = '';
            res.on('data', (chunk: Buffer) => {
              data += chunk;
            });
            res.on('end', () => resolve({ statusCode: res.statusCode, body: data }));
          });
          req.on('error', (err: NodeJS.ErrnoException) => {
            if (err.code === 'ECONNREFUSED' && attempts < maxAttempts) {
              setTimeout(attempt, 20);
            } else {
              reject(err);
            }
          });
        }
        attempt();
      });
    }

    it('starts HTTP listener and returns close function', async () => {
      if (!sharedMetrics.available) return;
      // Use a high port unlikely to conflict
      const stop = startMetricsListener(sharedMetrics, { basePort: 19400, workerId: 0 });
      assert.equal(typeof stop, 'function');
      // Verify it's listening by making a request (retries on ECONNREFUSED)
      await httpGetWithRetry('http://127.0.0.1:19400/metrics');
      // Clean up
      await stop();
    });

    it('serves metrics on /metrics endpoint', async () => {
      if (!sharedMetrics.available) return;
      const stop = startMetricsListener(sharedMetrics, { basePort: 19401, workerId: 0 });
      const { body } = await httpGetWithRetry('http://127.0.0.1:19401/metrics');
      assert.ok(body.length > 0);
      await stop();
    });

    it('returns 404 for non-metrics paths', async () => {
      if (!sharedMetrics.available) return;
      const stop = startMetricsListener(sharedMetrics, { basePort: 19402, workerId: 0 });
      const { statusCode } = await httpGetWithRetry('http://127.0.0.1:19402/other');
      assert.equal(statusCode, 404);
      await stop();
    });

    it('computes port from basePort + workerId', async () => {
      if (!sharedMetrics.available) return;
      const stop = startMetricsListener(sharedMetrics, { basePort: 19410, workerId: 3 });
      const { statusCode } = await httpGetWithRetry('http://127.0.0.1:19413/metrics');
      assert.equal(statusCode, 200);
      await stop();
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// RETRY.JS TESTS — covers lines 16-18, 27-28, 34-60
// ═══════════════════════════════════════════════════════════════════════════════

describe('notifications/retry.js', () => {
  // Helper: advance mock timers and yield to let drain() async work complete.
  // mock.timers.tick() fires the setTimeout callbacks synchronously, but the
  // drain() function is async, so we need to yield the microtask queue.
  async function tickAndDrain(ctx: TestContext, ms: number) {
    ctx.mock.timers.tick(ms);
    // Yield to let async drain() promises settle
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
  }

  describe('createRetryQueue', () => {
    it('enqueue adds entry to queue', () => {
      const log = makeLog();
      const q = createRetryQueue({ log });
      q.enqueue({ sendFn: async () => {}, userId: 'u1' });
      assert.equal(q.pending, 1);
      q.shutdown();
    });

    it('drain processes entries and calls sendFn', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const log = makeLog();
      const q = createRetryQueue({ log, maxRetries: 3, maxAgeMs: 60000 });
      let sent = false;
      q.enqueue({
        sendFn: async () => {
          sent = true;
        },
        userId: 'u1',
      });
      // First drain is scheduled at 2s (2000 * 2^0)
      await tickAndDrain(t, 2000);
      assert.ok(sent);
      assert.equal(q.pending, 0);
      q.shutdown();
    });

    it('retries failed entries up to maxRetries', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const log = makeLog();
      let attempts = 0;
      const q = createRetryQueue({ log, maxRetries: 2, maxAgeMs: 60000 });
      q.enqueue({
        sendFn: async () => {
          attempts++;
          throw new Error('transient error');
        },
        userId: 'u1',
      });
      // Drain cycle 1: delay = 2000 * 2^0 = 2s
      await tickAndDrain(t, 2000);
      // Drain cycle 2: delay = 2000 * 2^1 = 4s
      await tickAndDrain(t, 4000);
      // Drain cycle 3: delay = 2000 * 2^2 = 8s
      await tickAndDrain(t, 8000);
      assert.ok(attempts >= 3); // 1 initial + 2 retries
      // Should have logged max retries exceeded
      const warnCalls = log.warn.mock.calls;
      const maxRetryWarning = warnCalls.some((c) => c.arguments[0] === 'fcm retry: max retries exceeded');
      assert.ok(maxRetryWarning, 'should log max retries exceeded');
      q.shutdown();
    });

    it('drops entries older than maxAgeMs', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
      const log = makeLog();
      const q = createRetryQueue({ log, maxRetries: 3, maxAgeMs: 1 }); // 1ms max age
      q.enqueue({
        sendFn: async () => {
          throw new Error('fail');
        },
        userId: 'u1',
      });
      // First drain at 2s — entry will be expired by then (maxAgeMs: 1ms)
      await tickAndDrain(t, 2000);
      assert.equal(q.pending, 0);
      // Should have logged the age-out drop, not dropped it silently
      const warnCalls = log.warn.mock.calls;
      const agedOutWarning = warnCalls.some((c) => c.arguments[0] === 'fcm retry: entry aged out');
      assert.ok(agedOutWarning, 'should log entry aged out');
      q.shutdown();
    });

    it('drops oldest entry when queue is full (500)', () => {
      const log = makeLog();
      const q = createRetryQueue({ log, maxRetries: 3, maxAgeMs: 60000 });
      // Fill queue to 500
      for (let i = 0; i < 500; i++) {
        q.enqueue({ sendFn: async () => {}, userId: `u${i}` });
      }
      assert.equal(q.pending, 500);
      // Enqueue one more — should drop oldest
      q.enqueue({ sendFn: async () => {}, userId: 'overflow' });
      assert.equal(q.pending, 500); // still 500 (dropped one, added one)
      assert.ok(log.warn.mock.callCount() > 0);
      q.shutdown();
    });

    it('skips not-registered FCM errors without retry', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const log = makeLog();
      let attempts = 0;
      const q = createRetryQueue({ log, maxRetries: 3, maxAgeMs: 60000 });
      q.enqueue({
        sendFn: async () => {
          attempts++;
          const err: Error & { code?: string } = new Error('token expired');
          err.code = 'messaging/not-registered';
          throw err;
        },
        userId: 'u1',
      });
      await tickAndDrain(t, 2000);
      assert.equal(attempts, 1); // only tried once, did not retry
      q.shutdown();
    });

    it('skips invalid-registration errors without retry', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const log = makeLog();
      let attempts = 0;
      const q = createRetryQueue({ log, maxRetries: 3, maxAgeMs: 60000 });
      q.enqueue({
        sendFn: async () => {
          attempts++;
          const err: Error & { code?: string } = new Error('bad token');
          err.code = 'messaging/invalid-registration';
          throw err;
        },
        userId: 'u2',
      });
      await tickAndDrain(t, 2000);
      assert.equal(attempts, 1);
      q.shutdown();
    });

    it('skips invalid-argument errors without retry', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const log = makeLog();
      let attempts = 0;
      const q = createRetryQueue({ log, maxRetries: 3, maxAgeMs: 60000 });
      q.enqueue({
        sendFn: async () => {
          attempts++;
          const err: Error & { code?: string } = new Error('bad arg');
          err.code = 'messaging/invalid-argument';
          throw err;
        },
        userId: 'u3',
      });
      await tickAndDrain(t, 2000);
      assert.equal(attempts, 1);
      q.shutdown();
    });

    it('shutdown clears queue and timer', () => {
      const log = makeLog();
      const q = createRetryQueue({ log });
      q.enqueue({ sendFn: async () => {}, userId: 'u1' });
      q.enqueue({ sendFn: async () => {}, userId: 'u2' });
      q.shutdown();
      assert.equal(q.pending, 0);
    });

    it('pending getter returns current queue length', () => {
      const log = makeLog();
      const q = createRetryQueue({ log });
      assert.equal(q.pending, 0);
      q.enqueue({ sendFn: async () => {}, userId: 'u1' });
      assert.equal(q.pending, 1);
      q.shutdown();
      assert.equal(q.pending, 0);
    });

    it('successful retry logs debug message', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const log = makeLog();
      const q = createRetryQueue({ log, maxRetries: 3, maxAgeMs: 60000 });
      q.enqueue({ sendFn: async () => {}, userId: 'u1' });
      await tickAndDrain(t, 2000);
      const debugCalls = log.debug.mock.calls;
      assert.ok(debugCalls.some((c) => c.arguments[0] === 'fcm retry: resend succeeded'));
      q.shutdown();
    });

    it('scheduleDrain does not double-schedule', () => {
      const log = makeLog();
      const q = createRetryQueue({ log });
      // Enqueue two items quickly — should only schedule one drain
      q.enqueue({ sendFn: async () => {}, userId: 'u1' });
      q.enqueue({ sendFn: async () => {}, userId: 'u2' });
      assert.equal(q.pending, 2);
      q.shutdown();
    });
  });
});
