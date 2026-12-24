import type { TestServer } from './_boot-server';
import 'dotenv/config';
/**
 * Profiles Route Tests (Agent 5)
 * Covers: join-festival flow, pick set priority transitions,
 *         ETag optimistic concurrency (If-Match → 409),
 *         admin soft-delete of profiles.
 */

import assert from 'node:assert/strict';
import path from 'path';
import { afterEach, describe, mock, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { Pool } from 'pg';
import { bootServer } from './_boot-server';
import { registerUser as registerSharedUser } from './_integration-helpers';
import createProfilesRoutes from '../routes/profiles.js';
import { serializeProfileForViewer } from '../lib/helpers/export-utils.js';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response.js';
import { requireTestDatabaseUrl } from './_test-schema';

const DEFAULT_PASSWORD = 'Str0ngTest!Pw';
const TRUSTED_MUTATION_HEADER = 'x-festie-request';

const TEST_DATABASE_URL = requireTestDatabaseUrl();

// Unique fixture per run so we can DELETE BY EXACT ID
const RUN_ID = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
function makeFestivalFixture() {
  const festId = `fest-prof-${RUN_ID}`;
  return {
    id: festId,
    name: 'Profiles Test Fest',
    location: 'TestLand',
    stages: [
      { id: `stg-main-${RUN_ID}`, name: 'Main', color: '#ff3366' },
      { id: `stg-forest-${RUN_ID}`, name: 'Forest', color: '#00e8d0' },
    ],
    days: [
      {
        label: 'Friday',
        date: '2026-06-05',
        sets: [
          {
            id: `set-a-${RUN_ID}`,
            artist: 'Alpha',
            stageId: `stg-main-${RUN_ID}`,
            startTime: '10:00',
            endTime: '11:00',
          },
          {
            id: `set-b-${RUN_ID}`,
            artist: 'Beta',
            stageId: `stg-forest-${RUN_ID}`,
            startTime: '10:30',
            endTime: '11:30',
          },
          {
            id: `set-c-${RUN_ID}`,
            artist: 'Gamma',
            stageId: `stg-main-${RUN_ID}`,
            startTime: '12:00',
            endTime: '13:00',
          },
        ],
      },
    ],
  };
}

async function seedFestival(festival: any) {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    await pool.query(
      'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW()) ON CONFLICT (id) DO NOTHING',
      [festival.id, festival.name, festival.location],
    );
    for (let si = 0; si < festival.stages.length; si++) {
      const st = festival.stages[si];
      await pool.query(
        'INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
        [festival.id, st.id, st.name, st.color, si],
      );
    }
    for (let di = 0; di < festival.days.length; di++) {
      const day = festival.days[di];
      await pool.query(
        'INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
        [festival.id, di, day.label, day.date],
      );
      for (let sei = 0; sei < day.sets.length; sei++) {
        const s = day.sets[sei];
        await pool.query(
          'INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING',
          [s.id, festival.id, di, s.artist, s.stageId, s.startTime, s.endTime, sei],
        );
      }
    }
  } finally {
    await pool.end();
  }
}

const createdUserIds: any[] = [];
const createdFestivalIds = new Set<string>();

async function cleanupCreated() {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    if (createdUserIds.length > 0) {
      await pool.query(
        'DELETE FROM festival_profile_picks WHERE profile_id IN (SELECT id FROM festival_profiles WHERE user_id = ANY($1))',
        [createdUserIds],
      );
      await pool.query('DELETE FROM festival_profiles WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM crews WHERE id IN (SELECT crew_id FROM crew_members WHERE user_id = ANY($1))', [createdUserIds]);
      await pool.query('DELETE FROM notification_log WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM refresh_tokens WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM user_sessions WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM user_roles WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM email_verification_tokens WHERE user_id = ANY($1)', [createdUserIds]);
      await pool.query('DELETE FROM users WHERE id = ANY($1)', [createdUserIds]);
    }
    for (const fid of createdFestivalIds) {
      // Delete BY EXACT ID
      await pool.query('DELETE FROM festival_sets WHERE festival_id = $1', [fid]);
      await pool.query('DELETE FROM festival_days WHERE festival_id = $1', [fid]);
      await pool.query('DELETE FROM festival_stages WHERE festival_id = $1', [fid]);
      await pool.query('DELETE FROM festivals WHERE id = $1', [fid]);
    }
  } finally {
    await pool.end();
    createdUserIds.length = 0;
    createdFestivalIds.clear();
  }
}

async function startServer(overrides: any = {}) {
  let festival!: ReturnType<typeof makeFestivalFixture>;
  const server = await bootServer(TEST_DATABASE_URL!, { AUTH_RATE_LIMIT_MAX: 1000, ...overrides }, async () => {
    festival = makeFestivalFixture();
    await seedFestival(festival);
    createdFestivalIds.add(festival.id);
  });
  return { ...server, festival };
}

async function registerUser(server: TestServer, username: any, password = DEFAULT_PASSWORD) {
  const data = await registerSharedUser(server, username, password);
  createdUserIds.push(data.user.id);
  return data;
}

async function joinFestival(server: TestServer, token: any, festivalId: any) {
  const res = await server.request
    .post('/api/v1/profiles')
    .set('x-user-token', token)
    .set(TRUSTED_MUTATION_HEADER, '1')
    .send({ festivalId });
  assert.equal(res.status, 200, `join failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

async function grantAdminTo(username: any) {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id, granted_by, granted_at)
       SELECT u.id, r.id, NULL, NOW()
         FROM users u, roles r
        WHERE u.username = $1 AND r.name = 'admin'
       ON CONFLICT (user_id, role_id) DO NOTHING`,
      [username],
    );
  } finally {
    await pool.end();
  }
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
  await cleanupCreated();
});

// ──────────────────────────────────────────────────────────────────────────
// Join festival
// ──────────────────────────────────────────────────────────────────────────

describe('profiles: join festival', { concurrency: 1 }, () => {
  test('requires authentication', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/profiles')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ festivalId: server.festival.id });
    assert.equal(res.status, 401);
  });

  test('returns 404 for unknown festival', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `pj-unknown-${Date.now()}`);
    const res = await server.request
      .post('/api/v1/profiles')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ festivalId: 'does-not-exist-zzz' });
    assert.equal(res.status, 404);
  });

  test('creates new profile on first join', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `pj-new-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);
    assert.ok(profile.id);
    assert.equal(profile.festivalId, server.festival.id);
  });

  test('returns existing profile on repeated join (idempotent)', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `pj-idem-${Date.now()}`);
    const a = await joinFestival(server, user.token, server.festival.id);
    const b = await joinFestival(server, user.token, server.festival.id);
    assert.equal(a.id, b.id);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Pick priority transitions
// ──────────────────────────────────────────────────────────────────────────

describe('profiles: pick priority transitions', { concurrency: 1 }, () => {
  test('sets a pick to "must"', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `pk-must-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);
    const setId = server.festival.days[0]!.sets[0]!.id;

    const res = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { [setId]: 'must' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.picks[setId], 'must');
  });

  test('transitions pick must → maybe → removed', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `pk-trans-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);
    const setId = server.festival.days[0]!.sets[1]!.id;

    const url = `/api/v1/profiles/${profile.id}`;

    const r1 = await server.request
      .put(url)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { [setId]: 'must' } });
    assert.equal(r1.body.data.picks[setId], 'must');

    const r2 = await server.request
      .put(url)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { [setId]: 'maybe' } });
    assert.equal(r2.body.data.picks[setId], 'maybe');

    const r3 = await server.request
      .put(url)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: {} });
    assert.ok(!r3.body.data.picks || !r3.body.data.picks[setId]);
  });

  test('rejects pick for unknown set id with 400', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `pk-bad-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);

    const res = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { 'set-doesnt-exist': 'must' } });
    assert.equal(res.status, 400);
  });

  test('rejects updates to other users profiles with 403', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const userA = await registerUser(server, `pk-a-${ts}`);
    const userB = await registerUser(server, `pk-b-${ts}`);
    const profileA = await joinFestival(server, userA.token, server.festival.id);
    await joinFestival(server, userB.token, server.festival.id);

    const res = await server.request
      .put(`/api/v1/profiles/${profileA.id}`)
      .set('x-user-token', userB.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { [server.festival.days[0]!.sets[0]!.id]: 'must' } });
    assert.equal(res.status, 403);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// ETag optimistic concurrency
// ──────────────────────────────────────────────────────────────────────────

describe('profiles: ETag optimistic concurrency', { concurrency: 1 }, () => {
  test('successful update returns an ETag header', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `etag-hdr-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);

    const res = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { [server.festival.days[0]!.sets[0]!.id]: 'must' } });
    assert.equal(res.status, 200);
    // ETag is set when updatedAt is populated
    assert.ok(res.headers.etag || res.headers.ETag, 'expected ETag header on successful update');
  });

  test('If-Match with wrong etag returns 409 (version mismatch)', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `etag-bad-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);

    // First update establishes updatedAt
    await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { [server.festival.days[0]!.sets[0]!.id]: 'must' } })
      .expect(200);

    // Now try with an obviously wrong If-Match
    const conflict = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .set('If-Match', '"1970-01-01T00:00:00.000Z"')
      .send({ picks: { [server.festival.days[0]!.sets[1]!.id]: 'maybe' } });
    // Route sends 409 with VERSION_MISMATCH
    assert.equal(conflict.status, 409);
  });

  test('If-Match with correct etag succeeds', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `etag-ok-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);

    const first = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { [server.festival.days[0]!.sets[0]!.id]: 'must' } });
    assert.equal(first.status, 200);
    const etag = first.headers.etag || first.headers.ETag;
    assert.ok(etag);

    const second = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .set('If-Match', etag)
      .send({ picks: { [server.festival.days[0]!.sets[1]!.id]: 'maybe' } });
    assert.equal(second.status, 200);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Admin profile delete (soft-delete)
// ──────────────────────────────────────────────────────────────────────────

// ──────────────────────────────────────────────────────────────────────────
// Reminders write path
// ──────────────────────────────────────────────────────────────────────────

describe('profiles: reminders write path', { concurrency: 1 }, () => {
  test('PUT persists reminders and they read back via GET', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `rem-write-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);
    const setId = server.festival.days[0]!.sets[0]!.id;

    // PUT the profile with a reminder (lead minutes must be one of the
    // ALLOWED_REMINDER_MINUTES values: 5, 10, 15, 30, 60).
    const putRes = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ reminders: { [setId]: 15 } });
    assert.equal(putRes.status, 200);
    // serializeOwnProfile exposes reminders to the owner on the write response.
    assert.deepEqual(putRes.body.data.reminders, { [setId]: 15 });

    // GET it back via the festival roster — the owning viewer sees reminders.
    const getRes = await server.request.get(`/api/v1/profiles/${server.festival.id}`).set('x-user-token', user.token);
    assert.equal(getRes.status, 200);
    const mine = getRes.body.data.find((p: any) => p.id === profile.id);
    assert.ok(mine, 'own profile should be present in festival roster');
    assert.deepEqual(mine.reminders, { [setId]: 15 });
  });

  test('drops reminders for sets no longer in the lineup instead of rejecting the save', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `rem-badset-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);
    const setId = server.festival.days[0]!.sets[0]!.id;

    const res = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ reminders: { 'set-does-not-exist': 15, [setId]: 10 } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.reminders, { [setId]: 10 });
  });

  test('enforces the 200-reminder cap with 400', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `rem-cap-${Date.now()}`);
    const profile = await joinFestival(server, user.token, server.festival.id);

    // 201 reminders (over the route's 200 cap). Each value is a valid lead
    // (15) so the Zod schema passes; the route's count cap (checked before the
    // set-reference validation) is what rejects the payload.
    const reminders: Record<string, number> = {};
    for (let i = 0; i < 201; i++) reminders[`set-cap-${i}`] = 15;

    const res = await server.request
      .put(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ reminders });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error?.message || res.body.error || ''), /200 reminders/i);
  });
});

describe('profiles: admin soft-delete', { concurrency: 1 }, () => {
  test('non-admin cannot delete a profile', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const user = await registerUser(server, `sd-user-${ts}`);
    const profile = await joinFestival(server, user.token, server.festival.id);

    const res = await server.request
      .delete(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1');
    assert.equal(res.status, 403);
  });

  test('admin can soft-delete a profile', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const user = await registerUser(server, `sd-owner-${ts}`);
    const adminName = `sd-admin-${ts}`;
    const admin = await registerUser(server, adminName, 'test-admin-password-pass');
    await grantAdminTo(adminName);

    // Re-login admin after role grant (some codepaths cache token claims)
    const loginRes = await server.request
      .post('/api/v1/auth/login')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ username: adminName, password: 'test-admin-password-pass' });
    const adminToken = loginRes.body.data?.token || admin.token;

    const profile = await joinFestival(server, user.token, server.festival.id);

    const res = await server.request
      .delete(`/api/v1/profiles/${profile.id}`)
      .set('x-user-token', adminToken)
      .set(TRUSTED_MUTATION_HEADER, '1');
    assert.equal(res.status, 200);
    assert.equal(res.body.data?.success, true);
  });

  test('admin delete on unknown profile returns 404', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const adminName = `sd-admin2-${ts}`;
    const admin = await registerUser(server, adminName, 'test-admin-password-pass');
    await grantAdminTo(adminName);
    const loginRes = await server.request
      .post('/api/v1/auth/login')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ username: adminName, password: 'test-admin-password-pass' });
    const adminToken = loginRes.body.data?.token || admin.token;

    const res = await server.request
      .delete('/api/v1/profiles/prof-nonexistent-zzz')
      .set('x-user-token', adminToken)
      .set(TRUSTED_MUTATION_HEADER, '1');
    assert.equal(res.status, 404);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Festival list read (T58): picks-only list, viewer row from the full profile
// ──────────────────────────────────────────────────────────────────────────

describe('profiles: festival list reads picks only', () => {
  const own = {
    id: 'p-own', festivalId: 'f1', userId: 'u-own', name: 'Own',
    picks: { s1: 'must' }, notes: { s1: 'front left' }, reminders: { s1: 15 },
  };
  const listed = [
    { ...own, notes: {}, reminders: {} },
    { id: 'p-other', festivalId: 'f1', userId: 'u-other', name: 'Other', picks: { s1: 'maybe' }, notes: {}, reminders: {} },
  ];

  function buildApp(list: any[]) {
    const stores = {
      profiles: {
        listPicksByFestival: mock.fn(async () => list),
        getByFestival: mock.fn(async () => []),
        pickCountsByFestival: mock.fn(async () => ({ s1: 1 })),
      },
      users: { getAvatarsByIds: mock.fn(async () => new Map()) },
      crews: { listCrewmateIds: mock.fn(async () => new Map()) },
    };
    const pass = () => (_req: any, _res: any, next: any) => next();
    const router = createProfilesRoutes({
      express,
      log: { error: () => {}, warn: () => {}, info: () => {} },
      userAuth: (req: any, _res: any, next: any) => { req.user = { userId: 'u-own' }; next(); },
      adminAuth: pass(),
      setNoStore: () => {},
      getFestivalById: async (id: string) => ({ id }),
      getUserFestivalProfile: async () => own,
      serializeProfileForViewer,
      sendSuccess,
      sendError,
      ErrorCodes,
      rateLimit: pass,
      schemas: {},
      validate: pass,
      validateParams: () => (req: any, _res: any, next: any) => { req.validatedParams = req.params; next(); },
      validateQuery: () => (req: any, _res: any, next: any) => { req.validatedQuery = req.query; next(); },
      stores,
    } as any);
    const app = express();
    app.use('/profiles', router);
    return { app, stores };
  }

  test('calls listPicksByFestival once, getByFestival never, and keeps the viewer notes', async () => {
    const { app, stores } = buildApp(listed);
    const res = await request(app).get('/profiles/f1');
    assert.equal(res.status, 200);
    assert.equal(stores.profiles.listPicksByFestival.mock.callCount(), 1);
    assert.equal(stores.profiles.getByFestival.mock.callCount(), 0);
    const mine = res.body.data.find((p: any) => p.id === 'p-own');
    assert.deepEqual(mine.notes, { s1: 'front left' });
    assert.deepEqual(mine.reminders, { s1: 15 });
    assert.deepEqual(res.body.meta.pickCounts, { s1: 1 });
  });

  test('reads only the visible users profiles and takes counts from the store', async () => {
    const { app, stores } = buildApp(listed);
    await request(app).get('/profiles/f1');
    assert.deepEqual(stores.profiles.listPicksByFestival.mock.calls[0]!.arguments, ['f1', ['u-own']]);
    assert.deepEqual(stores.profiles.pickCountsByFestival.mock.calls[0]!.arguments, ['f1', 'u-own']);
  });

  test('a viewer row missing from the list is not added back', async () => {
    const { app } = buildApp(listed.slice(1));
    const res = await request(app).get('/profiles/f1');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, []);
  });

  test('drops attendees who share no crew with the viewer, and counts their picks anonymously', async () => {
    const { app } = buildApp(listed);
    const res = await request(app).get('/profiles/f1');
    assert.deepEqual(res.body.data.map((p: any) => p.id), ['p-own']);
    assert.deepEqual(res.body.meta.pickCounts, { s1: 1 });
  });
});

describe('profiles: festival list pages in SQL', { concurrency: 1 }, () => {
  test('walks every profile once by cursor and counts picks of other users', async () => {
    const server = await startServer();
    servers.push(server);
    const tag = Date.now();
    const setId = `set-a-${RUN_ID}`;
    const tokens: string[] = [];
    for (let i = 0; i < 3; i++) {
      const user = await registerUser(server, `pg-${tag}-${i}`);
      const profile = await joinFestival(server, user.token, server.festival.id);
      await server.request
        .put(`/api/v1/profiles/${profile.id}`)
        .set('x-user-token', user.token)
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({ picks: { [setId]: 'must' } })
        .expect(200);
      tokens.push(user.token);
    }
    // The list shows only the caller and crew mates, so put all three in one crew to page through them.
    const crew = (
      await server.request.post('/api/v1/crews').set('x-user-token', tokens[0]!).send({ name: 'Pager', festivalId: server.festival.id }).expect(201)
    ).body.data;
    for (const token of tokens.slice(1)) {
      await server.request.post('/api/v1/crews/join').set('x-user-token', token).send({ inviteCode: crew.inviteCode }).expect(200);
    }
    const url = `/api/v1/profiles/${server.festival.id}`;
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 5; guard++) {
      const res: any = await server.request
        .get(cursor ? `${url}?limit=2&cursor=${cursor}` : `${url}?limit=2`)
        .set('x-user-token', tokens[0]!)
        .expect(200);
      assert.ok(res.body.data.length <= 2);
      assert.equal(res.body.meta.pagination.total, 3);
      assert.deepEqual(res.body.meta.pickCounts, { [setId]: 2 });
      seen.push(...res.body.data.map((p: any) => p.id));
      cursor = res.body.meta.pagination.nextCursor;
      if (!cursor) break;
    }
    assert.equal(seen.length, 3);
    assert.equal(new Set(seen).size, 3);
  });

  test('an unusable cursor starts at the first page', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, `pg-bad-${Date.now()}`);
    await joinFestival(server, user.token, server.festival.id);
    const bad = Buffer.from(JSON.stringify({ value: 'not-a-date', id: 'x' })).toString('base64url');
    const res = await server.request
      .get(`/api/v1/profiles/${server.festival.id}?limit=2&cursor=${bad}`)
      .set('x-user-token', user.token)
      .expect(200);
    assert.equal(res.body.data.length, 1);
  });

  test('lists the viewer and live crew mates only: no deleted, removed or crewless user; a blocked mate stays', async () => {
    const server = await startServer();
    servers.push(server);
    const festivalId = server.festival.id;
    const tag = Date.now();
    const people: Record<string, { token: string; id: string }> = {};
    for (const name of ['viewer', 'mate', 'blocked', 'deleted', 'removed', 'stranger']) {
      const user = await registerUser(server, `vis-${tag}-${name}`);
      await joinFestival(server, user.token, festivalId);
      people[name] = { token: user.token, id: user.user.id };
    }
    const names = async (query = '') => {
      const res = await server.request.get(`/api/v1/profiles/${festivalId}${query}`).set('x-user-token', people.viewer!.token).expect(200);
      const nameById = new Map(Object.entries(people).map(([name, { id }]) => [id, name]));
      return { rows: res.body.data, names: res.body.data.map((p: any) => nameById.get(p.userId)).sort(), total: res.body.meta.pagination?.total };
    };
    assert.deepEqual((await names()).names, ['viewer'], 'a viewer without a crew sees their own profile');

    const crew = (
      await server.request.post('/api/v1/crews').set('x-user-token', people.viewer!.token).send({ name: 'Visible', festivalId }).expect(201)
    ).body.data;
    for (const name of ['mate', 'blocked', 'deleted', 'removed']) {
      await server.request.post('/api/v1/crews/join').set('x-user-token', people[name]!.token).send({ inviteCode: crew.inviteCode }).expect(200);
    }
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [people.viewer!.id, people.blocked!.id]);
      await pool.query('DELETE FROM crew_members WHERE crew_id = $1 AND user_id = $2', [crew.id, people.removed!.id]);
      await pool.query(`UPDATE users SET avatar_key = 'vis-key', avatar_version = 'v1' WHERE id = $1`, [people.mate!.id]);
      // Only the users row is deleted: the profile and the crew membership are still live.
      await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [people.deleted!.id]);
    } finally {
      await pool.end();
    }

    const list = await names();
    assert.deepEqual(list.names, ['blocked', 'mate', 'viewer']);
    assert.equal(list.rows.find((p: any) => p.userId === people.mate!.id).avatarUrl, '/uploads/avatars/vis-key.webp?v=v1');
    const page = await names('?limit=10');
    assert.deepEqual(page.names, ['blocked', 'mate', 'viewer']);
    assert.equal(page.total, 3);
  });
});
