import { after, afterEach, describe, test } from 'node:test';
import { assert, DEFAULT_PASSWORD, Pool, TEST_DATABASE_URL, startServer, registerUser, loginUser } from './_integration-helpers';
import createNotificationsStore from '../lib/db/stores/notifications';
import createSessionsStore from '../lib/db/stores/sessions';
import type { TestServer } from './_boot-server';

// A phone gets pushes only while the session that registered its token exists (migration 134).
const servers: TestServer[] = [];
const pool = new Pool({ connectionString: TEST_DATABASE_URL, statement_timeout: 5000 });
const { deviceTokens } = createNotificationsStore(pool, {});
const NEW_PASSWORD = 'N3wer!Cycle#Pass';
const PHONE = 'phone-token-'.padEnd(40, 'p');
const OTHER = 'other-token-'.padEnd(40, 'o');

afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close();
});
after(() => pool.end());

async function boot() {
  const server = await startServer();
  servers.push(server);
  return server;
}

const as = (server: TestServer, method: 'get' | 'post' | 'delete', path: string, token: string) =>
  server.request[method](`/api/v1${path}`).set('x-user-token', token);

const enablePush = (server: TestServer, session: string, token: string, extra: object = {}) =>
  as(server, 'post', '/notifications/token', session).send({ token, platform: 'android', ...extra });

async function reachable(userId: string): Promise<string[]> {
  const one = (await deviceTokens.listByUser(userId)).map((d: any) => d.token).sort();
  const many = (await deviceTokens.listByUsers([userId])).map((d: any) => d.token).sort();
  assert.deepEqual(many, one, 'both send paths see the same phones');
  return one;
}

const unlink = (token: string) => pool.query('UPDATE device_tokens SET session_token = NULL WHERE token = $1', [token]);

describe('Push tokens follow their session (DB)', { concurrency: 1 }, () => {
  const endings: Record<string, (server: TestServer, phone: any, laptop: any) => Promise<unknown>> = {
    'signing out': (server, phone) => as(server, 'post', '/auth/logout', phone.token).expect(200),
    'removing the device': async (server, _phone, laptop) => {
      const { body } = await as(server, 'get', '/auth/sessions', laptop.token).expect(200);
      const target = body.data.find((s: any) => !s.current);
      return as(server, 'delete', `/auth/sessions/${target.id}`, laptop.token).expect(200);
    },
    'signing out the other devices': (server, _phone, laptop) =>
      as(server, 'delete', '/auth/sessions', laptop.token).expect(200),
    'changing the password elsewhere': (server, _phone, laptop) =>
      as(server, 'post', '/auth/change-password', laptop.token)
        .send({ currentPassword: DEFAULT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })
        .expect(200),
    'session expiry': (server, phone) =>
      pool
        .query("UPDATE user_sessions SET created_at = NOW() - INTERVAL '400 days' WHERE user_id = $1 AND token = (SELECT session_token FROM device_tokens WHERE token = $2)", [phone.user.id, PHONE])
        .then(() => as(server, 'get', '/auth/me', phone.token).expect(401)),
  };

  for (const [name, end] of Object.entries(endings)) {
    test(`${name} stops that phone's pushes, keeps the other device's, and frees the token`, async () => {
      const server = await boot();
      const phone = await registerUser(server, 'alice');
      const laptop = await loginUser(server, 'alice');
      const bob = await registerUser(server, 'bob');
      await enablePush(server, phone.token, PHONE, { localRemindersFestivalId: 'fest-of-alice' }).expect(200);
      await enablePush(server, laptop.token, OTHER).expect(200);
      assert.deepEqual(await reachable(phone.user.id), [OTHER, PHONE]);
      await enablePush(server, bob.token, PHONE).expect(400);

      await end(server, phone, laptop);
      assert.deepEqual(await reachable(phone.user.id), [OTHER]);

      await enablePush(server, bob.token, PHONE).expect(200);
      const [device] = await deviceTokens.listByUser(bob.user.id);
      assert.equal(device.token, PHONE);
      assert.equal(device.localRemindersFestivalId, null, "the last account's reminder skip does not carry over");
    });
  }

  test('a phone keeps its pushes when its own session is renewed', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    await enablePush(server, phone.token, PHONE).expect(200);
    const live = async (step: string) => assert.deepEqual(await reachable(phone.user.id), [PHONE], step);

    const refreshed = await server.request.post('/api/v1/auth/refresh-token').send({ refreshToken: phone.refreshToken }).expect(200);
    await as(server, 'post', '/auth/logout', phone.token).expect(200);
    await live('refresh-token, even after the old session is gone');

    const renewed = await as(server, 'post', '/auth/refresh', refreshed.body.data.token).expect(200);
    await live('refresh');

    const changed = await as(server, 'post', '/auth/change-password', renewed.body.data.token)
      .send({ currentPassword: DEFAULT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })
      .expect(200);
    await as(server, 'get', '/auth/me', renewed.body.data.token).expect(401);
    await live('change-password');

    await as(server, 'post', '/auth/logout', changed.body.data.token).expect(200);
    assert.deepEqual(await reachable(phone.user.id), []);
  });

  test('a token from before the link stays live until the user has no session, then stays dead', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    const laptop = await loginUser(server, 'alice');
    await enablePush(server, phone.token, PHONE).expect(200);
    await unlink(PHONE);

    await as(server, 'post', '/auth/change-password', laptop.token)
      .send({ currentPassword: DEFAULT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })
      .expect(200);
    assert.deepEqual(await reachable(phone.user.id), [PHONE], 'which phone it is cannot be told, so it keeps its alerts');

    await createSessionsStore(pool, {}).deleteUserSessions(phone.user.id);
    assert.deepEqual(await reachable(phone.user.id), []);
    await loginUser(server, 'alice', NEW_PASSWORD);
    assert.deepEqual(await reachable(phone.user.id), [], 'a new sign-in does not wake it');
  });

  test('registering again links an old token, and the cleanup removes only dead ones', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    const laptop = await loginUser(server, 'alice');
    await enablePush(server, phone.token, PHONE).expect(200);
    await unlink(PHONE);
    await enablePush(server, phone.token, PHONE).expect(200);
    await enablePush(server, laptop.token, OTHER).expect(200);
    await as(server, 'post', '/auth/logout', phone.token).expect(200);

    assert.equal(await deviceTokens.deleteExpired(), 1);
    const { rows } = await pool.query('SELECT token FROM device_tokens WHERE user_id = $1', [phone.user.id]);
    assert.deepEqual(rows, [{ token: OTHER }]);
  });
});
