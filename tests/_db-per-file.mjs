// Preload for parallel backend test runs (TEST_DB_PER_FILE=1, see scripts/ci/test-shard.mjs).
// Each test file runs in its own process; this gives that process a private copy of the
// migrated test database, so files that truncate tables (tests/_integration-helpers.ts) can
// run side by side. Without TEST_DB_PER_FILE=1 it does nothing.
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { URL } from 'node:url';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
// NODE_TEST_CONTEXT is set only in the child that runs one test file, never in the runner.
if (process.env.TEST_DB_PER_FILE === '1' && url && process.env.NODE_TEST_CONTEXT) {
  const target = new URL(url);
  const template = decodeURIComponent(target.pathname.slice(1));
  // Same rule as tests/_test-schema.ts, plus a plain name so it is safe inside the quotes below.
  if (!/^[a-z0-9_]+_test$/.test(template)) {
    throw new Error(`SAFETY: TEST_DATABASE_URL database "${template}" must be a plain name ending in "_test".`);
  }
  const prefix = `${template.slice(0, -'_test'.length)}_f`;
  const copy = `${prefix}${process.pid}_test`;
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.href });
  await client.connect();
  try {
    // Drop the copies of files that already finished, so disk use stays near one copy per worker.
    const { rows } = await client.query('SELECT datname FROM pg_database WHERE datname LIKE $1', [`${prefix}%_test`]);
    for (const { datname } of rows) {
      const pid = Number(datname.slice(prefix.length, -'_test'.length));
      if (!Number.isInteger(pid) || pid === process.pid || isAlive(pid)) continue;
      await client.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`).catch(() => {});
    }
    await client.query(`DROP DATABASE IF EXISTS "${copy}" WITH (FORCE)`);
    for (let attempt = 1; ; attempt++) {
      try {
        await client.query(`CREATE DATABASE "${copy}" TEMPLATE "${template}"`);
        break;
      } catch (e) {
        // 55006: another file is copying the same template at this moment. Postgres refuses
        // concurrent copies of one template, so wait and retry.
        if (e.code !== '55006' || attempt >= 100) throw e;
        await sleep(20 * Math.min(attempt, 10));
      }
    }
  } finally {
    await client.end();
  }
  target.pathname = `/${copy}`;
  // lib/config.ts requires DATABASE_URL in tests and expects it to equal TEST_DATABASE_URL.
  if (process.env.DATABASE_URL === url) process.env.DATABASE_URL = target.href;
  process.env.TEST_DATABASE_URL = target.href;
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}
