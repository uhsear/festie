import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';
import { Pool } from 'pg';
import { TEST_DATABASE_URL, skip } from './_test-schema';

// Migration 127 indexes crew_member_status(user_id) for the account-deletion purge. It runs twice without
// error, is ASCII only and holds no BEGIN or COMMIT.

const SQL = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations', '127_crew_member_status_user_index.sql'),
  'utf8',
);

describe('migration 127 crew_member_status user index', () => {
  test('the file is ASCII only and has no transaction control', () => {
    assert.equal(/[^\x00-\x7F]/.test(SQL), false);
    assert.equal(/^\s*(BEGIN|COMMIT)\s*;/im.test(SQL), false);
  });

  describe('on a database', { skip }, () => {
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    after(() => pool.end());

    test('applies twice and creates the user_id index', async () => {
      await pool.query(SQL);
      await pool.query(SQL);
      const { rows } = await pool.query("SELECT indexdef FROM pg_indexes WHERE indexname = 'idx_crew_member_status_user_id'");
      assert.equal(rows.length, 1);
      assert.match(rows[0].indexdef, /\(user_id\)/);
    });
  });
});
