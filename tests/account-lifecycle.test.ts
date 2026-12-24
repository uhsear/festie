import 'dotenv/config';
/**
 * Integration tests for the account lifecycle fixes of tranche T5:
 * change password (body token only for native clients), delete-then-sign-in
 * reactivation with picks and notes restored, the 30-day bound, and a
 * pending email change that survives "resend verification" but not an admin
 * password reset, and the profile:deleted event of a self-service deletion.
 *
 * DB-gated like tests/account.test.ts: set TEST_DATABASE_URL to run. The
 * 'account deletion announcements' suite uses mocks and always runs.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import createAccountRoutes from '../routes/account';
import { bootServer } from './_boot-server';
import { ADMIN_PASSWORD, TEST_DATABASE_URL, loginAdmin, skip, withPool } from './_test-schema';

// The helpers exit the process without a test database, so load them only behind the skip gate.
const helpers = skip ? null : await import('./_integration-helpers');

const PASSWORD = 'Str0ngLife!Cycle9';
const NEW_PASSWORD = 'N3wer!Cycle#Pass';
const TRUSTED_MUTATION_HEADER = 'x-festie-request';


const RUN_TAG = `lc${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const FESTIVAL_ID = `fest-${RUN_TAG}`;
const STAGE_ID = `stage-${RUN_TAG}`;
const SET_ID = `set-${RUN_TAG}`;

async function resetData() {
  await withPool(async (pool) => {
    await pool.query(`
      TRUNCATE TABLE
        email_verification_tokens, password_reset_tokens,
        audit_log, notification_topic_subs, notification_counts, notification_log,
        notification_preferences, device_tokens,
        crew_members, crews, festival_profile_notes,
        festival_profile_picks, festival_profiles, festival_sets, festival_days,
        festival_stages, festivals, user_sessions, user_roles, users
      CASCADE
    `);
    await pool.query(
      'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
      [FESTIVAL_ID, 'Lifecycle Fest', 'Ground'],
    );
    await pool.query('INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, $2, $3, $4, 0)', [
      FESTIVAL_ID,
      STAGE_ID,
      'Main',
      '#ff0000',
    ]);
    await pool.query('INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, 0, $2, $3)', [
      FESTIVAL_ID,
      'Day 1',
      '2026-07-01',
    ]);
    await pool.query(
      `INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order)
       VALUES ($1, $2, 0, $3, $4, '20:00', '21:00', 0)`,
      [SET_ID, FESTIVAL_ID, 'Alpha', STAGE_ID],
    );
  });
}

async function startServer() {
  const server = await bootServer(
    TEST_DATABASE_URL!,
    {
      AUTH_RATE_LIMIT_MAX: 1000,
      EMAIL_FROM: 'test@example.com',
    },
    resetData,
  );
  return {
    ...server,
    // Requests go to the listening server so the Host header is known and a
    // same-host Origin passes the CSRF origin check.
    request: request(server.planner.server),
    origin: server.baseUrl,
  };
}

type Server = Awaited<ReturnType<typeof startServer>>;

async function register(server: Server, username: string, email?: string) {
  const res = await server.request
    .post('/api/v1/auth/register')
    .set(TRUSTED_MUTATION_HEADER, '1')
    .send({ username, password: PASSWORD, confirmPassword: PASSWORD, dateOfBirth: '1995-01-01', tosAccepted: true, email: email ?? `${username}@example.com` });
  assert.equal(res.status, 201, `register failed: ${JSON.stringify(res.body)}`);
  return { id: res.body.data.user.id as string, token: res.body.data.token as string };
}

async function login(server: Server, username: string, password = PASSWORD) {
  return server.request.post('/api/v1/auth/login').set(TRUSTED_MUTATION_HEADER, '1').send({ username, password });
}

const servers: Server[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()!.close().catch(() => {});
});

let counter = 0;
const uniqueName = (prefix: string) => `${prefix}${RUN_TAG}${++counter}`.slice(0, 30);

describe('account lifecycle', { concurrency: 1, skip }, () => {
  test('change password with the exact client body rotates the session token', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await register(server, uniqueName('cp'));

    const res = await server.request
      .post('/api/v1/auth/change-password')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(res.body.data.token, 'native client gets the new token in the body');

    const oldSession = await server.request.get('/api/v1/auth/me').set('x-user-token', user.token);
    assert.equal(oldSession.status, 401);
    const newSession = await server.request.get('/api/v1/auth/me').set('x-user-token', res.body.data.token);
    assert.equal(newSession.status, 200);
  });

  test('change password rejects a password containing the email local part', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await register(server, uniqueName('cpe'), `zebrafinch${RUN_TAG}@example.com`);

    const weak = `zebrafinch${RUN_TAG}-Qx7`;
    const res = await server.request
      .post('/api/v1/auth/change-password')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ currentPassword: PASSWORD, newPassword: weak, confirmPassword: weak });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(res.body.error.message, 'Password must not contain your email address');
  });

  test('change password from a browser origin returns no body token', async () => {
    const server = await startServer();
    servers.push(server);
    const user = await register(server, uniqueName('cpw'));

    const res = await server.request
      .post('/api/v1/auth/change-password')
      .set('x-user-token', user.token)
      .set('Origin', server.origin)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.success, true);
    assert.equal('token' in res.body.data, false);
  });

  test('delete then sign in restores the account, its pick and its note', async () => {
    const server = await startServer();
    servers.push(server);
    const username = uniqueName('del');
    const user = await register(server, username);

    const joined = await server.request
      .post('/api/v1/profiles')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ festivalId: FESTIVAL_ID });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    const profileId = joined.body.data.id;
    const saved = await server.request
      .put(`/api/v1/profiles/${profileId}`)
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ picks: { [SET_ID]: 'must' }, notes: { [SET_ID]: 'front left' } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));

    const deleted = await server.request
      .delete('/api/v1/account/')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ password: PASSWORD });
    assert.equal(deleted.status, 200);
    assert.match(deleted.body.data.message, /Sign in before then to keep it\.$/);

    const res = await login(server, username);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.reactivated, true);

    const profiles = await server.request
      .get(`/api/v1/profiles/${FESTIVAL_ID}`)
      .set('x-user-token', res.body.data.token);
    assert.equal(profiles.status, 200, JSON.stringify(profiles.body));
    const own = profiles.body.data.find((p: { id: string }) => p.id === profileId);
    assert.ok(own, 'the profile is live again');
    assert.equal(own.picks[SET_ID], 'must');
    assert.equal(own.notes[SET_ID], 'front left');
  });

  test('a deleted account whose email a new account took answers 409 and opens no session', async () => {
    const server = await startServer();
    servers.push(server);
    const username = uniqueName('taken');
    const email = `${username}@example.com`;
    const user = await register(server, username, email);
    await server.request
      .delete('/api/v1/account/')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ password: PASSWORD })
      .expect(200);
    await register(server, uniqueName('next'), email);

    const res = await login(server, username);
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.equal(res.body.error.code, 'CONFLICT');
    assert.equal(
      res.body.error.message,
      'The email address of this account now belongs to another account, so it cannot be restored here. Write to support@festie.us.',
    );
    assert.equal(res.body.data, null, 'no token in the body');
    assert.equal(res.headers['set-cookie'], undefined);
    const { rows } = await withPool((pool) =>
      pool.query(
        'SELECT deleted_at, (SELECT COUNT(*)::int FROM user_sessions WHERE user_id = $1) AS sessions FROM users WHERE id = $1',
        [user.id],
      ),
    );
    assert.ok(rows[0].deleted_at, 'the account stays deleted');
    assert.equal(rows[0].sessions, 0);

    const wrong = await login(server, username, NEW_PASSWORD);
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
  });

  test('an account deleted more than 30 days ago cannot sign in', async () => {
    const server = await startServer();
    servers.push(server);
    const username = uniqueName('old');
    const user = await register(server, username);
    await server.request
      .delete('/api/v1/account/')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ password: PASSWORD })
      .expect(200);
    await withPool((pool) =>
      pool.query("UPDATE users SET deleted_at = NOW() - INTERVAL '31 days' WHERE id = $1", [user.id]),
    );

    const res = await login(server, username);
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'INVALID_CREDENTIALS');
  });

  test('a normal login has no reactivated field', async () => {
    const server = await startServer();
    servers.push(server);
    const username = uniqueName('norm');
    await register(server, username);

    const res = await login(server, username);
    assert.equal(res.status, 200);
    assert.equal('reactivated' in res.body.data, false);
  });

  test('resend verification keeps a pending email-change link, and /me shows it', async () => {
    const server = await startServer();
    servers.push(server);
    const emailA = `a-${RUN_TAG}@example.org`;
    const emailB = `b-${RUN_TAG}@example.org`;
    const user = await register(server, uniqueName('em'), emailA);

    const changed = await server.request
      .post('/api/v1/account/email')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ email: emailB, password: PASSWORD });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));

    const resent = await server.request
      .post('/api/v1/auth/resend-verification')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1');
    // No mail key in tests, so the send fails; the token is stored before the send.
    assert.equal(resent.status, 503, JSON.stringify(resent.body));

    const { rows } = await withPool((pool) =>
      pool.query('SELECT 1 FROM email_verification_tokens WHERE user_id = $1 AND email = $2 AND used_at IS NULL', [
        user.id,
        emailB,
      ]),
    );
    assert.equal(rows.length, 1, 'the change link for B is still live');

    const me = await server.request.get('/api/v1/auth/me').set('x-user-token', user.token);
    assert.equal(me.status, 200);
    assert.equal(me.body.data.pendingEmail, emailB);
  });

  test('an admin password reset kills the pending email-change link and every reset link', async () => {
    const server = await startServer();
    servers.push(server);
    const ownEmail = `own-${RUN_TAG}@example.org`;
    const attackerEmail = `attacker-${RUN_TAG}@example.org`;
    const user = await register(server, uniqueName('adm'), ownEmail);

    const changed = await server.request
      .post('/api/v1/account/email')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ email: attackerEmail, password: PASSWORD });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));

    // Only the hash is stored, so give the pending row a token this test knows.
    const linkToken = crypto.randomBytes(32).toString('hex');
    const { rowCount } = await withPool((pool) =>
      pool.query(
        'UPDATE email_verification_tokens SET token_hash = $3 WHERE user_id = $1 AND email = $2 AND used_at IS NULL',
        [user.id, attackerEmail, crypto.createHash('sha256').update(linkToken).digest('hex')],
      ),
    );
    assert.equal(rowCount, 1, 'the change link is live before the reset');

    const adminToken = await loginAdmin(server, uniqueName('root'));
    await server.request
      .post('/api/v1/auth/reauth')
      .set('x-user-token', adminToken)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ password: ADMIN_PASSWORD })
      .expect(200);

    // Not through /forgot-password: it answers before it stores its link, so the test would race.
    await withPool((pool) =>
      pool.query(
        "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')",
        [user.id, `reset-${RUN_TAG}`],
      ),
    );

    await server.request
      .put(`/api/v1/admin/users/${user.id}/reset-password`)
      .set('x-user-token', adminToken)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ newPassword: NEW_PASSWORD })
      .expect(200);

    const clicked = await server.request
      .post('/api/v1/auth/verify-email')
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ token: linkToken });
    assert.equal(clicked.status, 400, 'the change link must be dead after the reset');
    const { rows } = await withPool((pool) => pool.query('SELECT email FROM users WHERE id = $1', [user.id]));
    assert.equal(rows[0].email, ownEmail);
    const resetLinks = await withPool((pool) =>
      pool.query('SELECT used_at FROM password_reset_tokens WHERE user_id = $1', [user.id]),
    );
    assert.equal(resetLinks.rows.length, 1);
    assert.ok(resetLinks.rows[0].used_at, 'the reset link must be dead after the reset');
  });

  test('deleting your own account sends profile:deleted to the festival', async () => {
    const server = await startServer();
    servers.push(server);
    const watcher = await register(server, uniqueName('see'));
    const leaver = await register(server, uniqueName('bye'));
    const join = (token: string) =>
      server.request
        .post('/api/v1/profiles')
        .set('x-user-token', token)
        .set(TRUSTED_MUTATION_HEADER, '1')
        .send({ festivalId: FESTIVAL_ID })
        .expect(200);
    await join(watcher.token);
    const profileId = (await join(leaver.token)).body.data.id;

    const { connectSocket, waitForEvent } = helpers!;
    const socket = connectSocket(server.baseUrl);
    try {
      await waitForEvent(socket, 'connect');
      const ack = await socket.emitWithAck('join:festival', FESTIVAL_ID, { userToken: watcher.token });
      assert.equal(ack.ok, true, JSON.stringify(ack));

      const [event] = await Promise.all([
        waitForEvent(socket, 'profile:deleted'),
        server.request
          .delete('/api/v1/account/')
          .set('x-user-token', leaver.token)
          .set(TRUSTED_MUTATION_HEADER, '1')
          .send({ password: PASSWORD })
          .expect(200),
      ]);
      assert.deepEqual(event, { _v: 1, festivalId: FESTIVAL_ID, profileId });
    } finally {
      socket.close();
    }
  });
});

describe('account deletion announcements', () => {
  const pass = (_req: any, _res: any, next: any) => next();

  // `disconnectErrors` fail the step after the profile delete, one per attempt.
  function build({ disconnectErrors = [] as Error[], profileDeleted = (_event: any): void => {} }) {
    const profiles = [
      { id: 'p1', festivalId: 'f1' },
      { id: 'p2', festivalId: 'f2' },
    ];
    const deps: any = {
      express,
      config: {},
      log: { info() {}, warn() {}, error() {}, debug() {} },
      userAuth: (req: any, _res: any, next: any) => {
        req.user = { userId: 'user-1' };
        next();
      },
      handleAvatarUpload: pass,
      rateLimit: () => pass,
      validate: () => (req: any, _res: any, next: any) => {
        req.validatedBody = req.body;
        next();
      },
      schemas: {},
      sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
      sendError: (res: any, status: number, message: string, code: string) =>
        res.status(status).json({ data: null, error: { message, code } }),
      ErrorCodes: { INTERNAL_ERROR: 'INTERNAL_ERROR' },
      getUserById: async () => ({ id: 'user-1', username: 'leaver', passwordHash: 'hashed' }),
      verifyPassword: async () => true,
      invalidateUserCache: () => {},
      invalidateUserSessions: async () => {},
      disconnectUserSockets: async () => {
        const error = disconnectErrors.shift();
        if (error) throw error;
      },
      clearUserSessionCookie: () => {},
      getRequestIp: () => '127.0.0.1',
      emitter: { profileDeleted },
      stores: {
        users: { update: async () => {} },
        organizations: { lastOwnerOrganizationNames: async () => [] },
        crews: { handOverOwnedCrews: async () => [] },
        refreshTokens: { revokeAll: async () => {} },
        deviceTokens: { deleteByUser: async () => {} },
        emailTokens: { invalidatePendingEmailChanges: async () => {} },
        // Like the real store: rows that are already deleted are not returned again.
        profiles: { deleteByUserId: async () => profiles.splice(0) },
      },
    };
    const app = express();
    app.use(express.json());
    app.use(createAccountRoutes(deps));
    return app;
  }

  test('a deadlock retry still announces the profiles that the first attempt deleted', async () => {
    const events: any[] = [];
    const app = build({
      disconnectErrors: [Object.assign(new Error('deadlock detected'), { code: '40P01' })],
      profileDeleted: (event) => events.push(event),
    });
    await request(app).delete('/').send({ password: PASSWORD }).expect(200);
    assert.deepEqual(events, [
      { festivalId: 'f1', profileId: 'p1' },
      { festivalId: 'f2', profileId: 'p2' },
    ]);
  });

  test('a failed deletion announces nothing', async () => {
    const events: any[] = [];
    const app = build({ disconnectErrors: [new Error('down')], profileDeleted: (event) => events.push(event) });
    await request(app).delete('/').send({ password: PASSWORD }).expect(500);
    assert.deepEqual(events, []);
  });

  test('a failing announcement does not fail the completed deletion', async () => {
    let calls = 0;
    const app = build({
      profileDeleted: () => {
        calls += 1;
        throw new Error('adapter down');
      },
    });
    await request(app).delete('/').send({ password: PASSWORD }).expect(200);
    assert.equal(calls, 2, 'each profile is still tried');
  });
});
