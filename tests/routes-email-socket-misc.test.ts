import assert from 'node:assert/strict';
import { describe, test, mock, beforeEach } from 'node:test';
import crypto from 'crypto';
import express from 'express';
import request from 'supertest';
import { ioEmitter } from './_io-emitter';
import createFestivalsStore from '../lib/db/stores/festivals.js';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response.js';

// ════════════════════════════════════════════════════════════════════════════
// Shared mock factory
// ════════════════════════════════════════════════════════════════════════════

const noop = () => {};
const noopAsync = async () => {};
const noopMw = (_req: any, _res: any, next: any) => next();

function makeLog() {
  return { info: noop, warn: noop, error: noop, debug: noop };
}

function makeIo(overrides: any = {}) {
  const emitFn = mock.fn();
  return {
    to: () => ({ emit: emitFn }),
    of: () => ({ to: () => ({ emit: emitFn }) }),
    in: () => ({ fetchSockets: async () => [] }),
    sockets: { adapter: { rooms: new Map() } },
    engine: { clientsCount: 1 },
    on: mock.fn(),
    ...overrides,
    _emit: emitFn,
  };
}

function makePool(queryResult = { rows: [] }) {
  return { query: mock.fn(async () => queryResult) };
}

function baseDeps(overrides: any = {}) {
  const io = makeIo();
  const deps: any = {
    express,
    config: {
      NODE_ENV: 'test',
      PUBLIC_ORIGIN: 'http://localhost:3000',
      MAX_USERS: 100,
      EMAIL_VERIFY_TOKEN_TTL_HOURS: 24,
      SOCKET_JOIN_RATE_LIMIT: 100,
      SOCKET_LEAVE_RATE_LIMIT: 100,
      MAX_HEAP_BYTES: 2_000_000_000,
      ROOM_CAPACITY_LIMIT: 1000,
      USER_SESSION_COOKIE: 'session',
      APPLE_TEAM_ID: 'ABCDEFGHIJ',
      ANDROID_CERT_FINGERPRINTS: 'AA:BB:CC:DD',
    },
    log: makeLog(),
    sendSuccess,
    sendError,
    ErrorCodes,
    userAuth: (req: any, _res: any, next: any) => {
      req.user = { userId: 'user-1' };
      next();
    },
    adminAuth: noopMw,
    rateLimit: () => noopMw,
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
    schemas: {
      forgotPassword: {},
      resetPasswordPublic: {},
      crewIdParams: {},
      crewIdMpIdParams: {},
      crewIdPollIdParams: {},
      crewIdExpenseIdParams: {},
      crewHomeBase: {},
      meetingPointCreate: {},
      meetingPointUpdate: {},
      pollCreate: {},
      pollVote: {},
      expenseCreate: {},
      expenseUpdate: {},
      expenseCurrency: {},
      expenseConfirm: {},
      expenseRemind: {},
      expenseSettleFull: {},
      ratingCreate: {},
      festivalIdParams: {},
      paginationQuery: { parse: () => ({ cursor: null, limit: 20 }) },
    },
    sanitizeString: (s: any) => (s || '').trim(),
    sanitizeIdentifier: (s: any) => (s || '').trim(),
    createOpaqueId: () => 'opaque-123',
    io,
    stores: { pool: makePool() },
    pool: makePool(),
    state: {
      onlineUsers: new Map(),
      rateLimits: new Map(),
      metrics: { socketConnections: 0, peakConnections: 0, socketDisconnections: 0, socketErrors: 0 },
      timers: [],
    },
    emitter: {
      ...ioEmitter(io),
      crewExpenseAdded: noop,
      crewExpenseDeleted: noop,
    },
    ...overrides,
  };
  deps.festivalAccess = ({ param = 'id' }: any = {}) => (req: any, res: any, next: any) => {
    req.festivalId = req.params[param];
    return deps.adminAuth(req, res, next);
  };
  return deps;
}

function mountApp(router: any, prefix = '') {
  const app = express();
  app.use(express.json());
  app.use(express.text());
  if (prefix) {
    app.use(prefix, router);
  } else {
    app.use(router);
  }
  return app;
}

// ════════════════════════════════════════════════════════════════════════════
// 1. email-auth.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/email-auth', () => {
  // Mock the external modules that email-auth requires internally
  let createEmailAuthRoutes: any;

  // We need to handle the internal require of lib/email.
  // These modules exist on disk so they'll load, but their email-sending
  // functions will fail gracefully without valid config.

  function makeEmailTokensStore() {
    return {
      findUserByEmail: mock.fn(async () => null),
      invalidateResetTokens: mock.fn(noopAsync),
      createResetToken: mock.fn(noopAsync),
      consumeVerificationToken: mock.fn(async () => null),
      updateUserEmail: mock.fn(noopAsync),
      checkEmailExists: mock.fn(async () => false),
      createVerificationToken: mock.fn(noopAsync),
      replaceVerificationToken: mock.fn(noopAsync),
      invalidateVerificationTokens: mock.fn(noopAsync),
      invalidateTokensForEmail: mock.fn(noopAsync),
      invalidatePendingEmailChanges: mock.fn(noopAsync),
      findResetToken: mock.fn(async () => null),
      consumeResetToken: mock.fn(async () => null),
    };
  }

  function buildEmailAuthDeps(overrides: any = {}) {
    const storePool = makePool();
    const emailTokens = makeEmailTokensStore();
    return baseDeps({
      hashPassword: mock.fn(async () => 'hashed-pw'),
      verifyPassword: mock.fn(async () => true),
      validatePasswordStrength: mock.fn(() => true),
      // email-auth reset-password gates on checkPasswordPolicy (destructured from
      // deps); default to "acceptable" and let the weak-password test override.
      checkPasswordPolicy: mock.fn(() => null),
      invalidateUserSessions: mock.fn(noopAsync),
      disconnectUserSockets: mock.fn(noop),
      getUserById: mock.fn(async () => ({
        id: 'user-1',
        username: 'alice',
        email: 'alice@test.com',
        emailVerifiedAt: null,
        passwordHash: 'hashed-pw',
      })),
      invalidateUserCache: mock.fn(noop),
      createAuditLog: mock.fn(() => ({ action: 'user_reset_password' })),
      getRequestIp: mock.fn(() => '127.0.0.1'),
      createOpaqueId: () => 'opaque-id',
      _hashSessionToken: mock.fn((t) => t),
      stores: { pool: storePool, users: { update: mock.fn(noopAsync) }, emailTokens },
      pool: storePool,
      ...overrides,
    });
  }

  test('POST /forgot-password — returns success even when user not found (anti-enumeration)', async () => {
    const deps = buildEmailAuthDeps();
    // findUserByEmail returns null by default (user not found)
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).post('/forgot-password').send({ email: 'nobody@test.com' }).expect(200);

    assert.equal(res.body.error, null);
    assert.match(res.body.data.message, /reset link/i);
  });

  test('POST /forgot-password — sends reset email when user exists', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.findUserByEmail = mock.fn(async () => ({
      id: 'user-1',
      username: 'alice',
      email: 'alice@test.com',
    }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).post('/forgot-password').send({ email: 'alice@test.com' }).expect(200);

    assert.equal(res.body.error, null);
    assert.ok(deps.stores.emailTokens.invalidateResetTokens.mock.calls.length >= 1);
  });

  test('POST /forgot-password — a failed send logs at warn with a reason and answers exactly like a success', async () => {
    const warn = mock.fn();
    const known = buildEmailAuthDeps({ log: { ...makeLog(), warn } });
    known.stores.emailTokens.findUserByEmail = mock.fn(async () => ({ id: 'user-1', username: 'alice', email: 'alice@test.com' }));
    const unknown = buildEmailAuthDeps();
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;

    // No RESEND_API_KEY in this config, so the send fails.
    const failed = await request(mountApp(createEmailAuthRoutes(known))).post('/forgot-password').send({ email: 'alice@test.com' });
    const noAccount = await request(mountApp(createEmailAuthRoutes(unknown))).post('/forgot-password').send({ email: 'nobody@test.com' });

    assert.equal(failed.status, noAccount.status);
    assert.deepEqual(failed.body, noAccount.body);
    const call = warn.mock.calls.find((c: any) => c.arguments[0] === 'forgot-password:email-failed');
    assert.ok(call, 'expected a warn-level forgot-password:email-failed');
    assert.deepEqual(call.arguments[1], { userId: 'user-1', reason: 'RESEND_API_KEY not configured' });
    assert.ok(!JSON.stringify(warn.mock.calls).includes('alice@test.com'), 'the address must not be logged at warn');
  });

  test('POST /forgot-password — a null rejection from the detached send is logged without throwing', async () => {
    const error = mock.fn();
    const deps = buildEmailAuthDeps({ log: { ...makeLog(), error } });
    deps.stores.emailTokens.findUserByEmail = mock.fn(() => Promise.reject(null));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
      await request(mountApp(createEmailAuthRoutes(deps))).post('/forgot-password').send({ email: 'null@test.com' }).expect(200);
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
    assert.equal(unhandled.length, 0, 'the detached catch must not throw');
    assert.ok(error.mock.calls.some((c: any) => c.arguments[0] === 'forgot-password failed'));
  });

  test('POST /forgot-password — answers before the lookup and send finish, so latency does not reveal an account (SEC-FORGOT-TIMING)', async () => {
    const known = buildEmailAuthDeps();
    known.stores.emailTokens.findUserByEmail = mock.fn(
      () => new Promise((resolve) => setTimeout(() => resolve({ id: 'user-1', username: 'alice', email: 'alice@test.com' }), 600)),
    );
    const unknown = buildEmailAuthDeps();
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;

    const timed = async (deps: any, email: string) => {
      const start = Date.now();
      await request(mountApp(createEmailAuthRoutes(deps))).post('/forgot-password').send({ email }).expect(200);
      return Date.now() - start;
    };
    const knownMs = await timed(known, 'alice@test.com');
    const unknownMs = await timed(unknown, 'nobody@test.com');

    assert.ok(knownMs < 300, `known email took ${knownMs} ms, it waited on the lookup`);
    assert.ok(unknownMs < 150, `unknown email took ${unknownMs} ms, it still sleeps`);
    // The detached work still finishes.
    await new Promise((resolve) => setTimeout(resolve, 800));
    assert.ok(known.stores.emailTokens.invalidateResetTokens.mock.calls.length >= 1);
  });

  test('POST /forgot-password — a failure in the detached work is logged and the answer stays 200', async () => {
    const error = mock.fn();
    const deps = buildEmailAuthDeps({ log: { ...makeLog(), error } });
    deps.stores.emailTokens.findUserByEmail = mock.fn(async () => {
      throw new Error('db down');
    });
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;

    await request(mountApp(createEmailAuthRoutes(deps))).post('/forgot-password').send({ email: 'alice@test.com' }).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(error.mock.calls.some((c: any) => c.arguments[0] === 'forgot-password failed'));
  });

  test('POST /forgot-password — the request log line carries the user id, not the address (SEC-LOG-PII)', async () => {
    const info = mock.fn();
    const deps = buildEmailAuthDeps({ log: { ...makeLog(), info } });
    deps.stores.emailTokens.findUserByEmail = mock.fn(async () => ({ id: 'user-1', username: 'alice', email: 'alice@test.com' }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;

    await request(mountApp(createEmailAuthRoutes(deps))).post('/forgot-password').send({ email: 'alice@test.com' }).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const line = info.mock.calls.find((c: any) => c.arguments[0] === 'forgot-password:requested');
    assert.ok(line, 'expected the forgot-password:requested line');
    assert.deepEqual(line.arguments[1], { userId: 'user-1' });
  });

  test('POST /forgot-password — per-email rate limit kicks in after 3 attempts', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.findUserByEmail = mock.fn(async () => ({
      id: 'u1',
      username: 'bob',
      email: 'bob@test.com',
    }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    // First 3 requests pass through the passwordResetRateLimit middleware
    for (let i = 0; i < 3; i++) {
      const res = await request(app).post('/forgot-password').send({ email: 'ratelimit-test@test.com' }).expect(200);
      assert.equal(res.body.error, null);
    }
    // 4th request exceeds the per-email limiter (3/hour) and gets 429
    const res = await request(app).post('/forgot-password').send({ email: 'ratelimit-test@test.com' }).expect(429);
    assert.equal(res.body.data, null);
  });

  test('GET /verify-email — rejects invalid token format', async () => {
    const deps = buildEmailAuthDeps();
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).get('/verify-email?token=short').expect(400);

    assert.match(res.text, /not valid/i);
  });

  test('GET /verify-email — rejects missing token', async () => {
    const deps = buildEmailAuthDeps();
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).get('/verify-email').expect(400);

    assert.match(res.text, /not valid/i);
  });

  test('POST /verify-email — returns error for expired/used token', async () => {
    const deps = buildEmailAuthDeps();
    // consumeVerificationToken returns null by default (expired/used)
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const validHex = 'a'.repeat(64);
    const res = await request(app).post('/verify-email').send({ token: validHex }).expect(400);

    assert.match(res.body.error.message, /expired|already been used/i);
  });

  test('GET /verify-email — a browser GET with a well-formed token redirects and consumes nothing', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.consumeVerificationToken = mock.fn(async () => ({
      id: 'tok-1',
      user_id: 'user-1',
      email: 'alice@test.com',
    }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const app = mountApp(createEmailAuthRoutes(deps));

    const validHex = 'd'.repeat(64);
    const res = await request(app).get(`/verify-email?token=${validHex}`).set('Accept', 'text/html').expect(302);

    assert.equal(res.headers.location, `/verify-email?token=${validHex}`);
    assert.equal(deps.stores.emailTokens.consumeVerificationToken.mock.calls.length, 0, 'a link prefetch must not burn the token');
  });

  test('POST /verify-email — consumes the token and returns JSON', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.consumeVerificationToken = mock.fn(async () => ({
      id: 'tok-1',
      user_id: 'user-1',
      email: 'alice@test.com',
    }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const app = mountApp(createEmailAuthRoutes(deps));

    const res = await request(app).post('/verify-email').send({ token: 'e'.repeat(64) }).expect(200);

    assert.equal(res.body.data.verified, true);
    assert.equal(res.body.data.sessionsRevoked, false);
    assert.equal(deps.stores.emailTokens.consumeVerificationToken.mock.calls.length, 1);
  });

  test('POST /verify-email — confirming the address already on file does not sign the user out', async () => {
    const deps = buildEmailAuthDeps();
    // getUserById reports alice@test.com, so this token re-confirms the address
    // the account already holds: a signup/resend confirmation, not a move.
    deps.stores.emailTokens.consumeVerificationToken = mock.fn(async () => ({
      id: 'tok-1',
      user_id: 'user-1',
      email: 'alice@test.com',
    }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const validHex = 'b'.repeat(64);
    const res = await request(app).post('/verify-email').send({ token: validHex }).expect(200);

    assert.equal(res.body.data.verified, true);
    assert.ok(deps.invalidateUserCache.mock.calls.length >= 1);
    assert.equal(deps.invalidateUserSessions.mock.calls.length, 0, 'nothing moved, so nothing to revoke');
  });

  test('GET /verify-email — moving the login identity revokes sessions and sockets', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.consumeVerificationToken = mock.fn(async () => ({
      id: 'tok-1',
      user_id: 'user-1',
      email: 'moved@test.com',
    }));
    deps.stores.refreshTokens = { revokeAll: mock.fn(noopAsync) };
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const validHex = 'b'.repeat(64);
    const res = await request(app).get(`/verify-email?token=${validHex}`).set('Accept', 'application/json').expect(200);

    assert.equal(res.body.data.sessionsRevoked, true);
    assert.equal(deps.invalidateUserSessions.mock.calls.length, 1);
    assert.equal(deps.stores.refreshTokens.revokeAll.mock.calls.length, 1);
    assert.equal(deps.disconnectUserSockets.mock.calls.length, 1);
  });

  test('GET /verify-email — 409, not 500, when the address was taken in the meantime', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.consumeVerificationToken = mock.fn(async () => ({
      id: 'tok-1',
      user_id: 'user-1',
      email: 'taken@test.com',
    }));
    deps.stores.emailTokens.updateUserEmail = mock.fn(async () => {
      const err: any = new Error('duplicate key value violates unique constraint "idx_users_email"');
      err.code = '23505';
      throw err;
    });
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const validHex = 'b'.repeat(64);
    const res = await request(app).get(`/verify-email?token=${validHex}`).set('Accept', 'application/json').expect(409);

    assert.equal(res.body.error.code, 'ALREADY_EXISTS');
    assert.match(res.body.error.message, /in use by another account/i);
  });

  test('GET /verify-email — returns JSON for application/json clients', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.consumeVerificationToken = mock.fn(async () => ({
      id: 'tok-1',
      user_id: 'user-1',
      email: 'verified@test.com',
    }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const validHex = 'b'.repeat(64);
    const res = await request(app).get(`/verify-email?token=${validHex}`).set('Accept', 'application/json').expect(200);

    assert.ok(res.headers['content-type']?.includes('application/json'));
    assert.equal(res.body.error, null);
    assert.equal(res.body.data.verified, true);
    assert.equal(res.body.data.email, 'verified@test.com');
  });

  test('GET /verify-email — returns JSON error for application/json clients with bad token', async () => {
    const deps = buildEmailAuthDeps();
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).get('/verify-email?token=short').set('Accept', 'application/json').expect(400);

    assert.ok(res.headers['content-type']?.includes('application/json'));
    assert.equal(res.body.data, null);
    assert.match(res.body.error.message, /invalid/i);
  });

  test('GET /verify-email — serves HTML (with text/html content-type) to browsers', async () => {
    const deps = buildEmailAuthDeps();
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app)
      .get('/verify-email?token=short')
      .set('Accept', 'text/html,application/xhtml+xml')
      .expect(400);

    assert.ok(res.headers['content-type']?.includes('text/html'));
    assert.match(res.text, /not valid/i);
  });

  test('POST /verify-email — returns 500 on DB error', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.consumeVerificationToken = mock.fn(async () => {
      throw new Error('DB fail');
    });
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const validHex = 'c'.repeat(64);
    const res = await request(app).post('/verify-email').send({ token: validHex }).expect(500);

    assert.match(res.body.error.message, /wrong/i);
  });

  test('POST /update-email — the route is not mounted at all', async () => {
    const deps = buildEmailAuthDeps();
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    // The handler wrote the submitted address straight to users.email with
    // email_verified_at NULL. It is gone; POST /api/v1/account/email replaces it.
    await request(app).post('/update-email').send({ email: 'new@test.com', password: 'correct' }).expect(404);
    assert.equal(deps.stores.emailTokens.updateUserEmail.mock.calls.length, 0);
  });

  test('POST /resend-verification — rejects when already verified', async () => {
    const deps = buildEmailAuthDeps();
    deps.getUserById = mock.fn(async () => ({
      id: 'user-1',
      username: 'alice',
      email: 'alice@test.com',
      emailVerifiedAt: new Date().toISOString(),
    }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).post('/resend-verification').expect(400);

    assert.match(res.body.error.message, /already verified/i);
  });

  test('POST /resend-verification — rejects when no email on file', async () => {
    const deps = buildEmailAuthDeps();
    deps.getUserById = mock.fn(async () => ({
      id: 'user-1',
      username: 'alice',
      email: null,
      emailVerifiedAt: null,
    }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).post('/resend-verification').expect(400);

    assert.match(res.body.error.message, /no email/i);
  });

  test('POST /resend-verification — 404 when user not found', async () => {
    const deps = buildEmailAuthDeps();
    deps.getUserById = mock.fn(async () => null);
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).post('/resend-verification').expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  // No RESEND_API_KEY in tests, so the send fails; FND-018 reports that instead of a false 200.
  test('POST /resend-verification — 503 for unverified user when the mail cannot be sent', async () => {
    const deps = buildEmailAuthDeps();
    // emailTokens methods default to no-op async, which is sufficient
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).post('/resend-verification').expect(503);

    assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
    assert.match(res.body.error.message, /could not send the verification email/i);
  });

  test('POST /reset-password — passwords must match', async () => {
    const deps = buildEmailAuthDeps();
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app)
      .post('/reset-password')
      .send({ token: 'abc', newPassword: 'Password1!', confirmPassword: 'Different1!' })
      .expect(400);

    assert.equal(res.body.data, null);
    assert.match(res.body.error.message, /do not match/i);
  });

  test('POST /reset-password — rejects weak password', async () => {
    const deps = buildEmailAuthDeps();
    deps.checkPasswordPolicy = mock.fn(() => 'Password must be at least 8 characters');
    // A live link: the policy only runs once the token is known to be usable.
    deps.stores.emailTokens.findResetToken = mock.fn(async () => ({ user_id: 'user-1' }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app)
      .post('/reset-password')
      .send({ token: 'abc', newPassword: 'short', confirmPassword: 'short' })
      .expect(400);

    assert.match(res.body.error.message, /at least 8 characters/i);
  });

  test('POST /reset-password — rejects invalid/expired token', async () => {
    const deps = buildEmailAuthDeps();
    // consumeResetToken returns null by default (no matching token)
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app)
      .post('/reset-password')
      .send({ token: 'bad-token', newPassword: 'StrongPass1!', confirmPassword: 'StrongPass1!' })
      .expect(400);

    assert.match(res.body.error.message, /expired or was already used/i);
    assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
  });

  test('POST /reset-password — rejects a link that another submit claimed first', async () => {
    const deps = buildEmailAuthDeps();
    // The find still sees the row, but the consume (the atomic claim) returns null.
    deps.stores.emailTokens.findResetToken = mock.fn(async () => ({ user_id: 'user-1' }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app)
      .post('/reset-password')
      .send({ token: 'raced-tok', newPassword: 'StrongPass1!', confirmPassword: 'StrongPass1!' })
      .expect(400);

    assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
    assert.equal(deps.stores.emailTokens.consumeResetToken.mock.calls.length, 1);
    assert.equal(deps.invalidateUserSessions.mock.calls.length, 0);
  });

  test('POST /reset-password — succeeds with valid DB token', async () => {
    const deps = buildEmailAuthDeps();
    deps.stores.emailTokens.findResetToken = mock.fn(async () => ({ user_id: 'user-1' }));
    deps.stores.emailTokens.consumeResetToken = mock.fn(async () => ({ user_id: 'user-1' }));
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app)
      .post('/reset-password')
      .send({ token: 'valid-token', newPassword: 'StrongPass1!', confirmPassword: 'StrongPass1!' })
      .expect(200);

    assert.equal(res.body.error, null);
    assert.ok(deps.invalidateUserSessions.mock.calls.length >= 1);
    assert.ok(deps.disconnectUserSockets.mock.calls.length >= 1);
  });

  test('POST /reset-password — rejects unknown or expired token', async () => {
    const deps = buildEmailAuthDeps();
    // consumeResetToken returns null by default (no DB token fallback)
    createEmailAuthRoutes = (await import('../routes/email-auth.js')).default;
    const router = createEmailAuthRoutes(deps);
    const app = mountApp(router);

    const res = await request(app)
      .post('/reset-password')
      .send({ token: 'expired-tok', newPassword: 'StrongPass1!', confirmPassword: 'StrongPass1!' })
      .expect(400);

    assert.match(res.body.error.message, /expired/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 2. socket.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/socket', () => {
  function buildSocketDeps(overrides: any = {}) {
    return {
      config: {
        NODE_ENV: 'test',
        SOCKET_JOIN_RATE_LIMIT: 100,
        SOCKET_LEAVE_RATE_LIMIT: 100,
        MAX_HEAP_BYTES: 2_000_000_000,
        ROOM_CAPACITY_LIMIT: 1000,
        USER_SESSION_COOKIE: 'session',
      },
      log: makeLog(),
      state: {
        metrics: { socketConnections: 0, peakConnections: 0, socketDisconnections: 0, socketErrors: 0 },
      },
      io: makeIo(),
      _sanitizeString: (s: any) => (s || '').trim(),
      _createOpaqueId: () => 'opaque-sock-id',
      resolveSocketToken: mock.fn(() => 'session-tok'),
      validateUserSession: mock.fn(async () => ({ userId: 'user-1', username: 'alice' })),
      getFestivalById: mock.fn(async () => ({ id: 'fest-1', name: 'TestFest' })),
      _getUserById: mock.fn(async () => ({ id: 'user-1', username: 'alice' })),
      _buildAvatarUrl: mock.fn(() => '/avatar.png'),
      _emitter: { emit: noop },
      stores: {
        crews: {
          getById: mock.fn(async () => ({ id: 'crew-1' })),
          getMember: mock.fn(async () => ({ role: 'member' })),
        },
        profiles: { readByUserAndFestival: mock.fn(async () => ({ id: 'profile-1' })) },
      },
      removeSocketPresence: mock.fn(noop),
      getPresenceList: mock.fn(async () => []),
      clearSocketSession: mock.fn(noop),
      leaveFestivalRealtime: mock.fn(() => null),
      disconnectSocket: mock.fn(noop),
      consumeSocketRateLimit: mock.fn(() => true),
      emitPresence: mock.fn(noop),
      setSocketPresence: mock.fn(async () => {}),
      ...overrides,
    };
  }

  function makeSocket(dataOverrides = {}) {
    const rooms = new Set(['socket-1']);
    return {
      id: 'socket-1',
      data: { connectionId: null, ...dataOverrides } as any,
      handshake: { headers: {} },
      rooms,
      join: mock.fn((room: any) => rooms.add(room)),
      leave: mock.fn((room: any) => rooms.delete(room)),
      emit: mock.fn(),
      on: mock.fn(),
      authenticated: false,
    };
  }

  async function setupAndGetHandlers(deps: any) {
    const { default: setupSocketHandlers } = await import('../routes/socket.js');
    const io = deps.io;
    const handlers: Record<string, any> = {};

    io.on = mock.fn((event: any, handler: any) => {
      handlers[event] = handler;
    });

    setupSocketHandlers(deps);
    return handlers;
  }

  test('registers connection handler on io', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    assert.ok(handlers.connection, 'should register a connection handler');
  });

  test('connection handler sets connectionId on socket.data', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    assert.ok(socket.data.connectionId, 'should assign connectionId');
    assert.ok(deps.state.metrics.socketConnections >= 1);
  });

  test('join:festival — authenticates and joins room', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['join:festival']('fest-1', {}, ack);

    assert.ok(ack.mock.calls.length >= 1);
    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, true);
    assert.equal(response.profileId, 'profile-1');
  });

  test('join:festival — rejects when session invalid', async () => {
    const deps = buildSocketDeps();
    deps.validateUserSession = mock.fn(async () => null);
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['join:festival']('fest-1', {}, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, false);
    assert.match(response.error, /authentication/i);
  });

  test('join:festival — rejects when festival not found', async () => {
    const deps = buildSocketDeps();
    deps.getFestivalById = mock.fn(async () => null);
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['join:festival']('fest-missing', {}, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, false);
    assert.match(response.error, /not found/i);
  });

  test('join:festival — rejects when not a member', async () => {
    const deps = buildSocketDeps();
    deps.stores.profiles.readByUserAndFestival = mock.fn(async () => null);
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['join:festival']('fest-1', {}, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, false);
    assert.match(response.error, /not a member/i);
  });

  test('join:festival — handles ack as second arg (no data)', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    // Call with (festivalId, ack) — no data object
    await socketHandlers['join:festival']('fest-1', ack);

    assert.ok(ack.mock.calls.length >= 1);
    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, true);
  });

  test('join:festival — rate limit rejection', async () => {
    const deps = buildSocketDeps();
    deps.consumeSocketRateLimit = mock.fn(() => false);
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['join:festival']('fest-1', {}, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, false);
    assert.match(response.error, /rate limit/i);
  });

  test('leave:festival — leaves room and emits presence', async () => {
    const deps = buildSocketDeps();
    deps.leaveFestivalRealtime = mock.fn(() => 'fest-1');
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);
    socketHandlers['leave:festival']();

    assert.ok(deps.leaveFestivalRealtime.mock.calls.length >= 1);
    assert.ok(deps.emitPresence.mock.calls.length >= 1);
  });

  test('leave:festival — clears crewId so location gates refuse (FND-017)', async () => {
    const deps = buildSocketDeps();
    deps.leaveFestivalRealtime = mock.fn(() => 'fest-1');
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);
    socket.data.crewId = 'crew-1';
    socketHandlers['leave:festival']();

    assert.equal(socket.data.crewId, undefined);
  });

  test('location:update — a sharer who is no longer a member stops with peer reason kicked', async () => {
    const deps = buildSocketDeps();
    deps.stores.crews.getMember = mock.fn(async () => null);
    const handlers = await setupAndGetHandlers(deps);
    const socket: any = makeSocket();
    const toEmit = mock.fn();
    socket.to = mock.fn(() => ({ emit: toEmit }));
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);
    socket.data.userId = 'user-1';
    socket.data.crewId = 'crew-1';
    socket.data.sharingCrewId = 'crew-1';
    await socketHandlers['location:update']({ crewId: 'crew-1', lat: 41.9, lng: -87.6, capturedAt: new Date().toISOString() });

    assert.equal(toEmit.mock.calls.length, 1);
    assert.equal(toEmit.mock.calls[0]!.arguments[0], 'location:peer-stopped');
    assert.equal(toEmit.mock.calls[0]!.arguments[1].reason, 'kicked');
  });

  test('leave:festival — drops the cached position of a sharer (FND-017)', async () => {
    const hdel = mock.fn(async (..._args: any[]) => 1);
    const deps = buildSocketDeps({ redis: { hdel } });
    deps.leaveFestivalRealtime = mock.fn(() => 'fest-1');
    const handlers = await setupAndGetHandlers(deps);
    const socket: any = makeSocket();
    socket.to = mock.fn(() => ({ emit: mock.fn() }));
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);
    socket.data.userId = 'user-1';
    socket.data.crewId = 'crew-1';
    socket.data.sharingCrewId = 'crew-1';
    socketHandlers['leave:festival']();
    await new Promise((r) => setImmediate(r));

    assert.equal(hdel.mock.calls.length, 1);
    assert.equal(hdel.mock.calls[0]!.arguments[1], 'user-1');
  });

  const joined = { userId: 'user-1', crewId: 'crew-1' };
  const sharing = { ...joined, sharingCrewId: 'crew-1' };
  const shareEndings: { name: string; event: string; arg?: unknown; data: Record<string, unknown>; reason: string; unregisters: number }[] = [
    { name: 'leave:festival', event: 'leave:festival', data: sharing, reason: 'left', unregisters: 1 },
    { name: 'leave:crew', event: 'leave:crew', arg: { crewId: 'crew-1' }, data: sharing, reason: 'left', unregisters: 1 },
    { name: 'location:update after removal', event: 'location:update', arg: { crewId: 'crew-1', lat: 41.9, lng: -87.6, capturedAt: new Date().toISOString() }, data: sharing, reason: 'kicked', unregisters: 1 },
    { name: 'location:stop while sharing', event: 'location:stop', arg: { crewId: 'crew-1' }, data: sharing, reason: 'stop', unregisters: 1 },
    { name: 'location:stop while only joined', event: 'location:stop', arg: { crewId: 'crew-1' }, data: joined, reason: 'stop', unregisters: 0 },
    // disconnectSocket clears userId before the disconnect event and leaves the sharer's id in sharingUserId.
    { name: 'disconnect after the session was cleared', event: 'disconnect', arg: 'server namespace disconnect', data: { ...sharing, userId: null, sharingUserId: 'user-1' }, reason: 'disconnect', unregisters: 1 },
  ];
  for (const { name, event, arg, data, reason, unregisters } of shareEndings) {
    test(`${name} — ends the live share once, before the crew room is left`, async () => {
      const redis = { hdel: mock.fn(async (..._args: any[]) => 1), zrem: mock.fn(async (..._args: any[]) => 1) };
      const deps = buildSocketDeps({ redis });
      deps.stores.crews.getMember = mock.fn(async () => null);
      const handlers = await setupAndGetHandlers(deps);
      const socket: any = makeSocket();
      const stops: any[] = [];
      socket.to = mock.fn((room: string) => ({
        emit: (emitted: string, payload: unknown) => stops.push({ room, emitted, payload, inRoom: socket.rooms.has('crew:crew-1') }),
      }));
      const socketHandlers: Record<string, any> = {};
      socket.on = mock.fn((registered: any, handler: any) => {
        socketHandlers[registered] = handler;
      });

      handlers.connection(socket);
      Object.assign(socket.data, data);
      socket.join('crew:crew-1');
      await socketHandlers[event](arg);
      await new Promise((r) => setImmediate(r));

      assert.deepEqual(stops, [
        { room: 'crew:crew-1', emitted: 'location:peer-stopped', payload: { _v: 1, crewId: 'crew-1', userId: 'user-1', reason }, inRoom: true },
      ]);
      assert.deepEqual(redis.hdel.mock.calls.map((c) => c.arguments), [['loc:pos:crew-1', 'user-1']]);
      assert.deepEqual(redis.zrem.mock.calls.map((c) => c.arguments), Array(unregisters).fill(['loc:sharing:user-1', 'socket-1']));
      if (event !== 'disconnect') assert.equal(socket.data.sharingCrewId, undefined);
    });
  }

  test('location:stop — a failed peer notice still clears the stored position and the stamp', async () => {
    const redis = { hdel: mock.fn(async (..._args: any[]) => 1), zrem: mock.fn(async (..._args: any[]) => 1) };
    const handlers = await setupAndGetHandlers(buildSocketDeps({ redis }));
    const socket: any = makeSocket();
    socket.to = mock.fn(() => ({ emit: () => { throw new Error('adapter down'); } }));
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((registered: any, handler: any) => {
      socketHandlers[registered] = handler;
    });

    handlers.connection(socket);
    Object.assign(socket.data, sharing);
    await socketHandlers['location:stop']({ crewId: 'crew-1' });
    await new Promise((r) => setImmediate(r));

    assert.equal(redis.hdel.mock.calls.length, 1);
    assert.equal(redis.zrem.mock.calls.length, 1);
    assert.equal(socket.data.sharingCrewId, undefined);
  });

  test('location:share — a socket that drops during the last lookup sends no position and frees its slot', async () => {
    const redis = {
      pipeline: () => ({ zremrangebyscore: noop, zadd: noop, zcard: noop, pexpire: noop, exec: async () => [[null, 0], [null, 1], [null, 1], [null, 1]] }),
      zrem: mock.fn(async (..._args: any[]) => 1),
    };
    const deps: any = buildSocketDeps({ redis });
    const handlers = await setupAndGetHandlers(deps);
    const socket: any = makeSocket();
    const broadcast = mock.fn();
    socket.to = mock.fn(() => ({ except: () => ({ emit: broadcast }) }));
    deps.stores.moderation = {
      blockedIds: async () => {
        socket.disconnected = true;
        return [];
      },
    };
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((registered: any, handler: any) => {
      socketHandlers[registered] = handler;
    });

    handlers.connection(socket);
    Object.assign(socket.data, joined);
    const ack = mock.fn();
    await socketHandlers['location:share']({ crewId: 'crew-1', position: { lat: 41.9, lng: -87.6, capturedAt: new Date().toISOString() } }, ack);

    assert.equal(ack.mock.calls[0]!.arguments[0].ok, false);
    assert.equal(broadcast.mock.calls.length, 0);
    assert.equal(socket.data.sharingCrewId, undefined);
    assert.deepEqual(redis.zrem.mock.calls.map((c) => c.arguments), [['loc:sharing:user-1', 'socket-1']]);
  });

  test('leave:festival — rate limit rejection', async () => {
    const deps = buildSocketDeps();
    deps.consumeSocketRateLimit = mock.fn(() => false);
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);
    socket.data.userId = 'user-1';
    socketHandlers['leave:festival']();

    // Should have emitted an error
    assert.ok(socket.emit.mock.calls.length >= 1);
  });

  test('join:crew — authenticates and joins crew room', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['join:crew']({ crewId: 'crew-1' }, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, true);
    assert.equal(response.crewId, 'crew-1');
  });

  test('join:crew — acks before disconnecting on an invalid session (FND-032)', async () => {
    const deps = buildSocketDeps();
    deps.validateUserSession = mock.fn(async () => null);
    const order: string[] = [];
    deps.disconnectSocket = mock.fn(() => { order.push('disconnect'); });
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);
    await socketHandlers['join:crew']({ crewId: 'crew-1' }, () => { order.push('ack'); });

    assert.deepEqual(order, ['ack', 'disconnect']);
  });

  test('join:crew — rejects when crew not found', async () => {
    const deps = buildSocketDeps();
    deps.stores.crews.getById = mock.fn(async () => null);
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['join:crew']({ crewId: 'missing' }, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, false);
    assert.match(response.error, /not found/i);
  });

  test('join:crew — rejects when not a crew member', async () => {
    const deps = buildSocketDeps();
    deps.stores.crews.getMember = mock.fn(async () => null);
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['join:crew']({ crewId: 'crew-1' }, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, false);
    assert.match(response.error, /not a member/i);
  });

  test('leave:crew — leaves crew room', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);
    socket.data.crewId = 'crew-1';
    socket.data.userSessionToken = 'tok';

    await socketHandlers['leave:crew']({ crewId: 'crew-1' });

    assert.ok(socket.leave.mock.calls.length >= 1);
  });

  test('reconnect:restore — re-authenticates and restores state', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['reconnect:restore']({ festivalId: 'fest-1' }, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, true);
    assert.equal(response.profileId, 'profile-1');
  });

  test('reconnect:restore — rejects invalid session', async () => {
    const deps = buildSocketDeps();
    deps.validateUserSession = mock.fn(async () => null);
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    const ack = mock.fn();
    await socketHandlers['reconnect:restore']({ festivalId: 'fest-1' }, ack);

    const response = ack.mock.calls[0]!.arguments[0];
    assert.equal(response.ok, false);
  });

  test('disconnect — cleans up presence and metrics', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);
    socket.data.festivalId = 'fest-1';

    socketHandlers.disconnect('transport close');

    assert.ok(deps.removeSocketPresence.mock.calls.length >= 1);
    assert.ok(deps.clearSocketSession.mock.calls.length >= 1);
    assert.ok(deps.emitPresence.mock.calls.length >= 1);
    assert.ok(deps.state.metrics.socketDisconnections >= 1);
    assert.ok(deps.state.metrics.socketErrors >= 1);
  });

  test('disconnect — handles disconnect without festivalId', async () => {
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    socketHandlers.disconnect('client namespace disconnect');

    assert.ok(deps.removeSocketPresence.mock.calls.length >= 1);
    // emitPresence should NOT be called if no festivalId
    assert.equal(deps.emitPresence.mock.calls.length, 0);
  });

  test('join:festival — does not evict the socket from its active crew room (C4)', async () => {
    // Regression: join:festival must not blanket-leave every room. When a socket
    // is already in its crew:${crewId} room (join:crew won the race, or the
    // client's documented double-emit), a re-fired join:festival used to wipe
    // crew:${crewId} while socket.data.crewId kept pointing at it — the only
    // thing the location:share/sync gates check — so the socket looked in-crew
    // while silently missing every crew broadcast (sos:raised, peer-update).
    const deps = buildSocketDeps();
    const handlers = await setupAndGetHandlers(deps);
    const socket = makeSocket();
    const socketHandlers: Record<string, any> = {};
    socket.on = mock.fn((event: any, handler: any) => {
      socketHandlers[event] = handler;
    });

    handlers.connection(socket);

    // Join the crew room first.
    await socketHandlers['join:crew']({ crewId: 'crew-1' }, mock.fn());
    assert.ok(socket.rooms.has('crew:crew-1'), 'socket should be in its crew room after join:crew');
    assert.equal(socket.data.crewId, 'crew-1');

    // Now join a festival — this must leave the crew room untouched.
    await socketHandlers['join:festival']('fest-1', {}, mock.fn());

    // socket.data.crewId is never cleared on this path, so actual room
    // membership must still agree with it or crew broadcasts silently miss.
    assert.equal(socket.data.crewId, 'crew-1', 'socket.data.crewId should still be the crew');
    assert.ok(
      socket.rooms.has('crew:crew-1'),
      'join:festival must not evict the socket from its active crew room',
    );
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 3. crew-meeting-points.ts + crew-polls.ts
// ════════════════════════════════════════════════════════════════════════════

describe('routes/crew-meeting-points and routes/crew-polls', () => {
  function buildCrewFeaturesDeps(overrides: any = {}) {
    return baseDeps({
      stores: {
        pool: makePool(),
        crews: {
          getMember: mock.fn(async () => ({ role: 'owner', userId: 'user-1' })),
          updateHomeBase: mock.fn(async () => ({ id: 'crew-1', homeBase: 'Main Stage' })),
          meetingPoints: {
            listByCrew: mock.fn(async () => [{ id: 'mp-1', label: 'Gate A' }]),
            countByCrew: mock.fn(async () => 2),
            create: mock.fn(async (data) => ({ ...data })),
            getById: mock.fn(async () => ({ id: 'mp-1', crew_id: 'crew-1', created_by: 'user-1', active: true })),
            update: mock.fn(async (id, data) => ({ id, ...data })),
            deactivate: mock.fn(noopAsync),
          },
        },
        polls: {
          listByCrew: mock.fn(async () => []),
          countActiveByCrew: mock.fn(async () => 0),
          create: mock.fn(async (data) => ({ id: 'poll-1', ...data })),
          getById: mock.fn(async () => ({
            id: 'poll-1',
            crew_id: 'crew-1',
            created_by: 'user-1',
            options: ['A', 'B'],
          })),
          vote: mock.fn(noopAsync),
          close: mock.fn(async () => ({ id: 'poll-1', closedAt: new Date() })),
        },
        activity: {
          log: mock.fn(noopAsync),
        },
      },
      ...overrides,
    });
  }

  async function mountCrewFeatures(deps: any) {
    const { default: createMeetingPointRoutes } = await import('../routes/crew-meeting-points.js');
    const { default: createPollRoutes } = await import('../routes/crew-polls.js');
    const router = express.Router();
    router.use('/', createMeetingPointRoutes(deps));
    router.use('/', createPollRoutes(deps));
    return mountApp(router);
  }

  test('PUT /:crewId/home-base — sets home base for owner', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app).put('/crew-1/home-base').send({ location: 'Main Stage', time: '14:00' }).expect(200);

    assert.equal(res.body.error, null);
  });

  test('PUT /:crewId/home-base — rejects non-member', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.crews.getMember = mock.fn(async () => null);
    const app = await mountCrewFeatures(deps);

    const res = await request(app).put('/crew-1/home-base').send({ location: 'Stage A' }).expect(403);

    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  test('PUT /:crewId/home-base — rejects non-owner', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.crews.getMember = mock.fn(async () => ({ role: 'member' }));
    const app = await mountCrewFeatures(deps);

    const res = await request(app).put('/crew-1/home-base').send({ location: 'Stage B' }).expect(403);

    assert.match(res.body.error.message, /owner/i);
  });

  test('GET /:crewId/meeting-points — lists meeting points', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app).get('/crew-1/meeting-points').expect(200);

    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data.meetingPoints));
  });

  test('GET /:crewId/meeting-points — rejects non-member', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.crews.getMember = mock.fn(async () => null);
    const app = await mountCrewFeatures(deps);

    await request(app).get('/crew-1/meeting-points').expect(403);
  });

  test('POST /:crewId/meeting-points — creates a meeting point', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app)
      .post('/crew-1/meeting-points')
      .send({ label: 'Water Station', location: 'Near stage 3', type: 'during' })
      .expect(201);

    assert.equal(res.body.error, null);
  });

  test('POST /:crewId/meeting-points — rejects when at max capacity', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.crews.meetingPoints.countByCrew = mock.fn(async () => 20);
    const app = await mountCrewFeatures(deps);

    const res = await request(app)
      .post('/crew-1/meeting-points')
      .send({ label: 'Extra', location: 'Somewhere' })
      .expect(400);

    assert.match(res.body.error.message, /maximum/i);
  });

  test('PUT /:crewId/meeting-points/:mpId — updates meeting point', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app).put('/crew-1/meeting-points/mp-1').send({ label: 'Updated Location' }).expect(200);

    assert.equal(res.body.error, null);
  });

  test('PUT /:crewId/meeting-points/:mpId — 404 when not found', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.crews.meetingPoints.getById = mock.fn(async () => null);
    const app = await mountCrewFeatures(deps);

    const res = await request(app).put('/crew-1/meeting-points/mp-missing').send({ label: 'Nope' }).expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('PUT /:crewId/meeting-points/:mpId — rejects non-creator non-owner', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.crews.getMember = mock.fn(async () => ({ role: 'member' }));
    deps.stores.crews.meetingPoints.getById = mock.fn(async () => ({
      id: 'mp-1',
      crew_id: 'crew-1',
      created_by: 'other-user',
      active: true,
    }));
    const app = await mountCrewFeatures(deps);

    const res = await request(app).put('/crew-1/meeting-points/mp-1').send({ label: 'Hacked' }).expect(403);

    assert.match(res.body.error.message, /creator or crew owner/i);
  });

  test('DELETE /:crewId/meeting-points/:mpId — deactivates meeting point', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app).delete('/crew-1/meeting-points/mp-1').expect(200);

    assert.equal(res.body.error, null);
    assert.equal(res.body.data.removed, true);
  });

  test('DELETE /:crewId/meeting-points/:mpId — 404 when inactive', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.crews.meetingPoints.getById = mock.fn(async () => ({
      id: 'mp-1',
      crew_id: 'crew-1',
      created_by: 'user-1',
      active: false,
    }));
    const app = await mountCrewFeatures(deps);

    await request(app).delete('/crew-1/meeting-points/mp-1').expect(404);
  });

  test('GET /:crewId/polls — lists polls', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app).get('/crew-1/polls').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data.polls));
  });

  test('POST /:crewId/polls — creates a poll', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app)
      .post('/crew-1/polls')
      .send({ question: 'Which stage?', options: ['A', 'B'], closesAt: null })
      .expect(200);

    assert.equal(res.body.error, null);
  });

  test('POST /:crewId/polls — rejects when 3 active polls exist', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.polls.countActiveByCrew = mock.fn(async () => 3);
    const app = await mountCrewFeatures(deps);

    const res = await request(app)
      .post('/crew-1/polls')
      .send({ question: 'Too many?', options: ['Yes'] })
      .expect(409);

    assert.match(res.body.error.message, /already has 3 open polls/i);
  });

  test('POST /:crewId/polls/:pollId/vote — votes on poll', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app).post('/crew-1/polls/poll-1/vote').send({ optionIndex: 0 }).expect(200);

    assert.equal(res.body.error, null);
    assert.equal(res.body.data.voted, true);
  });

  test('POST /:crewId/polls/:pollId/vote — rejects invalid option index', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app).post('/crew-1/polls/poll-1/vote').send({ optionIndex: 99 }).expect(400);

    assert.match(res.body.error.message, /invalid option/i);
  });

  test('DELETE /:crewId/polls/:pollId — closes poll', async () => {
    const deps = buildCrewFeaturesDeps();
    const app = await mountCrewFeatures(deps);

    const res = await request(app).delete('/crew-1/polls/poll-1').expect(200);

    assert.equal(res.body.error, null);
  });

  test('DELETE /:crewId/polls/:pollId — rejects non-creator non-owner', async () => {
    const deps = buildCrewFeaturesDeps();
    deps.stores.crews.getMember = mock.fn(async () => ({ role: 'member' }));
    deps.stores.polls.getById = mock.fn(async () => ({
      id: 'poll-1',
      crew_id: 'crew-1',
      created_by: 'other-user',
      options: ['A'],
    }));
    const app = await mountCrewFeatures(deps);

    const res = await request(app).delete('/crew-1/polls/poll-1').expect(403);

    assert.match(res.body.error.message, /creator or owner/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 4. expenses.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/expenses', () => {
  function buildExpenseDeps(overrides: any = {}) {
    return baseDeps({
      stores: {
        pool: makePool(),
        crews: {
          getMember: mock.fn(async () => ({ role: 'member', userId: 'user-1' })),
          // POST create / settle validate splitWith / toUserId against the full
          // member list (added with the crew-expense hardening), so the mock must
          // expose getMembers — user-1 (payer) + user-2 (the split/settle target).
          getMembers: mock.fn(async () => [{ userId: 'user-1' }, { userId: 'user-2' }]),
        },
        expenses: {
          getByCrew: mock.fn(async () => [{ id: 'exp-1', amount: 25.5 }]),
          create: mock.fn(async (data) => ({ id: 'exp-new', ...data })),
          getById: mock.fn(async () => ({ id: 'exp-1', crew_id: 'crew-1', paid_by: 'user-1', amount: 25.5 })),
          delete: mock.fn(noopAsync),
          getBalances: mock.fn(async () => ({ balances: [] })),
          getCurrency: mock.fn(async () => 'USD'),
        },
        activity: { log: mock.fn(noopAsync) },
      },
      ...overrides,
    });
  }

  async function mountExpenses(deps: any) {
    const { default: createExpenseRoutes } = await import('../routes/expenses.js');
    const router = createExpenseRoutes(deps);
    return mountApp(router);
  }

  test('GET /crews/:crewId/expenses — lists expenses', async () => {
    const deps = buildExpenseDeps();
    const app = await mountExpenses(deps);

    const res = await request(app).get('/crews/crew-1/expenses').expect(200);
    assert.equal(res.body.error, null);
  });

  test('GET /crews/:crewId/expenses — rejects non-member', async () => {
    const deps = buildExpenseDeps();
    deps.stores.crews.getMember = mock.fn(async () => null);
    const app = await mountExpenses(deps);

    await request(app).get('/crews/crew-1/expenses').expect(403);
  });

  test('POST /crews/:crewId/expenses — creates expense', async () => {
    const deps = buildExpenseDeps();
    const app = await mountExpenses(deps);

    const res = await request(app)
      .post('/crews/crew-1/expenses')
      .send({ description: 'Pizza', amount: 24.99, splitWith: ['user-2'], category: 'food' })
      .expect(201);

    assert.equal(res.body.error, null);
  });

  test('DELETE /crews/:crewId/expenses/:expenseId — deletes expense by payer', async () => {
    const deps = buildExpenseDeps();
    const app = await mountExpenses(deps);

    const res = await request(app).delete('/crews/crew-1/expenses/exp-1').expect(200);

    assert.equal(res.body.data.deleted, true);
  });

  test('DELETE /crews/:crewId/expenses/:expenseId — rejects non-payer', async () => {
    const deps = buildExpenseDeps();
    deps.stores.expenses.getById = mock.fn(async () => ({ id: 'exp-1', crew_id: 'crew-1', paid_by: 'other-user' }));
    const app = await mountExpenses(deps);

    await request(app).delete('/crews/crew-1/expenses/exp-1').expect(403);
  });

  test('DELETE /crews/:crewId/expenses/:expenseId — 404 when not found', async () => {
    const deps = buildExpenseDeps();
    deps.stores.expenses.getById = mock.fn(async () => null);
    const app = await mountExpenses(deps);

    await request(app).delete('/crews/crew-1/expenses/exp-1').expect(404);
  });

  test('GET /crews/:crewId/expenses/balances — returns balances', async () => {
    const deps = buildExpenseDeps();
    const app = await mountExpenses(deps);

    const res = await request(app).get('/crews/crew-1/expenses/balances').expect(200);
    assert.equal(res.body.error, null);
  });

  test('POST /crews/:crewId/expenses/settle — creates settlement', async () => {
    const deps = buildExpenseDeps();
    const app = await mountExpenses(deps);

    const res = await request(app)
      .post('/crews/crew-1/expenses/settle')
      .send({ toUserId: 'user-2', amount: 15.0 })
      .expect(201);

    assert.equal(res.body.error, null);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 5. ratings.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/ratings', () => {
  function buildRatingDeps(overrides: any = {}) {
    return baseDeps({
      getFestivalById: mock.fn(async () => ({ id: 'fest-1', publishedAt: '2026-01-01T00:00:00.000Z' })),
      stores: {
        pool: {
          query: mock.fn(async () => ({ rows: [{ id: 'set-a', festival_id: 'fest-1' }] })),
        },
        ratings: {
          upsert: mock.fn(async (userId, setId, rating, note) => ({ userId, setId, rating, note })),
          delete: mock.fn(noopAsync),
          getByUser: mock.fn(async () => []),
          getByFestival: mock.fn(async () => ({ items: [], nextCursor: null })),
          getCrewRatings: mock.fn(async () => ({ items: [], nextCursor: null })),
          getWrapStats: mock.fn(async () => ({ total: 5, avgRating: 4.2 })),
          getWrapFestival: mock.fn(async () => ({ id: 'fest-1', name: 'Test Fest', timeZone: null, days: [] })),
          getPlannedForWrap: mock.fn(async () => []),
          getCaughtExtraForWrap: mock.fn(async () => []),
          setCaught: mock.fn(async (_userId, setId, caught) => ({ setId, caught })),
        },
        crews: {
          getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
          listByUserAndFestival: mock.fn(async () => []),
          getMemberCount: mock.fn(async () => 3),
        },
      },
      ...overrides,
    });
  }

  async function mountRatings(deps: any) {
    const { createRatingsRoutes } = await import('../routes/ratings.js');
    const router = createRatingsRoutes(deps);
    return mountApp(router);
  }

  test('POST /:setId — creates a rating', async () => {
    const deps = buildRatingDeps();
    const app = await mountRatings(deps);

    const res = await request(app).post('/set-a').send({ rating: 5, note: 'Great!' }).expect(200);

    assert.equal(res.body.error, null);
    assert.equal(res.body.data.rating, 5);
  });

  test('POST /:setId — a missing note keeps the stored note (null), an empty note clears it', async () => {
    const deps = buildRatingDeps();
    const app = await mountRatings(deps);

    await request(app).post('/set-a').send({ rating: 4 }).expect(200);
    await request(app).post('/set-a').send({ rating: 4, note: '' }).expect(200);

    const calls = deps.stores.ratings.upsert.mock.calls;
    assert.equal(calls[0].arguments[3], null);
    assert.equal(calls[1].arguments[3], '');
  });

  test('PUT /:setId/caught — stores true, false and null', async () => {
    const deps = buildRatingDeps();
    const app = await mountRatings(deps);

    for (const caught of [true, false, null]) {
      const res = await request(app).put('/set-a/caught').send({ caught }).expect(200);
      assert.equal(res.body.data.caught, caught);
    }
    assert.deepEqual(
      deps.stores.ratings.setCaught.mock.calls.map((c: any) => c.arguments[2]),
      [true, false, null],
    );
    // This harness stubs validate(), so check the real schemas directly.
    const { caughtUpdateSchema, wrapQuery } = await import('../lib/schemas.js');
    assert.equal(caughtUpdateSchema.safeParse({}).success, false);
    assert.equal(caughtUpdateSchema.safeParse({ caught: 'yes' }).success, false);
    assert.equal(caughtUpdateSchema.safeParse({ caught: null }).success, true);
    assert.equal(wrapQuery.safeParse({}).success, true);
    assert.equal(wrapQuery.safeParse({ crewId: '' }).success, false);
  });

  test('PUT /:setId/caught — 404 when set not found', async () => {
    const deps = buildRatingDeps();
    deps.stores.pool.query = mock.fn(async () => ({ rows: [] }));
    const app = await mountRatings(deps);

    await request(app).put('/set-missing/caught').send({ caught: true }).expect(404);
    assert.equal(deps.stores.ratings.setCaught.mock.calls.length, 0);
  });

  test('POST /:setId — 404 when set not found', async () => {
    const deps = buildRatingDeps();
    deps.stores.pool.query = mock.fn(async () => ({ rows: [] }));
    const app = await mountRatings(deps);

    const res = await request(app).post('/set-missing').send({ rating: 3 }).expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('DELETE /:setId — deletes a rating', async () => {
    const deps = buildRatingDeps();
    const app = await mountRatings(deps);

    const res = await request(app).delete('/set-a').expect(200);
    assert.equal(res.body.data.deleted, true);
  });

  test('GET /festival/:festivalId — returns user ratings', async () => {
    const deps = buildRatingDeps();
    const app = await mountRatings(deps);

    const res = await request(app).get('/festival/fest-1').expect(200);
    assert.ok(Array.isArray(res.body.data.ratings));
  });

  test('GET /festival/:festivalId/all — returns aggregate ratings (no auth)', async () => {
    const deps = buildRatingDeps();
    // Remove userAuth for this test — the route is public
    const { createRatingsRoutes } = await import('../routes/ratings.js');
    const router = createRatingsRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).get('/festival/fest-1/all').expect(200);
    assert.ok(Array.isArray(res.body.data.ratings));
  });

  test('GET /crew/:crewId/festival/:festivalId — returns crew ratings', async () => {
    const deps = buildRatingDeps();
    const app = await mountRatings(deps);

    const res = await request(app).get('/crew/crew-1/festival/fest-1').expect(200);
    assert.ok(Array.isArray(res.body.data.ratings));
  });

  test('crew ratings and crew wrap pass the viewer, so the store can leave out members they blocked', async () => {
    const deps = buildRatingDeps();
    deps.stores.ratings.getCrewWrap = mock.fn(async () => ({ members: [] }));
    deps.stores.expenses = { getByCrew: async () => [], getCurrency: async () => 'USD' };
    const app = await mountRatings(deps);

    await request(app).get('/crew/crew-1/festival/fest-1').expect(200);
    await request(app).get('/crew-wrap/crew-1/fest-1').expect(200);
    assert.equal(deps.stores.ratings.getCrewRatings.mock.calls[0].arguments[2].viewerId, 'user-1');
    assert.equal(deps.stores.ratings.getCrewWrap.mock.calls[0].arguments[2].viewerId, 'user-1');
  });

  test('GET /wrap/:festivalId — returns wrap stats', async () => {
    const deps = buildRatingDeps();
    deps.stores.ratings.getByUser = mock.fn(async () => [
      { rating: 5, setId: 's1' },
      { rating: 4, setId: 's2' },
      { rating: 2, setId: 's3' },
    ]);
    const app = await mountRatings(deps);

    const res = await request(app).get('/wrap/fest-1').expect(200);
    assert.ok(res.body.data.stats);
    assert.ok(Array.isArray(res.body.data.topSets));
    assert.ok(Array.isArray(res.body.data.allRatings));
    assert.deepEqual(res.body.data.festival, { id: 'fest-1', name: 'Test Fest', timeZone: null, days: [] });
    assert.deepEqual(res.body.data.planned, []);
    assert.deepEqual(res.body.data.caughtExtra, []);
    assert.equal(res.body.data.crew, null);
    assert.equal(deps.stores.ratings.getPlannedForWrap.mock.calls[0].arguments[2], null);
    assert.deepEqual(deps.stores.ratings.getCaughtExtraForWrap.mock.calls[0].arguments, ['user-1', 'fest-1']);
  });

  test('GET /wrap/:festivalId — 404 for an unknown festival', async () => {
    const deps = buildRatingDeps();
    deps.stores.ratings.getWrapFestival = mock.fn(async () => null);
    const app = await mountRatings(deps);

    const res = await request(app).get('/wrap/fest-x').expect(404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.equal(res.body.error.message, 'Festival not found');
  });

  test('GET /wrap/:festivalId — uses ?crewId= when the user is in it, else the oldest crew', async () => {
    const deps = buildRatingDeps();
    deps.stores.crews.listByUserAndFestival = mock.fn(async () => [
      { id: 'crew-old', name: 'Old', photoAlbumUrl: null },
      { id: 'crew-new', name: 'New', photoAlbumUrl: 'https://photos.example/a' },
    ]);
    const app = await mountRatings(deps);

    const chosen = await request(app).get('/wrap/fest-1?crewId=crew-new').expect(200);
    assert.deepEqual(chosen.body.data.crew, {
      id: 'crew-new',
      name: 'New',
      memberCount: 3,
      photoAlbumUrl: 'https://photos.example/a',
    });
    assert.equal(deps.stores.ratings.getPlannedForWrap.mock.calls[0].arguments[2], 'crew-new');

    const fallback = await request(app).get('/wrap/fest-1?crewId=not-mine').expect(200);
    assert.equal(fallback.body.data.crew.id, 'crew-old');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 6. calendar-sync.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/calendar-sync', () => {
  function buildCalDeps(overrides: any = {}) {
    return baseDeps({
      stores: {
        pool: makePool(),
        profiles: {
          readByUserAndFestival: mock.fn(async () => [{ id: 'prof-1', picks: { 'set-a': 'must-see' }, notes: {} }]),
          getById: mock.fn(async () => ({ id: 'prof-1', picks: { 'set-a': 'must-see' }, notes: {} })),
        },
        calendarTokens: {
          getOrCreate: mock.fn(async () => ({ id: 'cal-tok-1' })),
          getByToken: mock.fn(async () => ({
            id: 'cal-tok-1',
            festival_id: 'fest-1',
            profile_id: 'prof-1',
            user_id: 'user-1',
          })),
        },
        // The feed reads the festival through the cached deps.getFestivalById, never the store.
        festivals: {
          getById: mock.fn(async () => {
            throw new Error('the feed must not read the festival from the store');
          }),
        },
      },
      getFestivalById: mock.fn(async () => ({
        id: 'fest-1',
        name: 'Test Fest',
        location: 'Miami',
        stages: [{ id: 'stage-1', name: 'Main Stage' }],
        days: [
          {
            label: 'Day 1',
            date: '2026-06-01',
            sets: [{ id: 'set-a', artist: 'DJ Test', stageId: 'stage-1', startTime: '14:00', endTime: '15:30' }],
          },
        ],
      })),
      ...overrides,
    });
  }

  test('POST /calendar-sync/:festivalId — generates sync URL', async () => {
    const deps = buildCalDeps();
    const { default: createCalendarSyncRoutes } = await import('../routes/calendar-sync.js');
    const router = createCalendarSyncRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).post('/calendar-sync/fest-1').expect(200);

    assert.equal(res.body.error, null);
    assert.match(res.body.data.url, /\.ics$/);
  });

  test('POST /calendar-sync/:festivalId — 404 when no profile', async () => {
    const deps = buildCalDeps();
    deps.stores.profiles.readByUserAndFestival = mock.fn(async () => []);
    const { default: createCalendarSyncRoutes } = await import('../routes/calendar-sync.js');
    const router = createCalendarSyncRoutes(deps);
    const app = mountApp(router);

    const res = await request(app).post('/calendar-sync/fest-1').expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('GET /cal/:token.ics — returns ICS feed', async () => {
    const deps = buildCalDeps();
    const { createCalendarFeedRoute } = await import('../routes/calendar-sync.js');
    const feedRouter = createCalendarFeedRoute(deps);
    const app = mountApp(feedRouter);

    const res = await request(app).get('/cal/cal-tok-1.ics').expect(200);

    assert.match(res.headers['content-type'] as string, /text\/calendar/);
    assert.match(res.text, /BEGIN:VCALENDAR/);
    assert.match(res.text, /DJ Test/);
    assert.match(res.text, /END:VCALENDAR/);
  });

  test('GET /cal/:token.ics — SEQUENCE is stable between polls and follows the edit time', async () => {
    const deps = buildCalDeps();
    const edited = '2026-11-01T12:00:00.000Z';
    deps.getFestivalById = mock.fn(async () => ({ ...(await (buildCalDeps().getFestivalById as any)()), updatedAt: edited }));
    const { createCalendarFeedRoute } = await import('../routes/calendar-sync.js');
    const app = mountApp(createCalendarFeedRoute(deps));

    const first = await request(app).get('/cal/cal-tok-1.ics').expect(200);
    const second = await request(app).get('/cal/cal-tok-1.ics').expect(200);
    assert.equal(first.text, second.text, 'an unchanged feed is byte-stable');
    assert.match(first.text, new RegExp(`SEQUENCE:${(Date.parse(edited) - Date.UTC(2026, 0, 1)) / 1000}\\r\\n`));
    assert.match(first.text, /DTSTAMP:20261101T120000Z/);
  });

  test('GET /cal/:token.ics — SEQUENCE stays above the old minute-based values when no edit time is known', async () => {
    const deps = buildCalDeps();
    const base = await (buildCalDeps().getFestivalById as any)();
    deps.getFestivalById = mock.fn(async () => ({ ...base, updatedAt: undefined }));
    const { createCalendarFeedRoute } = await import('../routes/calendar-sync.js');
    const app = mountApp(createCalendarFeedRoute(deps));

    const res = await request(app).get('/cal/cal-tok-1.ics').expect(200);
    assert.match(res.text, /SEQUENCE:10000\r\n/);
  });

  test('GET /cal/:token.ics — an edited set shows in the next feed, and the festival comes from the cache', async () => {
    const deps = buildCalDeps();
    const festival: any = await (buildCalDeps().getFestivalById as any)();
    deps.getFestivalById = mock.fn(async () => festival);
    const { createCalendarFeedRoute } = await import('../routes/calendar-sync.js');
    const app = mountApp(createCalendarFeedRoute(deps));

    const before = await request(app).get('/cal/cal-tok-1.ics').expect(200);
    assert.match(before.text, /DJ Test/);
    festival.days[0].sets[0].artist = 'DJ Renamed';
    const after = await request(app).get('/cal/cal-tok-1.ics').expect(200);
    assert.match(after.text, /DJ Renamed/);
    assert.doesNotMatch(after.text, /DJ Test/);
    assert.equal(deps.getFestivalById.mock.calls.length, 2);
    assert.equal(deps.stores.festivals.getById.mock.calls.length, 0);
  });

  test('GET /cal/:token.ics — 404 when the festival is gone', async () => {
    const deps = buildCalDeps({ getFestivalById: mock.fn(async () => null) });
    const { createCalendarFeedRoute } = await import('../routes/calendar-sync.js');
    await request(mountApp(createCalendarFeedRoute(deps))).get('/cal/cal-tok-1.ics').expect(404);
  });

  test('GET /cal/:token.ics — 404 when token not found', async () => {
    const deps = buildCalDeps();
    deps.stores.calendarTokens.getByToken = mock.fn(async () => null);
    const { createCalendarFeedRoute } = await import('../routes/calendar-sync.js');
    const feedRouter = createCalendarFeedRoute(deps);
    const app = mountApp(feedRouter);

    await request(app).get('/cal/bad-tok.ics').expect(404);
  });

  test('GET /cal/:token.ics — 400 when token too long', async () => {
    const deps = buildCalDeps();
    const { createCalendarFeedRoute } = await import('../routes/calendar-sync.js');
    const feedRouter = createCalendarFeedRoute(deps);
    const app = mountApp(feedRouter);

    const longToken = 'x'.repeat(51);
    await request(app).get(`/cal/${longToken}.ics`).expect(400);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 7. lineup-import.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/lineup-import', () => {
  const FESTIVAL = {
    id: 'fest-1',
    name: 'Test Fest',
    b2bSeparator: 'b2b',
    stages: [{ id: 'stage-1', name: 'Main Stage', color: '#fff' }],
    days: [{ dayIndex: 0, label: 'Day 1', date: '2026-06-01', sets: [] }],
  };

  function buildLineupDeps(overrides: any = {}) {
    const storePool = makePool();
    return baseDeps({
      adminAuth: noopMw,
      setNoStore: noop,
      invalidateFestivalCache: mock.fn(noop),
      getRequestIp: () => '127.0.0.1',
      reengagement: { sendLineupDrop: mock.fn(async () => {}) },
      stores: {
        pool: storePool,
        festivals: { getById: mock.fn(async () => FESTIVAL) },
        lineupImports: {
          lookupArtists: mock.fn(async () => ({ byKey: new Map(), byId: new Map() })),
          // Runs the route's plan builder against the mocked festival, like the real store.
          commit: mock.fn(async (_id: string, buildPlan: any) => {
            const { plan, writes } = buildPlan(FESTIVAL);
            if (plan.counts.error > 0 || plan.problems.length > 0) return { committed: false, plan };
            return { committed: true, plan, writes, importId: 'import-1' };
          }),
        },
      },
      pool: storePool,
      config: {
        ...baseDeps().config,
        MAX_IMPORT_SETS: 500,
        MAX_STAGES: 20,
        MAX_DAYS: 10,
        MAX_SETS_PER_DAY: 200,
        SPOTIFY_CLIENT_ID: null,
        SPOTIFY_CLIENT_SECRET: null,
      },
      ...overrides,
    });
  }

  async function mountLineup(deps: any) {
    const { default: createLineupImportRoute } = await import('../routes/lineup-import.js');
    const router = createLineupImportRoute(deps);
    return mountApp(router);
  }

  const rows = [
    { row: 2, artist: 'DJ Test', stage: 'Main Stage', day: 'Day 1', startTime: '14:00', endTime: '15:00' },
    { row: 3, artist: 'DJ Two', stage: 'Main Stage', day: 'Day 1', startTime: '4pm', endTime: '5:30 PM' },
  ];

  test('POST /:id/import-lineup — commits rows and never sends the lineup-drop notification', async () => {
    const deps = buildLineupDeps();
    const app = await mountLineup(deps);

    const res = await request(app).post('/fest-1/import-lineup').send({ rows, skipSpotify: true }).expect(200);

    assert.equal(res.body.error, null);
    assert.equal(res.body.data.committed, true);
    assert.equal(res.body.data.result.created, 2);
    assert.deepEqual(res.body.data.plan.rows.map((r: any) => r.startTime), ['14:00', '16:00']);
    assert.equal(deps.invalidateFestivalCache.mock.callCount(), 1);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(deps.reengagement.sendLineupDrop.mock.callCount(), 0);
  });

  test('POST /:id/import-lineup/preview — returns the plan and writes nothing', async () => {
    const deps = buildLineupDeps();
    const app = await mountLineup(deps);

    const res = await request(app).post('/fest-1/import-lineup/preview').send({ rows }).expect(200);

    assert.equal(res.body.data.counts.new, 2);
    assert.equal(res.body.data.festivalName, 'Test Fest');
    assert.equal(deps.stores.lineupImports.commit.mock.callCount(), 0);
  });

  test('POST /:id/import-lineup — the old { text } payload is a 400', async () => {
    const deps = buildLineupDeps();
    const app = await mountLineup(deps);

    const res = await request(app)
      .post('/fest-1/import-lineup')
      .send({ text: 'artist,stage\nDJ X,Main Stage', format: 'auto' })
      .expect(400);
    assert.equal(res.body.error.message, 'Invalid import payload');
  });

  test('POST /:id/import-lineup — 404 when festival not found', async () => {
    const deps = buildLineupDeps();
    deps.stores.festivals.getById = mock.fn(async () => null);
    const app = await mountLineup(deps);

    const res = await request(app).post('/fest-1/import-lineup').send({ rows }).expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('POST /:id/import-lineup — an unknown stage without createMissing commits nothing', async () => {
    const deps = buildLineupDeps();
    const app = await mountLineup(deps);

    const res = await request(app)
      .post('/fest-1/import-lineup')
      .send({ rows: [{ row: 2, artist: 'DJ X', stage: 'Unknown Stage', day: 'Day 1' }], createMissing: false })
      .expect(200);

    assert.equal(res.body.data.committed, false);
    assert.equal(res.body.data.plan.rows[0].status, 'error');
    assert.match(res.body.data.plan.rows[0].errors[0].message, /Unknown stage "Unknown Stage"/);
    assert.equal(deps.invalidateFestivalCache.mock.callCount(), 0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 8. weather.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/weather', () => {
  function buildWeatherDeps(overrides: any = {}) {
    const stores: any = {
      pool: {
        query: mock.fn(async () => ({
          rows: [{ latitude: 25.76, longitude: -80.19, name: 'Ultra Miami' }],
        })),
      },
    };
    // The route reads the festival through the store; a test swaps stores.pool.query to change the row.
    stores.festivals = createFestivalsStore({ query: (...args: any[]) => stores.pool.query(...args) } as any, {});
    return baseDeps({ stores, ...overrides });
  }

  async function mountWeather(deps: any) {
    const { createWeatherRoutes } = await import('../routes/weather.js');
    const router = createWeatherRoutes(deps);
    return mountApp(router);
  }

  test('GET /:festivalId — 404 when festival not found', async () => {
    const deps = buildWeatherDeps();
    deps.stores.pool.query = mock.fn(async () => ({ rows: [] }));
    const app = await mountWeather(deps);

    await request(app).get('/fest-missing').expect(404);
  });

  test('GET /:festivalId — returns unavailable when no coordinates', async () => {
    const deps = buildWeatherDeps();
    deps.stores.pool.query = mock.fn(async () => ({
      rows: [{ latitude: null, longitude: null, name: 'No Coords Fest' }],
    }));
    const app = await mountWeather(deps);

    const res = await request(app).get('/fest-1').expect(200);
    assert.equal(res.body.data.available, false);
    assert.match(res.body.data.reason, /no coordinates/i);
  });

  test('GET /:festivalId — handles fetch failure gracefully', async () => {
    const deps = buildWeatherDeps();
    // Mock global fetch to fail
    const originalFetch = globalThis.fetch;
    (globalThis as any).fetch = mock.fn(async () => ({ ok: false }));

    const app = await mountWeather(deps);

    const res = await request(app).get('/fest-1').expect(200);
    assert.equal(res.body.data.available, false);

    globalThis.fetch = originalFetch;
  });

  test('GET /:festivalId — returns weather data on success', async () => {
    const deps = buildWeatherDeps();
    const originalFetch = globalThis.fetch;
    (globalThis as any).fetch = mock.fn(async () => ({
      ok: true,
      json: async () => ({
        timezone: 'America/New_York',
        daily: {
          time: ['2026-06-01'],
          temperature_2m_max: [32],
          temperature_2m_min: [24],
          precipitation_probability_max: [10],
          weathercode: [1],
        },
        hourly: { time: ['2026-06-01T14:00'], temperature_2m: [30], precipitation_probability: [5], weathercode: [0] },
      }),
    }));

    const app = await mountWeather(deps);

    const res = await request(app).get('/fest-1').expect(200);
    assert.equal(res.body.data.available, true);
    assert.ok(res.body.data.daily);
    assert.ok(res.body.data.hourly);

    globalThis.fetch = originalFetch;
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 9. deep-links.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/deep-links', () => {
  async function mountDeepLinks(configOverrides = {}) {
    const deps = baseDeps({
      config: { ...baseDeps().config, ...configOverrides },
    });
    const { default: createDeepLinkRoutes } = await import('../routes/deep-links.js');
    const router = createDeepLinkRoutes(deps);
    return mountApp(router);
  }

  test('GET /apple-app-site-association — returns AASA when configured', async () => {
    const app = await mountDeepLinks({ APPLE_TEAM_ID: 'REALTEAMID' });

    const res = await request(app).get('/apple-app-site-association').expect(200);
    assert.ok(res.body.applinks);
    assert.ok(res.body.applinks.details[0].appIDs[0].startsWith('REALTEAMID'));
    // Crew invite links open the app when it is installed.
    assert.ok(res.body.applinks.details[0].paths.includes('/join/*'));
    assert.ok(res.body.applinks.details[0].components.some((c: any) => c['/'] === '/join/*'));
    // Paths the app rewrites to mobile screens (packages/mobile/app/+native-intent.tsx).
    for (const p of ['/s/*', '/compare', '/crew', '/friend-picks', '/wrap', '/rate']) assert.ok(res.body.applinks.details[0].paths.includes(p), p);
  });

  test('GET /apple-app-site-association — 503 when not configured', async () => {
    const app = await mountDeepLinks({ APPLE_TEAM_ID: '' });

    const res = await request(app).get('/apple-app-site-association').expect(503);
    assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
  });

  test('GET /apple-app-site-association — 503 for placeholder TEAMID', async () => {
    const app = await mountDeepLinks({ APPLE_TEAM_ID: 'TEAMID' });

    await request(app).get('/apple-app-site-association').expect(503);
  });

  test('GET /assetlinks.json — returns asset links when configured', async () => {
    const app = await mountDeepLinks({ ANDROID_CERT_FINGERPRINTS: 'AA:BB,CC:DD' });

    const res = await request(app).get('/assetlinks.json').expect(200);
    assert.ok(Array.isArray(res.body));
    assert.equal(res.body[0].target.sha256_cert_fingerprints.length, 2);
    assert.equal(res.body[0].target.package_name, 'us.festie.app');
  });

  test('GET /assetlinks.json — 503 when not configured', async () => {
    const app = await mountDeepLinks({ ANDROID_CERT_FINGERPRINTS: '' });

    const res = await request(app).get('/assetlinks.json').expect(503);
    assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 10. analytics-install.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/analytics-install', () => {
  async function mountAnalytics(overrides: any = {}) {
    const deps = baseDeps(overrides);
    const { default: createAnalyticsInstallRoutes } = await import('../routes/analytics-install.js');
    const router = createAnalyticsInstallRoutes(deps);
    return mountApp(router);
  }

  test('POST /install — accepts valid event and returns 204', async () => {
    const pool = makePool();
    const app = await mountAnalytics({ pool });

    await request(app).post('/install').send({ platform: 'ios', event: 'shown' }).expect(204);

    assert.ok(pool.query.mock.calls.length >= 1);
  });

  test('POST /install — rejects invalid platform', async () => {
    const app = await mountAnalytics({ pool: makePool() });

    const res = await request(app).post('/install').send({ platform: 'windows', event: 'shown' }).expect(400);

    assert.match(res.body.error.message, /invalid platform/i);
  });

  test('POST /install — rejects invalid event', async () => {
    const app = await mountAnalytics({ pool: makePool() });

    const res = await request(app).post('/install').send({ platform: 'ios', event: 'hacked' }).expect(400);

    assert.match(res.body.error.message, /invalid event/i);
  });

  test('POST /install — returns 204 when no pool available', async () => {
    const app = await mountAnalytics({ pool: null, stores: { pool: null } });

    await request(app).post('/install').send({ platform: 'android', event: 'accepted' }).expect(204);
  });

  test('POST /install — handles DB error gracefully (still 204)', async () => {
    const pool = {
      query: mock.fn(async () => {
        throw new Error('DB down');
      }),
    };
    const app = await mountAnalytics({ pool });

    await request(app).post('/install').send({ platform: 'desktop', event: 'dismissed' }).expect(204);
  });

  test('POST /install — clamps engagement_ms', async () => {
    const pool = makePool();
    const app = await mountAnalytics({ pool });

    await request(app).post('/install').send({ platform: 'ios', event: 'shown', engagement_ms: 999999999 }).expect(204);

    const queryArgs = (pool.query.mock.calls[0] as any).arguments[1];
    // engagement_ms should be clamped to 86_400_000
    assert.ok(queryArgs[3] <= 86_400_000);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 11. client-metrics.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/client-metrics', () => {
  async function mountMetrics(overrides: any = {}) {
    const deps = baseDeps({
      promMetrics: null, // No prom-client in test
      ...overrides,
    });
    const { default: createClientMetricsRoutes } = await import('../routes/client-metrics.js');
    const router = createClientMetricsRoutes(deps);
    return mountApp(router);
  }

  test('POST /web-vitals — accepts valid LCP metric', async () => {
    const app = await mountMetrics();

    await request(app)
      .post('/web-vitals')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: 'LCP', value: 2500, rating: 'good', navigationType: 'navigate' }))
      .expect(204);
  });

  test('POST /web-vitals — accepts text body (sendBeacon format)', async () => {
    const app = await mountMetrics();

    await request(app)
      .post('/web-vitals')
      .set('Content-Type', 'text/plain')
      .send(JSON.stringify({ name: 'CLS', value: 0.1, rating: 'good' }))
      .expect(204);
  });

  test('POST /web-vitals — rejects invalid metric name', async () => {
    const app = await mountMetrics();

    await request(app)
      .post('/web-vitals')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: 'FAKE', value: 100 }))
      .expect(204); // Still 204 — fire-and-forget
  });

  test('POST /web-vitals — drops value out of range', async () => {
    const app = await mountMetrics();

    await request(app)
      .post('/web-vitals')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: 'LCP', value: 999999 }))
      .expect(204);
  });

  test('POST /web-vitals — handles non-object body', async () => {
    const app = await mountMetrics();

    await request(app).post('/web-vitals').set('Content-Type', 'text/plain').send('not json at all').expect(204);
  });

  test('POST /web-vitals — records to histogram when promMetrics available', async () => {
    const observeFn = mock.fn();
    const mockRegistry = {
      getSingleMetric: () => ({ observe: observeFn }),
      registerMetric: noop,
    };
    const app = await mountMetrics({
      promMetrics: { available: true, client: {}, registry: mockRegistry },
    });

    await request(app)
      .post('/web-vitals')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: 'FCP', value: 1200, navigationType: 'reload' }))
      .expect(204);

    assert.ok(observeFn.mock.calls.length >= 1);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 12. activity.js
// ════════════════════════════════════════════════════════════════════════════

describe('routes/activity', () => {
  async function mountActivity(overrides: any = {}) {
    const deps = baseDeps({
      stores: {
        pool: makePool(),
        crews: {
          getMember: mock.fn(async () => ({ role: 'member' })),
        },
        activity: {
          getByCrew: mock.fn(async () => ({ items: [{ id: 'act-1', type: 'poll-created' }], nextCursor: null })),
        },
      },
      ...overrides,
    });
    const { default: createActivityRoutes } = await import('../routes/activity.js');
    const router = createActivityRoutes(deps);
    return mountApp(router);
  }

  test('GET /crews/:crewId/activity — returns activity list', async () => {
    const app = await mountActivity();

    const res = await request(app).get('/crews/crew-1/activity').expect(200);
    assert.equal(res.body.error, null);
    assert.ok(Array.isArray(res.body.data.items));
    assert.equal(res.body.data.items.length, 1);
  });

  test('GET /crews/:crewId/activity — rejects non-member', async () => {
    const app = await mountActivity({
      stores: {
        pool: makePool(),
        crews: { getMember: mock.fn(async () => null) },
        activity: { getByCrew: mock.fn(noopAsync) },
      },
    });

    await request(app).get('/crews/crew-1/activity').expect(403);
  });

  test('GET /crews/:crewId/activity — rejects invalid crew ID', async () => {
    const app = await mountActivity({
      sanitizeIdentifier: () => '',
    });

    const res = await request(app).get('/crews/bad-id/activity').expect(400);
    assert.equal(res.body.error.code, 'INVALID_INPUT');
  });

  test('GET /crews/:crewId/activity — handles DB error', async () => {
    const app = await mountActivity({
      stores: {
        pool: makePool(),
        crews: {
          getMember: mock.fn(async () => {
            throw new Error('DB down');
          }),
        },
        activity: { getByCrew: mock.fn(noopAsync) },
      },
    });

    await request(app).get('/crews/crew-1/activity').expect(500);
  });
});
