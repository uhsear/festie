/**
 * Database helpers for DB-backed tests. The one schema path is the same
 * migration runner that production boots with (lib/planner-db-pg.ts), so a
 * migration that fails to apply fails the suite instead of being swallowed.
 * No top-level exit, so any test file may import it.
 */
import { Pool } from 'pg';
import { runPostgresMigrations } from '../lib/planner-db-pg';
import type { TestServer } from './_boot-server';

const readyUrls = new Set<string>();

function databaseName(databaseUrl: string): string {
  try {
    return decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ''));
  } catch {
    return '';
  }
}

/** The one test-database name rule: the database name must end in "_test". */
export function isTestDatabaseUrl(databaseUrl: string): boolean {
  return databaseName(databaseUrl).endsWith('_test');
}

// SAFETY: only TEST_DATABASE_URL, never DATABASE_URL, so a test run cannot touch production data.
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
/** For suites that cannot skip: exit with a clear message unless TEST_DATABASE_URL names a "_test" database. */
export function requireTestDatabaseUrl(): string {
  if (!TEST_DATABASE_URL) {
    console.error('ERROR: TEST_DATABASE_URL env var required. Set it in .env. (Never falls back to DATABASE_URL to protect production data.)');
    process.exit(1);
  }
  if (!isTestDatabaseUrl(TEST_DATABASE_URL)) {
    console.error('SAFETY: TEST_DATABASE_URL must end in "_test" in the database name to prevent accidental production wipe.');
    process.exit(1);
  }
  return TEST_DATABASE_URL;
}

/** DB-backed suites skip when no safe test database is configured. */
export const skip = !TEST_DATABASE_URL || !isTestDatabaseUrl(TEST_DATABASE_URL);

/** Runs `fn` with a short-lived pool on TEST_DATABASE_URL. Call it only behind the skip gate. */
export async function withPool<T>(fn: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

/** The password of every admin that loginAdmin registers, for suites that re-authenticate. */
export const ADMIN_PASSWORD = 'test-admin-password';

/**
 * Registers `username`, grants it the admin role and returns a session token.
 * A username that is already registered only logs in, so a restarted server reuses its admin.
 */
export async function loginAdmin(server: Pick<TestServer, 'request'>, username: string): Promise<string> {
  const registered = await server.request
    .post('/api/v1/auth/register')
    .set('x-festie-request', '1')
    .send({ username, password: ADMIN_PASSWORD, confirmPassword: ADMIN_PASSWORD, dateOfBirth: '1995-01-01', tosAccepted: true, email: `${username}@example.com` });
  if (registered.status === 201) {
    await withPool((pool) =>
      pool.query(
        `INSERT INTO user_roles (user_id, role_id, granted_by, granted_at)
         SELECT u.id, r.id, NULL, NOW() FROM users u, roles r
         WHERE u.username = $1 AND r.name = 'admin'
         ON CONFLICT (user_id, role_id) DO NOTHING`,
        [username],
      ),
    );
  } else if (registered.body?.error?.code !== 'ALREADY_EXISTS') {
    throw new Error(`Could not register admin "${username}": ${registered.status} ${JSON.stringify(registered.body)}`);
  }
  const login = await server.request
    .post('/api/v1/auth/login')
    .set('x-festie-request', '1')
    .send({ username, password: ADMIN_PASSWORD })
    .expect(200);
  return login.body.data.token;
}

/**
 * Deletes the users whose username matches `usernameLike`, after their child rows.
 * Delete the suite's festivals and profiles first: festival_profiles.user_id is RESTRICT too.
 */
export async function deleteTestUsers(pool: Pool, usernameLike: string): Promise<void> {
  for (const table of ['notification_log', 'refresh_tokens', 'user_sessions', 'user_roles', 'email_verification_tokens']) {
    await pool.query(`DELETE FROM ${table} WHERE user_id IN (SELECT id FROM users WHERE username LIKE $1)`, [usernameLike]);
  }
  await pool.query('DELETE FROM users WHERE username LIKE $1', [usernameLike]);
}

export async function ensureTestSchema(databaseUrl: string): Promise<void> {
  if (!isTestDatabaseUrl(databaseUrl)) {
    throw new Error(
      `SAFETY: refusing to migrate database "${databaseName(databaseUrl)}": the database name must end in "_test". ` +
        'Point TEST_DATABASE_URL at a private test database, for example postgresql://festie:festie@localhost:5434/festie_test.',
    );
  }
  if (readyUrls.has(databaseUrl)) return;
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query('CREATE EXTENSION IF NOT EXISTS citext');
    await runPostgresMigrations(pool, {
      log: (level: string, msg: string, meta?: unknown) => {
        if (level === 'error') console.error(`[test-schema] ${msg}`, meta);
      },
    });
    readyUrls.add(databaseUrl);
  } finally {
    await pool.end();
  }
}
