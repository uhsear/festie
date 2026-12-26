import 'dotenv/config';
/**
 * Festival days are stored and shown in date order, and whatever points to a day by its position (the crew's day
 * answers, a set's "moved from" day, the undo of a lineup import) keeps pointing to the same day.
 * Needs TEST_DATABASE_URL.
 */

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { skip } from './_test-schema';
import type { TestServer } from './_boot-server';

const h: any = skip ? null : await import('./_integration-helpers');
const o: any = skip ? null : await import('./_organizer-helpers');

const servers: TestServer[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close();
});

const ADMIN_FEST = '/api/v1/admin/festivals/fest-1';
const setOn = (id: string, artist: string, startTime = '10:00', endTime = '11:00') => ({ id, artist, stageId: 'main', startTime, endTime });
const THU = { label: 'Thursday', date: '2026-06-04', sets: [setOn('set-thu', 'Theta')] };

async function boot(seed?: any[]) {
  const server: TestServer = await h.startServer(
    { AUTH_RATE_LIMIT_MAX: 1000 },
    seed &&
      (async () => {
        await h.truncateAllTables(h.TEST_DATABASE_URL);
        await h.seedTestData(h.TEST_DATABASE_URL, seed);
      }),
  );
  servers.push(server);
  return { server, admin: o.as(server, await h.loginAdmin(server)) };
}

/** Alice owns a crew on fest-1 with Bob. Bob answers Friday going, Saturday no. */
async function crewWithAnswers(server: TestServer) {
  const [alice, bob] = [await h.registerUser(server, 'alice'), await h.registerUser(server, 'bob')];
  for (const u of [alice, bob]) await h.joinFestivalProfile(server, u.token, 'fest-1');
  const crew = (await o.as(server, alice.token).post('/api/v1/crews', { name: 'Days Crew', festivalId: 'fest-1' }).expect(201)).body.data;
  const asBob = o.as(server, bob.token);
  await asBob.post('/api/v1/crews/join', { inviteCode: crew.inviteCode }).expect(200);
  return {
    answer: (days: any[]) => asBob.put(`/api/v1/crews/${crew.id}/days`, { days }).expect(200),
    /** Bob's answers by day name, as a crewmate sees them on the festival the server sends. */
    async byDay() {
      const days = (await asBob.get('/api/v1/festivals/fest-1').expect(200)).body.data.days;
      const answers = (await asBob.get(`/api/v1/crews/${crew.id}/days`).expect(200)).body.data.days;
      return Object.fromEntries(answers.map((a: any) => [days[a.dayIndex]?.label ?? `gone ${a.dayIndex}`, a.answer]));
    },
    crew,
    bob,
  };
}
const FRI_SAT = [
  { dayIndex: 0, answer: 'going' },
  { dayIndex: 1, answer: 'no' },
];

const savedDays = async (admin: any) => (await admin.get(ADMIN_FEST).expect(200)).body.data.days;
const labels = (days: any[]) => days.map((d) => d.label);

describe('festival days in date order', { skip }, () => {
  test('a day added last with the earliest date is stored and shown first, with its sets', async () => {
    const { server, admin } = await boot();
    await admin.put(ADMIN_FEST, { days: [...(await savedDays(admin)), THU] }).expect(200);
    const festival = (await o.as(server).get('/api/v1/festivals/fest-1').expect(200)).body.data;
    assert.deepEqual(labels(festival.days), ['Thursday', 'Friday', 'Saturday']);
    assert.deepEqual(festival.days.map((d: any) => d.sets[0].artist), ['Theta', 'Alpha', 'Delta']);
  });

  test('a day without a date keeps its place', async () => {
    const { admin } = await boot();
    const [fri, sat] = await savedDays(admin);
    await admin.put(ADMIN_FEST, { days: [{ label: 'Early camping', sets: [] }, sat, fri] }).expect(200);
    assert.deepEqual(labels(await savedDays(admin)), ['Early camping', 'Friday', 'Saturday']);
  });

  test("a crew member's day answers stay on their days when a day is added before them or removed", async () => {
    const { server, admin } = await boot();
    const { answer, byDay } = await crewWithAnswers(server);
    await answer(FRI_SAT);
    await admin.put(ADMIN_FEST, { days: [...(await savedDays(admin)), THU] }).expect(200);
    assert.deepEqual(await byDay(), { Friday: 'going', Saturday: 'no' });

    // Friday goes. Its answer goes with it, and Saturday's answer does not move onto Friday's place.
    await admin.put(ADMIN_FEST, { days: (await savedDays(admin)).filter((d: any) => d.label !== 'Friday') }).expect(200);
    assert.deepEqual(await byDay(), { Saturday: 'no' });
  });

  test('a day whose date is corrected keeps its answers, and a day that replaces another gets none', async () => {
    const { server, admin } = await boot();
    const { answer, byDay } = await crewWithAnswers(server);
    await answer(FRI_SAT);
    const [fri, sat] = await savedDays(admin);
    await admin.put(ADMIN_FEST, { days: [{ ...fri, date: '2026-06-12' }, sat] }).expect(200);
    assert.deepEqual(await byDay(), { Saturday: 'no', Friday: 'going' });

    await admin.put(ADMIN_FEST, { days: [THU, (await savedDays(admin)).find((d: any) => d.label === 'Friday')] }).expect(200);
    assert.deepEqual(await byDay(), { Friday: 'going' });
  });

  test('a crew whose answers moved is told to read them again', async () => {
    const { server, admin } = await boot();
    const { answer, crew, bob } = await crewWithAnswers(server);
    await answer(FRI_SAT);
    const socket = h.connectSocket(server.baseUrl, { auth: { token: bob.token } });
    try {
      await h.waitForEvent(socket, 'connect');
      await new Promise((resolve) => socket.emit('join:crew', { crewId: crew.id }, resolve));
      const told = h.waitForEvent(socket, 'crew:updated', (p: any) => (p.crewId ?? p.id) === crew.id);
      await admin.put(ADMIN_FEST, { days: [...(await savedDays(admin)), THU] }).expect(200);
      await told;
    } finally {
      socket.close();
    }
  });

  test('a festival stored out of order stays as it is until a save puts it in order, with its answers and its moved mark', async () => {
    const [fixture] = h.createFestivalFixture();
    const old = { ...fixture, days: [...fixture.days, THU] };
    const { server, admin } = await boot([old]);
    const { byDay, crew, bob } = await crewWithAnswers(server);
    // Written as the old order stored them: Friday 0, Saturday 1, Thursday 2.
    await o.sql(server, "UPDATE festival_days SET day_index = day_index + 10 WHERE festival_id = 'fest-1'");
    await o.sql(server, "UPDATE festival_days SET day_index = CASE label WHEN 'Friday' THEN 0 WHEN 'Saturday' THEN 1 ELSE 2 END WHERE festival_id = 'fest-1'");
    await o.sql(
      server,
      "UPDATE festival_sets SET day_index = CASE id WHEN 'set-thu' THEN 2 WHEN 'set-d' THEN 1 ELSE 0 END WHERE festival_id = 'fest-1'",
    );
    await o.sql(server, `UPDATE festival_sets SET moved_at = NOW(), moved_from = '{"dayIndex":0,"stageId":"main","start":"09:00","end":"10:00"}' WHERE id = 'set-d'`);
    await o.sql(server, "INSERT INTO crew_member_days (crew_id, user_id, day_index, answer) VALUES ($1, $2, 0, 'going'), ($1, $2, 1, 'no')", [crew.id, bob.user.id]);
    // A write without days drops the festival cache. Neither it nor the next load changes the stored order.
    await admin.put(ADMIN_FEST, { mapConfig: null }).expect(200);
    const stored = await savedDays(admin);
    assert.deepEqual(labels(stored), ['Friday', 'Saturday', 'Thursday']);
    assert.deepEqual(await byDay(), { Friday: 'going', Saturday: 'no' });

    await admin.put(ADMIN_FEST, { days: stored }).expect(200);
    const festival = (await o.as(server, bob.token).get('/api/v1/festivals/fest-1').expect(200)).body.data;
    assert.deepEqual(labels(festival.days), ['Thursday', 'Friday', 'Saturday']);
    assert.deepEqual(await byDay(), { Friday: 'going', Saturday: 'no' });
    const moved = festival.days[2].sets.find((s: any) => s.id === 'set-d');
    assert.equal(festival.days[moved.movedFrom.dayIndex].label, 'Friday');
  });

  test('the undo of an import still works after an earlier day was added', async () => {
    const { admin } = await boot();
    const imported = await admin
      .post(`${ADMIN_FEST}/import-lineup`, {
        rows: [{ row: 2, artist: 'Sunday Act', stage: 'Main Stage', day: 'Sunday', date: '2026-06-07', startTime: '20:00', endTime: '21:00' }],
        createMissing: true,
        skipSpotify: true,
      })
      .expect(200);
    await admin.put(ADMIN_FEST, { days: [...(await savedDays(admin)), THU] }).expect(200);
    const undone = await admin.post(`${ADMIN_FEST}/imports/${imported.body.data.result.importId}/undo`, {}).expect(200);
    assert.deepEqual(undone.body.data.kept, []);
    assert.deepEqual(labels(await savedDays(admin)), ['Thursday', 'Friday', 'Saturday']);
  });

  test('a set on a day without a row is not deleted by a save that reorders the days', async () => {
    const { server, admin } = await boot();
    const { bob } = await crewWithAnswers(server);
    await o.sql(server, "UPDATE festival_sets SET day_index = 9 WHERE id = 'set-d'");
    await o.sql(
      server,
      "INSERT INTO festival_profile_picks (profile_id, set_id, priority) SELECT id, 'set-d', 'must' FROM festival_profiles WHERE user_id = $1",
      [bob.user.id],
    );
    // A write without days drops the festival cache, so the save below starts from the days as they are stored now.
    await admin.put(ADMIN_FEST, { mapConfig: null }).expect(200);
    const state = async () =>
      (
        await o.sql(
          server,
          `SELECT s.id, s.day_index, (SELECT COUNT(*)::int FROM festival_profile_picks p WHERE p.set_id = s.id) AS picks,
             (SELECT array_agg(label ORDER BY day_index) FROM festival_days WHERE festival_id = 'fest-1') AS days
           FROM festival_sets s WHERE s.festival_id = 'fest-1' ORDER BY s.id`,
        )
      ).rows;
    const before = await state();
    assert.deepEqual(before.filter((s: any) => s.id === 'set-d').map((s: any) => [s.day_index, s.picks]), [[9, 1]]);

    // The form never showed the set, so the save is refused instead of dropping it.
    const refused = await admin.put(ADMIN_FEST, { days: [...(await savedDays(admin)), THU] }).expect(409);
    assert.equal(refused.body.error.code, 'FESTIVAL_CHANGED');
    assert.deepEqual(await state(), before);
  });

  test('an answer and an import record that name a day without a row cost no set when a save reorders the days', async () => {
    const { server, admin } = await boot();
    const { answer, byDay, crew, bob } = await crewWithAnswers(server);
    await answer(FRI_SAT);
    const imported = await admin
      .post(`${ADMIN_FEST}/import-lineup`, {
        rows: [{ row: 2, artist: 'Sunday Act', stage: 'Main Stage', day: 'Sunday', date: '2026-06-07', startTime: '20:00', endTime: '21:00' }],
        createMissing: true,
        skipSpotify: true,
      })
      .expect(200);
    await o.sql(server, "INSERT INTO crew_member_days (crew_id, user_id, day_index, answer) VALUES ($1, $2, 9, 'going')", [crew.id, bob.user.id]);
    await o.sql(
      server,
      "UPDATE lineup_imports SET created_day_indexes = '{9}', updated_sets = (SELECT jsonb_agg(i || '{\"dayIndex\":9}') FROM jsonb_array_elements(updated_sets) i)",
    );
    const setIds = async () => (await o.sql(server, "SELECT id FROM festival_sets WHERE festival_id = 'fest-1' ORDER BY id")).rows.map((r: any) => r.id);
    const before = await setIds();

    await admin.put(ADMIN_FEST, { days: [...(await savedDays(admin)), THU] }).expect(200);
    assert.deepEqual(await setIds(), [...before, 'set-thu'].sort());
    assert.deepEqual(await byDay(), { Friday: 'going', Saturday: 'no' });

    // The record does not know the set's day, so the undo keeps the set and its day.
    const undone = await admin.post(`${ADMIN_FEST}/imports/${imported.body.data.result.importId}/undo`, {}).expect(200);
    assert.deepEqual(undone.body.data.kept.map((k: any) => [k.artist, k.reason]), [['Sunday Act', 'edited']]);
    assert.deepEqual(await setIds(), [...before, 'set-thu'].sort());
    assert.deepEqual(labels(await savedDays(admin)), ['Thursday', 'Friday', 'Saturday', 'Sunday']);
  });
});
