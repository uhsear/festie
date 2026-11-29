import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';

// Migration 125 adds user_blocks and user_reports. It runs twice without error, is ASCII only and holds no BEGIN or COMMIT.

const SQL = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations', '125_user_moderation.sql'), 'utf8');

describe('migration 125 user moderation', () => {
  test('the file is ASCII only and has no transaction control', () => {
    assert.equal(/[^\x00-\x7F]/.test(SQL), false);
    assert.equal(/^\s*(BEGIN|COMMIT)\b/im.test(SQL), false);
  });

  describe('on a database', { skip }, () => {
    let pool: Pool;
    const run = `m125${Date.now()}`;
    const [a, b] = [`${run}a`, `${run}b`];
    const crewId = `${run}c`;
    const festId = `${run}f`;

    const report = (id: string, reporter: string | null, target: string | null) =>
      pool.query(
        `INSERT INTO user_reports (id, reporter_id, reported_user_id, reporter_username, reported_username, crew_id, crew_name, reason)
         VALUES ($1, $2, $3, 'ru', 'tu', $4, 'Crew', 'spam')`,
        [id, reporter, target, crewId],
      );

    before(async () => {
      await ensureTestSchema(TEST_DATABASE_URL!);
      pool = new Pool({ connectionString: TEST_DATABASE_URL });
      for (const id of [a, b]) {
        await pool.query(`INSERT INTO users (id, username, password_hash, created_at) VALUES ($1::text, $1::text, 'x', NOW())`, [id]);
      }
      await pool.query(`INSERT INTO festivals (id, name) VALUES ($1, 'M125 Fest')`, [festId]);
      await pool.query(`INSERT INTO crews (id, festival_id, name, created_by) VALUES ($1, $2, 'Crew', $3)`, [crewId, festId, a]);
    });

    after(async () => {
      await pool.query('DELETE FROM user_reports WHERE id LIKE $1', [`${run}%`]);
      await pool.query('DELETE FROM crews WHERE id = $1', [crewId]);
      await pool.query('DELETE FROM festivals WHERE id = $1', [festId]);
      await pool.query('DELETE FROM users WHERE id = ANY($1)', [[a, b]]);
      await pool.end();
    });

    test('applies twice and rejects a self block', async () => {
      await pool.query(SQL);
      await pool.query(SQL);
      await assert.rejects(pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $1)', [a]), /check/i);
    });

    test('two open reports for one reporter, target and crew collide', async () => {
      await report(`${run}r1`, a, b);
      await assert.rejects(report(`${run}r2`, a, b), /uq_user_reports_open/);
      await pool.query(`UPDATE user_reports SET status = 'dismissed' WHERE id = $1`, [`${run}r1`]);
      await report(`${run}r2`, a, b);
    });

    test('deleting a reported user keeps the report with a NULL id and the username snapshot', async () => {
      await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [a, b]);
      await pool.query('DELETE FROM users WHERE id = $1', [b]);
      const blocks = await pool.query('SELECT 1 FROM user_blocks WHERE blocked_id = $1', [b]);
      assert.equal(blocks.rows.length, 0);
      const { rows } = await pool.query('SELECT reported_user_id, reported_username FROM user_reports WHERE id = $1', [`${run}r2`]);
      assert.equal(rows[0].reported_user_id, null);
      assert.equal(rows[0].reported_username, 'tu');
    });
  });
});
