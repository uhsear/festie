process.env.REDIS_ENABLED = 'false';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import express from 'express';
import request from 'supertest';

import { configureMiddleware } from '../lib/middleware';
import { ErrorCodes, sendError } from '../lib/response';

// An open tab asks for /sw.js every 60 s. no-cache plus the ETag from sendFile turns each check into a 304.
describe('/sw.js cache headers', () => {
  let dir = '';
  let app: express.Express;

  before(() => {
    // Not os.tmpdir(): when TMP sits under a dot folder, sendFile refuses the path as a dotfile.
    dir = fs.mkdtempSync(path.join(import.meta.dirname, 'sw-cache-'));
    fs.mkdirSync(path.join(dir, 'uploads', 'basemaps'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'dist'));
    fs.writeFileSync(path.join(dir, 'dist', 'sw.js'), 'self.addEventListener("install", () => {});\n');
    const log = { info() {}, warn() {}, error() {}, debug() {} };
    const passThrough = () => (_req: any, _res: any, next: any) => next();
    const config = {
      TRUST_PROXY: false, PUBLIC_ORIGIN: 'https://festie.us', NODE_ENV: 'production', PUBLIC_DIR: dir,
      WEB_DIST: path.join(dir, 'dist'), JSON_LIMIT: '1mb', API_VERSION: '1', REQUEST_TIMEOUT_MS: 10_000, MOBILE_ORIGINS: [],
      PROFILE_RATE_LIMIT_MAX: 100, OVERLAP_RATE_LIMIT_MAX: 100,
    };
    app = express();
    configureMiddleware(app as any, {
      express, config, log,
      state: { metrics: { totalRequests: 0, totalDuration: 0, requestCount: 0, totalErrors: 0, statusCodes: {}, endpointLatency: {} }, timers: [] },
      contentSecurityPolicy: "default-src 'self'",
      enforceAllowedOrigin: passThrough(),
      avatarDirPath: () => path.join(dir, 'uploads', 'avatars'),
      isAllowedOrigin: () => false,
      setNoStore: (res: any) => res.setHeader('Cache-Control', 'no-store'),
      getRequestIp: (req: any) => req.ip || '127.0.0.1',
      rateLimit: passThrough,
      authRateLimit: passThrough(),
      loginIpRateLimit: passThrough(),
      sendError,
      ErrorCodes,
      generateOpenAPISpec: () => ({}),
      stores: { auditLog: { insert: async () => {} } },
    } as any);
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('serves the worker with no-cache and an ETag, never max-age or no-store', async () => {
    const res = await request(app).get('/sw.js');
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-cache');
    assert.ok(res.headers['etag']);
  });

  it('answers a matching If-None-Match with 304 and no body', async () => {
    const first = await request(app).get('/sw.js');
    const second = await request(app).get('/sw.js').set('If-None-Match', String(first.headers['etag']));
    assert.equal(second.status, 304);
    assert.equal(second.text, '');
  });
});
