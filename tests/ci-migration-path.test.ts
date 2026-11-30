import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';

// A psql loop over migrations/*.sql records only the self-recording migrations,
// so the runner then re-applies every other file and re-creates indexes and
// views that later migrations dropped. CI would test a schema production lacks.
describe('CI builds the test schema with the migration runner', () => {
  for (const workflow of ['.github/workflows/ci.yml', '.github/workflows/e2e-web.yml']) {
    test(`${workflow} does not apply migrations with psql`, () => {
      const text = fs.readFileSync(workflow, 'utf8');
      assert.doesNotMatch(text, /migrations\/\*\.sql/);
      assert.match(text, /scripts\/ci\/migrate-test-db\.ts/);
    });
  }
});
