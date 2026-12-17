import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';

// Migration 133 makes retention_cleanup() delete news-alert notification_log rows (data_json eventKey set,
// or a news type) older than 365 days, as privacy.html promises. Newer rows and unrelated rows stay.

const SQL = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations', '133_news_alert_log_retention.sql'),
  'utf8',
);

describe('migration 133 news-alert log retention', () => {
  test('the file is ASCII only and has no transaction control', () => {
    assert.equal(/[^\t\n\r -~]/.test(SQL), false);
    assert.equal(/^\s*(BEGIN|COMMIT)\s*;/im.test(SQL), false);
  });

  describe('on a database', { skip }, () => {
    let pool: Pool;
    const s = `m133-${Date.now()}`;
    const user = `${s}-user`;

    const count = async (id: string) =>
      Number((await pool.query('SELECT COUNT(*) AS n FROM notification_log WHERE id = $1', [id])).rows[0].n);

    before(async () => {
      await ensureTestSchema(TEST_DATABASE_URL!);
      pool = new Pool({ connectionString: TEST_DATABASE_URL });
      await pool.query(SQL);
      await pool.query(SQL);
      await pool.query('INSERT INTO users (id, username, created_at) VALUES ($1, $2, NOW())', [user, user]);
    });

    after(async () => {
      await pool.query('DELETE FROM notification_log WHERE user_id = $1', [user]);
      await pool.query('DELETE FROM users WHERE id = $1', [user]);
      await pool.end();
    });

    test('deletes eventKey and news-type rows older than 365 days, keeps newer and unrelated rows', async () => {
      const key = JSON.stringify({ eventKey: 'lineup:f' });
      await pool.query(
        `
  INSERT INTO
    notification_log (id, user_id, type, data_json, created_at)
  VALUES
    (
      $1,
      $7,
      'rate_prompt',
      $8,
      now() - interval '366 days'
    ),
    (
      $2,
      $7,
      'lineup_drop',
      NULL,
      now() - interval '366 days'
    ),
    (
      $3,
      $7,
      'crew_reformed',
      NULL,
      now() - interval '400 days'
    ),
    (
      $4,
      $7,
      'lineup_drop',
      $8,
      now() - interval '364 days'
    ),
    (
      $5,
      $7,
      'days_out',
      NULL,
      now() - interval '200 days'
    ),
    ($6, $7, 'chat', NULL, now() - interval '1 day')
`,
        ['old-key', 'old-news', 'old-reformed', 'young-key', 'young-news', 'new-plain'].map((n) => `${s}-${n}`).concat([user, key]),
      );
      await pool.query('SELECT retention_cleanup()');
      const left = async (n: string) => count(`${s}-${n}`);
      for (const gone of ['old-key', 'old-news', 'old-reformed']) assert.equal(await left(gone), 0, gone);
      for (const kept of ['young-key', 'young-news', 'new-plain']) assert.equal(await left(kept), 1, kept);
    });
  });
});
