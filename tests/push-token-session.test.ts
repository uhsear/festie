import crypto from 'node:crypto';
import { after, afterEach, describe, test } from 'node:test';
import { assert, DEFAULT_PASSWORD, Pool, TEST_DATABASE_URL, startServer, registerUser, loginUser, joinFestivalProfile, connectSocket, waitForEvent } from './_integration-helpers';
import createNotificationsStore from '../lib/db/stores/notifications';
import createSessionsStore from '../lib/db/stores/sessions';
import type { TestServer } from './_boot-server';

// Ending the session that registered a push token stops that phone's pushes; a session that only runs out does not
// (migration 134).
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
  as(server, 'post', '/notifications/token', session).send({ token, platform: 'android', linkSession: true, ...extra });

async function reachable(userId: string): Promise<string[]> {
  const one = (await deviceTokens.listByUser(userId)).map((d: any) => d.token).sort();
  const many = (await deviceTokens.listByUsers([userId])).map((d: any) => d.token).sort();
  assert.deepEqual(many, one, 'both send paths see the same phones');
  return one;
}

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

  test('a phone on an app that cannot register again at sign-in never loses its alerts for good', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await enablePush(server, phone.token, PHONE, { linkSession: undefined }).expect(200);

    await createSessionsStore(pool, {}).deleteUserSessions(phone.user.id);
    assert.deepEqual(await reachable(phone.user.id), [], 'signed out everywhere: silent');
    await deviceTokens.deleteExpired();

    const again = await loginUser(server, 'alice');
    assert.deepEqual(await reachable(phone.user.id), [PHONE], 'its switch still shows on, so a sign-in wakes it');

    await as(server, 'post', '/auth/logout', again.token).expect(200);
    await enablePush(server, bob.token, PHONE).expect(200);
    assert.deepEqual(await reachable(phone.user.id), []);
  });

  const runOut = (userId: string) =>
    pool.query("UPDATE user_sessions SET created_at = NOW() - INTERVAL '400 days' WHERE user_id = $1", [userId]);
  const cleanUp = () => createSessionsStore(pool, {}).deleteExpiredUserSessions(24 * 60 * 60 * 1000);

  for (const linkSession of [true, undefined]) {
    const app = linkSession ? 'the current app' : 'an app that does not link its session';

    test(`${app}: a session that only runs out keeps the alerts until another account claims the phone`, async () => {
      const server = await boot();
      const phone = await registerUser(server, 'alice');
      const bob = await registerUser(server, 'bob');
      await enablePush(server, phone.token, PHONE, { linkSession }).expect(200);

      await runOut(phone.user.id);
      await cleanUp();
      await as(server, 'get', '/auth/me', phone.token).expect(401);
      await deviceTokens.deleteExpired();
      assert.deepEqual(await reachable(phone.user.id), [PHONE]);

      await enablePush(server, bob.token, PHONE, { linkSession }).expect(200);
      assert.deepEqual(await reachable(phone.user.id), []);
      assert.deepEqual(await reachable(bob.user.id), [PHONE]);
    });

    test(`${app}: the request that finds the session run out keeps the alerts too`, async () => {
      const server = await boot();
      const phone = await registerUser(server, 'alice');
      await enablePush(server, phone.token, PHONE, { linkSession }).expect(200);
      await runOut(phone.user.id);
      await as(server, 'get', '/auth/me', phone.token).expect(401);
      assert.deepEqual(await reachable(phone.user.id), [PHONE]);
    });

    test(`${app}: ending all sessions on purpose stops alerts kept after a run-out`, async () => {
      const server = await boot();
      const phone = await registerUser(server, 'alice');
      await enablePush(server, phone.token, PHONE, { linkSession }).expect(200);
      await runOut(phone.user.id);
      await cleanUp();
      await createSessionsStore(pool, {}).deleteUserSessions(phone.user.id);
      assert.deepEqual(await reachable(phone.user.id), []);
    });
  }

  test('a reminder added on another device turns the server push back on for the phones that lack it, and makes an open one reload', async (t) => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    const laptop = await loginUser(server, 'alice');
    const profile = await joinFestivalProfile(server, phone.token);
    const save = (session: string, body: object) =>
      server.request.put(`/api/v1/profiles/${profile.id}`).set('x-user-token', session).send(body).expect(200);
    const UNLINKED = 'unlinked-token-'.padEnd(40, 'u');
    const ELSEWHERE = 'elsewhere-token-'.padEnd(40, 'e');
    const report = async () => {
      for (const [token, festival] of [[PHONE, 'fest-1'], [UNLINKED, 'fest-1'], [ELSEWHERE, 'fest-2']] as const) {
        await pool.query(
          'UPDATE device_tokens SET local_reminders_festival_id = $2, local_reminders_covers_until = 5 WHERE token = $1',
          [token, festival],
        );
      }
    };
    const coverage = async () => {
      const { rows } = await pool.query(
        'SELECT token, local_reminders_festival_id AS festival, local_reminders_covers_until AS until FROM device_tokens',
      );
      assert.ok(rows.every((r) => (r.festival === null) === (r.until === null)), 'the cutoff goes with the festival');
      const of = (token: string) => rows.find((r) => r.token === token).festival;
      assert.equal(of(UNLINKED), 'fest-1', 'an app that never links may never report again');
      assert.equal(of(ELSEWHERE), 'fest-2', 'another festival is not touched');
      return of(PHONE);
    };
    await enablePush(server, phone.token, PHONE).expect(200);
    await enablePush(server, phone.token, UNLINKED, { linkSession: undefined }).expect(200);
    await enablePush(server, phone.token, ELSEWHERE).expect(200);
    // A browser schedules no reminders, so it is never a reason to reload.
    await deviceTokens.register({ id: 'web-row', userId: phone.user.id, token: 'web', platform: 'web', sessionToken: 'browser-session' });

    const open = connectSocket(server.baseUrl);
    t.after(() => open.disconnect());
    await waitForEvent(open, 'connect');
    await new Promise((resolve) => open.emit('join:festival', 'fest-1', { userToken: phone.token }, resolve));
    /** Saves, and returns whether the author's echo asks the open phone for a reload. */
    const saveAsksReload = async (session: string, body: object) => {
      const echo = waitForEvent(open, 'profile:updated') as Promise<{ interestsChanged: boolean }>;
      await save(session, body);
      return (await echo).interestsChanged;
    };

    const steps: [string, string, object, string | null][] = [
      ["the phone's own reminder", phone.token, { reminderDeltas: { 'set-a': 15 } }, 'fest-1'],
      ['a new reminder', laptop.token, { reminderDeltas: { 'set-b': 15 } }, null],
      ['the same reminder again', laptop.token, { reminderDeltas: { 'set-b': 15 } }, 'fest-1'],
      ['a changed lead in a full map', laptop.token, { reminders: { 'set-a': 15, 'set-b': 30 } }, null],
      ['a removed reminder', laptop.token, { reminderDeltas: { 'set-b': null } }, 'fest-1'],
      ['a note', laptop.token, { noteDeltas: { 'set-a': 'front left' } }, 'fest-1'],
      ['a Must pick without a Must reminder time', laptop.token, { pickDeltas: { 'set-c': 'must' } }, 'fest-1'],
    ];
    const check = async ([name, session, body, expected]: (typeof steps)[number]) => {
      await report();
      const asksReload = await saveAsksReload(session, body);
      assert.equal(await coverage(), expected, name);
      assert.equal(asksReload, expected === null, `${name}: reload`);
    };
    for (const step of steps) await check(step);

    await pool.query('INSERT INTO notification_preferences (user_id, must_see_reminder_minutes) VALUES ($1, 15)', [phone.user.id]);
    await check(['a Must pick', laptop.token, { pickDeltas: { 'set-d': 'must' } }, null]);
    await check(['a Must pick in a full map', laptop.token, { picks: { 'set-a': 'must', 'set-c': 'must', 'set-d': 'must' } }, null]);
    await check(['a weaker pick', laptop.token, { pickDeltas: { 'set-b': 'maybe' } }, 'fest-1']);
    await check(["the phone's own Must pick", phone.token, { pickDeltas: { 'set-b': 'must' } }, 'fest-1']);

    // The phone's report for the first of two reminders can arrive after the second was saved.
    await check(['a first reminder', laptop.token, { reminderDeltas: { 'set-c': 15 } }, null]);
    assert.equal(await saveAsksReload(laptop.token, { reminderDeltas: { 'set-c': 30 } }), true, 'a phone that has not reported again yet');
  });

  test('after a run-out, the next sign-in on the phone links it again, so signing out stops its alerts', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    await enablePush(server, phone.token, PHONE, { localRemindersFestivalId: 'fest-1' }).expect(200);
    await runOut(phone.user.id);
    await cleanUp();
    const [kept] = await deviceTokens.listByUser(phone.user.id);
    assert.equal(kept.localRemindersFestivalId, null, 'the server sends the set reminders again');

    const again = await loginUser(server, 'alice');
    await enablePush(server, again.token, PHONE).expect(200);
    await as(server, 'post', '/auth/logout', again.token).expect(200);
    assert.deepEqual(await reachable(phone.user.id), []);
  });

  test('signing out the other devices stops a phone whose session had run out', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    await enablePush(server, phone.token, PHONE).expect(200);
    await runOut(phone.user.id);
    await cleanUp();
    const laptop = await loginUser(server, 'alice');
    assert.deepEqual(await reachable(phone.user.id), [PHONE], 'signing in elsewhere changes nothing');
    await as(server, 'delete', '/auth/sessions', laptop.token).expect(200);
    assert.deepEqual(await reachable(phone.user.id), []);
  });

  test('after a run-out, an app that does not link follows its sessions again from the next sign-in', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    await enablePush(server, phone.token, PHONE, { linkSession: undefined }).expect(200);
    await runOut(phone.user.id);
    await cleanUp();
    const again = await loginUser(server, 'alice');
    assert.deepEqual(await reachable(phone.user.id), [PHONE]);
    await as(server, 'post', '/auth/logout', again.token).expect(200);
    assert.deepEqual(await reachable(phone.user.id), []);
    await loginUser(server, 'alice');
    assert.deepEqual(await reachable(phone.user.id), [PHONE], 'it follows any session, not only that one');
  });

  test('a phone pushed out by the session cap keeps its alerts', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    await enablePush(server, phone.token, PHONE).expect(200);
    const now = new Date();
    const evicted = await createSessionsStore(pool, {}).createUserSession({
      token: 'newest', userId: phone.user.id, username: 'alice', createdAt: now, lastAccess: now, maxPerUser: 1,
    });
    assert.equal(evicted.length, 1);
    assert.deepEqual(await reachable(phone.user.id), [PHONE]);
  });

  test('a phone that signs in again and registers gets its alerts back', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    await enablePush(server, phone.token, PHONE).expect(200);
    await createSessionsStore(pool, {}).deleteUserSessions(phone.user.id);
    const again = await loginUser(server, 'alice');
    assert.deepEqual(await reachable(phone.user.id), []);
    await enablePush(server, again.token, PHONE).expect(200);
    assert.deepEqual(await reachable(phone.user.id), [PHONE]);
  });

  test('a browser is always linked, and the cleanup removes only dead tokens', async () => {
    const server = await boot();
    const browser = await registerUser(server, 'alice');
    const laptop = await loginUser(server, 'alice');
    const browserPair = crypto.createECDH('prime256v1');
    browserPair.generateKeys();
    const subscription = JSON.stringify({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: { p256dh: browserPair.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') },
    });
    await as(server, 'post', '/notifications/token', browser.token)
      .send({ token: subscription, platform: 'web' })
      .expect(200);
    await enablePush(server, laptop.token, OTHER).expect(200);
    await as(server, 'post', '/auth/logout', browser.token).expect(200);

    assert.equal(await deviceTokens.deleteExpired(), 1);
    const { rows } = await pool.query('SELECT token FROM device_tokens WHERE user_id = $1', [browser.user.id]);
    assert.deepEqual(rows, [{ token: OTHER }]);
  });

  test('the store itself refuses to take a token from a live session of another user', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await enablePush(server, phone.token, PHONE).expect(200);
    assert.equal(
      await deviceTokens.register({ id: 'steal', userId: bob.user.id, token: PHONE, platform: 'android' }),
      false,
    );
    assert.deepEqual(await reachable(phone.user.id), [PHONE]);
  });

  test('a password change that fails halfway still ends the old session', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    await pool.query(
      "CREATE FUNCTION test_refuse() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$ LANGUAGE plpgsql",
    );
    await pool.query(
      'CREATE TRIGGER test_refuse BEFORE UPDATE ON refresh_tokens FOR EACH ROW EXECUTE FUNCTION test_refuse()',
    );
    try {
      await as(server, 'post', '/auth/change-password', phone.token)
        .send({ currentPassword: DEFAULT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })
        .expect(500);
    } finally {
      await pool.query('DROP TRIGGER test_refuse ON refresh_tokens');
      await pool.query('DROP FUNCTION test_refuse()');
    }
    await as(server, 'get', '/auth/me', phone.token).expect(401);
  });

  test('a password change that cannot create the new session ends every session and refresh token', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    const laptop = await loginUser(server, 'alice');
    // An older refresh token has no session link, so only its own revocation stops it.
    await pool.query('UPDATE refresh_tokens SET session_token = NULL WHERE user_id = $1', [phone.user.id]);
    await pool.query(
      "CREATE FUNCTION test_refuse_session() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$ LANGUAGE plpgsql",
    );
    await pool.query(
      'CREATE TRIGGER test_refuse_session BEFORE INSERT ON user_sessions FOR EACH ROW EXECUTE FUNCTION test_refuse_session()',
    );
    try {
      await as(server, 'post', '/auth/change-password', phone.token)
        .send({ currentPassword: DEFAULT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })
        .expect(500);
    } finally {
      await pool.query('DROP TRIGGER test_refuse_session ON user_sessions');
      await pool.query('DROP FUNCTION test_refuse_session()');
    }
    await as(server, 'get', '/auth/me', phone.token).expect(401);
    await as(server, 'get', '/auth/me', laptop.token).expect(401);
    await server.request.post('/api/v1/auth/refresh-token').send({ refreshToken: phone.refreshToken }).expect(401);
  });

  test('at the token cap, a phone that registers again evicts no other device', async () => {
    const server = await boot();
    const phone = await registerUser(server, 'alice');
    const tokens = [OTHER, PHONE, ...Array.from({ length: 8 }, (_, i) => `spare-token-${i}`.padEnd(40, 's'))];
    for (const token of tokens) {
      await deviceTokens.register({ id: `id-${token}`, userId: phone.user.id, token, platform: 'android' });
    }
    await pool.query("UPDATE device_tokens SET last_used_at = NOW() - INTERVAL '1 day' WHERE token = $1", [OTHER]);

    await enablePush(server, phone.token, PHONE).expect(200);
    assert.deepEqual(await reachable(phone.user.id), [...tokens].sort());
  });
});
