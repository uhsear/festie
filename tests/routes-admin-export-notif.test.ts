import assert from 'node:assert/strict';
import { describe, test, mock, beforeEach } from 'node:test';
import express from 'express';
import path from 'path';
import { Pool } from 'pg';
import request from 'supertest';
import { fileURLToPath } from 'url';
import createFestivalsStore from '../lib/db/stores/festivals.js';
import createNotificationsStore from '../lib/db/stores/notifications.js';
import { createAnalyticsStore } from '../lib/db/stores/analytics.js';
import createUsersStore from '../lib/db/stores/users.js';
import { schemas, validate } from '../lib/schemas.js';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── Shared mock factory ──────────────────────────────────────────────
function makeDeps(overrides: any = {}) {
  const deps: any = {
    express,
    config: {
      NODE_ENV: 'test',
      PUBLIC_ORIGIN: 'http://localhost:3000',
      ADMIN_USERNAME: 'admin',
      ADMIN_WRITE_RATE_LIMIT_MAX: 100,
      CLUSTER_SIZE: 1,
      RESET_TOKEN_TTL: 3600000,
      SPOTIFY_CLIENT_ID: '',
      SPOTIFY_CLIENT_SECRET: '',
      PUBLIC_DIR: __dirname,
      EXPORT_TIMEOUT_MS: 10000,
      MAX_CONCURRENT_EXPORTS: 4,
      MAX_CREW_IN_EXPORT: 20,
      EXPORT_COOLDOWN_MS: 0,
    },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    sendSuccess: (res: any, data: any, meta: any) => {
      const body: any = { data, error: null };
      if (meta) body.meta = meta;
      return res.json(body);
    },
    sendError: (res: any, status: any, msg: any, code: any) =>
      res.status(status).json({ data: null, error: { message: msg, status, code: code || 'ERROR' } }),
    ErrorCodes: {
      INVALID_INPUT: 'INVALID_INPUT',
      NOT_FOUND: 'NOT_FOUND',
      UNAUTHORIZED: 'UNAUTHORIZED',
      SERVER_ERROR: 'SERVER_ERROR',
      INTERNAL_ERROR: 'INTERNAL_ERROR',
      FORBIDDEN: 'FORBIDDEN',
      RATE_LIMITED: 'RATE_LIMITED',
      MISSING_FIELD: 'MISSING_FIELD',
      SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
      LAST_ORG_OWNER: 'LAST_ORG_OWNER',
    },
    userAuth:(req: any, res: any, next: any) => {
      req.userId = 'user-1';
      req.user = { userId: 'user-1' };
      next();
    },
    adminAuth: (req: any, res: any, next: any) => {
      req.userId = 'admin-1';
      req.isAdmin = true;
      next();
    },
    rateLimit: () => (req: any, res: any, next: any) => next(),
    validate: (schema?: any) => (req: any, res: any, next: any) => {
      req.validatedBody = schema?.safeParse ? schema.safeParse(req.body).data : req.body;
      next();
    },
    validateQuery: () => (req: any, res: any, next: any) => {
      req.validatedQuery = req.query;
      next();
    },
    validateParams: (schema?: any) => (req: any, res: any, next: any) => {
      const result = schema?.safeParse ? schema.safeParse(req.params) : { success: true, data: req.params };
      if (!result.success) return res.status(400).json({ data: null, error: { message: 'Invalid params' } });
      req.validatedParams = result.data;
      next();
    },
    schemas: {
      adminUserSearchQuery: {},
      adminAddRole: {},
      resetPassword: {},
      adminBulkDeactivate: {},
      adminBulkArchive: {},
      adminAuditQuery: {},
      genericIdParams: {},
      idRoleParams: {
        safeParse: (p: any) => {
          const role = String(p.role ?? '').trim().toLowerCase();
          return ['admin', 'user'].includes(role)
            ? { success: true, data: { ...p, role } }
            : { success: false };
        },
      },
      festivalIdParams: {},
      pushToken: {},
      deleteToken: {},
      notificationPrefs: {},
      markRead: {},
      topicSubscription: {},
    },
    setNoStore: () => {},
    sanitizeString: (s: any, max: any) => (s || '').trim().slice(0, max || 100),
    sanitizeIdentifier: (s: any) => (s ? String(s).trim() : null),
    createOpaqueId: () => 'opaque-123',
    hashSessionToken: (t: any) => `hashed-${t}`,
    createAuditLog: (action: any, actorType: any, details: any) => ({ action, actorType, ...details }),
    invalidateUserCache: mock.fn(),
    getRequestIp: () => '127.0.0.1',
    getUsers: mock.fn(async () => [
      {
        id: 'user-1',
        username: 'admin',
        email: 'admin@test.com',
        createdAt: '2026-01-01',
        emailVerifiedAt: '2026-01-01T00:00:00.000Z',
      },
      { id: 'user-2', username: 'bob', email: 'bob@test.com', createdAt: '2026-01-02', emailVerifiedAt: null },
    ]),
    getFestivals: mock.fn(async () => [{ id: 'f1', name: 'Bonnaroo', stages: [], days: [] }]),
    getUserById: mock.fn(async (id: any) => {
      if (id === 'user-1') return { id: 'user-1', username: 'admin', avatarKey: null };
      if (id === 'user-2') return { id: 'user-2', username: 'bob', avatarKey: null };
      return null;
    }),
    getFestivalById: mock.fn(async (id: any) => {
      if (id === 'f1')
        return {
          id: 'f1',
          name: 'Bonnaroo',
          location: 'TN',
          stages: [{ id: 'st1', name: 'Main Stage' }],
          days: [
            {
              date: '2026-06-10',
              label: 'Day 1',
              sets: [{ id: 's1', artist: 'DJ Test', stageId: 'st1', startTime: '14:00', endTime: '15:00' }],
            },
          ],
        };
      return null;
    }),
    getUserFestivalProfile: mock.fn(async (userId: any, festivalId: any) => {
      if (userId === 'user-1' && festivalId === 'f1') {
        return { id: 'p1', userId: 'user-1', festivalId: 'f1', name: 'MyProfile', picks: { s1: 'must' }, notes: {} };
      }
      return null;
    }),
    serializeOwnProfile: (profile: any, user: any) => ({ ...profile, username: user?.username }),
    serializeExportCrewProfile: (p: any) => ({ id: p.id, name: p.name || 'anon' }),
    _buildAvatarUrl: () => null,
    buildAvatarUrl: () => null,
    encodeContentDispositionFilename: (f: any) => encodeURIComponent(f),
    exportContentSecurityPolicy: "default-src 'self'",
    // admin reset-password gates on checkPasswordPolicy (destructured from deps);
    // default to "acceptable" and let the weak-password test override it.
    checkPasswordPolicy: (p: any) =>
      p && p.length >= 8 && p.length <= 100 ? null : 'Password must be at least 8 characters',
    hashPassword: mock.fn(async () => 'hashed-password'),
    invalidateUserSessions: mock.fn(async () => {}),
    requireRecentAuth: (_req: any, _res: any, next: any) => next(),
    hasRecentAuth: () => true,
    disconnectUserSockets: mock.fn(),
    removeAvatarFile: mock.fn(async () => {}),
    removeProfileSockets: mock.fn(),
    removeFestivalSockets: mock.fn(async () => {}),
    _invalidateFestivalCache: mock.fn(),
    io: {
      to: () => ({ emit: mock.fn() }),
      of: () => ({ to: () => ({ emit: mock.fn() }) }),
      engine: { clientsCount: 5 },
    },
    emitter: {
      toCrew: mock.fn(),
      toRoom: mock.fn(),
      profileDeleted: mock.fn(),
      festivalDeleted: mock.fn(),
      broadcast: mock.fn(),
    },
    metrics: {
      totalRequests: 100,
      totalErrors: 2,
      totalDuration: 5000,
      requestCount: 100,
      statusCodes: { 200: 90, 404: 8, 500: 2 },
      socketConnections: 50,
      socketDisconnections: 10,
      socketErrors: 1,
      peakConnections: 20,
      startedAt: '2026-01-01T00:00:00Z',
      endpointLatency: {
        'GET /api/v1/festivals': { totalMs: 1000, count: 50, maxMs: 100 },
      },
      authFailures: 3,
      rateLimitViolations: 5,
    },
    state: {
      onlineUsers: new Map(),
      rateLimits: new Map(),
      authRateLimits: new Map(),
      adminAuthRateLimits: new Map(),
      socketConnectRateLimits: new Map(),
      timers: [],
      _adminResetTokens: new Map(),
      shutdownCallbacks: [],
    },
    pool: {
      query: mock.fn(async () => ({ rows: [] })),
      totalCount: 10,
      idleCount: 5,
      waitingCount: 0,
    },
    stores: {
      emailTokens: {
        createAdminResetToken: mock.fn(async () => {}),
        invalidatePendingEmailChanges: mock.fn(async () => {}),
        invalidateResetTokens: mock.fn(async () => {}),
      },
      organizations: { lastOwnerOrganizationNames: mock.fn(async () => []) },
      pool: {
        query: mock.fn(async () => ({ rows: [] })),
        totalCount: 10,
        idleCount: 5,
        waitingCount: 0,
      },
      users: {
        getById: mock.fn(async () => ({ id: 'user-1', username: 'admin' })),
        update: mock.fn(async () => {}),
        hardDelete: mock.fn(async (id: any) => ({ id, username: 'deleted-user', avatarKey: null })),
        countActive: mock.fn(async () => 2),
        count: mock.fn(async () => 2),
        getByIds: mock.fn(async (ids: any[]) => {
          const known: Record<string, any> = { 'user-1': { id: 'user-1', username: 'admin' }, 'user-2': { id: 'user-2', username: 'bob' } };
          return new Map(ids.filter((id) => known[id]).map((id) => [id, known[id]]));
        }),
        adminPage: mock.fn(async ({ search }: any) => {
          const all = [
            { id: 'user-1', username: 'admin', email: 'admin@test.com', createdAt: '2026-01-01T00:00:00.000Z', emailVerifiedAt: '2026-01-01T00:00:00.000Z' },
            { id: 'user-2', username: 'bob', email: 'bob@test.com', createdAt: '2026-01-02T00:00:00.000Z', emailVerifiedAt: null },
          ];
          const rows = search ? all.filter((u) => u.username.includes(search) || u.email.includes(search)) : all;
          return { rows, total: rows.length };
        }),
      },
      roles: {
        getUserRoles: mock.fn(async () => ['admin']),
        getUserRolesBatch: mock.fn(async (ids: any) => new Map(ids.map((id: any) => [id, ['admin']]))),
        grantRole: mock.fn(async () => {}),
        revokeRole: mock.fn(async () => {}),
      },
      festivals: {
        getById: mock.fn(async () => ({ id: 'f1', name: 'Test' })),
        softDelete: mock.fn(async () => {}),
        count: mock.fn(async () => 1),
      },
      profiles: {
        countAll: mock.fn(async () => ({ profiles: 1, picks: 1 })),
        countsByUserIds: mock.fn(async () => new Map([['user-1', { profileCount: 1, totalPicks: 1 }]])),
        getById: mock.fn(async (id: any) => {
          if (id === 'p1')
            return {
              id: 'p1',
              userId: 'user-1',
              festivalId: 'f1',
              name: 'MyProfile',
              picks: { s1: 'must' },
              notes: {},
            };
          return null;
        }),
        getByFestivalId: mock.fn(async () => []),
        deleteByUserId: mock.fn(async () => [{ id: 'p1', festivalId: 'f1' }]),
        readByUserAndFestival: mock.fn(async (userId: any, festivalId: any) => {
          if (userId === 'user-1' && festivalId === 'f1') return { id: 'p1' };
          return null;
        }),
      },
      crews: {
        getById: mock.fn(async (id: any) => {
          if (id === 'crew-1') return { id: 'crew-1', name: 'Test Crew', festivalId: 'f1' };
          return null;
        }),
        getMembers: mock.fn(async () => [{ userId: 'user-1', username: 'admin' }]),
        getMember: mock.fn(async (crewId: any, userId: any) => {
          if (crewId === 'crew-1' && userId === 'user-2') return { userId: 'user-2', role: 'member' };
          return null;
        }),
        removeMember: mock.fn(async () => {}),
        delete: mock.fn(async () => {}),
      },
      sessions: {
        deleteUserSessions: mock.fn(async () => {}),
      },
      auditLog: {
        query: mock.fn(async () => ({
          rows: [
            {
              id: 'a1',
              action: 'login',
              actorType: 'user',
              actorId: 'user-1',
              targetType: null,
              targetId: null,
              details: null,
              createdAt: '2026-01-01',
            },
          ],
          nextCursor: null,
        })),
        count: mock.fn(async () => 1),
        insert: mock.fn(async () => {}),
      },
      audit: {
        readAll: mock.fn(async () => []),
        create: mock.fn(async () => {}),
      },
      deviceTokens: {
        register: mock.fn(async () => {}),
        unregister: mock.fn(async () => {}),
        getTokenOwner: mock.fn(async () => null),
        listByUser: mock.fn(async () => []),
      },
      notificationPrefs: {
        get: mock.fn(async () => ({
          crewUpdates: 1,
          setReminders: 1,
          scheduleChanges: 1,
          dndStart: null,
          dndEnd: null,
        })),
        upsert: mock.fn(async () => {}),
      },
      notificationCounts: {
        reset: mock.fn(async () => {}),
        resetAll: mock.fn(async () => {}),
        getByUser: mock.fn(async () => [{ festivalId: 'f1', unreadUpdates: 3 }]),
      },
      notificationLog: {
        listInbox: mock.fn(async () => [{ id: 'n1', title: 'Test', createdAt: '2026-01-01' }]),
      },
      topicSubscriptions: {
        getForUser: mock.fn(async () => ({ crew: true, schedule: false })),
        setSubscription: mock.fn(async () => {}),
      },
    },
    ...overrides,
  };
  // The routes reach SQL through the stores. Run the real ones over whichever pool mock a test swaps in.
  const live: any = { query: (...args: any[]) => deps.stores.pool.query(...args), connect: () => deps.stores.pool.connect() };
  deps.stores.festivals = { ...createFestivalsStore(live, {}), ...deps.stores.festivals };
  deps.stores.analytics ??= createAnalyticsStore(live);
  return deps;
}

// ── Helper: mount a router on a minimal Express app ──────────────────
function buildApp(router: any, prefix = '') {
  const app = express();
  app.use(express.json());
  if (prefix) {
    app.use(prefix, router);
  } else {
    app.use(router);
  }
  return app;
}

// =====================================================================
// admin-status.js
// =====================================================================
describe('routes/admin-status.js', () => {
  test('factory returns an object with a router', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    const result = createAdminStatusRoutes(deps);
    assert.ok(result.router, 'Should return an object with a router property');
  });

  test('GET /admin/health returns system status', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/health').expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.status, 'ok');
    assert.ok(typeof res.body.data.uptime === 'number');
    assert.ok(res.body.data.memory);
    assert.ok(typeof res.body.data.memory.rss === 'number');
    assert.ok(typeof res.body.data.connections === 'number');
    assert.ok(res.body.data.database);
  });

  test('GET /admin/health includes rate limit stats', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    deps.state.rateLimits.set('key1', { count: 1 });
    deps.state.authRateLimits.set('key2', { count: 2 });
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/health').expect(200);
    assert.equal(res.body.data.rateLimits.api, 1);
    assert.equal(res.body.data.rateLimits.auth, 1);
  });

  test('GET /admin/health includes request metrics when available', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/health').expect(200);
    assert.ok(res.body.data.requests);
    assert.equal(res.body.data.requests.total, 100);
    assert.equal(res.body.data.requests.errors, 2);
  });

  test('GET /admin/health omits request/socket metrics when not available', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps({ metrics: undefined });
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/health').expect(200);
    assert.equal(res.body.data.requests, null);
    assert.equal(res.body.data.sockets, null);
  });

  test('GET /admin/status returns HTML page', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/status').expect(200);
    assert.ok(res.headers['content-type']!.includes('text/html'));
    assert.ok(res.text.includes('<h1>Server status</h1>'));
    assert.ok(res.text.includes('Healthy'));
  });

  test('GET /admin/status includes CSP header with nonce', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    // Simulate cspNonce being set by middleware
    const origAdminAuth = deps.adminAuth;
    deps.adminAuth = (req: any, res: any, next: any) => {
      res.locals = { cspNonce: 'test-nonce-123' };
      origAdminAuth(req, res, next);
    };
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/status').expect(200);
    assert.ok(res.headers['content-security-policy']);
    assert.ok(res.headers['content-security-policy']!.includes('nonce-test-nonce-123'));
  });

  test('GET /admin/status includes metrics section when metrics available', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/status').expect(200);
    assert.ok(res.text.includes('Requests'));
    assert.ok(res.text.includes('Socket.IO'));
  });

  function analyticsQueryMock() {
    const totalsRow = {
      signedUp: 3, usersWithPlan: 2, plans: 2, plansWithPicks: 2, usersWithPick: 2, picks: 5,
      crews: 2, crewMembers: 4, usersInCrews: 3, crewsWithTwoPlus: 1, must: 2, want: 2, maybe: 1,
    };
    return mock.fn(async (sql: string, params?: any[]) => {
      if (sql.includes('SELECT name FROM festivals')) {
        return { rows: params?.[0] === 'f1' ? [{ name: 'Bonnaroo' }] : [] };
      }
      if (sql.includes('"signedUp"')) return { rows: [totalsRow] };
      if (sql.includes('install_events')) {
        return { rows: [{ event: 'shown', n: 3 }, { event: 'accepted', n: 1 }] };
      }
      if (sql.includes('"pickCount"')) {
        return { rows: [{ artist: 'Test', festivalId: 'f1', festivalName: 'Bonnaroo', dayLabel: 'Friday', pickCount: 5 }] };
      }
      if (sql.includes('"lastActive"')) return { rows: [{ id: 'user-1', username: 'admin', avatarKey: 'k' }] };
      if (sql.includes('"memberCount"')) return { rows: [{ id: 'c1', festivalName: 'Bonnaroo', memberCount: 3 }] };
      if (sql.includes('"uniqueSetsPicked"')) return { rows: [{ id: 'f1', name: 'Bonnaroo' }] };
      throw new Error(`unexpected SQL: ${sql}`);
    });
  }

  test('GET /admin/analytics returns totals, distribution, install and scope', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    deps.stores.pool.query = analyticsQueryMock();
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/analytics').expect(200);
    assert.equal(res.body.error, null);
    const data = res.body.data;
    assert.deepEqual(data.scope, { festivalId: null, festivalName: null });
    assert.deepEqual(data.totals, {
      signedUp: 3, usersWithPlan: 2, plans: 2, plansWithPicks: 2, usersWithPick: 2, picks: 5,
      crews: 2, crewMembers: 4, usersInCrews: 3, crewsWithTwoPlus: 1,
    });
    assert.deepEqual(data.pickDistribution, { must: 2, want: 2, maybe: 1 });
    assert.deepEqual(data.install, { days: 30, shown: 3, accepted: 1, dismissed: 0 });
    assert.equal(data.topSets[0].festivalName, 'Bonnaroo');
    assert.equal(data.activeUsers[0].avatarKey, undefined);
    assert.equal(data.crews[0].festivalName, 'Bonnaroo');
    assert.equal(data.festivalStats.length, 1);
    assert.ok(data.generatedAt);
    // Every scoped query gets the festival id (here NULL) as a parameter.
    const calls = deps.stores.pool.query.mock.calls;
    assert.ok(calls.filter((c: any) => c.arguments[1]?.[0] === null).length >= 4);
  });

  test('GET /admin/analytics?festivalId scopes the queries and names the festival', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    deps.stores.pool.query = analyticsQueryMock();
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/analytics?festivalId=f1').expect(200);
    assert.deepEqual(res.body.data.scope, { festivalId: 'f1', festivalName: 'Bonnaroo' });
    const scoped = deps.stores.pool.query.mock.calls.filter((c: any) => c.arguments[1]?.[0] === 'f1');
    assert.equal(scoped.length, 5);
  });

  test('GET /admin/analytics returns 404 for an unknown or deleted festival', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    deps.stores.pool.query = analyticsQueryMock();
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/analytics?festivalId=nope').expect(404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.equal(res.body.error.message, 'Festival not found.');
  });

  test('GET /admin/analytics returns 503 when pool unavailable', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    deps.stores.analytics = undefined;
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/analytics').expect(503);
    assert.equal(res.body.data, null);
    assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
  });

  test('GET /admin/analytics returns 500 on query error', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    deps.stores.pool.query = mock.fn(async () => {
      throw new Error('DB down');
    });
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/admin/analytics').expect(500);
    assert.equal(res.body.data, null);
  });

  test('GET /admin/analytics/view is gone', async () => {
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    const { router } = createAdminStatusRoutes(deps);
    const app = buildApp(router);

    await request(app).get('/admin/analytics/view').expect(404);
  });
});

// =====================================================================
// admin-metrics.js
// =====================================================================
describe('routes/admin-metrics.js', () => {
  test('factory returns an object with a router', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const result = createAdminMetricsRoutes(deps);
    assert.ok(result.router);
  });

  test('GET /metrics returns Prometheus text exposition', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const { router } = createAdminMetricsRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/metrics').expect(200);
    assert.ok(res.headers['content-type']!.includes('text/plain'));
    assert.ok(res.text.includes('fp_uptime_seconds'));
    assert.ok(res.text.includes('fp_memory_rss_bytes'));
    assert.ok(res.text.includes('fp_websocket_connections'));
    assert.ok(res.text.includes('fp_users_total'));
    assert.ok(res.text.includes('fp_online_rooms'));
  });

  test('GET /metrics includes HTTP request metrics', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const { router } = createAdminMetricsRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/metrics').expect(200);
    assert.ok(res.text.includes('fp_http_requests_total 100'));
    assert.ok(res.text.includes('fp_http_errors_total 2'));
    assert.ok(res.text.includes('fp_http_duration_avg_ms'));
    assert.ok(res.text.includes('fp_socket_connections_total'));
    assert.ok(res.text.includes('fp_socket_peak_concurrent'));
  });

  test('GET /metrics includes per-endpoint latency', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const { router } = createAdminMetricsRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/metrics').expect(200);
    assert.ok(res.text.includes('fp_endpoint_latency_avg_ms'));
    assert.ok(res.text.includes('fp_endpoint_requests_total'));
    assert.ok(res.text.includes('GET /api/v1/festivals'));
  });

  test('GET /metrics includes auth failure metric', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const { router } = createAdminMetricsRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/metrics').expect(200);
    assert.ok(res.text.includes('fp_auth_failures_total 3'));
  });

  test('GET /metrics includes rate limit entries', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    deps.state.rateLimits.set('k1', 1);
    const { router } = createAdminMetricsRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/metrics').expect(200);
    assert.ok(res.text.includes('fp_rate_limit_entries_api'));
    assert.ok(res.text.includes('fp_rate_limit_entries_auth'));
  });

  test('GET /metrics includes PostgreSQL pool metrics', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const { router } = createAdminMetricsRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/metrics').expect(200);
    assert.ok(res.text.includes('fp_pg_pool_total'));
    assert.ok(res.text.includes('fp_pg_pool_idle'));
    assert.ok(res.text.includes('fp_pg_pool_waiting'));
  });

  test('GET /metrics includes rate limit violation count', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const { router } = createAdminMetricsRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/metrics').expect(200);
    assert.ok(res.text.includes('fp_rate_limit_violations 5'));
  });

  test('GET /metrics includes DB latency tracker stats', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    deps.dbLatencyTracker = {
      stats: {
        'SELECT users': { totalMs: 500, count: 100, maxMs: 25 },
      },
    };
    const { router } = createAdminMetricsRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/metrics').expect(200);
    assert.ok(res.text.includes('fp_db_query_avg_ms'));
    assert.ok(res.text.includes('SELECT users'));
  });

  test('GET /metrics, /admin/health and /admin/status count festivals and profiles without loading them', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const { default: createAdminStatusRoutes } = await import('../routes/admin-status.js');
    const deps = makeDeps();
    deps.stores.festivals.count = mock.fn(async () => 4321);
    deps.stores.profiles.countAll = mock.fn(async () => ({ profiles: 8765, picks: 3 }));
    const app = buildApp(createAdminMetricsRoutes(deps).router);
    app.use(createAdminStatusRoutes(deps).router);

    const metrics = await request(app).get('/metrics').expect(200);
    assert.match(metrics.text, /^fp_festivals_total 4321$/m);
    assert.match(metrics.text, /^fp_profiles_total 8765$/m);
    const health = await request(app).get('/admin/health').expect(200);
    assert.equal(health.body.data.festivals, 4321);
    assert.equal(health.body.data.profiles, 8765);
    const status = await request(app).get('/admin/status').expect(200);
    assert.match(status.text, /4321/);
    assert.match(status.text, /8765/);
    assert.equal(deps.getFestivals.mock.callCount(), 0);
  });

  test('GET /internal/metrics-json returns 403 for non-localhost', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const { router } = createAdminMetricsRoutes(deps);

    const appWithIp = express();
    appWithIp.use(express.json());
    appWithIp.use((req: any, _res: any, next: any) => {
      Object.defineProperty(req.socket, 'remoteAddress', { value: '10.0.0.5', configurable: true }); // secret-scan: allow test address in a documentation range
      next();
    });
    appWithIp.use(router);

    const res = await request(appWithIp).get('/internal/metrics-json').expect(403);
    assert.equal(res.body.data, null);
  });

  test('GET /internal/metrics-json returns 403 for loopback requests that came through a proxy (FND-015)', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const { router } = createAdminMetricsRoutes(makeDeps());
    const app = express();
    app.use((req: any, _res: any, next: any) => {
      Object.defineProperty(req.socket, 'remoteAddress', { value: '127.0.0.1', configurable: true });
      next();
    });
    app.use(router);
    await request(app).get('/internal/metrics-json').set('CF-Connecting-IP', '203.0.113.9').expect(403);
    await request(app).get('/internal/metrics-json').set('X-Forwarded-For', '203.0.113.9').expect(403);
    await request(app).get('/internal/metrics-json').expect(200);
  });

  test('GET /internal/metrics-json returns metrics for localhost', async () => {
    const { default: createAdminMetricsRoutes } = await import('../routes/admin-metrics.js');
    const deps = makeDeps();
    const { router } = createAdminMetricsRoutes(deps);
    const app = express();
    app.use(express.json());
    app.use((req: any, _res: any, next: any) => {
      Object.defineProperty(req, 'ip', { value: '127.0.0.1', writable: true });
      next();
    });
    app.use(router);

    const res = await request(app).get('/internal/metrics-json').expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.totalRequests, 100);
    assert.equal(res.body.data.totalErrors, 2);
  });
});

// =====================================================================
// admin-audit.js
// =====================================================================
describe('routes/admin-audit.js', () => {
  // Mounted through createAdminRoutes so the shared enrichAuditEntries in ctx runs.
  async function buildAuditApp(deps = makeDeps()) {
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    return { app: buildApp(createAdminRoutes(deps)), deps };
  }

  test('GET /audit returns audit entries', async () => {
    const { app } = await buildAuditApp();

    const res = await request(app).get('/audit').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data));
    assert.ok(res.body.meta);
    assert.equal(res.body.meta.total, 1);
  });

  test('GET /audit passes query filters to store', async () => {
    const { app, deps } = await buildAuditApp();

    await request(app).get('/audit?actor_id=user-1&action=user.role.granted&limit=10').expect(200);

    const callArgs = deps.stores.auditLog.query.mock.calls[0]!.arguments[0];
    const countArgs = deps.stores.auditLog.count.mock.calls[0]!.arguments[0];
    assert.equal(callArgs.actorId, 'user-1');
    assert.deepEqual(callArgs.actions, ['user.role.granted']);
    assert.equal(callArgs.actionPrefixes, null);
    assert.deepEqual(countArgs.actions, ['user.role.granted']);
    assert.equal(countArgs.actionPrefixes, null);
  });

  test('GET /audit turns a trailing .* into a prefix match up to the dot', async () => {
    const { app, deps } = await buildAuditApp();

    await request(app).get('/audit?action=user.role.*').expect(200);

    const callArgs = deps.stores.auditLog.query.mock.calls[0]!.arguments[0];
    const countArgs = deps.stores.auditLog.count.mock.calls[0]!.arguments[0];
    assert.equal(callArgs.actions, null);
    assert.deepEqual(callArgs.actionPrefixes, ['user.role.']);
    assert.equal(countArgs.actions, null);
    assert.deepEqual(countArgs.actionPrefixes, ['user.role.']);
  });

  test('GET /audit splits a comma list into prefixes', async () => {
    const { app, deps } = await buildAuditApp();

    await request(app).get(`/audit?action=${encodeURIComponent('user.password.*,user.password_reset_link.*')}`).expect(200);

    for (const mockFn of [deps.stores.auditLog.query, deps.stores.auditLog.count]) {
      const args = mockFn.mock.calls[0]!.arguments[0];
      assert.equal(args.actions, null);
      assert.deepEqual(args.actionPrefixes, ['user.password.', 'user.password_reset_link.']);
    }
  });

  test('GET /audit splits a mixed comma list into exact names and prefixes', async () => {
    const { app, deps } = await buildAuditApp();

    await request(app).get('/audit?action=user.role.granted,festival.*,crew.deleted').expect(200);

    for (const mockFn of [deps.stores.auditLog.query, deps.stores.auditLog.count]) {
      const args = mockFn.mock.calls[0]!.arguments[0];
      assert.deepEqual(args.actions, ['user.role.granted', 'crew.deleted']);
      assert.deepEqual(args.actionPrefixes, ['festival.']);
    }
  });

  for (const bad of ['a,b,c,d,e,f', 'a, b', 'a,,b', 'user.%']) {
    test(`GET /audit rejects action=${JSON.stringify(bad)} with 400 and no store call`, async () => {
      const { adminAuditQuery, validateQuery } = await import('../lib/schemas.js');
      const deps = makeDeps();
      deps.validateQuery = validateQuery;
      deps.schemas.adminAuditQuery = adminAuditQuery;
      const { app } = await buildAuditApp(deps);

      const res = await request(app).get(`/audit?action=${encodeURIComponent(bad)}`).expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.equal(deps.stores.auditLog.query.mock.calls.length, 0);
      assert.equal(deps.stores.auditLog.count.mock.calls.length, 0);
    });
  }

  test('GET /audit resolves user= to a target id, case-insensitive', async () => {
    const { app, deps } = await buildAuditApp();

    await request(app).get('/audit?user=BOB').expect(200);

    assert.equal(deps.stores.auditLog.query.mock.calls[0]!.arguments[0].targetId, 'user-2');
    assert.equal(deps.stores.auditLog.count.mock.calls[0]!.arguments[0].targetId, 'user-2');
  });

  test('GET /audit returns an empty page for an unknown user=', async () => {
    const { app, deps } = await buildAuditApp();

    const res = await request(app).get('/audit?user=nobody').expect(200);

    assert.deepEqual(res.body.data, []);
    assert.equal(res.body.meta.total, 0);
    assert.equal(deps.stores.auditLog.query.mock.calls.length, 0);
  });

  test('adminAuditQuery accepts a .* suffix and user, and rejects a bad action', async () => {
    const { adminAuditQuery } = await import('../lib/schemas.js');
    assert.equal(adminAuditQuery.safeParse({ action: 'festival.*' }).success, true);
    assert.equal(adminAuditQuery.safeParse({ action: 'create:crews' }).success, true);
    assert.equal(adminAuditQuery.safeParse({ action: 'bad value' }).success, false);
    assert.equal(adminAuditQuery.safeParse({ action: 'festival*' }).success, false);
    assert.equal(adminAuditQuery.parse({ user: ' sam ' }).user, 'sam');
  });

  test('GET /audit gives rows with no known target no target label', async () => {
    const deps = makeDeps();
    deps.stores.auditLog.query = mock.fn(async () => ({
      rows: [{ id: 'a1', action: 'unknown.created', actorType: 'user', actorId: 'user-1', targetType: 'unknown', targetId: null, details: null, createdAt: '2026-01-01' }],
      nextCursor: null,
    }));
    const { app } = await buildAuditApp(deps);

    const res = await request(app).get('/audit').expect(200);
    assert.equal(res.body.data[0].targetLabel, null);
  });

  test('GET /audit enriches rows with actor username and target label, without friendlyAction', async () => {
    const deps = makeDeps();
    deps.stores.auditLog.query = mock.fn(async () => ({
      rows: [
        {
          id: 'a1',
          action: 'crew.member.removed',
          actorType: 'admin',
          actorId: 'user-1',
          targetType: 'user',
          targetId: 'user-2',
          details: { crewId: 'crew-1', targetUsername: 'bob' },
          createdAt: '2026-01-01',
        },
        {
          id: 'a2',
          action: 'user.private_data.viewed',
          actorType: 'admin',
          actorId: 'gone-user',
          targetType: 'user',
          targetId: 'user-9',
          details: null,
          createdAt: '2026-01-01',
        },
      ],
      nextCursor: null,
    }));
    const { app } = await buildAuditApp(deps);

    const res = await request(app).get('/audit').expect(200);
    const [removed, viewed] = res.body.data;
    assert.equal('friendlyAction' in removed, false);
    assert.equal(removed.actorUsername, 'admin');
    assert.equal(removed.targetLabel, 'bob');
    assert.equal('friendlyAction' in viewed, false);
    assert.equal(viewed.actorUsername, 'gone-user');
    assert.equal(viewed.targetLabel, 'user user-9');
  });

  test('GET /audit returns 500 on store error', async () => {
    const deps = makeDeps();
    deps.stores.auditLog.query = mock.fn(async () => {
      throw new Error('DB down');
    });
    const { app } = await buildAuditApp(deps);

    const res = await request(app).get('/audit').expect(500);
    assert.equal(res.body.data, null);
  });
});

// =====================================================================
// admin-users.js
// =====================================================================
describe('routes/admin-users.js', () => {
  async function buildUserRouter(overrides: any = {}) {
    const { default: mountAdminUserRoutes } = await import('../routes/admin-users.js');
    const deps = makeDeps(overrides);
    const router = express.Router();
    const { parsePageParams, paginateArray } = await import('../lib/pagination.js');
    const passwordResetRateLimit = (req: any, res: any, next: any) => next();
    const adminWriteLimit = (req: any, res: any, next: any) => next();
    const ctx = { adminWriteLimit, passwordResetRateLimit, parsePageParams, paginateArray, enrichAuditEntries: async (rows: any[]) => rows };
    mountAdminUserRoutes({ router, deps, ctx });
    return { app: buildApp(router), deps };
  }

  test('GET /users returns user list with roles and profiles', async () => {
    const { app } = await buildUserRouter();
    const res = await request(app).get('/users').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data));
    assert.ok(res.body.data.length > 0);
    assert.ok(res.body.data[0].roles);
  });

  test('GET /users items carry emailVerified from emailVerifiedAt', async () => {
    const { app } = await buildUserRouter();
    const res = await request(app).get('/users').expect(200);
    const byName = new Map(res.body.data.map((u: any) => [u.username, u]));
    assert.equal((byName.get('admin') as any).emailVerified, true);
    assert.equal((byName.get('bob') as any).emailVerified, false);
  });

  test('GET /users supports search filter', async () => {
    const { app } = await buildUserRouter();
    const res = await request(app).get('/users?search=bob').expect(200);
    assert.equal(res.body.error, null);
    // Should only include bob since search is 'bob'
    const usernames = res.body.data.map((u: any) => u.username);
    assert.ok(usernames.includes('bob'));
  });

  test('GET /users returns 500 on error', async () => {
    const { app, deps } = await buildUserRouter();
    deps.stores.users.adminPage = mock.fn(async () => {
      throw new Error('fail');
    });
    const res = await request(app).get('/users').expect(500);
    assert.equal(res.body.data, null);
  });

  test('GET /users asks the store for one page, lower-cases the search and counts per page user only', async () => {
    const { app, deps } = await buildUserRouter();
    const res = await request(app).get('/users?search=BOB&limit=5').expect(200);
    assert.deepEqual(deps.stores.users.adminPage.mock.calls[0].arguments[0], { search: 'bob', after: null, limit: 5 });
    assert.deepEqual(deps.stores.profiles.countsByUserIds.mock.calls[0].arguments[0], ['user-2']);
    assert.deepEqual(deps.stores.roles.getUserRolesBatch.mock.calls[0].arguments[0], ['user-2']);
    assert.deepEqual(res.body.data.map((u: any) => [u.username, u.profileCount, u.totalPicks]), [['bob', 0, 0]]);
    assert.deepEqual(res.body.meta.pagination, { hasMore: false, nextCursor: null, pageSize: 5, total: 1 });
  });

  test('GET /users trims the extra row, names the next cursor and reads it back as the keyset start', async () => {
    const { app, deps } = await buildUserRouter();
    const all = [1, 2, 3].map((n) => ({ id: `user-${n}`, username: `u${n}`, email: null, createdAt: `2026-01-0${n}T00:00:00.000Z`, emailVerifiedAt: null }));
    deps.stores.users.adminPage = mock.fn(async () => ({ rows: [...all], total: 3 }));
    const first = await request(app).get('/users?limit=2').expect(200);
    assert.deepEqual(first.body.data.map((u: any) => u.id), ['user-1', 'user-2']);
    const { hasMore, nextCursor, total } = first.body.meta.pagination;
    assert.equal(hasMore, true);
    assert.equal(total, 3);
    assert.deepEqual(JSON.parse(Buffer.from(nextCursor, 'base64url').toString()), { value: '2026-01-02T00:00:00.000Z', id: 'user-2' });

    await request(app).get(`/users?limit=2&cursor=${nextCursor}`).expect(200);
    assert.deepEqual(deps.stores.users.adminPage.mock.calls[1].arguments[0].after, { createdAt: '2026-01-02T00:00:00.000Z', id: 'user-2' });
  });

  test('GET /users starts at page 1 for a cursor that holds no time and id', async () => {
    const { app, deps } = await buildUserRouter();
    for (const cursor of ['not-a-cursor', Buffer.from(JSON.stringify({ value: 5, id: 'x' })).toString('base64url')]) {
      await request(app).get(`/users?cursor=${cursor}`).expect(200);
    }
    assert.deepEqual(deps.stores.users.adminPage.mock.calls.map((c: any) => c.arguments[0].after), [null, null]);
  });

  test('POST /users/:id/roles grants a role', async () => {
    const { app, deps } = await buildUserRouter();
    let roleReads = 0;
    deps.stores.roles.getUserRoles = mock.fn(async () => (roleReads++ === 0 ? ['user'] : ['user', 'admin']));
    const res = await request(app).post('/users/user-2/roles').send({ role: 'admin' }).expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.userId, 'user-2');
    assert.ok(deps.stores.roles.grantRole.mock.calls.length > 0);
    const entry = deps.stores.auditLog.insert.mock.calls[0]!.arguments[0];
    assert.equal(entry.action, 'user.role.granted');
    assert.equal(entry.targetType, 'user');
    assert.equal(entry.targetId, 'user-2');
    assert.deepEqual(JSON.parse(entry.detailsJson).changes, { roles: [['user'], ['admin', 'user']] });
  });

  test('POST /users/:id/roles rejects invalid role', async () => {
    const { app } = await buildUserRouter();
    const res = await request(app).post('/users/user-2/roles').send({ role: 'superadmin' }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('POST /users/:id/roles returns 404 for missing user', async () => {
    const { app } = await buildUserRouter({
      getUserById: mock.fn(async () => null),
    });
    const res = await request(app).post('/users/missing-user/roles').send({ role: 'admin' }).expect(404);
    assert.equal(res.body.data, null);
  });

  test('POST /users/:id/roles returns 400 for empty id', async () => {
    const { app } = await buildUserRouter({
      sanitizeIdentifier: () => null,
    });
    const res = await request(app).post('/users/%20/roles').send({ role: 'admin' }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('DELETE /users/:id/roles/:role revokes a role', async () => {
    const { app, deps } = await buildUserRouter();
    const res = await request(app).delete('/users/user-2/roles/admin').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(deps.stores.roles.revokeRole.mock.calls.length > 0);
  });

  test('DELETE /users/:id/roles/:role prevents self-revocation of admin', async () => {
    // adminAuth sets req.userId = 'admin-1', so getUserById must recognise that id
    const { app } = await buildUserRouter({
      getUserById: mock.fn(async (id: any) => {
        if (id === 'admin-1') return { id: 'admin-1', username: 'superadmin' };
        if (id === 'user-2') return { id: 'user-2', username: 'bob' };
        return null;
      }),
    });
    const res = await request(app).delete('/users/admin-1/roles/admin').expect(400);
    assert.equal(res.body.data, null);
    assert.ok(res.body.error.message.includes('Cannot revoke your own'));
  });

  test('DELETE /users/:id/roles/:role rejects invalid role name', async () => {
    const { app } = await buildUserRouter();
    const res = await request(app).delete('/users/user-2/roles/superuser').expect(400);
    assert.equal(res.body.data, null);
  });

  test('DELETE /users/:id/roles/:role returns 404 for missing user', async () => {
    const { app } = await buildUserRouter({
      getUserById: mock.fn(async () => null),
    });
    const res = await request(app).delete('/users/missing/roles/admin').expect(404);
    assert.equal(res.body.data, null);
  });

  test('POST /users/:id/reset-link generates reset URL', async () => {
    const { app } = await buildUserRouter();
    const res = await request(app).post('/users/user-2/reset-link').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(res.body.data.resetUrl);
    assert.ok(res.body.data.resetUrl.includes('http://localhost:3000/reset/'));
    assert.equal(res.body.data.username, 'bob');
  });

  test('POST /users/:id/reset-link returns expiresAt one RESET_TOKEN_TTL from now', async () => {
    const { app } = await buildUserRouter();
    const before = Date.now();
    const res = await request(app).post('/users/user-2/reset-link').expect(200);
    const expiresAt = Date.parse(res.body.data.expiresAt);
    assert.ok(expiresAt >= before + 3600000);
    assert.ok(expiresAt <= Date.now() + 3600000);
  });

  test('POST /users/:id/reset-link fails without PUBLIC_ORIGIN', async () => {
    const { app } = await buildUserRouter({
      config: {
        NODE_ENV: 'test',
        PUBLIC_ORIGIN: '',
        ADMIN_WRITE_RATE_LIMIT_MAX: 100,
        CLUSTER_SIZE: 1,
        RESET_TOKEN_TTL: 3600000,
      },
    });
    const res = await request(app).post('/users/user-2/reset-link').expect(500);
    assert.equal(res.body.data, null);
  });

  test('POST /users/:id/reset-link returns 404 for missing user', async () => {
    const { app } = await buildUserRouter({
      getUserById: mock.fn(async () => null),
    });
    const res = await request(app).post('/users/missing/reset-link').expect(404);
    assert.equal(res.body.data, null);
  });

  test('PUT /users/:id/reset-password resets password', async () => {
    const { app, deps } = await buildUserRouter();
    const res = await request(app)
      .put('/users/user-2/reset-password')
      .send({ newPassword: 'newpass12345' })
      .expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.success, true);
    assert.ok(deps.stores.users.update.mock.calls.length > 0);
    assert.ok(deps.invalidateUserSessions.mock.calls.length > 0);
  });

  test('PUT /users/:id/reset-password returns 403 REAUTH_REQUIRED without a recent re-auth', async () => {
    const { app, deps } = await buildUserRouter({
      requireRecentAuth: (_req: any, res: any) =>
        res.status(403).json({ data: null, error: { code: 'REAUTH_REQUIRED' } }),
    });
    const res = await request(app)
      .put('/users/user-2/reset-password')
      .send({ newPassword: 'newpass12345' })
      .expect(403);
    assert.equal(res.body.error.code, 'REAUTH_REQUIRED');
    assert.equal(deps.stores.users.update.mock.calls.length, 0);
  });

  test('PUT /users/:id/reset-password rejects weak password', async () => {
    const { app } = await buildUserRouter();
    const res = await request(app).put('/users/user-2/reset-password').send({ newPassword: 'short' }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('PUT /users/:id/reset-password returns 404 for missing user', async () => {
    const { app } = await buildUserRouter({
      getUserById: mock.fn(async () => null),
    });
    const res = await request(app)
      .put('/users/missing/reset-password')
      .send({ newPassword: 'longenoughpassword' })
      .expect(404);
    assert.equal(res.body.data, null);
  });

  test('DELETE /users/:id deletes user and cleans up', async () => {
    const { app, deps } = await buildUserRouter();
    const res = await request(app).delete('/users/user-2').expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.success, true);
    assert.ok(deps.invalidateUserCache.mock.calls.length > 0);
    assert.ok(deps.invalidateUserSessions.mock.calls.length > 0);
  });

  test('DELETE /users/:id still succeeds and cleans up when the audit insert fails', async () => {
    const { app, deps } = await buildUserRouter();
    deps.stores.auditLog.insert = mock.fn(async () => {
      throw new Error('audit down');
    });
    const res = await request(app).delete('/users/user-2').expect(200);
    assert.equal(res.body.data.success, true);
    assert.equal(deps.stores.auditLog.insert.mock.calls.length, 1);
    assert.ok(deps.invalidateUserSessions.mock.calls.length > 0);
  });

  test('DELETE /users/:id refuses the last owner of an organization and changes nothing', async () => {
    const { app, deps } = await buildUserRouter();
    deps.stores.organizations.lastOwnerOrganizationNames = mock.fn(async () => ['Venue X', 'Venue Y']);
    const res = await request(app).delete('/users/user-2').expect(409);
    assert.equal(res.body.error.code, 'LAST_ORG_OWNER');
    assert.match(res.body.error.message, /only owner of Venue X, Venue Y/);
    assert.deepEqual(deps.stores.organizations.lastOwnerOrganizationNames.mock.calls[0].arguments, ['user-2']);
    assert.equal(deps.stores.profiles.deleteByUserId.mock.calls.length, 0);
    assert.equal(deps.stores.users.hardDelete.mock.calls.length, 0);
  });

  test('DELETE /users/:id returns 404 for missing user', async () => {
    const { app } = await buildUserRouter({
      getUserById: mock.fn(async () => null),
    });
    const res = await request(app).delete('/users/missing').expect(404);
    assert.equal(res.body.data, null);
  });

  test('DELETE /users/:id returns 400 for invalid id', async () => {
    const { app } = await buildUserRouter({
      sanitizeIdentifier: () => null,
    });
    const res = await request(app).delete('/users/%20').expect(400);
    assert.equal(res.body.data, null);
  });

  // GET /users/:id is mounted through createAdminRoutes so enrichAuditEntries is the real one.
  async function buildDetailApp(deps: any) {
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    return buildApp(createAdminRoutes(deps));
  }

  function detailDeps() {
    const deps = makeDeps({
      getUserById: mock.fn(async (id: any) =>
        id === 'user-2'
          ? {
              id: 'user-2',
              username: 'bob',
              displayName: 'Bob',
              email: 'bob@test.com',
              emailVerifiedAt: null,
              createdAt: '2026-01-02T00:00:00.000Z',
              publicSchedule: false,
            }
          : null,
      ),
    });
    deps.stores.roles.getUserRoles = mock.fn(async () => []);
    deps.stores.pool.query = mock.fn(async (sql: string) => {
      if (sql.includes('festival_profiles fp')) {
        return {
          rows: [
            {
              festivalId: 'f1',
              festivalName: 'Bonnaroo',
              profileName: 'Bob',
              joinedAt: new Date('2026-02-01T00:00:00.000Z'),
              picks: 3,
            },
          ],
        };
      }
      if (sql.includes('crew_members cm')) {
        return {
          rows: [
            {
              id: 'crew-1',
              name: 'Test Crew',
              festivalId: 'f1',
              festivalName: 'Bonnaroo',
              role: 'member',
              joinedAt: new Date('2026-02-02T00:00:00.000Z'),
              memberCount: 2,
            },
          ],
        };
      }
      if (sql.includes('user_sessions')) return { rows: [{ lastActiveAt: new Date('2026-03-01T00:00:00.000Z') }] };
      return { rows: [] };
    });
    // The detail queries live in the users store now; run the real ones over the mocked pool.
    const realUsers = createUsersStore(deps.stores.pool, { toISOString: (v: any) => v });
    for (const m of ['detailFestivals', 'detailCrews', 'lastActiveAt'] as const) deps.stores.users[m] = (id: string) => realUsers[m](id);
    deps.stores.auditLog.listForUser = mock.fn(async () => [
      {
        id: 'a1',
        action: 'user.role.granted',
        actorType: 'admin',
        actorId: 'user-1',
        targetType: 'user',
        targetId: 'user-2',
        details: { role: 'admin', targetUsername: 'bob' },
        createdAt: '2026-01-03',
      },
    ]);
    return deps;
  }

  test('GET /users/:id records the view, then returns the read-only detail', async () => {
    const deps = detailDeps();
    const app = await buildDetailApp(deps);

    const res = await request(app).get('/users/user-2').expect(200);

    assert.equal(deps.stores.auditLog.insert.mock.calls.length, 1);
    const entry = deps.stores.auditLog.insert.mock.calls[0]!.arguments[0];
    assert.equal(entry.action, 'user.private_data.viewed');
    assert.equal(entry.actorType, 'admin');
    assert.equal(entry.actorId, 'admin-1');
    assert.equal(entry.targetType, 'user');
    assert.equal(entry.targetId, 'user-2');
    assert.deepEqual(JSON.parse(entry.detailsJson), { targetUsername: 'bob' });

    const { user, festivals, crews, activity } = res.body.data;
    assert.equal(user.username, 'bob');
    assert.equal(user.emailVerified, false);
    assert.equal(user.lastActiveAt, '2026-03-01T00:00:00.000Z');
    assert.deepEqual(user.roles, []);
    assert.equal(user.publicSchedule, false);
    assert.equal(festivals[0].picks, 3);
    assert.equal(festivals[0].joinedAt, '2026-02-01T00:00:00.000Z');
    assert.equal(crews[0].role, 'member');
    assert.equal('friendlyAction' in activity[0], false);
    assert.equal(activity[0].actorUsername, 'admin');
    assert.equal(activity[0].targetLabel, 'bob');
    assert.equal(deps.stores.auditLog.listForUser.mock.calls[0]!.arguments[0], 'user-2');
  });

  test('GET /users/:id returns 404 and writes no audit row for an unknown user', async () => {
    const deps = detailDeps();
    const app = await buildDetailApp(deps);

    const res = await request(app).get('/users/missing').expect(404);
    assert.equal(res.body.error.message, 'User not found');
    assert.equal(deps.stores.auditLog.insert.mock.calls.length, 0);
  });

  test('GET /users/:id sends no user data when the audit insert fails', async () => {
    const deps = detailDeps();
    deps.stores.auditLog.insert = mock.fn(async () => {
      throw new Error('audit down');
    });
    const app = await buildDetailApp(deps);

    const res = await request(app).get('/users/user-2').expect(500);
    assert.equal(res.body.data, null);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    assert.equal(res.body.error.message, "Couldn't record this view, so the details stay hidden. Try again.");
    assert.equal(deps.stores.auditLog.listForUser.mock.calls.length, 0);
  });
});

// =====================================================================
// admin-bulk.js
// =====================================================================
describe('routes/admin-bulk.js', () => {
  async function buildBulkRouter(overrides: any = {}) {
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const deps = makeDeps(overrides);
    const router = express.Router();
    const adminWriteLimit = (req: any, res: any, next: any) => next();
    const ctx = { adminWriteLimit };
    mountAdminBulkRoutes({ router, deps, ctx });
    return { app: buildApp(router), deps };
  }

  test('POST /bulk/deactivate deactivates users', async () => {
    const { app, deps } = await buildBulkRouter();
    const res = await request(app)
      .post('/bulk/deactivate')
      .send({ userIds: ['user-1', 'user-2'] })
      .expect(200);
    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data.results));
    assert.equal(res.body.data.results.length, 2);
    assert.equal(res.body.data.results[0].status, 'logged_out');
    // One row per user, each targeting that user.
    const rows = deps.stores.auditLog.insert.mock.calls.map((c: any) => c.arguments[0]);
    assert.deepEqual(
      rows.map((r: any) => [r.action, r.targetType, r.targetId, JSON.parse(r.detailsJson)]),
      [
        ['user.sessions.revoked', 'user', 'user-1', { targetUsername: 'admin', status: 'logged_out' }],
        ['user.sessions.revoked', 'user', 'user-2', { targetUsername: 'bob', status: 'logged_out' }],
      ],
    );
  });

  test('POST /bulk/deactivate rejects >50 user IDs', async () => {
    const { app } = await buildBulkRouter();
    const userIds = Array.from({ length: 51 }, (_, i) => `user-${i}`);
    const res = await request(app).post('/bulk/deactivate').send({ userIds }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('POST /bulk/deactivate handles partial failures', async () => {
    const { app } = await buildBulkRouter();
    let callCount = 0;
    const deps2 = makeDeps();
    deps2.invalidateUserSessions = mock.fn(async () => {
      callCount++;
      if (callCount === 2) throw new Error('Session delete failed');
    });
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const router = express.Router();
    mountAdminBulkRoutes({ router, deps: deps2, ctx: { adminWriteLimit: (req: any, res: any, next: any) => next() } });
    const appForPartial = buildApp(router);

    const res = await request(appForPartial)
      .post('/bulk/deactivate')
      .send({ userIds: ['user-1', 'user-2'] })
      .expect(200);
    assert.equal(res.body.data.results[0].status, 'logged_out');
    assert.equal(res.body.data.results[1].status, 'error');
  });

  test('POST /bulk/deactivate reports an unknown user as an error and revokes nothing for it', async () => {
    const { app, deps } = await buildBulkRouter();
    const res = await request(app)
      .post('/bulk/deactivate')
      .send({ userIds: ['user-1', 'user-nonexistent'] })
      .expect(200);
    assert.deepEqual(
      res.body.data.results.map((r: any) => [r.userId, r.status]),
      [['user-1', 'logged_out'], ['user-nonexistent', 'error']],
    );
    assert.equal(deps.invalidateUserSessions.mock.callCount(), 1);
    const rows = deps.stores.auditLog.insert.mock.calls.map((c: any) => c.arguments[0]);
    assert.equal(rows.find((r: any) => r.targetId === 'user-nonexistent').status, 'failure');
  });

  test('POST /bulk/archive-festivals reports an unknown festival as an error', async () => {
    const deps = makeDeps();
    deps.stores.festivals.getById = mock.fn(async (id: any) => (id === 'f1' ? { id: 'f1', name: 'Test' } : null));
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const router = express.Router();
    mountAdminBulkRoutes({ router, deps, ctx: { adminWriteLimit: (req: any, res: any, next: any) => next() } });
    const res = await request(buildApp(router))
      .post('/bulk/archive-festivals')
      .send({ festivalIds: ['f1', 'f-none'] })
      .expect(200);
    assert.deepEqual(
      res.body.data.results.map((r: any) => [r.festivalId, r.status]),
      [['f1', 'archived'], ['f-none', 'error']],
    );
    assert.equal(deps.stores.festivals.softDelete.mock.callCount(), 1);
    const rows = deps.stores.auditLog.insert.mock.calls.map((c: any) => c.arguments[0]);
    assert.equal(rows.find((r: any) => r.targetId === 'f-none').status, 'failure');
  });

  test('POST /bulk/archive-festivals archives festivals', async () => {
    const { app, deps } = await buildBulkRouter();
    const res = await request(app)
      .post('/bulk/archive-festivals')
      .send({ festivalIds: ['f1', 'f2'] })
      .expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.results.length, 2);
    const rows = deps.stores.auditLog.insert.mock.calls.map((c: any) => c.arguments[0]);
    assert.deepEqual(
      rows.map((r: any) => [r.action, r.targetType, r.targetId, JSON.parse(r.detailsJson)]),
      [
        ['festival.archived', 'festival', 'f1', { name: 'Test', status: 'archived' }],
        ['festival.archived', 'festival', 'f2', { name: 'Test', status: 'archived' }],
      ],
    );
  });

  test('POST /bulk/archive-festivals tells clients about each deleted festival, even when a socket sweep fails', async () => {
    const deps = makeDeps();
    const order: string[] = [];
    deps.stores.festivals.softDelete = mock.fn(async (id: any) => {
      if (id === 'f2') throw new Error('db down');
    });
    deps.invalidateFestivalListCache = () => order.push('list cache');
    deps.invalidateFestivalCache = () => order.push('cache');
    deps.stores.auditLog.insert = mock.fn(async (row: any) => order.push(`audit ${row.targetId}`));
    deps.removeFestivalSockets = mock.fn(async (id: any) => {
      order.push(`sockets ${id}`);
      await new Promise((resolve) => setImmediate(resolve));
      if (id === 'f1') throw new Error('redis down');
    });
    deps.emitter.festivalDeleted = mock.fn(({ id }: any) => order.push(`deleted ${id}`));
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const router = express.Router();
    mountAdminBulkRoutes({ router, deps, ctx: { adminWriteLimit: (req: any, res: any, next: any) => next() } });
    const res = await request(buildApp(router))
      .post('/bulk/archive-festivals')
      .send({ festivalIds: ['f1', 'f2', 'f3'] })
      .expect(200);
    assert.deepEqual(
      res.body.data.results.map((r: any) => [r.festivalId, r.status]),
      [['f1', 'archived'], ['f2', 'error'], ['f3', 'archived']],
    );
    // Both sweeps start before either ends: in a Redis outage each one waits for its timeout.
    assert.deepEqual(order.slice(0, 7), [
      'list cache', 'cache', 'audit f1', 'audit f2', 'audit f3', 'sockets f1', 'sockets f3',
    ]);
    assert.deepEqual(order.slice(7).sort(), ['deleted f1', 'deleted f3']);
  });

  test('POST /bulk/archive-festivals leaves crew rooms alone because the crews are kept for restore', async () => {
    const deps = makeDeps();
    const emit = mock.fn();
    deps.io = { in: mock.fn(() => ({ fetchSockets: async () => [] })), to: mock.fn(() => ({ emit })) };
    deps.stores.crews = { listByFestival: mock.fn(async () => [{ id: 'c-1' }]) };
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const router = express.Router();
    mountAdminBulkRoutes({ router, deps, ctx: { adminWriteLimit: (req: any, res: any, next: any) => next() } });
    await request(buildApp(router)).post('/bulk/archive-festivals').send({ festivalIds: ['f1'] }).expect(200);
    assert.equal(deps.stores.festivals.softDelete.mock.callCount(), 1);
    assert.equal(deps.io.in.mock.callCount(), 0);
    assert.equal(emit.mock.callCount(), 0);
  });

  test('POST /bulk/archive-festivals still succeeds when the audit insert fails, and the generic row is written', async () => {
    const deps = makeDeps();
    const inserts: any[] = [];
    deps.stores.auditLog.insert = mock.fn(async (entry: any) => {
      inserts.push(entry);
      if (entry.actorType === 'admin') throw new Error('audit down');
    });
    const { default: createAuditMiddleware } = await import('../lib/audit-middleware.js');
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const router = express.Router();
    mountAdminBulkRoutes({ router, deps, ctx: { adminWriteLimit: (req: any, res: any, next: any) => next() } });
    const app = express();
    app.use(express.json());
    app.use(createAuditMiddleware(deps));
    app.use(router);

    const res = await request(app).post('/bulk/archive-festivals').send({ festivalIds: ['f1'] }).expect(200);
    assert.equal(res.body.data.results[0].status, 'archived');
    await new Promise((r) => setTimeout(r, 50));
    // The explicit insert threw; the generic middleware row (snake_case shape) is the only record.
    assert.equal(inserts.filter((e) => e.actorType === 'admin').length, 1);
    assert.equal(inserts.filter((e) => e.actor_type !== undefined).length, 1);
  });

  test('POST /bulk/archive-festivals rejects >50 festival IDs', async () => {
    const { app } = await buildBulkRouter();
    const festivalIds = Array.from({ length: 51 }, (_, i) => `f-${i}`);
    const res = await request(app).post('/bulk/archive-festivals').send({ festivalIds }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('POST /bulk/archive-festivals handles individual archive errors', async () => {
    const deps = makeDeps();
    let count = 0;
    deps.stores.festivals.softDelete = mock.fn(async () => {
      count++;
      if (count === 2) throw new Error('Archive failed');
    });
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const router = express.Router();
    mountAdminBulkRoutes({ router, deps, ctx: { adminWriteLimit: (req: any, res: any, next: any) => next() } });
    const app = buildApp(router);

    const res = await request(app)
      .post('/bulk/archive-festivals')
      .send({ festivalIds: ['f1', 'f2'] })
      .expect(200);
    assert.equal(res.body.data.results[0].status, 'archived');
    assert.equal(res.body.data.results[1].status, 'error');
  });

  test('GET /crews lists all crews', async () => {
    const deps = makeDeps();
    deps.stores.pool.query = mock.fn(async () => ({
      rows: [{ id: 'crew-1', name: 'Crew A', festivalId: 'f1', memberCount: 3 }],
    }));
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const router = express.Router();
    mountAdminBulkRoutes({ router, deps, ctx: { adminWriteLimit: (req: any, res: any, next: any) => next() } });
    const app = buildApp(router);

    const res = await request(app).get('/crews').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data));
    assert.equal(res.body.data[0].name, 'Crew A');
  });

  test('GET /crews returns 500 on query error', async () => {
    const deps = makeDeps();
    deps.stores.pool.query = mock.fn(async () => {
      throw new Error('fail');
    });
    const { default: mountAdminBulkRoutes } = await import('../routes/admin-bulk.js');
    const router = express.Router();
    mountAdminBulkRoutes({ router, deps, ctx: { adminWriteLimit: (req: any, res: any, next: any) => next() } });
    const app = buildApp(router);

    const res = await request(app).get('/crews').expect(500);
    assert.equal(res.body.data, null);
  });

  test('GET /crews/:id/members returns crew members', async () => {
    const { app } = await buildBulkRouter();
    const res = await request(app).get('/crews/crew-1/members').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data));
  });

  test('GET /crews/:id/members returns 404 for an unknown crew', async () => {
    const { app } = await buildBulkRouter();
    await request(app).get('/crews/crew-nonexistent/members').expect(404);
  });

  test('GET /crews/:id/members returns 400 for invalid crew ID', async () => {
    const { app } = await buildBulkRouter({
      sanitizeIdentifier: () => null,
    });
    const res = await request(app).get('/crews/%20/members').expect(400);
    assert.equal(res.body.data, null);
  });

  test('DELETE /crews/:id/members/:userId removes a member', async () => {
    const { app, deps } = await buildBulkRouter();
    const res = await request(app).delete('/crews/crew-1/members/user-2').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(deps.stores.crews.removeMember.mock.calls.length > 0);
  });

  test('DELETE /crews/:id/members/:userId writes the leave time that the crew money reads', async () => {
    const { app, deps } = await buildBulkRouter();
    const log = mock.fn(async (_entry: any) => 'act-1');
    deps.stores.activity = { log };
    await request(app).delete('/crews/crew-1/members/user-2').expect(200);
    assert.deepEqual(log.mock.calls.map((c) => c.arguments[0]), [
      { crewId: 'crew-1', userId: 'user-2', type: 'member-kicked' },
    ]);
  });

  test('DELETE /crews/:id/members/:userId drops the cached position and tells peers even without a sharing socket', async () => {
    const emitFn = mock.fn((..._args: any[]) => {});
    const io: any = {
      to: mock.fn((..._args: any[]) => ({ emit: emitFn })),
      in: mock.fn((..._args: any[]) => ({ fetchSockets: async () => [] })),
    };
    const redis: any = { hdel: mock.fn(async () => 1) };
    const emitter = { toCrew: (id: string, ...a: any[]) => io.to('crew:' + id).emit(...a), toRoom: (room: string, ...a: any[]) => io.to(room).emit(...a) };
    const { app } = await buildBulkRouter({ io, redis, emitter });

    await request(app).delete('/crews/crew-1/members/user-2').expect(200);

    assert.deepEqual(redis.hdel.mock.calls[0]!.arguments, ['loc:pos:crew-1', 'user-2']);
    const stopped = emitFn.mock.calls.find((c: any) => c.arguments[0] === 'location:peer-stopped');
    assert.deepEqual(stopped?.arguments[1], {
      _v: 1,
      crewId: 'crew-1',
      userId: 'user-2',
      reason: 'kicked',
    });
  });

  test('DELETE /crews/:id/members/:userId still tells peers once when the eviction fails', async () => {
    const emitFn = mock.fn((..._args: any[]) => {});
    const io: any = {
      to: mock.fn((..._args: any[]) => ({ emit: emitFn })),
      in: mock.fn((..._args: any[]) => ({ fetchSockets: async () => { throw new Error('redis down'); } })),
    };
    const emitter = { toCrew: (id: string, ...a: any[]) => io.to('crew:' + id).emit(...a), toRoom: (room: string, ...a: any[]) => io.to(room).emit(...a) };
    const { app } = await buildBulkRouter({ io, emitter });

    await request(app).delete('/crews/crew-1/members/user-2').expect(200);

    const stops = emitFn.mock.calls.filter((c: any) => c.arguments[0] === 'location:peer-stopped');
    assert.equal(stops.length, 1);
    assert.equal(stops[0]!.arguments[1].reason, 'kicked');
  });

  test('DELETE /crews/:id/members/:userId records crew name and username', async () => {
    const { app, deps } = await buildBulkRouter();
    await request(app).delete('/crews/crew-1/members/user-2').expect(200);
    const entry = deps.stores.auditLog.insert.mock.calls[0]!.arguments[0];
    assert.equal(entry.action, 'crew.member.removed');
    assert.equal(entry.targetType, 'user');
    assert.equal(entry.targetId, 'user-2');
    assert.deepEqual(JSON.parse(entry.detailsJson), {
      crewId: 'crew-1',
      crewName: 'Test Crew',
      targetUsername: 'bob',
    });
  });

  test('DELETE /crews/:id/members/:userId refuses to remove the owner', async () => {
    const { app, deps } = await buildBulkRouter();
    deps.stores.crews.getMember = mock.fn(async () => ({ userId: 'user-2', role: 'owner' }));
    const res = await request(app).delete('/crews/crew-1/members/user-2').expect(400);
    assert.equal(res.body.error.code, 'INVALID_INPUT');
    assert.equal(res.body.error.message, "The crew owner can't be removed. Delete the crew instead.");
    assert.equal(deps.stores.crews.removeMember.mock.calls.length, 0);
    assert.equal(deps.stores.auditLog.insert.mock.calls.length, 0);
  });

  test('DELETE /crews/:id/members/:userId returns 404 for missing member', async () => {
    const { app } = await buildBulkRouter();
    const res = await request(app).delete('/crews/crew-1/members/user-999').expect(404);
    assert.equal(res.body.data, null);
  });

  test('DELETE /crews/:id/members/:userId returns 400 for invalid IDs', async () => {
    const { app } = await buildBulkRouter({
      sanitizeIdentifier: () => null,
    });
    const res = await request(app).delete('/crews/%20/members/%20').expect(400);
    assert.equal(res.body.data, null);
  });

  test('DELETE /crews/:id deletes a crew', async () => {
    const { app, deps } = await buildBulkRouter();
    const res = await request(app).delete('/crews/crew-1').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(deps.stores.crews.delete.mock.calls.length > 0);
    assert.ok(deps.stores.auditLog.insert.mock.calls.length > 0);
  });

  test('DELETE /crews/:id emits crew:deleted with crewId and festivalId', async () => {
    // makeDeps().io has no .in(), so evictAllFromCrewRoom bails before emitting.
    // A local io mock with .in() exercises the real eviction broadcast.
    const emitFn = mock.fn((..._args: any[]) => {});
    const io: any = {
      to: mock.fn((..._args: any[]) => ({ emit: emitFn })),
      in: mock.fn((..._args: any[]) => ({ fetchSockets: async () => [] })),
    };
    const emitter = { toCrew: (id: string, ...a: any[]) => io.to('crew:' + id).emit(...a), toRoom: (room: string, ...a: any[]) => io.to(room).emit(...a) };
    const { app } = await buildBulkRouter({ io, emitter });

    await request(app).delete('/crews/crew-1').expect(200);

    assert.equal(io.to.mock.calls[0]!.arguments[0], 'crew:crew-1');
    assert.equal(emitFn.mock.calls[0]!.arguments[0], 'crew:deleted');
    assert.deepEqual(emitFn.mock.calls[0]!.arguments[1], { crewId: 'crew-1', festivalId: 'f1' });
  });

  test('DELETE /crews/:id returns 404 for missing crew', async () => {
    const { app } = await buildBulkRouter();
    const res = await request(app).delete('/crews/missing-crew').expect(404);
    assert.equal(res.body.data, null);
  });

  test('DELETE /crews/:id returns 400 for invalid crew ID', async () => {
    const { app } = await buildBulkRouter({
      sanitizeIdentifier: () => null,
    });
    const res = await request(app).delete('/crews/%20').expect(400);
    assert.equal(res.body.data, null);
  });
});

// =====================================================================
// admin.js (dashboard)
// =====================================================================
describe('routes/admin.js', () => {
  // admin.js requires sub-modules; mock their side-effects via deps
  async function buildAdminApp(overrides: any = {}) {
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    const deps = makeDeps(overrides);
    const router = createAdminRoutes(deps);
    return { app: buildApp(router), deps };
  }

  test('factory returns a router', async () => {
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    const deps = makeDeps();
    const router = createAdminRoutes(deps);
    assert.ok(router);
    assert.equal(typeof router.use, 'function');
  });

  test('GET /dashboard returns aggregated stats', async () => {
    const { app } = await buildAdminApp();
    const res = await request(app).get('/dashboard').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(res.body.data.stats);
    assert.ok(typeof res.body.data.stats.users === 'number');
    assert.ok(typeof res.body.data.stats.festivals === 'number');
    assert.ok(typeof res.body.data.stats.profiles === 'number');
    assert.ok(res.body.data.health);
    assert.ok(typeof res.body.data.health.uptime === 'number');
    assert.deepEqual(res.body.data.health.recent, { minutes: 15, requests: 0, serverErrors: 0 });
    assert.ok(res.body.data.recentActivity);
  });

  test('GET /dashboard labels each activity row and leaves out its network details', async () => {
    const deps = makeDeps();
    const row = {
      id: 'a1', action: 'festival.updated', actorType: 'admin', actorId: 'user-1', targetType: 'festival', targetId: 'f1',
      details: { name: 'Bonnaroo' }, requestId: 'req-1', status: 'success', createdAt: '2026-01-01',
    };
    deps.stores.auditLog.query = mock.fn(async () => ({
      rows: [{ ...row, detailsJson: { name: 'Bonnaroo' }, ip: '203.0.113.9', userAgent: 'curl' }],
      nextCursor: null,
    }));
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    const app = buildApp(createAdminRoutes(deps));

    const res = await request(app).get('/dashboard').expect(200);
    assert.deepEqual(res.body.data.recentActivity, [{ ...row, actorUsername: 'admin', targetLabel: 'Bonnaroo' }]);
  });

  test('GET /dashboard resolves activity usernames', async () => {
    const { app } = await buildAdminApp();
    const res = await request(app).get('/dashboard').expect(200);
    const activity = res.body.data.recentActivity;
    assert.ok(activity.length > 0);
    assert.ok(activity[0].actorUsername);
  });

  test('GET /dashboard keeps the status of each activity row so failures can be marked', async () => {
    const deps = makeDeps();
    deps.stores.auditLog.query = mock.fn(async () => ({
      rows: [
        { id: 'a1', action: 'festival.updated', actorType: 'admin', actorId: 'user-1', targetType: 'festival', targetId: 'f1', details: null, status: 'failure', createdAt: '2026-01-01' },
      ],
      nextCursor: null,
    }));
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    const app = buildApp(createAdminRoutes(deps));

    const res = await request(app).get('/dashboard').expect(200);
    assert.equal(res.body.data.recentActivity[0].status, 'failure');
  });

  test('GET /dashboard reports counts from the store without loading whole tables', async () => {
    const deps = makeDeps();
    deps.stores.users.count = mock.fn(async () => 7);
    deps.stores.festivals.count = mock.fn(async () => 4);
    deps.stores.profiles.countAll = mock.fn(async () => ({ profiles: 5, picks: 3 }));
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    const app = buildApp(createAdminRoutes(deps));

    const res = await request(app).get('/dashboard').expect(200);
    assert.deepEqual(res.body.data.stats, { users: 7, festivals: 4, profiles: 5, picks: 3 });
    assert.equal(deps.getUsers.mock.calls.length, 0);
    assert.equal(deps.getFestivals.mock.calls.length, 0);
  });

  test('GET /dashboard names only the people in the recent activity', async () => {
    const { app, deps } = await buildAdminApp();
    await request(app).get('/dashboard').expect(200);
    assert.deepEqual(deps.stores.users.getByIds.mock.calls[0].arguments[0], ['user-1']);
  });

  test('GET /dashboard returns 500 on error', async () => {
    const deps = makeDeps();
    deps.stores.users.count = mock.fn(async () => {
      throw new Error('fail');
    });
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    const res = await request(buildApp(createAdminRoutes(deps))).get('/dashboard').expect(500);
    assert.equal(res.body.data, null);
  });
});

// =====================================================================
// export.js
// =====================================================================
describe('routes/export.js', () => {
  // export.js spawns Worker threads; we need to handle that gracefully.
  // We'll test the presence endpoints and the error paths, which don't need workers.

  async function buildExportApp(overrides: any = {}) {
    const { default: createExportRoutes } = await import('../routes/export.js');
    const deps = makeDeps(overrides);
    const router = createExportRoutes(deps);
    return { app: buildApp(router), deps, router };
  }

  test('factory returns a router', async () => {
    const { default: createExportRoutes } = await import('../routes/export.js');
    const deps = makeDeps();
    const router = createExportRoutes(deps);
    assert.ok(router);
    assert.equal(typeof router.use, 'function');
  });

  test('GET /export/:festivalId/:profileId returns 400 for invalid IDs', async () => {
    const deps = makeDeps();
    deps.sanitizeIdentifier = () => null;
    const { default: createExportRoutes } = await import('../routes/export.js');
    const router = createExportRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/export/%20/%20').expect(400);
    assert.equal(res.body.data, null);
  });

  test('GET /export/:festivalId/:profileId returns 404 for missing festival', async () => {
    const { app } = await buildExportApp();
    const res = await request(app).get('/export/missing/p1').expect(404);
    assert.equal(res.body.data, null);
  });
});

// =====================================================================
// notifications.js
// =====================================================================
describe('routes/notifications.js', () => {
  async function buildNotifApp(overrides: any = {}) {
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    // The real middleware and schemas: they reject bad bodies, not the handlers.
    const deps = makeDeps({ validate, schemas, ...overrides });
    const router = createNotificationRoutes(deps);
    return { app: buildApp(router), deps };
  }

  test('factory returns a router', async () => {
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const deps = makeDeps();
    const router = createNotificationRoutes(deps);
    assert.ok(router);
    assert.equal(typeof router.use, 'function');
  });

  test('POST /token registers a device push token', async () => {
    const { app, deps } = await buildNotifApp();
    const res = await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(30), platform: 'android', deviceName: 'Pixel' })
      .expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.success, true);
    assert.ok(res.body.data.id);
    assert.ok(deps.stores.deviceTokens.register.mock.calls.length > 0);
  });

  test('POST /token passes localRemindersFestivalId with present=true', async () => {
    const { app, deps } = await buildNotifApp();
    await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(30), platform: 'android', localRemindersFestivalId: 'fest-1' })
      .expect(200);
    const arg = (deps.stores.deviceTokens.register.mock.calls as any[])[0]!.arguments[0];
    assert.equal(arg.localRemindersFestivalId, 'fest-1');
    assert.equal(arg.localRemindersPresent, true);
  });

  test('POST /token without localRemindersFestivalId passes present=false', async () => {
    const { app, deps } = await buildNotifApp();
    await request(app).post('/token').send({ token: 'a'.repeat(30), platform: 'android' }).expect(200);
    const arg = (deps.stores.deviceTokens.register.mock.calls as any[])[0]!.arguments[0];
    assert.equal(arg.localRemindersPresent, false);
  });

  test('POST /token passes localRemindersCoversUntil to the store', async () => {
    const { app, deps } = await buildNotifApp();
    await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(30), platform: 'android', localRemindersFestivalId: 'fest-1', localRemindersCoversUntil: 1790000000000 })
      .expect(200);
    const arg = (deps.stores.deviceTokens.register.mock.calls as any[])[0]!.arguments[0];
    assert.equal(arg.localRemindersCoversUntil, 1790000000000);
  });

  test('pushToken schema rejects a non-integer or negative localRemindersCoversUntil', async () => {
    const { pushTokenSchema } = await import('../lib/schemas.js');
    const base = { token: 'a'.repeat(30), platform: 'android' as const };
    assert.equal(pushTokenSchema.safeParse({ ...base, localRemindersCoversUntil: 1.5 }).success, false);
    assert.equal(pushTokenSchema.safeParse({ ...base, localRemindersCoversUntil: -1 }).success, false);
    assert.equal(pushTokenSchema.safeParse({ ...base, localRemindersCoversUntil: null }).success, true);
  });

  test('pushToken schema rejects a 129-character localRemindersFestivalId', async () => {
    const { pushTokenSchema } = await import('../lib/schemas.js');
    const base = { token: 'a'.repeat(30), platform: 'android' as const };
    assert.equal(pushTokenSchema.safeParse({ ...base, localRemindersFestivalId: 'f'.repeat(129) }).success, false);
    assert.equal(pushTokenSchema.safeParse({ ...base, localRemindersFestivalId: 'f'.repeat(128) }).success, true);
    assert.equal(pushTokenSchema.safeParse({ ...base, localRemindersFestivalId: null }).success, true);
  });

  test('POST /token returns 400 for a 129-character localRemindersFestivalId', async () => {
    const { app, deps } = await buildNotifApp();
    const res = await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(30), platform: 'android', localRemindersFestivalId: 'f'.repeat(129) })
      .expect(400);
    assert.equal(res.body.data, null);
    assert.equal(deps.stores.deviceTokens.register.mock.calls.length, 0);
  });

  test('POST /token rejects short token', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).post('/token').send({ token: 'short', platform: 'web' }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('POST /token rejects empty token', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app)
      .post('/token')
      .send({ token: '                              ', platform: 'web' })
      .expect(400);
    assert.equal(res.body.data, null);
  });

  test('POST /token rejects invalid platform', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(30), platform: 'windows' })
      .expect(400);
    assert.equal(res.body.data, null);
  });

  test('POST /token rejects token with control characters', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(20) + '\x00' + 'b'.repeat(10), platform: 'web' })
      .expect(400);
    assert.equal(res.body.data, null);
  });

  test('POST /token rejects token belonging to another user', async () => {
    const deps = makeDeps();
    deps.stores.deviceTokens.getTokenOwner = mock.fn(async () => ({ userId: 'other-user' }));
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(30), platform: 'android' })
      .expect(400);
    assert.equal(res.body.data, null);
  });

  test('POST /token evicts oldest token when at cap', async () => {
    const deps = makeDeps();
    const existingTokens = Array.from({ length: 10 }, (_, i) => ({ token: `tok-${i}`, userId: 'user-1' }));
    deps.stores.deviceTokens.listByUser = mock.fn(async () => existingTokens);
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(30), platform: 'android' })
      .expect(200);
    assert.equal(res.body.error, null);
    assert.ok(deps.stores.deviceTokens.unregister.mock.calls.length > 0);
  });

  test('POST /token at cap keeps every device when the token is already registered', async () => {
    const deps = makeDeps();
    const existingTokens = Array.from({ length: 10 }, (_, i) => ({ token: `known-device-token-${i}`, userId: 'user-1' }));
    deps.stores.deviceTokens.listByUser = mock.fn(async () => existingTokens);
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    await request(app).post('/token').send({ token: existingTokens[3]!.token, platform: 'android' }).expect(200);
    assert.equal(deps.stores.deviceTokens.unregister.mock.calls.length, 0);
    assert.equal(deps.stores.deviceTokens.register.mock.calls.length, 1);
  });

  test('POST /token handles UNIQUE constraint gracefully', async () => {
    const deps = makeDeps();
    deps.stores.deviceTokens.register = mock.fn(async () => {
      throw new Error('UNIQUE constraint failed');
    });
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app)
      .post('/token')
      .send({ token: 'a'.repeat(30), platform: 'android' })
      .expect(200);
    assert.equal(res.body.error, null);
  });

  test('DELETE /token unregisters a device token', async () => {
    const { app, deps } = await buildNotifApp();
    const res = await request(app).delete('/token').send({ token: 'my-token-to-delete' }).expect(200);
    assert.equal(res.body.error, null);
    assert.ok(deps.stores.deviceTokens.unregister.mock.calls.length > 0);
  });

  test('DELETE /token rejects missing token', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).delete('/token').send({}).expect(400);
    assert.equal(res.body.data, null);
  });

  test('GET /prefs returns notification preferences', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).get('/prefs').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(typeof res.body.data.crewUpdates !== 'undefined');
  });

  test('POST /read marks notifications as read for a festival', async () => {
    const { app, deps } = await buildNotifApp();
    const res = await request(app).post('/read').send({ festivalId: 'f1' }).expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.badgeCount, 0);
    assert.ok(deps.stores.notificationCounts.reset.mock.calls.length > 0);
  });

  test('POST /read marks all notifications as read when no festivalId', async () => {
    const { app, deps } = await buildNotifApp();
    const res = await request(app).post('/read').send({}).expect(200);
    assert.equal(res.body.error, null);
    assert.ok(deps.stores.notificationCounts.resetAll.mock.calls.length > 0);
  });

  test('POST /read returns 400 for invalid festival ID', async () => {
    const deps = makeDeps();
    deps.sanitizeIdentifier = () => null;
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).post('/read').send({ festivalId: '   ' }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('GET /history returns notification history', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).get('/history').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data));
    assert.ok(res.body.meta);
  });

  test('PUT /prefs updates notification preferences', async () => {
    const { app, deps } = await buildNotifApp();
    const res = await request(app).put('/prefs').send({ crewUpdates: false }).expect(200);
    assert.equal(res.body.error, null);
    assert.ok(deps.stores.notificationPrefs.upsert.mock.calls.length > 0);
  });

  test('PATCH /prefs updates notification preferences', async () => {
    const { app, deps } = await buildNotifApp();
    const res = await request(app).patch('/prefs').send({ setReminders: true }).expect(200);
    assert.equal(res.body.error, null);
    assert.ok(deps.stores.notificationPrefs.upsert.mock.calls.length > 0);
  });

  test('two overlapping PUT /prefs both keep their change (database)', { skip }, async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    const { notificationPrefs } = createNotificationsStore(pool, {});
    // Each request's first read waits for the other's, so a read-and-merge save would write back stale values.
    let reads = 0;
    let bothRead = () => {};
    const barrier = new Promise<void>((resolve) => { bothRead = resolve; });
    const { app, deps } = await buildNotifApp();
    deps.stores.notificationPrefs = {
      upsert: notificationPrefs.upsert,
      get: async (userId: string) => {
        const prefs = await notificationPrefs.get(userId);
        if (++reads === 2) bothRead();
        await barrier;
        return prefs;
      },
    };
    await pool.query("INSERT INTO users (id, username, created_at) VALUES ('user-1', 'prefs-race', NOW())");
    try {
      await Promise.all([
        request(app).put('/prefs').send({ crewUpdates: false }).expect(200),
        request(app).put('/prefs').send({ wrapReady: false }).expect(200),
      ]);
      const saved = await notificationPrefs.get('user-1');
      assert.equal(saved.crewUpdates, 0);
      assert.equal(saved.wrapReady, 0);
      assert.equal(saved.setReminders, 1, 'a first save leaves the other switches opted in');
    } finally {
      await pool.query("DELETE FROM notification_preferences WHERE user_id = 'user-1'");
      await pool.query("DELETE FROM users WHERE id = 'user-1'");
      await pool.end();
    }
  });

  test('PUT /prefs rejects unknown fields', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).put('/prefs').send({ unknownField: true }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('PUT /prefs rejects empty body', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).put('/prefs').send({}).expect(400);
    assert.equal(res.body.data, null);
  });

  test('PUT /prefs validates dndStart format', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).put('/prefs').send({ dndStart: 'invalid' }).expect(400);
    assert.equal(res.body.data, null);
    assert.ok(res.body.error.message.includes('HH:MM'));
  });

  test('PUT /prefs validates dndEnd format', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).put('/prefs').send({ dndEnd: '25:00' }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('PUT /prefs allows null dndStart/dndEnd to clear', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).put('/prefs').send({ dndStart: null, dndEnd: null }).expect(200);
    assert.equal(res.body.error, null);
  });

  test('PUT /prefs rejects empty string dndStart/dndEnd; only null clears', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).put('/prefs').send({ dndStart: '', dndEnd: '' }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('PUT /prefs accepts valid HH:MM dndStart', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).put('/prefs').send({ dndStart: '22:00' }).expect(200);
    assert.equal(res.body.error, null);
  });

  test('GET /topics/:festivalId returns topic subscriptions', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).get('/topics/f1').expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.crew, true);
    assert.equal(res.body.data.schedule, false);
  });

  test('GET /topics/:festivalId returns defaults when no subscriptions exist', async () => {
    const deps = makeDeps();
    deps.stores.topicSubscriptions.getForUser = mock.fn(async () => ({}));
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/topics/f1').expect(200);
    assert.equal(res.body.data.crew, true);
    assert.equal(res.body.data.schedule, true);
  });

  test('GET /topics/:festivalId returns 403 when not a member', async () => {
    const deps = makeDeps();
    deps.stores.profiles.readByUserAndFestival = mock.fn(async () => null);
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/topics/f1').expect(403);
    assert.equal(res.body.data, null);
  });

  test('GET /topics/:festivalId returns 400 for invalid ID', async () => {
    const deps = makeDeps();
    deps.sanitizeIdentifier = () => null;
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).get('/topics/%20').expect(400);
    assert.equal(res.body.data, null);
  });

  test('PUT /topics/:festivalId updates topic subscriptions', async () => {
    const { app, deps } = await buildNotifApp();
    const res = await request(app).put('/topics/f1').send({ crew: false, schedule: true }).expect(200);
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.crew, false);
    assert.equal(res.body.data.schedule, true);
    assert.ok(deps.stores.topicSubscriptions.setSubscription.mock.calls.length >= 2);
  });

  test('PUT /topics/:festivalId returns 400 for no valid topics', async () => {
    const { app } = await buildNotifApp();
    const res = await request(app).put('/topics/f1').send({ invalidTopic: true }).expect(400);
    assert.equal(res.body.data, null);
  });

  test('PUT /topics/:festivalId returns 403 when not a member', async () => {
    const deps = makeDeps();
    deps.stores.profiles.readByUserAndFestival = mock.fn(async () => null);
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).put('/topics/f1').send({ crew: false }).expect(403);
    assert.equal(res.body.data, null);
  });

  test('PUT /topics/:festivalId returns 400 for invalid festival ID', async () => {
    const deps = makeDeps();
    deps.sanitizeIdentifier = () => null;
    const { default: createNotificationRoutes } = await import('../routes/notifications.js');
    const router = createNotificationRoutes(deps);
    const app = buildApp(router);

    const res = await request(app).put('/topics/%20').send({ crew: true }).expect(400);
    assert.equal(res.body.data, null);
  });
});

// =====================================================================
// admin.js — GET /growth (anonymous sign-up counts, migration 070)
// =====================================================================
describe('routes/admin.js — GET /growth', () => {
  test('GET /growth returns sign-ups by ref, follows, followers, people reached by news pushes and emails, and held pushes, read-only', async () => {
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    const deps = makeDeps();
    const queries: any[] = [];
    deps.stores.pool.query = mock.fn(async (sql: string) => {
      queries.push(sql);
      if (sql.includes('signup_ref_counts')) return { rows: [{ day: '2026-11-01', ref: 'share-festival', signups: 2 }] };
      if (sql.includes('notification_log')) {
        return {
          rows: [
            { type: 'lineup_drop', channel: 'email', count: 3 },
            { type: 'lineup_drop', channel: 'held', count: 2 },
            { type: 'lineup_drop', channel: 'push', count: 5 },
          ],
        };
      }
      if (/GROUP BY\s+1,\s+2,\s+3/.test(sql)) return { rows: [{ day: '2026-11-01', festivalId: 'f1', festivalName: 'Fest', follows: 4 }] };
      if (sql.includes('festival_follows')) return { rows: [{ festivalId: 'f1', festivalName: 'Fest', followers: 9 }] };
      return { rows: [] };
    });
    const app = buildApp(createAdminRoutes(deps));

    const res = await request(app).get('/growth?days=14').expect(200);

    assert.deepEqual(res.body.data.signupsByRef, [{ day: '2026-11-01', ref: 'share-festival', signups: 2 }]);
    assert.equal(res.body.data.followsPerDay[0].follows, 4);
    assert.equal(res.body.data.followers[0].followers, 9);
    assert.deepEqual(res.body.data.newsPushes, [{ type: 'lineup_drop', count: 5 }]);
    assert.deepEqual(res.body.data.newsEmails, [{ type: 'lineup_drop', count: 3 }]);
    assert.deepEqual(res.body.data.newsHeld, [{ type: 'lineup_drop', count: 2 }]);
    assert.equal(Number(res.body.data.days), 14);
    assert.equal(queries.length, 4);
    for (const sql of queries) assert.doesNotMatch(sql, /(INSERT|UPDATE|DELETE)/i);
    const newsCall = (deps.stores.pool.query.mock.calls as any[]).find((c) => c.arguments[0].includes('notification_log'));
    assert.deepEqual(newsCall.arguments[1][1], ['lineup_drop', 'set_times_out', 'days_out']);
    assert.match(newsCall.arguments[0], /COUNT\(DISTINCT user_id\)/);
    assert.match(newsCall.arguments[0], /created_at >= CURRENT_DATE/);
  });

  test('GET /growth is admin-only and reports a query failure as 500', async () => {
    const { default: createAdminRoutes } = await import('../routes/admin.js');
    const denied = makeDeps({
      adminAuth: (_req: any, res: any) => res.status(403).json({ data: null, error: { code: 'FORBIDDEN' } }),
    });
    denied.stores.pool.query = mock.fn(async () => ({ rows: [] }));
    await request(buildApp(createAdminRoutes(denied))).get('/growth').expect(403);
    assert.equal(denied.stores.pool.query.mock.calls.length, 0);

    const failing = makeDeps();
    failing.stores.pool.query = mock.fn(async () => {
      throw new Error('db down');
    });
    await request(buildApp(createAdminRoutes(failing))).get('/growth').expect(500);
  });

  test('defaults to 30 days and rejects an out-of-range window with the real schema', async () => {
    const { adminRefCountsQuery } = await import('../lib/schemas.js');
    assert.equal(adminRefCountsQuery.parse({}).days, 30);
    assert.equal(adminRefCountsQuery.safeParse({ days: '0' }).success, false);
    assert.equal(adminRefCountsQuery.safeParse({ days: '366' }).success, false);
  });
});
