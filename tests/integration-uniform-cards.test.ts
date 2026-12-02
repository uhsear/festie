// Picking an act before it has a stage or a time, against a real database: the pick is an interest
// mark with a priority, and it becomes a real pick at that priority when an admin adds the set. Edits
// to the set's time keep the pick, and conflicts compute once times exist.
import { afterEach, describe, test } from 'node:test';
import { assert, Pool, startServer, loginAdmin, registerUser, joinFestivalProfile } from './_integration-helpers';
import { detectConflicts } from '../packages/shared/src/utils/conflicts';
import type { TestServer } from './_boot-server';

const servers: TestServer[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close();
});

/** Retries until the check passes: conversion runs after the response. */
async function until<T>(check: () => Promise<T | false | undefined | null>, label: string): Promise<T> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function setup() {
  const server = await startServer();
  servers.push(server);
  const admin = await loginAdmin(server);
  const pool = new Pool({ connectionString: server.databaseUrl });
  const origClose = server.close;
  server.close = async () => {
    await pool.end();
    await origClose();
  };
  const festival = async () =>
    (await server.request.get('/api/v1/admin/festivals/fest-1').set('x-user-token', admin).expect(200)).body.data;
  const putFestival = (body: Record<string, unknown>) =>
    server.request.put('/api/v1/admin/festivals/fest-1').set('x-user-token', admin).send(body);

  await putFestival({
    expectedUpdatedAt: (await festival()).updatedAt,
    lineup: ['Nova', 'Orbit', 'Tba Act'].map((name) => ({ artists: [{ name, links: {} }] })),
  }).expect(200);
  const lineup: any[] = (await festival()).lineup;
  const entry = (name: string) => lineup.find((e) => e.artists[0].name === name).id as string;

  /** Adds or replaces sets on Friday (day 0), keeping every other set and its id. */
  const saveFridaySets = async (sets: Record<string, unknown>[]) => {
    const current = await festival();
    const ids = new Set(sets.map((s) => s.id));
    const days = current.days.map((day: any, index: number) =>
      index === 0 ? { ...day, sets: [...day.sets.filter((s: any) => !ids.has(s.id)), ...sets] } : day,
    );
    await putFestival({ name: current.name, stages: current.stages, days }).expect(200);
  };

  const account = await registerUser(server, 'alice');
  const profile = await joinFestivalProfile(server, account.token);
  const put = (body: Record<string, unknown>) =>
    server.request.put(`/api/v1/profiles/${profile.id}`).set('x-user-token', account.token).send(body);
  const marks = async () =>
    (await pool.query('SELECT interests_json FROM festival_profiles WHERE id = $1', [profile.id])).rows[0].interests_json;
  const dbPicks = async (): Promise<Record<string, string>> =>
    Object.fromEntries(
      (await pool.query('SELECT set_id, priority FROM festival_profile_picks WHERE profile_id = $1', [profile.id])).rows.map(
        (r: any) => [r.set_id, r.priority],
      ),
    );
  /** The Friday clashes among the picks, computed by the same shared rule the apps use. */
  const fridayClashes = async () => {
    const picks = await dbPicks();
    const sets = (await festival()).days[0].sets.map((s: any) => ({ ...s, dayIndex: 0 }));
    return detectConflicts(sets, (id) => picks[id] as any).map((c) => [c.setA.id, c.setB.id].sort());
  };
  return { entry, put, marks, dbPicks, saveFridaySets, fridayClashes };
}

describe('Integration: uniform cards (pick before stage and time)', { concurrency: 1 }, () => {
  test('an untimed act is picked, the pick carries over when the set lands, survives a time edit, and clashes', async () => {
    const { entry, put, marks, dbPicks, saveFridaySets, fridayClashes } = await setup();

    // 1. Pick an act that has no stage and no time: a mark with the priority, no pick row yet.
    const picked = await put({ interestPriority: { [entry('Nova')]: 'must' } }).expect(200);
    assert.deepEqual(picked.body.data.interests[entry('Nova')], { state: 'open', priority: 'must' });
    assert.deepEqual(await dbPicks(), {});

    // 2. The admin adds the stage and time later: the mark converts to a pick at the same priority.
    await saveFridaySets([{ id: 'set-nova', artist: 'Nova', stageId: 'main', startTime: '20:00', endTime: '21:00' }]);
    const converted = await until(async () => {
      const m = await marks();
      return m[entry('Nova')]?.state === 'converted' && m;
    }, 'Nova to convert');
    assert.deepEqual(converted[entry('Nova')].sets, ['set-nova']);
    assert.equal(converted[entry('Nova')].priority, 'must');
    assert.deepEqual(await dbPicks(), { 'set-nova': 'must' });

    // 3. Moving the set in place keeps the pick.
    await saveFridaySets([{ id: 'set-nova', artist: 'Nova', stageId: 'main', startTime: '22:00', endTime: '23:00' }]);
    assert.deepEqual(await dbPicks(), { 'set-nova': 'must' });

    // 4. A second act picked before its time: no clash until its set lands over Nova's.
    await put({ interestPriority: { [entry('Orbit')]: 'want-to-see' } }).expect(200);
    assert.deepEqual(await fridayClashes(), []);
    await saveFridaySets([{ id: 'set-orbit', artist: 'Orbit', stageId: 'forest', startTime: '22:30', endTime: '23:30' }]);
    await until(async () => (await dbPicks())['set-orbit'], 'Orbit to convert');
    assert.deepEqual(await dbPicks(), { 'set-nova': 'must', 'set-orbit': 'want-to-see' });
    assert.deepEqual(await fridayClashes(), [['set-nova', 'set-orbit']]);
  });

  test('a set with a stage and no time takes a pick directly, which survives when its time is added', async () => {
    const { put, dbPicks, saveFridaySets, fridayClashes } = await setup();
    await saveFridaySets([{ id: 'set-tba', artist: 'Tba Act', stageId: 'forest' }]);
    await put({ pickDeltas: { 'set-tba': 'maybe', 'set-a': 'must' } }).expect(200);
    // An untimed pick never clashes.
    assert.deepEqual(await fridayClashes(), []);

    await saveFridaySets([{ id: 'set-tba', artist: 'Tba Act', stageId: 'forest', startTime: '09:00', endTime: '10:15' }]);
    assert.equal((await dbPicks())['set-tba'], 'maybe');
    assert.deepEqual(await fridayClashes(), [['set-a', 'set-tba']]);
  });

  test('mark deltas replay safely: the same body twice is a no-op, a priority change keeps the state, remove wins', async () => {
    const { entry, put, marks } = await setup();
    const nova = entry('Nova');
    const body = { interestAdd: [nova], interestPriority: { [nova]: 'maybe' } };
    await put(body).expect(200);
    await put(body).expect(200);
    assert.deepEqual((await marks())[nova], { state: 'open', priority: 'maybe' });

    await put({ interestPriority: { [nova]: 'must' } }).expect(200);
    assert.deepEqual((await marks())[nova], { state: 'open', priority: 'must' });

    // An old client that only sends interestAdd keeps today's want-to-see default (no priority field).
    await put({ interestAdd: [entry('Orbit')] }).expect(200);
    assert.deepEqual((await marks())[entry('Orbit')], { state: 'open' });

    await put({ interestPriority: { [nova]: 'want-to-see', 'lu-not-in-lineup': 'must' }, interestRemove: [nova] }).expect(200);
    const after = await marks();
    assert.equal(after[nova], undefined);
    assert.equal(after['lu-not-in-lineup'], undefined);
  });

  test('interestPriority is validated', async () => {
    const { entry, put } = await setup();
    await put({ interestPriority: {} }).expect(400);
    await put({ interestPriority: { [entry('Nova')]: 'top' } }).expect(400);
  });
});
