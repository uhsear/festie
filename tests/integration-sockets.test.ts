import { afterEach, describe, test } from 'node:test';
import {
  assert,
  DEFAULT_PASSWORD,
  startServer,
  registerUser,
  loginUser,
  joinFestivalProfile,
  loginAdmin,
  uploadAvatar,
  connectSocket,
  waitForEvent,
  Pool,
  markTrustedMutation,
  setCookies,
} from './_integration-helpers';
import type { TestServer } from './_boot-server';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

describe('Integration — Sockets', { concurrency: 1 }, () => {
  test('joins realtime rooms through the browser session cookie path', async () => {
    const server = await startServer();
    servers.push(server);

    const registration = await markTrustedMutation(server.request
      .post('/api/v1/auth/register'))
      .send({ username: 'socket-cookie-user', password: DEFAULT_PASSWORD, confirmPassword: DEFAULT_PASSWORD, dateOfBirth: '1995-01-01', tosAccepted: true, email: `${'socket-cookie-user'}@example.com` })
      .expect(201);

    await server.request
      .post('/api/v1/profiles')
      .set('x-user-token', registration.body.data.token)
      .send({ festivalId: 'fest-1' })
      .expect(200);

    const cookieHeader = setCookies(registration)
      .map((value: string) => value.split(';')[0])
      .join('; ');

    const socket = connectSocket(server.baseUrl, {
      extraHeaders: {
        Cookie: cookieHeader,
      },
    });
    await waitForEvent(socket, 'connect');

    const presence = waitForEvent(socket, 'presence:update', (payload) => payload.online.length === 1);
    socket.emit('join:festival', 'fest-1', {});
    await presence;

    socket.close();
  });

  test('disconnects sockets immediately when a session is evicted or logged out', async () => {
    const server = await startServer({ USER_SESSION_MAX: 1 });
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);

    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    const presence = waitForEvent(socket, 'presence:update', (payload) => payload.online.length === 1);
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await presence;

    const evictedDisconnect = waitForEvent(socket, 'disconnect', () => true);
    const nextLogin = await loginUser(server, 'alice');
    await evictedDisconnect;

    await server.request
      .post('/api/v1/auth/verify')
      .set('x-user-token', alice.token)
      .expect(401);

    const logoutSocket = connectSocket(server.baseUrl);
    await waitForEvent(logoutSocket, 'connect');
    logoutSocket.emit('join:festival', 'fest-1', { userToken: nextLogin.token });
    await waitForEvent(logoutSocket, 'presence:update', (payload) => payload.online.length === 1);

    const logoutDisconnect = waitForEvent(logoutSocket, 'disconnect', () => true);
    await server.request
      .post('/api/v1/auth/logout')
      .set('x-user-token', nextLogin.token)
      .expect(200);
    await logoutDisconnect;
  });

  test('revoking all other sessions disconnects their sockets', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const other = await loginUser(server, 'alice');

    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket, 'presence:update', (payload) => payload.online.length === 1);

    const disconnected = waitForEvent(socket, 'disconnect', () => true);
    await server.request
      .delete('/api/v1/auth/sessions')
      .set('x-user-token', other.token)
      .expect(200);
    await disconnected;
  });

  test('rate limits noisy realtime join events', async () => {
    const server = await startServer({ SOCKET_JOIN_RATE_LIMIT: 2, SOCKET_EVENT_WINDOW: 10_000 });
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');

    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket, 'presence:update', (payload) => payload.online.length === 1);

    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    const joinRateLimit = waitForEvent(socket, 'error', (payload) => payload.message === 'Realtime rate limit exceeded');
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await joinRateLimit;

    socket.close();
  });

  test('rejects a festival join with WS_ROOM_FULL at the room capacity and accepts below it', async () => {
    const server = await startServer({ ROOM_CAPACITY_LIMIT: 1 });
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, bob.token);

    const first = connectSocket(server.baseUrl);
    await waitForEvent(first, 'connect');
    const joined = await new Promise<any>((resolve) => first.emit('join:festival', 'fest-1', { userToken: alice.token }, resolve));
    assert.equal(joined.ok, true);

    const second = connectSocket(server.baseUrl);
    await waitForEvent(second, 'connect');
    const rejected = await new Promise<any>((resolve) => second.emit('join:festival', 'fest-1', { userToken: bob.token }, resolve));
    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, 'WS_ROOM_FULL');

    first.close();
    second.close();
  });

  test('rate limits websocket connection attempts per IP', async () => {
    const server = await startServer({ SOCKET_CONNECT_RATE_LIMIT: 2, SOCKET_CONNECT_WINDOW: 10_000 });
    servers.push(server);

    const first = connectSocket(server.baseUrl);
    const second = connectSocket(server.baseUrl);

    await Promise.all([waitForEvent(first, 'connect'), waitForEvent(second, 'connect')]);
    const third = connectSocket(server.baseUrl);
    const connectError: any = await waitForEvent(third, 'connect_error', (error: any) => String(error?.message || error) === 'websocket error');
    assert.equal(String(connectError.message || connectError), 'websocket error');
    assert.equal(server.planner.state.socketConnectRateLimits.get('127.0.0.1')?.count, 3);

    first.close();
    second.close();
    third.close();
  });

  test('evicts joined festival sockets when an admin deletes the festival', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const adminToken = await loginAdmin(server);

    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket, 'presence:update', (payload) => payload.online.length === 1);

    const revoked = waitForEvent(socket, 'festival:access-revoked', (payload) => payload.festivalId === 'fest-1');
    const deleted = waitForEvent(socket, 'festival:deleted', (payload) => payload.id === 'fest-1');

    // Festival delete is a gated admin action (T4 re-auth window).
    await server.request
      .post('/api/v1/auth/reauth')
      .set('x-user-token', adminToken)
      .send({ password: 'test-admin-password' })
      .expect(200);
    await server.request
      .delete('/api/v1/festivals/fest-1?hard=true')
      .set('x-user-token', adminToken)
      .expect(200);

    await revoked;
    await deleted;

    socket.close();
  });

  test('covers presence, crew join and picks, admin eviction, and profile events', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    const adminToken = await loginAdmin(server);
    const avatar = await uploadAvatar(server, alice.token);

    const aliceProfile = await joinFestivalProfile(server, alice.token);

    const aliceSocket = connectSocket(server.baseUrl);
    const bobSocket = connectSocket(server.baseUrl);

    await Promise.all([waitForEvent(aliceSocket, 'connect'), waitForEvent(bobSocket, 'connect')]);

    const presenceForAlice = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 1);
    aliceSocket.emit('join:festival', 'fest-1', { userToken: alice.token });
    const alicePresence: any = await presenceForAlice;
    assert.equal(alicePresence.online[0].avatarUrl, avatar.user.avatarUrl);

    // Bob is a stranger to Alice: she must hear nothing about his profile or presence.
    const leaked: string[] = [];
    aliceSocket.on('profile:created', () => leaked.push('profile:created'));
    aliceSocket.on('profile:identity', () => leaked.push('profile:identity'));
    aliceSocket.on('presence:update', (payload: any) => {
      if (payload.online.length !== 1) leaked.push('presence:update');
    });
    const bobOwnPresence = waitForEvent(bobSocket, 'presence:update', (payload) => payload.online.length === 1);
    const bobProfile = await joinFestivalProfile(server, bob.token);
    bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token });
    await bobOwnPresence;
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.deepEqual(leaked, []);

    // Picks reach only crew mates, through the crew room.
    const crew = (
      await server.request
        .post('/api/v1/crews')
        .set('x-user-token', alice.token)
        .send({ name: 'Alpha', festivalId: 'fest-1' })
        .expect(201)
    ).body.data;
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode: crew.inviteCode })
      .expect(200);
    // Joining the crew makes Bob visible to Alice, and Alice to Bob.
    const presenceForBoth = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 2);
    const joinedCrew: any = await new Promise((resolve) =>
      bobSocket.emit('join:crew', { _v: 1, crewId: crew.id }, resolve),
    );
    assert.equal(joinedCrew.ok, true);

    await presenceForBoth;

    const presenceAfterLeave = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 1);
    bobSocket.emit('leave:festival');
    await presenceAfterLeave;

    const presenceAfterRejoin = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 2);
    bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token });
    await presenceAfterRejoin;
    const rejoinedCrew: any = await new Promise((resolve) =>
      bobSocket.emit('join:crew', { _v: 1, crewId: crew.id }, resolve),
    );
    assert.equal(rejoinedCrew.ok, true);

    const updatedProfile = waitForEvent(bobSocket, 'profile:updated', (payload) => payload.profileId === aliceProfile.id);
    await server.request
      .put(`/api/v1/profiles/${aliceProfile.id}`)
      .set('x-user-token', alice.token)
      .send({ picks: { 'set-a': 'must' }, notes: { 'set-a': 'Alice private note' } })
      .expect(200);
    const updatedPayload: any = await updatedProfile;
    assert.deepEqual(updatedPayload.picks, { 'set-a': 'must' });
    assert.equal(updatedPayload.notes, undefined);

    const bobDisconnected = waitForEvent(bobSocket, 'disconnect', () => true);
    const presenceAfterRevoke = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 1);

    await server.request
      .post('/api/v1/auth/reauth')
      .set('x-user-token', adminToken)
      .send({ password: 'test-admin-password' })
      .expect(200);
    await server.request
      .put(`/api/v1/admin/users/${bob.user.id}/reset-password`)
      .set('x-user-token', adminToken)
      .send({ newPassword: 'bobreset789' })
      .expect(200);

    await bobDisconnected;
    await presenceAfterRevoke;

    const deletedProfileEvent = waitForEvent(aliceSocket, 'profile:deleted', (payload) => payload.profileId === bobProfile.id);
    await server.request
      .delete(`/api/v1/profiles/${bobProfile.id}`)
      .set('x-user-token', adminToken)
      .expect(200);
    await deletedProfileEvent;

    aliceSocket.close();
    bobSocket.close();
  });

  test('crew leave and owner delete evict sockets from the crew room', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);

    const aliceSocket = connectSocket(server.baseUrl);
    const bobSocket = connectSocket(server.baseUrl);
    await Promise.all([waitForEvent(aliceSocket, 'connect'), waitForEvent(bobSocket, 'connect')]);
    const join = (socket: any, token: string) =>
      new Promise<any>((resolve) => socket.emit('join:festival', 'fest-1', { userToken: token }, resolve));
    await Promise.all([join(aliceSocket, alice.token), join(bobSocket, bob.token)]);

    const crew = (
      await server.request
        .post('/api/v1/crews')
        .set('x-user-token', alice.token)
        .send({ name: 'Alpha', festivalId: 'fest-1' })
        .expect(201)
    ).body.data;
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode: crew.inviteCode })
      .expect(200);
    const joinCrew = (socket: any) =>
      new Promise<any>((resolve) => socket.emit('join:crew', { _v: 1, crewId: crew.id }, resolve));
    assert.equal((await joinCrew(aliceSocket)).ok, true);
    assert.equal((await joinCrew(bobSocket)).ok, true);

    // Member leave: only the leaver's socket is told, and it stops receiving crew room traffic.
    const revoked = waitForEvent(bobSocket, 'crew:access-revoked', (payload) => payload.crewId === crew.id);
    await server.request.delete(`/api/v1/crews/${crew.id}/leave`).set('x-user-token', bob.token).expect(200);
    await revoked;
    const members = await server.planner.io.in(`crew:${crew.id}`).fetchSockets();
    assert.deepEqual(members.map((s: any) => s.data.userId), [alice.user.id]);

    // Owner delete: the remaining socket is told and leaves the room.
    const deleted = waitForEvent(aliceSocket, 'crew:deleted', (payload) => payload.crewId === crew.id);
    await server.request.delete(`/api/v1/crews/${crew.id}`).set('x-user-token', alice.token).expect(200);
    await deleted;
    assert.equal((await server.planner.io.in(`crew:${crew.id}`).fetchSockets()).length, 0);

    aliceSocket.close();
    bobSocket.close();
  });

  test('profile:updated reaches the author other device without a crew, never an outsider', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const carl = await registerUser(server, 'carl');
    const aliceProfile = await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, carl.token);

    const alicePhone = connectSocket(server.baseUrl);
    const aliceLaptop = connectSocket(server.baseUrl);
    const carlSocket = connectSocket(server.baseUrl);
    const sockets = [alicePhone, aliceLaptop, carlSocket];
    await Promise.all(sockets.map((socket) => waitForEvent(socket, 'connect')));
    const join = (socket: any, token: string) =>
      new Promise<any>((resolve) => socket.emit('join:festival', 'fest-1', { userToken: token }, resolve));
    for (const ack of await Promise.all([join(alicePhone, alice.token), join(aliceLaptop, alice.token), join(carlSocket, carl.token)])) {
      assert.equal(ack.ok, true);
    }

    let carlGotPicks = false;
    carlSocket.on('profile:updated', () => {
      carlGotPicks = true;
    });
    const laptopUpdate = waitForEvent(aliceLaptop, 'profile:updated', (payload) => payload.profileId === aliceProfile.id);
    await server.request
      .put(`/api/v1/profiles/${aliceProfile.id}`)
      .set('x-user-token', alice.token)
      .send({ picks: { 'set-a': 'must' } })
      .expect(200);
    const payload: any = await laptopUpdate;
    assert.deepEqual(payload.picks, { 'set-a': 'must' });
    // Same 200ms batch emit; give a straggler time to arrive before asserting absence.
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(carlGotPicks, false);
    assert.equal('notes' in payload, false, 'a pick write says nothing of notes');

    // A changed note travels to the author's devices, sent as a delta or as the full map of an old app build.
    for (const [body, text] of [
      [{ noteDeltas: { 'set-a': 'tent key' } }, 'tent key'],
      [{ notes: { 'set-a': 'old build' } }, 'old build'],
    ] as const) {
      const noteUpdate = waitForEvent(aliceLaptop, 'profile:updated', (p) => p.notes?.['set-a'] === text);
      await server.request.put(`/api/v1/profiles/${aliceProfile.id}`).set('x-user-token', alice.token).send(body).expect(200);
      await noteUpdate;
    }
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(carlGotPicks, false);

    for (const socket of sockets) socket.close();
  });

  test('a device without a festival profile stays connected and hears of the profile another device makes, nothing else', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const carl = await registerUser(server, 'carl');
    const carlProfile = await joinFestivalProfile(server, carl.token);

    const laptop = connectSocket(server.baseUrl);
    await waitForEvent(laptop, 'connect');
    const events: string[] = [];
    laptop.onAny((event: string) => events.push(event));
    const join = (socket = laptop, token = alice.token) =>
      new Promise<any>((resolve) => socket.emit('join:festival', 'fest-1', { userToken: token }, resolve));

    const refused = await join();
    assert.equal(refused.ok, false);
    assert.equal(refused.code, 'NOT_A_MEMBER');

    // Signing out on a shared computer ends its connection, so it leaves the private channel.
    const shared = await loginUser(server, 'alice');
    const sharedComputer = connectSocket(server.baseUrl);
    await waitForEvent(sharedComputer, 'connect');
    assert.equal((await join(sharedComputer, shared.token)).code, 'NOT_A_MEMBER');
    const signedOut = waitForEvent(sharedComputer, 'disconnect', () => true);
    await server.request.post('/api/v1/auth/logout').set('x-user-token', shared.token).expect(200);
    await signedOut;

    // Sent to the whole festival room, so only a member may hear it.
    const adminToken = await loginAdmin(server);
    await server.request.post('/api/v1/auth/reauth').set('x-user-token', adminToken).send({ password: 'test-admin-password' }).expect(200);
    await server.request.delete(`/api/v1/profiles/${carlProfile.id}`).set('x-user-token', adminToken).expect(200);
    // Longer than the 5 s limit for a socket that never signed in.
    await new Promise((r) => setTimeout(r, 5_500));
    assert.equal(laptop.connected, true);
    assert.deepEqual(events, []);

    const created = waitForEvent(laptop, 'profile:created', () => true);
    const profile = await joinFestivalProfile(server, alice.token);
    const payload: any = await created;
    assert.equal(payload.festivalId, 'fest-1');
    assert.equal(payload.profile.id, profile.id);

    const online = waitForEvent(laptop, 'presence:update', (p) => p.online.length === 1);
    assert.equal((await join()).ok, true);
    await online;

    laptop.close();
  });

  test('disconnect cleans up presence and room switching works', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);

    // Presence is crew-scoped, so Alice sees Bob only as a crew mate.
    const crew = (
      await server.request.post('/api/v1/crews').set('x-user-token', alice.token).send({ name: 'Pair', festivalId: 'fest-1' }).expect(201)
    ).body.data;
    await server.request.post('/api/v1/crews/join').set('x-user-token', bob.token).send({ inviteCode: crew.inviteCode }).expect(200);

    const aliceSocket = connectSocket(server.baseUrl);
    const bobSocket = connectSocket(server.baseUrl);
    await Promise.all([waitForEvent(aliceSocket, 'connect'), waitForEvent(bobSocket, 'connect')]);

    aliceSocket.emit('join:festival', 'fest-1', { userToken: alice.token });
    bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token });
    await waitForEvent(aliceSocket, 'presence:update', (p) => p.online.length === 2);

    // Bob disconnects — Alice should see presence drop to 1
    const presenceAfterDisconnect = waitForEvent(aliceSocket, 'presence:update', (p) => p.online.length === 1);
    bobSocket.disconnect();
    await presenceAfterDisconnect;

    aliceSocket.close();
  });

  test('kicking a member removes them from former crew mate presence', async () => {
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
    await Promise.all([waitForEvent(aliceSocket, 'connect'), waitForEvent(bobSocket, 'connect')]);
    aliceSocket.emit('join:festival', 'fest-1', { userToken: alice.token });
    bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token });
    await waitForEvent(aliceSocket, 'presence:update', (p) => p.online.length === 2);

    const aliceAfterKick = waitForEvent(aliceSocket, 'presence:update', (p) => p.online.length === 1);
    const bobAfterKick = waitForEvent(bobSocket, 'presence:update', (p) => p.online.length === 1);
    await server.request
      .delete(`/api/v1/crews/${crew.id}/members/${bob.user.id}`)
      .set('x-user-token', alice.token)
      .expect(200);
    await Promise.all([aliceAfterKick, bobAfterKick]);

    aliceSocket.close();
    bobSocket.close();
  });

  test('join:crew — user joins a crew room and receives ack', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);

    // Create a crew via HTTP API
    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .set('x-festie-request', '1')
      .send({ name: 'Socket Test Crew', festivalId: 'fest-1' })
      .expect(201);
    const crewId = crewRes.body.data.id;

    // Connect and first join the festival (required for session state)
    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket, 'presence:update', (p) => p.online.length === 1);

    // Now join the crew room
    const ack: any = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('join:crew ack timeout')), 4000);
      socket.emit('join:crew', { crewId }, (response: any) => {
        clearTimeout(timeout);
        resolve(response);
      });
    });
    assert.equal(ack.ok, true);
    assert.equal(ack.crewId, crewId);

    socket.close();
  });

  test('meeting-point events carry both crew_id and crewId on the wire', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const crewId = (
      await server.request
        .post('/api/v1/crews')
        .set('x-user-token', alice.token)
        .set('x-festie-request', '1')
        .send({ name: 'Wire Crew', festivalId: 'fest-1' })
        .expect(201)
    ).body.data.id;

    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket, 'presence:update', (p) => p.online.length === 1);
    const ack: any = await new Promise((resolve) => socket.emit('join:crew', { crewId }, resolve));
    assert.equal(ack.ok, true);

    const created = waitForEvent(socket, 'crew:meeting-point-created');
    const point = (
      await server.request
        .post(`/api/v1/crews/${crewId}/meeting-points`)
        .set('x-user-token', alice.token)
        .set('x-festie-request', '1')
        .send({ label: 'Gate A', location: 'By the gate' })
        .expect(201)
    ).body.data.meetingPoint;
    const createdPayload: any = await created;
    assert.equal(createdPayload.crew_id, crewId);
    assert.equal(createdPayload.crewId, crewId);

    const updated = waitForEvent(socket, 'crew:meeting-point-updated');
    await server.request
      .put(`/api/v1/crews/${crewId}/meeting-points/${point.id}`)
      .set('x-user-token', alice.token)
      .set('x-festie-request', '1')
      .send({ label: 'Gate B' })
      .expect(200);
    const updatedPayload: any = await updated;
    assert.equal(updatedPayload.crew_id, crewId);
    assert.equal(updatedPayload.crewId, crewId);

    socket.close();
  });

  test('poll and status events carry crewId on the wire', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const crewId = (
      await server.request
        .post('/api/v1/crews')
        .set('x-user-token', alice.token)
        .set('x-festie-request', '1')
        .send({ name: 'Poll Wire Crew', festivalId: 'fest-1' })
        .expect(201)
    ).body.data.id;

    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket, 'presence:update', (p) => p.online.length === 1);
    const ack: any = await new Promise((resolve) => socket.emit('join:crew', { crewId }, resolve));
    assert.equal(ack.ok, true);

    const created = waitForEvent(socket, 'crew:poll-created');
    const pollId = (
      await server.request
        .post(`/api/v1/crews/${crewId}/polls`)
        .set('x-user-token', alice.token)
        .set('x-festie-request', '1')
        .send({ question: 'Dinner?', options: ['Pizza', 'Tacos'] })
        .expect(200)
    ).body.data.poll.id;
    assert.equal(((await created) as any).crewId, crewId);

    const voted = waitForEvent(socket, 'crew:poll-voted');
    await server.request
      .post(`/api/v1/crews/${crewId}/polls/${pollId}/vote`)
      .set('x-user-token', alice.token)
      .set('x-festie-request', '1')
      .send({ optionIndexes: [0] })
      .expect(200);
    assert.equal(((await voted) as any).crewId, crewId);

    const status = waitForEvent(socket, 'crew:status-updated');
    await server.request
      .put(`/api/v1/crews/${crewId}/status`)
      .set('x-user-token', alice.token)
      .set('x-festie-request', '1')
      .send({ status: 'here' })
      .expect(200);
    const statusPayload: any = await status;
    assert.equal(statusPayload.crewId, crewId);
    assert.equal(statusPayload.status.crew_id, crewId);

    const closed = waitForEvent(socket, 'crew:poll-closed');
    await server.request
      .delete(`/api/v1/crews/${crewId}/polls/${pollId}`)
      .set('x-user-token', alice.token)
      .set('x-festie-request', '1')
      .expect(200);
    assert.deepEqual(await closed, { crewId, pollId });

    socket.close();
  });

  test('crew events routed through the emitter keep their wire shape', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const crewId = (
      await server.request
        .post('/api/v1/crews')
        .set('x-user-token', alice.token)
        .set('x-festie-request', '1')
        .send({ name: 'Emitter Crew', festivalId: 'fest-1' })
        .expect(201)
    ).body.data.id;

    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket, 'presence:update', (p) => p.online.length === 1);
    const ack: any = await new Promise((resolve) => socket.emit('join:crew', { crewId }, resolve));
    assert.equal(ack.ok, true);

    const packed = waitForEvent(socket, 'crew:packing-created');
    await server.request
      .post(`/api/v1/crews/${crewId}/packing`)
      .set('x-user-token', alice.token)
      .set('x-festie-request', '1')
      .send({ label: 'Tent' })
      .expect(200);
    const packedPayload: any = await packed;
    assert.deepEqual(Object.keys(packedPayload).sort(), ['crewId', 'item']);
    assert.equal(packedPayload.crewId, crewId);
    assert.equal(packedPayload.item.label, 'Tent');

    socket.close();
  });

  test('leave:crew — user leaves a crew room', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);

    // Create a crew
    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .set('x-festie-request', '1')
      .send({ name: 'Leave Test Crew', festivalId: 'fest-1' })
      .expect(201);
    const crewId = crewRes.body.data.id;

    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    socket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket, 'presence:update', (p) => p.online.length === 1);

    // Join crew room first
    const joinAck: any = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('join:crew ack timeout')), 4000);
      socket.emit('join:crew', { crewId }, (response: any) => {
        clearTimeout(timeout);
        resolve(response);
      });
    });
    assert.equal(joinAck.ok, true);

    // Now leave the crew room — leave:crew has no ack, so verify
    // the socket stays connected and can still interact
    socket.emit('leave:crew', { crewId });

    // Give the server a moment to process the leave
    await new Promise((resolve) => setTimeout(resolve, 200));

    // Verify the socket is still connected and functional by re-joining
    const rejoinAck: any = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('rejoin:crew ack timeout')), 4000);
      socket.emit('join:crew', { crewId }, (response: any) => {
        clearTimeout(timeout);
        resolve(response);
      });
    });
    assert.equal(rejoinAck.ok, true);

    socket.close();
  });

  test('a socket that drops while its festival join waits on the profile lookup never goes online', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');

    const until = async (what: string, done: () => boolean | Promise<boolean>) => {
      for (let i = 0; i < 150; i += 1) {
        if (await done()) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.fail(`timed out waiting until ${what}`);
    };

    // A table lock holds the lookup in Postgres until the disconnect handler has run.
    const pool = new Pool({ connectionString: server.databaseUrl });
    const waitingLookups = async () => {
      const { rows } = await pool.query(
        "SELECT 1 FROM pg_locks WHERE relation = 'festival_profiles'::regclass AND NOT granted",
      );
      return rows.length;
    };
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('LOCK TABLE festival_profiles IN ACCESS EXCLUSIVE MODE');
      socket.emit('join:festival', 'fest-1', { userToken: alice.token });
      await until('the join waits on the profile lookup', async () => (await waitingLookups()) > 0);
      socket.close();
      await until('the server sees the disconnect', () => server.planner.io.of('/').sockets.size === 0);
      await holder.query('COMMIT');
      await until('the profile lookup finishes', async () => (await waitingLookups()) === 0);
      await new Promise((resolve) => setTimeout(resolve, 300));
    } finally {
      holder.release();
      await pool.end();
    }

    assert.equal(server.planner.state.onlineUsers.size, 0);
  });

  test('a second socket rejoins the festival room after the first disconnects', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);

    // First connection — join festival
    const socket1 = connectSocket(server.baseUrl);
    await waitForEvent(socket1, 'connect');
    socket1.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(socket1, 'presence:update', (p) => p.online.length === 1);

    // Disconnect the first socket
    socket1.disconnect();

    // Second connection — rejoin the way a reconnecting client does
    const socket2 = connectSocket(server.baseUrl);
    await waitForEvent(socket2, 'connect');

    const rejoinAck: any = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('rejoin ack timeout')), 4000);
      socket2.emit('join:festival', 'fest-1', { userToken: alice.token }, (response: any) => {
        clearTimeout(timeout);
        resolve(response);
      });
    });
    assert.equal(rejoinAck.ok, true);
    assert.ok(rejoinAck.profileId, 'rejoin should return profileId');

    // Verify presence is active after the rejoin
    await waitForEvent(socket2, 'presence:update', (p) => p.online.length >= 1);

    socket2.close();
  });

  test('rejects a bad handshake auth.token with a 401 status the client can act on', async () => {
    const server = await startServer();
    servers.push(server);

    const badSocket = connectSocket(server.baseUrl, { auth: { token: 'a'.repeat(64) } });
    const error: any = await waitForEvent(badSocket, 'connect_error', () => true);
    assert.equal(error.message, 'Invalid session token');
    assert.equal(error.data?.status, 401);
    badSocket.close();

    const malformed = connectSocket(server.baseUrl, { auth: { token: 'not-hex' } });
    const malformedError: any = await waitForEvent(malformed, 'connect_error', () => true);
    assert.equal(malformedError.data?.status, 401);
    malformed.close();
  });

  test('accepts a valid handshake auth.token', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'socket-auth-ok');

    const socket = connectSocket(server.baseUrl, { auth: { token: alice.token } });
    await waitForEvent(socket, 'connect');
    socket.close();
  });

  test('acks Authentication required before disconnecting on join:festival with an invalid token', async () => {
    const server = await startServer();
    servers.push(server);

    const badSocket = connectSocket(server.baseUrl);
    await waitForEvent(badSocket, 'connect');

    const disconnected = waitForEvent(badSocket, 'disconnect', () => true);
    const ack = await new Promise<any>((resolve) =>
      badSocket.emit('join:festival', 'fest-1', { userToken: 'invalid-token-value' }, resolve));
    assert.deepEqual(ack, { ok: false, error: 'Authentication required', code: 'AUTH_REQUIRED' });
    await disconnected;
  });

  test('failure acks for location:stop carry error and code', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'socket-stop-fail');

    const socket = connectSocket(server.baseUrl, { auth: { token: alice.token } });
    await waitForEvent(socket, 'connect');
    const bad = await new Promise<any>((resolve) => socket.emit('location:stop', {}, resolve));
    assert.deepEqual(bad, { ok: false, error: 'SCHEMA_MISMATCH', code: 'SCHEMA_MISMATCH' });
    const notJoined = await new Promise<any>((resolve) => socket.emit('location:stop', { _v: 1, crewId: 'crew-x' }, resolve));
    assert.deepEqual(notJoined, { ok: false, error: 'NOT_IN_CREW_ROOM', code: 'NOT_IN_CREW_ROOM' });
    socket.close();
  });

  test('answers SCHEMA_MISMATCH to join:crew with a null payload', async () => {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'socket-null-payload');

    const socket = connectSocket(server.baseUrl, { auth: { token: alice.token } });
    await waitForEvent(socket, 'connect');
    const crew = await new Promise<any>((resolve) => socket.emit('join:crew', null, resolve));
    assert.deepEqual(crew, { ok: false, error: 'SCHEMA_MISMATCH', code: 'SCHEMA_MISMATCH' });
    const festival = await new Promise<any>((resolve) => socket.emit('join:festival', 'fest-1', null, resolve));
    assert.notEqual(festival?.code, 'SERVER_ERROR');
    socket.emit('leave:crew', null);
    const afterLeave = await new Promise<any>((resolve) => socket.emit('join:crew', null, resolve));
    assert.equal(afterLeave.code, 'SCHEMA_MISMATCH');
    socket.close();
  });

  test('disconnects a socket that joins with an invalid token', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);

    // Socket with invalid token should be disconnected on join attempt
    const badSocket = connectSocket(server.baseUrl);
    await waitForEvent(badSocket, 'connect');

    const disconnected = waitForEvent(badSocket, 'disconnect', () => true);
    badSocket.emit('join:festival', 'fest-1', { userToken: 'invalid-token-value' });
    await disconnected;

    // Socket with valid token that joins should work
    const aliceSocket = connectSocket(server.baseUrl);
    await waitForEvent(aliceSocket, 'connect');
    aliceSocket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await waitForEvent(aliceSocket, 'presence:update', (p) => p.online.length === 1);

    aliceSocket.close();
  });
});
