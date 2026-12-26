/**
 * Mock-based route tests for routes/crew-rides.js
 *
 * Covers: GET /:crewId/rides, POST /:crewId/rides,
 *         PUT /:crewId/rides/:itemId, DELETE /:crewId/rides/:itemId
 * Mounts the route factory on a minimal Express app with fully stubbed deps.
 * No database required — all stores are mock.fn() stubs. Pattern cloned
 * from tests/crew-polls.test.ts / tests/crew-packing.test.ts.
 */

import assert from 'node:assert/strict';
import { describe, test, mock } from 'node:test';
import express from 'express';
import request from 'supertest';
import { makeIo } from './_make-io';
import { ioEmitter } from './_io-emitter';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response';

// ── Shared helpers ───────────────────────────────────────────────────

function noop() {}
const noopLog = { info: noop, warn: noop, error: noop, debug: noop };

const DEFAULT_OFFER = {
  id: 'ride-1',
  crew_id: 'crew-1',
  created_by: 'user-1',
  driver: 'Ada',
  seats: 3,
  depart_from: 'North lot',
  depart_at: 'Fri 2pm',
  note: 'Leaving sharp',
  created_at: '2026-01-01T00:00:00.000Z',
};

/**
 * Build a deps object tailored for crew-rides.js.
 */
function makeRidesDeps(overrides: any = {}) {
  const ioObj = makeIo();
  const storesBase = {
    crews: {
      getMember: mock.fn(async () => null),
    },
    crewRides: {
      listByCrew: mock.fn(async () => []),
      countByCrew: mock.fn(async () => 0),
      create: mock.fn(async (data: any) => ({
        id: 'ride-new',
        crew_id: data.crewId,
        created_by: data.createdBy,
        driver: data.driver,
        seats: data.seats,
        depart_from: data.departFrom,
        depart_at: data.departAt,
        note: data.note,
        created_at: new Date().toISOString(),
      })),
      getById: mock.fn(async () => null),
      update: mock.fn(async () => ({ ...DEFAULT_OFFER })),
      delete: mock.fn(async () => []),
      takeSeat: mock.fn(async () => ({ ...DEFAULT_OFFER, passenger_ids: ['user-1'] })),
      leaveSeat: mock.fn(async () => ({ ...DEFAULT_OFFER, passenger_ids: [] })),
    },
    activity: {
      log: mock.fn(async () => {}),
    },
  };

  // Deep-merge stores
  const stores = { ...storesBase };
  if (overrides.stores) {
    stores.crews = { ...storesBase.crews, ...overrides.stores.crews };
    stores.crewRides = { ...storesBase.crewRides, ...overrides.stores.crewRides };
    stores.activity = { ...storesBase.activity, ...overrides.stores.activity };
  }

  const deps = {
    express,
    log: noopLog,
    userAuth: overrides.userAuth || ((req: any, _res: any, next: any) => {
      req.user = { userId: 'user-1', username: 'testuser' };
      next();
    }),
    sanitizeIdentifier: overrides.sanitizeIdentifier || ((s: any) => (typeof s === 'string' ? s.trim() : '')),
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit: overrides.rateLimit || ((_max: any, _key: any) => (_req: any, _res: any, next: any) => next()),
    schemas: {
      crewIdParams: {},
      crewIdItemIdParams: {},
      rideCreate: {},
      rideUpdate: {},
    },
    validate: overrides.validate || ((_schema: any) => (req: any, _res: any, next: any) => { req.validatedBody = req.body; next(); }),
    validateParams: overrides.validateParams || ((_schema: any) => (req: any, _res: any, next: any) => { req.validatedParams = req.params; next(); }),
    io: overrides.io !== undefined ? overrides.io : ioObj,
    crewNotify: overrides.crewNotify,
    emitter: { crewActivityLogged: mock.fn(() => {}), ...ioEmitter(overrides.io !== undefined ? overrides.io : ioObj) },
    stores,
  };

  return deps;
}

async function buildRidesApp(overrides: any = {}) {
  const deps = makeRidesDeps(overrides);
  const { default: createCrewRidesRoutes } = await import('../routes/crew-rides.js');
  const router = createCrewRidesRoutes(deps as any);
  const app = express();
  app.use(express.json());
  app.use('/', router);
  return { app, deps };
}

// =====================================================================
//  GET /:crewId/rides — List ride offers for a crew
// =====================================================================
describe('routes/crew-rides.js — GET /:crewId/rides', () => {

  test('factory returns an Express router', async () => {
    const { app } = await buildRidesApp();
    assert.ok(app);
  });

  // ── Happy path ────────────────────────────────────────────────────
  test('returns ride offers list for a crew member', async () => {
    const offers = [
      { ...DEFAULT_OFFER },
      { ...DEFAULT_OFFER, id: 'ride-2', driver: 'Bo' },
    ];
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          listByCrew: mock.fn(async () => offers),
        },
      },
    });

    const res = await request(app).get('/crew-1/rides');

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.offers.length, 2);
    assert.equal(res.body.data.offers[0].id, 'ride-1');
    assert.equal(res.body.data.offers[1].id, 'ride-2');
  });

  test('returns empty array when crew has no ride offers', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          listByCrew: mock.fn(async () => []),
        },
      },
    });

    const res = await request(app).get('/crew-1/rides');

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.deepEqual(res.body.data.offers, []);
  });

  // ── Permission: non-member ────────────────────────────────────────
  test('returns 403 when user is not a crew member', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app).get('/crew-1/rides');

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Not a crew member/i);
  });

  // ── Internal error ────────────────────────────────────────────────
  test('returns 500 on internal error', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => { throw new Error('db down'); }),
        },
      },
    });

    const res = await request(app).get('/crew-1/rides');

    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  POST /:crewId/rides — Create a ride offer
// =====================================================================
describe('routes/crew-rides.js — POST /:crewId/rides', () => {

  // ── Happy path ────────────────────────────────────────────────────
  test('creates a ride offer successfully', async () => {
    const createFn = mock.fn(async (data: any) => ({
      id: 'ride-new',
      crew_id: data.crewId,
      created_by: data.createdBy,
      driver: data.driver,
      seats: data.seats,
      depart_from: data.departFrom,
      depart_at: data.departAt,
      note: data.note,
    }));
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 0),
          create: createFn,
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Ada', seats: 3 });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.offer.id, 'ride-new');
    assert.equal(res.body.data.offer.driver, 'Ada');
    assert.equal(createFn.mock.calls.length, 1);
    assert.equal((createFn.mock.calls as any[])[0].arguments[0].crewId, 'crew-1');
    assert.equal((createFn.mock.calls as any[])[0].arguments[0].createdBy, 'user-1');
  });

  test('passes departFrom, departAt and note through when provided', async () => {
    const createFn = mock.fn(async (data: any) => ({
      id: 'ride-new',
      crew_id: data.crewId,
      created_by: data.createdBy,
      driver: data.driver,
      seats: data.seats,
      depart_from: data.departFrom,
      depart_at: data.departAt,
      note: data.note,
    }));
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 0),
          create: createFn,
        },
      },
    });

    await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Cy', seats: 2, departFrom: 'South gate', departAt: 'Sat 9am', note: 'Two open seats' });

    const passed = (createFn.mock.calls as any[])[0].arguments[0];
    assert.equal(passed.departFrom, 'South gate');
    assert.equal(passed.departAt, 'Sat 9am');
    assert.equal(passed.note, 'Two open seats');
  });

  test('defaults all optional fields to null when not provided', async () => {
    const createFn = mock.fn(async (data: any) => ({
      id: 'ride-new',
      crew_id: data.crewId,
      created_by: data.createdBy,
    }));
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 0),
          create: createFn,
        },
      },
    });

    await request(app)
      .post('/crew-1/rides')
      .send({});

    const passed = (createFn.mock.calls as any[])[0].arguments[0];
    assert.equal(passed.driver, null);
    assert.equal(passed.seats, null);
    assert.equal(passed.departFrom, null);
    assert.equal(passed.departAt, null);
    assert.equal(passed.note, null);
  });

  // ── Socket.IO broadcast ───────────────────────────────────────────
  test('broadcasts crew:ride-created via Socket.IO', async () => {
    const ioObj = makeIo();
    const { app } = await buildRidesApp({
      io: ioObj,
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 0),
          create: mock.fn(async (data: any) => ({
            id: 'ride-new',
            driver: data.driver,
          })),
        },
      },
    });

    await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Ada' });

    assert.equal(ioObj.to.mock.calls.length, 1);
    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'crew:ride-created');
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.crewId, 'crew-1');
    assert.equal(payload.offer.id, 'ride-new');
    assert.equal(payload.offer.driver, 'Ada');
  });

  // ── Activity logging ──────────────────────────────────────────────
  test('logs ride-created activity using driver name', async () => {
    const activityLog = mock.fn(async () => {});
    const { app, deps } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 0),
          create: mock.fn(async (data: any) => ({
            id: 'ride-new',
            driver: data.driver,
            depart_from: data.departFrom,
          })),
        },
        activity: {
          log: activityLog,
        },
      },
    });

    await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Ada' });

    assert.equal(activityLog.mock.calls.length, 1);
    const logArgs = (activityLog.mock.calls as any[])[0].arguments[0];
    assert.equal(logArgs.crewId, 'crew-1');
    assert.equal(logArgs.userId, 'user-1');
    assert.equal(logArgs.type, 'ride-created');
    assert.equal(logArgs.detail, 'Ada');
    // The same write broadcasts crew:activity so the feed refreshes live.
    const activityEmit = (deps.emitter.crewActivityLogged as any).mock.calls;
    assert.equal(activityEmit.length, 1);
    assert.equal(activityEmit[0].arguments[0].crewId, 'crew-1');
    assert.equal(activityEmit[0].arguments[0].item.type, 'ride-created');
  });

  test('logs ride-created activity falling back to Ride label when driver and departFrom are empty', async () => {
    const activityLog = mock.fn(async () => {});
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 0),
          create: mock.fn(async () => ({
            id: 'ride-new',
            driver: null,
            depart_from: null,
          })),
        },
        activity: {
          log: activityLog,
        },
      },
    });

    await request(app)
      .post('/crew-1/rides')
      .send({});

    const logArgs = (activityLog.mock.calls as any[])[0].arguments[0];
    assert.equal(logArgs.detail, 'Ride');
  });

  // ── Max offers limit ────────────────────────────────────────────────
  test('returns 409 when crew already has 200 ride offers', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 200),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Too many?' });

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
    assert.match(res.body.error.message, /Max 200 ride offers/i);
  });

  test('allows creating an offer when crew has fewer than 200 offers', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 199),
          create: mock.fn(async (data: any) => ({
            id: 'ride-new',
            driver: data.driver,
          })),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Almost full?' });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
  });

  // ── Permission: non-member ────────────────────────────────────────
  test('returns 403 when user is not a crew member', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Ada' });

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  // ── Activity log failure does not break response ──────────────────
  test('succeeds even when activity logging fails', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => 0),
          create: mock.fn(async (data: any) => ({
            id: 'ride-new',
            driver: data.driver,
          })),
        },
        activity: {
          log: mock.fn(async () => { throw new Error('activity store down'); }),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Still works?' });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
  });

  // ── Internal error ────────────────────────────────────────────────
  test('returns 500 on internal error', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          countByCrew: mock.fn(async () => { throw new Error('db down'); }),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Crash?' });

    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  PUT /:crewId/rides/:itemId — Update a ride offer
// =====================================================================
describe('routes/crew-rides.js — PUT /:crewId/rides/:itemId', () => {

  // ── Happy path ────────────────────────────────────────────────────
  test('updates a ride offer successfully', async () => {
    const updateFn = mock.fn(async () => ({ ...DEFAULT_OFFER, seats: 1 }));
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER })),
          update: updateFn,
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/rides/ride-1')
      .send({ seats: 1 });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.offer.seats, 1);
    assert.equal(updateFn.mock.calls.length, 1);
    assert.equal((updateFn.mock.calls as any[])[0].arguments[0], 'ride-1');
  });

  // ── Permission: only the creator or the owner may edit ────────────
  test('returns 403 when a member edits a ride someone else offered', async () => {
    const updateFn = mock.fn(async () => ({ ...DEFAULT_OFFER }));
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, created_by: 'user-2' })),
          update: updateFn,
        },
      },
    });

    const res = await request(app).put('/crew-1/rides/ride-1').send({ seats: 1 });

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.equal(res.body.error.message, 'Only the person who posted this ride or the crew owner can change it.');
    assert.equal(updateFn.mock.calls.length, 0);
  });

  test('the crew owner can edit a ride someone else offered', async () => {
    const updateFn = mock.fn(async () => ({ ...DEFAULT_OFFER, seats: 1 }));
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, created_by: 'user-2' })),
          update: updateFn,
        },
      },
    });

    const res = await request(app).put('/crew-1/rides/ride-1').send({ seats: 1 });

    assert.equal(res.status, 200);
    assert.equal(updateFn.mock.calls.length, 1);
  });

  // ── Socket.IO broadcast ───────────────────────────────────────────
  test('broadcasts crew:ride-updated via Socket.IO', async () => {
    const ioObj = makeIo();
    const { app } = await buildRidesApp({
      io: ioObj,
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER })),
          update: mock.fn(async () => ({ ...DEFAULT_OFFER, seats: 1 })),
        },
      },
    });

    await request(app)
      .put('/crew-1/rides/ride-1')
      .send({ seats: 1 });

    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'crew:ride-updated');
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.crewId, 'crew-1');
    assert.equal(payload.offer.seats, 1);
  });

  // ── Permission: non-member ────────────────────────────────────────
  test('returns 403 when user is not a crew member', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/rides/ride-1')
      .send({ seats: 1 });

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  // ── Offer not found ───────────────────────────────────────────────
  test('returns 404 when offer does not exist', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          getById: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/rides/ride-missing')
      .send({ seats: 1 });

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // ── Offer belongs to different crew ───────────────────────────────
  test('returns 404 when offer belongs to a different crew', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, crew_id: 'crew-other' })),
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/rides/ride-1')
      .send({ seats: 1 });

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // ── Internal error ────────────────────────────────────────────────
  test('returns 500 on internal error', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER })),
          update: mock.fn(async () => { throw new Error('db down'); }),
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/rides/ride-1')
      .send({ seats: 1 });

    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  DELETE /:crewId/rides/:itemId — Remove a ride offer
// =====================================================================
describe('routes/crew-rides.js — DELETE /:crewId/rides/:itemId', () => {

  // ── Happy path: creator removes own offer ─────────────────────────
  test('creator can remove their own offer', async () => {
    const deleteFn = mock.fn(async () => []);
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, created_by: 'user-1' })),
          delete: deleteFn,
        },
      },
    });

    const res = await request(app).delete('/crew-1/rides/ride-1');

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.deleted, true);
    assert.equal(deleteFn.mock.calls.length, 1);
    assert.equal((deleteFn.mock.calls as any[])[0].arguments[0], 'ride-1');
  });

  // ── Happy path: owner removes any offer ────────────────────────────
  test('crew owner can remove any offer regardless of creator', async () => {
    const deleteFn = mock.fn(async () => []);
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, created_by: 'other-user' })),
          delete: deleteFn,
        },
      },
    });

    const res = await request(app).delete('/crew-1/rides/ride-1');

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(deleteFn.mock.calls.length, 1);
  });

  // ── Socket.IO broadcast ───────────────────────────────────────────
  test('broadcasts crew:ride-deleted via Socket.IO', async () => {
    const ioObj = makeIo();
    const { app } = await buildRidesApp({
      io: ioObj,
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER })),
          delete: mock.fn(async () => []),
        },
      },
    });

    await request(app).delete('/crew-1/rides/ride-1');

    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'crew:ride-deleted');
    assert.deepEqual((ioObj._emit.mock.calls as any[])[0].arguments[1], { crewId: 'crew-1', itemId: 'ride-1' });
  });

  // ── The people in the ride ────────────────────────────────────────
  const removal = async (offer: any, role = 'member') => {
    const log = mock.fn(async (_entry: any) => 'act-1');
    const crewNotify = { toUsers: mock.fn(async (_push: any) => {}) };
    // Nobody had a seat yet when the route read the ride: only the delete itself knows the riders.
    const getById = mock.fn(async () => ({ ...DEFAULT_OFFER, ...offer, passenger_ids: [] }));
    const { app } = await buildRidesApp({
      crewNotify,
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: 'user-1', role })) },
        crewRides: { getById, delete: mock.fn(async () => offer.passenger_ids ?? []) },
        activity: { log },
      },
    });
    await request(app).delete('/crew-1/rides/ride-1').expect(200);
    // The ride is gone, so a repeat finds nothing.
    getById.mock.mockImplementation((async () => null) as any);
    await request(app).delete('/crew-1/rides/ride-1').expect(404);
    return {
      pushes: crewNotify.toUsers.mock.calls.map((c) => c.arguments[0]),
      lines: log.mock.calls.map((c) => c.arguments[0]),
    };
  };

  test('tells the riders once, not the driver, and writes one activity line', async () => {
    const { pushes, lines } = await removal({ passenger_ids: ['user-1', 'user-2', 'user-3'] });
    assert.deepEqual(pushes, [
      {
        crewId: 'crew-1',
        userIds: ['user-2', 'user-3'],
        actorId: 'user-1',
        text: 'testuser removed the ride you had a seat in (from North lot).',
      },
    ]);
    assert.deepEqual(lines, [{ crewId: 'crew-1', userId: 'user-1', type: 'ride-removed', detail: 'Ada' }]);
  });

  test('tells the riders but not the driver when the crew owner removes the ride', async () => {
    const offer = { created_by: 'user-9', depart_from: null, passenger_ids: ['user-9', 'user-1', 'user-2'] };
    const { pushes } = await removal(offer, 'owner');
    assert.deepEqual(pushes.map((p) => [p.userIds, p.text]), [[['user-2'], 'testuser removed the ride you had a seat in.']]);
  });

  test("keeps the driver's name out of the line when the crew owner removes the ride", async () => {
    for (const [depart_from, detail] of [['North lot', 'North lot'], [null, 'Ride']]) {
      const { lines } = await removal({ created_by: 'user-9', depart_from }, 'owner');
      assert.deepEqual(lines, [{ crewId: 'crew-1', userId: 'user-1', type: 'ride-removed', detail }]);
    }
  });

  test('answers 404 and tells nobody when someone else removed the ride a moment earlier', async () => {
    const log = mock.fn(async () => 'act-1');
    const crewNotify = { toUsers: mock.fn(async () => {}) };
    const io = makeIo();
    const { app } = await buildRidesApp({
      crewNotify,
      io,
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })) },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, passenger_ids: ['user-2'] })),
          delete: mock.fn(async () => null),
        },
        activity: { log },
      },
    });
    await request(app).delete('/crew-1/rides/ride-1').expect(404);
    assert.equal(crewNotify.toUsers.mock.callCount() + log.mock.callCount() + io._emit.mock.callCount(), 0);
  });

  test('sends nothing for an empty ride, and still writes the activity line', async () => {
    const { pushes, lines } = await removal({ passenger_ids: [] });
    assert.deepEqual(pushes, []);
    assert.equal(lines.length, 1);
  });

  // ── Permission: regular member cannot remove another's offer ──────
  test('returns 403 when non-owner member tries to remove another users offer', async () => {
    const deleteFn = mock.fn(async () => {});
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, created_by: 'other-user' })),
          delete: deleteFn,
        },
      },
    });

    const res = await request(app).delete('/crew-1/rides/ride-1');

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Only creator or owner/i);
    assert.equal(deleteFn.mock.calls.length, 0);
  });

  // ── Permission: non-member ────────────────────────────────────────
  test('returns 403 when user is not a crew member', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app).delete('/crew-1/rides/ride-1');

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  // ── Offer not found ───────────────────────────────────────────────
  test('returns 404 when offer does not exist', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewRides: {
          getById: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app).delete('/crew-1/rides/ride-missing');

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // ── Offer belongs to different crew ───────────────────────────────
  test('returns 404 when offer belongs to a different crew', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, crew_id: 'crew-other' })),
        },
      },
    });

    const res = await request(app).delete('/crew-1/rides/ride-1');

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // ── Internal error ────────────────────────────────────────────────
  test('returns 500 on internal error', async () => {
    const { app } = await buildRidesApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER })),
          delete: mock.fn(async () => { throw new Error('db down'); }),
        },
      },
    });

    const res = await request(app).delete('/crew-1/rides/ride-1');

    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  Rate limiting
// =====================================================================
describe('routes/crew-rides.js — rate limiting', () => {

  test('applies rate limit to GET /:crewId/rides', async () => {
    const rateLimitCalls: any[] = [];
    const { app } = await buildRidesApp({
      rateLimit: (max: any, key: any) => {
        rateLimitCalls.push({ max, key });
        return (_req: any, _res: any, next: any) => next();
      },
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    await request(app).get('/crew-1/rides');

    const limit = rateLimitCalls.find((c: any) => c.key === 'crew-rides-list');
    assert.ok(limit, 'crew-rides-list rate limit should be applied');
    assert.equal(limit.max, 120);
  });

  test('applies rate limit to POST /:crewId/rides', async () => {
    const rateLimitCalls: any[] = [];
    const { app } = await buildRidesApp({
      rateLimit: (max: any, key: any) => {
        rateLimitCalls.push({ max, key });
        return (_req: any, _res: any, next: any) => next();
      },
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Test?' });

    const limit = rateLimitCalls.find((c: any) => c.key === 'crew-rides-create');
    assert.ok(limit, 'crew-rides-create rate limit should be applied');
    assert.equal(limit.max, 30);
  });

  test('applies rate limit to PUT /:crewId/rides/:itemId', async () => {
    const rateLimitCalls: any[] = [];
    const { app } = await buildRidesApp({
      rateLimit: (max: any, key: any) => {
        rateLimitCalls.push({ max, key });
        return (_req: any, _res: any, next: any) => next();
      },
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    await request(app)
      .put('/crew-1/rides/ride-1')
      .send({ seats: 1 });

    const limit = rateLimitCalls.find((c: any) => c.key === 'crew-rides-update');
    assert.ok(limit, 'crew-rides-update rate limit should be applied');
    assert.equal(limit.max, 60);
  });

  test('applies rate limit to DELETE /:crewId/rides/:itemId', async () => {
    const rateLimitCalls: any[] = [];
    const { app } = await buildRidesApp({
      rateLimit: (max: any, key: any) => {
        rateLimitCalls.push({ max, key });
        return (_req: any, _res: any, next: any) => next();
      },
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    await request(app).delete('/crew-1/rides/ride-1');

    const limit = rateLimitCalls.find((c: any) => c.key === 'crew-rides-delete');
    assert.ok(limit, 'crew-rides-delete rate limit should be applied');
    assert.equal(limit.max, 30);
  });
});

// =====================================================================
//  T30: direction, departure time, seat floor and seats
// =====================================================================
describe('routes/crew-rides.js — T30 direction and departure time', () => {
  test('POST passes direction and departTime to the store', async () => {
    const createFn = mock.fn(async (data: any) => ({ id: 'ride-new', crew_id: data.crewId, driver: 'Ada' }));
    const { app } = await buildRidesApp({
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })) },
        crewRides: { create: createFn },
      },
    });
    await request(app)
      .post('/crew-1/rides')
      .send({ driver: 'Ada', direction: 'home', departTime: '2026-07-04T18:00:00.000Z' });
    const passed = (createFn.mock.calls as any[])[0].arguments[0];
    assert.equal(passed.direction, 'home');
    assert.equal(passed.departTime, '2026-07-04T18:00:00.000Z');
  });

  test('POST defaults direction and departTime to null', async () => {
    const createFn = mock.fn(async (data: any) => ({ id: 'ride-new', crew_id: data.crewId }));
    const { app } = await buildRidesApp({
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })) },
        crewRides: { create: createFn },
      },
    });
    await request(app).post('/crew-1/rides').send({});
    const passed = (createFn.mock.calls as any[])[0].arguments[0];
    assert.equal(passed.direction, null);
    assert.equal(passed.departTime, null);
  });
});

describe('routes/crew-rides.js — PUT seat floor', () => {
  async function putSeats(seats: any, passengerIds: string[]) {
    const updateFn = mock.fn(async () => ({ ...DEFAULT_OFFER, seats }));
    const { app } = await buildRidesApp({
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })) },
        crewRides: {
          getById: mock.fn(async () => ({ ...DEFAULT_OFFER, passenger_ids: passengerIds })),
          update: updateFn,
        },
      },
    });
    const res = await request(app).put('/crew-1/rides/ride-1').send({ seats });
    return { res, updateFn };
  }

  test('lowering seats below the passenger count returns 409', async () => {
    const { res, updateFn } = await putSeats(1, ['user-2', 'user-3']);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
    assert.equal(res.body.error.message, '2 people already have a seat. Set at least 2 seats.');
    assert.equal(updateFn.mock.calls.length, 0);
  });

  test('uses singular wording for one passenger', async () => {
    const { res } = await putSeats(0, ['user-2']);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.message, '1 person already has a seat. Set at least 1 seat.');
  });

  test('seats equal to the passenger count is allowed', async () => {
    const { res } = await putSeats(2, ['user-2', 'user-3']);
    assert.equal(res.status, 200);
  });

  test('clearing seats (no limit) is allowed with passengers', async () => {
    const { res } = await putSeats(null, ['user-2', 'user-3']);
    assert.equal(res.status, 200);
  });
});

describe('routes/crew-rides.js — POST / DELETE /:crewId/rides/:itemId/seat', () => {
  async function seat(method: 'post' | 'delete', opts: { offer?: any; take?: any; member?: any } = {}) {
    const ioObj = makeIo();
    const member = opts.member === undefined ? { userId: 'user-1', role: 'member' } : opts.member;
    const { app, deps } = await buildRidesApp({
      io: ioObj,
      stores: {
        crews: { getMember: mock.fn(async () => member) },
        crewRides: {
          getById: mock.fn(async () => (opts.offer === undefined ? { ...DEFAULT_OFFER, passenger_ids: [] } : opts.offer)),
          ...(opts.take ? { takeSeat: opts.take } : {}),
        },
      },
    });
    const res = await request(app)[method]('/crew-1/rides/ride-1/seat');
    return { res, deps, ioObj };
  }

  test('take a seat returns the offer and emits crew:ride-updated with crewId', async () => {
    const { res, deps, ioObj } = await seat('post');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.offer.passenger_ids, ['user-1']);
    assert.deepEqual((deps.stores.crewRides.takeSeat as any).mock.calls[0].arguments, ['ride-1', 'user-1']);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'crew:ride-updated');
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.crewId, 'crew-1');
    assert.deepEqual(payload.offer.passenger_ids, ['user-1']);
  });

  test('taking a seat in a full ride returns 409 and emits nothing', async () => {
    const { res, ioObj } = await seat('post', { take: mock.fn(async () => 'full') });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
    assert.equal(res.body.error.message, 'This ride is full.');
    assert.equal(ioObj._emit.mock.calls.length, 0);
  });

  test('taking a seat you already hold returns 200', async () => {
    const held = { ...DEFAULT_OFFER, seats: 1, passenger_ids: ['user-1'] };
    const { res } = await seat('post', { offer: held, take: mock.fn(async () => held) });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.offer.passenger_ids, ['user-1']);
  });

  test('leave a seat returns the offer and emits crew:ride-updated', async () => {
    const { res, deps, ioObj } = await seat('delete');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.offer.passenger_ids, []);
    assert.deepEqual((deps.stores.crewRides.leaveSeat as any).mock.calls[0].arguments, ['ride-1', 'user-1']);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[1].crewId, 'crew-1');
  });

  test('returns 404 for a missing offer or one in another crew', async () => {
    assert.equal((await seat('post', { offer: null })).res.status, 404);
    assert.equal((await seat('delete', { offer: { ...DEFAULT_OFFER, crew_id: 'crew-other' } })).res.status, 404);
  });

  test('returns 403 when the caller is not a crew member', async () => {
    const { res, deps } = await seat('post', { member: null });
    assert.equal(res.status, 403);
    assert.equal((deps.stores.crewRides.takeSeat as any).mock.calls.length, 0);
  });

  test('returns 500 when the store throws', async () => {
    const { res } = await seat('post', { take: mock.fn(async () => { throw new Error('db down'); }) });
    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });

  test('applies the crew-rides-seat rate limit of 30', async () => {
    const calls: any[] = [];
    await buildRidesApp({
      rateLimit: (max: any, key: any) => {
        calls.push({ max, key });
        return (_req: any, _res: any, next: any) => next();
      },
    });
    const limit = calls.find((c) => c.key === 'crew-rides-seat');
    assert.ok(limit, 'crew-rides-seat rate limit should be applied');
    assert.equal(limit.max, 30);
  });
});
