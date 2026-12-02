import { afterEach, describe, test } from 'node:test';
import { assert, startServer, registerUser, Pool } from './_integration-helpers';
import type { TestServer } from './_boot-server';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

describe('Integration — Notifications', { concurrency: 1 }, () => {
  test('notification endpoints: tokens, preferences, read status, and history', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'alice');

    // Register a device token
    const regRes = await server.request
      .post('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({ token: 'fcm-test-token-abc123456789', platform: 'android' })
      .expect(200);
    assert.ok(regRes.body.data);
    assert.equal(regRes.body.data.success, true);

    // Duplicate token registration should be idempotent
    const dupRes = await server.request
      .post('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({ token: 'fcm-test-token-abc123456789', platform: 'android' })
      .expect(200);
    assert.equal(dupRes.body.data.success, true);

    // Get unread count (should be 0 for new user)
    const unreadRes = await server.request
      .get('/api/v1/notifications/unread')
      .set('x-user-token', alice.token)
      .expect(200);
    assert.ok(unreadRes.body.data);
    assert.equal(unreadRes.body.data.total, 0);
    assert.ok(Array.isArray(unreadRes.body.data.byFestival));

    // Mark as read (should succeed even with 0 unread)
    const readRes = await server.request
      .post('/api/v1/notifications/read')
      .set('x-user-token', alice.token)
      .send({ festivalId: 'fest-1' })
      .expect(200);
    assert.equal(readRes.body.data.badgeCount, 0);

    // Get preferences (null for new user → should return defaults or null)
    const prefsRes = await server.request
      .get('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .expect(200);
    assert.ok(prefsRes.body.data !== undefined);

    // Update preferences
    const updatePrefsRes = await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({ crewUpdates: false, setReminders: true, dndStart: '22:00', dndEnd: '08:00' })
      .expect(200);
    assert.ok(updatePrefsRes.body.data);

    // Verify updated preferences persist
    const prefsRes2 = await server.request
      .get('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .expect(200);
    assert.equal(prefsRes2.body.data.crewUpdates, 0);
    assert.equal(prefsRes2.body.data.setReminders, 1);
    assert.equal(prefsRes2.body.data.dndStart, '22:00');
    assert.equal(prefsRes2.body.data.dndEnd, '08:00');

    // Get history (empty for new user)
    const histRes = await server.request
      .get('/api/v1/notifications/history')
      .set('x-user-token', alice.token)
      .expect(200);
    assert.ok(histRes.body.data !== undefined);

    // Unregister device token
    const unreg = await server.request
      .delete('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({ token: 'fcm-test-token-abc123456789' })
      .expect(200);
    assert.equal(unreg.body.data.success, true);

    // Unregister already-deleted token should handle gracefully
    const unregAgain = await server.request
      .delete('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({ token: 'fcm-test-token-abc123456789' });
    // May return 200 or 404 — both are acceptable
    assert.ok([200, 404].includes(unregAgain.status));
  });

  test('notification endpoints reject unauthenticated requests', async () => {
    const server = await startServer();
    servers.push(server);

    // All notification endpoints should require auth
    await server.request.get('/api/v1/notifications/unread').expect(401);
    await server.request.get('/api/v1/notifications/prefs').expect(401);
    await server.request.get('/api/v1/notifications/history').expect(401);
    await server.request.post('/api/v1/notifications/token').send({ token: 'x' }).expect(401);
    await server.request.post('/api/v1/notifications/read').send({}).expect(401);
    await server.request.put('/api/v1/notifications/prefs').send({}).expect(401);
  });

  test('notification preferences validation rejects invalid input', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'alice');

    // Invalid DND time format should return 400
    const badDnd = await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({ dndStart: 'not-a-time', dndEnd: '08:00' });
    assert.equal(badDnd.status, 400);

    // Valid DND time format should succeed
    const goodDnd = await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({ dndStart: '22:00', dndEnd: '08:00' })
      .expect(200);
    assert.ok(goodDnd.body.data);

    // dndTimeZone round-trips; an unknown zone is rejected
    const zoned = await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({ dndTimeZone: 'America/Los_Angeles' })
      .expect(200);
    assert.equal(zoned.body.data.dndTimeZone, 'America/Los_Angeles');
    const badZone = await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({ dndTimeZone: 'Mars/Base' });
    assert.equal(badZone.status, 400);

    // Empty token registration should fail
    const emptyToken = await server.request
      .post('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({ token: '', platform: 'web' })
      .expect(400);
    assert.ok(emptyToken.body.error);

    // Token too short (< 20 chars) should fail
    const shortToken = await server.request
      .post('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({ token: 'short', platform: 'web' })
      .expect(400);
    assert.ok(shortToken.body.error);

    // Invalid platform should fail
    const badPlatform = await server.request
      .post('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({ token: 'fcm-test-token-abc123456789', platform: 'invalid' })
      .expect(400);
    assert.ok(badPlatform.body.error);

    // Updating prefs with no valid fields should fail
    const noFields = await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({ unknownField: true });
    assert.equal(noFields.status, 400);
  });

  test('GET /prefs returns persisted toggle + DND fields after PUT', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'alice');

    // PUT a mix of toggles (on + off) plus DND/quiet-hours time strings.
    const putRes = await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({
        crewUpdates: false,
        setReminders: true,
        scheduleChanges: false,
        dndStart: '23:30',
        dndEnd: '07:15',
      })
      .expect(200);
    assert.ok(putRes.body.data);

    // GET them back.
    const getRes = await server.request.get('/api/v1/notifications/prefs').set('x-user-token', alice.token).expect(200);
    const prefs = getRes.body.data;
    assert.ok(prefs);

    // Toggle fields are persisted as 0/1 integers (notification_preferences
    // columns are INTEGER; neither the store nor the route coerces to JS
    // booleans). This is the real read-back contract.
    assert.equal(prefs.crewUpdates, 0);
    assert.equal(prefs.setReminders, 1);
    assert.equal(prefs.scheduleChanges, 0);
    assert.equal(typeof prefs.crewUpdates, 'number');
    assert.equal(typeof prefs.setReminders, 'number');
    assert.equal(typeof prefs.scheduleChanges, 'number');

    // DND / quiet-hours times are preserved verbatim as HH:MM strings.
    assert.equal(prefs.dndStart, '23:30');
    assert.equal(prefs.dndEnd, '07:15');
    assert.equal(typeof prefs.dndStart, 'string');
    assert.equal(typeof prefs.dndEnd, 'string');
  });

  test('notification token registration enforces rate limits', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'alice');

    // Register 5 tokens (the rate limit)
    for (let i = 0; i < 5; i++) {
      await server.request
        .post('/api/v1/notifications/token')
        .set('x-user-token', alice.token)
        .send({ token: `fcm-test-token-${i}123456789`, platform: 'android' })
        .expect(200);
    }

    // 6th token should hit rate limit (429)
    const rateLimitRes = await server.request
      .post('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({ token: 'fcm-test-token-5123456789', platform: 'android' });
    assert.equal(rateLimitRes.status, 429);
  });

  test('crew type toggles and must-see lead time round-trip; bad values are rejected', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'alice');

    const before = await server.request.get('/api/v1/notifications/prefs').set('x-user-token', alice.token).expect(200);
    assert.equal(before.body.data.crewPolls, 1);
    assert.equal(before.body.data.mustSeeReminderMinutes, null);

    await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({ crewPolls: false, mustSeeReminderMinutes: 15 })
      .expect(200);
    const after = await server.request.get('/api/v1/notifications/prefs').set('x-user-token', alice.token).expect(200);
    assert.equal(after.body.data.crewPolls, 0);
    assert.equal(after.body.data.crewMeetingPoints, 1);
    assert.equal(after.body.data.crewMoney, 1);
    assert.equal(after.body.data.crewRides, 1);
    assert.equal(after.body.data.mustSeeReminderMinutes, 15);

    const badLead = await server.request
      .put('/api/v1/notifications/prefs')
      .set('x-user-token', alice.token)
      .send({ mustSeeReminderMinutes: 20 });
    assert.equal(badLead.status, 400);

    const evil = await server.request
      .post('/api/v1/notifications/token')
      .set('x-user-token', alice.token)
      .send({
        token: JSON.stringify({
          endpoint: 'https://evil.example/push/1',
          keys: {
            p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
            auth: 'BTBZMqHH6r4Tts7J_aSIgg',
          },
        }),
        platform: 'web',
      });
    assert.equal(evil.status, 400);
  });

  test('batched fan-out reads: getMany defaults and NULL-to-1, unreadTotals sums festivals, listByUsers', async () => {
    const server = await startServer();
    servers.push(server);
    const { stores } = server.planner.state;
    const alice = (await registerUser(server, 'alice')).user.id;
    const bob = (await registerUser(server, 'bob')).user.id;
    const carol = (await registerUser(server, 'carol')).user.id;

    const pool = new Pool({ connectionString: server.databaseUrl, statement_timeout: 5000 });
    try {
      // A pre-048 style row: the newer columns are NULL, not their DEFAULT 1.
      await pool.query(
        'INSERT INTO notification_preferences (user_id, crew_updates, lineup_drops, crew_polls) VALUES ($1, 0, NULL, NULL)',
        [bob],
      );
      await pool.query("INSERT INTO festivals (id, name, location) VALUES ('fest-2', 'Second Fest', 'Elsewhere')");
    } finally {
      await pool.end();
    }

    const prefs = await stores.notificationPrefs.getMany([alice, bob, bob]);
    assert.deepEqual(prefs.get(alice), await stores.notificationPrefs.get(alice));
    assert.equal(prefs.get(alice).crewUpdates, 1);
    assert.deepEqual(prefs.get(bob), await stores.notificationPrefs.get(bob));
    assert.equal(prefs.get(bob).crewUpdates, 0);
    assert.equal(prefs.get(bob).lineupDrops, 1);
    assert.equal(prefs.get(bob).crewPolls, 1);
    assert.equal((await stores.notificationPrefs.getMany([])).size, 0);

    await stores.notificationCounts.increment(alice, 'fest-1', 'updates');
    await stores.notificationCounts.increment(alice, 'fest-1', 'updates');
    await stores.notificationCounts.increment(alice, 'fest-2', 'updates');
    const totals = await stores.notificationCounts.unreadTotals([alice, carol]);
    assert.equal(totals.get(alice), 3);
    assert.equal(totals.has(carol), false);

    await stores.deviceTokens.register({ id: 'dt-1', userId: alice, token: 'a'.repeat(40), platform: 'android', deviceName: 'Pixel' });
    await stores.deviceTokens.register({ id: 'dt-2', userId: carol, token: 'c'.repeat(40), platform: 'ios' });
    const tokens = await stores.deviceTokens.listByUsers([alice, bob, carol]);
    assert.deepEqual(tokens.map((t: any) => t.userId).sort(), [alice, carol].sort());
    const aliceToken = tokens.find((t: any) => t.userId === alice);
    assert.deepEqual(Object.keys(aliceToken).sort(), Object.keys((await stores.deviceTokens.listByUser(alice))[0]).sort());
    assert.equal(aliceToken.deviceName, 'Pixel');
  });
});
