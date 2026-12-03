import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import http from 'http';
import express from 'express';

import createHealthCoreRoutes from '../routes/health-core.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeDeps(overrides: any = {}) {
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  return {
    express,
    log,
    stores: overrides.stores || { pool: { query: async () => ({ rows: [{ '?column?': 1 }] }) } },
    pool: {},
    config: overrides.config || {
      REDIS_ENABLED: false,
      API_VERSION: '1',
      FIREBASE_CREDENTIALS_PATH: '',
      MAX_PICKS: 100,
      MAX_NOTES: 20,
      MAX_NOTE_LENGTH: 500,
      MAX_STATUS_TEXT: 100,
    },
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: number, msg: string, code: string, _details: any, data: any = null) => res.status(status).json({ data, error: { message: msg, status, code: code || 'ERROR' } }),
    ErrorCodes: { MISSING_FIELD: 'MISSING_FIELD', INVALID_INPUT: 'INVALID_INPUT', SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE' },
    rateLimit: () => (req: any, res: any, next: any) => next(),
    redis: overrides.redis || null,
    ...overrides,
  };
}

/** Lightweight supertest replacement using express directly */
function testApp(deps: any) {
  const app = express();
  const result = createHealthCoreRoutes(deps);
  app.use('/', result.router);
  return { app, ...result };
}

async function request(app: any, method: string, path: string, body?: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const port = (server.address() as any).port;
      const options = {
        hostname: '127.0.0.1',
        port,
        path,
        method: method.toUpperCase(),
        headers: body ? { 'Content-Type': 'application/json' } : {},
      };
      const req = http.request(options, (res: any) => {
        let data = '';
        res.on('data', (chunk: any) => { data += chunk; });
        res.on('end', () => {
          server.close();
          try {
            resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) });
          } catch {
            resolve({ status: res.statusCode, headers: res.headers, body: data });
          }
        });
      });
      req.on('error', (err: any) => { server.close(); reject(err); });
      if (body) req.write(JSON.stringify(body));
      req.end();
    });
  });
}

// ─── /health ─────────────────────────────────────────────────────────────────

describe('health-core: GET /health', () => {
  it('returns status ok with uptime', async () => {
    const deps = makeDeps();
    const { app } = testApp(deps);
    const res = await request(app, 'GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, 'ok');
    assert.equal(typeof res.body.data.uptime, 'number');
  });

  it('sets Cache-Control header', async () => {
    const deps = makeDeps();
    const { app } = testApp(deps);
    const res = await request(app, 'GET', '/health');
    assert.ok(res.headers['cache-control'].includes('max-age=5'));
  });
});

// ─── /ready ──────────────────────────────────────────────────────────────────

describe('health-core: GET /ready', () => {
  it('returns 503 when not ready', async () => {
    const deps = makeDeps();
    const { app } = testApp(deps);
    const res = await request(app, 'GET', '/ready');
    assert.equal(res.status, 503);
    assert.equal(res.body.data.status, 'not_ready');
    assert.equal(res.body.error.status, 503);
    assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
  });

  it('returns an error envelope beside data.status when a dependency fails', async () => {
    const deps = makeDeps({ stores: { pool: { query: async () => { throw new Error('down'); } } } });
    const { app, setReady } = testApp(deps);
    setReady(true);
    const res = await request(app, 'GET', '/ready');
    assert.equal(res.status, 503);
    assert.equal(res.body.data.status, 'not_ready');
    assert.equal(res.body.data.checks.database, 'failed');
    assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
  });

  it('returns 200 when ready', async () => {
    const deps = makeDeps();
    const { app, setReady } = testApp(deps);
    setReady(true);
    const res = await request(app, 'GET', '/ready');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, 'ready');
    assert.ok(res.body.data.checks);
    assert.equal(res.body.error, null);
  });

  it('reports redis as disabled when REDIS_ENABLED is false', async () => {
    const deps = makeDeps({ config: { ...makeDeps().config, REDIS_ENABLED: false } });
    const { app, setReady } = testApp(deps);
    setReady(true);
    const res = await request(app, 'GET', '/ready');
    assert.equal(res.body.data.checks.redis, 'disabled');
  });

  it('reports database degraded when stores.pool.query is missing', async () => {
    const deps = makeDeps({ stores: {} });
    const { app, setReady } = testApp(deps);
    setReady(true);
    const res = await request(app, 'GET', '/ready');
    assert.equal(res.body.data.checks.database, 'degraded');
  });
});

// ─── setReady ────────────────────────────────────────────────────────────────

describe('health-core: setReady', () => {
  it('is a function returned by the factory', () => {
    const deps = makeDeps();
    const result = createHealthCoreRoutes(deps);
    assert.equal(typeof result.setReady, 'function');
  });
});

describe('redactCspReport (FND-063)', () => {
  it('drops query strings and unknown fields', async () => {
    const { redactCspReport } = await import('../routes/health-core.js');
    const out = redactCspReport({
      'csp-report': {
        'document-uri': 'https://festie.us/invite/abc?token=secret#frag',
        'blocked-uri': 'https://evil.example/x.js?k=1',
        'violated-directive': 'script-src',
        referrer: 'https://festie.us/?t=secret',
      },
    });
    assert.deepEqual(out, {
      'violated-directive': 'script-src',
      'blocked-uri': 'https://evil.example/x.js',
      'document-uri': 'https://festie.us/invite/abc',
    });
  });
});
