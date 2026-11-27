import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { TEST_DATABASE_URL, skip } from './_test-schema';

// Migration 126 indexes install_events(created_at) and makes retention_cleanup() delete install_events
// rows older than 90 days. It runs twice without error, is ASCII only and holds no BEGIN or COMMIT.

const SQL = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations', '126_install_events_retention.sql'),
  'utf8',
);

describe('migration 126 install_events retention', () => {
  test('the file is ASCII only and has no transaction control', () => {
    assert.equal(/[^\x00-\x7F]/.test(SQL), false);
    assert.equal(/^\s*(BEGIN|COMMIT)\s*;/im.test(SQL), false);
  });

  describe('on a database', { skip }, () => {
    let pool: Pool;
    const UA = 'm126-test-agent';

    before(async () => {
      pool = new Pool({ connectionString: TEST_DATABASE_URL });
      await pool.query('DELETE FROM install_events WHERE user_agent = $1', [UA]);
    });

    after(async () => {
      await pool.query('DELETE FROM install_events WHERE user_agent = $1', [UA]);
      await pool.end();
    });

    test('applies twice and creates the created_at index', async () => {
      await pool.query(SQL);
      await pool.query(SQL);
      const { rows } = await pool.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'install_events' AND indexname = 'idx_install_events_retention'`,
      );
      assert.equal(rows.length, 1);
      assert.match(rows[0].indexdef, /\(created_at\)/);
    });

    test('retention_cleanup deletes install_events older than 90 days and keeps newer rows', async () => {
      await pool.query(
        `INSERT INTO install_events (platform, event, user_agent, created_at) VALUES
           ('ios', 'shown', $1, now() - interval '91 days'),
           ('ios', 'shown', $1, now() - interval '89 days'),
           ('android', 'accepted', $1, now())`,
        [UA],
      );
      await pool.query('SELECT retention_cleanup()');
      const { rows } = await pool.query('SELECT platform FROM install_events WHERE user_agent = $1 ORDER BY id', [UA]);
      assert.deepEqual(rows.map((r: any) => r.platform), ['ios', 'android']);
    });

    test('the older retention clauses still run', async () => {
      const def = (await pool.query(`SELECT pg_get_functiondef('retention_cleanup'::regproc) AS d`)).rows[0].d;
      for (const needle of ['metrics_rollups', 'audit_log', 'notification_log', 'crew_ride_offers', 'DELETE FROM users']) {
        assert.ok(def.includes(needle), `missing ${needle}`);
      }
    });
  });
});
