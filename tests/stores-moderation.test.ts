import 'dotenv/config';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { createModerationStore, notBlockedBy } from '../lib/db/stores/moderation';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';

describe('notBlockedBy', () => {
  test('builds a parameterized predicate and refuses anything else', () => {
    assert.match(notBlockedBy('a.user_id', '$2'), /ub\.blocker_id = \$2 AND ub\.blocked_id = a\.user_id/);
    assert.throws(() => notBlockedBy('a.user_id; DROP TABLE users', '$2'));
    assert.throws(() => notBlockedBy('a.user_id', "'x'"));
  });
});

describe('createReport race', () => {
  test('inserts again when the open report closes between the skipped insert and the select', async () => {
    const results = [{ rows: [] }, { rows: [] }, { rows: [{ id: 'r9' }] }];
    const pool = { query: async () => results.shift() } as unknown as Pool;
    const input = { id: 'r9', reporterId: 'a', reportedUserId: 'c', reporterUsername: 'a', reportedUsername: 'c', crewId: 'k', crewName: 'Crew', reason: 'spam' as const, details: '' };
    assert.deepEqual(await createModerationStore(pool).createReport(input), { id: 'r9', created: true });
  });
});

describe('moderation store', { skip }, () => {
  let pool: Pool;
  let store: ReturnType<typeof createModerationStore>;
  const run = `sm${Date.now()}`;
  const [a, b, c] = [`${run}a`, `${run}b`, `${run}c`];
  const crewId = `${run}crew`;
  const festId = `${run}f`;

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    store = createModerationStore(pool);
    for (const id of [a, b, c]) {
      await pool.query(`INSERT INTO users (id, username, password_hash, created_at) VALUES ($1::text, $1::text, 'x', NOW())`, [id]);
    }
    await pool.query(`INSERT INTO festivals (id, name) VALUES ($1, 'Mod Fest')`, [festId]);
    await pool.query(`INSERT INTO crews (id, festival_id, name, created_by) VALUES ($1, $2, 'Crew', $3)`, [crewId, festId, a]);
  });

  after(async () => {
    await pool.query('DELETE FROM user_reports WHERE id LIKE $1', [`${run}%`]);
    await pool.query('DELETE FROM crew_activity WHERE crew_id = $1', [crewId]);
    await pool.query('DELETE FROM crews WHERE id = $1', [crewId]);
    await pool.query('DELETE FROM festivals WHERE id = $1', [festId]);
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [[a, b, c]]);
    await pool.end();
  });

  test('block is idempotent, scoped to the blocker, and unblock removes it', async () => {
    await store.block(a, b);
    await store.block(a, b);
    assert.deepEqual(await store.blockedIds(a), [b]);
    assert.deepEqual(await store.blockedIds(b), []);
    const list = await store.listBlocks(a);
    assert.equal(list.length, 1);
    assert.equal(list[0]?.userId, b);
    await store.unblock(a, b);
    assert.deepEqual(await store.blockedIds(a), []);
  });

  test('notBlockedBy hides the blocked author and keeps the others', async () => {
    for (const u of [b, c]) {
      await pool.query(`INSERT INTO crew_activity (id, crew_id, user_id, type, created_at) VALUES ($1, $2, $3, 'note', NOW())`, [`${run}-${u}`, crewId, u]);
    }
    await store.block(a, b);
    const read = (viewer: string) =>
      pool
        .query(`SELECT a.user_id FROM crew_activity a WHERE a.crew_id = $1 AND ${notBlockedBy('a.user_id', '$2')}`, [crewId, viewer])
        .then((r) => r.rows.map((x) => x.user_id).sort());
    assert.deepEqual(await read(a), [c]);
    assert.deepEqual(await read(c), [b, c].sort());
    assert.deepEqual(await read(b), [b, c].sort());
  });

  test('createReport twice returns the same id with created false; resolveReport closes once', async () => {
    const input = { id: `${run}r1`, reporterId: a, reportedUserId: c, reporterUsername: a, reportedUsername: c, crewId, crewName: 'Crew', reason: 'spam' as const, details: 'x' };
    assert.deepEqual(await store.createReport(input), { id: `${run}r1`, created: true });
    assert.deepEqual(await store.createReport({ ...input, id: `${run}r2` }), { id: `${run}r1`, created: false });
    const open = await store.listReports({ status: 'open' });
    assert.ok(open.items.some((r) => r.id === `${run}r1`));
    const done = await store.resolveReport({ id: `${run}r1`, status: 'actioned', note: 'ok', adminId: a });
    assert.equal(done?.status, 'actioned');
    assert.equal(await store.resolveReport({ id: `${run}r1`, status: 'dismissed', adminId: a }), null);
    assert.ok(!(await store.listReports({ status: 'open' })).items.some((r) => r.id === `${run}r1`));
  });
});
