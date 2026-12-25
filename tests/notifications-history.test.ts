/**
 * The in-app inbox read side: GET /notifications/history returns only the
 * user's own platform 'inbox' rows, and notificationLog.countRecentPushes
 * counts only the rows the push budget counts.
 *
 * DB-gated like tests/account.test.ts (TEST_DATABASE_URL must contain '_test').
 */

import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import createNotificationsStore from '../lib/db/stores/notifications.js';
import { TEST_DATABASE_URL, skip } from './_test-schema';
import type { TestServer } from './_boot-server';

// The shared helpers exit the process without a test database, so load them only when it exists.
const helpers = skip ? null : await import('./_integration-helpers');

const runTag = () => Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);

describe('GET /notifications/history (database)', { concurrency: 1, skip }, () => {
  const servers: TestServer[] = [];
  afterEach(async () => {
    while (servers.length > 0) await servers.pop()?.close();
  });

  it('returns only inbox rows, newest first, and data holds only the four allowed keys', async () => {
    const h = helpers!;
    const server = await h.startServer();
    servers.push(server);
    const tag = runTag();
    const a = await h.registerUser(server, `inboxa-${tag}`);
    const b = await h.registerUser(server, `inboxb-${tag}`);
    const userA = a.user.id as string;
    const userB = b.user.id as string;

    const pool = new h.Pool({ connectionString: h.TEST_DATABASE_URL });
    try {
      const sosData = JSON.stringify({
        deepLink: 'https://festie.us/crew?sos=u1',
        crewId: 'c1',
        lat: '1',
        lng: '2',
        eventKey: 'e1',
        announcementId: 'an1',
        userId: 'u9',
      });
      await pool.query(
        `INSERT INTO notification_log (id, user_id, type, title, body, data_json, status, platform, created_at)
         VALUES ('n-held', $1, 'schedule_change', 'Moved', 'Set moved', '{"setId":"s1"}', 'held', 'inbox', NOW() - INTERVAL '1 minute'),
                ('n-inbox', $1, 'crew_sos', 'SOS', 'Alex needs help', $3, 'inbox', 'inbox', NOW()),
                ('n-device', $1, 'crew_sos', 'SOS', 'Alex needs help', $3, 'sent', 'android', NOW()),
                ('n-email', $1, 'wrap_ready', 'Wrap', 'Your Wrap', '{"eventKey":"w1"}', 'sent', 'email', NOW()),
                ('n-other', $2, 'crew_update', 'Other user', 'Not yours', '{}', 'inbox', 'inbox', NOW())`,
        [userA, userB, sosData],
      );
      await pool.query(
        `INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ('f-inbox', 'Inbox Fest', 'Grounds', NOW(), NOW())`,
      );
      await pool.query(
        `INSERT INTO notification_log (id, user_id, type, title, body, data_json, status, platform, created_at)
         VALUES ('n-fest', $1, 'announcement', 'Shuttle', 'Runs late.', '{"festivalId":"f-inbox"}', 'inbox', 'inbox', NOW() + INTERVAL '1 minute')`,
        [userA],
      );
    } finally {
      await pool.end();
    }

    const res = await server.request
      .get('/api/v1/notifications/history')
      .set('x-user-token', a.token as string)
      .expect(200);
    assert.deepEqual(
      res.body.data.map((item: any) => item.id),
      ['n-fest', 'n-inbox', 'n-held'],
    );
    const [named, sos, held] = res.body.data;
    assert.equal(named.festivalName, 'Inbox Fest');
    assert.equal(sos.festivalName, null);
    assert.deepEqual(Object.keys(sos).sort(), ['body', 'createdAt', 'data', 'festivalName', 'id', 'title', 'type']);
    assert.deepEqual(sos.data, { deepLink: 'https://festie.us/crew?sos=u1', crewId: 'c1' });
    assert.deepEqual(held.data, { setId: 's1' });

    const resB = await server.request
      .get('/api/v1/notifications/history')
      .set('x-user-token', b.token as string)
      .expect(200);
    assert.deepEqual(
      resB.body.data.map((item: any) => item.id),
      ['n-other'],
    );
  });

  it('leaves out the SOS of a person who has blocked the reader, and gives it back after an unblock', async () => {
    const h = helpers!;
    const server = await h.startServer();
    servers.push(server);
    const tag = runTag();
    const raiser = await h.registerUser(server, `sosraiser-${tag}`);
    const reader = await h.registerUser(server, `sosreader-${tag}`);
    const friend = await h.registerUser(server, `sosfriend-${tag}`);
    const [raiserId, readerId, friendId] = [raiser, reader, friend].map((u) => u.user.id as string) as [string, string, string];
    const inbox = async () => {
      const res = await server.request
        .get('/api/v1/notifications/history')
        .query({ limit: 3 })
        .set('x-user-token', reader.token as string)
        .expect(200);
      return res.body.data.map((item: any) => item.id);
    };

    const pool = new h.Pool({ connectionString: h.TEST_DATABASE_URL });
    try {
      await pool.query(
        `INSERT INTO notification_log (id, user_id, type, title, body, data_json, status, platform, created_at)
         VALUES ('b-sos', $1, 'crew_sos', 'raised an SOS', 'at the north gate', $2, 'inbox', 'inbox', NOW()),
                ('b-friend', $1, 'crew_sos', 'raised an SOS', 'help', $3, 'inbox', 'inbox', NOW() - INTERVAL '1 minute'),
                ('b-own-timer', $1, 'crew_sos', 'Check in with your crew', 'b', '{"crewId":"c1"}', 'inbox', 'inbox', NOW() - INTERVAL '2 minutes'),
                ('b-other-type', $1, 'crew_update', 't', 'b', $2, 'inbox', 'inbox', NOW() - INTERVAL '3 minutes')`,
        [readerId, JSON.stringify({ userId: raiserId, crewId: 'c1' }), JSON.stringify({ userId: friendId, crewId: 'c1' })],
      );
      // The reader's own block of a friend hides nothing: an SOS still reaches a person who blocked the raiser.
      await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [readerId, friendId]);
      assert.deepEqual(await inbox(), ['b-sos', 'b-friend', 'b-own-timer']);
      await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [raiserId, readerId]);
      // The next row takes the place of the hidden one, so a page stays full.
      assert.deepEqual(await inbox(), ['b-friend', 'b-own-timer', 'b-other-type']);
      await pool.query('DELETE FROM user_blocks WHERE blocker_id = $1', [raiserId]);
      assert.deepEqual(await inbox(), ['b-sos', 'b-friend', 'b-own-timer']);
    } finally {
      await pool.end();
    }
  });

  it('countRecentPushes counts only recent, non-held, non-exempt inbox rows', async () => {
    const h = helpers!;
    const server = await h.startServer();
    servers.push(server);
    const tag = runTag();
    const a = await h.registerUser(server, `budgeta-${tag}`);
    const b = await h.registerUser(server, `budgetb-${tag}`);
    const userA = a.user.id as string;
    const userB = b.user.id as string;

    const pool = new h.Pool({ connectionString: h.TEST_DATABASE_URL });
    try {
      await pool.query(
        `INSERT INTO notification_log (id, user_id, type, title, body, data_json, status, platform, created_at)
         VALUES ('c-1', $1, 'schedule_change', 't', 'b', '{}', 'inbox', 'inbox', NOW()),
                ('c-2', $1, 'crew_update', 't', 'b', '{}', 'inbox', 'inbox', NOW() - INTERVAL '30 minutes'),
                ('c-held', $1, 'crew_update', 't', 'b', '{}', 'held', 'inbox', NOW()),
                ('c-device', $1, 'crew_update', 't', 'b', '{}', 'sent', 'android', NOW()),
                ('c-sos', $1, 'crew_sos', 't', 'b', '{}', 'inbox', 'inbox', NOW()),
                ('c-reminder', $1, 'set_reminder', 't', 'b', '{}', 'inbox', 'inbox', NOW()),
                ('c-old', $1, 'crew_update', 't', 'b', '{}', 'inbox', 'inbox', NOW() - INTERVAL '2 hours'),
                ('c-b', $2, 'crew_update', 't', 'b', '{}', 'inbox', 'inbox', NOW())`,
        [userA, userB],
      );
      const { notificationLog } = createNotificationsStore(pool, {});
      const counts = await notificationLog.countRecentPushes([userA, userB, 'no-such-user'], ['crew_sos', 'set_reminder']);
      assert.equal(counts.get(userA), 2);
      assert.equal(counts.get(userB), 1);
      assert.equal(counts.has('no-such-user'), false);
    } finally {
      await pool.end();
    }
  });

  it('keeps one inbox row per user, type and eventKey but allows one push row per device', async () => {
    const h = helpers!;
    const server = await h.startServer();
    servers.push(server);
    const tag = runTag();
    const a = await h.registerUser(server, `dedup-${tag}`);
    const userId = a.user.id as string;

    const pool = new h.Pool({ connectionString: h.TEST_DATABASE_URL });
    try {
      const { notificationLog } = createNotificationsStore(pool, {});
      const row = (id: string, platform: string, status: string) => ({
        id: `${id}-${tag}`,
        userId,
        type: 'wrap_ready',
        title: 't',
        body: 'b',
        dataJson: JSON.stringify({ eventKey: `wrap:${tag}` }),
        status,
        platform,
        errorMessage: null,
      });
      await Promise.all([notificationLog.insert(row('i1', 'inbox', 'inbox')), notificationLog.insert(row('i2', 'inbox', 'inbox'))]);
      await notificationLog.insert(row('p1', 'ios', 'sent'));
      await notificationLog.insert(row('p2', 'ios', 'sent'));
      const { rows } = await pool.query(
        'SELECT platform, COUNT(*)::int AS n FROM notification_log WHERE user_id = $1 GROUP BY platform',
        [userId],
      );
      const byPlatform = Object.fromEntries(rows.map((r: any) => [r.platform, r.n]));
      assert.deepEqual(byPlatform, { inbox: 1, ios: 2 });
    } finally {
      await pool.end();
    }
  });
});
