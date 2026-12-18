import { afterEach, describe, test } from 'node:test';
import {
  assert,
  startServer,
  registerUser,
  joinFestivalProfile,
  connectSocket,
  waitForEvent,
} from './_integration-helpers';
import type { TestServer } from './_boot-server';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

describe('Integration — presence deltas', { concurrency: 1 }, () => {
  test('delta clients get a snapshot at join, then deltas; legacy clients keep snapshots', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);
    const crew = (
      await server.request.post('/api/v1/crews').set('x-user-token', alice.token).send({ name: 'Pair', festivalId: 'fest-1' }).expect(201)
    ).body.data;
    await server.request.post('/api/v1/crews/join').set('x-user-token', bob.token).send({ inviteCode: crew.inviteCode }).expect(200);

    const aliceDelta = connectSocket(server.baseUrl);
    const aliceLegacy = connectSocket(server.baseUrl);
    const bobSocket = connectSocket(server.baseUrl);
    await Promise.all([aliceDelta, aliceLegacy, bobSocket].map((s) => waitForEvent(s, 'connect')));
    const deltas: any[] = [];
    aliceDelta.on('presence:delta', (p: any) => deltas.push(p));
    const legacyDeltas: any[] = [];
    aliceLegacy.on('presence:delta', (p: any) => legacyDeltas.push(p));

    const snapshot = waitForEvent(aliceDelta, 'presence:update', (p) => p.online.length === 1);
    aliceDelta.emit('join:festival', 'fest-1', { userToken: alice.token, presenceDelta: true });
    await snapshot;
    aliceLegacy.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(aliceLegacy, 'presence:update', () => true);

    const bobJoined = waitForEvent(aliceDelta, 'presence:delta', (p) => p.online.length === 1);
    const legacyBobJoined = waitForEvent(aliceLegacy, 'presence:update', (p) => p.online.length === 2);
    bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token });
    const joinDelta: any = await bobJoined;
    assert.equal(joinDelta.festivalId, 'fest-1');
    assert.equal(joinDelta.online[0].username, 'bob');
    assert.deepEqual(joinDelta.offline, []);
    await legacyBobJoined;

    const bobLeft = waitForEvent(aliceDelta, 'presence:delta', (p) => p.offline.length === 1);
    const legacyBobLeft = waitForEvent(aliceLegacy, 'presence:update', (p) => p.online.length === 1);
    bobSocket.close();
    const leaveDelta: any = await bobLeft;
    assert.deepEqual(leaveDelta.offline, [bob.user.id]);
    assert.deepEqual(leaveDelta.online, []);
    await legacyBobLeft;

    // Two changes, two deltas; the legacy device never receives a delta.
    assert.equal(deltas.length, 2);
    assert.equal(legacyDeltas.length, 0);
    aliceDelta.close();
    aliceLegacy.close();
  });

  test('a socket that rejoins without presenceDelta leaves the delta room', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);
    const crew = (
      await server.request.post('/api/v1/crews').set('x-user-token', alice.token).send({ name: 'Pair', festivalId: 'fest-1' }).expect(201)
    ).body.data;
    await server.request.post('/api/v1/crews/join').set('x-user-token', bob.token).send({ inviteCode: crew.inviteCode }).expect(200);

    const aliceSocket = connectSocket(server.baseUrl);
    const bobSocket = connectSocket(server.baseUrl);
    await Promise.all([aliceSocket, bobSocket].map((s) => waitForEvent(s, 'connect')));
    const deltas: any[] = [];
    aliceSocket.on('presence:delta', (p: any) => deltas.push(p));

    aliceSocket.emit('join:festival', 'fest-1', { userToken: alice.token, presenceDelta: true });
    await waitForEvent(aliceSocket, 'presence:update', () => true);
    aliceSocket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(aliceSocket, 'presence:update', () => true);

    const snapshot = waitForEvent(aliceSocket, 'presence:update', (p) => p.online.length === 2);
    bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token });
    await snapshot;
    assert.equal(deltas.length, 0);
    aliceSocket.close();
    bobSocket.close();
  });
});
