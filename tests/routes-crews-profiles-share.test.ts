/**
 * Mock-based route tests for crews.js, profiles.js, and share.js
 *
 * Mounts each route factory on a minimal Express app with fully stubbed deps.
 * No database required — all stores are mock.fn() stubs.
 * Goal: hit uncovered branches (error paths, validation, edge cases) to
 * increase code coverage from ~12-16% toward 60%+.
 */

import assert from 'node:assert/strict';
import { describe, test, mock, beforeEach } from 'node:test';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { ioEmitter } from './_io-emitter';

type TestReq = Request & Record<string, unknown>;

// ── Shared helpers ───────────────────────────────────────────────────

function makeIo() {
  const emitFn = mock.fn(() => {});
  return {
    to: mock.fn(() => ({ emit: emitFn })),
    of: mock.fn(() => ({ to: mock.fn(() => ({ emit: emitFn })) })),
    _emit: emitFn,
  };
}

function noop() {}
const noopLog = { info: noop, warn: noop, error: noop, debug: noop };

// =====================================================================
//  CREWS ROUTE TESTS
// =====================================================================

function makeCrewDeps(overrides: Record<string, unknown> = {}) {
  const ioObj = makeIo();
  const deps = {
    express,
    config: { NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://localhost:3000', MAX_PROFILES_PER_FESTIVAL: 500 },
    log: noopLog,
    // POST /crews/join creates the festival profile (lib/festival-profile.ts).
    getUserFestivalProfile: mock.fn(async () => ({ id: 'prof-1', userId: 'user-1' })),
    getUserById: mock.fn(async (id: string) => ({ id, username: 'testuser' })),
    getProfiles: mock.fn(async () => []),
    emitter: { profileCreated: mock.fn(), ...ioEmitter(ioObj) },
    userAuth: (req: TestReq, _res: Response, next: NextFunction) => { req.user = { userId: 'user-1', username: 'testuser' }; next(); },
    adminAuth: async (req: TestReq, res: Response, next: NextFunction) => {
      req.user = { userId: 'user-1', username: 'testuser' };
      if (!(await (deps.stores as any).roles.hasRole('user-1', 'admin'))) return res.status(403).json({ data: null, error: { message: 'Admin access required', status: 403, code: 'FORBIDDEN' } });
      return next();
    },
    setNoStore: (_res: Response) => {},
    sanitizeString: (s: unknown, _max?: number) => (typeof s === 'string' ? s.trim() : ''),
    sanitizeIdentifier: (s: unknown, _max?: number) => (typeof s === 'string' ? s.trim() : ''),
    createOpaqueId: (prefix: string) => `${prefix}-mock-id`,
    _getRequestIp: () => '127.0.0.1',
    getFestivalById: mock.fn(async (id: string) => ({ id, name: 'Test Fest', festivalId: id })),
    sendSuccess: (res: Response, data: unknown) => res.json({ data, error: null }),
    sendError: (res: Response, status: number, msg: string, code?: string) => res.status(status).json({ data: null, error: { message: msg, status, code: code || 'ERROR' } }),
    ErrorCodes: {
      INVALID_INPUT: 'INVALID_INPUT', NOT_FOUND: 'NOT_FOUND', FORBIDDEN: 'FORBIDDEN',
      MISSING_FIELD: 'MISSING_FIELD', INTERNAL_ERROR: 'INTERNAL_ERROR',
      ALREADY_EXISTS: 'ALREADY_EXISTS', MAX_LIMIT_REACHED: 'MAX_LIMIT_REACHED',
    },
    rateLimit: () => (_req: Request, _res: Response, next: NextFunction) => next(),
    validate: () => (req: TestReq, _res: Response, next: NextFunction) => { req.validatedBody = req.body; next(); },
    validateQuery: () => (req: TestReq, _res: Response, next: NextFunction) => { req.validatedQuery = req.query; next(); },
    validateParams: () => (req: TestReq, _res: Response, next: NextFunction) => { req.validatedParams = req.params; next(); },
    schemas: {
      crewCreate: {}, crewListQuery: {}, crewUpdate: {}, crewJoin: {},
      crewTransfer: {}, crewAddMember: {}, crewUserSearchQuery: {},
      crewIdParams: {}, crewIdMpIdParams: {}, crewIdPollIdParams: {},
      crewHomeBase: {}, meetingPointCreate: {}, meetingPointUpdate: {},
      pollCreate: {}, pollVote: {}, festivalIdParams: {}, profileIdParams: {},
    },
    io: ioObj,
    pool: { query: mock.fn(async () => ({ rows: [{ id: 'f1' }] })) },
    stores: {
      pool: { query: mock.fn(async () => ({ rows: [{}] })) },
      crews: {
        getById: mock.fn(async () => null),
        create: mock.fn(async (d) => d),
        getByInviteCode: mock.fn(async () => null),
        getExpiredByInviteCode: mock.fn(async () => null),
        listByUserAndFestival: mock.fn(async () => []),
        listByUser: mock.fn(async () => []),
        getMembers: mock.fn(async () => []),
        getMembersForCrews: mock.fn(async () => new Map()),
        getMember: mock.fn(async () => null),
        getMemberCount: mock.fn(async () => 0),
        addMember: mock.fn(async () => {}),
        removeMember: mock.fn(async () => {}),
        update: mock.fn(async () => {}),
        delete: mock.fn(async () => {}),
        regenerateInviteCode: mock.fn(async () => {}),
        updateMemberRole: mock.fn(async () => {}),
        getCrewPickOverlap: mock.fn(async () => []),
        updateHomeBase: mock.fn(async (id, data) => ({ id, ...data })),
        meetingPoints: {
          listByCrew: mock.fn(async () => []),
          countByCrew: mock.fn(async () => 0),
          create: mock.fn(async (d) => d),
          getById: mock.fn(async () => null),
          update: mock.fn(async (id, d) => ({ id, ...d })),
          deactivate: mock.fn(async () => {}),
        },
      },
      festivals: {
        readAll: mock.fn(async () => [{ id: 'f1', name: 'Test Fest' }]),
      },
      profiles: {
        readByUserAndFestival: mock.fn(async () => ({ id: 'prof-1', userId: 'user-1' })),
      },
      roles: {
        hasRole: mock.fn(async () => false),
      },
      users: {
        readAll: mock.fn(async () => []),
        getById: mock.fn(async () => ({ id: 'user-1', username: 'testuser' })),
      },
      polls: {
        listByCrew: mock.fn(async () => []),
        countActiveByCrew: mock.fn(async () => 0),
        create: mock.fn(async (d) => ({ id: 'poll-1', ...d })),
        getById: mock.fn(async () => null),
        vote: mock.fn(async () => {}),
        close: mock.fn(async () => ({ closed: true })),
      },
      activity: {
        log: mock.fn(async () => {}),
      },
    },
    ...overrides,
  };
  return deps;
}

async function buildCrewApp(overrides: Record<string, unknown> = {}) {
  const deps = makeCrewDeps(overrides);
  const { default: createCrewRoutes } = await import('../routes/crews.js');
  const router = createCrewRoutes(deps as any);
  const app = express();
  app.use(express.json());
  app.use('/crews', router);
  return { app, deps };
}

describe('routes/crews.js', () => {
  // ── Factory ─────────────────────────────────────────────────────
  test('factory returns an express router', async () => {
    const { app } = await buildCrewApp();
    assert.ok(app);
  });

  // ── POST / — Create crew ────────────────────────────────────────
  describe('POST /crews — create', () => {
    test('returns 400 when name is empty', async () => {
      const { app } = await buildCrewApp({
        sanitizeString: () => '',
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: '', festivalId: 'f1' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MISSING_FIELD');
    });

    test('returns 400 when festivalId is empty', async () => {
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s?.trim() || 'Crew Name',
        sanitizeIdentifier: () => '',
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: 'Crew Name', festivalId: '' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MISSING_FIELD');
    });

    test('returns 404 when festival not found', async () => {
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        pool: { query: mock.fn(async () => ({ rows: [] })) },
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: 'Crew', festivalId: 'nonexistent' });
      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('POST /crews maps festival-unavailable from ensureFestivalProfile to 404', async () => {
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, pool: { query: mock.fn(async () => ({ rows: [] })) } },
      });
      const res = await request(app).post('/crews').send({ name: 'Crew', festivalId: 'f1' });
      assert.equal(res.status, 404);
    });

    test('POST /crews/:id/reform maps festival-unavailable from ensureFestivalProfile to 404', async () => {
      const base = makeCrewDeps().stores;
      const { app } = await buildCrewApp({
        stores: {
          ...base,
          crews: {
            ...base.crews,
            getById: mock.fn(async () => ({ id: 'crew-1', festivalId: 'f0', name: 'Crew' })),
            getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
          },
          profiles: { ...base.profiles, userIdsByFestival: mock.fn(async () => []) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
        },
      });
      const res = await request(app).post('/crews/crew-1/reform').send({ targetFestivalId: 'f1' });
      assert.equal(res.status, 404);
    });

    // A concurrent reform that filled the cap must not turn into a 500 for the loser.
    function reformCapApp(listAfterRefusal: unknown[]) {
      const base = makeCrewDeps().stores;
      // First read (fast path) sees no reformed crew; the re-read after the refusal sees `listAfterRefusal`.
      let reads = 0;
      const list = mock.fn(async () => (reads++ === 0 ? [] : listAfterRefusal));
      const crewData = { id: 'crew-1', festivalId: 'f0', name: 'Crew', maxMembers: 30 };
      return buildCrewApp({
        stores: {
          ...base,
          crews: {
            ...base.crews,
            getById: mock.fn(async () => crewData),
            getMember: mock.fn(async () => ({ userId: 'user-1', role: 'owner' })),
            getMembers: mock.fn(async () => []),
            listByUserAndFestival: list,
            createWithOwner: mock.fn(async () => 'crew-limit'),
            getByInviteCode: mock.fn(async () => null),
          },
          profiles: { ...base.profiles, userIdsByFestival: mock.fn(async () => []) },
        },
      });
    }

    test('POST /crews/:id/reform returns 400 MAX_LIMIT_REACHED when the atomic cap refuses and no winner exists', async () => {
      const { app } = await reformCapApp([]);
      const res = await request(app).post('/crews/crew-1/reform').send({ targetFestivalId: 'f1' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MAX_LIMIT_REACHED');
    });

    test('POST /crews/:id/reform reuses the winning crew when the cap refusal came from a concurrent reform', async () => {
      const winner = { id: 'crew-win', festivalId: 'f1', name: 'Crew', maxMembers: 30, reformedFrom: 'crew-1', createdBy: 'user-1' };
      const { app } = await reformCapApp([winner]);
      const res = await request(app).post('/crews/crew-1/reform').send({ targetFestivalId: 'f1' });
      assert.equal(res.status, 200);
    });

    test('creates the festival profile when the user has none', async () => {
      const crewData = {
        id: 'crew-mock-id', festivalId: 'f1', name: 'Crew',
        createdBy: 'user-1', maxMembers: 30, inviteCode: 'ABC123',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const createProfile = mock.fn(async (p: Record<string, unknown>) => p);
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        getUserFestivalProfile: mock.fn(async () => null),
        stores: {
          ...makeCrewDeps().stores,
          crews: {
            ...makeCrewDeps().stores.crews,
            getById: mock.fn(async () => crewData),
            getMembers: mock.fn(async () => [{ userId: 'user-1', username: 'testuser', role: 'owner' }]),
          },
          profiles: {
            claimOrphan: mock.fn(async () => null),
            countByFestival: mock.fn(async () => 0),
            create: createProfile,
          },
        },
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: 'Crew', festivalId: 'f1' });
      assert.equal(res.status, 201);
      assert.equal(createProfile.mock.calls.length, 1);
      assert.equal(createProfile.mock.calls[0]!.arguments[0].festivalId, 'f1');
    });

    test('returns 400 when the festival has reached its member limit', async () => {
      const createCrew = mock.fn(async (d: Record<string, unknown>) => d);
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        getUserFestivalProfile: mock.fn(async () => null),
        stores: {
          ...makeCrewDeps().stores,
          crews: { ...makeCrewDeps().stores.crews, create: createCrew },
          profiles: {
            claimOrphan: mock.fn(async () => null),
            countByFestival: mock.fn(async () => 500),
          },
        },
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: 'Crew', festivalId: 'f1' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MAX_LIMIT_REACHED');
      assert.equal(res.body.error.message, 'This festival has reached its member limit on Festie.');
      assert.equal(createCrew.mock.calls.length, 0);
    });

    test('returns 400 when user already has max crews for festival', async () => {
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        stores: {
          ...makeCrewDeps().stores,
          crews: {
            ...makeCrewDeps().stores.crews,
            listByUserAndFestival: mock.fn(async () => [{}, {}, {}]),
          },
        },
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: 'Crew', festivalId: 'f1' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MAX_LIMIT_REACHED');
      assert.equal(
        res.body.error.message,
        "You're already in 3 crews for this festival. Leave one to start another.",
      );
    });

    test('returns 500 when listByUserAndFestival throws', async () => {
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        stores: {
          ...makeCrewDeps().stores,
          crews: {
            ...makeCrewDeps().stores.crews,
            listByUserAndFestival: mock.fn(async () => { throw new Error('DB error'); }),
          },
        },
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: 'Crew', festivalId: 'f1' });
      assert.equal(res.status, 500);
    });

    test('returns 201 on successful crew creation', async () => {
      const crewData = {
        id: 'crew-mock-id', festivalId: 'f1', name: 'Test Crew',
        createdBy: 'user-1', maxMembers: 30, inviteCode: 'ABC123',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const memberData = [{ userId: 'user-1', username: 'testuser', role: 'owner', joinedAt: new Date().toISOString() }];

      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => crewData),
        getMembers: mock.fn(async () => memberData),
        getByInviteCode: mock.fn(async () => null),
        listByUserAndFestival: mock.fn(async () => []),
      };

      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });

      const res = await request(app)
        .post('/crews')
        .send({ name: 'Test Crew', festivalId: 'f1' });
      assert.equal(res.status, 201);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.name, 'Test Crew');
    });

    test('returns 500 when crew creation store throws', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getByInviteCode: mock.fn(async () => null),
        listByUserAndFestival: mock.fn(async () => []),
        create: mock.fn(async () => { throw new Error('store error'); }),
      };
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: 'Crew', festivalId: 'f1' });
      assert.equal(res.status, 500);
    });

    test('returns 500 when getById returns null after creation', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getByInviteCode: mock.fn(async () => null),
        listByUserAndFestival: mock.fn(async () => []),
        create: mock.fn(async () => {}),
        addMember: mock.fn(async () => {}),
        getById: mock.fn(async () => null),
        getMembers: mock.fn(async () => []),
      };
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app)
        .post('/crews')
        .send({ name: 'Crew', festivalId: 'f1' });
      assert.equal(res.status, 500);
    });
  });

  // ── GET / — List crews ──────────────────────────────────────────
  describe('GET /crews — list', () => {
    test('returns crews filtered by festivalId', async () => {
      const crewData = [{ id: 'c1', festivalId: 'f1', name: 'Crew 1', role: 'owner', createdBy: 'user-1' }];
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        listByUserAndFestival: mock.fn(async () => crewData),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app)
        .get('/crews?festivalId=f1');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });

    test('returns all crews when no festivalId', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        listByUser: mock.fn(async () => []),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });

    test('returns 500 when list throws', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        listByUser: mock.fn(async () => { throw new Error('fail'); }),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews');
      assert.equal(res.status, 500);
    });
  });

  // ── GET /:crewId — Get crew ─────────────────────────────────────
  describe('GET /crews/:crewId — detail', () => {
    test('returns 400 for invalid crew ID', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: () => '' });
      const res = await request(app).get('/crews/bad');
      assert.equal(res.status, 400);
    });

    test('returns 404 when crew not found', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: (s: string) => s });
      const res = await request(app).get('/crews/nonexistent');
      assert.equal(res.status, 404);
    });

    test('returns 403 when user is not a member', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', name: 'Crew' })),
        getMember: mock.fn(async () => null),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews/c1');
      assert.equal(res.status, 403);
    });

    test('returns crew details with members when authorized', async () => {
      const crew = {
        id: 'c1', festivalId: 'f1', name: 'Crew', createdBy: 'user-1', maxMembers: 30,
        inviteCode: 'ABC123', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const members = [{ userId: 'user-1', username: 'testuser', role: 'owner', joinedAt: new Date().toISOString() }];
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => crew),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
        getMembers: mock.fn(async () => members),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews/c1');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.name, 'Crew');
      assert.ok(Array.isArray(res.body.data.members));
    });

    test('returns 500 on store error', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => { throw new Error('db error'); }),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews/c1');
      assert.equal(res.status, 500);
    });
  });

  // ── PUT /:crewId — Update crew ──────────────────────────────────
  describe('PUT /crews/:crewId — update', () => {
    test('returns 400 for invalid crew ID', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: () => '' });
      const res = await request(app).put('/crews/bad').send({ name: 'New' });
      assert.equal(res.status, 400);
    });

    test('returns 404 when crew not found (resolveCrewOwnership)', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: (s: string) => s });
      const res = await request(app).put('/crews/c1').send({ name: 'New' });
      assert.equal(res.status, 404);
    });

    test('returns 403 when user is not owner', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', name: 'Crew' })),
        getMember: mock.fn(async () => ({ role: 'member' })),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).put('/crews/c1').send({ name: 'New' });
      assert.equal(res.status, 403);
    });

    test('updates crew name and maxMembers successfully', async () => {
      const crew = {
        id: 'c1', festivalId: 'f1', name: 'Old', maxMembers: 30,
        createdBy: 'user-1', inviteCode: 'ABC123',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const members = [{ userId: 'user-1', username: 'testuser', role: 'owner', joinedAt: new Date().toISOString() }];
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => crew),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
        getMembers: mock.fn(async () => members),
        update: mock.fn(async () => {}),
      };
      const { app, deps } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).put('/crews/c1').send({ name: 'NewName', maxMembers: 50 });
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      // Verify io.to was called for broadcast
      assert.ok(deps.io.to.mock.calls.length > 0);
    });

    test('uses existing crew name/maxMembers if not in body', async () => {
      const crew = {
        id: 'c1', festivalId: 'f1', name: 'ExistingName', maxMembers: 15,
        createdBy: 'user-1', inviteCode: 'ABC123',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const members = [{ userId: 'user-1', username: 'testuser', role: 'owner', joinedAt: new Date().toISOString() }];
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => crew),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
        getMembers: mock.fn(async () => members),
        update: mock.fn(async () => {}),
      };
      const { app } = await buildCrewApp({
        sanitizeString: (s: string) => s,
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).put('/crews/c1').send({});
      assert.equal(res.status, 200);
    });
  });

  // ── DELETE /:crewId — Delete crew ───────────────────────────────
  describe('DELETE /crews/:crewId — delete', () => {
    test('returns 400 for invalid crew ID', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: () => '' });
      const res = await request(app).delete('/crews/bad');
      assert.equal(res.status, 400);
    });

    test('returns 404 when crew not found', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: (s: string) => s });
      const res = await request(app).delete('/crews/c1');
      assert.equal(res.status, 404);
    });

    test('returns 403 when user is not owner', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', name: 'Crew', festivalId: 'f1' })),
        getMember: mock.fn(async () => ({ role: 'member' })),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).delete('/crews/c1');
      assert.equal(res.status, 403);
    });

    test('deletes crew and broadcasts via io', async () => {
      const crew = { id: 'c1', festivalId: 'f1', name: 'Crew' };
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => crew),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
        delete: mock.fn(async () => {}),
      };
      const { app, deps } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).delete('/crews/c1');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(deps.io.to.mock.calls.length > 0);
    });

    test('evicts live sockets from the crew room on owner-delete', async () => {
      const crew = { id: 'c1', festivalId: 'f1', name: 'Crew' };
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => crew),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
        delete: mock.fn(async () => {}),
      };

      // makeIo() has no .in(), which is exactly why this gap was never caught.
      // Build a local io mock that adds .in() plus one still-connected fake
      // socket standing in for a live sharer.
      const fakeSocket = {
        data: { sharingCrewId: 'c1', crewMembershipCheckedAt: 111, crewMembershipUpdateCount: 5 },
        leave: mock.fn((_room: string) => {}),
      };
      const emitFn = mock.fn(() => {});
      const io = {
        to: mock.fn(() => ({ emit: emitFn })),
        in: mock.fn((_room: string) => ({ fetchSockets: async () => [fakeSocket] })),
      };

      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
        io,
      });

      const res = await request(app).delete('/crews/c1');

      assert.equal(res.status, 200);
      assert.equal(io.in.mock.calls.length, 1);
      assert.equal(io.in.mock.calls[0]!.arguments[0], 'crew:c1');
      assert.equal(fakeSocket.leave.mock.calls.length, 1);
      assert.equal(fakeSocket.leave.mock.calls[0]!.arguments[0], 'crew:c1');
      assert.equal(fakeSocket.data.sharingCrewId, undefined);
    });
  });

  // ── POST /join — Join crew via invite code ──────────────────────
  describe('POST /crews/join', () => {
    test('returns 404 for invalid invite code (no crew)', async () => {
      const { app } = await buildCrewApp();
      const res = await request(app)
        .post('/crews/join')
        .send({ inviteCode: 'BADCODE' });
      assert.equal(res.status, 404);
    });

    test('returns 410 for expired invite code', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getByInviteCode: mock.fn(async () => null),
        getExpiredByInviteCode: mock.fn(async () => ({ id: 'c1', name: 'Crew' })),
      };
      const { app } = await buildCrewApp({
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app)
        .post('/crews/join')
        .send({ inviteCode: 'EXPIRED' });
      assert.equal(res.status, 410);
    });

    test('creates the festival profile when the user has none, then joins', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getByInviteCode: mock.fn(async () => ({ id: 'c1', festivalId: 'f1', maxMembers: 30 })),
      };
      const create = mock.fn(async (p: Record<string, unknown>) => p);
      const { app } = await buildCrewApp({
        getUserFestivalProfile: mock.fn(async () => null),
        stores: {
          ...makeCrewDeps().stores,
          crews: crewStore,
          profiles: {
            readByUserAndFestival: mock.fn(async () => null),
            claimOrphan: mock.fn(async () => null),
            countByFestival: mock.fn(async () => 0),
            create,
          },
        },
      });
      const res = await request(app)
        .post('/crews/join')
        .send({ inviteCode: 'ABCDEF' });
      assert.equal(res.status, 200);
      assert.equal(create.mock.calls.length, 1);
      assert.equal(create.mock.calls[0]!.arguments[0].festivalId, 'f1');
    });

    test('returns 200 with alreadyMember when already a member', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getByInviteCode: mock.fn(async () => ({ id: 'c1', festivalId: 'f1', maxMembers: 30 })),
        getMember: mock.fn(async () => ({ role: 'member' })),
        getMembers: mock.fn(async () => [{ userId: 'user-1', username: 'testuser', role: 'member' }]),
      };
      const { app } = await buildCrewApp({
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app)
        .post('/crews/join')
        .send({ inviteCode: 'ABCDEF' });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.alreadyMember, true);
      assert.equal(res.body.data.id, 'c1');
    });

    test('returns 400 when max crews per festival reached', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getByInviteCode: mock.fn(async () => ({ id: 'c1', festivalId: 'f1', maxMembers: 30 })),
        getMember: mock.fn(async () => null),
        listByUserAndFestival: mock.fn(async () => [{}, {}, {}]),
      };
      const { app } = await buildCrewApp({
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app)
        .post('/crews/join')
        .send({ inviteCode: 'ABCDEF' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MAX_LIMIT_REACHED');
    });

    test('returns 400 when crew is full', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getByInviteCode: mock.fn(async () => ({ id: 'c1', festivalId: 'f1', maxMembers: 2 })),
        getMember: mock.fn(async () => null),
        listByUserAndFestival: mock.fn(async () => []),
        getMemberCount: mock.fn(async () => 2),
      };
      const { app } = await buildCrewApp({
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app)
        .post('/crews/join')
        .send({ inviteCode: 'ABCDEF' });
      assert.equal(res.status, 400);
    });

    test('joins crew successfully and broadcasts', async () => {
      const crew = {
        id: 'c1', festivalId: 'f1', name: 'Crew', maxMembers: 30,
        createdBy: 'user-2', inviteCode: 'ABCDEF',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const members = [
        { userId: 'user-2', username: 'owner', role: 'owner', joinedAt: new Date().toISOString() },
        { userId: 'user-1', username: 'testuser', role: 'member', joinedAt: new Date().toISOString() },
      ];
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getByInviteCode: mock.fn(async () => crew),
        getMember: mock.fn(async () => null),
        listByUserAndFestival: mock.fn(async () => []),
        getMemberCount: mock.fn(async () => 1),
        addMember: mock.fn(async () => {}),
        getMembers: mock.fn(async () => members),
      };
      const { app, deps } = await buildCrewApp({
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app)
        .post('/crews/join')
        .send({ inviteCode: 'ABCDEF' });
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(deps.io.to.mock.calls.length > 0);
    });
  });

  // ── DELETE /:crewId/leave ───────────────────────────────────────
  describe('DELETE /crews/:crewId/leave', () => {
    test('returns 400 for invalid crew ID', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: () => '' });
      const res = await request(app).delete('/crews/bad/leave');
      assert.equal(res.status, 400);
    });

    test('returns 404 when crew not found', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: (s: string) => s });
      const res = await request(app).delete('/crews/c1/leave');
      assert.equal(res.status, 404);
    });

    test('returns 403 when not a member', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1' })),
        getMember: mock.fn(async () => null),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).delete('/crews/c1/leave');
      assert.equal(res.status, 403);
    });

    test('returns 400 when owner tries to leave', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1' })),
        getMember: mock.fn(async () => ({ role: 'owner' })),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).delete('/crews/c1/leave');
      assert.equal(res.status, 400);
    });

    test('leaves crew successfully', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1' })),
        getMember: mock.fn(async () => ({ role: 'member' })),
        removeMember: mock.fn(async () => {}),
      };
      const { app, deps } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).delete('/crews/c1/leave');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });
  });

  // ── DELETE /:crewId/members/:userId — Kick ──────────────────────
  describe('DELETE /crews/:crewId/members/:userId — kick', () => {
    test('returns 400 for invalid IDs', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: () => '' });
      const res = await request(app).delete('/crews/bad/members/bad');
      assert.equal(res.status, 400);
    });

    test('returns 404 when crew not found', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: (s: string) => s });
      const res = await request(app).delete('/crews/c1/members/user-2');
      assert.equal(res.status, 404);
    });

    test('returns 400 when trying to kick yourself', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1' })),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).delete('/crews/c1/members/user-1');
      assert.equal(res.status, 400);
    });

    test('returns 404 when target member not found', async () => {
      const callCount = { n: 0 };
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1' })),
        getMember: mock.fn(async (_crewId, userId) => {
          if (userId === 'user-1') return { role: 'owner', userId: 'user-1' };
          return null;
        }),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).delete('/crews/c1/members/user-2');
      assert.equal(res.status, 404);
    });

    test('kicks member successfully', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1' })),
        getMember: mock.fn(async (_crewId, userId) => {
          if (userId === 'user-1') return { role: 'owner', userId: 'user-1' };
          return { role: 'member', userId: 'user-2' };
        }),
        removeMember: mock.fn(async () => {}),
      };
      const { app, deps } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).delete('/crews/c1/members/user-2');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });
  });

  // ── PUT /:crewId/transfer — Transfer ownership ─────────────────
  describe('PUT /crews/:crewId/transfer', () => {
    test('returns 400 for invalid crew ID', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: () => '' });
      const res = await request(app).put('/crews/bad/transfer').send({ userId: 'user-2' });
      assert.equal(res.status, 400);
    });

    test('returns 400 when target user ID is empty', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', name: 'Crew' })),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
      };
      // Return empty string for the userId in body but valid for crewId
      let callCount = 0;
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => {
          callCount++;
          // First call is crewId, second call is userId from body
          return callCount <= 1 ? s : '';
        },
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).put('/crews/c1/transfer').send({ userId: '' });
      assert.equal(res.status, 400);
    });

    test('returns 400 when transferring to yourself', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', name: 'Crew' })),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).put('/crews/c1/transfer').send({ userId: 'user-1' });
      assert.equal(res.status, 400);
    });

    test('returns 404 when target is not a crew member', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', name: 'Crew' })),
        getMember: mock.fn(async (_crewId, userId) => {
          if (userId === 'user-1') return { role: 'owner', userId: 'user-1' };
          return null;
        }),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).put('/crews/c1/transfer').send({ userId: 'user-2' });
      assert.equal(res.status, 404);
    });

    test('transfers ownership successfully', async () => {
      const crew = {
        id: 'c1', festivalId: 'f1', name: 'Crew', maxMembers: 30,
        createdBy: 'user-1', inviteCode: 'ABC123',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const members = [
        { userId: 'user-1', username: 'testuser', role: 'member', joinedAt: new Date().toISOString() },
        { userId: 'user-2', username: 'newowner', role: 'owner', joinedAt: new Date().toISOString() },
      ];
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => crew),
        getMember: mock.fn(async (_crewId, userId) => {
          if (userId === 'user-1') return { role: 'owner', userId: 'user-1' };
          return { role: 'member', userId: 'user-2' };
        }),
        updateMemberRole: mock.fn(async () => {}),
        getMembers: mock.fn(async () => members),
      };
      const { app, deps } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).put('/crews/c1/transfer').send({ userId: 'user-2' });
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });
  });

  // ── POST /:crewId/invite — Regenerate invite code ──────────────
  describe('POST /crews/:crewId/invite', () => {
    test('returns 400 for invalid crew ID', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: () => '' });
      const res = await request(app).post('/crews/bad/invite');
      assert.equal(res.status, 400);
    });

    test('regenerates invite code for owner', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', name: 'Crew' })),
        getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
        getByInviteCode: mock.fn(async () => null),
        regenerateInviteCode: mock.fn(async () => {}),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).post('/crews/c1/invite');
      assert.equal(res.status, 200);
      assert.ok(res.body.data.inviteCode);
    });
  });

  // ── GET /:crewId/overlap — Pick overlap ─────────────────────────
  describe('GET /crews/:crewId/overlap', () => {
    test('returns 400 for invalid crew ID', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: () => '' });
      const res = await request(app).get('/crews/bad/overlap');
      assert.equal(res.status, 400);
    });

    test('returns 404 when crew not found', async () => {
      const { app } = await buildCrewApp({ sanitizeIdentifier: (s: string) => s });
      const res = await request(app).get('/crews/c1/overlap');
      assert.equal(res.status, 404);
    });

    test('returns 403 when not a member', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', festivalId: 'f1' })),
        getMember: mock.fn(async () => null),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews/c1/overlap');
      assert.equal(res.status, 403);
    });

    test('returns overlap data with parsed picks', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', festivalId: 'f1' })),
        getMember: mock.fn(async () => ({ role: 'member' })),
        getCrewPickOverlap: mock.fn(async () => [
          { userId: 'user-1', username: 'testuser', picksJson: '{"set-a":"must","set-b":"maybe"}' },
          { userId: 'user-2', username: 'other', picksJson: '{"set-a":"want-to-see"}' },
        ]),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews/c1/overlap');
      assert.equal(res.status, 200);
      assert.ok(res.body.data.overlap);
      assert.equal(res.body.data.overlap['set-a'].length, 2);
      assert.equal(res.body.data.overlap['set-b'].length, 1);
    });

    test('handles invalid JSON in picksJson gracefully', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', festivalId: 'f1' })),
        getMember: mock.fn(async () => ({ role: 'member' })),
        getCrewPickOverlap: mock.fn(async () => [
          { userId: 'user-1', username: 'testuser', picksJson: 'not-json' },
        ]),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews/c1/overlap');
      assert.equal(res.status, 200);
      assert.deepStrictEqual(res.body.data.overlap, {});
    });

    test('skips __proto__ keys in picks (prototype pollution guard)', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', festivalId: 'f1' })),
        getMember: mock.fn(async () => ({ role: 'member' })),
        getCrewPickOverlap: mock.fn(async () => [
          { userId: 'user-1', username: 'testuser', picksJson: '{"__proto__":"must","set-a":"want-to-see"}' },
        ]),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews/c1/overlap');
      assert.equal(res.status, 200);
      // __proto__ should be skipped, only set-a should appear
      assert.ok(res.body.data.overlap['set-a']);
      // The overlap object won't have __proto__ as an own property with array value
      const protoVal = res.body.data.overlap['__proto__'];
      assert.ok(!Array.isArray(protoVal) || protoVal.length === 0);
    });

    test('handles null picksJson', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', festivalId: 'f1' })),
        getMember: mock.fn(async () => ({ role: 'member' })),
        getCrewPickOverlap: mock.fn(async () => [
          { userId: 'user-1', username: 'testuser', picksJson: null },
        ]),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeCrewDeps().stores, crews: crewStore },
      });
      const res = await request(app).get('/crews/c1/overlap');
      assert.equal(res.status, 200);
      assert.deepStrictEqual(res.body.data.overlap, {});
    });
  });

  // ── GET /join/:inviteCode — Moved to /join/:code (301) ───────────
  describe('GET /crews/join/:inviteCode — moved invite page', () => {
    test('301s to the /join/:code invite page', async () => {
      const { app } = await buildCrewApp();
      const res = await request(app).get('/crews/join/VALIDC');
      assert.equal(res.status, 301);
      assert.equal(res.headers.location, '/join/VALIDC');
    });

    test('sanitizes special characters out of the redirect', async () => {
      const { app } = await buildCrewApp();
      const res = await request(app).get('/crews/join/ABC$DEF!');
      assert.equal(res.status, 301);
      assert.equal(res.headers.location, '/join/ABCDEF');
    });
  });

  // ── GET /search-users — Admin user search ───────────────────────
  describe('GET /crews/search-users', () => {
    test('returns 403 for non-admin', async () => {
      const { app } = await buildCrewApp();
      const res = await request(app).get('/crews/search-users?q=test');
      assert.equal(res.status, 403);
    });

    test('returns empty array for short query', async () => {
      const { app } = await buildCrewApp({
        stores: {
          ...makeCrewDeps().stores,
          roles: { hasRole: mock.fn(async () => true) },
        },
      });
      const res = await request(app).get('/crews/search-users?q=');
      assert.equal(res.status, 200);
    });

    test('returns matching users for admin', async () => {
      const { app } = await buildCrewApp({
        pool: {
          query: mock.fn(async () => ({
            rows: [
              { id: 'u1', username: 'testuser' },
            ],
          })),
        },
        stores: {
          ...makeCrewDeps().stores,
          roles: { hasRole: mock.fn(async () => true) },
        },
      });
      const res = await request(app).get('/crews/search-users?q=test');
      assert.equal(res.status, 200);
    });
  });

  // ── POST /:crewId/members — Admin add member ───────────────────
  describe('POST /crews/:crewId/members — admin add', () => {
    test('returns 403 for non-admin', async () => {
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
      });
      const res = await request(app)
        .post('/crews/c1/members')
        .send({ userId: 'user-2' });
      assert.equal(res.status, 403);
    });

    test('returns 404 when crew not found', async () => {
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: {
          ...makeCrewDeps().stores,
          roles: { hasRole: mock.fn(async () => true) },
        },
      });
      const res = await request(app)
        .post('/crews/c1/members')
        .send({ userId: 'user-2' });
      assert.equal(res.status, 404);
    });

    test('returns 404 when target user not found', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', maxMembers: 30 })),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: {
          ...makeCrewDeps().stores,
          crews: crewStore,
          roles: { hasRole: mock.fn(async () => true) },
          users: { ...makeCrewDeps().stores.users, getById: mock.fn(async () => null) },
        },
      });
      const res = await request(app)
        .post('/crews/c1/members')
        .send({ userId: 'user-2' });
      assert.equal(res.status, 404);
    });

    test('returns 400 when user already a member', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', maxMembers: 30 })),
        getMember: mock.fn(async () => ({ role: 'member' })),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: {
          ...makeCrewDeps().stores,
          crews: crewStore,
          roles: { hasRole: mock.fn(async () => true) },
        },
      });
      const res = await request(app)
        .post('/crews/c1/members')
        .send({ userId: 'user-2' });
      assert.equal(res.status, 400);
    });

    test('returns 400 when crew is full', async () => {
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => ({ id: 'c1', maxMembers: 2 })),
        getMember: mock.fn(async () => null),
        getMemberCount: mock.fn(async () => 2),
      };
      const { app } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: {
          ...makeCrewDeps().stores,
          crews: crewStore,
          roles: { hasRole: mock.fn(async () => true) },
        },
      });
      const res = await request(app)
        .post('/crews/c1/members')
        .send({ userId: 'user-2' });
      assert.equal(res.status, 400);
    });

    test('adds member successfully as admin', async () => {
      const crew = {
        id: 'c1', festivalId: 'f1', name: 'Crew', maxMembers: 30,
        createdBy: 'user-1', inviteCode: 'ABC123',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const members = [
        { userId: 'user-1', username: 'testuser', role: 'owner', joinedAt: new Date().toISOString() },
        { userId: 'user-2', username: 'newmember', role: 'member', joinedAt: new Date().toISOString() },
      ];
      const crewStore = {
        ...makeCrewDeps().stores.crews,
        getById: mock.fn(async () => crew),
        getMember: mock.fn(async () => null),
        getMemberCount: mock.fn(async () => 1),
        addMember: mock.fn(async () => {}),
        getMembers: mock.fn(async () => members),
      };
      const { app, deps } = await buildCrewApp({
        sanitizeIdentifier: (s: string) => s,
        stores: {
          ...makeCrewDeps().stores,
          crews: crewStore,
          roles: { hasRole: mock.fn(async () => true) },
        },
      });
      const res = await request(app)
        .post('/crews/c1/members')
        .send({ userId: 'user-2' });
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });
  });
});


// =====================================================================
//  PROFILES ROUTE TESTS
// =====================================================================

function makeProfileDeps(overrides: Record<string, unknown> = {}) {
  const ioObj = makeIo();
  return {
    express,
    config: {
      NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://localhost:3000',
      MAX_PROFILES_PER_FESTIVAL: 500,
    },
    log: noopLog,
    userAuth: (req: TestReq, _res: Response, next: NextFunction) => { req.user = { userId: 'user-1', username: 'testuser' }; next(); },
    adminAuth: (req: TestReq, _res: Response, next: NextFunction) => { req.user = { userId: 'admin-1', username: 'admin' }; next(); },
    setNoStore: (_res: Response) => {},
    sanitizeIdentifier: (s: unknown, _max?: number) => (typeof s === 'string' ? s.trim() : ''),
    getFestivalById: mock.fn(async (id: string) => ({
      id, name: 'Test Fest', publishedAt: '2026-01-01T00:00:00.000Z',
      stages: [{ id: 'stg-1', name: 'Main' }],
      days: [{ label: 'Friday', sets: [{ id: 'set-a' }, { id: 'set-b' }] }],
    })),
    getUserFestivalProfile: mock.fn(async () => null),
    getProfiles: mock.fn(async () => []),
    getUserMap: mock.fn(async () => new Map()),
    getUserById: mock.fn(async (id: string) => ({ id, username: 'testuser', avatarKey: null })),
    normalizePickPayload: mock.fn((picks: unknown) => ({ value: picks })),
    normalizeNotePayload: mock.fn((notes: unknown) => ({ value: notes })),
    normalizeReminderPayload: mock.fn((reminders: unknown) => ({ value: reminders })),
    serializeProfileForViewer: mock.fn((profile: unknown) => profile),
    serializeOwnProfile: mock.fn((profile: Record<string, unknown>, user?: { username?: string }) => ({ ...profile, username: user?.username })),
    _buildAvatarUrl: () => '',
    createOpaqueId: (prefix: string) => `${prefix}-mock-id`,
    sendSuccess: (res: Response, data: unknown, meta?: unknown) => { const body: Record<string, unknown> = { data, error: null }; if (meta) body.meta = meta; return res.json(body); },
    sendError: (res: Response, status: number, msg: string, code?: string) => res.status(status).json({ data: null, error: { message: msg, status, code: code || 'ERROR' } }),
    ErrorCodes: {
      INVALID_INPUT: 'INVALID_INPUT', NOT_FOUND: 'NOT_FOUND', FORBIDDEN: 'FORBIDDEN',
      MISSING_FIELD: 'MISSING_FIELD', INTERNAL_ERROR: 'INTERNAL_ERROR',
      MAX_LIMIT_REACHED: 'MAX_LIMIT_REACHED', VERSION_MISMATCH: 'VERSION_MISMATCH',
    },
    rateLimit: () => (_req: Request, _res: Response, next: NextFunction) => next(),
    validate: () => (req: TestReq, _res: Response, next: NextFunction) => { req.validatedBody = req.body; next(); },
    validateParams: () => (req: TestReq, _res: Response, next: NextFunction) => { req.validatedParams = req.params; next(); },
    validateQuery: () => (req: TestReq, _res: Response, next: NextFunction) => { req.validatedQuery = req.query; next(); },
    schemas: {
      festivalIdParams: {}, profileIdParams: {}, joinFestival: {}, profileUpdate: {},
      paginationQuery: {},
    },
    io: ioObj,
    emitter: {
      profileCreated: mock.fn(() => {}),
      profileUpdated: mock.fn(() => {}),
      profileDeleted: mock.fn(() => {}),
    },
    removeProfileSockets: mock.fn(() => {}),
    stores: {
      pool: { query: mock.fn(async () => ({ rows: [{}] })) },
      profiles: {
        getByFestival: mock.fn(async () => []),
        getById: mock.fn(async () => null),
        create: mock.fn(async (d) => ({ ...d, updatedAt: new Date().toISOString() })),
        update: mock.fn(async (id, fields) => ({ id, ...fields, updatedAt: new Date().toISOString(), userId: 'user-1', festivalId: 'f1' })),
        delete: mock.fn(async () => null),
        claimOrphan: mock.fn(async () => null),
        countByFestival: mock.fn(async () => 0),
        readByUserAndFestival: mock.fn(async () => null),
      },
      users: {
        getByIds: mock.fn(async () => new Map()),
      },
      crews: {
        listByUserAndFestival: mock.fn(async () => []),
        getMembersForCrews: mock.fn(async () => new Map()),
      },
    },
    ...overrides,
  };
}

async function buildProfileApp(overrides: Record<string, unknown> = {}) {
  const deps = makeProfileDeps(overrides);
  const { default: createProfilesRoutes } = await import('../routes/profiles.js');
  const router = createProfilesRoutes(deps as any);
  const app = express();
  app.use(express.json());
  app.use('/profiles', router);
  return { app, deps };
}

describe('routes/profiles.js', () => {
  // ── Factory ─────────────────────────────────────────────────────
  test('factory returns an express router', async () => {
    const { app } = await buildProfileApp();
    assert.ok(app);
  });

  // ── GET /:festivalId — List profiles ────────────────────────────
  describe('GET /profiles/:festivalId', () => {
    test('returns 404 when festival not found', async () => {
      const { app } = await buildProfileApp({
        getFestivalById: mock.fn(async () => null),
      });
      const res = await request(app).get('/profiles/f1');
      assert.equal(res.status, 404);
    });

    test('returns an empty list when user has no profile for the festival', async () => {
      const { app } = await buildProfileApp({
        getUserFestivalProfile: mock.fn(async () => null),
      });
      const res = await request(app).get('/profiles/f1');
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data, []);
    });

    test('returns profiles successfully', async () => {
      const profiles = [
        { id: 'p1', userId: 'user-1', festivalId: 'f1', picks: { s1: 'must' } },
        { id: 'p2', userId: 'user-2', festivalId: 'f1', picks: { s1: 'maybe', s2: 'must' } },
      ];
      const { app } = await buildProfileApp({
        getUserFestivalProfile: mock.fn(async () => ({ id: 'p1' })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getByFestival: mock.fn(async () => profiles),
          },
          users: {
            getByIds: mock.fn(async () => new Map([
              ['user-1', { id: 'user-1', username: 'a' }],
              ['user-2', { id: 'user-2', username: 'b' }],
            ])),
          },
        },
      });
      const res = await request(app).get('/profiles/f1');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      // user-2 shares no crew with the caller: left out of the list, counted anonymously.
      assert.equal(res.body.data.find((p: { userId: string }) => p.userId === 'user-2'), undefined);
      assert.deepEqual(res.body.data.find((p: { userId: string }) => p.userId === 'user-1').picks, { s1: 'must' });
      assert.deepEqual(res.body.meta.pickCounts, { s1: 1, s2: 1 });
    });

    test('supports paginated response with cursor param', async () => {
      const profiles = [
        { id: 'p1', userId: 'user-1', festivalId: 'f1', createdAt: '2026-01-01' },
      ];
      const { app } = await buildProfileApp({
        getUserFestivalProfile: mock.fn(async () => ({ id: 'p1' })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getByFestival: mock.fn(async () => profiles),
          },
          users: { getByIds: mock.fn(async () => new Map([['user-1', { id: 'user-1', username: 'a' }]])) },
        },
      });
      const res = await request(app).get('/profiles/f1?limit=10');
      assert.equal(res.status, 200);
    });

    test('falls back to getProfiles when getByFestival missing', async () => {
      const profiles = [
        { id: 'p1', userId: 'user-1', festivalId: 'f1' },
        { id: 'p2', userId: 'user-2', festivalId: 'other' },
      ];
      const { app } = await buildProfileApp({
        getUserFestivalProfile: mock.fn(async () => ({ id: 'p1' })),
        getProfiles: mock.fn(async () => profiles),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getByFestival: undefined,
          },
          users: {
            getByIds: undefined,
          },
        },
        getUserMap: mock.fn(async () => new Map([
          ['user-1', { id: 'user-1', username: 'a' }],
        ])),
      });
      const res = await request(app).get('/profiles/f1');
      assert.equal(res.status, 200);
    });
  });

  // ── POST / — Join festival ──────────────────────────────────────
  describe('POST /profiles — join festival', () => {
    test('returns 400 when festivalId is empty', async () => {
      const { app } = await buildProfileApp({
        sanitizeIdentifier: () => '',
      });
      const res = await request(app)
        .post('/profiles')
        .send({ festivalId: '' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MISSING_FIELD');
    });

    test('returns 404 when festival not found', async () => {
      const { app } = await buildProfileApp({
        sanitizeIdentifier: (s: string) => s,
        getFestivalById: mock.fn(async () => null),
      });
      const res = await request(app)
        .post('/profiles')
        .send({ festivalId: 'nonexistent' });
      assert.equal(res.status, 404);
    });

    test('returns existing profile if user already joined', async () => {
      const existingProfile = { id: 'p1', userId: 'user-1', festivalId: 'f1' };
      const { app } = await buildProfileApp({
        sanitizeIdentifier: (s: string) => s,
        getUserFestivalProfile: mock.fn(async () => existingProfile),
      });
      const res = await request(app)
        .post('/profiles')
        .send({ festivalId: 'f1' });
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });

    test('returns 404 when user not found after existing profile', async () => {
      const existingProfile = { id: 'p1', userId: 'user-1', festivalId: 'f1' };
      const { app } = await buildProfileApp({
        sanitizeIdentifier: (s: string) => s,
        getUserFestivalProfile: mock.fn(async () => existingProfile),
        getUserById: mock.fn(async () => null),
      });
      const res = await request(app)
        .post('/profiles')
        .send({ festivalId: 'f1' });
      assert.equal(res.status, 404);
    });

    test('claims orphan profile if available', async () => {
      const orphan = { id: 'p-orphan', userId: 'user-1', festivalId: 'f1' };
      const { app } = await buildProfileApp({
        sanitizeIdentifier: (s: string) => s,
        getUserFestivalProfile: mock.fn(async () => null),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            claimOrphan: mock.fn(async () => orphan),
          },
        },
      });
      const res = await request(app)
        .post('/profiles')
        .send({ festivalId: 'f1' });
      assert.equal(res.status, 200);
    });

    test('returns 400 when max profiles reached', async () => {
      const { app } = await buildProfileApp({
        sanitizeIdentifier: (s: string) => s,
        getUserFestivalProfile: mock.fn(async () => null),
        config: { NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://localhost:3000', MAX_PROFILES_PER_FESTIVAL: 1 },
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            countByFestival: mock.fn(async () => 1),
          },
        },
      });
      const res = await request(app)
        .post('/profiles')
        .send({ festivalId: 'f1' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MAX_LIMIT_REACHED');
    });

    test('creates new profile successfully', async () => {
      const { app, deps } = await buildProfileApp({
        sanitizeIdentifier: (s: string) => s,
        getUserFestivalProfile: mock.fn(async () => null),
      });
      const res = await request(app)
        .post('/profiles')
        .send({ festivalId: 'f1' });
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(deps.emitter.profileCreated.mock.calls.length > 0);
    });

    test('maps festival-unavailable from ensureFestivalProfile to 404', async () => {
      const { app } = await buildProfileApp({
        sanitizeIdentifier: (s: string) => s,
        stores: { ...makeProfileDeps().stores, pool: { query: mock.fn(async () => ({ rows: [] })) } },
      });
      const res = await request(app).post('/profiles').send({ festivalId: 'f1' });
      assert.equal(res.status, 404);
    });

    test('returns 500 on creation error', async () => {
      const { app } = await buildProfileApp({
        sanitizeIdentifier: (s: string) => s,
        getUserFestivalProfile: mock.fn(async () => null),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            create: mock.fn(async () => { throw new Error('db fail'); }),
          },
        },
      });
      const res = await request(app)
        .post('/profiles')
        .send({ festivalId: 'f1' });
      assert.equal(res.status, 500);
    });
  });

  // ── PUT /:id — Update profile ───────────────────────────────────
  describe('PUT /profiles/:id — update', () => {
    test('returns 404 when profile not found', async () => {
      const { app } = await buildProfileApp();
      const res = await request(app)
        .put('/profiles/p1')
        .send({ picks: {} });
      assert.equal(res.status, 404);
    });

    test('returns 403 when profile belongs to another user', async () => {
      const { app } = await buildProfileApp({
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'other-user', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ picks: {} });
      assert.equal(res.status, 403);
    });

    test('returns 400 when normalizePickPayload returns error', async () => {
      const { app } = await buildProfileApp({
        normalizePickPayload: mock.fn(() => ({ error: 'Bad pick format' })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ picks: 'invalid' });
      assert.equal(res.status, 400);
    });

    test('returns 400 when normalizeNotePayload returns error', async () => {
      const { app } = await buildProfileApp({
        normalizeNotePayload: mock.fn(() => ({ error: 'Bad notes' })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ notes: 'bad' });
      assert.equal(res.status, 400);
    });

    test('returns 400 when normalizeReminderPayload returns error', async () => {
      const { app } = await buildProfileApp({
        normalizeReminderPayload: mock.fn(() => ({ error: 'Bad reminders' })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ reminders: 'bad' });
      assert.equal(res.status, 400);
    });

    test('returns 400 when picks reference unknown set', async () => {
      const { app } = await buildProfileApp({
        normalizePickPayload: mock.fn((p: unknown) => ({ value: p })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ picks: { 'unknown-set': 'must' } });
      assert.equal(res.status, 400);
      assert.ok(res.body.error.message.includes('unknown set'));
    });

    test('returns 400 when notes reference unknown set', async () => {
      const { app } = await buildProfileApp({
        normalizeNotePayload: mock.fn((n: unknown) => ({ value: n })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ notes: { 'unknown-set': 'note text' } });
      assert.equal(res.status, 400);
    });

    test('accepts a crew: note key for a known set (FND-003)', async () => {
      const update = mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' }));
      const { app } = await buildProfileApp({
        normalizeNotePayload: mock.fn((n: unknown) => ({ value: n })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
            update,
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ notes: { 'crew:set-a': 'meet at front', 'set-b': 'private' } });
      assert.equal(res.status, 200);
      const bad = await request(app).put('/profiles/p1').send({ notes: { 'crew:nope': 'x' } });
      assert.equal(bad.status, 400);
    });

    test('drops reminders that reference an unknown set', async () => {
      const update = mock.fn(async (_id: string, patch: { reminders: unknown }) => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' }));
      const { app } = await buildProfileApp({
        normalizeReminderPayload: mock.fn((r: unknown) => ({ value: r })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
            update,
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ reminders: { 'unknown-set': 5 } });
      assert.equal(res.status, 200);
      assert.deepEqual(update.mock.calls[0]!.arguments[1].reminders, {});
    });

    test('returns 409 on version mismatch (If-Match)', async () => {
      const { app } = await buildProfileApp({
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({
              id: 'p1', userId: 'user-1', festivalId: 'f1',
              updatedAt: '2026-01-01T00:00:00Z',
            })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .set('If-Match', '"2025-12-31T00:00:00Z"')
        .send({ picks: {} });
      assert.equal(res.status, 409);
    });

    test('updates profile successfully with picks', async () => {
      const { app, deps } = await buildProfileApp({
        normalizePickPayload: mock.fn((p: unknown) => ({ value: p })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
            update: mock.fn(async (id, fields) => ({
              id, ...fields, userId: 'user-1', festivalId: 'f1',
              updatedAt: '2026-01-02T00:00:00Z',
            })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ picks: { 'set-a': 'must' } });
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      // Check ETag is set
      assert.ok(res.headers.etag);
      assert.ok(deps.emitter.profileUpdated.mock.calls.length > 0);
    });

    test('returns 500 when update returns null', async () => {
      const { app } = await buildProfileApp({
        normalizePickPayload: mock.fn((p: unknown) => ({ value: p })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
            update: mock.fn(async () => null),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ picks: { 'set-a': 'must' } });
      assert.equal(res.status, 500);
    });

    test('returns 400 when notes exceed 200 count', async () => {
      const bigNotes: Record<string, unknown> = {};
      for (let i = 0; i <= 200; i++) bigNotes[`set-${i}`] = 'note';
      const { app } = await buildProfileApp({
        normalizeNotePayload: mock.fn(() => ({ value: bigNotes })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ notes: bigNotes });
      assert.equal(res.status, 400);
      assert.ok(res.body.error.message.includes('200'));
    });

    test('returns 400 when a note exceeds 1000 chars', async () => {
      const longNote = { 'set-a': 'x'.repeat(1001) };
      const { app } = await buildProfileApp({
        normalizeNotePayload: mock.fn(() => ({ value: longNote })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ notes: longNote });
      assert.equal(res.status, 400);
      assert.ok(res.body.error.message.includes('1000'));
    });

    test('returns 400 when reminders exceed 200 count', async () => {
      const bigReminders: Record<string, unknown> = {};
      for (let i = 0; i <= 200; i++) bigReminders[`set-${i}`] = 5;
      const { app } = await buildProfileApp({
        normalizeReminderPayload: mock.fn(() => ({ value: bigReminders })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ reminders: bigReminders });
      assert.equal(res.status, 400);
    });

    test('returns 400 when reminder value is not a positive integer', async () => {
      const { app } = await buildProfileApp({
        normalizeReminderPayload: mock.fn(() => ({ value: { 'set-a': -1 } })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app)
        .put('/profiles/p1')
        .send({ reminders: { 'set-a': -1 } });
      assert.equal(res.status, 400);
      assert.ok(res.body.error.message.includes('positive integer'));
    });
  });

  // ── PATCH /:id — Same handler as PUT ────────────────────────────
  describe('PATCH /profiles/:id — update (same handler)', () => {
    test('PATCH updates profile same as PUT', async () => {
      const { app } = await buildProfileApp({
        normalizePickPayload: mock.fn((p: unknown) => ({ value: p })),
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'user-1', festivalId: 'f1' })),
            update: mock.fn(async (id, fields) => ({
              id, ...fields, userId: 'user-1', festivalId: 'f1',
              updatedAt: '2026-01-02T00:00:00Z',
            })),
          },
        },
      });
      const res = await request(app)
        .patch('/profiles/p1')
        .send({ picks: { 'set-a': 'must' } });
      assert.equal(res.status, 200);
    });
  });

  // ── DELETE /:id — Admin delete ──────────────────────────────────
  describe('DELETE /profiles/:id — admin delete', () => {
    test('returns 404 when profile not found', async () => {
      const { app } = await buildProfileApp();
      const res = await request(app).delete('/profiles/p1');
      assert.equal(res.status, 404);
    });

    test('deletes profile and broadcasts', async () => {
      const deletedProfile = { id: 'p1', userId: 'user-1', festivalId: 'f1' };
      const { app, deps } = await buildProfileApp({
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            delete: mock.fn(async () => deletedProfile),
          },
        },
      });
      const res = await request(app).delete('/profiles/p1');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(deps.removeProfileSockets.mock.calls.length > 0);
      assert.ok(deps.emitter.profileDeleted.mock.calls.length > 0);
    });

    test('returns 500 on store error', async () => {
      const { app } = await buildProfileApp({
        stores: {
          ...makeProfileDeps().stores,
          profiles: {
            ...makeProfileDeps().stores.profiles,
            delete: mock.fn(async () => { throw new Error('db fail'); }),
          },
        },
      });
      const res = await request(app).delete('/profiles/p1');
      assert.equal(res.status, 500);
    });
  });
});


// =====================================================================
//  SHARE ROUTE TESTS
// =====================================================================

function makeShareDeps(overrides: Record<string, unknown> = {}) {
  return {
    express,
    config: { NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://localhost:3000' },
    log: noopLog,
    stores: {
      users: {
        readAll: mock.fn(async () => []),
        getByUsername: mock.fn(async () => null),
      },
      profiles: {
        readAll: mock.fn(async () => []),
        getById: mock.fn(async () => null),
      },
      // Legacy ids resolve to themselves, as before a reset.
      shareLinks: {
        findProfileId: mock.fn(async (id: string) => id),
        newestProfile: mock.fn(async () => null),
      },
    },
    getFestivalById: mock.fn(async (id: string) => ({
      id, name: 'Test Fest', location: 'Somewhere',
      stages: [{ id: 'stg-1', name: 'Main', color: '#ff3366' }],
      days: [{
        label: 'Friday', date: '2026-06-05',
        sets: [{ id: 'set-a', artist: 'Alpha', stageId: 'stg-1', startTime: '10:00', endTime: '11:00' }],
      }],
    })),
    getUserById: mock.fn(async (id: string) => ({ id, username: 'testuser' })),
    buildAvatarUrl: mock.fn(() => ''),
    rateLimit: () => (_req: Request, _res: Response, next: NextFunction) => next(),
    sendSuccess: (res: Response, data: unknown) => res.json({ data, error: null }),
    sendError: (res: Response, status: number, msg: string, code?: string) => res.status(status).json({ data: null, error: { message: msg, status, code: code || 'ERROR' } }),
    ErrorCodes: {
      INVALID_INPUT: 'INVALID_INPUT', NOT_FOUND: 'NOT_FOUND', INTERNAL_ERROR: 'INTERNAL_ERROR',
    },
    ...overrides,
  };
}

async function buildShareApp(overrides: Record<string, unknown> = {}) {
  const deps = makeShareDeps(overrides);
  const { default: createShareRoutes } = await import('../routes/share.js');
  const router = createShareRoutes(deps as any);
  const app = express();
  app.use(express.json());
  app.use('/s', router);
  return { app, deps };
}

describe('routes/share.js', () => {
  // ── Factory ─────────────────────────────────────────────────────
  test('factory returns an express router', async () => {
    const { app } = await buildShareApp();
    assert.ok(app);
  });

  // ── GET /u/:username — Vanity URL ──────────────────────────────
  describe('GET /s/u/:username — vanity URL', () => {
    test('returns error for invalid username format', async () => {
      const { app } = await buildShareApp();
      const res = await request(app).get('/s/u/INVALID!!!');
      assert.equal(res.status, 400);
      assert.ok(res.text.includes('We cannot open that link'));
    });

    test('accepts a username with a space and shows a readable date, still noindex', async () => {
      const getByUsername = mock.fn(async (_name: string) => ({ id: 'u1', username: 'Jane Doe', publicSchedule: true }));
      const { app } = await buildShareApp({
        getFestivalById: mock.fn(async (id: string) => ({
          id, name: 'Test Fest', stages: [{ id: 'stg-1', name: 'Main' }],
          days: [{ label: 'Friday', date: '2026-07-10', sets: [{ id: 'set-a', artist: 'Alpha' }] }],
        })),
        stores: {
          ...makeShareDeps().stores,
          users: { getByUsername },
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async (id: string) => ({ id, userId: 'u1', festivalId: 'f1', picks: { 'set-a': 'must' } })),
          },
          shareLinks: {
            ...makeShareDeps().stores.shareLinks,
            newestProfile: mock.fn(async () => ({ profileId: 'p-new', festivalId: 'f1', festivalName: 'Test Fest' })),
          },
        },
      });
      const res = await request(app).get('/s/u/Jane%20Doe');
      assert.equal(res.status, 200);
      assert.equal(getByUsername.mock.calls[0]!.arguments[0], 'jane doe');
      assert.ok(res.text.includes('Fri, Jul 10'));
      assert.ok(!res.text.includes('share-date">2026-07-10'));
      assert.ok(res.text.includes('/s/u/jane%20doe'));
      assert.equal(res.headers['x-robots-tag'], 'noindex');
    });

    test('returns error for too-long username', async () => {
      const { app } = await buildShareApp();
      const res = await request(app).get('/s/u/' + 'a'.repeat(31));
      assert.equal(res.status, 400);
    });

    test('returns 404 for unknown username', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          users: { getByUsername: mock.fn(async () => null) },
        },
      });
      const res = await request(app).get('/s/u/unknown');
      assert.equal(res.status, 404);
      assert.ok(res.text.includes('We cannot find that user'));
    });

    test('returns 404 when user has no profiles', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          users: { getByUsername: mock.fn(async () => ({ id: 'u1', username: 'testuser', publicSchedule: true })) },
        },
      });
      const res = await request(app).get('/s/u/testuser');
      assert.equal(res.status, 404);
      assert.ok(res.text.includes('No schedule yet'));
    });

    test('renders the most recent profile in place, without a redirect', async () => {
      const getById = mock.fn(async (id: string) => ({ id, userId: 'u1', festivalId: 'f1', picks: { 'set-a': 'must' } }));
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          users: { getByUsername: mock.fn(async () => ({ id: 'u1', username: 'testuser', publicSchedule: true })) },
          profiles: { ...makeShareDeps().stores.profiles, getById },
          shareLinks: {
            ...makeShareDeps().stores.shareLinks,
            newestProfile: mock.fn(async () => ({ profileId: 'p-new', festivalId: 'f1', festivalName: 'Test Fest' })),
          },
        },
      });
      const res = await request(app).get('/s/u/TestUser');
      assert.equal(res.status, 200);
      assert.equal(res.headers.location, undefined);
      assert.equal(getById.mock.calls[0]!.arguments[0], 'p-new');
      assert.ok(res.text.includes('Test Fest'));
      assert.ok(res.text.includes('Alpha'));
      // og:url is the vanity URL, never the profile id or a revocable token.
      assert.ok(res.text.includes('content="http://localhost:3000/s/u/testuser"'));
      assert.ok(!res.text.includes('p-new'));
      assert.equal(res.headers['cache-control'], 'private, no-cache');
    });

    test('private user returns the exact same 404 as an unknown user', async () => {
      const newestProfile = mock.fn(async () => ({ profileId: 'p-new', festivalId: 'f1', festivalName: 'Test Fest' }));
      const build = (user: unknown) =>
        buildShareApp({
          stores: {
            ...makeShareDeps().stores,
            users: { getByUsername: mock.fn(async () => user) },
            shareLinks: { ...makeShareDeps().stores.shareLinks, newestProfile },
          },
        });
      const unknown = await request((await build(null)).app).get('/s/u/testuser');
      const priv = await request((await build({ id: 'u1', username: 'testuser', publicSchedule: false })).app).get(
        '/s/u/testuser',
      );
      assert.equal(priv.status, 404);
      assert.equal(priv.text, unknown.text);
      assert.equal(newestProfile.mock.callCount(), 0);
    });

    test('returns 500 on internal error', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          users: { getByUsername: mock.fn(async () => { throw new Error('db fail'); }) },
        },
      });
      const res = await request(app).get('/s/u/testuser');
      assert.equal(res.status, 500);
    });
  });

  // ── GET /:profileId — Share page ────────────────────────────────
  describe('GET /s/:profileId — share page', () => {
    test('returns error for invalid profileId format', async () => {
      const { app } = await buildShareApp();
      const res = await request(app).get('/s/bad$id!');
      assert.equal(res.status, 400);
      assert.ok(res.text.includes('We cannot open that link'));
    });

    test('returns error for too-long profileId', async () => {
      const { app } = await buildShareApp();
      const res = await request(app).get('/s/' + 'a'.repeat(101));
      assert.equal(res.status, 400);
    });

    test('returns 404 when profile not found', async () => {
      const { app } = await buildShareApp();
      const res = await request(app).get('/s/unknown123');
      assert.equal(res.status, 404);
      assert.ok(res.text.includes('We cannot find that schedule'));
      assert.ok(res.text.includes('ask them for a new one'));
    });

    test('returns 404 without loading a profile when the share id does not resolve (reset link)', async () => {
      const getById = mock.fn(async () => ({ id: 'p1', userId: 'u1', festivalId: 'f1', picks: {} }));
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: { ...makeShareDeps().stores.profiles, getById },
          shareLinks: { ...makeShareDeps().stores.shareLinks, findProfileId: mock.fn(async () => null) },
        },
      });
      const html = await request(app).get('/s/p1');
      const json = await request(app).get('/s/p1/json');
      assert.equal(html.status, 404);
      assert.ok(html.text.includes('We cannot find that schedule'));
      assert.equal(json.status, 404);
      assert.equal(getById.mock.callCount(), 0);
    });

    test('resolves a share token to its profile and links og:url to the token', async () => {
      const getById = mock.fn(async (id: string) => ({ id, userId: 'u1', festivalId: 'f1', picks: { 'set-a': 'must' } }));
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: { ...makeShareDeps().stores.profiles, getById },
          shareLinks: { ...makeShareDeps().stores.shareLinks, findProfileId: mock.fn(async () => 'p1') },
        },
      });
      const res = await request(app).get('/s/tok_abc-123');
      assert.equal(res.status, 200);
      assert.equal(getById.mock.calls[0]!.arguments[0], 'p1');
      assert.ok(res.text.includes('content="http://localhost:3000/s/tok_abc-123"'));
      assert.equal(res.headers['cache-control'], 'private, no-cache');
    });

    test('returns 404 when profile has no userId', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: null, festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app).get('/s/p1');
      assert.equal(res.status, 404);
    });

    test('returns 404 when festival not found', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'u1', festivalId: 'f1', picks: {} })),
          },
        },
        getFestivalById: mock.fn(async () => null),
      });
      const res = await request(app).get('/s/p1');
      assert.equal(res.status, 404);
      assert.ok(res.text.includes('We cannot find that festival'));
    });

    test('renders share page with picks grouped by day', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({
              id: 'p1', userId: 'u1', festivalId: 'f1',
              picks: { 'set-a': 'must' },
            })),
          },
        },
      });
      const res = await request(app).get('/s/p1');
      assert.equal(res.status, 200);
      assert.ok(res.headers['content-type']!.includes('text/html'));
      assert.equal(res.headers['x-robots-tag'], 'noindex');
      assert.ok(res.text.includes('testuser'));
      assert.ok(res.text.includes('Test Fest'));
      assert.ok(res.text.includes('Alpha')); // artist name
      assert.ok(res.text.includes('Must See'));
    });

    test('renders share page with no picks', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({
              id: 'p1', userId: 'u1', festivalId: 'f1',
              picks: {},
            })),
          },
        },
      });
      const res = await request(app).get('/s/p1');
      assert.equal(res.status, 200);
      assert.ok(res.text.includes('No picks saved yet'));
    });

    test('uses profile.name as fallback when user not found', async () => {
      const { app } = await buildShareApp({
        getUserById: mock.fn(async () => null),
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({
              id: 'p1', userId: 'u1', festivalId: 'f1',
              picks: {}, name: 'ProfileName',
            })),
          },
        },
      });
      const res = await request(app).get('/s/p1');
      assert.equal(res.status, 200);
      assert.ok(res.text.includes('ProfileName'));
    });

    test('renders all priority types correctly', async () => {
      const { app } = await buildShareApp({
        getFestivalById: mock.fn(async () => ({
          id: 'f1', name: 'Fest', location: 'Loc',
          stages: [{ id: 's1', name: 'Main', color: '#ff3366' }],
          days: [{
            label: 'Friday', date: '2026-06-05',
            sets: [
              { id: 'set-1', artist: 'A', stageId: 's1', startTime: '10:00', endTime: '11:00' },
              { id: 'set-2', artist: 'B', stageId: 's1', startTime: '12:00', endTime: '13:00' },
              { id: 'set-3', artist: 'C', stageId: 's1', startTime: '14:00', endTime: '15:00' },
            ],
          }],
        })),
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({
              id: 'p1', userId: 'u1', festivalId: 'f1',
              picks: { 'set-1': 'must', 'set-2': 'want-to-see', 'set-3': 'maybe' },
            })),
          },
        },
      });
      const res = await request(app).get('/s/p1');
      assert.equal(res.status, 200);
      assert.ok(res.text.includes('Must See'));
      assert.ok(res.text.includes('Want to See'));
      assert.ok(res.text.includes('Maybe'));
    });

    test('returns 500 on internal error', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => { throw new Error('db fail'); }),
          },
        },
      });
      const res = await request(app).get('/s/p1');
      assert.equal(res.status, 500);
    });
  });

  // ── GET /:profileId/json — JSON mirror ─────────────────────────
  describe('GET /s/:profileId/json — JSON API', () => {
    test('returns 400 for invalid profileId', async () => {
      const { app } = await buildShareApp();
      const res = await request(app).get('/s/bad$id!/json');
      assert.equal(res.status, 400);
    });

    test('returns 404 when profile not found', async () => {
      const { app } = await buildShareApp();
      const res = await request(app).get('/s/unknown123/json');
      assert.equal(res.status, 404);
    });

    test('returns 404 when profile has no userId', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: null, festivalId: 'f1' })),
          },
        },
      });
      const res = await request(app).get('/s/p1/json');
      assert.equal(res.status, 404);
    });

    test('returns 404 when festival not found', async () => {
      const { app } = await buildShareApp({
        getFestivalById: mock.fn(async () => null),
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({ id: 'p1', userId: 'u1', festivalId: 'f1', picks: {} })),
          },
        },
      });
      const res = await request(app).get('/s/p1/json');
      assert.equal(res.status, 404);
    });

    test('returns JSON share data successfully', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({
              id: 'p1', userId: 'u1', festivalId: 'f1',
              picks: { 'set-a': 'must' },
            })),
          },
        },
      });
      const res = await request(app).get('/s/p1/json');
      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.username, 'testuser');
      assert.equal(res.body.data.festivalName, 'Test Fest');
      assert.deepStrictEqual(res.body.data.picks, { 'set-a': 'must' });
      assert.ok(res.body.data.festival);
      assert.equal(res.headers['x-robots-tag'], 'noindex');
      assert.equal(res.headers['cache-control'], 'private, no-cache');
      assert.ok(res.body.data.festival.stages);
      assert.ok(res.body.data.festival.days);
    });

    test('uses Anonymous when user not found', async () => {
      const { app } = await buildShareApp({
        getUserById: mock.fn(async () => null),
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => ({
              id: 'p1', userId: 'u1', festivalId: 'f1', picks: {},
            })),
          },
        },
      });
      const res = await request(app).get('/s/p1/json');
      assert.equal(res.status, 200);
      assert.equal(res.body.data.username, 'Anonymous');
    });

    test('returns 500 on internal error', async () => {
      const { app } = await buildShareApp({
        stores: {
          ...makeShareDeps().stores,
          profiles: {
            ...makeShareDeps().stores.profiles,
            getById: mock.fn(async () => { throw new Error('db fail'); }),
          },
        },
      });
      const res = await request(app).get('/s/p1/json');
      assert.equal(res.status, 500);
    });
  });
});
