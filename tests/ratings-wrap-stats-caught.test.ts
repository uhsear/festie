/**
 * getWrapStats: once a user has any caught mark, days, stages and hours all
 * count the caught sets, not only the rated ones. DB-gated (TEST_DATABASE_URL).
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { createRatingsStore } from '../lib/db/stores/ratings';
import { TEST_DATABASE_URL, ensureTestSchema, skip } from './_test-schema';

const TAG = `wc${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const FESTIVAL_ID = `fest-${TAG}`;
const USER_ID = `user-${TAG}`;

describe('getWrapStats with caught marks', { skip }, () => {
  let pool: Pool;

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    await pool.query('INSERT INTO users (id, username, password_hash, created_at) VALUES ($1, $2, $3, NOW())', [
      USER_ID,
      `u_${TAG}`,
      'x',
    ]);
    await pool.query('INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())', [
      FESTIVAL_ID,
      'Wrap Fest',
      'Ground',
    ]);
    for (const stage of ['a', 'b']) {
      await pool.query('INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, $2, $2, $3, 0)', [
        FESTIVAL_ID,
        `${TAG}-${stage}`,
        '#ff0000',
      ]);
    }
    for (const day of [0, 1]) {
      await pool.query('INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, $2, $3, $4)', [
        FESTIVAL_ID,
        day,
        `Day ${day + 1}`,
        `2026-07-0${day + 1}`,
      ]);
    }
    const sets = [
      ['s1', 0, 'a'],
      ['s2', 1, 'b'],
      ['s3', 1, 'a'],
    ] as const;
    for (const [id, day, stage] of sets) {
      await pool.query(
        `INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order)
         VALUES ($1, $2, $3, $1, $4, '20:00', '21:00', 0)`,
        [`${TAG}-${id}`, FESTIVAL_ID, day, `${TAG}-${stage}`],
      );
    }
  });

  after(async () => {
    if (!pool) return;
    // festival_sets/days/stages reference festivals ON DELETE RESTRICT (migration 031); sets go first (stage FK).
    for (const table of ['festival_sets', 'festival_days', 'festival_stages']) {
      await pool.query(`DELETE FROM ${table} WHERE festival_id = $1`, [FESTIVAL_ID]);
    }
    await pool.query('DELETE FROM festivals WHERE id = $1', [FESTIVAL_ID]);
    await pool.query('DELETE FROM users WHERE id = $1', [USER_ID]);
    await pool.end();
  });

  test('daysAttended counts caught sets when the user has no ratings', async () => {
    const store = createRatingsStore(pool);
    await store.setCaught(USER_ID, `${TAG}-s1`, true);
    await store.setCaught(USER_ID, `${TAG}-s2`, true);
    await store.setCaught(USER_ID, `${TAG}-s3`, false);

    const stats = await store.getWrapStats(USER_ID, FESTIVAL_ID);

    assert.equal(stats.totalRated, 0);
    assert.equal(stats.stagesVisited, 2);
    assert.equal(stats.daysAttended, 2);
    assert.equal(stats.totalHours, 2);
  });
});
