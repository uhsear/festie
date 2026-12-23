import 'dotenv/config';
/**
 * Integration tests for routes/crews.js
 * Covers: crew create/get, invite-code join & rotation, membership queries,
 *         expired invite, delete behavior, error paths.
 *
 * Response shape (verified against routes/crews.js::serializeCrewWithMembers):
 *   { id, festivalId, name, createdBy, maxMembers, createdAt, updatedAt,
 *     role, joinedAt, inviteCode, inviteExpiresAt,          // invite* only for owner
 *     members: [{ userId, username, avatarKey, avatarVersion, role, joinedAt }],
 *     memberCount }
 *
 * Invite regen response: { inviteCode, inviteExpiresAt } (no crew body)
 *
 * Note: The production crews store's `delete(crewId)` is a HARD delete, not a
 * soft-delete. Post-delete the crew is gone from listByUser and getById → 404.
 *
 * Mirrors the setup pattern from tests/critical-paths.test.js.
 */

import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { Pool } from 'pg';
import { bootServer } from './_boot-server';
import { TEST_DATABASE_URL, skip } from './_test-schema';
import { ioEmitter } from './_io-emitter';
import type { TestServer } from './_boot-server';

const TRUSTED_MUTATION_HEADER = 'x-festie-request';

// DB skip-gate: these integration tests require a live Postgres database.
// Set TEST_DATABASE_URL to run them (always set in CI). See tests/README.md.
// The shared helpers exit the process without a test database, so load them only when it exists.
const helpers = skip ? null : await import('./_integration-helpers');
const { registerFlatUser: registerUser, truncateAllTables, seedTestData } = (helpers ?? {}) as NonNullable<typeof helpers>;

const RUN_TAG = `crews-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

function createFestivalFixture() {
  return [{
    id: `fest-${RUN_TAG}`,
    name: 'Crew Test Fest',
    location: 'Test Grounds',
    stages: [{ id: 'main', name: 'Main Stage', color: '#ff3366' }],
    days: [{
      label: 'Friday',
      date: '2026-06-05',
      sets: [
        { id: `set-${RUN_TAG}-a`, artist: 'Alpha', stageId: 'main', startTime: '10:00', endTime: '11:00' },
      ],
    }],
  }];
}

async function startServer(overrides: any = {}) {
  const server = await bootServer(TEST_DATABASE_URL!, overrides, async () => {
      await truncateAllTables(TEST_DATABASE_URL!);
      await seedTestData(TEST_DATABASE_URL!, createFestivalFixture());
    });
  return { ...server, festivalId: `fest-${RUN_TAG}` };
}

let userCounter = 0;
function uniqueUsername(prefix: string) {
  userCounter += 1;
  return `${prefix}-${RUN_TAG}-${userCounter}`.slice(0, 30);
}

async function joinFestival(server: any, userToken: any, festivalId = server.festivalId) {
  const res = await server.request
    .post('/api/v1/profiles')
    .set('x-user-token', userToken)
    .send({ festivalId })
    .expect(200);
  return res.body.data;
}

async function createMember(server: any, prefix = 'user') {
  const user = await registerUser(server, uniqueUsername(prefix));
  await joinFestival(server, user.token);
  return user;
}

async function createCrew(server: any, token: any, name = `Crew ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`) {
  const res = await server.request
    .post('/api/v1/crews')
    .set('x-user-token', token)
    .set(TRUSTED_MUTATION_HEADER, '1')
    .send({ name, festivalId: server.festivalId })
    .expect(201);
  return res.body.data;
}

const servers: TestServer[] = [];
afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop();
    try { await s?.close(); } catch (_) { /* noop */ }
  }
});

describe('crews routes', { concurrency: 1, skip }, () => {
  test('POST /api/v1/crews creates a crew for a festival member', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await createMember(server, 'owner');

    const res = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ name: 'Sunset Crew', festivalId: server.festivalId })
      .expect(201);

    assert.equal(res.body.data.name, 'Sunset Crew');
    assert.equal(res.body.data.festivalId, server.festivalId);
    assert.equal(res.body.data.role, 'owner');
    assert.ok(res.body.data.id, 'crew id returned');
    assert.ok(res.body.data.inviteCode, 'owner should see invite code');
    assert.ok(Array.isArray(res.body.data.members));
    assert.equal(res.body.data.members.length, 1);
    assert.equal(res.body.data.memberCount, 1);
    assert.equal(res.body.data.members[0].userId, user.id);
    // Member shape (avatarKey/avatarVersion also present but nullable)
    assert.equal(res.body.data.members[0].role, 'owner');
    assert.equal(typeof res.body.data.members[0].username, 'string');
    assert.ok(res.body.data.members[0].joinedAt);
  });

  test('POST /api/v1/crews rejects missing name with 400', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await createMember(server);

    const res = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ festivalId: server.festivalId });
    assert.equal(res.status, 400);
  });

  test('POST /api/v1/crews creates the festival profile for a user without one', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await registerUser(server, uniqueUsername('noprofile'));

    const res = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ name: 'NoProfile', festivalId: server.festivalId });
    assert.equal(res.status, 201);

    const pool = new Pool({ connectionString: server.databaseUrl });
    try {
      const { rows } = await pool.query(
        'SELECT 1 FROM festival_profiles WHERE user_id = $1 AND festival_id = $2 AND deleted_at IS NULL',
        [user.id, server.festivalId],
      );
      assert.equal(rows.length, 1, 'create made the festival profile');
    } finally {
      await pool.end();
    }
  });

  test('POST /api/v1/crews refuses a fourth crew in the same festival', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await createMember(server, 'capped');
    for (let i = 0; i < 3; i++) await createCrew(server, user.token);

    const res = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ name: 'Fourth', festivalId: server.festivalId });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'MAX_LIMIT_REACHED');
    assert.equal(res.body.error.message, "You're already in 3 crews for this festival. Leave one to start another.");
  });

  test('GET /api/v1/crews/:crewId returns the crew for a member', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await createMember(server, 'owner');
    const crew = await createCrew(server, user.token);

    const res = await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', user.token)
      .expect(200);

    assert.equal(res.body.data.id, crew.id);
    assert.equal(res.body.data.role, 'owner');
    assert.ok(Array.isArray(res.body.data.members));
    assert.equal(res.body.data.memberCount, 1);
  });

  test('GET /api/v1/crews/:crewId returns 404 for unknown crew', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await createMember(server);

    const res = await server.request
      .get('/api/v1/crews/nonexistent-crew-id')
      .set('x-user-token', user.token);
    assert.equal(res.status, 404);
  });

  test('GET /api/v1/crews/:crewId returns 403 for non-members', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const outsider = await createMember(server, 'outsider');
    const crew = await createCrew(server, owner.token);

    const res = await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', outsider.token);
    assert.equal(res.status, 403);
  });

  test('GET /api/v1/crews/:crewId gives a non-member no crew or member data, and 404 wins over 403', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const outsider = await createMember(server, 'outsider');
    const crew = await createCrew(server, owner.token);

    const forbidden = await server.request.get(`/api/v1/crews/${crew.id}`).set('x-user-token', outsider.token);
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.error.code, 'FORBIDDEN');
    assert.equal(forbidden.body.data, null);
    const text = JSON.stringify(forbidden.body);
    assert.ok(!text.includes(owner.id), 'no member id in the 403 body');
    assert.ok(!text.includes(crew.name), 'no crew name in the 403 body');

    const missing = await server.request.get('/api/v1/crews/crew-that-does-not-exist').set('x-user-token', outsider.token);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, 'NOT_FOUND');
    assert.equal(missing.body.data, null);
  });

  test('GET /api/v1/crews/:crewId exposes members with userId/username/role/joinedAt', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const member = await createMember(server, 'member');
    const crew = await createCrew(server, owner.token);

    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', member.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: crew.inviteCode })
      .expect(200);

    const res = await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', owner.token)
      .expect(200);

    assert.equal(res.body.data.memberCount, 2);
    const mRow = res.body.data.members.find((m: any) => m.userId === member.id);
    assert.ok(mRow, 'member row present');
    assert.equal(mRow.role, 'member');
    assert.ok(mRow.joinedAt, 'joinedAt present');
    assert.equal(typeof mRow.username, 'string');
  });

  test('DELETE /api/v1/crews/:crewId as owner removes crew', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const crew = await createCrew(server, owner.token);

    await server.request
      .delete(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', owner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .expect(200);

    // Hard-deleted — should no longer appear in owner's list
    const listRes = await server.request
      .get('/api/v1/crews')
      .set('x-user-token', owner.token)
      .expect(200);
    assert.ok(!listRes.body.data.some((c: any) => c.id === crew.id),
      'deleted crew should not appear in list');

    // Direct fetch should be 404 (getById returns null after hard delete)
    const getRes = await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', owner.token);
    assert.equal(getRes.status, 404);
  });

  test('DELETE /api/v1/crews/:crewId rejects non-owners (403)', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const member = await createMember(server, 'member');
    const crew = await createCrew(server, owner.token);

    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', member.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: crew.inviteCode })
      .expect(200);

    const res = await server.request
      .delete(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', member.token)
      .set(TRUSTED_MUTATION_HEADER, '1');
    assert.equal(res.status, 403);
  });

  test('POST /api/v1/crews/join accepts a valid invite code', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const joiner = await createMember(server, 'joiner');
    const crew = await createCrew(server, owner.token);

    const res = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', joiner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: crew.inviteCode })
      .expect(200);

    assert.equal(res.body.data.id, crew.id);
    assert.equal(res.body.data.role, 'member');
    // Every member can share the invite (serializeCrew gates on membership).
    assert.equal(res.body.data.inviteCode, crew.inviteCode);
    assert.ok(res.body.data.inviteExpiresAt);
  });

  test('POST /api/v1/crews/join rejects unknown codes with 404', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await createMember(server);

    const res = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: 'ZZZZZZ' });
    assert.equal(res.status, 404);
  });

  test('POST /api/v1/crews/join is idempotent for an existing member (owner re-joining own crew)', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const crew = await createCrew(server, owner.token);

    const res = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', owner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: crew.inviteCode });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.id, crew.id);
    assert.equal(res.body.data.alreadyMember, true);
  });

  test('expired invite code returns 410 Gone', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const joiner = await createMember(server, 'joiner');
    const crew = await createCrew(server, owner.token);

    const pool = new Pool({ connectionString: server.databaseUrl });
    try {
      await pool.query(
        "UPDATE crews SET invite_expires_at = NOW() - INTERVAL '1 day' WHERE id = $1",
        [crew.id],
      );
    } finally {
      await pool.end();
    }

    const res = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', joiner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: crew.inviteCode });
    assert.equal(res.status, 410);
  });

  test('POST /:crewId/invite rotates code — old invalid, new works', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'owner');
    const joiner = await createMember(server, 'joiner');
    const crew = await createCrew(server, owner.token);
    const oldCode = crew.inviteCode;

    const rotateRes = await server.request
      .post(`/api/v1/crews/${crew.id}/invite`)
      .set('x-user-token', owner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .expect(200);

    // Invite regen response shape is { inviteCode, inviteExpiresAt } — NOT a full
    // crew body.
    const newCode = rotateRes.body.data.inviteCode;
    assert.ok(newCode, 'new invite code returned');
    assert.notEqual(newCode, oldCode);
    assert.ok(rotateRes.body.data.inviteExpiresAt, 'inviteExpiresAt returned');

    // Old code no longer works.
    const oldRes = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', joiner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: oldCode });
    assert.equal(oldRes.status, 404);

    // New code works.
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', joiner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ inviteCode: newCode })
      .expect(200);
  });

  // Regression: POST /:crewId/reform used to be a read-then-create with no lock
  // or unique constraint, so a concurrent/retried reform of the same source into
  // the same festival by the same user created TWO crews (finding #5). Migration
  // 061 adds the partial UNIQUE crews_reform_idem_uidx and the route absorbs the
  // 23505. We model the concurrent request AS a DB fact — an uncommitted INSERT
  // holding the reform's unique key — which is deterministic in both directions
  // rather than the timing-flaky Promise.all([reform, reform]).
  test('POST /:crewId/reform is serialized by the unique index — a racing reform returns the same crew, never a duplicate', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'reform-owner'); // profile in the seeded (source) festival
    const sourceCrew = await createCrew(server, owner.token, 'Reform Source');

    const targetFestivalId = `fest-${RUN_TAG}-target`;
    const rivalId = `crew-rival-${RUN_TAG}`;
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    let side: any;
    try {
      // Target festival must exist and the requester must have a profile there
      // (the route requires both) — commit these before the reform runs.
      await pool.query(
        'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
        [targetFestivalId, 'Target Fest', 'Test Grounds'],
      );
      // Seed the requester's target-festival profile directly (the reform route
      // requires it via a live store read). POST /api/v1/profiles can't be used
      // here — it validates the festival through the boot-time festival cache,
      // which never sees a festival inserted after the server started.
      await pool.query(
        'INSERT INTO festival_profiles (id, festival_id, user_id, name, created_at, updated_at) VALUES ($1, $2, $3, $4, NOW(), NOW())',
        [`profile-${RUN_TAG}-target`, targetFestivalId, owner.id, 'reform-owner'],
      );

      // Plant the winning reform UNCOMMITTED on a dedicated connection — this IS
      // the concurrent request, expressed at the DB layer. It holds the reform's
      // unique key (owner, target, sourceCrew.id) without committing.
      side = await pool.connect();
      await side.query('BEGIN');
      await side.query(
        "INSERT INTO crews (id, festival_id, name, created_by, invite_code, max_members, reformed_from, created_at, updated_at) VALUES ($1, $2, 'Reform Source', $3, $4, 30, $5, NOW(), NOW())",
        [rivalId, targetFestivalId, owner.id, `RIVAL${Date.now() % 100000}`, sourceCrew.id],
      );
      await side.query(
        "INSERT INTO crew_members (crew_id, user_id, role, joined_at) VALUES ($1, $2, 'owner', NOW())",
        [rivalId, owner.id],
      );

      // Fire the reform and ACTUALLY dispatch it. supertest requests are lazy —
      // .send() only sets the body; the request is sent by .then()/.end(). Using
      // .end() keeps it genuinely in flight while we poll, so its INSERT reaches
      // and BLOCKS on crews_reform_idem_uidx behind the uncommitted rival.
      const reformDone = new Promise<any>((resolve, reject) => {
        server.request
          .post(`/api/v1/crews/${sourceCrew.id}/reform`)
          .set('x-user-token', owner.token)
          .set(TRUSTED_MUTATION_HEADER, '1')
          .send({ targetFestivalId })
          .end((err: any, res: any) => (err ? reject(err) : resolve(res)));
      });

      // Wait until the reform's INSERT is provably lock-blocked. pid <>
      // pg_backend_pid() excludes this observer's own query text (which contains
      // the literal pattern); the blocked INSERT is a different backend, active,
      // Lock-waiting. Bounded so a pre-fix run reports instead of hanging.
      const observer = new Pool({ connectionString: TEST_DATABASE_URL });
      let blocked = false;
      try {
        for (let i = 0; i < 150; i++) {
          const { rows } = await observer.query(
            `SELECT 1 FROM pg_stat_activity
             WHERE pid <> pg_backend_pid()
               AND state = 'active'
               AND wait_event_type = 'Lock'
               AND query ILIKE '%INSERT%crews%'
             LIMIT 1`,
          );
          if (rows.length) {
            blocked = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 20));
        }
      } finally {
        await observer.end();
      }

      // Release the winner. The blocked INSERT now wakes, gets 23505, rolls back
      // cleanly (createWithOwner is transactional), and the route re-reads/reuses
      // the committed rival.
      await side.query('COMMIT');
      const res = await reformDone;

      // `blocked` first — it is what makes a false-green impossible. Pre-fix
      // there is no unique index, so the INSERT never blocks: blocked stays
      // false AND the route creates its own second crew (id !== rival, 2 rows).
      assert.ok(blocked, 'reform INSERT must be serialized by crews_reform_idem_uidx — migration 061 missing?');
      assert.equal(res.status, 200, 'a lost reform race must return the winning crew, not 500');
      assert.equal(res.body.data.id, rivalId, 'both reforms resolve to the SAME crew');
      const { rows: finalRows } = await pool.query(
        'SELECT id FROM crews WHERE reformed_from = $1 AND created_by = $2 AND festival_id = $3',
        [sourceCrew.id, owner.id, targetFestivalId],
      );
      assert.equal(finalRows.length, 1, 'exactly one reformed crew exists');
    } finally {
      if (side) {
        await side.query('ROLLBACK').catch(() => {});
        side.release();
      }
      await pool.end();
    }
  });

  // Regression (FND-007): crew:reformed went only to the brand-new crew room,
  // which no socket can have joined yet, so nobody ever received it.
  test('POST /:crewId/reform emits crew:reformed to the source crew room', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'emit-owner');
    const sourceCrew = await createCrew(server, owner.token, 'Emit Source');
    const targetFestivalId = `fest-${RUN_TAG}-emit`;
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query(
        'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
        [targetFestivalId, 'Emit Target', 'Test Grounds'],
      );
      await pool.query(
        'INSERT INTO festival_profiles (id, festival_id, user_id, name, created_at, updated_at) VALUES ($1, $2, $3, $4, NOW(), NOW())',
        [`profile-${RUN_TAG}-emit`, targetFestivalId, owner.id, 'emit'],
      );
    } finally {
      await pool.end();
    }

    const rooms: string[] = [];
    const events: string[] = [];
    const io = server.planner.io;
    const realTo = io.to.bind(io);
    mock.method(io, 'to', (room: string | string[]) => {
      rooms.push(...[room].flat());
      const chain: any = realTo(room);
      chain.to = (r: string) => { rooms.push(r); return chain; };
      const origEmit = chain.emit.bind(chain);
      chain.emit = (ev: string, ...a: any[]) => { events.push(ev); return origEmit(ev, ...a); };
      return chain;
    });

    const res = await server.request
      .post(`/api/v1/crews/${sourceCrew.id}/reform`)
      .set('x-user-token', owner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ targetFestivalId })
      .expect(200);

    assert.ok(events.includes('crew:reformed'));
    assert.ok(rooms.includes(`crew:${sourceCrew.id}`), 'source crew room must receive crew:reformed');
    assert.ok(rooms.includes(`crew:${res.body.data.id}`));
  });

  // QA-007: a same-festival reform used to 200 and create a second crew in the source festival.
  test('POST /:crewId/reform refuses the same festival as the source crew with 400 and creates no crew', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'samefest-owner');
    const sourceCrew = await createCrew(server, owner.token, 'SameFest Source');

    const res = await server.request
      .post(`/api/v1/crews/${sourceCrew.id}/reform`)
      .set('x-user-token', owner.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ targetFestivalId: sourceCrew.festivalId })
      .expect(400);
    assert.equal(res.body.error.code, 'INVALID_INPUT');

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      const { rows } = await pool.query('SELECT 1 FROM crews WHERE reformed_from = $1', [sourceCrew.id]);
      assert.equal(rows.length, 0, 'no reformed crew may exist');
    } finally {
      await pool.end();
    }
  });

  // FND-089: reform used to 403 "Join the festival first" with no way forward.
  test('POST /:crewId/reform creates the owner profile in the target festival instead of refusing', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'noprof-owner');
    const sourceCrew = await createCrew(server, owner.token, 'NoProfile Source');
    const targetFestivalId = `fest-${RUN_TAG}-noprof`;
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query(
        'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
        [targetFestivalId, 'NoProfile Target', 'Test Grounds'],
      );
      const res = await server.request
        .post(`/api/v1/crews/${sourceCrew.id}/reform`)
        .set('x-user-token', owner.token)
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({ targetFestivalId })
        .expect(200);
      assert.equal(res.body.data.festivalId, targetFestivalId);
      const { rows } = await pool.query(
        'SELECT 1 FROM festival_profiles WHERE festival_id = $1 AND user_id = $2',
        [targetFestivalId, owner.id],
      );
      assert.equal(rows.length, 1, 'owner profile created in the target festival');
    } finally {
      await pool.end();
    }
  });

  test('POST /:crewId/reform stops at the member cap and reports the skipped members', async () => {
    const server = await startServer();
    servers.push(server);
    const owner = await createMember(server, 'cap-owner');
    const m1 = await createMember(server, 'cap-m1');
    const m2 = await createMember(server, 'cap-m2');
    const sourceCrew = await createCrew(server, owner.token, 'Cap Source');

    const targetFestivalId = `fest-${RUN_TAG}-cap`;
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query(
        'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
        [targetFestivalId, 'Cap Target', 'Test Grounds'],
      );
      for (const u of [owner, m1, m2]) {
        await pool.query(
          'INSERT INTO festival_profiles (id, festival_id, user_id, name, created_at, updated_at) VALUES ($1, $2, $3, $4, NOW(), NOW())',
          [`profile-${RUN_TAG}-cap-${u.id}`, targetFestivalId, u.id, 'cap'],
        );
      }
      for (const u of [m1, m2]) {
        await pool.query(
          "INSERT INTO crew_members (crew_id, user_id, role, joined_at) VALUES ($1, $2, 'member', NOW())",
          [sourceCrew.id, u.id],
        );
      }
      // The reformed crew inherits this cap: the owner plus ONE of the two prior members fits.
      await pool.query('UPDATE crews SET max_members = 2 WHERE id = $1', [sourceCrew.id]);

      const res = await server.request
        .post(`/api/v1/crews/${sourceCrew.id}/reform`)
        .set('x-user-token', owner.token)
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({ targetFestivalId });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.reform.autoAdded.length, 1);
      assert.equal(res.body.data.reform.skippedFull.length, 1);
      const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM crew_members WHERE crew_id = $1', [
        res.body.data.id,
      ]);
      assert.equal(rows[0].n, 2, 'member count must not exceed the cap');
    } finally {
      await pool.end();
    }
  });

  for (const how of ['leaves', 'is kicked'] as const) {
    test(`POST /:crewId/reform again keeps out a member who ${how}, and still adds a newcomer`, async () => {
      const server = await startServer();
      servers.push(server);
      const owner = await createMember(server, 'again-owner');
      const gone = await createMember(server, 'again-gone');
      const late = await createMember(server, 'again-late');
      const sourceCrew = await createCrew(server, owner.token, 'Again Source');

      const targetFestivalId = `fest-${RUN_TAG}-again`;
      const pool = new Pool({ connectionString: TEST_DATABASE_URL });
      const joinTarget = (userId: string) =>
        pool.query(
          'INSERT INTO festival_profiles (id, festival_id, user_id, name, created_at, updated_at) VALUES ($1, $2, $3, $4, NOW(), NOW())',
          [`profile-${RUN_TAG}-again-${userId}`, targetFestivalId, userId, 'again'],
        );
      const reform = async () => {
        const res = await server.request
          .post(`/api/v1/crews/${sourceCrew.id}/reform`)
          .set('x-user-token', owner.token)
          .set(TRUSTED_MUTATION_HEADER, '1')
          .send({ targetFestivalId })
          .expect(200);
        return res.body.data;
      };
      try {
        await pool.query(
          'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
          [targetFestivalId, 'Again Target', 'Test Grounds'],
        );
        await joinTarget(owner.id);
        await joinTarget(gone.id);
        for (const u of [gone, late]) {
          await pool.query(
            "INSERT INTO crew_members (crew_id, user_id, role, joined_at) VALUES ($1, $2, 'member', NOW())",
            [sourceCrew.id, u.id],
          );
        }

        const first = await reform();
        assert.deepEqual(first.reform.autoAdded, [gone.id]);
        assert.deepEqual(first.reform.invited, [late.id]);

        await server.request
          .delete(`/api/v1/crews/${first.id}/${how === 'leaves' ? 'leave' : `members/${gone.id}`}`)
          .set('x-user-token', how === 'leaves' ? gone.token : owner.token)
          .set(TRUSTED_MUTATION_HEADER, '1')
          .expect(200);
        await joinTarget(late.id);

        const second = await reform();
        assert.equal(second.id, first.id);
        assert.deepEqual(second.reform, { autoAdded: [late.id], invited: [], skippedFull: [] });

        // Without a profile there they would move to the invite list, which sends the invite link.
        await pool.query('DELETE FROM festival_profiles WHERE festival_id = $1 AND user_id = $2', [targetFestivalId, gone.id]);
        const third = await reform();
        assert.deepEqual(third.reform, { autoAdded: [], invited: [], skippedFull: [] });
        assert.ok(!third.members.some((m: any) => m.userId === gone.id));
      } finally {
        await pool.end();
      }
    });
  }
});

// Mock-based: no database needed, so this block runs even when the DB suite above is skipped.
describe('routes/crews.ts -- DELETE /:crewId feed push (mocked deps)', () => {
  test('emits crew:deleted with deletedBy and pushes members except the owner', async () => {
    const emit = mock.fn();
    const io = { to: mock.fn(() => ({ emit })) };
    const crewNotify = { toUsers: mock.fn(async () => {}) };
    const crew = { id: 'crew-1', festivalId: 'fest-1', name: 'Desert Rats' };
    const deps: any = {
      express,
      log: { info() {}, warn() {}, error() {}, debug() {} },
      userAuth: (req: any, _res: any, next: any) => {
        req.user = { userId: 'owner-1', username: 'boss' };
        next();
      },
      adminAuth: (_req: any, _res: any, next: any) => next(),
      sanitizeIdentifier: (v: any) => v,
      sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
      sendError: (res: any, status: any, msg: any) => res.status(status).json({ data: null, error: { message: msg } }),
      ErrorCodes: {},
      rateLimit: () => (_req: any, _res: any, next: any) => next(),
      validate: () => (req: any, _res: any, next: any) => next(),
      validateQuery: () => (_req: any, _res: any, next: any) => next(),
      validateParams: () => (req: any, _res: any, next: any) => {
        req.validatedParams = req.params;
        next();
      },
      schemas: {},
      io,
      emitter: ioEmitter(io),
      crewNotify,
      stores: {
        crews: {
          getById: mock.fn(async () => crew),
          getMember: mock.fn(async () => ({ userId: 'owner-1', role: 'owner' })),
          getMembers: mock.fn(async () => [{ userId: 'owner-1' }, { userId: 'u2' }, { userId: 'u3' }]),
          delete: mock.fn(async () => {}),
        },
      },
    };
    const { default: createCrewRoutes } = await import('../routes/crews.js');
    const app = express();
    app.use('/', createCrewRoutes(deps));

    const res = await request(app).delete('/crew-1');

    assert.equal(res.status, 200);
    assert.deepEqual((emit.mock.calls as any[])[0].arguments, [
      'crew:deleted',
      { crewId: 'crew-1', festivalId: 'fest-1', deletedBy: 'owner-1' },
    ]);
    const push = (crewNotify.toUsers.mock.calls as any[])[0].arguments[0];
    assert.deepEqual(push.userIds, ['u2', 'u3']);
    assert.equal(push.text, 'Desert Rats was deleted by its owner.');
    assert.equal(push.gone, true);
  });
});

// T54: owner lock and Plan B on the serialized crew. Mock-based, no database.
describe('routes/crews.ts -- invite lock and Plan B (mocked deps)', () => {
  async function buildApp(opts: { role?: string; previewCrew?: any; memberCount?: number } = {}) {
    const { schemas } = await import('../lib/schemas.js');
    const { ErrorCodes } = await import('../lib/response.js');
    const emit = mock.fn();
    const io = { to: mock.fn(() => ({ emit })) };
    const crew: any = {
      id: 'crew-1',
      festivalId: 'fest-1',
      name: 'Desert Rats',
      createdBy: 'owner-1',
      maxMembers: 10,
      inviteCode: 'ABC123',
      inviteExpiresAt: '2026-12-01T00:00:00.000Z',
      inviteLocked: false,
      homeBasePlanB: 'Here at the top of each hour',
    };
    const update = mock.fn(async (data: any) => {
      for (const key of ['name', 'maxMembers', 'totemName', 'totemEmoji', 'inviteLocked']) {
        if (data[key] !== undefined) crew[key] = data[key];
      }
      return { ...crew };
    });
    const info = mock.fn();
    const deps: any = {
      express,
      log: { info, warn() {}, error() {}, debug() {} },
      userAuth: (req: any, _res: any, next: any) => {
        req.user = { userId: 'owner-1', username: 'boss' };
        next();
      },
      adminAuth: (_req: any, _res: any, next: any) => next(),
      sanitizeIdentifier: (v: any) => v,
      sanitizeString: (v: any) => v,
      sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
      sendError: (res: any, status: any, message: any, code: any) =>
        res.status(status).json({ data: null, error: { message, code } }),
      ErrorCodes,
      rateLimit: () => (_req: any, _res: any, next: any) => next(),
      validate: (schema: any) => (req: any, res: any, next: any) => {
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ data: null, error: { code: 'VALIDATION_ERROR' } });
        req.validatedBody = parsed.data;
        next();
      },
      validateQuery: () => (_req: any, _res: any, next: any) => next(),
      validateParams: () => (req: any, _res: any, next: any) => {
        req.validatedParams = req.params;
        next();
      },
      getFestivalById: async () => null,
      schemas,
      io,
      emitter: ioEmitter(io),
      stores: {
        crews: {
          getById: mock.fn(async () => ({ ...crew })),
          getByInviteCode: mock.fn(async () => opts.previewCrew ?? null),
          getExpiredByInviteCode: mock.fn(async () => null),
          getMember: mock.fn(async () => ({ userId: 'owner-1', role: opts.role ?? 'owner' })),
          getMembers: mock.fn(async () => [{ userId: 'owner-1', username: 'boss', role: 'owner' }]),
          getMemberCount: mock.fn(async () => opts.memberCount ?? 1),
          update,
        },
      },
    };
    const { default: createCrewRoutes } = await import('../routes/crews.js');
    const app = express();
    app.use(express.json());
    app.use('/', createCrewRoutes(deps));
    return { app, emit, update, info, crew };
  }

  test('the owner locks and unlocks without changing the invite code or expiry', async () => {
    const { app, emit, update, info } = await buildApp();

    const locked = await request(app).put('/crew-1').send({ inviteLocked: true });
    assert.equal(locked.status, 200);
    assert.equal(locked.body.data.inviteLocked, true);
    assert.equal(locked.body.data.inviteCode, 'ABC123');
    assert.equal(locked.body.data.inviteExpiresAt, '2026-12-01T00:00:00.000Z');
    assert.equal((update.mock.calls as any[])[0].arguments[0].inviteLocked, true);
    assert.ok(!('inviteCode' in (update.mock.calls as any[])[0].arguments[0]), 'the lock never writes the code');
    assert.ok(
      (info.mock.calls as any[]).some(
        (c) => c.arguments[0] === 'crew:lock-changed' && c.arguments[1].inviteLocked === true,
      ),
    );

    const [event, payload] = (emit.mock.calls as any[])[0].arguments;
    assert.equal(event, 'crew:updated');
    assert.equal(payload.inviteLocked, true);
    assert.ok(!('inviteCode' in payload), 'the broadcast never carries the code');

    const unlocked = await request(app).put('/crew-1').send({ inviteLocked: false });
    assert.equal(unlocked.status, 200, '{ inviteLocked: false } alone passes the one-field refine');
    assert.equal(unlocked.body.data.inviteLocked, false);
    assert.equal(unlocked.body.data.inviteCode, 'ABC123');
    assert.equal(unlocked.body.data.inviteExpiresAt, '2026-12-01T00:00:00.000Z');
  });

  test('the owner cannot set the cap below the current member count', async () => {
    const { app, update } = await buildApp({ memberCount: 30 });
    const res = await request(app).put('/crew-1').send({ maxMembers: 5 });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_INPUT');
    assert.match(res.body.error.message, /30 members/);
    assert.equal(update.mock.callCount(), 0);

    const ok = await request(app).put('/crew-1').send({ maxMembers: 30 });
    assert.equal(ok.status, 200);
  });

  test('a member cannot lock the crew', async () => {
    const { app, update } = await buildApp({ role: 'member' });
    const res = await request(app).put('/crew-1').send({ inviteLocked: true });
    assert.equal(res.status, 403);
    assert.equal(update.mock.callCount(), 0);
  });

  test('an update without inviteLocked leaves the lock alone', async () => {
    const { app, update, info } = await buildApp();
    await request(app).put('/crew-1').send({ name: 'Renamed' }).expect(200);
    assert.ok(!('inviteLocked' in (update.mock.calls as any[])[0].arguments[0]));
    assert.ok(!(info.mock.calls as any[]).some((c) => c.arguments[0] === 'crew:lock-changed'));
  });

  test('the serialized crew carries inviteLocked and homeBasePlanB', async () => {
    const { app } = await buildApp();
    const res = await request(app).put('/crew-1').send({ name: 'Renamed' }).expect(200);
    assert.equal(res.body.data.inviteLocked, false);
    assert.equal(res.body.data.homeBasePlanB, 'Here at the top of each hour');
  });

  test('GET /join-preview of a locked crew is 403 CREW_LOCKED with no crew data', async () => {
    const { app } = await buildApp({ previewCrew: { id: 'crew-1', name: 'Desert Rats', inviteLocked: true } });
    const res = await request(app).get('/join-preview/ABC123');
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'CREW_LOCKED');
    assert.equal(res.body.error.message, "This crew isn't taking new members.");
    assert.equal(res.body.data, null);
  });
});
