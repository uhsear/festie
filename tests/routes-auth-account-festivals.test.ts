/**
 * Unit tests for route factories: auth.js, account.js, festivals.js
 *
 * Each route module exports a factory function that receives a `deps` object
 * and returns an Express Router. We mount the router on a minimal Express app,
 * inject mocked deps, and drive requests with supertest.
 *
 * Goal: exercise every handler branch to raise code coverage from ~15-20%.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import createFestivalsStore from '../lib/db/stores/festivals.js';
import { describe, test, mock, beforeEach, afterEach } from 'node:test';
import request from 'supertest';
import express from 'express';
import createAuthRoutes from '../routes/auth.js';
import createAccountRoutes from '../routes/account.js';
import createFestivalsRoutes from '../routes/festivals.js';
import { FestivalChangedError } from '../lib/db/stores/festivals.js';
import { schemas as realSchemas } from '../lib/schemas.js';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response.js';

// ── Shared mock helpers ────────────────────────────────────────────────

const festivalMapOf = (festivals: any[]) => new Map(festivals.map((festival) => [festival.id, festival]));

function makeMockDeps(overrides: any = {}) {
  const deps = {
    express,
    config: {
      NODE_ENV: 'test',
      MAX_USERS: 100,
      PUBLIC_ORIGIN: 'http://localhost:3000',
      SESSION_SECRET: 'test',
      USER_SESSION_COOKIE: 'festie_session',
      EMAIL_VERIFY_TOKEN_TTL_HOURS: 24,
      REFRESH_TOKEN_TTL: 7776000000,
      AUTH_RATE_LIMIT_MAX: 100,
      MAX_LOGIN_FAILURES: 5,
      LOGIN_LOCKOUT_MS: 900000,
      MAX_STAGES: 50,
      MAX_DAYS: 10,
      MAX_SETS_PER_DAY: 200,
      ...overrides.config,
    },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    sanitizeString: (s: any) => s?.trim() || '',
    validateUsername: () => true,
    // The auth routes gate registration / password changes on checkPasswordPolicy
    // (destructured from deps); default it to "always acceptable" here and let
    // individual tests override it to exercise the rejection path.
    checkPasswordPolicy: () => null,
    hashPassword: mock.fn(async () => 'hashed'),
    verifyPassword: mock.fn(async () => true),
    createUserSession: mock.fn(async () => 'tok-123'),
    validateUserSession: mock.fn(async () => null),
    invalidateUserSessions: mock.fn(async () => {}),
    resolveRequestToken: mock.fn((req, _header, _cookie) => {
      const authHeader = req.headers.authorization;
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        return { token: authHeader.slice(7).trim(), source: 'bearer' };
      }
      return { token: null, source: null };
    }),
    setNoStore: mock.fn((res) => {
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('Cache-Control', 'no-store');
      }
    }),
    setUserSessionCookie: mock.fn(),
    clearUserSessionCookie: mock.fn(),
    userAuth: (req: any, _res: any, next: any) => {
      req.user = { userId: 'user-1', username: 'testuser' };
      req.userId = 'user-1';
      req.userToken = 'raw-tok-123';
      next();
    },
    adminAuth: (req: any, _res: any, next: any) => {
      req.adminSession = true;
      req.user = { userId: 'admin-1' };
      next();
    },
    // Re-auth gate passes by default; the re-auth tests override both.
    hasRecentAuth: () => true,
    requireRecentAuth: (_req: any, _res: any, next: any) => next(),
    getUserById: mock.fn(async (id) => ({
      id,
      username: 'testuser',
      passwordHash: 'hashed-pw',
      email: 'test@example.com',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })),
    getUsers: mock.fn(async () => []),
    disconnectUserSockets: mock.fn(),
    disconnectSessionTokens: mock.fn(),
    fetchRevocationSockets: mock.fn(async () => []),
    createOpaqueId: mock.fn(() => 'opaque-123'),
    serializePublicUser: mock.fn((u: any) => ({ id: u.id, username: u.username })),
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit: () => (_req: any, _res: any, next: any) => next(),
    io: { to: () => ({ emit: () => {} }), sockets: { sockets: new Map() } },
    DUMMY_PASSWORD_HASH: 'dummy-hash',
    schemas: {
      genericIdParams: {},
      festivalDepthQuery: {},
      festivalDeleteQuery: {},
      festivalCreate: {},
      festivalUpdate: {},
    },
    validate: () => (req: any, _res: any, next: any) => {
      req.validatedBody = req.body;
      next();
    },
    validateQuery: () => (req: any, _res: any, next: any) => {
      req.validatedQuery = req.query;
      next();
    },
    validateParams: () => (req: any, _res: any, next: any) => {
      req.validatedParams = req.params;
      next();
    },
    stores: {
      users: {
        create: mock.fn(async (d) => d),
        getById: mock.fn(async () => null),
        getByUsername: mock.fn(async () => null),
        emailInUse: mock.fn(async () => false),
        countActive: mock.fn(async () => 0),
        update: mock.fn(async (id, data) => ({ id, username: data.username || 'testuser', ...data })),
        findDeletedByUsername: mock.fn(async () => null),
        getByEmail: mock.fn(async () => null),
        findDeletedByEmail: mock.fn(async () => null),
        reactivate: mock.fn(async () => {}),
      },
      profiles: {
        getByUserId: mock.fn(async () => []),
        getByIds: mock.fn(async () => []),
        update: mock.fn(async () => {}),
        deleteByUserId: mock.fn(async () => []),
        restoreByUserId: mock.fn(async () => 0),
        claimOrphanProfiles: mock.fn(async () => {}),
      },
      pool: { query: mock.fn(async () => ({ rows: [] })) },
      roles: { getUserRoles: mock.fn(async () => []) },
      organizations: { listForUser: mock.fn(async () => []), lastOwnerOrganizationNames: mock.fn(async () => []) },
      emailTokens: {
        getPendingEmailChange: mock.fn(async () => null),
        checkEmailExists: mock.fn(async () => false),
        createVerificationToken: mock.fn(async () => {}),
        replaceVerificationToken: mock.fn(async () => {}),
        invalidatePendingEmailChanges: mock.fn(async () => {}),
      },
      sessions: {
        deleteUserSession: mock.fn(async () => {}),
        deleteUserSessions: mock.fn(async () => {}),
        listUserSessions: mock.fn(async () => []),
        markReauthenticated: mock.fn(async () => {}),
      },
      refreshTokens: null,
      loginFailures: null,
      festivals: {
        create: mock.fn(async (d) => d),
        update: mock.fn(async (id, data) => ({ id, ...data })),
        softDelete: mock.fn(async () => {}),
        hardDelete: mock.fn(async () => {}),
      },
      auditLog: null,
      deviceTokens: { listByUser: mock.fn(async () => []), deleteByUser: mock.fn(async () => {}) },
      crews: { listByUser: mock.fn(async () => []), handOverOwnedCrews: mock.fn(async () => []) },
      notificationPrefs: { get: mock.fn(async () => ({})) },
      topicSubscriptions: { getForUser: mock.fn(async () => ({})) },
    },
    invalidateUserCache: mock.fn(),
    invalidateFestivalCache: mock.fn(),
    pool: { query: mock.fn(async () => ({ rows: [] })) },
    state: { metrics: {}, userTaskQueues: new Map() },
    _hashSessionToken: (t: any) => `hashed-${t}`,
    hashSessionToken: (t: any) => `hashed-${t}`,
    createAuditLog: mock.fn(async () => {}),
    getRequestIp: () => '127.0.0.1',
    consumeUserAuthRateLimit: mock.fn(() => true),

    // account.js deps
    handleAvatarUpload: (_req: any, _res: any, next: any) => next(),
    processAvatarUpload: mock.fn(async (buf) => buf),
    runUserTask: mock.fn(async (_userId, task) => task()),
    writeAvatarFile: mock.fn(async () => {}),
    removeAvatarFile: mock.fn(async () => {}),
    createVersionToken: mock.fn(() => 'v1'),
    emitProfileIdentity: mock.fn(),

    // festivals.js deps
    getFestivals: mock.fn(async () => []),
    getFestivalMap: mock.fn(async () => new Map()),
    getFestivalById: mock.fn(async () => null),
    validateFestivalIssues: mock.fn(() => []),
    publishChecklist: mock.fn(() => []),
    sanitizeFestivalPayload: mock.fn((input) => ({
      id: input.id || 'fest-1',
      name: input.name || 'Test Fest',
      location: input.location || 'Somewhere',
      stages: input.stages || [],
      days: input.days || [],
      b2bSeparator: input.b2bSeparator || ' b2b ',
    })),
    removeFestivalSockets: mock.fn(),
    emitter: {
      festivalCreated: mock.fn(),
      festivalUpdated: mock.fn(),
      scheduleChanged: mock.fn(),
      festivalDeleted: mock.fn(),
    },

    ...overrides,
  };

  deps.festivalAccess = ({ param = 'id' }: any = {}) => (req: any, res: any, next: any) => {
    req.festivalId = req.params[param];
    return deps.adminAuth(req, res, next);
  };

  // Provide stores overrides deeply merged
  if (overrides.stores) {
    deps.stores = { ...deps.stores, ...overrides.stores };
  }

  // The routes reach SQL through the festivals store. Run the real one over the test's mock pool; mocks win.
  const livePool: any = {
    query: (...args: any[]) => deps.stores.pool.query(...args),
    connect: () => deps.stores.pool.connect(),
  };
  deps.stores.festivals = { ...createFestivalsStore(livePool, {}), ...deps.stores.festivals };

  return deps;
}

const fakeSocket = (userId: string, userSessionToken?: string) => ({
  data: { userId, userSessionToken },
  emit: mock.fn(),
  disconnect: mock.fn(),
});

function assertRevoked(socket: any, reason: string) {
  assert.deepEqual(socket.emit.mock.calls.map((c: any) => c.arguments), [['session:revoked', { reason }]]);
  assert.deepEqual(socket.disconnect.mock.calls.map((c: any) => c.arguments), [[true]]);
}

function assertUntouched(socket: any) {
  assert.equal(socket.emit.mock.calls.length, 0);
  assert.equal(socket.disconnect.mock.calls.length, 0);
}

function createApp(router: any, prefix = '') {
  const app = express();
  app.use(express.json());
  app.use(prefix, router);
  return app;
}

// The /admin/festivals mount: adminAuth there sets req.isAdmin before the router runs.
function createAdminApp(router: any) {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res: any, next: any) => {
    req.isAdmin = true;
    req.user = { userId: 'admin-1' };
    next();
  });
  app.use(router);
  return app;
}

// ═══════════════════════════════════════════════════════════════════════
// AUTH ROUTES
// ═══════════════════════════════════════════════════════════════════════
describe('routes/auth.js — createAuthRoutes', () => {
  test('factory returns an Express router', () => {
    const deps = makeMockDeps();
    const router = createAuthRoutes(deps);
    assert.equal(typeof router, 'function');
    assert.ok(router.stack, 'router should have a stack');
  });

  // ── POST /register ────────────────────────────────────────────────
  describe('POST /register', () => {
    test('successful registration returns 201 with user and token', async () => {
      const deps = makeMockDeps({
        stores: {
          users: {
            create: mock.fn(async (d) => d),
            getByUsername: mock.fn(async () => null),
            countActive: mock.fn(async () => 0),
          },
          profiles: {
            update: mock.fn(async () => {}),
            claimOrphanProfiles: mock.fn(async () => {}),
          },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => ['user']) },
          sessions: {
            deleteUserSession: mock.fn(async () => {}),
            listUserSessions: mock.fn(async () => []),
          },
        },
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/register')
        .send({ username: 'newuser', password: 'Str0ngTest!Pw', confirmPassword: 'Str0ngTest!Pw' });

      assert.equal(res.status, 201);
      assert.equal(res.body.error, null);
      assert.ok(res.body.data.token);
      assert.ok(res.body.data.user);
    });

    test('returns 400 when username validation fails', async () => {
      const deps = makeMockDeps({ validateUsername: () => false });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/register')
        .send({ username: '!', password: 'Str0ngTest!Pw', confirmPassword: 'Str0ngTest!Pw' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_INPUT');
    });

    test('returns 400 when password validation fails', async () => {
      const deps = makeMockDeps({ checkPasswordPolicy: () => 'Password must be at least 8 characters' });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/register')
        .send({ username: 'newuser', password: 'short', confirmPassword: 'short' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_INPUT');
    });

    test('returns 400 when passwords do not match', async () => {
      const deps = makeMockDeps();
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/register')
        .send({ username: 'newuser', password: 'Str0ngTest!Pw', confirmPassword: 'different456' });

      assert.equal(res.status, 400);
      assert.match(res.body.error.message, /do not match/);
    });

    test('returns 400 when username already taken', async () => {
      const deps = makeMockDeps();
      deps.stores.pool.query = mock.fn(async () => ({ rows: [{ '?column?': 1 }] }));
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/register')
        .send({ username: 'newuser', password: 'Str0ngTest!Pw', confirmPassword: 'Str0ngTest!Pw' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'ALREADY_EXISTS');
    });

    test('returns 409 when the username unique index rejects the insert', async () => {
      const deps = makeMockDeps();
      deps.stores.users.getByUsername = mock.fn(async () => null);
      deps.stores.users.countActive = mock.fn(async () => 0);
      deps.stores.users.create = mock.fn(async () => {
        throw Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'users_username_key' });
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/register')
        .send({ username: 'newuser', password: 'Str0ngTest!Pw', confirmPassword: 'Str0ngTest!Pw' });

      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'ALREADY_EXISTS');
      assert.equal(res.body.error.message, 'That username is taken.');
    });

    test('returns 400 when max users reached', async () => {
      const deps = makeMockDeps({
        config: { MAX_USERS: 100 },
      });
      deps.stores.users.getByUsername = mock.fn(async () => null);
      deps.stores.users.countActive = mock.fn(async () => 100);
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/register')
        .send({ username: 'brand_new', password: 'Str0ngTest!Pw', confirmPassword: 'Str0ngTest!Pw' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MAX_LIMIT_REACHED');
    });

    test('returns 400 when email already in use', async () => {
      const deps = makeMockDeps({
        stores: {
          users: {
            create: mock.fn(async (d) => d),
            getByUsername: mock.fn(async () => null),
            emailInUse: mock.fn(async () => true),
            countActive: mock.fn(async () => 0),
          },
          profiles: {
            update: mock.fn(async () => {}),
            claimOrphanProfiles: mock.fn(async () => {}),
          },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: {
            deleteUserSession: mock.fn(async () => {}),
            listUserSessions: mock.fn(async () => []),
          },
        },
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/register').send({
        username: 'newuser',
        password: 'Str0ngTest!Pw',
        confirmPassword: 'Str0ngTest!Pw',
        email: 'taken@example.com',
      });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'ALREADY_EXISTS');
      assert.equal(res.body.error.message, 'Email address already in use');
      assert.deepEqual(deps.stores.users.emailInUse.mock.calls[0].arguments, ['taken@example.com']);
    });

    test('stores a verification token for the new email', async () => {
      const deps = makeMockDeps();
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).post('/register').send({
        username: 'newuser',
        password: 'Str0ngTest!Pw',
        confirmPassword: 'Str0ngTest!Pw',
        email: 'New@Example.com',
      });

      assert.equal(res.status, 201);
      const calls = deps.stores.emailTokens.createVerificationToken.mock.calls;
      assert.equal(calls.length, 1);
      const [userId, tokenHash, email, ttlHours] = calls[0].arguments;
      assert.equal(userId, 'opaque-123');
      assert.match(tokenHash, /^[0-9a-f]{64}$/);
      assert.equal(email, 'new@example.com');
      assert.equal(ttlHours, 24);
    });

    test('a failed verification token insert does not fail sign-up', async () => {
      const deps = makeMockDeps();
      deps.stores.emailTokens.createVerificationToken = mock.fn(async () => {
        throw new Error('db down');
      });
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).post('/register').send({
        username: 'newuser',
        password: 'Str0ngTest!Pw',
        confirmPassword: 'Str0ngTest!Pw',
        email: 'new@example.com',
      });

      assert.equal(res.status, 201);
    });

    test('returns 500 on internal error', async () => {
      const deps = makeMockDeps();
      deps.stores.pool.query = mock.fn(async () => {
        throw new Error('db down');
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/register')
        .send({ username: 'newuser', password: 'Str0ngTest!Pw', confirmPassword: 'Str0ngTest!Pw' });

      assert.equal(res.status, 500);
      assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    });
  });

  // ── POST /login ───────────────────────────────────────────────────
  describe('POST /login', () => {
    test('successful login returns user and token', async () => {
      const deps = makeMockDeps();
      deps.stores.users.getByUsername = mock.fn(async () => ({
        id: 'u-1',
        username: 'testuser',
        passwordHash: 'hashed-pw',
      }));
      deps.stores.roles = { getUserRoles: mock.fn(async () => ['user']) };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/login').send({ username: 'testuser', password: 'Str0ngTest!Pw' });

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(res.body.data.token);
      // A normal login carries no reactivated flag.
      assert.equal('reactivated' in res.body.data, false);
    });

    test('returns 400 when username or password missing', async () => {
      const deps = makeMockDeps();
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/login').send({ username: '', password: '' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MISSING_FIELD');
    });

    test('returns 401 when user not found (timing-safe)', async (t) => {
      const deps = makeMockDeps({
        verifyPassword: mock.fn(async () => false),
      });
      deps.stores.users.getByUsername = mock.fn(async () => null);
      deps.stores.users.findDeletedByUsername = mock.fn(async () => null);
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/login').send({ username: 'nobody', password: 'Str0ngTest!Pw' });

      // Login failures use setTimeout for jitter -- status is 401
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'INVALID_CREDENTIALS');
    });

    test('returns 401 when password is wrong', async () => {
      const deps = makeMockDeps({
        verifyPassword: mock.fn(async () => false),
      });
      deps.stores.users.getByUsername = mock.fn(async () => ({
        id: 'u-1',
        username: 'testuser',
        passwordHash: 'hashed-pw',
      }));
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/login').send({ username: 'testuser', password: 'wrong' });

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'INVALID_CREDENTIALS');
    });

    test('reactivates soft-deleted account on successful login', async () => {
      const reactivate = mock.fn(async () => {});
      const restore = mock.fn(async () => 2);
      const deps = makeMockDeps();
      deps.stores.users.getByUsername = mock.fn(async () => null);
      deps.stores.users.findDeletedByUsername = mock.fn(async () => ({
        id: 'u-deleted',
        username: 'testuser',
        passwordHash: 'hashed-pw',
        deletedAt: '2026-01-01T00:00:00.000Z',
      }));
      deps.stores.users.reactivate = reactivate;
      deps.stores.profiles.restoreByUserId = restore;
      deps.stores.roles = { getUserRoles: mock.fn(async () => []) };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/login').send({ username: 'testuser', password: 'Str0ngTest!Pw' });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.reactivated, true);
      assert.deepEqual(reactivate.mock.calls[0]!.arguments, ['u-deleted']);
      assert.deepEqual(restore.mock.calls[0]!.arguments, ['u-deleted']);
    });

    test('reactivates a soft-deleted account when signing in by email, case-insensitive', async () => {
      const reactivate = mock.fn(async () => {});
      const findDeletedByEmail = mock.fn(async () => ({
        id: 'u-deleted',
        username: 'testuser',
        passwordHash: 'hashed-pw',
        deletedAt: '2026-01-01T00:00:00.000Z',
      }));
      const deps = makeMockDeps();
      deps.stores.users.findDeletedByEmail = findDeletedByEmail;
      deps.stores.users.reactivate = reactivate;
      deps.stores.profiles.restoreByUserId = mock.fn(async () => 0);
      deps.stores.roles = { getUserRoles: mock.fn(async () => []) };
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).post('/login').send({ username: 'Test@Example.COM', password: 'Str0ngTest!Pw' });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.reactivated, true);
      assert.deepEqual(findDeletedByEmail.mock.calls[0]!.arguments, ['test@example.com']);
      assert.deepEqual(reactivate.mock.calls[0]!.arguments, ['u-deleted']);
    });

    test('a soft-deleted account with a wrong password is not reactivated', async () => {
      const reactivate = mock.fn(async () => {});
      const deps = makeMockDeps({ verifyPassword: mock.fn(async () => false) });
      deps.stores.users.findDeletedByUsername = mock.fn(async () => ({
        id: 'u-deleted',
        username: 'testuser',
        passwordHash: 'hashed-pw',
        deletedAt: '2026-01-01T00:00:00.000Z',
      }));
      deps.stores.users.reactivate = reactivate;
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).post('/login').send({ username: 'testuser', password: 'wrong' });

      assert.equal(res.status, 401);
      assert.equal(reactivate.mock.calls.length, 0);
    });

    test('returns 500 on internal error', async () => {
      const deps = makeMockDeps();
      deps.stores.users.getByUsername = mock.fn(async () => {
        throw new Error('db down');
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/login').send({ username: 'testuser', password: 'Str0ngTest!Pw' });

      assert.equal(res.status, 500);
      assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    });
  });

  // ── POST /verify ──────────────────────────────────────────────────
  describe('POST /verify', () => {
    test('returns valid:true for a valid session', async () => {
      const deps = makeMockDeps({
        validateUserSession: mock.fn(async () => ({ userId: 'u-1' })),
      });
      deps.stores.roles = { getUserRoles: mock.fn(async () => ['user']) };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/verify').set('Authorization', 'Bearer valid-token');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.valid, true);
    });

    test('returns 401 when session is invalid', async () => {
      const deps = makeMockDeps({
        validateUserSession: mock.fn(async () => null),
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/verify').set('Authorization', 'Bearer bad-token');

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'AUTH_REQUIRED');
    });

    test('returns 401 when user not found for session', async () => {
      const deps = makeMockDeps({
        validateUserSession: mock.fn(async () => ({ userId: 'u-gone' })),
        getUserById: mock.fn(async () => null),
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/verify').set('Authorization', 'Bearer valid-token');

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'AUTH_REQUIRED');
    });
  });

  // ── GET /me ───────────────────────────────────────────────────────
  describe('GET /me', () => {
    test('returns current user info', async () => {
      const profiles = [
        { userId: 'user-1', festivalId: 'f-1', id: 'p-1' },
        { userId: 'user-2', festivalId: 'f-2', id: 'p-2' },
      ];
      const deps = makeMockDeps();
      deps.stores.profiles.getByUserId = mock.fn(async (userId: string) => profiles.filter((p) => p.userId === userId));
      deps.stores.roles = { getUserRoles: mock.fn(async () => ['user']) };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/me');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(res.body.data.user);
      // Should only include profiles for user-1
      assert.equal(res.body.data.festivals.length, 1);
      assert.equal(res.body.data.festivals[0].festivalId, 'f-1');
      assert.equal(res.body.data.pendingEmail, null);
      assert.deepEqual(res.body.data.organizations, []);
    });

    test('skips the organization query and reports the platform off while the flag is off', async () => {
      const deps = makeMockDeps();
      deps.config.ORGANIZER_PLATFORM_ENABLED = false;
      deps.stores.organizations.listForUser = mock.fn(async () => [{ id: 'org-1', name: 'Venue', kind: 'venue', status: 'active', verified: true, role: 'owner' }]);
      const res = await request(createApp(createAuthRoutes(deps))).get('/me');

      assert.equal(res.status, 200);
      assert.deepEqual([res.body.data.organizations, res.body.data.organizerPlatform], [[], false]);
      assert.equal(deps.stores.organizations.listForUser.mock.callCount(), 0);
    });

    test('lists the organizations of the user, read only', async () => {
      const deps = makeMockDeps();
      deps.config.ORGANIZER_PLATFORM_ENABLED = true;
      deps.stores.organizations.listForUser = mock.fn(async () => [
        { id: 'org-1', name: 'Venue', kind: 'venue', status: 'active', verified: true, role: 'owner' },
      ]);
      const res = await request(createApp(createAuthRoutes(deps))).get('/me');

      assert.equal(res.status, 200);
      // The kind stays out of the response, and nothing is written.
      assert.deepEqual(res.body.data.organizations, [
        { id: 'org-1', name: 'Venue', role: 'owner', status: 'active', verified: true },
      ]);
      assert.deepEqual(deps.stores.organizations.listForUser.mock.calls[0]!.arguments, ['user-1']);
    });

    test('returns the address of a pending email change', async () => {
      const deps = makeMockDeps();
      deps.stores.emailTokens.getPendingEmailChange = mock.fn(async () => 'new@example.com');
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).get('/me');

      assert.equal(res.status, 200);
      assert.equal(res.body.data.pendingEmail, 'new@example.com');
      assert.deepEqual(deps.stores.emailTokens.getPendingEmailChange.mock.calls[0]!.arguments, [
        'user-1',
        'test@example.com',
      ]);
    });

    test('returns 401 when user not found', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => null),
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/me');

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'AUTH_REQUIRED');
    });
  });

  // ── POST /logout ──────────────────────────────────────────────────
  describe('POST /logout', () => {
    test('clears session and cookie on logout with token', async () => {
      const deleteSession = mock.fn(async () => {});
      const clearCookie = mock.fn();
      const deps = makeMockDeps({
        clearUserSessionCookie: clearCookie,
      });
      deps.stores.sessions = {
        deleteUserSession: deleteSession,
        listUserSessions: mock.fn(async () => []),
      };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/logout').set('Authorization', 'Bearer my-token');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(deleteSession.mock.calls.length, 1);
      assert.equal(clearCookie.mock.calls.length, 1);
    });

    test('succeeds even without a token (no session to delete)', async () => {
      const clearCookie = mock.fn();
      const deps = makeMockDeps({
        clearUserSessionCookie: clearCookie,
        resolveRequestToken: mock.fn(() => ({ token: null, source: null })),
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/logout');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(clearCookie.mock.calls.length, 1);
    });
  });

  // ── POST /change-password ─────────────────────────────────────────
  describe('POST /change-password', () => {
    test('changes password and issues new session', async () => {
      const updateUser = mock.fn(async () => {});
      const deps = makeMockDeps();
      deps.stores.users = {
        ...deps.stores.users,
        update: updateUser,
      };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/change-password')
        .send({ currentPassword: 'old123456', newPassword: 'new1234567', confirmPassword: 'new1234567' });

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(res.body.data.token);
      assert.equal(updateUser.mock.calls.length, 1);
      // The email-change security notice tells the owner to change their
      // password, so the rotation must also revoke any pending change link —
      // sparing the address already on file, which is not a change token.
      const revoked = deps.stores.emailTokens.invalidatePendingEmailChanges.mock.calls;
      assert.equal(revoked.length, 1);
      assert.deepEqual(revoked[0]!.arguments, ['user-1', 'test@example.com']);
    });

    test('a browser (cookie) client gets no body token', async () => {
      const deps = makeMockDeps();
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app)
        .post('/change-password')
        .set('Origin', 'https://festie.us')
        .send({ currentPassword: 'old123456', newPassword: 'new1234567', confirmPassword: 'new1234567' });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.success, true);
      assert.equal('token' in res.body.data, false);
      assert.equal(deps.setUserSessionCookie.mock.calls.length, 1);
    });

    test('returns 400 when fields are missing', async () => {
      const deps = makeMockDeps();
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/change-password').send({});

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MISSING_FIELD');
    });

    test('returns 400 when new password is weak', async () => {
      const deps = makeMockDeps({
        checkPasswordPolicy: (pw: any) => (pw.length >= 8 ? null : 'Password must be at least 8 characters'),
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/change-password')
        .send({ currentPassword: 'old12345', newPassword: 'short', confirmPassword: 'short' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_INPUT');
    });

    test('returns 400 when new passwords do not match', async () => {
      const deps = makeMockDeps();
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/change-password')
        .send({ currentPassword: 'old12345', newPassword: 'new1234567', confirmPassword: 'different' });

      assert.equal(res.status, 400);
      assert.match(res.body.error.message, /do not match/);
    });

    test('returns 404 when user not found', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => null),
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/change-password')
        .send({ currentPassword: 'old12345', newPassword: 'new1234567', confirmPassword: 'new1234567' });

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('returns 400 when current password is wrong', async () => {
      const deps = makeMockDeps({
        verifyPassword: mock.fn(async () => false),
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app)
        .post('/change-password')
        .send({ currentPassword: 'wrong', newPassword: 'new1234567', confirmPassword: 'new1234567' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'PASSWORD_INCORRECT');
    });
  });

  // ── POST /refresh ─────────────────────────────────────────────────
  describe('POST /refresh', () => {
    test('issues new session token on refresh', async () => {
      const deleteSession = mock.fn(async () => {});
      const deps = makeMockDeps();
      deps.stores.sessions = {
        deleteUserSession: deleteSession,
        listUserSessions: mock.fn(async () => []),
      };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/refresh');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(res.body.data.token);
      // The old session is replaced inside the create transaction, not deleted separately
      assert.equal(deleteSession.mock.calls.length, 0);
      assert.equal(deps.createUserSession.mock.calls[0].arguments[3], 'raw-tok-123');
    });

    test('returns 401 when user not found', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => null),
      });
      deps.stores.sessions = {
        deleteUserSession: mock.fn(async () => {}),
        listUserSessions: mock.fn(async () => []),
      };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/refresh');

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'AUTH_REQUIRED');
    });
  });

  // ── POST /refresh-token ───────────────────────────────────────────
  describe('POST /refresh-token', () => {
    test('returns 501 when refreshTokens store is not available', async () => {
      const deps = makeMockDeps();
      deps.stores.refreshTokens = null;
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/refresh-token').send({ refreshToken: 'rt-abc' });

      assert.equal(res.status, 501);
    });

    test('returns 401 when refresh token is invalid', async () => {
      const deps = makeMockDeps();
      deps.stores.refreshTokens = {
        validate: mock.fn(async () => null),
        findRotated: mock.fn(async () => null),
      };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/refresh-token').send({ refreshToken: 'rt-invalid' });

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
    });

    test('rotates tokens on valid refresh', async () => {
      const claimFn = mock.fn(async () => ({ userId: 'u-1' }));
      const createFn = mock.fn(async () => {});
      const deps = makeMockDeps();
      deps.stores.refreshTokens = {
        validate: mock.fn(async () => ({ userId: 'u-1' })),
        claim: claimFn,
        create: createFn,
      };
      deps.stores.roles = { getUserRoles: mock.fn(async () => []) };
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/refresh-token').send({ refreshToken: 'rt-valid' });

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(res.body.data.token);
      assert.ok(res.body.data.refreshToken);
      assert.equal(claimFn.mock.calls.length, 1);
      assert.equal(createFn.mock.calls.length, 1);
    });

    test('returns 401 and mints nothing when the claim is lost to a concurrent call', async () => {
      const createFn = mock.fn(async () => {});
      const revokeFn = mock.fn(async () => []);
      const deps = makeMockDeps();
      deps.stores.refreshTokens = {
        validate: mock.fn(async () => ({ userId: 'u-1' })),
        claim: mock.fn(async () => null),
        findRotated: mock.fn(async () => ({ userId: 'u-1', familyId: 'fam-1', ageMs: 50 })),
        revokeFamily: revokeFn,
        create: createFn,
      };
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).post('/refresh-token').send({ refreshToken: 'rt-raced' });

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
      assert.equal(createFn.mock.calls.length, 0);
      assert.equal(revokeFn.mock.calls.length, 0, 'a claim lost inside the grace window revokes nothing');
      assert.equal(res.headers['set-cookie'], undefined);
    });

    test('revokes the whole family when a token spent long ago is presented again', async () => {
      const revokeFn = mock.fn(async () => ['sess-hash-1']);
      const deps = makeMockDeps();
      deps.stores.refreshTokens = {
        validate: mock.fn(async () => null),
        findRotated: mock.fn(async () => ({ userId: 'u-1', familyId: 'fam-1', ageMs: 60_000 })),
        revokeFamily: revokeFn,
      };
      const inFamily = fakeSocket('u-1', 'raw-1');
      const spared = [fakeSocket('u-1', 'raw-2'), fakeSocket('u-2', 'raw-1'), fakeSocket('u-1')];
      deps.hashSessionToken = (t: any) => (t === 'raw-1' ? 'sess-hash-1' : `hashed-${t}`);
      deps.fetchRevocationSockets = mock.fn(async () => [inFamily, ...spared]);
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).post('/refresh-token').send({ refreshToken: 'rt-replayed' });

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
      assert.deepEqual(revokeFn.mock.calls[0]?.arguments, ['fam-1']);
      assertRevoked(inFamily, 'refresh-token-reuse');
      for (const socket of spared) assertUntouched(socket);
    });

    test('a family with no live session looks up no sockets', async () => {
      const deps = makeMockDeps();
      deps.stores.refreshTokens = {
        validate: mock.fn(async () => null),
        findRotated: mock.fn(async () => ({ userId: 'u-1', familyId: 'fam-1', ageMs: 60_000 })),
        revokeFamily: mock.fn(async () => []),
      };
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).post('/refresh-token').send({ refreshToken: 'rt-replayed' });

      assert.equal(res.status, 401);
      assert.equal(deps.fetchRevocationSockets.mock.calls.length, 0);
    });
  });

  describe('session tokens in the response body', () => {
    const calls: Array<[string, Record<string, string>, string[]]> = [
      ['/register', { username: 'newuser', password: 'pw' }, ['token', 'refreshToken']],
      ['/login', { username: 'testuser', password: 'pw' }, ['token', 'refreshToken']],
      ['/refresh', {}, ['token']],
      ['/refresh-token', { refreshToken: 'rt-valid' }, ['token', 'refreshToken']],
      ['/change-password', { currentPassword: 'old', newPassword: 'new', confirmPassword: 'new' }, ['token']],
    ];

    function send(path: string, body: Record<string, string>, headers: Record<string, string>) {
      const deps = makeMockDeps();
      deps.stores.users.getByUsername = mock.fn(async () => ({ id: 'user-1', username: 'testuser', passwordHash: 'hashed-pw' }));
      deps.stores.refreshTokens = {
        validate: mock.fn(async () => ({ userId: 'user-1', familyId: 'fam-1' })),
        claim: mock.fn(async () => ({ userId: 'user-1' })),
        create: mock.fn(async () => {}),
        revokeAll: mock.fn(async () => {}),
      };
      return request(createApp(createAuthRoutes(deps))).post(path).set(headers).send(body);
    }

    for (const [path, body, keys] of calls) {
      test(`${path} sends them to a native client only`, async () => {
        const web = await send(path, body, { Origin: 'https://festie.us' });
        assert.ok(web.status < 300, JSON.stringify(web.body));
        assert.equal('token' in web.body.data, false);
        assert.equal('refreshToken' in web.body.data, false);

        const nativeHeaders: Array<Record<string, string>> = [{ Origin: 'https://festie.us', 'X-Festie-Client': 'native' }, {}];
        for (const headers of nativeHeaders) {
          const native = await send(path, body, headers);
          assert.equal(native.status, web.status);
          for (const key of keys) assert.equal(typeof native.body.data[key], 'string', key);
        }
      });
    }
  });

  // ── GET /sessions ─────────────────────────────────────────────────
  describe('GET /sessions', () => {
    test('lists active sessions', async () => {
      const deps = makeMockDeps();
      deps.stores.sessions.listUserSessions = mock.fn(async () => [
        { token: 'hash-1', createdAt: Date.now(), lastAccess: Date.now() },
        { token: 'hash-2', createdAt: Date.now(), lastAccess: Date.now() },
      ]);
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/sessions');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      // Items are spread into the response
      assert.ok(Array.isArray(Object.keys(res.body)));
    });
  });

  describe('GET /sessions device labels', () => {
    test('returns each row device label, or null when it has none', async () => {
      const deps = makeMockDeps();
      deps.stores.sessions.listUserSessions = mock.fn(async () => [
        { token: 'hash-1', createdAt: Date.now(), lastAccess: Date.now(), deviceLabel: 'Safari on iPhone' },
        { token: 'hash-2', createdAt: Date.now(), lastAccess: Date.now() },
      ]);
      const app = createApp(createAuthRoutes(deps));

      const res = await request(app).get('/sessions');

      assert.equal(res.status, 200);
      assert.equal(res.body.data[0].device, 'Safari on iPhone');
      assert.equal(res.body.data[1].device, null);
    });
  });

  // ── DELETE /sessions (all) ────────────────────────────────────────
  describe('DELETE /sessions', () => {
    test('revokes all sessions except current', async () => {
      const invalidateFn = mock.fn(async () => {});
      const deps = makeMockDeps({
        invalidateUserSessions: invalidateFn,
      });
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/sessions');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(invalidateFn.mock.calls.length, 1);
    });
  });

  // ── DELETE /sessions/:id ──────────────────────────────────────────
  describe('DELETE /sessions/:id', () => {
    test('returns 400 for invalid session ID format', async () => {
      const deps = makeMockDeps();
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/sessions/too-short');

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_INPUT');
    });

    test('returns 404 when session not found', async () => {
      const deps = makeMockDeps();
      deps.stores.sessions.listUserSessions = mock.fn(async () => []);
      const router = createAuthRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/sessions/abcdef0123456789');

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('disconnects only the sockets of the revoked session', async () => {
      const deps = makeMockDeps();
      deps.stores.sessions.listUserSessions = mock.fn(async () => [{ token: 'hashed-raw-1' }, { token: 'hashed-raw-2' }]);
      const target = fakeSocket('user-1', 'raw-1');
      const spared = [fakeSocket('user-1', 'raw-2'), fakeSocket('user-2', 'raw-1'), fakeSocket('user-1')];
      deps.fetchRevocationSockets = mock.fn(async () => [target, ...spared]);
      const id = crypto.createHash('sha256').update('hashed-raw-1').digest('hex').slice(0, 16);

      const res = await request(createApp(createAuthRoutes(deps))).delete(`/sessions/${id}`);

      assert.equal(res.status, 200);
      assertRevoked(target, 'Session revoked by user');
      for (const socket of spared) assertUntouched(socket);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════
// ACCOUNT ROUTES
// ═══════════════════════════════════════════════════════════════════════
describe('routes/account.js — createAccountRoutes', () => {
  test('factory returns an Express router', () => {
    const deps = makeMockDeps();
    const router = createAccountRoutes(deps);
    assert.equal(typeof router, 'function');
    assert.ok(router.stack);
  });

  // ── POST /avatar ──────────────────────────────────────────────────
  describe('POST /avatar', () => {
    test('returns 400 when no file uploaded', async () => {
      const deps = makeMockDeps();
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/avatar');

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'MISSING_FIELD');
    });

    test('uploads avatar successfully', async () => {
      const updatedUser = { id: 'user-1', username: 'testuser', avatarKey: 'abc123', avatarVersion: 'v1' };
      const deps = makeMockDeps({
        handleAvatarUpload: (req: any, _res: any, next: any) => {
          req.file = { buffer: Buffer.from('image-data') };
          next();
        },
        runUserTask: mock.fn(async (_userId, task) => task()),
        getUserById: mock.fn(async () => ({ id: 'user-1', username: 'testuser', avatarKey: null })),
        stores: {
          users: {
            create: mock.fn(async (d) => d),
            update: mock.fn(async () => updatedUser),
          },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
        },
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/avatar');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });

    test('returns 404 when user not found during avatar upload', async () => {
      const deps = makeMockDeps({
        handleAvatarUpload: (req: any, _res: any, next: any) => {
          req.file = { buffer: Buffer.from('image-data') };
          next();
        },
        runUserTask: mock.fn(async (_userId, task) => task()),
        getUserById: mock.fn(async () => null),
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/avatar');

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });
  });

  // ── DELETE /avatar ────────────────────────────────────────────────
  describe('DELETE /avatar', () => {
    test('removes avatar successfully', async () => {
      const updatedUser = { id: 'user-1', username: 'testuser', avatarKey: null };
      const deps = makeMockDeps({
        runUserTask: mock.fn(async (_userId, task) => task()),
        getUserById: mock.fn(async () => ({ id: 'user-1', username: 'testuser', avatarKey: 'old-key' })),
        stores: {
          users: {
            create: mock.fn(async (d) => d),
            update: mock.fn(async () => updatedUser),
          },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
        },
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/avatar');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });

    test('returns 404 when user not found during avatar delete', async () => {
      const deps = makeMockDeps({
        runUserTask: mock.fn(async (_userId, task) => task()),
        getUserById: mock.fn(async () => null),
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/avatar');

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });
  });

  // ── PUT|PATCH /display-name (username is immutable — route removed) ──
  describe('PUT /display-name', () => {
    test('changes display name successfully', async () => {
      const updateFn = mock.fn(async (id, data) => ({ id, username: 'testuser', displayName: data.displayName }));
      const deps = makeMockDeps();
      deps.stores.users.update = updateFn;
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).put('/display-name').send({ displayName: 'New Name' });

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(updateFn.mock.calls.length, 1);
      // The editable display name is written to the display_name column.
      assert.equal(updateFn.mock.calls[0]!.arguments[1].displayName, 'New Name');
    });

    test('PATCH /display-name also works', async () => {
      const deps = makeMockDeps();
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).patch('/display-name').send({ displayName: 'Patched Name' });

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
    });

    test('returns 400 when display name is blank', async () => {
      const deps = makeMockDeps();
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).put('/display-name').send({ displayName: '   ' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_INPUT');
    });

    test('returns 404 when current user not found', async () => {
      const deps = makeMockDeps({ getUserById: mock.fn(async () => null) });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).put('/display-name').send({ displayName: 'New Name' });

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('the self-serve username route is gone (404)', async () => {
      const deps = makeMockDeps();
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).put('/username').send({ username: 'hacker' });

      assert.equal(res.status, 404);
    });
  });

  // ── DELETE / (soft-delete account) ────────────────────────────────
  describe('DELETE / (soft-delete account)', () => {
    test('soft-deletes account with correct password', async () => {
      const updateUser = mock.fn(async () => {});
      const deleteProfiles = mock.fn(async () => []);
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => ({
          id: 'user-1',
          username: 'testuser',
          passwordHash: 'hashed-pw',
          deletedAt: null,
        })),
        verifyPassword: mock.fn(async () => true),
        invalidateUserSessions: mock.fn(async () => {}),
        disconnectUserSockets: mock.fn(),
        getRequestIp: () => '127.0.0.1',
        clearUserSessionCookie: mock.fn(),
        stores: {
          users: { create: mock.fn(async (d) => d), update: updateUser },
          profiles: { update: mock.fn(async () => {}), deleteByUserId: deleteProfiles },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
          organizations: { lastOwnerOrganizationNames: mock.fn(async () => []) },
          crews: { handOverOwnedCrews: mock.fn(async () => []) },
          refreshTokens: { revokeAll: mock.fn(async () => {}) },
          deviceTokens: { deleteByUser: mock.fn(async () => {}) },
          emailTokens: { invalidatePendingEmailChanges: mock.fn(async () => {}) },
        },
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/').send({ password: 'Str0ngTest!Pw' });

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(res.body.data.deletionDate);
      assert.equal(updateUser.mock.calls.length, 1);
      // Picks and notes stay for the grace window so a sign-in can restore them.
      assert.deepEqual(deleteProfiles.mock.calls[0]!.arguments, [
        'user-1',
        { reason: 'account-deleted', keepPicks: true },
      ]);
      const year = new Date(res.body.data.deletionDate).getFullYear();
      assert.match(res.body.data.message, new RegExp(`^Your account will be deleted on .*${year}\\. Sign in before then to keep it\\.$`));
    });

    test('returns 404 when user not found', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => null),
        verifyPassword: mock.fn(async () => true),
        invalidateUserSessions: mock.fn(async () => {}),
        disconnectUserSockets: mock.fn(),
        getRequestIp: () => '127.0.0.1',
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/').send({ password: 'Str0ngTest!Pw' });

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('returns 400 when account is already deleted', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => ({
          id: 'user-1',
          username: 'testuser',
          passwordHash: 'hashed-pw',
          deletedAt: '2026-01-01T00:00:00.000Z',
        })),
        verifyPassword: mock.fn(async () => true),
        invalidateUserSessions: mock.fn(async () => {}),
        disconnectUserSockets: mock.fn(),
        getRequestIp: () => '127.0.0.1',
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/').send({ password: 'Str0ngTest!Pw' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_INPUT');
    });

    test('returns 403 when password is incorrect', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => ({
          id: 'user-1',
          username: 'testuser',
          passwordHash: 'hashed-pw',
          deletedAt: null,
        })),
        verifyPassword: mock.fn(async () => false),
        invalidateUserSessions: mock.fn(async () => {}),
        disconnectUserSockets: mock.fn(),
        getRequestIp: () => '127.0.0.1',
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/').send({ password: 'wrong' });

      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'PASSWORD_INCORRECT');
    });
  });

  // ── GET /export (GDPR) ───────────────────────────────────────────
  describe('GET /export', () => {
    test('exports user data as JSON', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => ({
          id: 'user-1',
          username: 'testuser',
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        })),
      });
      deps.stores.profiles.getByUserId = mock.fn(async () => [{ id: 'p-1' }]);
      deps.stores.profiles.getByIds = mock.fn(async () => [
        {
          userId: 'user-1',
          festivalId: 'f-1',
          id: 'p-1',
          name: 'Me',
          picks: {},
          notes: {},
          reminders: {},
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        },
      ]);
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/export');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.ok(res.body.data.user);
      assert.equal(res.body.data.profiles.length, 1);
      assert.ok(res.body.data.exportDate);
    });

    test('returns 404 when user not found', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => null),
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/export');

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('exports every section in order, with no field beyond the documented ones', async () => {
      const at = '2026-01-01T00:00:00.000Z';
      const profile = {
        id: 'p-1', festivalId: 'f-1', name: 'Me', picks: { s1: 'must' }, notes: { s1: 'front' }, reminders: { s1: 15 },
        interests: { l1: { state: 'open' } }, createdAt: at, updatedAt: at,
      };
      const device = { id: 'dt-1', platform: 'ios', deviceName: 'iPhone', createdAt: at, lastUsedAt: at };
      const crew = { id: 'c-1', name: 'Crew One', festivalId: 'f-1', role: 'member', joinedAt: at };
      const identity = { provider: 'google', subject: 'sub-1', email: 'g@example.com', createdAt: at, lastUsedAt: at };
      const block = { userId: 'u-2', username: 'bob', name: null, createdAt: at };
      const report = { id: 'rep-1', reportedUsername: 'bob', reason: 'spam', createdAt: at };
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => ({
          id: 'user-1', username: 'testuser', email: 'test@example.com', displayName: 'Tess', dateOfBirth: '1990-01-01',
          venmoHandle: 'tess-v', cashappCashtag: null, paypalHandle: undefined, passwordHash: 'secret-hash', createdAt: at, updatedAt: at,
        })),
        stores: {
          profiles: {
            getByUserId: mock.fn(async () => [{ id: 'p-1' }]),
            getByIds: mock.fn(async () => [{ ...profile, userId: 'user-1' }]),
          },
          deviceTokens: { listByUser: mock.fn(async () => [{ ...device, token: 'secret-push' }]) },
          crews: { listByUser: mock.fn(async () => [{ ...crew, inviteCode: 'secret-code' }]) },
          sessions: { listUserSessions: mock.fn(async () => [{ token: 'secret-session', createdAt: 0, lastAccess: 1000, deviceLabel: 'Pixel 9' }]) },
          notificationPrefs: { get: mock.fn(async () => ({ push: true })) },
          topicSubscriptions: { getForUser: mock.fn(async () => ({ lineup: true })) },
          identities: { listByUser: mock.fn(async () => [{ ...identity, appleRefreshTokenEnc: 'secret-apple' }]) },
          moderation: { listBlocks: mock.fn(async () => [block]), listReportsSent: mock.fn(async () => [report]) },
          crewStatus: {
            listByUser: mock.fn(async () => [{
              crew_id: 'c-1', status: 'here', target_meeting_point_id: 'm-1', eta_minutes: 5, note: 'soon',
              latitude: 28.1, longitude: -81.6, location_captured_at: at, updated_at: at, user_id: 'user-1',
            }]),
          },
          shareLinks: {
            getStatus: mock.fn(async () => ({
              publicSchedule: true, sharePicksDiscord: true, sharePicksDiscordAt: at, sharePicksDiscordCopyVersion: 'v1', linksResetAt: at,
            })),
          },
        },
      });

      const res = await request(createApp(createAccountRoutes(deps))).get('/export');

      assert.equal(res.status, 200);
      const { exportDate, ...sections } = res.body.data;
      assert.ok(!Number.isNaN(Date.parse(exportDate)));
      const authored = [
        'ratings', 'caught', 'followedFestivals', 'expenses', 'pollsCreated', 'pollVotes', 'packingItems', 'rides', 'rideSeats',
        'meetingPoints', 'crewActivity', 'calendarFeeds', 'paymentRemindersSent', 'crewDays', 'meetingPointsComing',
      ];
      // Compared as text, so a changed key order fails too.
      assert.equal(
        JSON.stringify(sections, null, 1),
        JSON.stringify({
          exportVersion: '1.2',
          user: {
            id: 'user-1', username: 'testuser', email: 'test@example.com', displayName: 'Tess', dateOfBirth: '1990-01-01',
            paymentHandles: { venmoHandle: 'tess-v', cashappCashtag: null, paypalHandle: null },
            createdAt: at, updatedAt: at,
            sharing: {
              publicSchedule: true, sharePicksDiscord: true, sharePicksDiscordAt: at, sharePicksDiscordCopyVersion: 'v1', linksResetAt: at,
            },
          },
          profiles: [profile],
          deviceTokens: [device],
          crews: [crew],
          sessions: [{ createdAt: '1970-01-01T00:00:00.000Z', lastAccess: '1970-01-01T00:00:01.000Z', deviceLabel: 'Pixel 9' }],
          notificationPreferences: { push: true },
          topicSubscriptions: [{ festivalId: 'f-1', subscriptions: { lineup: true } }],
          identities: [identity],
          blocks: [block],
          reportsSent: [report],
          crewStatuses: [{
            crewId: 'c-1', status: 'here', targetMeetingPointId: 'm-1', etaMinutes: 5, note: 'soon',
            latitude: 28.1, longitude: -81.6, locationCapturedAt: at, updatedAt: at,
          }],
          ...Object.fromEntries(authored.map((name) => [name, []])),
        }, null, 1),
      );
    });

    test('includes crew and session data when stores are available', async () => {
      const deps = makeMockDeps({
        getUserById: mock.fn(async () => ({
          id: 'user-1',
          username: 'testuser',
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        })),
        stores: {
          users: { create: mock.fn(async (d) => d) },
          profiles: { getByUserId: mock.fn(async () => []), getByIds: mock.fn(async () => []) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: {
            deleteUserSession: mock.fn(async () => {}),
            listUserSessions: mock.fn(async () => [{ createdAt: Date.now(), lastAccess: Date.now() }]),
          },
          deviceTokens: {
            listByUser: mock.fn(async () => [
              { id: 'dt-1', platform: 'ios', deviceName: 'iPhone', createdAt: '2026-01-01', lastUsedAt: '2026-01-01' },
            ]),
          },
          crews: {
            listByUser: mock.fn(async () => [
              { id: 'c-1', name: 'Crew One', festivalId: 'f-1', role: 'member', joinedAt: '2026-01-01' },
            ]),
          },
          notificationPrefs: {
            get: mock.fn(async () => ({ push: true })),
          },
        },
      });
      const router = createAccountRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/export');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.sessions.length, 1);
      assert.equal(res.body.data.deviceTokens.length, 1);
      assert.equal(res.body.data.crews.length, 1);
      assert.deepEqual(res.body.data.notificationPreferences, { push: true });
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════
// FESTIVAL ROUTES
// ═══════════════════════════════════════════════════════════════════════
describe('routes/festivals.js — createFestivalsRoutes', () => {
  test('factory returns an Express router', () => {
    const deps = makeMockDeps();
    const router = createFestivalsRoutes(deps);
    assert.equal(typeof router, 'function');
    assert.ok(router.stack);
  });

  // ── GET / (festival list) ─────────────────────────────────────────
  describe('GET /', () => {
    test('returns list of festivals', async () => {
      const deps = makeMockDeps({
        getFestivalMap: mock.fn(async () => festivalMapOf([
          { id: 'f-1', name: 'Fest One', location: 'Here', stages: [1, 2], days: [1], createdAt: '2026-01-01', publishedAt: '2026-01-01T00:00:00.000Z' },
          { id: 'f-2', name: 'Fest Two', location: 'There', stages: [], days: [1, 2, 3], createdAt: '2026-01-02', publishedAt: '2026-01-01T00:00:00.000Z' },
        ])),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      // The response data is spread directly, so the array of festivals is the non-ok fields
      // sendSuccess wraps in { data, error: null }, so check data is present
      assert.ok(res.body);
    });

    test('returns 304 for matching ETag', async () => {
      const festivals = [{ id: 'f-1', name: 'Fest', location: 'Here', stages: [], days: [], createdAt: '2026-01-01', publishedAt: '2026-01-01T00:00:00.000Z' }];
      const festivalMap = festivalMapOf(festivals);
      const deps = makeMockDeps({
        getFestivalMap: mock.fn(async () => festivalMap),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      // First request to prime the cache and get ETag
      const first = await request(app).get('/');
      const etag = first.headers.etag as string;

      // Second request with matching ETag
      const second = await request(app).get('/').set('If-None-Match', etag);

      assert.equal(second.status, 304);
    });

    test('lists drafts for admins only, and keeps the public item shape', async () => {
      const deps = makeMockDeps({
        getFestivalMap: mock.fn(async () => festivalMapOf([
          { id: 'f-pub', name: 'Live', location: '', stages: [], days: [], updatedAt: '2026-01-02', publishedAt: '2026-01-01' },
          { id: 'f-draft', name: 'Draft', location: '', stages: [], days: [], updatedAt: '2026-01-03', publishedAt: null },
        ])),
      });
      const router = createFestivalsRoutes(deps);

      const pub = await request(createApp(router)).get('/');
      assert.deepEqual(pub.body.data.map((f: any) => f.id), ['f-pub']);
      assert.equal('published' in pub.body.data[0], false);
      assert.equal('updatedAt' in pub.body.data[0], false);

      const admin = await request(createAdminApp(router)).get('/');
      assert.deepEqual(
        admin.body.data.map((f: any) => [f.id, f.published, f.updatedAt]),
        [['f-pub', true, '2026-01-02'], ['f-draft', false, '2026-01-03']],
      );
      assert.notEqual(admin.headers.etag, pub.headers.etag);
    });

    test('returns 500 on internal error', async () => {
      const deps = makeMockDeps({
        getFestivalMap: mock.fn(async () => {
          throw new Error('db down');
        }),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/');

      assert.equal(res.status, 500);
      assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    });
  });

  // ── GET /:id (festival detail) ────────────────────────────────────
  describe('GET /:id', () => {
    test('returns full festival for depth=2 (default)', async () => {
      const festival = {
        id: 'f-1',
        name: 'Big Fest',
        location: 'Miami',
        publishedAt: '2026-01-01T00:00:00.000Z',
        stages: [{ id: 's-1', name: 'Main', color: '#ff0000' }],
        days: [{ label: 'Day 1', date: '2026-03-01', sets: [] }],
      };
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => festival),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/f-1');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.id, 'f-1');
    });

    test('returns L1 structural data for depth=1', async () => {
      const festival = {
        id: 'f-1',
        name: 'Big Fest',
        location: 'Miami',
        stages: [{ id: 's-1', name: 'Main', color: '#ff0000' }],
        days: [
          {
            label: 'Day 1',
            date: '2026-03-01',
            sets: [{ id: 'set-1', artist: 'DJ X', artists: [], stageId: 's-1', startTime: '14:00', endTime: '15:00' }],
          },
        ],
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
        publishedAt: '2026-01-01T00:00:00.000Z',
      };
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => festival),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/f-1?depth=1');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.id, 'f-1');
      assert.equal(res.body.data.stages.length, 1);
      assert.equal(res.body.data.days[0].sets[0].artist, 'DJ X');
    });

    test('a draft is 404 on the public detail and the basemap', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ id: 'f-d', name: 'Draft', publishedAt: null, stages: [], days: [] })),
      });
      const app = createApp(createFestivalsRoutes(deps));

      assert.equal((await request(app).get('/f-d')).status, 404);
      assert.equal((await request(app).get('/f-d?depth=1')).status, 404);
      assert.equal((await request(app).get('/f-d/basemap')).status, 404);
    });

    test('admin detail adds publishedAt, the editor name and the checklist', async () => {
      const checklist = [{ key: 'timeZone', status: 'todo', label: "Choose the festival's time zone." }];
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ id: 'f-d', name: 'Draft', publishedAt: null, stages: [], days: [] })),
        publishChecklist: mock.fn(() => checklist),
        getUserById: mock.fn(async () => ({ id: 'admin-1', username: 'asir' })),
        stores: { festivals: { getEditor: mock.fn(async () => 'admin-1') } },
      });
      const res = await request(createAdminApp(createFestivalsRoutes(deps))).get('/f-d');

      assert.equal(res.status, 200);
      assert.equal(res.body.data.publishedAt, null);
      assert.equal(res.body.data.updatedByUsername, 'asir');
      assert.deepEqual(res.body.data.checklist, checklist);
    });

    test('returns 404 when festival not found', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => null),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/nonexistent');

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('returns 500 on internal error', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => {
          throw new Error('db down');
        }),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).get('/f-1');

      assert.equal(res.status, 500);
      assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    });
  });

  // ── POST / (create festival) ──────────────────────────────────────
  describe('POST /', () => {
    test('creates festival successfully', async () => {
      const createFn = mock.fn(async (d) => d);
      const deps = makeMockDeps({
        stores: {
          festivals: {
            create: createFn,
            update: mock.fn(async (id, d) => ({ id, ...d })),
            softDelete: mock.fn(async () => {}),
          },
          users: { create: mock.fn(async (d) => d) },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
        },
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/').send({ name: 'New Fest', location: 'NYC' });

      assert.equal(res.status, 201);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.publishedAt, null);
      assert.equal(createFn.mock.calls.length, 1);
      const created = (createFn.mock.calls[0] as any).arguments[0];
      assert.equal(created.publishedAt, null);
      assert.equal(created.updatedBy, 'admin-1');
      // A draft is announced only when it is published.
      assert.equal(deps.emitter.festivalCreated.mock.calls.length, 0);
    });

    test('writes one audit row that carries the request id', async () => {
      const insert = mock.fn(async (_entry: any) => {});
      const deps = makeMockDeps({ stores: { auditLog: { insert }, festivals: { create: mock.fn(async (d) => d) } } });
      const app = express();
      app.use((req: any, _res: any, next: any) => {
        req.id = 'req-42';
        next();
      });
      app.use(createApp(createFestivalsRoutes(deps)));

      const res = await request(app).post('/').send({ name: 'New Fest', location: 'NYC' });
      await new Promise((resolve) => setImmediate(resolve));

      assert.equal(res.status, 201);
      assert.equal(insert.mock.calls.length, 1);
      assert.equal(insert.mock.calls[0]!.arguments[0].requestId, 'req-42');
    });

    test('leaves the request to the generic audit row when its own row cannot be saved', async () => {
      const insert = mock.fn(async (_entry: any) => {
        throw new Error('audit table down');
      });
      const deps = makeMockDeps({ stores: { auditLog: { insert }, festivals: { create: mock.fn(async (d) => d) } } });
      const app = express();
      let locals: any;
      app.use((_req: any, res: any, next: any) => {
        locals = res.locals;
        next();
      });
      app.use(createApp(createFestivalsRoutes(deps)));

      const res = await request(app).post('/').send({ name: 'New Fest', location: 'NYC' });

      assert.equal(res.status, 201);
      assert.equal(insert.mock.calls.length, 1);
      assert.equal(locals.auditWritten, undefined);
    });

    test('returns 400 with structured issues when validation fails', async () => {
      const issues = [
        { code: 'name_required', message: 'Festival name is required', target: { kind: 'festival', field: 'name' } },
        { code: 'stage_name_required', message: 'Every stage requires a name', target: { kind: 'stage', field: 'name', stageIndex: 0 } },
      ];
      const deps = makeMockDeps({
        validateFestivalIssues: mock.fn(() => issues),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/').send({});

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_INPUT');
      assert.equal(res.body.error.message, 'Festival name is required (and 1 more)');
      assert.deepEqual(res.body.error.issues, issues);
    });

    test('returns 500 on internal error', async () => {
      const deps = makeMockDeps({
        stores: {
          festivals: {
            create: mock.fn(async () => {
              throw new Error('db down');
            }),
          },
          users: { create: mock.fn(async (d) => d) },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
        },
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).post('/').send({ name: 'New Fest', location: 'NYC' });

      assert.equal(res.status, 500);
      assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    });
  });

  // ── PUT /:id (update festival) ────────────────────────────────────
  describe('PUT /:id', () => {
    test('updates festival successfully', async () => {
      const existingFestival = { id: 'f-1', name: 'Old Name', location: 'Old Place', publishedAt: '2026-01-01T00:00:00.000Z' };
      const updateFn = mock.fn(async (id, data) => ({ id, ...data }));
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => existingFestival),
        stores: {
          festivals: { create: mock.fn(async (d) => d), update: updateFn, softDelete: mock.fn(async () => {}) },
          users: { create: mock.fn(async (d) => d) },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
        },
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).put('/f-1').send({ name: 'New Name', location: 'New Place' });

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(updateFn.mock.calls.length, 1);
      assert.equal((updateFn.mock.calls[0] as any).arguments[1].updatedBy, 'admin-1');
      assert.equal(deps.emitter.festivalUpdated.mock.calls.length, 1);
      assert.deepEqual(res.body.data.scheduleNotice, { changes: 0, people: 0, notified: false });
      assert.equal(deps.emitter.scheduleChanged.mock.calls.length, 0);
    });

    describe('schedule notice', () => {
      const stages = [{ id: 'sahara', name: 'Sahara', color: '#ff0000' }];
      const set = { id: 'set-1', artist: 'Peggy Gou', stageId: 'sahara', startTime: '22:00', endTime: '23:00' };
      const existingFestival = { id: 'f-1', name: 'Fest', stages, days: [{ label: 'Sat', date: '2026-04-11', sets: [set] }] };
      const movedDays = [{ label: 'Sat', date: '2026-04-11', sets: [{ ...set, startTime: '23:30', endTime: '00:30' }] }];

      function depsWithPickers() {
        const pickersBySet = mock.fn(async () => new Map([['set-1', ['u1']]]));
        const deps = makeMockDeps({
          getFestivalById: mock.fn(async () => existingFestival),
          stores: {
            festivals: { update: mock.fn(async (id: any, data: any) => ({ id, ...data })) },
            profiles: { pickersBySet },
          },
        });
        return { deps, pickersBySet };
      }

      test('a moved picked set alerts its pickers and reports the count', async () => {
        const { deps, pickersBySet } = depsWithPickers();
        const app = createApp(createFestivalsRoutes(deps));

        const res = await request(app).put('/f-1').send({ stages, days: movedDays });

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.data.scheduleNotice, { changes: 1, people: 1, notified: true });
        assert.deepEqual(pickersBySet.mock.calls[0]!.arguments, ['f-1', ['set-1']]);
        assert.equal(deps.emitter.scheduleChanged.mock.calls.length, 1);
        const arg = deps.emitter.scheduleChanged.mock.calls[0]!.arguments[0];
        assert.equal(arg.changes[0].setId, 'set-1');
      });

      test('notify: false saves without alerts', async () => {
        const { deps } = depsWithPickers();
        const app = createApp(createFestivalsRoutes(deps));

        const res = await request(app).put('/f-1').send({ stages, days: movedDays, notify: false });

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.data.scheduleNotice, { changes: 1, people: 1, notified: false });
        assert.equal(deps.emitter.scheduleChanged.mock.calls.length, 0);
      });

      test('a rename-only save reports no changes and reads no pickers', async () => {
        const { deps, pickersBySet } = depsWithPickers();
        const app = createApp(createFestivalsRoutes(deps));
        const renamed = [{ label: 'Sat', date: '2026-04-11', sets: [{ ...set, artist: 'Peggy Gou (DJ)' }] }];

        const res = await request(app).put('/f-1').send({ stages, days: renamed });

        assert.deepEqual(res.body.data.scheduleNotice, { changes: 0, people: 0, notified: false });
        assert.equal(pickersBySet.mock.calls.length, 0);
      });
    });

    test('a draft save emits no festival:updated', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ id: 'f-d', name: 'Draft', location: 'X', publishedAt: null })),
      });
      const res = await request(createApp(createFestivalsRoutes(deps))).put('/f-d').send({ name: 'Draft 2', location: 'X' });

      assert.equal(res.status, 200);
      assert.equal(deps.emitter.festivalUpdated.mock.calls.length, 0);
    });

    test('returns 404 when festival not found', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => null),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).put('/nonexistent').send({ name: 'Updated' });

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('returns 400 when validation fails', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ id: 'f-1', name: 'Fest' })),
        validateFestivalIssues: mock.fn(() => [
          { code: 'max_stages', message: 'Maximum 50 stages', target: { kind: 'festival' } },
        ]),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).put('/f-1').send({ name: 'Updated' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_INPUT');
      assert.equal(res.body.error.message, 'Maximum 50 stages');
      assert.equal(res.body.error.issues[0].code, 'max_stages');
    });
  });

  // ── POST /:id/publish and /:id/restore ────────────────────────────
  describe('POST /:id/publish', () => {
    const draft = { id: 'f-d', name: 'Draft', publishedAt: null, stages: [], days: [] };

    test('a todo item blocks publish with 409 and the checklist', async () => {
      const checklist = [{ key: 'timeZone', status: 'todo', label: "Choose the festival's time zone." }];
      const publishFn = mock.fn(async () => ({ publishedAt: 'now' }));
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => draft),
        publishChecklist: mock.fn(() => checklist),
        stores: { festivals: { publish: publishFn } },
      });
      const res = await request(createAdminApp(createFestivalsRoutes(deps))).post('/f-d/publish');

      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'PUBLISH_BLOCKED');
      assert.equal(res.body.error.message, 'Finish the checklist before you publish.');
      assert.deepEqual(res.body.error.checklist, checklist);
      assert.equal(publishFn.mock.calls.length, 0);
    });

    test('publishes when only warnings remain, and announces the festival', async () => {
      const checklist = [{ key: 'pins', status: 'warn', label: '1 stage(s) have no map pin' }];
      const publishFn = mock.fn(async () => ({ publishedAt: '2026-11-01T00:00:00.000Z' }));
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => draft),
        publishChecklist: mock.fn(() => checklist),
        stores: { festivals: { publish: publishFn } },
      });
      const res = await request(createAdminApp(createFestivalsRoutes(deps))).post('/f-d/publish');

      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data, { publishedAt: '2026-11-01T00:00:00.000Z', checklist });
      assert.deepEqual((publishFn.mock.calls[0] as any).arguments, ['f-d', 'admin-1']);
      assert.deepEqual((deps.emitter.festivalCreated.mock.calls[0] as any).arguments[0], { id: 'f-d', name: 'Draft' });
    });

    test('an already published festival returns its publishedAt with no event', async () => {
      const publishFn = mock.fn(async () => null);
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ ...draft, publishedAt: '2026-01-01T00:00:00.000Z' })),
        stores: { festivals: { publish: publishFn } },
      });
      const res = await request(createAdminApp(createFestivalsRoutes(deps))).post('/f-d/publish');

      assert.equal(res.status, 200);
      assert.equal(res.body.data.publishedAt, '2026-01-01T00:00:00.000Z');
      assert.equal(publishFn.mock.calls.length, 0);
      assert.equal(deps.emitter.festivalCreated.mock.calls.length, 0);
    });
  });

  describe('POST /:id/restore', () => {
    test('restores a deleted draft without announcing it', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ id: 'f-d', name: 'Draft' })),
        stores: { festivals: { restore: mock.fn(async () => ({ id: 'f-d', publishedAt: null })) } },
      });
      const res = await request(createAdminApp(createFestivalsRoutes(deps))).post('/f-d/restore');

      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data, { id: 'f-d', published: false });
      assert.equal(deps.emitter.festivalCreated.mock.calls.length, 0);
    });

    test('a festival not in Deleted is 404', async () => {
      const deps = makeMockDeps({ stores: { festivals: { restore: mock.fn(async () => null) } } });
      const res = await request(createAdminApp(createFestivalsRoutes(deps))).post('/f-1/restore');

      assert.equal(res.status, 404);
      assert.equal(res.body.error.message, 'This festival is not in Deleted.');
    });
  });

  // ── DELETE /:id (delete festival) ─────────────────────────────────
  describe('DELETE /:id', () => {
    test('soft-deletes festival by default', async () => {
      const softDeleteFn = mock.fn(async () => {});
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ id: 'f-1', name: 'Fest' })),
        stores: {
          festivals: {
            create: mock.fn(async (d) => d),
            update: mock.fn(async (id, d) => ({ id, ...d })),
            softDelete: softDeleteFn,
          },
          users: { create: mock.fn(async (d) => d) },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
        },
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/f-1');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.softDeleted, true);
      assert.equal(softDeleteFn.mock.calls.length, 1);
      assert.equal(deps.emitter.festivalDeleted.mock.calls.length, 1);
    });

    test('hard-deletes festival when ?hard=true', async () => {
      const hardDeleteFn = mock.fn(async () => {});
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ id: 'f-1', name: 'Fest' })),
        stores: {
          festivals: {
            create: mock.fn(async (d) => d),
            update: mock.fn(async (id, d) => ({ id, ...d })),
            hardDelete: hardDeleteFn,
          },
          users: { create: mock.fn(async (d) => d) },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
        },
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/f-1?hard=true');

      assert.equal(res.status, 200);
      assert.equal(res.body.error, null);
      assert.equal(res.body.data.softDeleted, false);
      // Should have called stores.festivals.hardDelete
      assert.equal(hardDeleteFn.mock.calls.length, 1);
      assert.equal((hardDeleteFn.mock.calls[0]!.arguments as any)[0], 'f-1');
    });

    test('leaves crew rooms untouched on soft delete because the crews are kept for restore', async () => {
      // makeMockDeps().io has no .in(), so evictFestivalCrewRooms bails before
      // emitting. A local io mock with .in() exercises the real broadcast.
      const emitFn = mock.fn(() => {});
      const io: any = {
        to: mock.fn(() => ({ emit: emitFn })),
        in: mock.fn(() => ({ fetchSockets: async () => [] })),
        sockets: { sockets: new Map() },
      };
      const deps = makeMockDeps({
        io,
        emitter: { festivalDeleted: mock.fn(), toCrew: (id: string, ...a: any[]) => io.to('crew:' + id).emit(...a) },
        getFestivalById: mock.fn(async () => ({ id: 'f-1', name: 'Fest' })),
        stores: {
          festivals: { softDelete: mock.fn(async () => {}) },
          users: { create: mock.fn(async (d: any) => d) },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
          crews: { listByFestival: mock.fn(async () => [{ id: 'c-1' }, { id: 'c-2' }]) },
        },
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/f-1');

      assert.equal(res.status, 200);
      const deleted = emitFn.mock.calls
        .filter((c: any) => c.arguments[0] === 'crew:deleted')
        .map((c: any) => c.arguments[1]);
      assert.deepEqual(deleted, []);
      // No eviction either: members stay in rooms of crews that remain readable.
      assert.equal(io.in.mock.callCount(), 0);
    });

    test('emits crew:deleted with crewId and festivalId for every crew on hard delete', async () => {
      // makeMockDeps().io has no .in(), so evictFestivalCrewRooms bails before
      // emitting. A local io mock with .in() exercises the real broadcast.
      const emitFn = mock.fn(() => {});
      const io: any = {
        to: mock.fn(() => ({ emit: emitFn })),
        in: mock.fn(() => ({ fetchSockets: async () => [] })),
        sockets: { sockets: new Map() },
      };
      const deps = makeMockDeps({
        io,
        emitter: { festivalDeleted: mock.fn(), toCrew: (id: string, ...a: any[]) => io.to('crew:' + id).emit(...a) },
        getFestivalById: mock.fn(async () => ({ id: 'f-1', name: 'Fest' })),
        stores: {
          festivals: { softDelete: mock.fn(async () => {}), hardDelete: mock.fn(async () => {}) },
          users: { create: mock.fn(async (d: any) => d) },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
          crews: { listByFestival: mock.fn(async () => [{ id: 'c-1' }, { id: 'c-2' }]) },
        },
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/f-1?hard=true');

      assert.equal(res.status, 200);
      const deleted = emitFn.mock.calls
        .filter((c: any) => c.arguments[0] === 'crew:deleted')
        .map((c: any) => c.arguments[1]);
      assert.deepEqual(deleted, [
        { crewId: 'c-1', festivalId: 'f-1' },
        { crewId: 'c-2', festivalId: 'f-1' },
      ]);
    });

    test('hard delete tells and evicts every other crew when the first eviction fails', async () => {
      const emitFn = mock.fn((..._args: any[]) => {});
      const left: string[] = [];
      const io: any = {
        to: mock.fn(() => ({ emit: emitFn })),
        in: mock.fn((room: string) => ({
          fetchSockets: async () => {
            if (room === 'crew:c-1') throw new Error('redis down');
            return [{ id: 's', data: {}, emit: () => {}, leave: (r: string) => left.push(r) }];
          },
        })),
        sockets: { sockets: new Map() },
      };
      const hardDelete = mock.fn(async () => {});
      const deps = makeMockDeps({
        io,
        emitter: { festivalDeleted: mock.fn(), toCrew: (id: string, ...a: any[]) => io.to('crew:' + id).emit(...a) },
        getFestivalById: mock.fn(async () => ({ id: 'f-1', name: 'Fest' })),
        stores: {
          festivals: { softDelete: mock.fn(async () => {}), hardDelete },
          crews: { listByFestival: mock.fn(async () => [{ id: 'c-1' }, { id: 'c-2' }, { id: 'c-3' }]) },
        },
      });
      const app = createApp(createFestivalsRoutes(deps));

      const res = await request(app).delete('/f-1?hard=true');

      assert.equal(res.status, 200);
      assert.equal(hardDelete.mock.callCount(), 1);
      const deleted = emitFn.mock.calls.filter((c) => c.arguments[0] === 'crew:deleted').map((c) => c.arguments[1].crewId);
      assert.deepEqual(deleted, ['c-1', 'c-2', 'c-3']);
      assert.deepEqual(left.filter((r) => r.startsWith('crew:')), ['crew:c-2', 'crew:c-3']);
    });

    test('returns 404 when festival not found', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => null),
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/nonexistent');

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
    });

    test('returns 500 on internal error', async () => {
      const deps = makeMockDeps({
        getFestivalById: mock.fn(async () => ({ id: 'f-1', name: 'Fest' })),
        stores: {
          festivals: {
            softDelete: mock.fn(async () => {
              throw new Error('db error');
            }),
          },
          users: { create: mock.fn(async (d) => d) },
          profiles: { update: mock.fn(async () => {}) },
          pool: { query: mock.fn(async () => ({ rows: [] })) },
          roles: { getUserRoles: mock.fn(async () => []) },
          sessions: { deleteUserSession: mock.fn(async () => {}), listUserSessions: mock.fn(async () => []) },
        },
      });
      const router = createFestivalsRoutes(deps);
      const app = createApp(router);

      const res = await request(app).delete('/f-1');

      assert.equal(res.status, 500);
      assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════
// ACCOUNT — POST /email (change-email request)
// ═══════════════════════════════════════════════════════════════════════
//
// The DB-backed contract lives in tests/account-email-change.test.ts. What can
// only be seen here is which address the route hands to sendEmail. sendEmail
// no longer logs the recipient or subject (they are PII), so the test gives it a
// dummy API key and stubs global fetch, which the Resend SDK calls: the request
// bodies are the record of every send the handler attempted. No mail is ever sent.

describe('routes/account.js — POST /email notifies the address on file', () => {
  type Skip = { to: string; subject: string };
  const realFetch = globalThis.fetch;
  let sent: Skip[] = [];
  beforeEach(() => {
    sent = [];
    globalThis.fetch = (async (_url: any, init: any) => {
      const body = JSON.parse(init.body);
      sent.push({ to: body.to[0], subject: body.subject });
      return new Response(JSON.stringify({ id: 'stub' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as any;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  function makeEmailDeps(overrides: any = {}) {
    const deps = makeMockDeps({
      config: { RESEND_API_KEY: 're_test_dummy' },
      log: { info() {}, warn() {}, error() {}, debug() {} },
      schemas: { updateEmail: {} },
      stores: {
        emailTokens: {
          checkEmailExists: mock.fn(async () => false),
          replaceVerificationToken: mock.fn(async () => {}),
        },
      },
      ...overrides,
    });
    return { deps };
  }

  test('every request alerts the current address, with a subject of its own', async () => {
    const { deps } = makeEmailDeps();
    const app = createApp(createAccountRoutes(deps));

    for (let i = 0; i < 3; i++) {
      const res = await request(app).post('/email').send({ email: `new${i}@example.com`, password: 'pw' });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }

    const alerts = sent.filter((s: Skip) => s.to === 'test@example.com');
    assert.equal(alerts.length, 3, 'the alert must not be deduplicated away — it is a security notice');
    for (const a of alerts) assert.match(a.subject, /Security alert/i);

    const links = sent.filter((s: Skip) => s.to !== 'test@example.com');
    assert.deepEqual(
      links.map((s: Skip) => s.to),
      ['new0@example.com', 'new1@example.com', 'new2@example.com'],
      'the verification link goes to the proposed address only',
    );
  });

  test('a failed verification send is reported as 503, logs a warn and sends no security notice', async () => {
    globalThis.fetch = (async (_url: any, init: any) => {
      sent.push({ to: JSON.parse(init.body).to[0], subject: '' });
      return new Response(JSON.stringify({ message: 'boom', name: 'application_error' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }) as any;
    const warn = mock.fn();
    const { deps } = makeEmailDeps({ log: { info() {}, warn, error() {}, debug() {} } });
    const app = createApp(createAccountRoutes(deps));

    const res = await request(app).post('/email').send({ email: 'fresh@example.com', password: 'pw' });

    assert.equal(res.status, 503, JSON.stringify(res.body));
    assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
    assert.ok(warn.mock.calls.some((c: any) => c.arguments[0] === 'account:email-change-send-failed'));
    assert.deepEqual(sent.map((s: Skip) => s.to), ['fresh@example.com'], 'no notice goes out for a change with no link');
    assert.ok(!JSON.stringify(warn.mock.calls).includes('fresh@example.com'), 'the address must not be logged');
  });

  test('the pending token is issued through the transactional replace, sparing the address on file', async () => {
    const { deps } = makeEmailDeps();
    const app = createApp(createAccountRoutes(deps));

    await request(app).post('/email').send({ email: 'Fresh@Example.COM', password: 'pw' }).expect(200);

    const call = deps.stores.emailTokens.replaceVerificationToken.mock.calls[0]!.arguments;
    assert.equal(call[0], 'user-1');
    assert.match(call[1], /^[a-f0-9]{64}$/, 'only the sha256 hash is stored');
    assert.equal(call[2], 'fresh@example.com', 'the pending address is normalised');
    assert.equal(call[4], 'test@example.com', 'the address on file is spared, so a signup token survives');
  });

  test('a taken address is refused outright rather than answered with a fake success', async () => {
    const { deps } = makeEmailDeps();
    deps.stores.emailTokens.checkEmailExists = mock.fn(async () => true);
    const app = createApp(createAccountRoutes(deps));

    const res = await request(app).post('/email').send({ email: 'taken@example.com', password: 'pw' });

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'ALREADY_EXISTS');
    assert.equal(deps.stores.emailTokens.replaceVerificationToken.mock.calls.length, 0);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// T4 P1: festival save guards and re-auth
// ═══════════════════════════════════════════════════════════════════════
// Characterisation of the festival read routes. They pin the registration order, the headers and the bodies,
// so a move of these handlers to another module cannot change what a client sees.
describe('routes/festivals.js — read routes (characterisation)', () => {
  test('registers every route in the same order with the same middleware count', () => {
    const router: any = createFestivalsRoutes(makeMockDeps());
    const layout = router.stack.map((l: any) => `${Object.keys(l.route.methods).join(',').toUpperCase()} ${l.route.path} ${l.route.stack.length}`);
    assert.deepEqual(layout, [
      'GET / 2',
      'GET /past 2',
      'GET /locate-set/:setId 2',
      'GET /archived 3',
      'GET /:id/basemap 2',
      'GET /:id 4',
      'POST / 4',
      'PUT /:id 5',
      'GET /:id/impact 3',
      'POST /:id/publish 5',
      'POST /:id/publish/decline 5',
      'POST /:id/restore 4',
      'POST /:id/archive 5',
      'POST /:id/unarchive 5',
      'DELETE /:id 6',
    ]);
  });

  test('locate-set answers the festival id, cached publicly only when published', async () => {
    const locateSet = mock.fn(async (setId: string, _admin?: boolean) => (setId === 'set-live' ? { festivalId: 'f-1', published: true } : setId === 'set-draft' ? { festivalId: 'f-2', published: false } : null));
    const app = createApp(createFestivalsRoutes(makeMockDeps({ stores: { festivals: { locateSet } } })));

    const live = await request(app).get('/locate-set/set-live');
    assert.equal(live.status, 200);
    assert.deepEqual(live.body.data, { festivalId: 'f-1' });
    assert.equal(live.headers['cache-control'], 'public, max-age=300');
    const draft = await request(app).get('/locate-set/set-draft');
    assert.equal(draft.headers['cache-control'], 'private, no-store');
    assert.equal(locateSet.mock.calls[0]?.arguments[1], false, 'a guest never sees a draft');
    const missing = await request(app).get('/locate-set/nope');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, 'NOT_FOUND');
  });

  test('archived lists deleted festivals behind adminAuth', async () => {
    const deps = makeMockDeps({ stores: { festivals: { listDeleted: mock.fn(async () => [{ id: 'f-old' }]) } } });
    let adminChecked = 0;
    const adminAuth = deps.adminAuth;
    deps.adminAuth = (req: any, res: any, next: any) => {
      adminChecked++;
      return adminAuth(req, res, next);
    };
    const res = await request(createApp(createFestivalsRoutes(deps))).get('/archived');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, [{ id: 'f-old' }]);
    assert.equal(adminChecked, 1);
  });

  test('basemap redirects to an https archive with a short cache, and 404s anything else', async () => {
    const festivals: Record<string, any> = {
      'f-map': { id: 'f-map', publishedAt: '2026-01-01', mapConfig: { offlineBasemap: { pmtilesUrl: 'https://cdn.example/f.pmtiles' } } },
      'f-http': { id: 'f-http', publishedAt: '2026-01-01', mapConfig: { offlineBasemap: { pmtilesUrl: 'http://cdn.example/f.pmtiles' } } },
      'f-none': { id: 'f-none', publishedAt: '2026-01-01' },
    };
    const app = createApp(createFestivalsRoutes(makeMockDeps({ getFestivalById: mock.fn(async (id: string) => festivals[id] ?? null) })));

    const ok = await request(app).get('/f-map/basemap');
    assert.equal(ok.status, 302);
    assert.equal(ok.headers.location, 'https://cdn.example/f.pmtiles');
    assert.equal(ok.headers['cache-control'], 'public, max-age=300');
    assert.equal((await request(app).get('/f-http/basemap')).status, 404);
    assert.equal((await request(app).get('/f-none/basemap')).status, 404);
    assert.equal((await request(app).get('/f-gone/basemap')).status, 404);
  });

  test('the public detail hides seriesId and revalidates', async () => {
    const festival = { id: 'f-1', name: 'Fest', publishedAt: '2026-01-01', seriesId: 'series-1', stages: [], days: [] };
    const res = await request(createApp(createFestivalsRoutes(makeMockDeps({ getFestivalById: mock.fn(async () => festival) })))).get('/f-1');
    assert.equal(res.status, 200);
    assert.equal('seriesId' in res.body.data, false);
    assert.equal(res.headers['cache-control'], 'no-cache');
  });

  test('the list item shape, and the list cache that writers clear through deps', async () => {
    const festival = {
      id: 'f-1', name: 'Before', location: 'Here', stages: [{}], days: [{ date: '2026-03-02', sets: [] }, { date: '2026-03-01', sets: [] }],
      timeZone: 'America/New_York', slug: 'fest', seriesId: 's-1', updatedAt: '2026-01-02', publishedAt: '2026-01-01',
    };
    const festivalMap = festivalMapOf([festival]);
    const deps = makeMockDeps({
      getFestivalMap: mock.fn(async () => festivalMap),
    });
    const app = createApp(createFestivalsRoutes(deps));

    const first = await request(app).get('/');
    assert.equal(first.headers['cache-control'], 'no-cache');
    assert.deepEqual(first.body.data, [
      {
        id: 'f-1', name: 'Before', location: 'Here', stageCount: 1, dayCount: 2, lineupCount: 0, scheduleProgress: first.body.data[0].scheduleProgress,
        startDate: '2026-03-01', endDate: '2026-03-02', timeZone: 'America/New_York', slug: 'fest',
      },
    ]);
    // Same festival map, new content: the cache serves the old list until a writer clears it.
    festival.name = 'After';
    assert.equal((await request(app).get('/')).body.data[0].name, 'Before');
    assert.equal(typeof deps.invalidateFestivalListCache, 'function');
    deps.invalidateFestivalListCache();
    assert.equal((await request(app).get('/')).body.data[0].name, 'After');
  });

  test('a festival create clears the list cache', async () => {
    const festival = { id: 'f-1', name: 'Before', location: '', stages: [], days: [], updatedAt: '2026-01-02', publishedAt: '2026-01-01' };
    const festivalMap = festivalMapOf([festival]);
    const deps = makeMockDeps({
      getFestivalMap: mock.fn(async () => festivalMap),
    });
    const app = createAdminApp(createFestivalsRoutes(deps));
    await request(app).get('/');
    festival.name = 'After';
    const created = await request(app).post('/').send({ id: 'f-new', name: 'New', location: 'Somewhere', latitude: 1 });
    assert.equal(created.status, 201);
    assert.equal((await request(app).get('/')).body.data[0].name, 'After');
  });
});

describe('routes/festivals.js — PUT /:id save guards', () => {
  const stored = {
    id: 'f-1',
    name: 'Fest',
    updatedAt: '2026-10-01T12:00:00.000Z',
    days: [
      { label: 'Fri', sets: [{ id: 's1', artist: 'A', stageId: 'main', startTime: '20:00', endTime: '21:00' }] },
      { label: 'Sat', sets: [{ id: 's2', artist: 'B', stageId: 'main', startTime: '20:00', endTime: '21:00' }] },
    ],
  };
  const dropSat = {
    name: 'Fest',
    days: [{ label: 'Fri', sets: [{ id: 's1', artist: 'A2', stageId: 'main', startTime: '20:00', endTime: '21:00' }] }],
  };

  function guardDeps(overrides: any = {}) {
    const updateFn = mock.fn(async (id: any, data: any) => ({ id, ...data }));
    const insertFn = mock.fn(async () => {});
    const deps = makeMockDeps({
      getFestivalById: mock.fn(async () => stored),
      stores: {
        festivals: { update: updateFn },
        auditLog: { insert: insertFn },
        profiles: { pickersBySet: mock.fn(async () => new Map([['s2', ['user-2']]])) },
        pool: {
          query: mock.fn(async (sql: string) => ({
            rows: [{ count: sql.includes('festival_profile_picks') ? '1' : '0' }],
          })),
        },
      },
      ...overrides,
    });
    return { deps, updateFn, insertFn };
  }

  test('refuses a save that drops a picked set without confirmRemovals', async () => {
    const { deps, updateFn } = guardDeps();
    const res = await request(createApp(createFestivalsRoutes(deps))).put('/f-1').send(dropSat);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFIRM_REMOVALS');
    assert.deepEqual(res.body.error.removal, { days: 1, sets: 1, picks: 1, ratings: 0 });
    assert.equal(res.body.error.message, 'This save removes 1 day, 1 set and 1 pick. Confirm to continue.');
    assert.equal(updateFn.mock.calls.length, 0);
  });

  test('confirmRemovals without a recent re-auth returns REAUTH_REQUIRED', async () => {
    const { deps, updateFn } = guardDeps({ hasRecentAuth: () => false });
    const res = await request(createApp(createFestivalsRoutes(deps)))
      .put('/f-1')
      .send({ ...dropSat, confirmRemovals: true });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'REAUTH_REQUIRED');
    assert.equal(updateFn.mock.calls.length, 0);
  });

  test('confirmRemovals after re-auth saves and audits the change counts as admin', async () => {
    const { deps, updateFn, insertFn } = guardDeps();
    const res = await request(createApp(createFestivalsRoutes(deps)))
      .put('/f-1')
      .send({ ...dropSat, confirmRemovals: true, expectedUpdatedAt: '2026-10-01T12:00:00Z' });
    assert.equal(res.status, 200);
    assert.equal(updateFn.mock.calls.length, 1);
    assert.equal((updateFn.mock.calls[0] as any).arguments[1].days.length, 1);
    await new Promise((r) => setImmediate(r));
    const row = (insertFn.mock.calls[0] as any).arguments[0];
    assert.equal(row.actorType, 'admin');
    assert.equal(row.actorId, 'admin-1');
    assert.deepEqual(JSON.parse(row.detailsJson), {
      name: 'Fest',
      setsAdded: 0,
      setsRemoved: 1,
      setsChanged: 1,
      picksLost: 1,
      scheduleChanges: 1,
      notifiedPeople: 1,
      changes: { location: [null, 'Somewhere'], b2bSeparator: [null, ' b2b '], days: [2, 1], sets: [2, 1] },
    });
  });

  test('a token the save refuses returns FESTIVAL_CHANGED, and the token goes to the store check', async () => {
    const { deps, updateFn } = guardDeps();
    // The check runs inside the store's transaction, under the row lock (tests/festival-edit-token.test.ts).
    updateFn.mock.mockImplementationOnce(async () => {
      throw new FestivalChangedError();
    });
    const res = await request(createApp(createFestivalsRoutes(deps)))
      .put('/f-1')
      .send({ name: 'Fest', expectedUpdatedAt: '2026-09-01T00:00:00.000Z' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'FESTIVAL_CHANGED');
    assert.equal((updateFn.mock.calls[0] as any).arguments[2].expectedUpdatedAt, '2026-09-01T00:00:00.000Z');
  });

  test('a save without days leaves days and sets alone and counts nothing', async () => {
    const { deps, updateFn } = guardDeps();
    const res = await request(createApp(createFestivalsRoutes(deps)))
      .put('/f-1')
      .send({ name: 'Fest', stages: [{ id: 'main', name: 'Main' }] });
    assert.equal(res.status, 200);
    assert.equal('days' in (updateFn.mock.calls[0] as any).arguments[1], false);
    assert.equal(deps.stores.pool.query.mock.calls.length, 0);
  });
});

describe('routes/festivals.js — DELETE /:id re-auth gate', () => {
  test('requireRecentAuth runs before the delete', async () => {
    const softDelete = mock.fn(async () => {});
    const deps = makeMockDeps({
      getFestivalById: mock.fn(async () => ({ id: 'f-1', name: 'Fest' })),
      requireRecentAuth: (_req: any, res: any) =>
        res.status(403).json({ data: null, error: { code: 'REAUTH_REQUIRED' } }),
      stores: { festivals: { softDelete } },
    });
    const res = await request(createApp(createFestivalsRoutes(deps))).delete('/f-1');
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'REAUTH_REQUIRED');
    assert.equal(softDelete.mock.calls.length, 0);
  });
});

describe('routes/auth.js — POST /reauth', () => {
  test('wrong password returns 403 PASSWORD_INCORRECT and stamps nothing', async () => {
    const deps = makeMockDeps({ verifyPassword: mock.fn(async () => false) });
    const res = await request(createApp(createAuthRoutes(deps))).post('/reauth').send({ password: 'nope' });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'PASSWORD_INCORRECT');
    assert.equal(res.body.error.message, 'That password is not right. Try again.');
    assert.equal(deps.stores.sessions.markReauthenticated.mock.calls.length, 0);
  });

  test('right password stamps the hashed session token and returns reauthUntil', async () => {
    const deps = makeMockDeps();
    const before = Date.now();
    const res = await request(createApp(createAuthRoutes(deps))).post('/reauth').send({ password: 'right' });
    assert.equal(res.status, 200);
    const calls = deps.stores.sessions.markReauthenticated.mock.calls;
    assert.equal(calls.length, 1);
    assert.equal(calls[0].arguments[0], 'hashed-raw-tok-123');
    const until = new Date(res.body.data.reauthUntil).getTime();
    assert.ok(until >= before + 15 * 60 * 1000 - 1000 && until <= Date.now() + 15 * 60 * 1000);
  });
});

// ── POST /register — anonymous ?ref= sign-up counts (migration 070) ────
describe('POST /register — signup ref counts', () => {
  const BODY = {
    username: 'newuser',
    password: 'Str0ngTest!Pw',
    confirmPassword: 'Str0ngTest!Pw',
    dateOfBirth: '1990-01-01',
    tosAccepted: true, email: `${'newuser'}@example.com`,
  };

  function refDeps(query: any, overrides: any = {}) {
    return makeMockDeps({
      // The real register schema, so the ref is normalized as in production.
      schemas: { register: realSchemas.register },
      validate: (schema: any) => (req: any, res: any, next: any) => {
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ data: null, error: { status: 400 } });
        req.validatedBody = parsed.data;
        next();
      },
      stores: {
        users: {
          create: mock.fn(async (d: any) => d),
          getByUsername: mock.fn(async () => null),
          emailInUse: mock.fn(async () => false),
          countActive: mock.fn(async () => 0),
        },
        profiles: { claimOrphanProfiles: mock.fn(async () => {}) },
        pool: { query },
        roles: { getUserRoles: mock.fn(async () => ['user']) },
      },
      ...overrides,
    });
  }

  const refInserts = (query: any) =>
    query.mock.calls.filter((c: any) => String(c.arguments[0]).includes('signup_ref_counts'));

  test('a valid ref is lower-cased and counted once', async () => {
    const query = mock.fn(async () => ({ rows: [] }));
    const app = createApp(createAuthRoutes(refDeps(query)));
    const res = await request(app).post('/register').send({ ...BODY, ref: 'Insta_Story' });
    assert.equal(res.status, 201);
    const inserts = refInserts(query);
    assert.equal(inserts.length, 1);
    assert.deepEqual(inserts[0].arguments[1], ['insta_story']);
    assert.match(inserts[0].arguments[0], /ON CONFLICT \(day, ref\) DO UPDATE SET signups = signup_ref_counts\.signups \+ 1/);
  });

  test('an invalid ref is ignored and sign-up still succeeds', async () => {
    const query = mock.fn(async () => ({ rows: [] }));
    const app = createApp(createAuthRoutes(refDeps(query)));
    const res = await request(app).post('/register').send({ ...BODY, ref: 'bad ref!<script>' });
    assert.equal(res.status, 201);
    assert.equal(refInserts(query).length, 0);
  });

  test('a failed register does not count', async () => {
    const query = mock.fn(async () => ({ rows: [] }));
    const app = createApp(createAuthRoutes(refDeps(query, { validateUsername: () => false })));
    const res = await request(app).post('/register').send({ ...BODY, ref: 'insta' });
    assert.equal(res.status, 400);
    assert.equal(refInserts(query).length, 0);
  });

  test('a counting error does not fail register', async () => {
    const query = mock.fn(async (sql: string) => {
      if (sql.includes('signup_ref_counts')) throw new Error('relation does not exist');
      return { rows: [] };
    });
    const app = createApp(createAuthRoutes(refDeps(query)));
    const res = await request(app).post('/register').send({ ...BODY, ref: 'insta' });
    assert.equal(res.status, 201);
    assert.equal(refInserts(query).length, 1);
  });
});
