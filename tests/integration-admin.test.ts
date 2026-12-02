import type { TestServer } from './_boot-server';
import { afterEach, describe, test } from 'node:test';
import {
  assert,
  DEFAULT_PASSWORD,
  startServer,
  registerUser,
  loginUser,
  joinFestivalProfile,
  loginAdmin,
  Pool,
  connectSocket,
  waitForEvent,
} from './_integration-helpers';

const servers: TestServer[] = [];

// Gated admin actions need a fresh password confirmation (T4 re-auth window).
async function reauth(server: TestServer, token: string) {
  await server.request
    .post('/api/v1/auth/reauth')
    .set('x-user-token', token)
    .send({ password: 'test-admin-password' })
    .expect(200);
}

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

describe('Integration — Admin', { concurrency: 1 }, () => {
  test('locks down admin user management without exposing passwords', async () => {
    const server = await startServer();
    servers.push(server);

    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, bob.token);

    await server.request
      .get('/api/v1/admin/users')
      .expect(401);

    await server.request
      .put(`/api/v1/admin/users/${bob.user.id}/reset-password`)
      .send({ newPassword: 'resetpass789' })
      .expect(401);

    await server.request
      .delete(`/api/v1/admin/users/${bob.user.id}`)
      .expect(401);

    const adminToken = await loginAdmin(server);
    const usersResponse = await server.request
      .get('/api/v1/admin/users')
      .set('x-user-token', adminToken)
      .expect(200);

    assert.ok(usersResponse.body.data.length >= 1, 'Should have at least 1 user');
    const bobEntry = usersResponse.body.data.find((u: any) => u.username === 'bob');
    assert.ok(bobEntry, 'bob should appear in user list');
    assert.ok(!('password' in bobEntry));
    assert.equal(bobEntry.profileCount, 1);

    // Both gated actions are refused until the admin confirms the password.
    // One re-auth opens a 15-minute window for the session, so check before it.
    const refusedReset = await server.request
      .put(`/api/v1/admin/users/${bob.user.id}/reset-password`)
      .set('x-user-token', adminToken)
      .send({ newPassword: 'resetpass789' })
      .expect(403);
    assert.equal(refusedReset.body.error.code, 'REAUTH_REQUIRED');
    const refusedDelete = await server.request
      .delete(`/api/v1/admin/users/${bob.user.id}`)
      .set('x-user-token', adminToken)
      .expect(403);
    assert.equal(refusedDelete.body.error.code, 'REAUTH_REQUIRED');

    await reauth(server, adminToken);
    await server.request
      .put(`/api/v1/admin/users/${bob.user.id}/reset-password`)
      .set('x-user-token', adminToken)
      .send({ newPassword: 'resetpass789' })
      .expect(200);

    await server.request
      .post('/api/v1/auth/login')
      .send({ username: 'bob', password: DEFAULT_PASSWORD })
      .expect(401);

    await loginUser(server, 'bob', 'resetpass789');

    await server.request
      .delete(`/api/v1/admin/users/${bob.user.id}`)
      .set('x-user-token', adminToken)
      .expect(200);

    await server.request
      .post('/api/v1/auth/login')
      .send({ username: 'bob', password: 'resetpass789' })
      .expect(401);
  });

  test('limits public health output and keeps detailed health admin-only', async () => {
    const server = await startServer();
    servers.push(server);

    const publicHealth = await server.request
      .get('/api/health')
      .expect(200);
    assert.equal(publicHealth.body.data.status, 'ok');
    assert.equal(typeof publicHealth.body.data.uptime, 'number');

    await server.request
      .get('/api/admin/health')
      .expect(401);

    const adminToken = await loginAdmin(server);
    const detailedHealth = await server.request
      .get('/api/admin/health')
      .set('x-user-token', adminToken)
      .expect(200);

    assert.equal(detailedHealth.body.data.status, 'ok');
    assert.equal(typeof detailedHealth.body.data.uptime, 'number');
    assert.equal(typeof detailedHealth.body.data.connections, 'number');
    assert.equal(typeof detailedHealth.body.data.users, 'number');
    assert.match(detailedHealth.body.data.timestamp, /\d{4}-\d{2}-\d{2}T/);
  });

  test('covers admin festival CRUD and realtime festival events', async () => {
    const server = await startServer();
    servers.push(server);

    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');

    const adminToken = await loginAdmin(server);

    await server.request
      .post('/api/v1/festivals')
      .set('x-user-token', adminToken)
      .send({
        id: 'fest-2',
        name: 'Second Fest',
        location: 'Another Field',
        timeZone: 'America/New_York',
        stages: [{ id: 'alt', name: 'Alt', color: '#4488ff' }],
        days: [{ label: 'Sunday', date: '2026-06-07', sets: [{ id: 'set-z', artist: 'Zeta', stageId: 'alt', startTime: '15:00', endTime: '16:00' }] }],
      })
      .expect(201);

    // A new festival is a draft; festival:created goes out when it is published.
    const createdEvent = waitForEvent(socket, 'festival:created', (payload) => payload.id === 'fest-2');
    await server.request
      .post('/api/v1/festivals/fest-2/publish')
      .set('x-user-token', adminToken)
      .expect(200);

    const createdPayload: any = await createdEvent;
    assert.equal(createdPayload.name, 'Second Fest');

    const updatedEvent = waitForEvent(socket, 'festival:updated', (payload) => payload.id === 'fest-2');
    await server.request
      .put('/api/v1/festivals/fest-2')
      .set('x-user-token', adminToken)
      .send({
        id: 'fest-2',
        name: 'Second Fest Updated',
        location: 'Another Field',
        stages: [{ id: 'alt', name: 'Alt', color: '#4488ff' }],
        days: [{ label: 'Sunday', date: '2026-06-07', sets: [{ id: 'set-z', artist: 'Zeta', stageId: 'alt', startTime: '16:00', endTime: '17:00' }] }],
      })
      .expect(200);
    await updatedEvent;

    const deletedEvent = waitForEvent(socket, 'festival:deleted', (payload) => payload.id === 'fest-2');
    await reauth(server, adminToken);
    await server.request
      .delete('/api/v1/festivals/fest-2')
      .set('x-user-token', adminToken)
      .expect(200);
    await deletedEvent;

    socket.close();
  });

  test('broadcasts profile removal when an admin deletes a user', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token);
    const bobProfile = await joinFestivalProfile(server, bob.token);
    const adminToken = await loginAdmin(server);

    // Presence is crew-scoped, so Alice sees Bob only as a crew mate.
    const pair = (
      await server.request.post('/api/v1/crews').set('x-user-token', alice.token).send({ name: 'Pair', festivalId: 'fest-1' }).expect(201)
    ).body.data;
    await server.request.post('/api/v1/crews/join').set('x-user-token', bob.token).send({ inviteCode: pair.inviteCode }).expect(200);

    const aliceSocket = connectSocket(server.baseUrl);
    const bobSocket = connectSocket(server.baseUrl);
    await Promise.all([waitForEvent(aliceSocket, 'connect'), waitForEvent(bobSocket, 'connect')]);

    aliceSocket.emit('join:festival', 'fest-1', { userToken: alice.token });
    bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token });
    await waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 2);

    const deletedProfileEvent = waitForEvent(aliceSocket, 'profile:deleted', (payload) => payload.profileId === bobProfile.id);
    const bobDisconnected = waitForEvent(bobSocket, 'disconnect', () => true);
    const alicePresence = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 1);

    await server.request
      .delete(`/api/v1/admin/users/${bob.user.id}`)
      .set('x-user-token', adminToken)
      .expect(403);
    await reauth(server, adminToken);
    await server.request
      .delete(`/api/v1/admin/users/${bob.user.id}`)
      .set('x-user-token', adminToken)
      .expect(200);

    await deletedProfileEvent;
    await bobDisconnected;
    await alicePresence;

    const profileList = await server.request
      .get('/api/v1/profiles/fest-1')
      .set('x-user-token', alice.token)
      .expect(200);
    assert.equal(profileList.body.data.some((profile: any) => profile.id === bobProfile.id), false);

    aliceSocket.close();
    bobSocket.close();
  });

  test('force-logout ends the session, revokes refresh tokens and disconnects the live socket', async () => {
    const server = await startServer();
    servers.push(server);

    const bob = await registerUser(server, 'bob');
    // Only a socket that joined a festival room carries the user id that force-logout disconnects.
    await joinFestivalProfile(server, bob.token);
    const adminToken = await loginAdmin(server);
    const bobSocket = connectSocket(server.baseUrl);
    await waitForEvent(bobSocket, 'connect');
    const joined: any = await new Promise((resolve) =>
      bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token }, resolve),
    );
    assert.equal(joined.ok, true, JSON.stringify(joined));
    const bobDisconnected = waitForEvent(bobSocket, 'disconnect', () => true);

    await reauth(server, adminToken);
    const res = await server.request
      .post('/api/v1/admin/bulk/deactivate')
      .set('x-user-token', adminToken)
      .send({ userIds: [bob.user.id] })
      .expect(200);
    assert.equal(res.body.data.results[0].status, 'logged_out');

    await bobDisconnected;
    await server.request.get('/api/v1/auth/me').set('x-user-token', bob.token).expect(401);
    await server.request.post('/api/v1/auth/refresh-token').send({ refreshToken: bob.refreshToken }).expect(401);
    bobSocket.close();
  });

  test('bulk archive hides internal error text when softDelete throws', async () => {
    const server = await startServer();
    servers.push(server);
    const adminToken = await loginAdmin(server);
    await reauth(server, adminToken);

    // A trigger makes the softDelete UPDATE throw a distinctive internal message.
    const internalText = 'internal-trigger-secret-7f3a';
    const pool = new Pool({ connectionString: server.databaseUrl });
    await pool.query(`
      CREATE OR REPLACE FUNCTION test_block_festival_update() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION '${internalText}'; END; $$ LANGUAGE plpgsql`);
    await pool.query('CREATE TRIGGER test_block_festival_update BEFORE UPDATE ON festivals FOR EACH ROW EXECUTE FUNCTION test_block_festival_update()');
    try {
      const res = await server.request
        .post('/api/v1/admin/bulk/archive-festivals')
        .set('x-user-token', adminToken)
        .send({ festivalIds: ['fest-1'] })
        .expect(200);

      const [result] = res.body.data.results;
      assert.equal(result.status, 'error');
      assert.equal(result.message, 'Archive failed');
      assert.ok(!JSON.stringify(res.body).includes(internalText), JSON.stringify(res.body));
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS test_block_festival_update ON festivals');
      await pool.query('DROP FUNCTION IF EXISTS test_block_festival_update()');
      await pool.end();
    }
  });
});
