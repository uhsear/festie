process.env.REDIS_ENABLED = 'false';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';
import express from 'express';
import request from 'supertest';

import { configureMiddleware } from '../lib/middleware.js';
import { sendError, ErrorCodes } from '../lib/response.js';

let PUBLIC_DIR = '';
let WEB_DIST = '';
before(() => {
  PUBLIC_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'festie-static-'));
  WEB_DIST = path.join(PUBLIC_DIR, 'web-dist');
  fs.mkdirSync(path.join(PUBLIC_DIR, 'api'), { recursive: true });
  fs.writeFileSync(path.join(PUBLIC_DIR, 'api', 'planted.txt'), 'planted');
  fs.writeFileSync(path.join(PUBLIC_DIR, 'robots.txt'), 'User-agent: *');
  fs.mkdirSync(path.join(WEB_DIST, 'api'), { recursive: true });
  fs.writeFileSync(path.join(WEB_DIST, 'api', 'planted.txt'), 'planted');
  fs.writeFileSync(path.join(WEB_DIST, 'manifest.webmanifest'), '{}');
  fs.mkdirSync(path.join(WEB_DIST, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(WEB_DIST, 'assets', 'app.0123456789ab.js'), 'export {};');
});
after(() => fs.rmSync(PUBLIC_DIR, { recursive: true, force: true }));

function makeApp() {
  const app = express();
  configureMiddleware(app as any, {
    express,
    config: {
      TRUST_PROXY: false,
      PUBLIC_ORIGIN: '',
      NODE_ENV: 'production',
      PUBLIC_DIR,
      WEB_DIST,
      JSON_LIMIT: '1mb',
      API_VERSION: '1',
      REQUEST_TIMEOUT_MS: 10_000,
      MOBILE_ORIGINS: [],
      PROFILE_RATE_LIMIT_MAX: 100,
      OVERLAP_RATE_LIMIT_MAX: 100,
    },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    state: {
      metrics: { totalRequests: 0, totalDuration: 0, requestCount: 0, totalErrors: 0, statusCodes: {}, endpointLatency: {} },
      timers: [],
    },
    contentSecurityPolicy: "default-src 'self'",
    enforceAllowedOrigin: (_req: any, _res: any, next: any) => next(),
    avatarDirPath: () => path.join(PUBLIC_DIR, 'uploads', 'avatars'),
    isAllowedOrigin: () => false,
    setNoStore: () => {},
    getRequestIp: (req: any) => req.ip || '127.0.0.1',
    rateLimit: () => (_req: any, _res: any, next: any) => next(),
    authRateLimit: (_req: any, _res: any, next: any) => next(),
    loginIpRateLimit: (_req: any, _res: any, next: any) => next(),
    sendError,
    ErrorCodes,
    generateOpenAPISpec: () => ({}),
    stores: { auditLog: { insert: async () => {} } },
  } as any);
  // Stands in for the API routers and the final 404 handler that server.ts mounts after the middleware.
  app.get('/api/v1/ping', (_req, res) => res.json({ ok: true }));
  app.use('/api', (_req, res) => res.status(404).json({ from: 'api-handler' }));
  return app;
}

describe('root static mounts', () => {
  it('lets an unknown /api path reach the API handler', async () => {
    const res = await request(makeApp()).get('/api/v1/nonexistent');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { from: 'api-handler' });
  });

  it('never serves a file under /api from public/ or the web build', async () => {
    const res = await request(makeApp()).get('/api/planted.txt');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { from: 'api-handler' });
  });

  it('still routes real API paths', async () => {
    const res = await request(makeApp()).get('/api/v1/ping');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
  });

  it('still serves a public/ file with its cache header', async () => {
    const res = await request(makeApp()).get('/robots.txt');
    assert.equal(res.status, 200);
    assert.equal(res.text, 'User-agent: *');
    assert.match(res.headers['cache-control'] ?? '', /max-age=604800/);
  });

  it('still serves web build files with their cache headers', async () => {
    const app = makeApp();
    const hashed = await request(app).get('/assets/app.0123456789ab.js');
    assert.equal(hashed.status, 200);
    assert.match(hashed.headers['cache-control'] ?? '', /immutable/);
    const root = await request(app).get('/manifest.webmanifest');
    assert.equal(root.status, 200);
    assert.equal(root.headers['cache-control'], 'public, max-age=300, must-revalidate');
  });
});
