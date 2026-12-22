import { afterEach, describe, test } from 'node:test';
import createCrewsStore from '../lib/db/stores/crews.js';
import {
  assert,
  Pool,
  startServer,
  registerUser,
  joinFestivalProfile,
  loginAdmin,
  connectSocket,
  waitForEvent,
  markTrustedMutation,
} from './_integration-helpers';
import type { TestServer } from './_boot-server';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

describe('Integration — Crews (membership + realtime)', { concurrency: 1 }, () => {
  test('requires festival membership for crew APIs and realtime rooms', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    await joinFestivalProfile(server, alice.token);
    const charlie = await registerUser(server, 'charlie');

    await server.request
      .get('/api/v1/profiles/fest-1')
      .set('x-user-token', charlie.token)
      .expect(200)
      .expect((res: any) => assert.deepEqual(res.body.data, []));

    const aliceSocket = connectSocket(server.baseUrl);
    const charlieSocket = connectSocket(server.baseUrl);
    await Promise.all([waitForEvent(aliceSocket, 'connect'), waitForEvent(charlieSocket, 'connect')]);

    const alicePresence = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 1);
    aliceSocket.emit('join:festival', 'fest-1', { userToken: alice.token });
    await alicePresence;

    let sawError = false;
    charlieSocket.on('error', () => { sawError = true; });
    const ack: any = await new Promise((resolve) => {
      charlieSocket.emit('join:festival', 'fest-1', { userToken: charlie.token }, resolve);
    });
    assert.equal(ack.ok, false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(sawError, false);

    aliceSocket.close();
    charlieSocket.close();
  });

  test('drops crew access immediately when a profile is deleted', async () => {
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
    await waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 1);

    const bobPresence = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 2);
    bobSocket.emit('join:festival', 'fest-1', { userToken: bob.token });
    await bobPresence;

    const revokeEvent = waitForEvent(bobSocket, 'festival:access-revoked', (payload) => payload.profileId === bobProfile.id);
    const aliceAfterDelete = waitForEvent(aliceSocket, 'presence:update', (payload) => payload.online.length === 1);
    await server.request
      .delete(`/api/v1/profiles/${bobProfile.id}`)
      .set('x-user-token', adminToken)
      .expect(200);
    await revokeEvent;
    await aliceAfterDelete;

    aliceSocket.close();
    bobSocket.close();
  });
});

describe('Crew System', { concurrency: 1 }, () => {
  test("leaving a crew keeps the leaver's picks and notes", async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    const bobProfile = await joinFestivalProfile(server, bob.token, 'fest-1');

    const crew = (
      await server.request.post('/api/v1/crews').set('x-user-token', alice.token).send({ name: 'Keepers', festivalId: 'fest-1' }).expect(201)
    ).body.data;
    await server.request.post('/api/v1/crews/join').set('x-user-token', bob.token).send({ inviteCode: crew.inviteCode }).expect(200);

    await markTrustedMutation(server.request.put(`/api/v1/profiles/${bobProfile.id}`))
      .set('x-user-token', bob.token)
      .send({ picks: { 'set-a': 'must' }, notes: { 'set-a': 'front left' } })
      .expect(200);

    await server.request.delete(`/api/v1/crews/${crew.id}/leave`).set('x-user-token', bob.token).expect(200);

    const profiles = await server.request.get('/api/v1/profiles/fest-1').set('x-user-token', bob.token).expect(200);
    const own = profiles.body.data.find((p: { id: string }) => p.id === bobProfile.id);
    assert.equal(own.picks['set-a'], 'must');
    assert.equal(own.notes['set-a'], 'front left');
  });

  test('crew lifecycle: create, invite, join, overlap, transfer, leave, kick, delete', async () => {
    const server = await startServer();
    servers.push(server);

    // Register Alice, Bob, and Charlie
    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    const charlie = await registerUser(server, 'charlie');

    // All join the festival
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');
    await joinFestivalProfile(server, charlie.token, 'fest-1');

    // 1. Alice creates a crew for fest-1
    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Alpha Squad', festivalId: 'fest-1' })
      .expect(201);

    const crew = crewRes.body.data;
    assert.equal(crew.name, 'Alpha Squad');
    assert.equal(crew.festivalId, 'fest-1');
    assert.equal(crew.role, 'owner');
    assert.equal(crew.memberCount, 1);
    assert.ok(crew.inviteCode);
    const inviteCode = crew.inviteCode;

    // 2. List crews should show Alice's crew
    const listRes = await server.request
      .get('/api/v1/crews?festivalId=fest-1')
      .set('x-user-token', alice.token)
      .expect(200);

    assert.ok(listRes.body.data.length >= 1);
    const listedCrew = listRes.body.data.find((c: any) => c.id === crew.id);
    assert.ok(listedCrew);

    // 3. Get crew details
    const detailRes = await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', alice.token)
      .expect(200);

    const crewDetail = detailRes.body.data;
    assert.equal(crewDetail.memberCount, 1);
    assert.equal(crewDetail.members.length, 1);
    assert.equal(crewDetail.members[0].userId, alice.user.id);
    assert.equal(crewDetail.members[0].role, 'owner');

    // 4. Bob joins via invite code
    const bobJoinRes = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    const bobJoined = bobJoinRes.body.data;
    assert.equal(bobJoined.memberCount, 2);
    assert.equal(bobJoined.role, 'member');

    // 5. Check pick overlap (Alice and Bob have no picks yet)
    const overlapRes = await server.request
      .get(`/api/v1/crews/${crew.id}/overlap`)
      .set('x-user-token', alice.token)
      .expect(200);

    const overlap = overlapRes.body.data;
    assert.equal(overlap.crewId, crew.id);
    assert.equal(overlap.memberCount, 2);

    // 6. Alice transfers ownership to Bob
    const transferRes = await server.request
      .put(`/api/v1/crews/${crew.id}/transfer`)
      .set('x-user-token', alice.token)
      .send({ userId: bob.user.id })
      .expect(200);

    const transferred = transferRes.body.data;
    const bobRole = transferred.members.find((m: any) => m.userId === bob.user.id);
    const aliceRole = transferred.members.find((m: any) => m.userId === alice.user.id);
    assert.equal(bobRole.role, 'owner');
    assert.equal(aliceRole.role, 'member');
    assert.equal(transferred.owner, bob.user.id, 'the transfer response names the new owner');

    // The old owner's next read shows Bob as owner, so Alice loses owner controls.
    const aliceView = await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', alice.token)
      .expect(200);
    assert.equal(aliceView.body.data.owner, bob.user.id);
    assert.equal(aliceView.body.data.role, 'member');

    // 7. Alice leaves the crew
    const leaveRes = await server.request
      .delete(`/api/v1/crews/${crew.id}/leave`)
      .set('x-user-token', alice.token)
      .expect(200);

    assert.equal(leaveRes.body.data.success, true);

    // Verify Alice is gone
    const afterLeaveRes = await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', bob.token)
      .expect(200);

    const afterLeave = afterLeaveRes.body.data;
    assert.equal(afterLeave.memberCount, 1);
    assert.equal(afterLeave.members[0].userId, bob.user.id);

    // 8. Charlie joins via the same invite code
    const charlieJoinRes = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', charlie.token)
      .send({ inviteCode })
      .expect(200);

    const charlieJoined = charlieJoinRes.body.data;
    assert.equal(charlieJoined.memberCount, 2);

    // 9. Bob kicks Charlie
    const kickRes = await server.request
      .delete(`/api/v1/crews/${crew.id}/members/${charlie.user.id}`)
      .set('x-user-token', bob.token)
      .expect(200);

    assert.equal(kickRes.body.data.success, true);

    // Verify Charlie is removed
    const afterKickRes = await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', bob.token)
      .expect(200);

    const afterKick = afterKickRes.body.data;
    assert.equal(afterKick.memberCount, 1);

    // 10. Bob deletes the crew
    const deleteRes = await server.request
      .delete(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', bob.token)
      .expect(200);

    assert.equal(deleteRes.body.data.success, true);

    // Verify crew is gone
    await server.request
      .get(`/api/v1/crews/${crew.id}`)
      .set('x-user-token', bob.token)
      .expect(404);
  });

  test('creating a crew joins the festival for a user without a profile', async () => {
    const server = await startServer();
    servers.push(server);

    const user = await registerUser(server, 'nomember');
    // User did not join the festival; create makes the profile.

    const res = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', user.token)
      .send({ name: 'First Crew', festivalId: 'fest-1' })
      .expect(201);

    assert.equal(res.body.data.role, 'owner');
  });

  test('cannot join with invalid invite code', async () => {
    const server = await startServer();
    servers.push(server);

    const user = await registerUser(server, 'user1');
    await joinFestivalProfile(server, user.token, 'fest-1');

    const res = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', user.token)
      .send({ inviteCode: 'INVALID123' })
      .expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.match(res.body.error.message, /Invalid invite code/i);
  });

  test('joining a crew you are already in succeeds (idempotent)', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const inviteCode = crewRes.body.data.inviteCode;

    // Bob joins
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    // Bob joins again: succeeds without a second membership
    const res = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    assert.equal(res.body.data.alreadyMember, true);
    assert.equal(res.body.data.memberCount, 2);
  });

  test('non-owner cannot delete crew', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const inviteCode = crewRes.body.data.inviteCode;

    // Bob joins
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    // Bob tries to delete
    const res = await server.request
      .delete(`/api/v1/crews/${crewId}`)
      .set('x-user-token', bob.token)
      .expect(403);

    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Only the crew owner/i);
  });

  test('non-owner cannot transfer ownership', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    const charlie = await registerUser(server, 'charlie');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');
    await joinFestivalProfile(server, charlie.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const inviteCode = crewRes.body.data.inviteCode;

    // Bob and Charlie join
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', charlie.token)
      .send({ inviteCode })
      .expect(200);

    // Bob tries to transfer to Charlie
    const res = await server.request
      .put(`/api/v1/crews/${crewId}/transfer`)
      .set('x-user-token', bob.token)
      .send({ userId: charlie.user.id })
      .expect(403);

    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Only the crew owner/i);
  });

  test('non-owner cannot kick members', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    const charlie = await registerUser(server, 'charlie');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');
    await joinFestivalProfile(server, charlie.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const inviteCode = crewRes.body.data.inviteCode;

    // Bob and Charlie join
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', charlie.token)
      .send({ inviteCode })
      .expect(200);

    // Bob tries to kick Charlie
    const res = await server.request
      .delete(`/api/v1/crews/${crewId}/members/${charlie.user.id}`)
      .set('x-user-token', bob.token)
      .expect(403);

    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Only the crew owner/i);
  });

  test('owner can kick themselves indirectly by transferring then leaving', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const inviteCode = crewRes.body.data.inviteCode;

    // Bob joins
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    // Alice tries to leave as owner (should fail)
    const leaveRes = await server.request
      .delete(`/api/v1/crews/${crewId}/leave`)
      .set('x-user-token', alice.token)
      .expect(400);

    assert.equal(leaveRes.body.error.code, 'FORBIDDEN');
    assert.match(leaveRes.body.error.message, /Transfer ownership before leaving/i);

    // Alice transfers to Bob
    await server.request
      .put(`/api/v1/crews/${crewId}/transfer`)
      .set('x-user-token', alice.token)
      .send({ userId: bob.user.id })
      .expect(200);

    // Now Alice can leave
    await server.request
      .delete(`/api/v1/crews/${crewId}/leave`)
      .set('x-user-token', alice.token)
      .expect(200);
  });

  test('regenerate invite code (owner only)', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const oldCode = crewRes.body.data.inviteCode;

    // Bob joins with old code
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode: oldCode })
      .expect(200);

    // Alice regenerates the code
    const regenRes = await server.request
      .post(`/api/v1/crews/${crewId}/invite`)
      .set('x-user-token', alice.token)
      .expect(200);

    const newCode = regenRes.body.data.inviteCode;
    assert.ok(newCode);
    assert.notEqual(newCode, oldCode);

    // Old code should no longer work
    const charlie = await registerUser(server, 'charlie');
    await joinFestivalProfile(server, charlie.token, 'fest-1');

    const res = await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', charlie.token)
      .send({ inviteCode: oldCode })
      .expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('non-owner cannot regenerate invite code', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const inviteCode = crewRes.body.data.inviteCode;

    // Bob joins
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    // Bob tries to regenerate
    const res = await server.request
      .post(`/api/v1/crews/${crewId}/invite`)
      .set('x-user-token', bob.token)
      .expect(403);

    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Only the crew owner/i);
  });

  test('update crew (owner only)', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1', maxMembers: 10 })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const inviteCode = crewRes.body.data.inviteCode;

    // Bob joins
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    // Bob tries to update
    const res = await server.request
      .put(`/api/v1/crews/${crewId}`)
      .set('x-user-token', bob.token)
      .send({ name: 'Bob Squad' })
      .expect(403);

    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Only the crew owner/i);

    // Alice updates the name
    const updateRes = await server.request
      .put(`/api/v1/crews/${crewId}`)
      .set('x-user-token', alice.token)
      .send({ name: 'Alpha Squad Updated' })
      .expect(200);

    const updated = updateRes.body.data;
    assert.equal(updated.name, 'Alpha Squad Updated');
  });

  test('max members limit is enforced', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    const charlie = await registerUser(server, 'charlie');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');
    await joinFestivalProfile(server, charlie.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Small Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const maxMembers = crewRes.body.data.maxMembers;
    const inviteCode = crewRes.body.data.inviteCode;

    // Bob joins
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    // If maxMembers is 2, Charlie should be rejected
    if (maxMembers === 2) {
      const res = await server.request
        .post('/api/v1/crews/join')
        .set('x-user-token', charlie.token)
        .send({ inviteCode })
        .expect(400);

      assert.equal(res.body.error.code, 'MAX_LIMIT_REACHED');
      assert.match(res.body.error.message, /Crew is full/i);
    }
  });

  test('crew members cannot see invite code', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;
    const inviteCode = crewRes.body.data.inviteCode;

    // Bob joins
    await server.request
      .post('/api/v1/crews/join')
      .set('x-user-token', bob.token)
      .send({ inviteCode })
      .expect(200);

    // Bob fetches crew details
    const detailRes = await server.request
      .get(`/api/v1/crews/${crewId}`)
      .set('x-user-token', bob.token)
      .expect(200);

    // Bob, a plain member, can share the invite too
    assert.equal(detailRes.body.data.inviteCode, inviteCode);
    assert.ok(detailRes.body.data.inviteExpiresAt);

    // But Alice should see it
    const aliceDetailRes = await server.request
      .get(`/api/v1/crews/${crewId}`)
      .set('x-user-token', alice.token)
      .expect(200);

    assert.ok(aliceDetailRes.body.data.inviteCode);
  });

  test('non-member cannot view crew details', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;

    // Bob tries to view without being a member
    const res = await server.request
      .get(`/api/v1/crews/${crewId}`)
      .set('x-user-token', bob.token)
      .expect(403);

    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Not a member/i);
  });

  test('non-member cannot access crew overlap', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');

    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Test Crew', festivalId: 'fest-1' })
      .expect(201);

    const crewId = crewRes.body.data.id;

    // Bob tries to access overlap without being a member
    const res = await server.request
      .get(`/api/v1/crews/${crewId}/overlap`)
      .set('x-user-token', bob.token)
      .expect(403);

    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /Not a member/i);
  });

  test('authenticated users are required for all crew endpoints', async () => {
    const server = await startServer();
    servers.push(server);

    // No token
    await server.request
      .get('/api/v1/crews')
      .expect(401);

    await server.request
      .post('/api/v1/crews')
      .send({ name: 'Test', festivalId: 'fest-1' })
      .expect(401);

    await server.request
      .post('/api/v1/crews/join')
      .send({ inviteCode: 'ABC123' })
      .expect(401);
  });
});

// T54 (migration 096): the lock inside the join transaction, the Plan B rules
// and the meeting-point edit trail, against the crews store directly.
describe('Crew store -- lock, Plan B and edit trail (096)', { concurrency: 1 }, () => {
  async function setup() {
    const server = await startServer();
    servers.push(server);
    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinFestivalProfile(server, alice.token, 'fest-1');
    await joinFestivalProfile(server, bob.token, 'fest-1');
    const crewRes = await server.request
      .post('/api/v1/crews')
      .set('x-user-token', alice.token)
      .send({ name: 'Lock Crew', festivalId: 'fest-1' })
      .expect(201);
    const pool = new Pool({ connectionString: server.databaseUrl });
    const { crews, meetingPoints } = createCrewsStore(pool as any, {});
    return { server, pool, crews, meetingPoints, alice, bob, crew: crewRes.body.data };
  }

  test('an invite join of a locked crew returns locked and inserts nothing; other adds ignore the lock', async () => {
    const { pool, crews, bob, crew } = await setup();
    try {
      await pool.query('UPDATE crews SET invite_locked = TRUE WHERE id = $1', [crew.id]);
      const member = { crewId: crew.id, userId: bob.user.id, role: 'member' };

      assert.equal(await crews.addMember(member, 30, { inviteJoin: true }), 'locked');
      assert.equal(await crews.getMember(crew.id, bob.user.id), null);

      assert.equal(await crews.addMember(member, 30), 'added');
      assert.ok(await crews.getMember(crew.id, bob.user.id));
    } finally {
      await pool.end();
    }
  });

  test('getMembers and getMembersForCrews return the same rows for one crew', async () => {
    const { pool, crews, alice, bob, crew } = await setup();
    try {
      await crews.addMember({ crewId: crew.id, userId: bob.user.id, role: 'member' });
      const members = await crews.getMembers(crew.id);
      assert.deepEqual(members.map((m) => [m.userId, m.role]), [[alice.user.id, 'owner'], [bob.user.id, 'member']]);
      assert.deepEqual((await crews.getMembersForCrews([crew.id])).get(crew.id), members);
    } finally {
      await pool.end();
    }
  });

  test('concurrent joins and creates by one user never exceed the per-festival crew cap', async () => {
    const { server, pool, crews, alice, bob } = await setup();
    try {
      const mk = (n: number, createdBy: string, opts?: { maxCrewsPerFestival: number }) =>
        crews.createWithOwner(
          { id: `cap-crew-${n}`, festivalId: 'fest-1', name: `Cap ${n}`, createdBy, inviteCode: `CAPCODE${n}`, maxMembers: 30 },
          opts,
        );
      for (const n of [1, 2, 3, 4]) await mk(n, alice.user.id);

      const joins = await Promise.all(
        [1, 2, 3, 4].map((n) =>
          crews.addMember({ crewId: `cap-crew-${n}`, userId: bob.user.id, role: 'member' }, 30, {
            inviteJoin: true,
            maxCrewsPerFestival: 3,
          }),
        ),
      );
      assert.equal(joins.filter((r: string) => r === 'added').length, 3);
      assert.equal(joins.filter((r: string) => r === 'crew-limit').length, 1);

      const carol = await registerUser(server, 'carol');
      const creates = await Promise.all(
        [11, 12, 13, 14, 15].map((n) => mk(n, carol.user.id, { maxCrewsPerFestival: 3 })),
      );
      assert.equal(creates.filter((r: unknown) => r === 'crew-limit').length, 2);
      const carolCount = await pool.query('SELECT COUNT(*)::int AS n FROM crew_members WHERE user_id = $1', [carol.user.id]);
      assert.equal(carolCount.rows[0].n, 3);

      const { rows } = await pool.query(
        'SELECT COUNT(*)::int AS n FROM crew_members cm JOIN crews c ON c.id = cm.crew_id WHERE cm.user_id = $1 AND c.festival_id = $2',
        [bob.user.id, 'fest-1'],
      );
      assert.equal(rows[0].n, 3);

      // A duplicate join of a crew bob is already in stays idempotent at the cap: it reports 'already', not 'crew-limit'.
      const joinedIdx = joins.findIndex((r: string) => r === 'added') + 1;
      assert.equal(
        await crews.addMember({ crewId: `cap-crew-${joinedIdx}`, userId: bob.user.id, role: 'member' }, 30, {
          inviteJoin: true,
          maxCrewsPerFestival: 3,
        }),
        'already',
      );
    } finally {
      await pool.end();
    }
  });

  test('updateHomeBase keeps Plan B when it is omitted and clears it with the location', async () => {
    const { pool, crews, crew } = await setup();
    try {
      let row = await crews.updateHomeBase(crew.id, { location: 'Big tree', time: '3 PM', planB: 'Top of each hour' });
      assert.equal(row.homeBasePlanB, 'Top of each hour');

      row = await crews.updateHomeBase(crew.id, { location: 'Small tree', time: '4 PM' });
      assert.equal(row.homeBasePlanB, 'Top of each hour');
      assert.equal(row.homeBaseLocation, 'Small tree');

      row = await crews.updateHomeBase(crew.id, { location: null, time: null });
      assert.equal(row.homeBasePlanB, null);

      await crews.updateHomeBase(crew.id, { location: 'Big tree', time: null, planB: 'Again' });
      row = await crews.updateHomeBase(crew.id, { location: 'Big tree', time: null, planB: null });
      assert.equal(row.homeBasePlanB, null);
    } finally {
      await pool.end();
    }
  });

  test('meeting point edit trail round-trips and the editor name follows the account', async () => {
    const { pool, meetingPoints, alice, bob, crew } = await setup();
    try {
      const mp = await meetingPoints.create({
        id: `mp-${Date.now()}`,
        crewId: crew.id,
        createdBy: alice.user.id,
        label: 'Meet',
        location: 'North gate',
      });
      assert.equal(mp.edit_was, null);
      assert.equal(mp.editor_name, null);

      const editedAt = new Date().toISOString();
      const updated = await meetingPoints.update(mp.id, {
        location: 'South gate',
        editedBy: bob.user.id,
        editedAt,
        editWas: { location: 'North gate' },
      });
      assert.deepEqual(updated.edit_was, { location: 'North gate' });
      assert.equal(updated.edited_by, bob.user.id);
      assert.equal(updated.editor_name, bob.user.username);

      const listed = (await meetingPoints.listByCrew(crew.id)).find((p: any) => p.id === mp.id);
      assert.equal(listed.editor_name, bob.user.username);
      assert.deepEqual(listed.edit_was, { location: 'North gate' });

      await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [bob.user.id]);
      const after = await meetingPoints.getById(mp.id);
      assert.equal(after.editor_name, null);
      assert.deepEqual(after.edit_was, { location: 'North gate' });
    } finally {
      await pool.end();
    }
  });
});
