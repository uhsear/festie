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
  while (servers.length > 0) await servers.pop()?.close();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Alice authors picks; bob joins the crew room with profileDelta, carl (a shipped build) without it. */
async function setup() {
  const server = await startServer();
  servers.push(server);
  const alice = await registerUser(server, 'alice');
  const bob = await registerUser(server, 'bob');
  const carl = await registerUser(server, 'carl');
  const aliceProfile = await joinFestivalProfile(server, alice.token);
  const crew = (await server.request.post('/api/v1/crews').set('x-user-token', alice.token).send({ name: 'Alpha', festivalId: 'fest-1' }).expect(201)).body.data;
  for (const u of [bob, carl]) {
    await server.request.post('/api/v1/crews/join').set('x-user-token', u.token).send({ inviteCode: crew.inviteCode }).expect(200);
  }
  const connect = async (user: { token: string }, profileDelta: boolean) => {
    const socket = connectSocket(server.baseUrl);
    await waitForEvent(socket, 'connect');
    const frames: any[] = [];
    socket.on('profile:updated', (payload: any) => frames.push(payload));
    await new Promise((resolve) => socket.emit('join:festival', 'fest-1', { userToken: user.token }, resolve));
    const ack: any = await new Promise((resolve) =>
      socket.emit('join:crew', { _v: 1, crewId: crew.id, ...(profileDelta ? { profileDelta: true } : {}) }, resolve),
    );
    assert.equal(ack.ok, true);
    return { socket, frames };
  };
  const bobSide = await connect(bob, true);
  const carlSide = await connect(carl, false);
  const aliceSide = await connect(alice, true);
  const put = (body: Record<string, unknown>) =>
    server.request.put(`/api/v1/profiles/${aliceProfile.id}`).set('x-user-token', alice.token).send(body).expect(200);
  const close = () => [bobSide, carlSide, aliceSide].forEach((s) => s.socket.close());
  return { bobSide, carlSide, aliceSide, put, close, crewId: crew.id as string, server, alice, bob };
}

describe('Integration — crew pick deltas', { concurrency: 1 }, () => {
  test('a flagged socket gets a delta, an unflagged one the full map, and the author echo stays full', async () => {
    const { bobSide, carlSide, aliceSide, put, close } = await setup();
    await put({ pickDeltas: { 'set-a': 'must', 'set-b': 'want-to-see' } });
    await sleep(500);
    await put({ pickDeltas: { 'set-c': 'maybe', 'set-a': null } });
    await sleep(600);

    assert.equal(bobSide.frames.length, 2);
    assert.equal('picks' in bobSide.frames[1], false, 'the flagged socket gets no full map');
    assert.deepEqual(bobSide.frames[1].picksDelta, { set: { 'set-c': 'maybe' }, remove: ['set-a'] });
    assert.equal(bobSide.frames[1].picksCount, 2);
    assert.equal(bobSide.frames[1].prevUpdatedAt, bobSide.frames[0].updatedAt, 'versions chain frame to frame');

    assert.equal(carlSide.frames.length, 2);
    assert.equal('picksDelta' in carlSide.frames[1], false, 'a shipped build never sees the new fields');
    assert.deepEqual(carlSide.frames[1].picks, { 'set-b': 'want-to-see', 'set-c': 'maybe' });

    assert.equal(aliceSide.frames.length, 2, 'the author gets one debounced echo per write');
    assert.equal('picksDelta' in aliceSide.frames[1], false);
    assert.deepEqual(aliceSide.frames[1].picks, { 'set-b': 'want-to-see', 'set-c': 'maybe' });
    close();
  });

  test('a whole-map write sends the full map to flagged sockets too', async () => {
    const { bobSide, put, close } = await setup();
    await put({ picks: { 'set-a': 'must' } });
    await sleep(500);

    assert.equal(bobSide.frames.length, 1);
    assert.equal('picksDelta' in bobSide.frames[0], false);
    assert.deepEqual(bobSide.frames[0].picks, { 'set-a': 'must' });
    close();
  });

  test('a write that touches no picks sends an empty delta', async () => {
    const { bobSide, put, close } = await setup();
    await put({ pickDeltas: { 'set-a': 'must' } });
    await sleep(500);
    await put({ reminders: { 'set-a': 10 } });
    await sleep(500);

    assert.deepEqual(bobSide.frames[1].picksDelta, { set: {}, remove: [] });
    assert.equal(bobSide.frames[1].picksCount, 1);
    close();
  });

  test('a flagged socket leaves the delta room with the crew room', async () => {
    const { bobSide, put, close, crewId, server } = await setup();
    assert.equal((await server.planner.io.in(`crew-delta:${crewId}`).fetchSockets()).length, 2, 'bob and alice');
    bobSide.socket.emit('leave:crew', { _v: 1, crewId });
    await sleep(300);
    assert.equal((await server.planner.io.in(`crew-delta:${crewId}`).fetchSockets()).length, 1);
    await put({ pickDeltas: { 'set-a': 'must' } });
    await sleep(500);
    assert.equal(bobSide.frames.length, 0);
    close();
  });

  test('a kicked member stops receiving pick deltas', async () => {
    const { bobSide, put, close, crewId, server, alice, bob } = await setup();
    const revoked = waitForEvent(bobSide.socket, 'crew:access-revoked', (payload: any) => payload.crewId === crewId);
    await server.request.delete(`/api/v1/crews/${crewId}/members/${bob.user.id}`).set('x-user-token', alice.token).expect(200);
    await revoked;
    assert.equal((await server.planner.io.in(`crew-delta:${crewId}`).fetchSockets()).length, 1, 'only alice stays');
    await put({ pickDeltas: { 'set-a': 'must' } });
    await sleep(500);
    assert.equal(bobSide.frames.length, 0);
    close();
  });

  test('deleting the crew empties the delta room', async () => {
    const { close, crewId, server, alice } = await setup();
    await server.request.delete(`/api/v1/crews/${crewId}`).set('x-user-token', alice.token).expect(200);
    await sleep(300);
    assert.equal((await server.planner.io.in(`crew-delta:${crewId}`).fetchSockets()).length, 0);
    close();
  });
});
