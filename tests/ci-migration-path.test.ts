import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { Pool } from 'pg';
import { TEST_DATABASE_URL, ensureTestSchema, skip } from './_test-schema';

// A psql loop over migrations/*.sql records only the self-recording migrations,
// so the runner then re-applies every other file and re-creates indexes and
// views that later migrations dropped. CI would test a schema production lacks.
describe('CI builds the test schema with the migration runner', () => {
  for (const workflow of ['.github/workflows/ci.yml', '.github/workflows/e2e-web.yml']) {
    test(`${workflow} does not apply migrations with psql`, () => {
      const text = fs.readFileSync(workflow, 'utf8');
      assert.doesNotMatch(text, /migrations\/\*\.sql/);
      assert.doesNotMatch(text, /psql[^\n]*migrations|migrations[^\n]*psql/);
      assert.match(text, /scripts\/ci\/migrate-test-db\.ts/);
    });
  }

  // Drift check: the runner-built schema must lack objects that later migrations dropped.
  test('runner-built schema has no objects that later migrations dropped', { skip }, async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      const { rows } = await pool.query(
        `SELECT (SELECT count(*)::int FROM pg_indexes WHERE indexname = 'idx_crews_invite_code') AS idx,
                (SELECT count(*)::int FROM pg_views WHERE viewname = 'audit_log_view') AS vw`,
      );
      assert.deepEqual(rows[0], { idx: 0, vw: 0 });
    } finally {
      await pool.end();
    }
  });
});
