import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';

import createFestivalsStore from '../lib/db/stores/festivals';
import createProfilesStore from '../lib/db/stores/profiles';
import createUsersStore from '../lib/db/stores/users';
import createUtils from '../lib/db/utils';
import { TEST_DATABASE_URL, ensureTestSchema, skip } from './_test-schema';

// The admin dashboard and user list read counts and one page from SQL. These tests pin each result to what the
// whole-table read it replaced would give, on rows that include a soft-deleted user, profile and festival.

const P = 'als-';

describe('admin list stores (database)', { skip }, () => {
  let pool: Pool;
  let users: ReturnType<typeof createUsersStore>;
  let profiles: ReturnType<typeof createProfilesStore>['profiles'];
  let festivals: ReturnType<typeof createFestivalsStore>;

  const cleanup = async () => {
    await pool.query(`DELETE FROM festival_profiles WHERE id LIKE '${P}%'`);
    await pool.query(`DELETE FROM festival_sets WHERE id LIKE '${P}%'`);
    await pool.query(`DELETE FROM festival_days WHERE festival_id LIKE '${P}%'`);
    await pool.query(`DELETE FROM festival_stages WHERE festival_id LIKE '${P}%'`);
    await pool.query(`DELETE FROM festivals WHERE id LIKE '${P}%'`);
    await pool.query(`DELETE FROM users WHERE id LIKE '${P}%'`);
  };

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    const utils = createUtils(pool);
    users = createUsersStore(pool, utils);
    profiles = createProfilesStore(pool, utils).profiles;
    festivals = createFestivalsStore(pool, utils);
    await cleanup();
    // a and b share a millisecond but differ in microseconds; c is later; d is soft-deleted.
    const mk = (id: string, name: string, email: string | null, at: string, deleted = false) =>
      pool.query(
        `INSERT INTO users (id, username, email, password_hash, created_at, deleted_at)
         VALUES ($1, $2, $3, 'x', $4::timestamptz, ${deleted ? 'NOW()' : 'NULL'})`,
        [id, name, email, at],
      );
    await mk(`${P}a`, `${P}Alpha`, `${P}alpha@example.test`, '2031-01-01T00:00:00.123456Z');
    await mk(`${P}b`, `${P}beta`, null, '2031-01-01T00:00:00.123789Z');
    await mk(`${P}c`, `${P}gamma`, `${P}Gamma@Example.test`, '2031-01-02T00:00:00Z');
    await mk(`${P}d`, `${P}deleted`, null, '2031-01-03T00:00:00Z', true);

    await pool.query(`INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, 'als fest', 'x', NOW(), NOW())`, [`${P}f1`]);
    await pool.query(`INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, 'als second', 'x', NOW(), NOW())`, [`${P}f3`]);
    await pool.query(`INSERT INTO festivals (id, name, location, created_at, updated_at, deleted_at) VALUES ($1, 'als gone', 'x', NOW(), NOW(), NOW())`, [`${P}f2`]);
    await pool.query(`INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, 0, 'Day', '2031-01-01')`, [`${P}f1`]);
    await pool.query(`INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, 'als-st', 'Main', '#fff', 0)`, [`${P}f1`]);
    for (const n of [1, 2, 3]) {
      await pool.query(
        `INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order) VALUES ($1, $2, 0, 'x', 'als-st', '10:00', '11:00', $3)`,
        [`${P}s${n}`, `${P}f1`, n],
      );
    }
    // p1 (user a) holds 2 picks, p2 (user a) holds 1, p3 (user c) is soft-deleted with 3 picks, p4 belongs to the soft-deleted user d and holds 1 pick.
    const mkProfile = (id: string, userId: string, deleted = false, festival = 'f1') =>
      pool.query(
        `INSERT INTO festival_profiles (id, festival_id, user_id, name, created_at, updated_at, deleted_at)
         VALUES ($1, $2, $3, $1, NOW(), NOW(), ${deleted ? 'NOW()' : 'NULL'})`,
        [id, `${P}${festival}`, userId],
      );
    await mkProfile(`${P}p1`, `${P}a`);
    await mkProfile(`${P}p2`, `${P}a`, false, 'f3');
    await mkProfile(`${P}p3`, `${P}c`, true);
    await mkProfile(`${P}p4`, `${P}d`);
    const pick = (profile: string, set: string) =>
      pool.query(`INSERT INTO festival_profile_picks (profile_id, set_id, priority) VALUES ($1, $2, 'must')`, [`${P}${profile}`, `${P}${set}`]);
    await pick('p1', 's1');
    await pick('p1', 's2');
    await pick('p2', 's1');
    for (const s of ['s1', 's2', 's3']) await pick('p3', s);
    await pick('p4', 's1');
  });

  after(async () => {
    await cleanup().catch(() => {});
    await pool.end();
  });

  test('the counts equal the length of the whole-table reads they replace', async () => {
    const all = await profiles.readAll();
    const counts = await profiles.countAll();
    assert.equal(counts.profiles, all.length);
    assert.equal(counts.picks, all.reduce((n: number, p: any) => n + Object.keys(p.picks || {}).length, 0));
    assert.equal(await users.count(), (await users.readAll()).length);
    assert.equal(await festivals.count(), (await festivals.readAll()).length);
  });

  test('the soft-deleted rows stay out of every count', async () => {
    const withP4 = await profiles.countAll();
    await pool.query(`UPDATE festival_profiles SET deleted_at = NOW() WHERE id = '${P}p4'`);
    const withoutP4 = await profiles.countAll();
    assert.deepEqual({ p: withP4.profiles - withoutP4.profiles, k: withP4.picks - withoutP4.picks }, { p: 1, k: 1 });
    await pool.query(`UPDATE festival_profiles SET deleted_at = NULL WHERE id = '${P}p4'`);
  });

  test('countAll leaves out the picks of a soft-deleted profile', async () => {
    const live = await profiles.countAll();
    await pool.query(`UPDATE festival_profiles SET deleted_at = NOW() WHERE id = '${P}p1'`);
    const afterDelete = await profiles.countAll();
    await pool.query(`UPDATE festival_profiles SET deleted_at = NULL WHERE id = '${P}p1'`);
    assert.deepEqual({ p: live.profiles - afterDelete.profiles, k: live.picks - afterDelete.picks }, { p: 1, k: 2 });
    assert.equal(typeof live.picks, 'number');
  });

  test('getByUserAndFestival returns the row getById returns, and null for a soft-deleted or missing profile', async () => {
    await pool.query(`INSERT INTO festival_profile_notes (profile_id, set_id, text) VALUES ($1, $2, 'front left')`, [`${P}p1`, `${P}s1`]);
    await pool.query(`UPDATE festival_profiles SET reminders_json = '{"als-s1":15}', interests_json = '{"e1":{"state":"open"}}' WHERE id = $1`, [`${P}p1`]);
    const found = await profiles.getByUserAndFestival(`${P}a`, `${P}f1`);
    assert.deepEqual(found, await profiles.getById(`${P}p1`));
    assert.deepEqual([found.id, Object.keys(found.picks).length, found.notes], [`${P}p1`, 2, { [`${P}s1`]: 'front left' }]);
    assert.deepEqual([found.reminders, found.interests], [{ 'als-s1': 15 }, { e1: { state: 'open' } }]);
    assert.equal(await profiles.getByUserAndFestival(`${P}c`, `${P}f1`), null, 'soft-deleted profile');
    assert.equal(await profiles.getByUserAndFestival(`${P}b`, `${P}f1`), null, 'never joined');
  });

  test('pick counts per set cover live profiles of the festival and skip the viewer', async () => {
    // f1 holds p1 (user a, 2 picks), p3 (soft-deleted, 3 picks) and p4 (user d, 1 pick); p2 is on another festival.
    assert.deepEqual(await profiles.pickCountsByFestival(`${P}f1`, `${P}none`), { [`${P}s1`]: 2, [`${P}s2`]: 1 });
    assert.deepEqual(await profiles.pickCountsByFestival(`${P}f1`, `${P}a`), { [`${P}s1`]: 1 });
    assert.deepEqual(await profiles.pickCountsByFestival(`${P}f3`, `${P}a`), {});
    assert.deepEqual(await profiles.pickCountsByFestival(`${P}missing`, `${P}a`), {});
  });

  test('profile and pick counts per user cover live profiles only', async () => {
    const counts = await profiles.countsByUserIds([`${P}a`, `${P}b`, `${P}c`]);
    assert.deepEqual(counts.get(`${P}a`), { profileCount: 2, totalPicks: 3 });
    assert.equal(counts.has(`${P}b`), false);
    assert.equal(counts.has(`${P}c`), false);
    assert.equal((await profiles.countsByUserIds([])).size, 0);
  });

  test('pages walk every live user once, in created order, and carry the filtered total', async () => {
    const seen: string[] = [];
    let cursor: { createdAt: string; id: string } | null = null;
    for (let guard = 0; guard < 500; guard++) {
      const result: { rows: any[]; total: number } = await users.adminPage({ search: null, after: cursor, limit: 2 });
      const { rows, total } = result;
      assert.equal(total, (await users.readAll()).length);
      const page = rows.slice(0, 2);
      seen.push(...page.map((u: any) => u.id));
      if (rows.length <= 2) break;
      const last: any = page[page.length - 1];
      cursor = { createdAt: last.createdAt, id: last.id };
    }
    assert.deepEqual(seen, (await users.readAll()).map((u: any) => u.id));
    assert.equal(new Set(seen).size, seen.length, 'no user repeats across pages');
    const mine = seen.filter((id) => id.startsWith(P));
    assert.deepEqual(mine, [`${P}a`, `${P}b`, `${P}c`]);
  });

  test('a cursor at a user that shares its millisecond with the next never repeats or skips', async () => {
    // The cursor carries milliseconds; a's microseconds sit below it, so a must not come back after itself.
    const { rows } = await users.adminPage({ search: null, after: { createdAt: '2031-01-01T00:00:00.123Z', id: `${P}a` }, limit: 3 });
    assert.deepEqual(rows.map((u: any) => u.id), [`${P}b`, `${P}c`]);
  });

  test('search matches the username or email as a lower-case substring and counts the matches', async () => {
    const byEmail = await users.adminPage({ search: `${P}gamma@example`, after: null, limit: 10 });
    assert.deepEqual(byEmail.rows.map((u: any) => u.id), [`${P}c`]);
    assert.equal(byEmail.total, 1);
    const byName = await users.adminPage({ search: `${P}alpha`, after: null, limit: 10 });
    assert.deepEqual(byName.rows.map((u: any) => u.id), [`${P}a`]);
    const noEmail = await users.adminPage({ search: `${P}beta`, after: null, limit: 10 });
    assert.deepEqual(noEmail.rows.map((u: any) => u.id), [`${P}b`]);
    const none = await users.adminPage({ search: `${P}deleted`, after: null, limit: 10 });
    assert.deepEqual([none.rows.length, none.total], [0, 0]);
  });

  test('a search with a percent sign or underscore is a plain substring, not a pattern', async () => {
    assert.equal((await users.adminPage({ search: '%', after: null, limit: 10 })).total, 0);
    assert.equal((await users.adminPage({ search: `${P}_lpha`, after: null, limit: 10 })).total, 0);
  });

  test('getByIds names the audit actors and leaves out a deleted user', async () => {
    const found = await users.getByIds([`${P}a`, `${P}d`, 'als-nobody']);
    assert.deepEqual([...found.keys()], [`${P}a`]);
  });
});
