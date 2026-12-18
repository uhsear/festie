import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import { createSocketEmitter, crewDeltaRoom } from '../lib/emitter';

type Emit = { rooms: string[]; except: string[]; event: string; body: any };

/** Records every io.to(rooms).except(x).emit(event, body) so a test can read who was left out. */
function makeIo() {
  const emits: Emit[] = [];
  return {
    emits,
    to: (rooms: string | string[]) => ({
      emit: (event: string, body: any) => emits.push({ rooms: [rooms].flat(), except: [], event, body }),
      except: (except: string | string[]) => ({
        emit: (event: string, body: any) => emits.push({ rooms: [rooms].flat(), except: [except].flat(), event, body }),
      }),
    }),
    emit: mock.fn(),
  };
}

function makeEmitter(io: ReturnType<typeof makeIo>) {
  return createSocketEmitter({
    io: io as never,
    log: { info: mock.fn(), warn: mock.fn(), debug: mock.fn(), error: mock.fn() } as never,
    notificationService: null,
    buildAvatarUrl: () => null,
    stores: { crews: { listByUserAndFestival: async () => [{ id: 'c1' }], getMembersForCrews: async () => new Map() } },
    config: { PUBLIC_ORIGIN: 'https://festie.example' } as never,
  });
}

const profile = (picks: Record<string, string>, updatedAt: string) =>
  ({ festivalId: 'f1', id: 'p1', userId: 'alice', name: 'Alice', picks, updatedAt });

async function advance(t: { mock: { timers: { tick(ms: number): void } } }, ms: number) {
  t.mock.timers.tick(ms);
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

const crewFrames = (io: ReturnType<typeof makeIo>) => io.emits.filter((e) => e.rooms[0] === 'crew:c1');
const deltaFrames = (io: ReturnType<typeof makeIo>) => io.emits.filter((e) => e.rooms[0] === crewDeltaRoom('c1'));

describe('emitter: crew pick deltas', () => {
  it('sends the full map without the delta rooms and a delta to them, both leaving out the author', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = makeEmitter(io);
    emitter.profileUpdated({
      profile: profile({ a: 'must', b: 'want' }, 'u2'),
      user: {},
      pickChange: { set: { b: 'want' }, remove: [] },
      prevUpdatedAt: 'u1',
    });
    await advance(t, 0);

    assert.deepEqual(crewFrames(io).map((e) => e.except), [['user:alice', 'crew-delta:c1']]);
    assert.deepEqual(crewFrames(io)[0]!.body.picks, { a: 'must', b: 'want' });
    assert.equal('picksDelta' in crewFrames(io)[0]!.body, false);
    assert.deepEqual(deltaFrames(io).map((e) => e.except), [['user:alice']]);
    const delta = deltaFrames(io)[0]!.body;
    assert.deepEqual(delta.picksDelta, { set: { b: 'want' }, remove: [] });
    assert.equal(delta.prevUpdatedAt, 'u1');
    assert.equal(delta.picksCount, 2);
    assert.equal(delta.updatedAt, 'u2');
    assert.equal('picks' in delta, false);
    assert.equal(delta.interestsChanged, false);
    await emitter.flushAll();
  });

  it('keeps the shipped frame byte-identical when a write carries no pick change', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = makeEmitter(io);
    emitter.profileUpdated({ profile: profile({ a: 'must' }, 'u2'), user: {} });
    await advance(t, 0);

    assert.equal(deltaFrames(io).length, 0, 'no delta frame');
    assert.deepEqual(crewFrames(io).map((e) => e.except), [['user:alice']], 'a single author exclusion, as before');
    assert.deepEqual(Object.keys(crewFrames(io)[0]!.body), ['_v', 'festivalId', 'profileId', 'name', 'avatarUrl', 'picks', 'updatedAt', 'interestsChanged']);
    await emitter.flushAll();
  });

  it('merges a set then a remove of one id inside one window and keeps the first prevUpdatedAt', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = makeEmitter(io);
    const write = (picks: Record<string, string>, change: { set: Record<string, string>; remove: string[] }, prev: string, now: string) =>
      emitter.profileUpdated({ profile: profile(picks, now), user: {}, pickChange: change, prevUpdatedAt: prev });
    write({ a: 'must' }, { set: { a: 'must' }, remove: [] }, 'u0', 'u1'); // leads at once
    await advance(t, 0);
    write({ a: 'must', x: 'want' }, { set: { x: 'want' }, remove: [] }, 'u1', 'u2');
    write({ a: 'must' }, { set: {}, remove: ['x'] }, 'u2', 'u3');
    write({ a: 'must', y: 'want' }, { set: { y: 'want' }, remove: [] }, 'u3', 'u4');
    await advance(t, 200);

    assert.equal(deltaFrames(io).length, 2, 'one leading frame and one trailing frame');
    const trailing = deltaFrames(io)[1]!.body;
    assert.deepEqual(trailing.picksDelta, { set: { y: 'want' }, remove: ['x'] });
    assert.equal(trailing.prevUpdatedAt, 'u1', 'the version before the first write of the window');
    assert.equal(trailing.picksCount, 2);
    assert.equal(trailing.updatedAt, 'u4');
    await emitter.flushAll();
  });

  it('resets the merge after each flush', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = makeEmitter(io);
    emitter.profileUpdated({ profile: profile({ a: 'must' }, 'u1'), user: {}, pickChange: { set: { a: 'must' }, remove: [] }, prevUpdatedAt: 'u0' });
    await advance(t, 0);
    await advance(t, 1000);
    emitter.profileUpdated({ profile: profile({ a: 'must', b: 'want' }, 'u2'), user: {}, pickChange: { set: { b: 'want' }, remove: [] }, prevUpdatedAt: 'u1' });
    await advance(t, 0);

    assert.deepEqual(deltaFrames(io).map((e) => e.body.picksDelta), [{ set: { a: 'must' }, remove: [] }, { set: { b: 'want' }, remove: [] }]);
    await emitter.flushAll();
  });

  it('sends the full map to everyone for a batch that holds a whole-map write', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = makeEmitter(io);
    emitter.profileUpdated({ profile: profile({ a: 'must' }, 'u1'), user: {}, pickChange: { set: { a: 'must' }, remove: [] }, prevUpdatedAt: 'u0' });
    await advance(t, 0);
    emitter.profileUpdated({ profile: profile({ a: 'must', b: 'want' }, 'u2'), user: {}, pickChange: { set: { b: 'want' }, remove: [] }, prevUpdatedAt: 'u1' });
    emitter.profileUpdated({ profile: profile({ z: 'must' }, 'u3'), user: {} }); // whole-map write: no pickChange
    await advance(t, 200);

    assert.equal(deltaFrames(io).length, 1, 'only the leading change went as a delta');
    const trailing = crewFrames(io)[1]!;
    assert.deepEqual(trailing.body.picks, { z: 'must' });
    assert.deepEqual(trailing.except, ['user:alice'], 'delta sockets get the full map too');
    await emitter.flushAll();
  });

  it('falls back to the full map for everyone when a batch changes too many sets', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = makeEmitter(io);
    emitter.profileUpdated({ profile: profile({}, 'u1'), user: {}, pickChange: { set: {}, remove: [] }, prevUpdatedAt: 'u0' });
    await advance(t, 0);
    const big = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`s${i}`, 'must']));
    const bigger = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`t${i}`, 'must']));
    emitter.profileUpdated({ profile: profile(big, 'u2'), user: {}, pickChange: { set: big, remove: [] }, prevUpdatedAt: 'u1' });
    emitter.profileUpdated({ profile: profile({ ...big, ...bigger }, 'u3'), user: {}, pickChange: { set: bigger, remove: [] }, prevUpdatedAt: 'u2' });
    await advance(t, 200);

    assert.equal(deltaFrames(io).length, 1);
    assert.equal(Object.keys(crewFrames(io)[1]!.body.picks).length, 60);
    await emitter.flushAll();
  });

  it('echoes the full map to the author user room, never a delta', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = makeEmitter(io);
    emitter.profileUpdated({ profile: profile({ a: 'must' }, 'u1'), user: {}, pickChange: { set: { a: 'must' }, remove: [] }, prevUpdatedAt: 'u0' });
    await advance(t, 200);

    const echo = io.emits.find((e) => e.rooms[0] === 'user:alice')!;
    assert.deepEqual(echo.body.picks, { a: 'must' });
    assert.equal('picksDelta' in echo.body, false);
    await emitter.flushAll();
  });

  it('flushAll sends a pending merged delta', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = makeIo();
    const emitter = makeEmitter(io);
    emitter.profileUpdated({ profile: profile({ a: 'must' }, 'u1'), user: {}, pickChange: { set: { a: 'must' }, remove: [] }, prevUpdatedAt: 'u0' });
    await advance(t, 0);
    emitter.profileUpdated({ profile: profile({ a: 'must', b: 'want' }, 'u2'), user: {}, pickChange: { set: { b: 'want' }, remove: [] }, prevUpdatedAt: 'u1' });
    await emitter.flushAll();

    assert.deepEqual(deltaFrames(io).map((e) => e.body.picksDelta.set), [{ a: 'must' }, { b: 'want' }]);
  });
});
