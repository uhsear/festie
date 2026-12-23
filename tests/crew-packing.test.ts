/**
 * Mock-based route tests for routes/crew-packing.js
 *
 * Covers: GET /:crewId/packing, POST /:crewId/packing,
 *         PUT /:crewId/packing/:itemId, DELETE /:crewId/packing/:itemId
 * Mounts the route factory on a minimal Express app with fully stubbed deps.
 * All stores are mock.fn() stubs, except in the "claims on a real database"
 * suite, which skips without a test database. Pattern cloned
 * from tests/crew-polls.test.ts (identical deps shape / router wiring).
 */

import 'dotenv/config';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test, mock } from 'node:test';
import express from 'express';
import { Pool } from 'pg';
import request from 'supertest';
import { makeIo } from './_make-io';
import { ioEmitter } from './_io-emitter';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';
import createCrewsStore from '../lib/db/stores/crews';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response';

// ── Shared helpers ───────────────────────────────────────────────────

function noop() {}
const noopLog = { info: noop, warn: noop, error: noop, debug: noop };

const DEFAULT_ITEM = {
  id: 'pack-1',
  crew_id: 'crew-1',
  created_by: 'user-1',
  label: 'Tent',
  brought_by: null,
  claimed: false,
  created_at: '2026-01-01T00:00:00.000Z',
};

const MEMBERS = [
  { userId: 'user-1', role: 'member', name: null, username: 'testuser' },
  { userId: 'user-2', role: 'member', name: 'Ada', username: 'ada' },
  { userId: 'user-3', role: 'owner', name: null, username: 'olive' },
];

/**
 * Build a deps object tailored for crew-packing.js.
 */
function makePackingDeps(overrides: any = {}) {
  const ioObj = makeIo();
  const storesBase = {
    crews: {
      getMember: mock.fn(async () => null),
      getMembers: mock.fn(async () => MEMBERS),
    },
    crewPacking: {
      listByCrew: mock.fn(async () => []),
      countByCrew: mock.fn(async () => 0),
      create: mock.fn(async (data: any) => ({
        id: 'pack-new',
        crew_id: data.crewId,
        created_by: data.createdBy,
        label: data.label,
        brought_by: data.broughtBy,
        claimed: data.claimed,
        created_at: new Date().toISOString(),
      })),
      getById: mock.fn(async () => null),
      update: mock.fn(async () => ({ ...DEFAULT_ITEM })),
      delete: mock.fn(async () => {}),
      createMany: mock.fn(async (crewId: string, createdBy: string, labels: string[]) =>
        labels.map((label, i) => ({ ...DEFAULT_ITEM, id: `pack-b${i}`, crew_id: crewId, created_by: createdBy, label })),
      ),
    },
    activity: {
      log: mock.fn(async () => {}),
    },
  };

  // Deep-merge stores
  const stores = { ...storesBase };
  if (overrides.stores) {
    stores.crews = { ...storesBase.crews, ...overrides.stores.crews };
    stores.crewPacking = { ...storesBase.crewPacking, ...overrides.stores.crewPacking };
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
      packingCreate: {},
      packingUpdate: {},
      packingBatch: {},
    },
    validate: overrides.validate || ((_schema: any) => (req: any, _res: any, next: any) => { req.validatedBody = req.body; next(); }),
    validateParams: overrides.validateParams || ((_schema: any) => (req: any, _res: any, next: any) => { req.validatedParams = req.params; next(); }),
    io: overrides.io !== undefined ? overrides.io : ioObj,
    emitter: { crewActivityLogged: mock.fn(() => {}), ...ioEmitter(overrides.io !== undefined ? overrides.io : ioObj) },
    stores,
  };

  return deps;
}

async function buildPackingApp(overrides: any = {}) {
  const deps = makePackingDeps(overrides);
  const { default: createCrewPackingRoutes } = await import('../routes/crew-packing.js');
  const router = createCrewPackingRoutes(deps as any);
  const app = express();
  app.use(express.json());
  app.use('/', router);
  return { app, deps };
}

// =====================================================================
//  GET /:crewId/packing — List packing items for a crew
// =====================================================================
describe('routes/crew-packing.js — GET /:crewId/packing', () => {

  test('factory returns an Express router', async () => {
    const { app } = await buildPackingApp();
    assert.ok(app);
  });

  // ── Happy path ────────────────────────────────────────────────────
  test('returns packing items list for a crew member', async () => {
    const items = [
      { ...DEFAULT_ITEM },
      { ...DEFAULT_ITEM, id: 'pack-2', label: 'Cooler', claimed: true },
    ];
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          listByCrew: mock.fn(async () => items),
        },
      },
    });

    const res = await request(app).get('/crew-1/packing');

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.items.length, 2);
    assert.equal(res.body.data.items[0].id, 'pack-1');
    assert.equal(res.body.data.items[1].id, 'pack-2');
  });

  test('returns empty array when crew has no packing items', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          listByCrew: mock.fn(async () => []),
        },
      },
    });

    const res = await request(app).get('/crew-1/packing');

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.deepEqual(res.body.data.items, []);
  });

  // ── Permission: non-member ────────────────────────────────────────
  test('returns 403 when user is not a crew member', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app).get('/crew-1/packing');

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Not a crew member/i);
  });

  // ── Internal error ────────────────────────────────────────────────
  test('returns 500 on internal error', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => { throw new Error('db down'); }),
        },
      },
    });

    const res = await request(app).get('/crew-1/packing');

    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  POST /:crewId/packing — Create a packing item
// =====================================================================
describe('routes/crew-packing.js — POST /:crewId/packing', () => {

  // ── Happy path ────────────────────────────────────────────────────
  test('creates a packing item successfully', async () => {
    const createFn = mock.fn(async (data: any) => ({
      id: 'pack-new',
      crew_id: data.crewId,
      created_by: data.createdBy,
      label: data.label,
      brought_by: data.broughtBy,
      claimed: data.claimed,
    }));
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => 0),
          create: createFn,
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Tent' });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.item.id, 'pack-new');
    assert.equal(res.body.data.item.label, 'Tent');
    assert.equal(createFn.mock.calls.length, 1);
    assert.equal((createFn.mock.calls as any[])[0].arguments[0].crewId, 'crew-1');
    assert.equal((createFn.mock.calls as any[])[0].arguments[0].createdBy, 'user-1');
  });

  test('a claim on create stores the caller, whatever broughtBy says', async () => {
    const createFn = mock.fn(async (data: any) => ({
      id: 'pack-new',
      crew_id: data.crewId,
      created_by: data.createdBy,
      label: data.label,
      brought_by: data.broughtBy,
      claimed: data.claimed,
    }));
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => 0),
          create: createFn,
        },
      },
    });

    await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Cooler', broughtBy: 'user-2', claimed: true });

    const passed = (createFn.mock.calls as any[])[0].arguments[0];
    assert.equal(passed.broughtBy, 'user-1');
    assert.equal(passed.claimed, true);
  });

  test('defaults broughtBy to null and claimed to false when not provided', async () => {
    const createFn = mock.fn(async (data: any) => ({
      id: 'pack-new',
      crew_id: data.crewId,
      created_by: data.createdBy,
      label: data.label,
    }));
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => 0),
          create: createFn,
        },
      },
    });

    await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Chairs' });

    const passed = (createFn.mock.calls as any[])[0].arguments[0];
    assert.equal(passed.broughtBy, null);
    assert.equal(passed.claimed, false);
  });

  // ── Socket.IO broadcast ───────────────────────────────────────────
  test('broadcasts crew:packing-created via Socket.IO', async () => {
    const ioObj = makeIo();
    const { app } = await buildPackingApp({
      io: ioObj,
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => 0),
          create: mock.fn(async (data: any) => ({
            id: 'pack-new',
            label: data.label,
          })),
        },
      },
    });

    await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Tent' });

    assert.equal(ioObj.to.mock.calls.length, 1);
    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'crew:packing-created');
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.crewId, 'crew-1');
    assert.equal(payload.item.id, 'pack-new');
    assert.equal(payload.item.label, 'Tent');
  });

  // ── Activity logging ──────────────────────────────────────────────
  test('logs packing-created activity', async () => {
    const activityLog = mock.fn(async () => {});
    const { app, deps } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => 0),
          create: mock.fn(async (data: any) => ({
            id: 'pack-new',
            label: data.label,
          })),
        },
        activity: {
          log: activityLog,
        },
      },
    });

    await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Tent' });

    assert.equal(activityLog.mock.calls.length, 1);
    const logArgs = (activityLog.mock.calls as any[])[0].arguments[0];
    assert.equal(logArgs.crewId, 'crew-1');
    assert.equal(logArgs.userId, 'user-1');
    assert.equal(logArgs.type, 'packing-created');
    assert.equal(logArgs.detail, 'Tent');
    // The same write broadcasts crew:activity so the feed refreshes live.
    const activityEmit = (deps.emitter.crewActivityLogged as any).mock.calls;
    assert.equal(activityEmit.length, 1);
    assert.equal(activityEmit[0].arguments[0].crewId, 'crew-1');
    assert.equal(activityEmit[0].arguments[0].item.type, 'packing-created');
  });

  // ── Max items limit ────────────────────────────────────────────────
  test('returns 409 when crew already has 200 packing items', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => 200),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Too many?' });

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
    assert.match(res.body.error.message, /Max 200 packing items/i);
  });

  test('allows creating an item when crew has fewer than 200 items', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => 199),
          create: mock.fn(async (data: any) => ({
            id: 'pack-new',
            label: data.label,
          })),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Almost full?' });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
  });

  // ── Permission: non-member ────────────────────────────────────────
  test('returns 403 when user is not a crew member', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Tent' });

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  // ── Activity log failure does not break response ──────────────────
  test('succeeds even when activity logging fails', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => 0),
          create: mock.fn(async (data: any) => ({
            id: 'pack-new',
            label: data.label,
          })),
        },
        activity: {
          log: mock.fn(async () => { throw new Error('activity store down'); }),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Still works?' });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
  });

  // ── Internal error ────────────────────────────────────────────────
  test('returns 500 on internal error', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          countByCrew: mock.fn(async () => { throw new Error('db down'); }),
        },
      },
    });

    const res = await request(app)
      .post('/crew-1/packing')
      .send({ label: 'Crash?' });

    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  PUT /:crewId/packing/:itemId — Update a packing item
// =====================================================================
describe('routes/crew-packing.js — PUT /:crewId/packing/:itemId', () => {

  // ── Happy path ────────────────────────────────────────────────────
  test('updates a packing item successfully', async () => {
    const updateFn = mock.fn(async () => ({ ...DEFAULT_ITEM, claimed: true }));
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM })),
          update: updateFn,
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/packing/pack-1')
      .send({ claimed: true });

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.item.claimed, true);
    assert.equal(updateFn.mock.calls.length, 1);
    assert.equal((updateFn.mock.calls as any[])[0].arguments[0], 'pack-1');
  });

  // ── Socket.IO broadcast ───────────────────────────────────────────
  test('broadcasts crew:packing-updated via Socket.IO', async () => {
    const ioObj = makeIo();
    const { app } = await buildPackingApp({
      io: ioObj,
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM })),
          update: mock.fn(async () => ({ ...DEFAULT_ITEM, claimed: true })),
        },
      },
    });

    await request(app)
      .put('/crew-1/packing/pack-1')
      .send({ claimed: true });

    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'crew:packing-updated');
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.crewId, 'crew-1');
    assert.equal(payload.item.claimed, true);
  });

  // ── Permission: non-member ────────────────────────────────────────
  test('returns 403 when user is not a crew member', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/packing/pack-1')
      .send({ claimed: true });

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  // ── Item not found ────────────────────────────────────────────────
  test('returns 404 when item does not exist', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          getById: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/packing/pack-missing')
      .send({ claimed: true });

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // ── Item belongs to different crew ────────────────────────────────
  test('returns 404 when item belongs to a different crew', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM, crew_id: 'crew-other' })),
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/packing/pack-1')
      .send({ claimed: true });

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // ── Internal error ────────────────────────────────────────────────
  test('returns 500 on internal error', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM })),
          update: mock.fn(async () => { throw new Error('db down'); }),
        },
      },
    });

    const res = await request(app)
      .put('/crew-1/packing/pack-1')
      .send({ claimed: true });

    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  DELETE /:crewId/packing/:itemId — Remove a packing item
// =====================================================================
describe('routes/crew-packing.js — DELETE /:crewId/packing/:itemId', () => {

  // ── Happy path: creator removes own item ──────────────────────────
  test('creator can remove their own item', async () => {
    const deleteFn = mock.fn(async () => {});
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM, created_by: 'user-1' })),
          delete: deleteFn,
        },
      },
    });

    const res = await request(app).delete('/crew-1/packing/pack-1');

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.deleted, true);
    assert.equal(deleteFn.mock.calls.length, 1);
    assert.equal((deleteFn.mock.calls as any[])[0].arguments[0], 'pack-1');
  });

  // ── Happy path: owner removes any item ─────────────────────────────
  test('crew owner can remove any item regardless of creator', async () => {
    const deleteFn = mock.fn(async () => {});
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM, created_by: 'other-user' })),
          delete: deleteFn,
        },
      },
    });

    const res = await request(app).delete('/crew-1/packing/pack-1');

    assert.equal(res.status, 200);
    assert.equal(res.body.error, null);
    assert.equal(deleteFn.mock.calls.length, 1);
  });

  // ── Socket.IO broadcast ───────────────────────────────────────────
  test('broadcasts crew:packing-deleted via Socket.IO', async () => {
    const ioObj = makeIo();
    const { app } = await buildPackingApp({
      io: ioObj,
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM })),
          delete: mock.fn(async () => {}),
        },
      },
    });

    await request(app).delete('/crew-1/packing/pack-1');

    assert.equal((ioObj.to.mock.calls as any[])[0].arguments[0], 'crew:crew-1');
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'crew:packing-deleted');
    assert.deepEqual((ioObj._emit.mock.calls as any[])[0].arguments[1], { crewId: 'crew-1', itemId: 'pack-1' });
  });

  // ── Permission: regular member cannot remove another's item ───────
  test('returns 403 when non-owner member tries to remove another users item', async () => {
    const deleteFn = mock.fn(async () => {});
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM, created_by: 'other-user' })),
          delete: deleteFn,
        },
      },
    });

    const res = await request(app).delete('/crew-1/packing/pack-1');

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Only creator or owner/i);
    assert.equal(deleteFn.mock.calls.length, 0);
  });

  // ── Permission: non-member ────────────────────────────────────────
  test('returns 403 when user is not a crew member', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app).delete('/crew-1/packing/pack-1');

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  // ── Item not found ────────────────────────────────────────────────
  test('returns 404 when item does not exist', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewPacking: {
          getById: mock.fn(async () => null),
        },
      },
    });

    const res = await request(app).delete('/crew-1/packing/pack-missing');

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // ── Item belongs to different crew ────────────────────────────────
  test('returns 404 when item belongs to a different crew', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM, crew_id: 'crew-other' })),
        },
      },
    });

    const res = await request(app).delete('/crew-1/packing/pack-1');

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // ── Internal error ────────────────────────────────────────────────
  test('returns 500 on internal error', async () => {
    const { app } = await buildPackingApp({
      stores: {
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
        },
        crewPacking: {
          getById: mock.fn(async () => ({ ...DEFAULT_ITEM })),
          delete: mock.fn(async () => { throw new Error('db down'); }),
        },
      },
    });

    const res = await request(app).delete('/crew-1/packing/pack-1');

    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  });
});

// =====================================================================
//  Rate limiting
// =====================================================================
describe('routes/crew-packing.js — rate limiting', () => {

  test('applies rate limit to GET /:crewId/packing', async () => {
    const rateLimitCalls: any[] = [];
    const { app } = await buildPackingApp({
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

    await request(app).get('/crew-1/packing');

    const limit = rateLimitCalls.find((c: any) => c.key === 'crew-packing-list');
    assert.ok(limit, 'crew-packing-list rate limit should be applied');
    assert.equal(limit.max, 120);
  });

  test('applies rate limit to POST /:crewId/packing', async () => {
    const rateLimitCalls: any[] = [];
    const { app } = await buildPackingApp({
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
      .post('/crew-1/packing')
      .send({ label: 'Test?' });

    const limit = rateLimitCalls.find((c: any) => c.key === 'crew-packing-create');
    assert.ok(limit, 'crew-packing-create rate limit should be applied');
    assert.equal(limit.max, 30);
  });

  test('applies rate limit to PUT /:crewId/packing/:itemId', async () => {
    const rateLimitCalls: any[] = [];
    const { app } = await buildPackingApp({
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
      .put('/crew-1/packing/pack-1')
      .send({ claimed: true });

    const limit = rateLimitCalls.find((c: any) => c.key === 'crew-packing-update');
    assert.ok(limit, 'crew-packing-update rate limit should be applied');
    assert.equal(limit.max, 60);
  });

  test('applies rate limit to DELETE /:crewId/packing/:itemId', async () => {
    const rateLimitCalls: any[] = [];
    const { app } = await buildPackingApp({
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

    await request(app).delete('/crew-1/packing/pack-1');

    const limit = rateLimitCalls.find((c: any) => c.key === 'crew-packing-delete');
    assert.ok(limit, 'crew-packing-delete rate limit should be applied');
    assert.equal(limit.max, 30);
  });
});

// =====================================================================
//  T30: two-way packing claims — who may claim, release and mark packed
// =====================================================================
describe('routes/crew-packing.js — PUT claim rules', () => {
  const asUser = (userId: string) => (req: any, _res: any, next: any) => {
    req.user = { userId, username: userId };
    next();
  };
  const heldBy = (userId: string, packed = false) => ({ ...DEFAULT_ITEM, claimed: true, brought_by: userId, packed });

  async function put(body: any, opts: { item?: any; role?: string; userId?: string } = {}) {
    const updateFn = mock.fn(async (_id: string, fields: any) => ({ ...DEFAULT_ITEM, ...fields }));
    const { app } = await buildPackingApp({
      userAuth: asUser(opts.userId ?? 'user-1'),
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: opts.userId ?? 'user-1', role: opts.role ?? 'member' })) },
        crewPacking: { getById: mock.fn(async () => opts.item ?? { ...DEFAULT_ITEM }), update: updateFn },
      },
    });
    const res = await request(app).put('/crew-1/packing/pack-1').send(body);
    const fields = updateFn.mock.calls.length ? (updateFn.mock.calls as any[])[0].arguments[1] : null;
    return { res, fields };
  }

  test('claiming an item someone else holds returns 409 with their name', async () => {
    const { res, fields } = await put({ claimed: true, broughtBy: 'user-1' }, { item: heldBy('user-2') });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
    assert.equal(res.body.error.message, 'Ada is already bringing this.');
    assert.equal(fields, null);
  });

  test('claiming an open item stores the caller, not the broughtBy in the body', async () => {
    const { res, fields } = await put({ claimed: true, broughtBy: 'someone-else' });
    assert.equal(res.status, 200);
    assert.deepEqual(fields, { claimed: true, broughtBy: 'user-1', packed: false });
  });

  test('broughtBy alone counts as a claim when claimed is absent', async () => {
    const { res, fields } = await put({ broughtBy: 'user-9' });
    assert.equal(res.status, 200);
    assert.deepEqual(fields, { claimed: true, broughtBy: 'user-1', packed: false });
  });

  test('re-claiming your own item keeps packed', async () => {
    const { res, fields } = await put({ claimed: true }, { item: heldBy('user-1', true) });
    assert.equal(res.status, 200);
    assert.deepEqual(fields, { claimed: true, broughtBy: 'user-1' });
  });

  test('a member cannot release a claim someone else holds', async () => {
    const { res, fields } = await put({ claimed: false, broughtBy: null }, { item: heldBy('user-2') });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.equal(res.body.error.message, 'Only Ada or the crew owner can take this off their list.');
    assert.equal(fields, null);
  });

  test('a claim by someone no longer in the crew names a former member', async () => {
    const { res } = await put({ claimed: true }, { item: heldBy('user-gone') });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.message, 'A former member is already bringing this.');
  });

  test('the owner can release a claim someone else holds, which clears packed', async () => {
    const { res, fields } = await put(
      { claimed: false },
      { item: heldBy('user-2', true), role: 'owner', userId: 'user-3' },
    );
    assert.equal(res.status, 200);
    assert.deepEqual(fields, { claimed: false, broughtBy: null, packed: false });
  });

  test('the holder can release their own claim', async () => {
    const { res, fields } = await put({ broughtBy: null }, { item: heldBy('user-1', true) });
    assert.equal(res.status, 200);
    assert.deepEqual(fields, { claimed: false, broughtBy: null, packed: false });
  });

  test('marking an item someone else holds as packed returns 403', async () => {
    const { res, fields } = await put({ packed: true }, { item: heldBy('user-2') });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.message, 'Only the person bringing this can mark it packed.');
    assert.equal(fields, null);
  });

  test('marking an open item packed returns 403', async () => {
    const { res } = await put({ packed: true });
    assert.equal(res.status, 403);
  });

  test('the holder can mark their item packed', async () => {
    const { res, fields } = await put({ packed: true }, { item: heldBy('user-1') });
    assert.equal(res.status, 200);
    assert.deepEqual(fields, { packed: true });
    assert.equal(res.body.data.item.packed, true);
  });

  test('claim and packed in one request both apply', async () => {
    const { res, fields } = await put({ claimed: true, packed: true });
    assert.equal(res.status, 200);
    assert.deepEqual(fields, { claimed: true, broughtBy: 'user-1', packed: true });
  });

  test('any member can rename an item someone else holds', async () => {
    const { res, fields } = await put({ label: 'Two tents' }, { item: heldBy('user-2') });
    assert.equal(res.status, 200);
    assert.deepEqual(fields, { label: 'Two tents' });
  });

  test('a claim that loses to a delete returns 404 and emits nothing', async () => {
    const ioObj = makeIo();
    const reads = [{ ...DEFAULT_ITEM }, null];
    const { app } = await buildPackingApp({
      io: ioObj,
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })) },
        crewPacking: { getById: mock.fn(async () => reads.shift()), update: mock.fn(async () => 'taken') },
      },
    });
    const res = await request(app).put('/crew-1/packing/pack-1').send({ claimed: true });
    assert.equal(res.status, 404);
    assert.equal(ioObj._emit.mock.calls.length, 0);
  });
});

// =====================================================================
//  Claims against real Postgres: races and members who left
// =====================================================================
describe('routes/crew-packing.js — claims on a real database', { skip }, () => {
  const run = `pk${Date.now()}`;
  const [owner, bob, carla] = [`${run}owner`, `${run}bob`, `${run}carla`];
  const crewId = `${run}crew`;
  const festId = `${run}f`;
  let pool: Pool;
  let stores: ReturnType<typeof createCrewsStore>;

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    stores = createCrewsStore(pool, {});
    for (const id of [owner, bob, carla]) {
      await pool.query(`INSERT INTO users (id, username, password_hash, created_at) VALUES ($1::text, $1::text, 'x', NOW())`, [id]);
    }
    await pool.query(`INSERT INTO festivals (id, name) VALUES ($1, 'Packing Fest')`, [festId]);
    await pool.query(`INSERT INTO crews (id, festival_id, name, created_by) VALUES ($1, $2, 'Crew', $3)`, [crewId, festId, owner]);
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM crew_packing_items WHERE crew_id = $1', [crewId]);
    await pool.query(
      `INSERT INTO crew_members (crew_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'member'), ($1, $4, 'member') ON CONFLICT DO NOTHING`,
      [crewId, owner, bob, carla],
    );
  });

  after(async () => {
    await pool.query('DELETE FROM crews WHERE id = $1', [crewId]);
    await pool.query('DELETE FROM festivals WHERE id = $1', [festId]);
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [[owner, bob, carla]]);
    await pool.end();
  });

  const addItem = (label: string, broughtBy: string | null = null) =>
    stores.crewPacking.create({ id: `${run}-${label}`, crewId, createdBy: owner, label, broughtBy, claimed: broughtBy !== null });

  async function claimApp(crewPacking: any = stores.crewPacking) {
    const { app } = await buildPackingApp({
      userAuth: (req: any, _res: any, next: any) => {
        req.user = { userId: req.get('x-user'), username: req.get('x-user') };
        next();
      },
      stores: { crews: stores.crews, crewPacking },
    });
    return (userId: string, itemId: string, body: any) =>
      request(app).put(`/${crewId}/packing/${itemId}`).set('x-user', userId).send(body);
  }

  test('exactly one of two simultaneous claims succeeds', async () => {
    const item = await addItem('Tent');
    // Both requests read the open item before either one writes.
    let reads = 0;
    let release = () => {};
    const bothRead = new Promise<void>((resolve) => { release = resolve; });
    const put = await claimApp({
      ...stores.crewPacking,
      getById: async (id: string) => {
        const row = await stores.crewPacking.getById(id);
        if (++reads === 2) release();
        await bothRead;
        return row;
      },
    });

    const results = await Promise.all(
      [bob, carla].map(async (userId) => ({ userId, res: await put(userId, item.id, { claimed: true, label: `Tent of ${userId}` }) })),
    );

    assert.deepEqual(results.map(({ res }) => res.status).sort(), [200, 409]);
    const winner = results.find(({ res }) => res.status === 200)!;
    const loser = results.find(({ res }) => res.status === 409)!;
    assert.equal(winner.res.body.data.item.brought_by, winner.userId);
    assert.equal(loser.res.body.error.message, `${winner.userId} is already bringing this.`);
    const stored = await stores.crewPacking.getById(item.id);
    assert.equal(stored.brought_by, winner.userId);
    assert.equal(stored.label, `Tent of ${winner.userId}`);
  });

  test('an item held by a former member reads as open, sorts first and can be claimed', async () => {
    const tent = await addItem('Tent', carla);
    await stores.crewPacking.update(tent.id, { packed: true });
    const cooler = await addItem('Cooler', bob);
    // Open but newer, so a sort on the stored claim would put it before the tent.
    const chairs = await addItem('Chairs');
    await stores.crews.removeMember(crewId, carla);

    const list = await stores.crewPacking.listByCrew(crewId);
    assert.deepEqual(list.map((i: any) => i.id), [tent.id, chairs.id, cooler.id]);
    for (const row of [list[0], await stores.crewPacking.getById(tent.id)]) {
      assert.deepEqual([row.claimed, row.brought_by, row.packed], [false, null, false]);
    }

    const put = await claimApp();
    const res = await put(bob, tent.id, { claimed: true });
    assert.equal(res.status, 200);
    const { claimed, brought_by, packed } = res.body.data.item;
    assert.deepEqual([claimed, brought_by, packed], [true, bob, false]);
  });

  test('a member of another crew who left this one does not keep the claim', async () => {
    const tent = await addItem('Tent', carla);
    await stores.crews.removeMember(crewId, carla);
    const otherCrew = `${run}other`;
    await pool.query(`INSERT INTO crews (id, festival_id, name, created_by) VALUES ($1, $2, 'Other', $3)`, [otherCrew, festId, carla]);
    await pool.query(`INSERT INTO crew_members (crew_id, user_id, role) VALUES ($1, $2, 'owner')`, [otherCrew, carla]);

    const put = await claimApp();
    assert.equal((await put(bob, tent.id, { claimed: true })).status, 200);
    await pool.query('DELETE FROM crews WHERE id = $1', [otherCrew]);
  });

  test('the holder can claim again, and the owner can still release', async () => {
    const tent = await addItem('Tent', bob);
    const put = await claimApp();
    const again = await put(bob, tent.id, { claimed: true, packed: true });
    assert.equal(again.status, 200);
    assert.equal(again.body.data.item.packed, true);
    const released = await put(owner, tent.id, { claimed: false });
    assert.equal(released.status, 200);
    assert.equal(released.body.data.item.claimed, false);
  });
});

// =====================================================================
//  T30: POST /:crewId/packing/batch — template and pasted lists
// =====================================================================
describe('routes/crew-packing.js — POST /:crewId/packing/batch', () => {
  const CAMPING = [
    'Tent', 'Sleeping bags', 'Camping chairs', 'Cooler', 'Headlamps', 'Sunscreen',
    'Water jugs', 'Portable charger', 'Earplugs', 'Rain ponchos', 'First aid kit', 'Trash bags',
  ];

  async function batch(labels: string[], opts: { existing?: any[]; count?: number; member?: any } = {}) {
    const ioObj = makeIo();
    const member = opts.member === undefined ? { userId: 'user-1', role: 'member' } : opts.member;
    const { app, deps } = await buildPackingApp({
      io: ioObj,
      stores: {
        crews: { getMember: mock.fn(async () => member) },
        crewPacking: {
          listByCrew: mock.fn(async () => opts.existing ?? []),
          countByCrew: mock.fn(async () => opts.count ?? (opts.existing ?? []).length),
        },
      },
    });
    const res = await request(app).post('/crew-1/packing/batch').send({ labels });
    return { res, deps, ioObj };
  }

  test('creates every camping label on an empty list, with one emit and one activity row', async () => {
    const { res, deps, ioObj } = await batch(CAMPING);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.items.length, 12);
    const createMany = deps.stores.crewPacking.createMany as any;
    assert.equal(createMany.mock.calls.length, 1);
    assert.deepEqual(createMany.mock.calls[0].arguments, ['crew-1', 'user-1', CAMPING]);
    assert.equal(ioObj._emit.mock.calls.length, 1);
    assert.equal((ioObj._emit.mock.calls as any[])[0].arguments[0], 'crew:packing-created');
    const payload = (ioObj._emit.mock.calls as any[])[0].arguments[1];
    assert.equal(payload.crewId, 'crew-1');
    assert.equal(payload.items.length, 12);
    const logs = (deps.stores.activity.log as any).mock.calls;
    assert.equal(logs.length, 1);
    assert.equal(logs[0].arguments[0].type, 'packing-created');
    assert.equal(logs[0].arguments[0].detail, 'Added 12 items');
  });

  test('the same batch again creates nothing and emits nothing', async () => {
    const existing = CAMPING.map((label, i) => ({ ...DEFAULT_ITEM, id: `pack-${i}`, label }));
    const { res, deps, ioObj } = await batch(CAMPING, { existing });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.items, []);
    assert.equal((deps.stores.crewPacking.createMany as any).mock.calls.length, 0);
    assert.equal(ioObj._emit.mock.calls.length, 0);
    assert.equal((deps.stores.activity.log as any).mock.calls.length, 0);
  });

  test('drops labels matching the list or an earlier label, trimmed and case-insensitive', async () => {
    const { res, deps } = await batch(['tent ', 'Cooler', 'COOLER', 'Chairs'], {
      existing: [{ ...DEFAULT_ITEM, label: ' Tent' }],
    });
    assert.equal(res.status, 200);
    assert.deepEqual((deps.stores.crewPacking.createMany as any).mock.calls[0].arguments[2], ['Cooler', 'Chairs']);
    assert.equal((deps.stores.activity.log as any).mock.calls[0].arguments[0].detail, 'Added 2 items');
  });

  test('returns 409 when the new labels would pass the 200-item cap', async () => {
    const { res, deps } = await batch(['A', 'B', 'C'], { count: 198 });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
    assert.equal(res.body.error.message, 'A crew list can hold 200 items. Remove some first.');
    assert.equal((deps.stores.crewPacking.createMany as any).mock.calls.length, 0);
  });

  test('fills the list exactly to 200', async () => {
    const { res } = await batch(['A', 'B'], { count: 198 });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.items.length, 2);
  });

  test('returns 403 when the caller is not a crew member', async () => {
    const { res } = await batch(['Tent'], { member: null });
    assert.equal(res.status, 403);
  });

  test('applies the crew-packing-batch rate limit of 10', async () => {
    const calls: any[] = [];
    await buildPackingApp({
      rateLimit: (max: any, key: any) => {
        calls.push({ max, key });
        return (_req: any, _res: any, next: any) => next();
      },
    });
    const limit = calls.find((c) => c.key === 'crew-packing-batch');
    assert.ok(limit, 'crew-packing-batch rate limit should be applied');
    assert.equal(limit.max, 10);
  });
});
