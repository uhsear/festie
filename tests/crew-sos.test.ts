/**
 * Mock-based route tests for routes/crew-sos.ts (safety-critical path).
 *
 * Covers POST /:crewId/sos and POST /:crewId/sos/clear:
 *   - success (200 { ok, activityId, raisedAt }), crew_activity row written,
 *     sos:raised / sos:cleared broadcast, push fan-out triggered
 *   - auth required (userAuth rejects), non-member forbidden (403)
 *   - Zod validation: message too long, bad coords (out-of-range lat/lng,
 *     missing capturedAt) → 400 VALIDATION_ERROR
 *   - per-user SOS_RAISE_LIMIT throttle → 429 with Retry-After
 *   - feature flag off → 503; activity-log failure is non-fatal (still broadcasts)
 *
 * Mounts the route factory on a minimal Express app. Stores / io /
 * notificationService are mock.fn() stubs, but the SAFETY-CRITICAL plumbing is
 * the REAL code: real Zod schemas (lib/schemas), real validate/validateParams,
 * real SOS_RAISE_LIMIT throttle (lib/rate-limiting), real sendSuccess/sendError
 * + ErrorCodes (lib/response), real sanitizeIdentifier. No database required.
 *
 * Runs locally AND in CI (no Postgres needed).
 */

import assert from 'node:assert/strict';
import { describe, test, beforeEach, mock } from 'node:test';
import express from 'express';
import request from 'supertest';

import { validate, validateParams, schemas } from '../lib/schemas.js';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response.js';
import { SOS_RAISE_LIMIT, SOS_RAISE_MIN_GAP } from '../lib/rate-limiting.js';
const passGap = () => (SOS_RAISE_MIN_GAP as any)._reset();
import { createSosRaiser } from '../lib/sos-raise.js';
import { sanitizeIdentifier } from '../lib/helpers/sanitize.js';
import { makeIo } from './_make-io';
import { ioEmitter } from './_io-emitter';

// ── Shared helpers ────────────────────────────────────────────────────

function noop() {}
const noopLog = { info: noop, warn: noop, error: noop, debug: noop };

const VALID_POSITION = {
  lat: 41.88425,
  lng: -87.63245,
  accuracy: 12,
  capturedAt: '2026-06-06T18:00:00.000Z',
};

/**
 * Build a deps object tailored for crew-sos.ts. Only stores / io /
 * notificationService are mocks; validation + rate-limit + response shaping use
 * the real production modules so the safety path is genuinely exercised.
 */
function makeDeps(overrides: any = {}) {
  const ioObj = overrides.io !== undefined ? overrides.io : makeIo();

  const storesBase = {
    crews: {
      getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
      getMembers: mock.fn(async () => [{ userId: 'user-1' }, { userId: 'user-2' }, { userId: 'user-3' }]),
    },
    activity: {
      log: mock.fn(async () => 'activity-1'),
    },
    moderation: {
      blockedIds: mock.fn(async (_userIds: string[]): Promise<string[]> => overrides.blockedIds ?? []),
      blockerIds: mock.fn(async (_userIds: string[]): Promise<string[]> => overrides.blockerIds ?? []),
    },
  };

  const stores = { ...storesBase };
  if (overrides.stores) {
    stores.crews = { ...storesBase.crews, ...(overrides.stores.crews || {}) };
    stores.activity = { ...storesBase.activity, ...(overrides.stores.activity || {}) };
  }

  const notificationService =
    overrides.notificationService !== undefined
      ? overrides.notificationService
      : { send: mock.fn(async () => ({ ok: true })) };

  return {
    express,
    log: noopLog,
    config: overrides.config || {},
    userAuth:
      overrides.userAuth ||
      ((req: any, _res: any, next: any) => {
        req.user = { userId: 'user-1', username: 'testuser' };
        next();
      }),
    sanitizeIdentifier,
    sendSuccess,
    sendError,
    ErrorCodes,
    // Real rate-limit middleware is a coarse no-op here; the precise per-user
    // throttle is SOS_RAISE_LIMIT, exercised for real below.
    rateLimit: overrides.rateLimit || (() => (_req: any, _res: any, next: any) => next()),
    validate,
    validateParams,
    schemas,
    io: ioObj,
    emitter: { crewActivityLogged: mock.fn(() => {}), ...ioEmitter(ioObj) },
    stores,
    notificationService,
    redis: overrides.redis,
    _io: ioObj,
    _notificationService: notificationService,
  };
}

async function buildApp(overrides: any = {}) {
  const deps = makeDeps(overrides);
  const { default: createRoutes } = await import('../routes/crew-sos.js');
  const router = createRoutes(deps as any);
  const app = express();
  app.use(express.json());
  app.use('/', router);
  return { app, deps };
}

/** Minimal in-memory Redis covering the hash commands the SOS helpers use. */
function makeFakeRedis() {
  const hashes = new Map<string, Map<string, string>>();
  return {
    hashes,
    pexpire: mock.fn(async () => 1),
    async hset(key: string, field: string, value: string) {
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key)!.set(field, value);
      return 1;
    },
    async hget(key: string, field: string) {
      return hashes.get(key)?.get(field) ?? null;
    },
    async hdel(key: string, field: string) {
      return hashes.get(key)?.delete(field) ? 1 : 0;
    },
    async hgetall(key: string) {
      return Object.fromEntries(hashes.get(key) ?? []);
    },
    async hexists(key: string, field: string) {
      return hashes.get(key)?.has(field) ? 1 : 0;
    },
    async del(key: string) {
      return hashes.delete(key) ? 1 : 0;
    },
  };
}

// SOS_RAISE_LIMIT is a per-process in-memory limiter shared across tests.
// Reset it before each test so the per-user throttle starts fresh.
beforeEach(() => {
  (SOS_RAISE_LIMIT as any)._reset();
    passGap();
});

// =====================================================================
//  POST /:crewId/sos — raise an SOS
// =====================================================================
describe('routes/crew-sos.ts — POST /:crewId/sos', () => {
  test('factory returns an Express router', async () => {
    const { app } = await buildApp();
    assert.ok(app);
  });

  // ── Happy path ──────────────────────────────────────────────────────
  test('member can raise an SOS → 200 with activityId + raisedAt', async () => {
    const { app, deps } = await buildApp();

    const res = await request(app)
      .post('/crew-1/sos')
      .send({ message: 'Lost near main stage', position: VALID_POSITION });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.code, 'OK');
    assert.equal(res.body.data.activityId, 'activity-1');
    assert.ok(res.body.data.raisedAt, 'response includes raisedAt timestamp');
    // membership re-verified
    assert.equal((deps.stores.crews.getMember as any).mock.calls.length, 1);
  });

  test('raise without message or position still succeeds', async () => {
    const { app } = await buildApp();
    const res = await request(app).post('/crew-1/sos').send({});
    assert.equal(res.status, 200);
    assert.equal(res.body.data.code, 'OK');
  });

  // ── Durable side-effect #1: crew_activity row ───────────────────────
  test('writes a crew_activity row (type sos_raised) with capped message + coarse coords', async () => {
    const logFn = mock.fn(async () => 'activity-99');
    const { app, deps } = await buildApp({ stores: { activity: { log: logFn } } });

    await request(app).post('/crew-1/sos').send({ message: 'help', position: VALID_POSITION });

    assert.equal(logFn.mock.calls.length, 1);
    const arg = (logFn.mock.calls as any[])[0].arguments[0];
    assert.equal(arg.crewId, 'crew-1');
    assert.equal(arg.userId, 'user-1');
    assert.equal(arg.type, 'sos_raised');
    // detail = message + coarse @lat,lng (coords rounded to ~4 decimals)
    assert.match(arg.detail, /^help @41\.8843,-87\.6324$/);

    // The row also broadcasts crew:activity so the feed refreshes live.
    const activityEmit = (deps.emitter.crewActivityLogged as any).mock.calls;
    assert.equal(activityEmit.length, 1);
    assert.equal(activityEmit[0].arguments[0].crewId, 'crew-1');
    assert.equal(activityEmit[0].arguments[0].item.id, 'activity-99');
    assert.equal(activityEmit[0].arguments[0].item.type, 'sos_raised');
  });

  test('activity-log failure is non-fatal — still 200 and still broadcasts', async () => {
    const ioObj = makeIo();
    const { app, deps } = await buildApp({
      io: ioObj,
      stores: {
        activity: {
          log: mock.fn(async () => {
            throw new Error('db down');
          }),
        },
      },
    });

    const res = await request(app).post('/crew-1/sos').send({ message: 'help' });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.activityId, null);
    // primary delivery (broadcast) still fires even when the durable row fails
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'sos:raised');
    // ...but with no row there is nothing to announce on crew:activity
    assert.equal((deps.emitter.crewActivityLogged as any).mock.calls.length, 0);
  });

  test('the alert and the push carry the display name when the raiser has one', async () => {
    const ioObj = makeIo();
    const { app, deps } = await buildApp({
      io: ioObj,
      userAuth: (req: any, _res: any, next: any) => {
        req.user = { userId: 'user-1', username: 'testuser', displayName: 'Tess K' };
        next();
      },
    });
    await request(app).post('/crew-1/sos').send({}).expect(200);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[1].username, 'Tess K');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal((deps._notificationService.send.mock.calls as any[])[0].arguments[0].title, 'Tess K raised an SOS');
  });

  // ── Durable side-effect #2: socket broadcast ────────────────────────
  test('broadcasts sos:raised to the crew room with the payload', async () => {
    const ioObj = makeIo();
    const { app } = await buildApp({ io: ioObj });

    await request(app).post('/crew-1/sos').send({ message: 'over here', position: VALID_POSITION });

    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'sos:raised');
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.crewId, 'crew-1');
    assert.equal(payload.userId, 'user-1');
    assert.equal(payload.username, 'testuser');
    assert.equal(payload.message, 'over here');
    // coords are coarsened in the broadcast too (~4 decimals, ~11m)
    assert.equal(payload.position.lat, 41.8843);
    assert.equal(payload.position.lng, -87.6324);
    assert.equal(payload.activityId, 'activity-1');
  });

  // ── Best-effort side-effect #3: push fan-out ────────────────────────
  test('triggers push fan-out to other crew members (excluding raiser)', async () => {
    const sendFn = mock.fn(async () => ({ ok: true }));
    const { app } = await buildApp({
      notificationService: { send: sendFn },
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
          getMembers: mock.fn(async () => [{ userId: 'user-1' }, { userId: 'user-2' }, { userId: 'user-3' }]),
        },
      },
    });

    await request(app).post('/crew-1/sos').send({ message: 'help' });

    // push fan-out is fire-and-forget — let it settle
    await new Promise((r) => setImmediate(r));

    // user-2 and user-3 get a push; the raiser (user-1) does not
    assert.equal(sendFn.mock.calls.length, 2);
    const recipients = (sendFn.mock.calls as any[]).map((c) => c.arguments[0].userId).sort();
    assert.deepEqual(recipients, ['user-2', 'user-3']);
    const firstPush = (sendFn.mock.calls as any[])[0].arguments[0];
    assert.equal(firstPush.type, 'crew_sos');
    assert.equal(firstPush.threadId, 'sos-crew-1');
  });

  test('push body points to directions with a position and to the SOS without one', async () => {
    const sendFn = mock.fn(async () => ({ ok: true }));
    const { app } = await buildApp({ notificationService: { send: sendFn } });

    await request(app).post('/crew-1/sos').send({ position: VALID_POSITION });
    await new Promise((r) => setImmediate(r));
    assert.equal((sendFn.mock.calls as any[])[0].arguments[0].body, 'Open for directions to their last location.');

    (SOS_RAISE_LIMIT as any)._reset();
    passGap();
    sendFn.mock.resetCalls();
    await request(app).post('/crew-1/sos').send({});
    await new Promise((r) => setImmediate(r));
    assert.equal((sendFn.mock.calls as any[])[0].arguments[0].body, 'Open to see their SOS.');
  });

  test('a missed check-in push is titled as a missed check-in, not a pressed SOS', async () => {
    const sendFn = mock.fn(async () => ({ ok: true }));
    const members = [{ userId: 'user-1' }, { userId: 'user-2' }];
    const raiser = createSosRaiser({
      stores: { crews: { getMembers: async () => members }, activity: { log: async () => 'a1' } },
      redis: null,
      emitter: { toCrew: () => {}, crewActivityLogged: () => {} },
      notificationService: { send: sendFn },
      log: { info() {}, warn() {}, error() {} },
      config: {},
    });
    const base = { crewId: 'crew-1', userId: 'user-1', username: 'maya', message: 'Missed a check-in timer.', kind: 'missed-checkin' as const };
    await raiser.raise({ ...base, position: { lat: 1, lng: 2, capturedAt: 'now' } });
    await new Promise((r) => setImmediate(r));
    let push = (sendFn.mock.calls as any[])[0].arguments[0];
    assert.equal(push.title, 'maya missed their check-in');
    assert.equal(push.body, 'Open to see their last location.');
    await raiser.raise(base);
    await new Promise((r) => setImmediate(r));
    push = (sendFn.mock.calls as any[])[1].arguments[0];
    assert.equal(push.body, 'Open to see where they are.');
  });

  test('stores the raise payload in the per-crew raiser hash with a 1h expiry', async () => {
    const redis = makeFakeRedis();
    const { app } = await buildApp({ redis });

    await request(app).post('/crew-1/sos').send({ message: 'help', position: VALID_POSITION });

    const stored = JSON.parse(redis.hashes.get('sos:raisers:crew-1')!.get('user-1')!);
    assert.equal(stored.userId, 'user-1');
    assert.equal(stored.position.lat, 41.8843);
    assert.deepEqual((redis.pexpire.mock.calls as any[])[0].arguments, ['sos:raisers:crew-1', 60 * 60 * 1000]);
  });

  test('push fan-out rejection does not fail the HTTP response', async () => {
    const { app } = await buildApp({
      notificationService: {
        send: mock.fn(async () => {
          throw new Error('push provider down');
        }),
      },
    });

    const res = await request(app).post('/crew-1/sos').send({ message: 'help' });
    assert.equal(res.status, 200);
    await new Promise((r) => setImmediate(r));
  });

  // ── Auth + permission ───────────────────────────────────────────────
  test('returns 403 when the user is not a crew member', async () => {
    const { app } = await buildApp({
      stores: { crews: { getMember: mock.fn(async () => null) } },
    });

    const res = await request(app).post('/crew-1/sos').send({ message: 'help' });

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Not a crew member/);
  });

  test('rejects when userAuth blocks the request (auth required)', async () => {
    const { app } = await buildApp({
      userAuth: (_req: any, res: any) =>
        res.status(401).json({ data: null, error: { message: 'Authentication required', code: 'AUTH_REQUIRED' } }),
    });

    const res = await request(app).post('/crew-1/sos').send({ message: 'help' });

    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'AUTH_REQUIRED');
  });

  // ── Zod validation (real schemas) ───────────────────────────────────
  test('400 when message exceeds 280 chars', async () => {
    const { app } = await buildApp();
    const res = await request(app)
      .post('/crew-1/sos')
      .send({ message: 'x'.repeat(281) });

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('400 when latitude is out of range', async () => {
    const { app } = await buildApp();
    const res = await request(app)
      .post('/crew-1/sos')
      .send({ position: { ...VALID_POSITION, lat: 200 } });

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('400 when longitude is out of range', async () => {
    const { app } = await buildApp();
    const res = await request(app)
      .post('/crew-1/sos')
      .send({ position: { ...VALID_POSITION, lng: -999 } });

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('400 when position is missing capturedAt', async () => {
    const { app } = await buildApp();
    const res = await request(app)
      .post('/crew-1/sos')
      .send({ position: { lat: 41.0, lng: -87.0 } });

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  // ── Rate limit (real SOS_RAISE_LIMIT, 1 per 120s/user) ──────────────
  test('429 with Retry-After on a second raise within the throttle window', async () => {
    const { app } = await buildApp();

    const first = await request(app).post('/crew-1/sos').send({ message: 'help' });
    assert.equal(first.status, 200);

    const second = await request(app).post('/crew-1/sos').send({ message: 'help again' });
    assert.equal(second.status, 429);
    assert.equal(second.body.error.code, 'RATE_LIMITED');
    assert.ok(second.headers['retry-after'], 'sets a Retry-After header');
    assert.match(second.body.error.message, /^You just sent an SOS\. Wait \d+ seconds before sending another\.$/);
  });

  test('an SOS that failed to send can be sent again at once, and only the sent one counts', async () => {
    const { app, deps } = await buildApp();
    const toCrew = deps.emitter.toCrew;
    deps.emitter.toCrew = () => {
      throw new Error('socket adapter down');
    };
    assert.equal((await request(app).post('/crew-1/sos').send({ message: 'help' })).status, 500);

    deps.emitter.toCrew = toCrew;
    assert.equal((await request(app).post('/crew-1/sos').send({ message: 'help' })).status, 200);
    assert.equal((await request(app).post('/crew-1/sos').send({ message: 'help' })).status, 429);
  });

  test('throttle is per crew: raising in another crew is allowed', async () => {
    const { app } = await buildApp();
    assert.equal((await request(app).post('/crew-1/sos').send({})).status, 200);
    passGap();
    assert.equal((await request(app).post('/crew-2/sos').send({})).status, 200);
  });

  test('clearing the SOS resets the throttle so it can be raised again', async () => {
    const { app } = await buildApp();
    assert.equal((await request(app).post('/crew-1/sos').send({})).status, 200);
    assert.equal((await request(app).post('/crew-1/sos').send({})).status, 429);
    assert.equal((await request(app).post('/crew-1/sos/clear').send({})).status, 200);
    passGap();
    assert.equal((await request(app).post('/crew-1/sos').send({})).status, 200);
  });

  test('clearing does not bypass the 15 s floor between raises', async () => {
    const { app } = await buildApp();
    assert.equal((await request(app).post('/crew-1/sos').send({})).status, 200);
    assert.equal((await request(app).post('/crew-1/sos/clear').send({})).status, 200);
    const res = await request(app).post('/crew-1/sos').send({});
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers['retry-after']) <= 15);
  });

  test('re-raise is allowed when Redis shows no active SOS, even if this worker never saw the clear', async () => {
    const redis = makeFakeRedis();
    const { app } = await buildApp({ redis });
    assert.equal((await request(app).post('/crew-1/sos').send({})).status, 200);
    assert.equal((await request(app).post('/crew-1/sos').send({})).status, 429);
    // Another PM2 worker handled the clear: Redis is empty, this worker's bucket is still full.
    redis.hashes.clear();
    passGap();
    assert.equal((await request(app).post('/crew-1/sos').send({})).status, 200);
  });

  // ── Feature flag ────────────────────────────────────────────────────
  test('503 when SOS_ENABLED is explicitly false', async () => {
    const { app } = await buildApp({ config: { SOS_ENABLED: false } });
    const res = await request(app).post('/crew-1/sos').send({ message: 'help' });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
  });

  // ── Internal error ──────────────────────────────────────────────────
  test('returns 500 when membership lookup throws', async () => {
    const { app } = await buildApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => {
            throw new Error('db down');
          }),
        },
      },
    });

    const res = await request(app).post('/crew-1/sos').send({ message: 'help' });
    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  POST /:crewId/sos/clear — clear an SOS
// =====================================================================
describe('routes/crew-sos.ts — POST /:crewId/sos/clear', () => {
  test('member can clear an SOS → 200 with activityId + clearedAt', async () => {
    const { app } = await buildApp();
    const res = await request(app).post('/crew-1/sos/clear').send({});

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.code, 'OK');
    assert.equal(res.body.data.activityId, 'activity-1');
    assert.ok(res.body.data.clearedAt);
  });

  test('writes a crew_activity row of type sos_cleared', async () => {
    const logFn = mock.fn(async () => 'activity-clear');
    const { app } = await buildApp({ stores: { activity: { log: logFn } } });

    await request(app).post('/crew-1/sos/clear').send({});

    assert.equal(logFn.mock.calls.length, 1);
    const arg = (logFn.mock.calls as any[])[0].arguments[0];
    assert.equal(arg.type, 'sos_cleared');
    assert.equal(arg.crewId, 'crew-1');
    assert.equal(arg.detail, null);
  });

  test('broadcasts sos:cleared to the crew room', async () => {
    const ioObj = makeIo();
    const { app } = await buildApp({ io: ioObj });

    await request(app).post('/crew-1/sos/clear').send({});

    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'sos:cleared');
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.crewId, 'crew-1');
    assert.equal(payload.clearedBy, 'testuser');
  });

  test('clear does NOT trigger a push fan-out', async () => {
    const sendFn = mock.fn(async () => ({ ok: true }));
    const { app } = await buildApp({ notificationService: { send: sendFn } });

    await request(app).post('/crew-1/sos/clear').send({});
    await new Promise((r) => setImmediate(r));

    assert.equal(sendFn.mock.calls.length, 0);
  });

  test('returns 403 when the user is not a crew member', async () => {
    const { app } = await buildApp({
      stores: { crews: { getMember: mock.fn(async () => null) } },
    });

    const res = await request(app).post('/crew-1/sos/clear').send({});
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  test('clear is NOT throttled by SOS_RAISE_LIMIT (any member, any time)', async () => {
    const { app } = await buildApp();
    const a = await request(app).post('/crew-1/sos/clear').send({});
    const b = await request(app).post('/crew-1/sos/clear').send({});
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
  });

  test('activity-log failure is non-fatal — still 200 and still broadcasts', async () => {
    const ioObj = makeIo();
    const { app } = await buildApp({
      io: ioObj,
      stores: {
        activity: {
          log: mock.fn(async () => {
            throw new Error('db down');
          }),
        },
      },
    });

    const res = await request(app).post('/crew-1/sos/clear').send({});
    assert.equal(res.status, 200);
    assert.equal(res.body.data.activityId, null);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'sos:cleared');
  });

  test('returns 500 when membership lookup throws', async () => {
    const { app } = await buildApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => {
            throw new Error('db down');
          }),
        },
      },
    });

    const res = await request(app).post('/crew-1/sos/clear').send({});
    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  Clearing another raiser's SOS (per-raiser state)
// =====================================================================
describe('routes/crew-sos.ts — clear by raiserId', () => {
  const MEMBERS = [
    { userId: 'user-1', username: 'testuser' },
    { userId: 'user-a', username: 'maya' },
    { userId: 'user-b', username: 'sam' },
  ];

  function seed(redis: ReturnType<typeof makeFakeRedis>, userId: string, raisedAt = new Date().toISOString()) {
    return redis.hset('sos:raisers:crew-1', userId, JSON.stringify({ _v: 1, crewId: 'crew-1', userId, raisedAt }));
  }

  test("clearing A's SOS broadcasts A's userId and logs the clearer with A's username", async () => {
    const redis = makeFakeRedis();
    await seed(redis, 'user-a');
    const ioObj = makeIo();
    const logFn = mock.fn(async () => 'activity-clear');
    const { app, deps } = await buildApp({
      redis,
      io: ioObj,
      stores: { crews: { getMembers: mock.fn(async () => MEMBERS) }, activity: { log: logFn } },
    });

    const res = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-a' });

    assert.equal(res.status, 200);
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.userId, 'user-a');
    assert.equal(payload.clearedBy, 'testuser');
    assert.equal(payload.clearedById, 'user-1');
    const row = (logFn.mock.calls as any[])[0].arguments[0];
    assert.equal(row.userId, 'user-1');
    assert.equal(row.type, 'sos_cleared');
    assert.equal(row.detail, 'maya');
    assert.equal((deps.emitter.crewActivityLogged as any).mock.calls[0].arguments[0].item.detail, 'maya');
    assert.equal(redis.hashes.get('sos:raisers:crew-1')!.has('user-a'), false);
  });

  test("a member the raiser blocked gets 409 and the SOS stays active", async () => {
    const redis = makeFakeRedis();
    await seed(redis, 'user-a');
    const ioObj = makeIo();
    const { app } = await buildApp({
      redis,
      io: ioObj,
      blockedIds: ['user-1'],
      stores: { crews: { getMembers: mock.fn(async () => MEMBERS) } },
    });

    const res = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-a' });

    assert.equal(res.status, 409);
    assert.equal(redis.hashes.get('sos:raisers:crew-1')!.has('user-a'), true);
    assert.equal(ioObj._emit.mock.calls.length, 0);
  });

  test('a clear skips the members the raiser blocked, on the broadcast and the feed', async () => {
    const redis = makeFakeRedis();
    await seed(redis, 'user-1');
    const ioObj = makeIo();
    const { app, deps } = await buildApp({ redis, io: ioObj, blockedIds: ['user-3'] });

    const res = await request(app).post('/crew-1/sos/clear').send({});

    assert.equal(res.status, 200);
    assert.deepEqual((ioObj._except.mock.calls as any[])[0].arguments[0], ['user:user-3']);
    assert.deepEqual((deps.emitter.crewActivityLogged as any).mock.calls[0].arguments[0].exceptUserIds, ['user-3']);
  });

  test('self-clear with an empty body broadcasts the caller and logs a null detail', async () => {
    const redis = makeFakeRedis();
    await seed(redis, 'user-1');
    const ioObj = makeIo();
    const logFn = mock.fn(async () => 'activity-clear');
    const { app } = await buildApp({ redis, io: ioObj, stores: { activity: { log: logFn } } });

    const res = await request(app).post('/crew-1/sos/clear').send({});

    assert.equal(res.status, 200);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[1].userId, 'user-1');
    assert.equal((logFn.mock.calls as any[])[0].arguments[0].detail, null);
  });

  test('404 when raiserId is not a crew member and has no active SOS', async () => {
    const redis = makeFakeRedis();
    const ioObj = makeIo();
    const { app } = await buildApp({
      redis,
      io: ioObj,
      stores: { crews: { getMembers: mock.fn(async () => MEMBERS) } },
    });

    const res = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-x' });

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.equal(ioObj._emit.mock.calls.length, 0);
  });

  test("a raiser who left the crew can still have their active SOS cleared, named from the stored payload", async () => {
    const redis = makeFakeRedis();
    await redis.hset(
      'sos:raisers:crew-1',
      'user-x',
      JSON.stringify({ _v: 1, crewId: 'crew-1', userId: 'user-x', username: 'gone', raisedAt: new Date().toISOString() }),
    );
    const ioObj = makeIo();
    const logFn = mock.fn(async () => 'activity-clear');
    const { app } = await buildApp({
      redis,
      io: ioObj,
      stores: { crews: { getMembers: mock.fn(async () => MEMBERS) }, activity: { log: logFn } },
    });

    const res = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-x' });

    assert.equal(res.status, 200);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[1].userId, 'user-x');
    assert.equal((logFn.mock.calls as any[])[0].arguments[0].detail, 'gone');
    assert.equal(redis.hashes.get('sos:raisers:crew-1')!.has('user-x'), false);
  });

  test('a raiser who left the crew can still be cleared while Redis is down', async () => {
    const ioObj = makeIo();
    const { app } = await buildApp({ io: ioObj, stores: { crews: { getMembers: mock.fn(async () => MEMBERS) } } });
    const res = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-x' });
    assert.equal(res.status, 200);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[1].userId, 'user-x');
  });

  test('two raisers clear independently; a repeat clear is 409', async () => {
    const redis = makeFakeRedis();
    await seed(redis, 'user-a');
    await seed(redis, 'user-b');
    const { app } = await buildApp({ redis, stores: { crews: { getMembers: mock.fn(async () => MEMBERS) } } });

    const a = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-a' });
    const b = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-b' });
    const again = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-b' });

    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'ALREADY_EXISTS');
  });
});

// =====================================================================
//  GET /:crewId/sos — late-joiner read
// =====================================================================
describe('routes/crew-sos.ts — GET /:crewId/sos', () => {
  test('hides an SOS raised by a member who blocked the viewer', async () => {
    const redis = makeFakeRedis();
    await request((await buildApp({ redis })).app).post('/crew-1/sos').send({ message: 'help' });
    const asViewer = (req: any, _res: any, next: any) => {
      req.user = { userId: 'user-2', username: 'viewer' };
      next();
    };
    const { app, deps } = await buildApp({ redis, blockerIds: ['user-1'], userAuth: asViewer });
    const res = await request(app).get('/crew-1/sos');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.sos, []);
    assert.deepEqual(deps.stores.moderation.blockerIds.mock.calls[0]?.arguments, ['user-2']);
  });

  test('a failed block lookup still lists every SOS', async () => {
    const redis = makeFakeRedis();
    await request((await buildApp({ redis })).app).post('/crew-1/sos').send({ message: 'help' });
    const { app, deps } = await buildApp({ redis });
    deps.stores.moderation.blockerIds = mock.fn(async () => {
      throw new Error('db down');
    });
    const res = await request(app).get('/crew-1/sos');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.sos.length, 1);
  });

  test('returns the stored entry with no-store caching', async () => {
    const redis = makeFakeRedis();
    const { app } = await buildApp({ redis });
    await request(app).post('/crew-1/sos').send({ message: 'help', position: VALID_POSITION });

    const res = await request(app).get('/crew-1/sos');

    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.data.sos.length, 1);
    const entry = res.body.data.sos[0];
    assert.equal(entry.userId, 'user-1');
    assert.equal(entry.message, 'help');
    assert.deepEqual([entry.position.lat, entry.position.lng], [41.8843, -87.6324]);
  });

  // An empty 200 made every app drop a live alert while Redis was down.
  test('answers 503, never an empty list, when Redis is missing or failing', async () => {
    const failing = makeFakeRedis();
    failing.hgetall = async () => {
      throw new Error('redis down');
    };
    for (const options of [{}, { redis: failing }]) {
      const { app } = await buildApp(options);
      const res = await request(app).get('/crew-1/sos');
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
    }
  });

  test('returns an empty list when SOS_ENABLED is false', async () => {
    const redis = makeFakeRedis();
    await redis.hset(
      'sos:raisers:crew-1',
      'user-1',
      JSON.stringify({ userId: 'user-1', raisedAt: new Date().toISOString() }),
    );
    const { app } = await buildApp({ redis, config: { SOS_ENABLED: false } });
    const res = await request(app).get('/crew-1/sos');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.sos, []);
  });

  test('403 for a non-member', async () => {
    const { app } = await buildApp({
      redis: makeFakeRedis(),
      stores: { crews: { getMember: mock.fn(async () => null) } },
    });
    const res = await request(app).get('/crew-1/sos');
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  test('drops an entry raised more than an hour ago', async () => {
    const redis = makeFakeRedis();
    const stale = new Date(Date.now() - 61 * 60 * 1000).toISOString();
    const fresh = new Date().toISOString();
    await redis.hset('sos:raisers:crew-1', 'user-a', JSON.stringify({ userId: 'user-a', raisedAt: stale }));
    await redis.hset('sos:raisers:crew-1', 'user-b', JSON.stringify({ userId: 'user-b', raisedAt: fresh }));
    const { app } = await buildApp({ redis });

    const res = await request(app).get('/crew-1/sos');

    assert.deepEqual(
      res.body.data.sos.map((e: any) => e.userId),
      ['user-b'],
    );
  });
});

// =====================================================================
//  POST /:crewId/sos/seen — "seen by"
// =====================================================================
describe('routes/crew-sos.ts — POST /:crewId/sos/seen', () => {
  function seedActive(redis: ReturnType<typeof makeFakeRedis>, userId = 'user-a') {
    return redis.hset(
      'sos:raisers:crew-1',
      userId,
      JSON.stringify({ _v: 1, crewId: 'crew-1', userId, raisedAt: new Date().toISOString() }),
    );
  }

  test('a member ack emits sos:seen with that viewer and returns the list', async () => {
    const redis = makeFakeRedis();
    await seedActive(redis);
    const ioObj = makeIo();
    const { app } = await buildApp({ redis, io: ioObj });

    const res = await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-a' });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.seenBy, [{ userId: 'user-1', username: 'testuser' }]);
    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    const [event, payload] = (ioObj._emit.mock.calls as any[])[0].arguments;
    assert.equal(event, 'sos:seen');
    assert.deepEqual(payload, {
      _v: 1,
      crewId: 'crew-1',
      raiserId: 'user-a',
      seenBy: [{ userId: 'user-1', username: 'testuser' }],
    });
    assert.equal(redis.hashes.get('sos:seen:crew-1:user-a')!.get('user-1'), 'testuser');
    assert.deepEqual((redis.pexpire.mock.calls as any[]).at(-1).arguments, ['sos:seen:crew-1:user-a', 60 * 60 * 1000]);
  });

  test('the list is the union of viewers, sorted by username', async () => {
    const redis = makeFakeRedis();
    await seedActive(redis);
    await redis.hset('sos:seen:crew-1:user-a', 'user-9', 'zed');
    await redis.hset('sos:seen:crew-1:user-a', 'user-8', 'alex');
    const { app } = await buildApp({ redis });

    const res = await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-a' });

    assert.deepEqual(
      res.body.data.seenBy.map((v: any) => v.username),
      ['alex', 'testuser', 'zed'],
    );
  });

  test('a self-ack returns the list and emits nothing', async () => {
    const redis = makeFakeRedis();
    await seedActive(redis, 'user-1');
    await redis.hset('sos:seen:crew-1:user-1', 'user-2', 'sam');
    const ioObj = makeIo();
    const { app } = await buildApp({ redis, io: ioObj });

    const res = await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-1' });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.seenBy, [{ userId: 'user-2', username: 'sam' }]);
    assert.equal(ioObj._emit.mock.calls.length, 0);
    assert.equal(redis.hashes.get('sos:seen:crew-1:user-1')!.has('user-1'), false);
  });

  test('404 when the raiser has no active SOS', async () => {
    const ioObj = makeIo();
    const { app } = await buildApp({ redis: makeFakeRedis(), io: ioObj });

    const res = await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-a' });

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.equal(res.body.error.message, 'That SOS is no longer active.');
    assert.equal(ioObj._emit.mock.calls.length, 0);
  });

  test('a member the raiser blocked gets 404, marks nothing and emits nothing', async () => {
    const redis = makeFakeRedis();
    await seedActive(redis);
    const ioObj = makeIo();
    const { app, deps } = await buildApp({ redis, io: ioObj, blockedIds: ['user-1'] });

    const res = await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-a' });

    assert.equal(res.status, 404);
    assert.equal(res.body.error.message, 'That SOS is no longer active.');
    assert.deepEqual(deps.stores.moderation.blockedIds.mock.calls[0]?.arguments, ['user-a']);
    assert.equal(redis.hashes.has('sos:seen:crew-1:user-a'), false);
    assert.equal(ioObj._emit.mock.calls.length, 0);
  });

  test("an ack skips the members the raiser blocked", async () => {
    const redis = makeFakeRedis();
    await seedActive(redis);
    const ioObj = makeIo();
    const { app } = await buildApp({ redis, io: ioObj, blockedIds: ['user-3'] });

    const res = await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-a' });

    assert.equal(res.status, 200);
    assert.deepEqual((ioObj._except.mock.calls as any[])[0].arguments[0], ['user:user-3']);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'sos:seen');
  });

  test('with no Redis it still emits a one-viewer list', async () => {
    const ioObj = makeIo();
    const { app } = await buildApp({ io: ioObj });

    const res = await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-a' });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.seenBy, [{ userId: 'user-1', username: 'testuser' }]);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'sos:seen');
  });

  test('403 for a non-member and 400 without a raiserId', async () => {
    const { app } = await buildApp({ stores: { crews: { getMember: mock.fn(async () => null) } } });
    const forbidden = await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-a' });
    assert.equal(forbidden.status, 403);
    const invalid = await request(app).post('/crew-1/sos/seen').send({});
    assert.equal(invalid.status, 400);
  });

  test('clear deletes the seen hash', async () => {
    const redis = makeFakeRedis();
    await seedActive(redis);
    const members = [{ userId: 'user-1' }, { userId: 'user-a', username: 'maya' }];
    const { app } = await buildApp({ redis, stores: { crews: { getMembers: mock.fn(async () => members) } } });
    await request(app).post('/crew-1/sos/seen').send({ raiserId: 'user-a' });
    assert.ok(redis.hashes.has('sos:seen:crew-1:user-a'));

    const res = await request(app).post('/crew-1/sos/clear').send({ raiserId: 'user-a' });

    assert.equal(res.status, 200);
    assert.equal(redis.hashes.has('sos:seen:crew-1:user-a'), false);
  });

  test('a new raise starts with no viewers, even while the old SOS is still active', async () => {
    const redis = makeFakeRedis();
    const { app } = await buildApp({ redis });
    await request(app).post('/crew-1/sos').send({});
    await redis.hset('sos:seen:crew-1:user-1', 'user-2', 'sam');

    (SOS_RAISE_LIMIT as any)._reset();
    passGap();
    const again = await request(app).post('/crew-1/sos').send({});
    assert.equal(again.status, 200);

    const res = await request(app).get('/crew-1/sos');
    assert.deepEqual(res.body.data.sos[0].seenBy, []);
  });

  test('GET /sos entries carry seenBy', async () => {
    const redis = makeFakeRedis();
    await seedActive(redis);
    await redis.hset('sos:seen:crew-1:user-a', 'user-2', 'sam');
    const { app } = await buildApp({ redis });

    const res = await request(app).get('/crew-1/sos');

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.sos[0].seenBy, [{ userId: 'user-2', username: 'sam' }]);
  });
});

// =====================================================================
//  Schemas
// =====================================================================
describe('lib/schemas — pollCreate setRefs and sosClear', () => {
  const ref = { setId: 's1', label: 'Fred again..', stageReference: 'Main', meetAt: '2026-07-11T22:00:00.000Z' };

  test('accepts setRefs aligned with options (null for an unlinked option)', () => {
    const r = schemas.pollCreate.safeParse({ question: 'Which set?', options: ['A', 'B'], setRefs: [ref, null] });
    assert.equal(r.success, true);
  });

  test('rejects setRefs whose length differs from options', () => {
    const r = schemas.pollCreate.safeParse({ question: 'Which set?', options: ['A', 'B', 'C'], setRefs: [ref, null] });
    assert.equal(r.success, false);
    assert.deepEqual(r.error!.issues[0]?.path, ['setRefs']);
    assert.equal(r.error!.issues[0]?.message, 'setRefs must match options');
  });

  test('rejects duplicate option texts, ignoring case and surrounding space', () => {
    const r = schemas.pollCreate.safeParse({ question: 'Q?', options: ['a', ' A '] });
    assert.equal(r.success, false);
    assert.deepEqual(r.error!.issues[0]?.path, ['options']);
    assert.equal(r.error!.issues[0]?.message, 'Options must be different');
  });

  test('sosClear keeps a trimmed raiserId and strips unknown keys', () => {
    assert.deepEqual(schemas.sosClear.parse({ raiserId: ' user-a ', extra: 1 }), { raiserId: 'user-a' });
    assert.deepEqual(schemas.sosClear.parse({}), {});
  });
});

// =====================================================================
//  POST /:crewId/sos/location — send first, locate later (R4-124)
// =====================================================================
describe('routes/crew-sos.ts — POST /:crewId/sos/location', () => {
  const raised = (userId: string) =>
    JSON.stringify({ _v: 1, crewId: 'crew-1', userId, username: 'testuser', raisedAt: new Date().toISOString() });

  test('the raiser adds a coarse position to their active SOS and the crew is told', async () => {
    const redis = makeFakeRedis();
    await redis.hset('sos:raisers:crew-1', 'user-1', raised('user-1'));
    const ioObj = makeIo();
    const { app, deps } = await buildApp({ redis, io: ioObj });

    const res = await request(app).post('/crew-1/sos/location').send({ position: { ...VALID_POSITION, lat: 41.884251 } });

    assert.equal(res.status, 200);
    const stored = JSON.parse(redis.hashes.get('sos:raisers:crew-1')!.get('user-1')!);
    assert.equal(stored.position.lat, 41.8843);
    assert.equal(stored.username, 'testuser');
    const [event, payload] = (ioObj._emit.mock.calls as any[])[0].arguments;
    assert.equal(event, 'sos:location');
    assert.equal(payload.userId, 'user-1');
    assert.equal(payload.position.lat, 41.8843);
    assert.equal((deps._notificationService.send as any).mock.calls.length, 0, 'no second push');
  });

  test('a caller with no active SOS gets 409 and nothing is broadcast', async () => {
    const redis = makeFakeRedis();
    await redis.hset('sos:raisers:crew-1', 'user-a', raised('user-a'));
    const ioObj = makeIo();
    const { app } = await buildApp({ redis, io: ioObj });

    const res = await request(app).post('/crew-1/sos/location').send({ position: VALID_POSITION });

    assert.equal(res.status, 409);
    assert.equal(JSON.parse(redis.hashes.get('sos:raisers:crew-1')!.get('user-a')!).position, undefined);
    assert.equal(ioObj._emit.mock.calls.length, 0);
  });

  test('a non-member gets 403', async () => {
    const redis = makeFakeRedis();
    const { app } = await buildApp({
      redis,
      stores: { crews: { getMember: mock.fn(async () => null) } },
    });
    const res = await request(app).post('/crew-1/sos/location').send({ position: VALID_POSITION });
    assert.equal(res.status, 403);
  });

  test('an invalid latitude gets 400', async () => {
    const redis = makeFakeRedis();
    await redis.hset('sos:raisers:crew-1', 'user-1', raised('user-1'));
    const { app } = await buildApp({ redis });
    const res = await request(app).post('/crew-1/sos/location').send({ position: { ...VALID_POSITION, lat: 91 } });
    assert.equal(res.status, 400);
  });

  test('a body without a position gets 400', async () => {
    const { app } = await buildApp({ redis: makeFakeRedis() });
    const res = await request(app).post('/crew-1/sos/location').send({});
    assert.equal(res.status, 400);
  });

  test('members the raiser blocked are left out of the broadcast', async () => {
    const redis = makeFakeRedis();
    await redis.hset('sos:raisers:crew-1', 'user-1', raised('user-1'));
    const ioObj = makeIo();
    const { app } = await buildApp({ redis, io: ioObj, blockedIds: ['user-9'] });
    const res = await request(app).post('/crew-1/sos/location').send({ position: VALID_POSITION });
    assert.equal(res.status, 200);
    assert.deepEqual((ioObj._except.mock.calls as any[])[0].arguments[0], ['user:user-9']);
  });
});
