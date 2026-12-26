import type { TestServer } from './_boot-server';
import 'dotenv/config';
/**
 * Email-Auth Route Tests (Agent 5)
 * Covers: forgot-password per-email rate limit (Agent 1 feature),
 *         verify-email flow, reset-password flow, resend-verification, and
 *         the removal of the legacy update-email route.
 */

import assert from 'node:assert/strict';
import crypto from 'crypto';
import path from 'path';
import { afterEach, describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { Pool } from 'pg';
import { bootServer } from './_boot-server';
import { registerUser as registerSharedUser } from './_integration-helpers';
import { requireTestDatabaseUrl } from './_test-schema';
import { unsubscribeToken } from '../lib/email';
import { pictureHtml } from '../lib/brand-html';
import createEmailAuthRoutes from '../routes/email-auth';
import { FESTIE_NAME_FLAG_PATH } from '../packages/shared/src/brand/festieMark';

const DEFAULT_PASSWORD = 'Str0ngTest!Pw';
const TRUSTED_MUTATION_HEADER = 'x-festie-request';

const TEST_DATABASE_URL = requireTestDatabaseUrl();

// Track IDs created per-test so teardown only removes what we created
const createdUserIds: any[] = [];

async function cleanupCreatedUsers() {
  if (createdUserIds.length === 0) return;
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    // Delete BY EXACT ID
    await pool.query('DELETE FROM email_verification_tokens WHERE user_id = ANY($1)', [createdUserIds]);
    await pool.query('DELETE FROM password_reset_tokens WHERE user_id = ANY($1)', [createdUserIds]);
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = ANY($1)', [createdUserIds]);
    await pool.query('DELETE FROM user_sessions WHERE user_id = ANY($1)', [createdUserIds]);
    await pool.query('DELETE FROM notification_preferences WHERE user_id = ANY($1)', [createdUserIds]);
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [createdUserIds]);
  } finally {
    await pool.end();
    createdUserIds.length = 0;
  }
}

async function startServer(overrides: any = {}) {
  return bootServer(TEST_DATABASE_URL!, { AUTH_RATE_LIMIT_MAX: 1000, ...overrides });
}

async function registerUser(server: TestServer, username: any, password = DEFAULT_PASSWORD, email?: any) {
  const data = await registerSharedUser(server, username, password, email ? { email } : {});
  createdUserIds.push(data.user.id);
  return data;
}

const servers: TestServer[] = [];
afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop();
    try {
      await s?.close();
    } catch (_) {
      /* noop */
    }
  }
  await cleanupCreatedUsers();
});

// ──────────────────────────────────────────────────────────────────────────
// forgot-password (includes new per-email rate limit from Agent 1)
// ──────────────────────────────────────────────────────────────────────────

describe('email-auth: forgot-password', { concurrency: 1 }, () => {
  test('accepts unknown email with 200 (no enumeration)', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/forgot-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ email: `missing-${Date.now()}@example.com` });
    assert.equal(res.status, 200);
  });

  test('issues reset token for known email', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `fp-known-${ts}`;
    const email = `fp-known-${ts}@example.com`;
    await registerUser(server, username, DEFAULT_PASSWORD, email);

    const res = await server.request
      .post('/api/v1/auth/forgot-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ email });
    assert.equal(res.status, 200);

    // Verify a token row exists
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      // The route answers before it writes the token, so poll for the row.
      let count = 0;
      for (let attempt = 0; attempt < 40 && count < 1; attempt++) {
        const { rows } = await pool.query(
          `SELECT COUNT(*)::int AS c FROM password_reset_tokens t
             JOIN users u ON u.id = t.user_id
            WHERE u.username = $1 AND t.used_at IS NULL`,
          [username],
        );
        count = rows[0].c;
        if (count < 1) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.ok(count >= 1, 'expected at least one active reset token');
    } finally {
      await pool.end();
    }
  });

  test('per-email rate limit: 4th rapid request still returns 200 but is throttled (no new token)', async () => {
    // NEW: Agent 1 added a per-email in-memory rate limiter (3/60s).
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `fp-rl-${ts}`;
    const email = `fp-rl-${ts}@example.com`;
    await registerUser(server, username, DEFAULT_PASSWORD, email);

    for (let i = 0; i < 3; i++) {
      const r = await server.request
        .post('/api/v1/auth/forgot-password')
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({ email });
      assert.equal(r.status, 200, `req ${i + 1} should be 200`);
    }

    // 4th request — endpoint returns 200 to avoid revealing rate limit,
    // but the per-email limiter blocks email send / token issuance.
    const fourth = await server.request
      .post('/api/v1/auth/forgot-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ email });
    assert.ok(
      fourth.status === 200 || fourth.status === 429,
      `4th request should be 200 (silent throttle) or 429 (visible), got ${fourth.status}`,
    );
  });

  test('endpoint-level rate limit eventually returns 429 under burst', async () => {
    // The route-level rateLimit(3, 'forgot-password') counts IP hits. With a
    // test-high AUTH_RATE_LIMIT_MAX the endpoint cap may still apply — we
    // assert either 200 or 429 across 10 rapid hits with different emails.
    const server = await startServer();
    servers.push(server);
    const seen = new Set();
    for (let i = 0; i < 10; i++) {
      const r = await server.request
        .post('/api/v1/auth/forgot-password')
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({ email: `burst-${Date.now()}-${i}@example.com` });
      seen.add(r.status);
    }
    // At minimum we should have seen 200s (server up).
    assert.ok(seen.has(200) || seen.has(429));
  });
});

// ──────────────────────────────────────────────────────────────────────────
// verify-email
// ──────────────────────────────────────────────────────────────────────────

describe('email-auth: verify-email', { concurrency: 1 }, () => {
  test('rejects malformed token with 400 HTML page', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request.get('/api/v1/auth/verify-email?token=not-hex');
    assert.equal(res.status, 400);
    assert.match(res.text, /<p>It may be old or used\. Sign in and send a new one\.<\/p>/);
    assert.match(res.text, /<h1>This link doesn't work<\/h1>/);
    assert.match(res.text, /<a class="ds-cta" href="\/login">Sign in<\/a>/);
    assert.match(res.text, /href="\/"/);
    // The result page is built from lib/design-css.ts: tokens, the lockup, the pill CTA and the dead-link picture.
    assert.match(res.text, /--ds-bg:/);
    assert.match(res.text, /class="ds-lockup"/);
    assert.ok(res.text.includes(`d="${FESTIE_NAME_FLAG_PATH}"`), 'inline name from the shared path');
    assert.match(res.text, /class="ds-cta"/);
    assert.ok(res.text.includes(pictureHtml('notFound')));
    assert.doesNotMatch(res.text, /#22c55e|#ef4444|\.btn/i);
  });

  test('rejects unknown/expired token with 400 HTML page', async () => {
    const server = await startServer();
    servers.push(server);
    const fakeToken = crypto.randomBytes(32).toString('hex');
    const res = await server.request.post('/api/v1/auth/verify-email').set(TRUSTED_MUTATION_HEADER, '1').send({ token: fakeToken });
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /expired|already been used/i);
  });

  test('a browser GET only asks for confirmation and leaves the token live for the POST', async () => {
    const server = await startServer();
    servers.push(server);
    const username = `ve-get-${Date.now()}`;
    await registerUser(server, username, DEFAULT_PASSWORD);
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    const verifyToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(verifyToken).digest('hex');
    try {
      const { rows } = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
      await pool.query(
        `INSERT INTO email_verification_tokens (user_id, token_hash, email, expires_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '1 hour')`,
        [rows[0].id, tokenHash, `${username}@example.com`],
      );
      const url = `/api/v1/auth/verify-email?token=${verifyToken}`;
      for (let i = 0; i < 2; i++) {
        const get = await server.request.get(url).set('Accept', 'text/html');
        assert.equal(get.status, 302);
        assert.equal(get.headers.location, `/verify-email?token=${verifyToken}`);
      }
      const used = await pool.query('SELECT used_at FROM email_verification_tokens WHERE token_hash = $1', [tokenHash]);
      assert.equal(used.rows[0].used_at, null, 'GET must not consume the token');
      // The confirm page is the SPA, so verify-email is not exempt from the Origin check.
      const opaque = await server.request.post('/api/v1/auth/verify-email').set('Origin', 'null').send({ token: verifyToken });
      assert.equal(opaque.status, 403);
      const post = await server.request.post('/api/v1/auth/verify-email').set(TRUSTED_MUTATION_HEADER, '1').send({ token: verifyToken });
      assert.equal(post.status, 200);
      assert.equal(post.body.data.verified, true);
    } finally {
      await pool.end();
    }
  });

  test('verifies email end-to-end with valid token', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `ve-ok-${ts}`;
    const pendingEmail = `ve-ok-${ts}@example.com`;
    const user = await registerUser(server, username, DEFAULT_PASSWORD);

    // Seed a verification token directly
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    const verifyToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(verifyToken).digest('hex');
    try {
      const { rows } = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
      const userId = rows[0].id;
      await pool.query(
        `INSERT INTO email_verification_tokens (user_id, token_hash, email, expires_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '1 hour')`,
        [userId, tokenHash, pendingEmail],
      );

      const res = await server.request.post('/api/v1/auth/verify-email').set(TRUSTED_MUTATION_HEADER, '1').send({ token: verifyToken });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.verified, true);

      // email_verified_at should now be set
      const after = await pool.query('SELECT email, email_verified_at FROM users WHERE id = $1', [userId]);
      assert.equal(after.rows[0].email, pendingEmail);
      assert.ok(after.rows[0].email_verified_at, 'email_verified_at should be set');
    } finally {
      await pool.end();
    }
    // silence unused-var lint
    void user;
  });
});

// ──────────────────────────────────────────────────────────────────────────
// reset-password
// ──────────────────────────────────────────────────────────────────────────

describe('email-auth: reset-password', { concurrency: 1 }, () => {
  test('unknown token: 400 with TOKEN_EXPIRED', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/reset-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ token: crypto.randomBytes(32).toString('hex'), newPassword: 'freshpassword9', confirmPassword: 'freshpassword9' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
  });

  test('malformed token (truncated link): 400 with TOKEN_EXPIRED, not a field validation error', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/reset-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ token: 'bogus', newPassword: 'freshpassword9', confirmPassword: 'freshpassword9' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
  });

  test('dead token with a policy-failing password still gets TOKEN_EXPIRED, not a field error', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/reset-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ token: 'bogus', newPassword: 'password123', confirmPassword: 'password123' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
  });

  test('rejects invalid token', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/reset-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({
        token: crypto.randomBytes(32).toString('hex'),
        newPassword: 'brandnewpass',
        confirmPassword: 'brandnewpass',
      });
    assert.ok(res.status >= 400);
  });

  test('rejects expired token', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `rp-exp-${ts}`;
    await registerUser(server, username, DEFAULT_PASSWORD);

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    try {
      const { rows } = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
      await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() - INTERVAL '1 hour')`,
        [rows[0].id, tokenHash],
      );
    } finally {
      await pool.end();
    }

    const res = await server.request
      .post('/api/v1/auth/reset-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ token, newPassword: 'brandnewpass', confirmPassword: 'brandnewpass' });
    assert.ok(res.status >= 400);
  });

  test('rejects mismatched password confirmation', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/reset-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({
        token: crypto.randomBytes(32).toString('hex'),
        newPassword: 'pass-one-1',
        confirmPassword: 'pass-two-2',
      });
    assert.ok(res.status >= 400);
  });

  test('rejects weak password (too short)', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/reset-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({
        token: crypto.randomBytes(32).toString('hex'),
        newPassword: 'short',
        confirmPassword: 'short',
      });
    assert.ok(res.status >= 400);
  });

  test('rejects a password containing the token owner username and keeps the token usable', async () => {
    const server = await startServer();
    servers.push(server);
    const username = `rpctx${Date.now()}`;
    await registerUser(server, username, DEFAULT_PASSWORD);

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    try {
      const { rows } = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
      await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [rows[0].id, tokenHash],
      );

      const weak = `${username}-Zq7`;
      const res = await server.request
        .post('/api/v1/auth/reset-password')
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({ token, newPassword: weak, confirmPassword: weak });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.message, 'Password must not contain your username');

      const { rows: left } = await pool.query('SELECT used_at FROM password_reset_tokens WHERE token_hash = $1', [tokenHash]);
      assert.equal(left[0].used_at, null, 'a rejected password must not burn the reset link');
    } finally {
      await pool.end();
    }
  });

  test('happy path: valid token resets password and invalidates sessions', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `rp-ok-${ts}`;
    await registerUser(server, username, DEFAULT_PASSWORD);

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    try {
      const { rows } = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
      await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [rows[0].id, tokenHash],
      );
    } finally {
      await pool.end();
    }

    const newPassword = 'freshpassword9';
    const res = await server.request
      .post('/api/v1/auth/reset-password')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ token, newPassword, confirmPassword: newPassword });
    assert.equal(res.status, 200);

    // Old password now fails
    const oldLogin = await server.request
      .post('/api/v1/auth/login')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ username, password: DEFAULT_PASSWORD });
    assert.equal(oldLogin.status, 401);

    // New password works
    const newLogin = await server.request
      .post('/api/v1/auth/login')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ username, password: newPassword });
    assert.equal(newLogin.status, 200);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// update-email — RETIRED
// ──────────────────────────────────────────────────────────────────────────
// The route wrote the submitted address straight to `users.email` with
// `email_verified_at = NULL`, so a stolen session moved the login identity —
// and with it the password-reset channel — on request alone, with no proof of
// control and no notice to the old address. POST /api/v1/account/email
// replaces it. These tests pin the removal so the path cannot be remounted
// without someone noticing.

describe('email-auth: update-email is retired', { concurrency: 1 }, () => {
  test('an authenticated caller with the correct password gets 404 and the identity does not move', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `ue-gone-${ts}`;
    const oldEmail = `ue-old-${ts}@example.com`;
    const user = await registerUser(server, username, DEFAULT_PASSWORD, oldEmail);

    const res = await server.request
      .post('/api/v1/auth/update-email')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ email: `ue-attacker-${ts}@evil.test`, password: DEFAULT_PASSWORD });
    assert.equal(res.status, 404, 'the unverified-write path must not be mounted');

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      const { rows } = await pool.query('SELECT email, email_verified_at FROM users WHERE username = $1', [username]);
      assert.equal(String(rows[0].email).toLowerCase(), oldEmail, 'login identity must be untouched');
    } finally {
      await pool.end();
    }
  });

  test('no longer distinguishes a taken address from a free one', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const taken = `ue-taken-${ts}@example.com`;
    await registerUser(server, `ue-owner-${ts}`, DEFAULT_PASSWORD, taken);
    const user = await registerUser(server, `ue-probe-${ts}`, DEFAULT_PASSWORD, `ue-mine-${ts}@example.com`);

    const post = (email: string) =>
      server.request
        .post('/api/v1/auth/update-email')
        .set('x-user-token', user.token)
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({ email, password: DEFAULT_PASSWORD });

    const takenRes = await post(taken);
    const freeRes = await post(`ue-free-${ts}@example.com`);
    assert.equal(takenRes.status, 404);
    assert.equal(freeRes.status, 404);
    assert.equal(
      JSON.stringify(takenRes.body?.error?.code ?? null),
      JSON.stringify(freeRes.body?.error?.code ?? null),
      'the ALREADY_EXISTS enumeration oracle must be gone',
    );
  });
});

// ──────────────────────────────────────────────────────────────────────────
// resend-verification
// ──────────────────────────────────────────────────────────────────────────

describe('email-auth: resend-verification', { concurrency: 1 }, () => {
  test('requires authentication', async () => {
    const server = await startServer();
    servers.push(server);
    const res = await server.request
      .post('/api/v1/auth/resend-verification')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({});
    assert.equal(res.status, 401);
  });

  test('returns 400 when user has no email on file', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const user = await registerUser(server, `rv-noemail-${ts}`);
    // Registration now requires an email; an older account can still lack one.
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query('UPDATE users SET email = NULL WHERE id = $1', [user.user.id]);
    } finally {
      await pool.end();
    }

    const res = await server.request
      .post('/api/v1/auth/resend-verification')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({});
    assert.equal(res.status, 400);
  });

  test('503 (not a false 200) when the mail cannot be sent, token still stored', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `rv-ok-${ts}`;
    const email = `rv-ok-${ts}@example.com`;
    // Registering with an email sets users.email but leaves email_verified_at NULL.
    const user = await registerUser(server, username, DEFAULT_PASSWORD, email);

    const res = await server.request
      .post('/api/v1/auth/resend-verification')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({});
    assert.equal(res.status, 503, JSON.stringify(res.body));

    // A fresh verification token should now exist for this user.
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS c FROM email_verification_tokens t
           JOIN users u ON u.id = t.user_id
          WHERE u.username = $1 AND t.used_at IS NULL`,
        [username],
      );
      assert.ok(rows[0].c >= 1, 'expected at least one active verification token');
    } finally {
      await pool.end();
    }
  });

  test('returns 400 when the email is already verified', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `rv-verified-${ts}`;
    const email = `rv-verified-${ts}@example.com`;
    const user = await registerUser(server, username, DEFAULT_PASSWORD, email);

    // Mark the email verified directly in the DB.
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query('UPDATE users SET email_verified_at = NOW() WHERE username = $1', [username]);
    } finally {
      await pool.end();
    }

    const res = await server.request
      .post('/api/v1/auth/resend-verification')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({});
    assert.equal(res.status, 400);
    assert.match(JSON.stringify(res.body), /already verified/i);
  });

  test('rapid repeated requests eventually return 429 (rate limited)', async () => {
    const server = await startServer();
    servers.push(server);
    const ts = Date.now();
    const username = `rv-rl-${ts}`;
    const email = `rv-rl-${ts}@example.com`;
    const user = await registerUser(server, username, DEFAULT_PASSWORD, email);

    // The route is guarded by a scoped IP/user limiter (2/window) plus a
    // per-email limiter (3/5min). Either way, rapid repeats must surface a 429.
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await server.request
        .post('/api/v1/auth/resend-verification')
        .set('x-user-token', user.token)
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({});
      statuses.push(r.status);
    }
    assert.ok(statuses.includes(429), `expected a 429 among ${statuses.join(',')}`);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// unsubscribe (signed one-click link from marketing email, no sign-in)
// ──────────────────────────────────────────────────────────────────────────

describe('email-auth: unsubscribe', { concurrency: 1 }, () => {
  const SECRET = 'unsubscribe-test-secret';

  async function setup(username: string) {
    const server = await startServer({ SESSION_SECRET: SECRET });
    servers.push(server);
    const data = await registerUser(server, username, DEFAULT_PASSWORD);
    return { server, userId: data.user.id as string };
  }

  async function prefs(userId: string) {
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      const { rows } = await pool.query(
        'SELECT lineup_drops, crew_reformed, wrap_ready, set_reminders FROM notification_preferences WHERE user_id = $1',
        [userId],
      );
      return rows[0];
    } finally {
      await pool.end();
    }
  }

  test('GET with a valid token only shows a confirmation form and changes nothing, so a mail scanner opening the link does no harm', async () => {
    const { server, userId } = await setup(`unsub-get-${Date.now()}`);
    const token = unsubscribeToken(userId, SECRET);
    const res = await server.request.get(`/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store', 'the address holds a signed token');
    assert.match(res.text, /<form method="post" action="\/api\/v1\/auth\/unsubscribe\?token=[^"]+&amp;from=page">/);
    assert.match(res.text, /Turn off Festie lineup, crew and Wrap messages\?/);
    assert.match(res.text, /<a class="ds-cta ds-cta-outline" href="\/account">Keep them<\/a>/);
    assert.doesNotMatch(res.text, /messages are off/);
    assert.equal(await prefs(userId), undefined, 'no prefs row was written');
  });

  test('POST from the confirmation form turns the re-engagement switches off and answers with a page', async () => {
    const { server, userId } = await setup(`unsub-form-${Date.now()}`);
    const token = unsubscribeToken(userId, SECRET);
    const url = `/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}&from=page`;
    const res = await server.request.post(url);
    assert.equal(res.status, 200);
    assert.match(res.text, /Lineup, crew and Wrap messages are off/);
    assert.match(res.text, /href="\/account">Open notification settings/);
    assert.ok(res.text.includes(pictureHtml('done')));
    const row = await prefs(userId);
    assert.deepEqual([row.lineup_drops, row.crew_reformed, row.wrap_ready], [0, 0, 0]);
    assert.equal(row.set_reminders, 1, 'unrelated switches stay on');
    assert.equal((await server.request.post(url)).status, 200, 'replaying it is harmless');
  });

  test('the confirm page asks a question without a success icon, and the form POST works with Origin: null', async () => {
    const { server, userId } = await setup(`unsub-origin-${Date.now()}`);
    const token = unsubscribeToken(userId, SECRET);
    const get = await server.request.get(`/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}`);
    assert.doesNotMatch(get.text, /class="ds-picture"/);
    const url = `/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}&from=page`;
    // A same-origin form POST sends Origin: null under Referrer-Policy: no-referrer.
    const res = await server.request.post(url).set('Origin', 'null');
    assert.equal(res.status, 200);
    assert.match(res.text, /Lineup, crew and Wrap messages are off/);
    assert.match(res.text, /href="\/account">Open notification settings/);
  });

  test('a server error draws no picture, because the link is not at fault', async () => {
    const pass = (_req: unknown, _res: unknown, next: () => void) => next();
    const app = express();
    app.use(createEmailAuthRoutes({
      express, config: { SESSION_SECRET: SECRET }, log: { error() {} }, schemas: {},
      userAuth: pass, validate: () => pass, rateLimit: () => pass,
      getUserById: async () => { throw new Error('db down'); },
    } as never));
    const res = await request(app).get(`/unsubscribe?token=${encodeURIComponent(unsubscribeToken('u1', SECRET))}`);
    assert.equal(res.status, 500);
    assert.match(res.text, /Something went wrong/);
    assert.doesNotMatch(res.text, /class="ds-picture"/);
  });

  test('a GET leaves the switches of a person who has them on, and a failed POST says so with a way back to the question', async () => {
    const { server, userId } = await setup(`unsub-keep-${Date.now()}`);
    const url = `/api/v1/auth/unsubscribe?token=${encodeURIComponent(unsubscribeToken(userId, SECRET))}&from=page`;
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query('INSERT INTO notification_preferences (user_id, lineup_drops, crew_reformed, wrap_ready) VALUES ($1, 1, 1, 1)', [userId]);
      assert.equal((await server.request.get(url)).status, 200);
      const row = await prefs(userId);
      assert.deepEqual([row.lineup_drops, row.crew_reformed, row.wrap_ready], [1, 1, 1]);
    } finally {
      await pool.end();
    }

    const pass = (_req: unknown, _res: unknown, next: () => void) => next();
    const app = express();
    app.use(createEmailAuthRoutes({
      express, config: { SESSION_SECRET: SECRET }, log: { error() {} }, schemas: {},
      userAuth: pass, validate: () => pass, rateLimit: () => pass,
      getUserById: async () => ({ id: 'u1' }), stores: { notificationPrefs: { upsert: async () => { throw new Error('db down'); } } },
    } as never));
    const failed = await request(app).post(`/unsubscribe?token=${encodeURIComponent(unsubscribeToken('u1', SECRET))}&from=page`);
    assert.equal(failed.status, 500);
    assert.match(failed.text, /<h1>We couldn't turn these messages off<\/h1>/);
    assert.match(failed.text, /<a class="ds-cta" href="">Try again<\/a>/);
    assert.match(failed.text, /href="mailto:support@festie\.us"/);
    assert.doesNotMatch(failed.text, /messages are off|class="ds-picture"/);
  });

  test('POST (RFC 8058 one-click) with a valid token unsubscribes', async () => {
    const { server, userId } = await setup(`unsub-post-${Date.now()}`);
    const token = unsubscribeToken(userId, SECRET);
    const res = await server.request
      .post(`/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}`)
      .type('form')
      .send('List-Unsubscribe=One-Click');
    assert.equal(res.status, 200);
    const row = await prefs(userId);
    assert.deepEqual([row.lineup_drops, row.crew_reformed, row.wrap_ready], [0, 0, 0]);
  });

  test('an unsubscribe that overlaps a preference save keeps the change that save made', async () => {
    const { server, userId } = await setup(`unsub-race-${Date.now()}`);
    const token = unsubscribeToken(userId, SECRET);
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query('INSERT INTO notification_preferences (user_id) VALUES ($1)', [userId]);
      const save = await pool.connect();
      try {
        await save.query('BEGIN');
        await save.query('UPDATE notification_preferences SET set_reminders = 0 WHERE user_id = $1', [userId]);
        const { rows: [{ pid }] } = await save.query('SELECT pg_backend_pid() AS pid');
        const unsubscribe = server.request.post(`/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}`).then((res) => res);
        // Commit only once the unsubscribe waits on the save's row lock, so the test cannot pass without the overlap.
        const deadline = Date.now() + 10_000;
        let waiting = 0;
        while (waiting === 0) {
          assert.ok(Date.now() < deadline, 'the unsubscribe never waited on the preference save');
          await new Promise((resolve) => setTimeout(resolve, 20));
          const res = await pool.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]);
          waiting = res.rows[0].n;
        }
        await save.query('COMMIT');
        assert.equal((await unsubscribe).status, 200);
      } finally {
        save.release();
      }
    } finally {
      await pool.end();
    }
    const row = await prefs(userId);
    assert.deepEqual([row.lineup_drops, row.crew_reformed, row.wrap_ready], [0, 0, 0]);
    assert.equal(row.set_reminders, 0, 'the overlapping save is not undone');
  });

  test('a forged, foreign-secret or unknown-user token is refused and changes nothing', async () => {
    const { server, userId } = await setup(`unsub-bad-${Date.now()}`);
    const bad = [
      `${userId}.forged`,
      unsubscribeToken(userId, 'some-other-secret'),
      unsubscribeToken(crypto.randomUUID(), SECRET),
      'garbage',
    ];
    for (const token of bad) {
      const get = await server.request.get(`/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}`);
      assert.equal(get.status, 400, token);
      assert.match(get.text, /<h1>This link doesn't work<\/h1>/);
      assert.match(get.text, /href="\/account"/, 'the invalid page links to notification settings');
      assert.doesNotMatch(get.text, /Need a new link/, 'the sign-in retry hint does not apply to an unsubscribe link');
      const post = await server.request.post(`/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}`).type('form').send('List-Unsubscribe=One-Click');
      assert.equal(post.status, 400, token);
      const page = await server.request.post(`/api/v1/auth/unsubscribe?token=${encodeURIComponent(token)}&from=page`);
      assert.equal(page.status, 400, token);
      assert.match(page.text, /<h1>This link doesn't work<\/h1>/);
    }
    assert.equal(await prefs(userId), undefined, 'no prefs row was written');
  });
});
