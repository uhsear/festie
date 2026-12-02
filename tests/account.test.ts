import 'dotenv/config';
/**
 * Integration tests for routes/account.js
 * Covers: PUT/PATCH /username (auth, conflict, rename success),
 *         POST/DELETE /avatar, DELETE / (soft-delete), GET /export (GDPR data export).
 *
 * Mirrors the setup pattern from tests/critical-paths.test.js.
 */

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import request from 'supertest';
import express from 'express';
import { Pool } from 'pg';
import { bootServer } from './_boot-server';
import createAccountRoutes from '../routes/account';
import { TEST_DATABASE_URL, skip } from './_test-schema';
import type { TestServer } from './_boot-server';

const DEFAULT_PASSWORD = 'Str0ngTest!Pw';
const TRUSTED_MUTATION_HEADER = 'x-festie-request';

// Valid 2x2 PNG (Sharp-parseable)
const AVATAR_FIXTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DwnwGM/zMwAAAf7gP9qS/A4gAAAABJRU5ErkJggg==',
  'base64',
);

// DB skip-gate: these integration tests require a live Postgres database.
// Set TEST_DATABASE_URL to run them (always set in CI). See tests/README.md.
// The shared helpers exit the process without a test database, so load them only when it exists.
const helpers = skip ? null : await import('./_integration-helpers');
const { registerFlatUser: registerUser } = (helpers ?? {}) as NonNullable<typeof helpers>;

const RUN_TAG = `acct-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function truncateAllTables() {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    await pool.query(`
      TRUNCATE TABLE
        email_verification_tokens, password_reset_tokens,
        audit_log, notification_topic_subs, notification_counts, notification_log,
        notification_preferences, device_tokens,
        crew_members, crews, festival_profile_notes,
        festival_profile_picks, festival_profiles, festival_sets, festival_days,
        festival_stages, festivals, user_sessions, user_roles, users
      CASCADE
    `);
  } finally {
    await pool.end();
  }
}

async function seedTestData() {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    await pool.query(
      'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW()) ON CONFLICT (id) DO NOTHING',
      [`fest-${RUN_TAG}`, 'Account Fest', 'Ground'],
    );
  } finally {
    await pool.end();
  }
}

async function startServer(overrides: any = {}) {
  return bootServer(TEST_DATABASE_URL!, { AUTH_RATE_LIMIT_MAX: 1000, ...overrides }, async () => {
      await truncateAllTables();
      await seedTestData();
    });
}

let userCounter = 0;
function uniqueUsername(prefix: string) {
  userCounter += 1;
  // sanitizeString caps usernames at 30 chars in routes/auth.js; keep within limit.
  return `${prefix}-${RUN_TAG}-${userCounter}`.slice(0, 30);
}

const servers: TestServer[] = [];
afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop();
    try {
      await s?.close();
    } catch (_) {
      /* noop */
    }
  }
});

// ──────────────────────────────────────────────────────────────────────────
// Username change
// ──────────────────────────────────────────────────────────────────────────

describe('account: display name change', { concurrency: 1, skip }, () => {
  test('PUT /api/v1/account/display-name requires authentication (401)', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .put('/api/v1/account/display-name')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ displayName: 'Anything' });
    assert.equal(res.status, 401);
  });

  test('PUT /api/v1/account/display-name rejects empty value (400)', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('dnempty'));

    const res = await server.request
      .put('/api/v1/account/display-name')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ displayName: '   ' });
    assert.equal(res.status, 400);
  });

  test('PUT /api/v1/account/display-name sets the display name (200)', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('dnok'));

    const res = await server.request
      .put('/api/v1/account/display-name')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ displayName: 'Festival Fiona' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data?.user?.name, 'Festival Fiona');
  });

  test('PATCH /api/v1/account/display-name behaves identically to PUT', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('dnpatch'));

    const res = await server.request
      .patch('/api/v1/account/display-name')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ displayName: 'Patched Pat' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data?.user?.name, 'Patched Pat');
  });

  test('username is no longer self-editable — PUT /account/username is gone (404)', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('noedit'));

    const res = await server.request
      .put('/api/v1/account/username')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ username: uniqueUsername('hacked') });
    assert.equal(res.status, 404);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Avatar upload / delete
// ──────────────────────────────────────────────────────────────────────────

describe('account: avatar', { concurrency: 1, skip }, () => {
  test('uploads a valid PNG and returns an avatar URL or key', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('avok'));

    const res = await server.request
      .post('/api/v1/account/avatar')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .attach('avatar', AVATAR_FIXTURE, { filename: 'avatar.png', contentType: 'image/png' });
    assert.equal(res.status, 200);

    // serializePublicUser output is nested at data.user; accept either avatarUrl
    // (public serializer) or avatarKey (raw).
    const avatarRef = res.body.data?.user?.avatarUrl || res.body.data?.avatarUrl || res.body.data?.user?.avatarKey;
    assert.ok(avatarRef, 'avatar url or key should be returned on successful upload');
  });

  test('rejects non-image upload (400)', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('avbad'));

    const res = await server.request
      .post('/api/v1/account/avatar')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .attach('avatar', Buffer.from('not an image'), {
        filename: 'evil.exe',
        contentType: 'application/octet-stream',
      });
    assert.equal(res.status, 400);
  });

  test('requires auth for avatar upload (401)', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/account/avatar')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .attach('avatar', AVATAR_FIXTURE, { filename: 'a.png', contentType: 'image/png' });
    assert.equal(res.status, 401);
  });

  test('DELETE /api/v1/account/avatar clears the avatar', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('avdel'));

    await server.request
      .post('/api/v1/account/avatar')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .attach('avatar', AVATAR_FIXTURE, { filename: 'a.png', contentType: 'image/png' })
      .expect(200);

    const delRes = await server.request
      .delete('/api/v1/account/avatar')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1');
    assert.equal(delRes.status, 200);

    const afterUrl = delRes.body.data?.user?.avatarUrl ?? delRes.body.data?.avatarUrl ?? null;
    assert.equal(afterUrl, null);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Account soft-delete
// ──────────────────────────────────────────────────────────────────────────

describe('account: soft-delete', { concurrency: 1, skip }, () => {
  test('rejects missing password', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('delnopw'));

    const res = await server.request
      .delete('/api/v1/account/')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({});
    // The schema allows no password (provider-only accounts); a password account still needs it.
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'MISSING_FIELD');
  });

  test('rejects wrong password with 403', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('delwrong'));

    const res = await server.request
      .delete('/api/v1/account/')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ password: 'wrong-password-999' });
    assert.equal(res.status, 403);
  });

  test('soft-deletes with correct password: sets deleted_at and invalidates session', async () => {
    const server = await startServer();
    servers.push(server);
    const username = uniqueUsername('delok');
    const user = await registerUser(server, username, DEFAULT_PASSWORD);

    const res = await server.request
      .delete('/api/v1/account/')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ password: DEFAULT_PASSWORD });
    assert.equal(res.status, 200);
    assert.ok(res.body.data?.deletionDate, 'response should include deletionDate');
    assert.deepEqual(res.body.data.handedOver, [], 'an account that owns no crew hands nothing over');

    // Subsequent auth check should fail (session invalidated).
    const verifyRes = await server.request.post('/api/v1/auth/verify').set('x-user-token', user.token);
    assert.equal(verifyRes.status, 401);

    // deleted_at set in DB
    const pool = new Pool({ connectionString: server.databaseUrl });
    try {
      const { rows } = await pool.query('SELECT deleted_at FROM users WHERE username = $1', [username]);
      assert.ok(rows.length >= 1);
      assert.ok(rows[0].deleted_at, 'deleted_at should be set after soft-delete');
    } finally {
      await pool.end();
    }
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Payment handles
// ──────────────────────────────────────────────────────────────────────────

describe('account: payment handles', { concurrency: 1, skip }, () => {
  test('an unchanged legacy handle does not block editing another one', async () => {
    const server = await startServer();
    servers.push(server);
    const username = uniqueUsername('legacyh');
    const user = await registerUser(server, username);

    // A cashtag saved under the old trim-only rules, which the current rules reject.
    const pool = new Pool({ connectionString: server.databaseUrl });
    try {
      await pool.query('UPDATE users SET cashapp_cashtag = $1 WHERE username = $2', ['jane_doe', username]);
    } finally {
      await pool.end();
    }

    const put = (body: Record<string, string>) =>
      server.request
        .put('/api/v1/account/payment-handles')
        .set('x-user-token', user.token)
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send(body);

    // An older client resends all three fields.
    const res = await put({ venmoHandle: 'jane-v', cashappCashtag: 'jane_doe', paypalHandle: '' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.venmoHandle, 'jane-v');
    assert.equal(res.body.data.user.cashappCashtag, 'jane_doe');

    // A changed value is still validated.
    assert.equal((await put({ cashappCashtag: 'jane.doe' })).status, 400);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// GDPR data export
// ──────────────────────────────────────────────────────────────────────────

describe('account: GDPR export', { concurrency: 1, skip }, () => {
  test('requires authentication (401)', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request.get('/api/v1/account/export');
    assert.equal(res.status, 401);
  });

  test('returns JSON attachment with user + profiles + crews', async () => {
    const server = await startServer();
    servers.push(server);
    const username = uniqueUsername('gdpr');
    const user = await registerUser(server, username);

    const res = await server.request.get('/api/v1/account/export').set('x-user-token', user.token);
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'] || '', /application\/json/);
    const disp = res.headers['content-disposition'] || '';
    assert.match(disp, /attachment/);
    assert.match(disp, /festie-data-/);

    const payload = res.body.data;
    assert.ok(payload, 'export payload present');
    assert.equal(payload.user?.username, username);
    assert.ok(Array.isArray(payload.profiles), 'profiles array in export');
    assert.deepEqual(payload.crews, []);
  });

  test('export lists the crews the user belongs to with only id, name, festivalId, role, joinedAt', async () => {
    const server = await startServer();
    servers.push(server);
    const ownerName = uniqueUsername('gdprco');
    const owner = await registerUser(server, ownerName);
    const member = await registerUser(server, uniqueUsername('gdprcm'));
    const festivalId = `fest-${RUN_TAG}`;
    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', owner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ name: 'Export Crew', festivalId })
      .expect(201);
    const crew = crewRes.body.data;
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', member.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: crew.inviteCode })
      .expect(200);

    const res = await server.request.get('/api/v1/account/export').set('x-user-token', member.token);
    assert.equal(res.status, 200);
    const crews = res.body.data.crews;
    assert.equal(crews.length, 1);
    assert.deepEqual(Object.keys(crews[0]).sort(), ['festivalId', 'id', 'joinedAt', 'name', 'role']);
    assert.equal(crews[0].id, crew.id);
    assert.equal(crews[0].name, 'Export Crew');
    assert.equal(crews[0].festivalId, festivalId);
    assert.equal(crews[0].role, 'member');
    const body = JSON.stringify(res.body.data);
    assert.ok(!body.includes(crew.inviteCode), 'invite code must not be exported');
    assert.ok(!body.includes(ownerName), 'other members must not be exported');
  });

  test('export includes email, displayName, dateOfBirth, paymentHandles, spotifyAccount (Art. 20 categories)', async () => {
    const server = await startServer();
    servers.push(server);
    const username = uniqueUsername('gdprfull');
    const user = await registerUser(server, username);

    // Set a display name so we can verify it appears in the export.
    await server.request
      .put('/api/v1/account/display-name')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ displayName: 'GDPR Full Name' })
      .expect(200);

    // Set payment handles so they appear in the export.
    await server.request
      .put('/api/v1/account/payment-handles')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ venmoHandle: 'testvenmo', cashappCashtag: 'testcash', paypalHandle: 'testpaypal' })
      .expect(200);

    const res = await server.request.get('/api/v1/account/export').set('x-user-token', user.token);
    assert.equal(res.status, 200);

    const payload = res.body.data;
    assert.ok(payload, 'export payload present');

    // email field present (may be null if not set at registration)
    assert.ok('email' in payload.user, 'export.user must include email field');

    // displayName updated above must appear
    assert.equal(payload.user.displayName, 'GDPR Full Name', 'export.user.displayName must reflect current value');

    // dateOfBirth must be present; we registered with 1995-01-01
    assert.ok('dateOfBirth' in payload.user, 'export.user must include dateOfBirth field');
    assert.ok(
      payload.user.dateOfBirth === null || typeof payload.user.dateOfBirth === 'string',
      'dateOfBirth must be a string or null',
    );

    // paymentHandles section with all three handles
    assert.ok(payload.user.paymentHandles, 'export.user.paymentHandles section required');
    assert.equal(payload.user.paymentHandles.venmoHandle, 'testvenmo');
    assert.equal(payload.user.paymentHandles.cashappCashtag, 'testcash');
    assert.equal(payload.user.paymentHandles.paypalHandle, 'testpaypal');

    // Spotify linkage section always present (null when not connected)
    assert.ok('spotifyAccount' in payload, 'export must include spotifyAccount section');
    // No Spotify connection made, so it should be null.
    assert.equal(payload.spotifyAccount, null, 'spotifyAccount is null when not connected');

    // Crew status section present (empty array when no statuses authored)
    if ('crewStatuses' in payload) {
      assert.ok(Array.isArray(payload.crewStatuses), 'crewStatuses must be an array');
    }

    // Sensitive fields must never appear in the export
    assert.equal(payload.user.passwordHash, undefined, 'passwordHash must not be exported');
    assert.equal(payload.user.password_hash, undefined, 'password_hash must not be exported');
  });

  test('rate-limits a second export within 24h (429)', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('gdprrl'));

    const first = await server.request.get('/api/v1/account/export').set('x-user-token', user.token);
    assert.equal(first.status, 200);

    const second = await server.request.get('/api/v1/account/export').set('x-user-token', user.token);
    assert.equal(second.status, 429);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// GDPR export limit across processes (mocked deps, no database)
// ──────────────────────────────────────────────────────────────────────────

// Two routers built from separate deps but one Redis stand in for two PM2
// processes that share a Redis server.
function fakeRedis() {
  const expiresAt = new Map<string, number>();
  const live = (key: string) => (expiresAt.get(key) ?? 0) > Date.now();
  return {
    async set(key: string, _value: string, _px: string, ms: number, _nx: string) {
      if (live(key)) return null;
      expiresAt.set(key, Date.now() + ms);
      return 'OK';
    },
    async pttl(key: string) {
      return live(key) ? expiresAt.get(key)! - Date.now() : -2;
    },
    async del(key: string) {
      return expiresAt.delete(key) ? 1 : 0;
    },
  };
}

function exportApp({ redis, notificationPrefsGet }: { redis: unknown; notificationPrefsGet?: () => Promise<unknown> }) {
  const passThrough = (_req: any, _res: any, next: any) => next();
  const deps: any = {
    express,
    config: { REDIS_PREFIX: 'fp:' },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    redis,
    userAuth: (req: any, _res: any, next: any) => {
      req.user = { userId: 'user-1', username: 'exporter' };
      next();
    },
    handleAvatarUpload: passThrough,
    rateLimit: () => passThrough,
    validate: () => passThrough,
    schemas: {},
    setNoStore: () => {},
    getUserById: async (id: string) => ({ id, username: 'exporter' }),
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: number, message: string, code: string, details: any = null) =>
      res.status(status).json({ data: null, error: { message, code, ...(details || {}) } }),
    ErrorCodes: { NOT_FOUND: 'NOT_FOUND', RATE_LIMITED: 'RATE_LIMITED', INTERNAL_ERROR: 'INTERNAL_ERROR' },
    stores: {
      profiles: { getByUserId: async () => [] },
      pool: { query: async () => ({ rows: [] }) },
      notificationPrefs: { get: notificationPrefsGet ?? (async () => ({})) },
    },
  };
  const app = express();
  app.use(createAccountRoutes(deps));
  return app;
}

describe('account: GDPR export limit (no database)', () => {
  test('a second export within 24h is 429, also on another process sharing Redis', async () => {
    const redis = fakeRedis();
    const first = exportApp({ redis });
    const second = exportApp({ redis });

    assert.equal((await request(first).get('/export')).status, 200);
    const blocked = await request(second).get('/export');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error.message, 'You can download your data once a day. Try again later.');
    const retryAfter = Number(blocked.headers['retry-after']);
    assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 86400, `Retry-After ${retryAfter}`);
    const retryAt = Date.parse(blocked.body.error.retryAt);
    assert.equal(new Date(retryAt).toISOString(), blocked.body.error.retryAt);
    assert.ok(retryAt > Date.now() && retryAt <= Date.now() + 86_400_000);
  });

  test('a failed export does not use up the day', async () => {
    const redis = fakeRedis();
    let fail = true;
    const app = exportApp({
      redis,
      notificationPrefsGet: async () => {
        if (fail) throw new Error('db hiccup');
        return {};
      },
    });

    assert.equal((await request(app).get('/export')).status, 500);
    fail = false;
    assert.equal((await request(app).get('/export')).status, 200);
  });

  test('without Redis the per-process limit applies the same rules', async () => {
    let fail = true;
    const app = exportApp({
      redis: null,
      notificationPrefsGet: async () => {
        if (fail) throw new Error('db hiccup');
        return {};
      },
    });

    assert.equal((await request(app).get('/export')).status, 500);
    fail = false;
    assert.equal((await request(app).get('/export')).status, 200);
    assert.equal((await request(app).get('/export')).status, 429);
  });

  test('a Redis error falls back to the per-process limit', async () => {
    const broken = {
      set: async () => {
        throw new Error('ECONNREFUSED');
      },
      pttl: async () => -2,
      del: async () => 0,
    };
    const app = exportApp({ redis: broken });

    assert.equal((await request(app).get('/export')).status, 200);
    assert.equal((await request(app).get('/export')).status, 429);
  });
});
