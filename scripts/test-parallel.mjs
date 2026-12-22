// Runs the backend suite with several test files at once (npm run test:parallel).
// Each file gets its own copy of the migrated TEST_DATABASE_URL database (tests/_db-per-file.mjs),
// so files that truncate tables cannot see each other. Run npm run test:db:migrate first.
// Redis pub/sub is shared by every client on the server, so each file also claims its own Redis db
// slot (tests/_redis-slot-preload.mjs) when REDIS_URL is set. Run one parallel run per Redis server.
// CI runs this from scripts/ci/test-shard.mjs.
// Usage: node scripts/test-parallel.mjs [concurrency] [test files...]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { failedTests } from './ci/tap-failures.mjs';

const url = process.env.TEST_DATABASE_URL;
if (!url || !process.env.DATABASE_URL) {
  console.error('Set TEST_DATABASE_URL and DATABASE_URL to the same "_test" database, then run npm run test:db:migrate.');
  process.exit(2);
}
const [arg, ...files] = process.argv.slice(2);
const concurrency = Number(arg) || Math.max(2, Math.floor(availableParallelism() / 3));

async function dropCopies() {
  const template = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!/^[a-z0-9_]+_test$/.test(template)) throw new Error(`SAFETY: "${template}" must be a plain name ending in "_test".`);
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.href });
  await client.connect();
  try {
    // Each test file opens its own pools; 8 files at once overran the default 100 ("too many clients").
    const { rows: [{ max_connections: max }] } = await client.query('SHOW max_connections');
    if (Number(max) < 50 * concurrency) {
      throw new Error(`max_connections is ${max}; ${concurrency} parallel files need about ${50 * concurrency}. `
        + 'Recreate the test DB with npm run test:db:up, or run: ALTER SYSTEM SET max_connections = 400, then restart it.');
    }
    const prefix = `${template.slice(0, -'_test'.length)}_f`;
    const { rows } = await client.query('SELECT datname FROM pg_database WHERE datname LIKE $1', [`${prefix}%_test`]);
    for (const { datname } of rows) {
      // In LIKE, "_" matches any character. Only a pid in the middle marks a copy this runner made.
      if (!/^\d+$/.test(datname.slice(prefix.length, -'_test'.length))) continue;
      await client.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
    }
  } finally {
    await client.end();
  }
}

// Copies inherit the template's rows. A serial run clears leftovers through a later file's truncate,
// but here every copy starts from the template, so empty it the way truncateAllTables does.
async function emptyTemplate() {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT quote_ident(tablename) AS name FROM pg_tables
       WHERE schemaname = 'public' AND tablename NOT IN ('schema_migrations', 'roles')`,
    );
    if (rows.length) await client.query(`TRUNCATE TABLE ${rows.map((r) => r.name).join(', ')} CASCADE`);
  } finally {
    await client.end();
  }
}

await dropCopies();
await emptyTemplate();
// spec for the log, TAP to a file that is checked for hook failures after the run.
const tapDir = mkdtempSync(path.join(tmpdir(), 'test-parallel-'));
const tapFile = path.join(tapDir, 'results.tap');
const r = spawnSync(
  process.execPath,
  ['--import', 'tsx/esm', '--import', './tests/_db-per-file.mjs', '--import', './tests/_redis-slot-preload.mjs',
    '--test', '--test-force-exit', `--test-concurrency=${concurrency}`,
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=tap', `--test-reporter-destination=${tapFile}`,
    ...(files.length ? files : ['tests/*.test.ts'])],
  { stdio: 'inherit', env: { ...process.env, TEST_DB_PER_FILE: '1' } },
);
await dropCopies();
const failed = r.status === 0 ? failedTests(readFileSync(tapFile, 'utf8')) : [];
rmSync(tapDir, { recursive: true, force: true });
if (failed.length) {
  console.error(`test-parallel: exit 0 but ${failed.length} failing entries (hook failure):`);
  for (const f of failed) console.error(`  ${f}`);
  process.exit(1);
}
process.exit(r.status ?? 1);
