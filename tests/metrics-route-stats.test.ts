import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import express from 'express';
import request from 'supertest';

import { createMetrics, httpRouteStats, metricsMiddleware } from '../lib/metrics.js';
import createAdminMetricsRoutes from '../routes/admin-metrics.js';

// prom-client keeps one global registry per process, so createMetrics() runs once per test file.
const metrics: any = createMetrics();

function sample(text: string, name: string, labels: string): number | undefined {
  const line = text.split('\n').find((l) => l.startsWith(`${name}{`) && l.includes(labels));
  return line === undefined ? undefined : Number(line.slice(line.lastIndexOf(' ') + 1));
}

describe('metricsMiddleware route label', () => {
  it('keeps GET / on two mounted routers apart and templates params', async (t) => {
    if (!metrics.available) return t.skip('prom-client not installed');
    const festivals = express.Router();
    festivals.get('/', (_req, res) => void res.json([]));
    festivals.get('/:id', (_req, res) => void res.json({}));
    const crews = express.Router();
    crews.get('/', (_req, res) => void res.status(401).end());
    crews.get('/:id/members', (_req, res) => void res.json([]));

    const app = express();
    app.use(metricsMiddleware(metrics));
    app.use('/api/v1/festivals', festivals);
    app.use('/api/v1/crews', crews);
    app.get('/api/health', (_req, res) => void res.json({}));

    await request(app).get('/api/v1/festivals');
    await request(app).get('/api/v1/festivals/abc');
    await request(app).get('/api/v1/festivals/def');
    await request(app).get('/api/v1/crews');
    await request(app).get('/api/v1/crews/abc/members');
    await request(app).get('/api/health');
    await request(app).get('/no/such/path/1');
    await request(app).get('/no/such/path/2');

    const text = await metrics.registry.metrics();
    const count = (route: string, status: number) =>
      sample(text, 'festie_http_requests_total', `method="GET",route="${route}",status="${status}"`);
    assert.equal(count('/api/v1/festivals', 200), 1);
    assert.equal(count('/api/v1/festivals/:id', 200), 2);
    assert.equal(count('/api/v1/crews', 401), 1);
    assert.equal(count('/api/v1/crews/:id/members', 200), 1);
    assert.equal(count('/api/health', 200), 1);
    assert.equal(count('unknown', 404), 2, 'unmatched paths share one label, so probing cannot grow cardinality');
    assert.equal(sample(text, 'festie_http_requests_total', 'route="/",'), undefined, 'no merged "/" label');
  });
});

describe('metricsMiddleware route label on the error path', () => {
  it('keeps the mount path when an error reaches the global error handler', async (t) => {
    if (!metrics.available) return t.skip('prom-client not installed');
    const festivals = express.Router();
    festivals.get('/', () => {
      throw new Error('boom');
    });
    const crews = express.Router();
    crews.get('/', () => {
      throw new Error('boom');
    });

    const app = express();
    app.use(metricsMiddleware(metrics));
    app.use('/api/v1/festivals', festivals);
    app.use('/api/v1/crews', crews);
    app.use((_err: any, _req: any, res: any, _next: any) => void res.status(500).json({}));

    await request(app).get('/api/v1/festivals');
    await request(app).get('/api/v1/crews');

    const text = await metrics.registry.metrics();
    const count = (route: string) =>
      sample(text, 'festie_http_requests_total', `method="GET",route="${route}",status="500"`);
    assert.equal(count('/api/v1/festivals'), 1);
    assert.equal(count('/api/v1/crews'), 1);
    assert.equal(sample(text, 'festie_http_requests_total', 'route="/",'), undefined, 'no merged "/" label');
    const row = (await httpRouteStats(metrics)).find((r: any) => r.route === '/api/v1/festivals' && r.method === 'GET');
    assert.equal(row?.errors, 1);
  });
});

describe('httpRouteStats', () => {
  it('returns [] without prom-client metrics', async () => {
    assert.deepEqual(await httpRouteStats(null), []);
    assert.deepEqual(await httpRouteStats({ available: false }), []);
  });

  it('computes count, errors, avg and interpolated quantiles per route, busiest first', async (t) => {
    if (!metrics.available) return t.skip('prom-client not installed');
    const h = metrics.httpHistogram;
    // /stats/a: 8 fast OK requests (3 ms, bucket 0.005) + 2 slow 500s (0.2 s, bucket 0.25).
    for (let i = 0; i < 8; i++) h.observe({ method: 'GET', route: '/stats/a', status: '200' }, 0.003);
    for (let i = 0; i < 2; i++) h.observe({ method: 'GET', route: '/stats/a', status: '500' }, 0.2);
    h.observe({ method: 'POST', route: '/stats/b', status: '201' }, 0.5);

    const rows = (await httpRouteStats(metrics)).filter((r: any) => r.route.startsWith('/stats/'));
    assert.deepEqual(rows.map((r: any) => `${r.method} ${r.route}`), ['GET /stats/a', 'POST /stats/b']);
    const [a, b] = rows as any[];
    assert.equal(a.count, 10);
    assert.equal(a.errors, 2);
    assert.equal(a.avgMs, 42.4); // (8 * 3 + 2 * 200) / 10
    assert.equal(a.p50Ms, 3.13); // rank 5 of 8 in (0, 5 ms]: 5 * 5 / 8
    assert.equal(a.p95Ms, 212.5); // rank 9.5 is 1.5 of 2 samples into (100, 250 ms]: 100 + 150 * 1.5 / 2
    assert.equal(b.count, 1);
    assert.equal(b.p50Ms, 375); // one sample in (250, 500 ms]
  });

  it('caps the row count', async (t) => {
    if (!metrics.available) return t.skip('prom-client not installed');
    for (let i = 0; i < 5; i++) metrics.httpHistogram.observe({ method: 'GET', route: `/cap/${i}`, status: '200' }, 0.001);
    assert.equal((await httpRouteStats(metrics, 2)).length, 2);
  });
});

describe('GET /internal/metrics-json', () => {
  it('includes the per-route stats next to the existing fields', async (t) => {
    if (!metrics.available) return t.skip('prom-client not installed');
    metrics.httpHistogram.observe({ method: 'GET', route: '/json/x', status: '200' }, 0.01);
    const deps: any = {
      adminAuth: (_req: any, _res: any, next: any) => next(),
      setNoStore() {},
      sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
      sendError: (res: any, status: number, message: string) => res.status(status).json({ data: null, error: { message } }),
      ErrorCodes: { FORBIDDEN: 'FORBIDDEN' },
      metrics: { totalRequests: 5, statusCodes: {} },
      promMetrics: metrics,
    };
    const app = express();
    app.use(createAdminMetricsRoutes(deps).router);

    const res = await request(app).get('/internal/metrics-json').expect(200);
    assert.equal(res.body.data.totalRequests, 5);
    const row = res.body.data.routes.find((r: any) => r.route === '/json/x');
    assert.equal(row.count, 1);
    assert.equal(row.p50Ms, 7.5); // 10 ms sits in the (5, 10 ms] bucket
  });
});
