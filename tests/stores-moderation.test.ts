import 'dotenv/config';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { createModerationStore, notBlockedBy, notBlockerOf } from '../lib/db/stores/moderation';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';

describe('notBlockedBy', () => {
  test('builds a parameterized predicate and refuses anything else', () => {
    assert.match(notBlockedBy('a.user_id', '$2'), /ub\.blocker_id = \$2 AND ub\.blocked_id = a\.user_id/);
    assert.throws(() => notBlockedBy('a.user_id; DROP TABLE users', '$2'));
    assert.throws(() => notBlockedBy('a.user_id', "'x'"));
    assert.match(notBlockerOf('s.user_id', '$2'), /ub\.blocker_id = s\.user_id AND ub\.blocked_id = \$2/);
    assert.throws(() => notBlockerOf('s.user_id', '$2 OR 1=1'));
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
    await pool.query(`INSERT INTO festivals (id, name, published_at) VALUES ($1, 'Mod Fest', NOW())`, [festId]);
    await pool.query(`INSERT INTO crews (id, festival_id, name, created_by) VALUES ($1, $2, 'Crew', $3)`, [crewId, festId, a]);
  });

  after(async () => {
    await pool.query('DELETE FROM user_reports WHERE id LIKE $1', [`${run}%`]);
    await pool.query('DELETE FROM crew_activity WHERE crew_id = $1', [crewId]);
    await pool.query('DELETE FROM crews WHERE id = $1', [crewId]);
    await pool.query('DELETE FROM festival_sets WHERE festival_id = $1', [festId]);
    await pool.query('DELETE FROM festival_stages WHERE festival_id = $1', [festId]);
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

  test('createSetReport snapshots the set, dedupes per member and set, and rejects a set of another festival', async () => {
    const setId = `${run}-set`;
    await pool.query(`INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, 'st', 'Main', '#ff3366', 0)`, [festId]);
    await pool.query(`INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id) VALUES ($1, $2, 0, 'Artist X', 'st')`, [setId, festId]);
    const input = { id: `${run}s1`, reporterId: a, reporterUsername: a, festivalId: festId, setId, reason: 'wrong_time' as const, details: 'x' };
    assert.deepEqual(await store.createSetReport(input), { id: `${run}s1`, created: true });
    assert.deepEqual(await store.createSetReport({ ...input, id: `${run}s2`, reason: 'cancelled' }), { id: `${run}s1`, created: false });
    assert.deepEqual(await store.createSetReport({ ...input, id: `${run}s3`, reporterId: c }), { id: `${run}s3`, created: true });
    assert.equal(await store.createSetReport({ ...input, id: `${run}s4`, festivalId: 'no-such-festival' }), null);
    await pool.query('UPDATE festivals SET published_at = NULL WHERE id = $1', [festId]);
    assert.equal(await store.createSetReport({ ...input, id: `${run}s5`, reporterId: c }), null);
    assert.equal(await store.createSetReport({ ...input, id: `${run}s6` }), null);
    await pool.query('UPDATE festivals SET published_at = NOW() WHERE id = $1', [festId]);
    const item = (await store.listReports({ status: 'open' })).items.find((r) => r.id === `${run}s1`);
    assert.equal(item?.setId, setId);
    assert.equal(item?.festivalId, festId);
    assert.equal(item?.setLabel, 'Mod Fest - Artist X');
    assert.equal(item?.reason, 'wrong_time');
  });

  test('hasBlocked and blockerIds read one direction each', async () => {
    await store.block(a, c);
    try {
      assert.equal(await store.hasBlocked(a, c), true);
      assert.equal(await store.hasBlocked(c, a), false);
      assert.ok((await store.blockerIds(c)).includes(a));
      assert.ok(!(await store.blockerIds(a)).includes(c));
    } finally {
      await store.unblock(a, c);
    }
  });

  test('listReportsSent names the festival and the set, and no id, note or decision maker', async () => {
    const setId = `${run}-sent-set`;
    await pool.query(`INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, 'st-sent', 'Second', '#ff3366', 1)`, [festId]);
    await pool.query(`INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id) VALUES ($1, $2, 0, 'Artist Y', 'st-sent')`, [setId, festId]);
    await store.createSetReport({ id: `${run}q-set`, reporterId: c, reporterUsername: c, festivalId: festId, setId, reason: 'cancelled', details: 'x' });
    await store.createReport({ id: `${run}q-member`, reporterId: c, reportedUserId: b, reporterUsername: c, reportedUsername: b, crewId, crewName: 'Crew', reason: 'spam', details: 'y' });
    await store.resolveReport({ id: `${run}q-member`, status: 'actioned', note: 'warned', adminId: a });

    const sent = (await store.listReportsSent(c)).filter((r) => r.id.startsWith(`${run}q-`));
    const byId = Object.fromEntries(sent.map(({ createdAt: _createdAt, ...r }) => [r.id, r]));
    assert.deepEqual(byId, {
      [`${run}q-set`]: {
        id: `${run}q-set`, reportedUsername: '', crewName: '', festivalName: 'Mod Fest', setLabel: 'Mod Fest - Artist Y', reason: 'cancelled', details: 'x', status: 'open',
      },
      [`${run}q-member`]: {
        id: `${run}q-member`, reportedUsername: b, crewName: 'Crew', festivalName: null, setLabel: '', reason: 'spam', details: 'y', status: 'actioned',
      },
    });
  });

  test('listReportsSent leaves out the name of a festival that is not public any more', async () => {
    const nameNow = async () => (await store.listReportsSent(c)).find((r) => r.id === `${run}q-set`)?.festivalName;
    const { rows } = await pool.query('SELECT published_at FROM festivals WHERE id = $1', [festId]);
    try {
      await pool.query('UPDATE festivals SET published_at = NULL WHERE id = $1', [festId]);
      assert.equal(await nameNow(), null);
      await pool.query('UPDATE festivals SET published_at = NOW(), deleted_at = NOW() WHERE id = $1', [festId]);
      assert.equal(await nameNow(), null);
    } finally {
      await pool.query('UPDATE festivals SET published_at = $2, deleted_at = NULL WHERE id = $1', [festId, rows[0].published_at]);
    }
    assert.equal(await nameNow(), 'Mod Fest');
  });

  test('listReportsSent lists only the reporter, and the purge deletes only reports past the window', async () => {
    const base = { reportedUserId: c, reporterUsername: a, reportedUsername: c, crewId, crewName: 'Crew', reason: 'harassment' as const, details: 'd' };
    await store.createReport({ ...base, id: `${run}p-new`, reporterId: b });
    await store.createReport({ ...base, id: `${run}p-old-open`, reporterId: b, crewId: null as unknown as string });
    await pool.query(`UPDATE user_reports SET created_at = NOW() - INTERVAL '366 days' WHERE id = $1`, [`${run}p-old-open`]);
    await pool.query(
      `INSERT INTO user_reports (id, reporter_id, reported_user_id, reporter_username, reported_username, crew_id, crew_name, reason, details, status, resolved_at, created_at)
       VALUES ($1, $2, $3, 'b', 'c', NULL, 'Crew', 'spam', '', 'dismissed', NOW() - INTERVAL '300 days', NOW() - INTERVAL '400 days')`,
      [`${run}p-old-closed`, b, c],
    );
    const sentByB = (await store.listReportsSent(b)).map((r) => r.id).sort();
    assert.deepEqual(sentByB, [`${run}p-new`, `${run}p-old-closed`, `${run}p-old-open`].sort());
    assert.ok(!(await store.listReportsSent(c)).some((r) => r.id.startsWith(`${run}p-`)), 'the reported user sees no report');

    const purged = await store.purgeExpiredReports(365);
    assert.ok(purged.open >= 1 && purged.closed >= 1);
    const left = await pool.query('SELECT id FROM user_reports WHERE id LIKE $1', [`${run}p-%`]);
    assert.deepEqual(left.rows.map((r) => r.id), [`${run}p-new`]);
  });
});
