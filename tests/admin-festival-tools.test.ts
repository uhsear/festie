// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Admin festival tools (T34 P1): the festival venue rule and its geocode condition;
// per-set engagement. All dependencies are mocked; no database is needed.

import assert from 'node:assert/strict';
import { describe, test, mock } from 'node:test';
import express from 'express';
import request from 'supertest';
import createAdminRoutes from '../routes/admin.js';
import createFestivalsRoutes from '../routes/festivals.js';
import { schemas, validate, sanitizeFestivalPayload } from '../lib/schemas.js';
import createFestivalsStore from '../lib/db/stores/festivals.js';
import { createAnalyticsStore } from '../lib/db/stores/analytics.js';

const ErrorCodes = {
  INVALID_INPUT: 'INVALID_INPUT',
  NOT_FOUND: 'NOT_FOUND',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  REAUTH_REQUIRED: 'REAUTH_REQUIRED',
  CONFIRM_REMOVALS: 'CONFIRM_REMOVALS',
  FESTIVAL_CHANGED: 'FESTIVAL_CHANGED',
};

const noop = () => {};
const pass = (_req: any, _res: any, next: any) => next();

function baseDeps(overrides: any = {}) {
  const deps: any = {
    express,
    config: {
      ADMIN_WRITE_RATE_LIMIT_MAX: 100,
      MAX_STAGES: 20,
      MAX_DAYS: 10,
      MAX_SETS_PER_DAY: 200,
    },
    log: { info: noop, warn: noop, error: noop, debug: noop },
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: number, message: string, code: string) =>
      res.status(status).json({ data: null, error: { message, status, code } }),
    ErrorCodes,
    adminAuth: (req: any, _res: any, next: any) => {
      req.user = { userId: 'admin-1' };
      next();
    },
    hasRecentAuth: () => true,
    requireRecentAuth: pass,
    rateLimit: () => pass,
    setNoStore: noop,
    getRequestIp: () => '127.0.0.1',
    schemas,
    validate,
    validateQuery: () => pass,
    validateParams: () => (req: any, _res: any, next: any) => {
      req.validatedParams = req.params;
      next();
    },
    invalidateFestivalCache: noop,
    io: { to: () => ({ emit: noop }) },
    emitter: { festivalUpdated: mock.fn(), festivalCreated: mock.fn(), scheduleChanged: mock.fn() },
    state: { onlineUsers: new Map() },
    ...overrides,
  };
  deps.festivalAccess = ({ param = 'id' }: any = {}) => (req: any, res: any, next: any) => {
    req.festivalId = req.params[param];
    return deps.adminAuth(req, res, next);
  };
  return deps;
}

function appFor(router: any) {
  const app = express();
  app.use(express.json());
  app.use(router);
  return app;
}

/** The real festival and analytics stores over a mock pool, so a test sees the SQL the routes now reach through them. */
function withDb(pool: any, rest: any = {}) {
  return { pool, festivals: createFestivalsStore(pool, {}), analytics: createAnalyticsStore(pool), ...rest };
}

// ── Set engagement ──────────────────────────────────────────────────

describe('GET /festivals/:id/set-engagement', () => {
  test('merges picks and reminders per set', async () => {
    const query = mock.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.startsWith('SELECT id FROM festivals')) return { rows: [{ id: 'f1' }] };
      if (sql.includes('festival_profile_picks'))
        return {
          rows: [
            { setId: 's1', picks: 3 },
            { setId: 's2', picks: 1 },
          ],
        };
      return {
        rows: [
          { setId: 's1', reminders: 1 },
          { setId: 's3', reminders: 2 },
          { setId: '__proto__', reminders: 1 },
        ],
      };
    });
    const app = appFor(createAdminRoutes(baseDeps({ stores: withDb({ query }) })));
    const res = await request(app).get('/festivals/f1/set-engagement').expect(200);
    assert.deepEqual(res.body.data, {
      s1: { picks: 3, reminders: 1 },
      s2: { picks: 1, reminders: 0 },
      s3: { picks: 0, reminders: 2 },
      ['__proto__']: { picks: 0, reminders: 1 },
    });
    for (const call of query.mock.calls.slice(1)) assert.deepEqual(call.arguments[1], ['f1']);
  });

  test('returns 404 for a missing or deleted festival', async () => {
    const query = mock.fn(async () => ({ rows: [] }));
    const app = appFor(createAdminRoutes(baseDeps({ stores: withDb({ query }) })));
    await request(app).get('/festivals/gone/set-engagement').expect(404);
    assert.equal(query.mock.callCount(), 1);
  });
});

// ── Venue ───────────────────────────────────────────────────────────

describe('sanitizeFestivalPayload venue rule', () => {
  const stored = { id: 'f1', name: 'Fest', latitude: 10, longitude: 20 };
  const run = (input: any) => {
    const r = sanitizeFestivalPayload({ name: 'Fest', ...input }, stored, { MAX_STAGES: 20, MAX_DAYS: 10 }, () => 'x');
    return [r.latitude, r.longitude];
  };

  test('keeps the stored venue when neither value is sent', () => {
    assert.deepEqual(run({}), [10, 20]);
  });
  test('uses a valid pair', () => {
    assert.deepEqual(run({ latitude: 28.5383, longitude: -81.3792 }), [28.5383, -81.3792]);
  });
  test('clears both when one is missing', () => {
    assert.deepEqual(run({ latitude: 28.5 }), [null, null]);
  });
  test('clears both when one is out of range', () => {
    assert.deepEqual(run({ latitude: 28.5, longitude: 200 }), [null, null]);
  });
  test('clears both on null', () => {
    assert.deepEqual(run({ latitude: null, longitude: null }), [null, null]);
  });
});

describe('PUT /:id venue and geocoding', () => {
  function festivalApp(existing: any) {
    const update = mock.fn(async (id: string, fields: any) => ({ ...existing, id, ...fields }));
    const geocodeVenue = mock.fn(async (): Promise<any> => null);
    const deps = baseDeps({
      getFestivalById: mock.fn(async () => existing),
      validateFestivalIssues: () => [],
      sanitizeFestivalPayload: (input: any, ex: any) =>
        sanitizeFestivalPayload(input, ex, { MAX_STAGES: 20, MAX_DAYS: 10, MAX_SETS_PER_DAY: 200 }, () => 'x'),
      geocodeVenue,
      stores: { festivals: { update }, pool: { query: async () => ({ rows: [] }) } },
    });
    return { app: appFor(createFestivalsRoutes(deps)), update, geocodeVenue };
  }
  const existing = () => ({
    id: 'f1',
    name: 'Fest',
    location: 'Orlando',
    latitude: 1,
    longitude: 2,
    stages: [],
    days: [],
  });

  test('stores an admin-set venue and does not geocode', async () => {
    const { app, update, geocodeVenue } = festivalApp(existing());
    await request(app).put('/f1').send({ latitude: 28.5383, longitude: -81.3792 }).expect(200);
    const fields = (update.mock.calls[0]!.arguments as any)[1];
    assert.equal(fields.latitude, 28.5383);
    assert.equal(fields.longitude, -81.3792);
    assert.equal(geocodeVenue.mock.callCount(), 0);
  });

  test('a location change without a venue geocodes again', async () => {
    const { app, update, geocodeVenue } = festivalApp(existing());
    await request(app).put('/f1').send({ location: 'Tampa' }).expect(200);
    const fields = (update.mock.calls[0]!.arguments as any)[1];
    assert.equal('latitude' in fields, false);
    assert.equal(geocodeVenue.mock.callCount(), 1);
  });

  test('a weak geocode match is stored and flagged in the save response', async () => {
    const { app, update, geocodeVenue } = festivalApp(existing());
    geocodeVenue.mock.mockImplementation(async () => ({ latitude: 28.5, longitude: -81.4, guessed: true }));
    const res = await request(app).put('/f1').send({ location: 'Tampa' }).expect(200);
    assert.equal(res.body.data.venueGuessed, true);
    const geocodeFields = (update.mock.calls.at(-1)!.arguments as any)[1];
    assert.deepEqual(geocodeFields, { latitude: 28.5, longitude: -81.4 });
  });

  test('a firm geocode match carries no venueGuessed flag', async () => {
    const { app, geocodeVenue } = festivalApp(existing());
    geocodeVenue.mock.mockImplementation(async () => ({ latitude: 28.5, longitude: -81.4, guessed: false }));
    const res = await request(app).put('/f1').send({ location: 'Tampa' }).expect(200);
    assert.equal('venueGuessed' in res.body.data, false);
  });

  test('a save without venue or location change leaves the venue alone', async () => {
    const { app, update, geocodeVenue } = festivalApp(existing());
    await request(app).put('/f1').send({ name: 'Renamed' }).expect(200);
    assert.equal('latitude' in (update.mock.calls[0]!.arguments as any)[1], false);
    assert.equal(geocodeVenue.mock.callCount(), 0);
  });

  test('a half-sent venue stores null for both', async () => {
    const { app, update } = festivalApp(existing());
    await request(app).put('/f1').send({ latitude: 28.5 }).expect(200);
    const fields = (update.mock.calls[0]!.arguments as any)[1];
    assert.equal(fields.latitude, null);
    assert.equal(fields.longitude, null);
  });
});
