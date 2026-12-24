import 'dotenv/config';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { createModerationStore } from '../lib/db/stores/moderation';
import { createCrewStatusStore } from '../lib/db/stores/crews-status';
import { createActivityStore } from '../lib/db/stores/activity';
import createPollsStore from '../lib/db/stores/polls';
import { createCrewRidesStore } from '../lib/db/stores/crews-rides';
import { createCrewPackingStore } from '../lib/db/stores/crews-packing';
import createCrewsStore from '../lib/db/stores/crews';
import { createRatingsStore } from '../lib/db/stores/ratings';
import { ensureTestSchema, TEST_DATABASE_URL, skip } from './_test-schema';

describe('blocked users are hidden from the blocker only', { skip }, () => {
  let pool: Pool;
  const run = `hd${Date.now()}`;
  const [a, b, c] = [`${run}a`, `${run}b`, `${run}c`];
  const crewId = `${run}crew`;
  const festId = `${run}f`;
  let moderation: ReturnType<typeof createModerationStore>;
  let status: ReturnType<typeof createCrewStatusStore>;
  let activity: ReturnType<typeof createActivityStore>;
  let polls: ReturnType<typeof createPollsStore>;
  let rides: ReturnType<typeof createCrewRidesStore>;
  let packing: ReturnType<typeof createCrewPackingStore>;
  let crews: ReturnType<typeof createCrewsStore>['crews'];
  let ratings: ReturnType<typeof createRatingsStore>;

  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
    moderation = createModerationStore(pool);
    status = createCrewStatusStore(pool);
    activity = createActivityStore(pool);
    polls = createPollsStore(pool, {});
    rides = createCrewRidesStore(pool);
    packing = createCrewPackingStore(pool);
    crews = createCrewsStore(pool, {}).crews;
    ratings = createRatingsStore(pool);
    for (const id of [a, b, c]) {
      await pool.query(`INSERT INTO users (id, username, password_hash, created_at) VALUES ($1::text, $1::text, 'x', NOW())`, [id]);
    }
    await pool.query(`INSERT INTO festivals (id, name) VALUES ($1, 'Hidden Fest')`, [festId]);
    await pool.query(`INSERT INTO festival_stages (festival_id, id, name) VALUES ($1, 'main', 'Main')`, [festId]);
    await pool.query(`INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id) VALUES ($1, $2, 0, 'Alpha', 'main')`, [`${run}set`, festId]);
    await pool.query(`INSERT INTO crews (id, festival_id, name, created_by) VALUES ($1, $2, 'Crew', $3)`, [crewId, festId, a]);
    await pool.query(`INSERT INTO crew_members (crew_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'member'), ($1, $4, 'member')`, [crewId, a, b, c]);
    for (const id of [a, b, c]) {
      await status.upsert({ crewId, userId: id, status: 'here' });
      await activity.log({ crewId, userId: id, type: 'note', detail: id });
      await polls.create({ crewId, createdBy: id, question: `q-${id}`, options: ['x', 'y'], closesAt: null });
      await rides.create({ id: `${id}-ride`, crewId, createdBy: id, driver: id });
      await packing.create({ id: `${id}-item`, crewId, createdBy: id, label: id });
      await pool.query(`INSERT INTO festival_profiles (id, festival_id, user_id, picks_json) VALUES ($1, $2, $3, $4)`, [`${id}-profile`, festId, id, { [`${run}set`]: 'must' }]);
      await ratings.upsert(id, `${run}set`, 5);
    }
    await moderation.block(a, b);
  });

  after(async () => {
    for (const table of ['crew_activity', 'crew_member_status', 'crew_polls', 'crew_ride_offers', 'crew_packing_items', 'crew_members']) {
      await pool.query(`DELETE FROM ${table} WHERE crew_id = $1`, [crewId]);
    }
    await pool.query('DELETE FROM user_blocks WHERE blocker_id = ANY($1)', [[a, b, c]]);
    await pool.query('DELETE FROM crews WHERE id = $1', [crewId]);
    for (const table of ['festival_profiles', 'festival_sets', 'festival_stages']) {
      await pool.query(`DELETE FROM ${table} WHERE festival_id = $1`, [festId]);
    }
    await pool.query('DELETE FROM festivals WHERE id = $1', [festId]);
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [[a, b, c]]);
    await pool.end();
  });

  async function authorsFor(viewer?: string) {
    return {
      status: (await status.listByCrew(crewId, viewer)).map((r: any) => r.user_id).sort(),
      activity: (await activity.getByCrew(crewId, {}, viewer)).items.map((r: any) => r.user_id).sort(),
      polls: (await polls.listByCrew(crewId, viewer)).map((r: any) => r.created_by).sort(),
      rides: (await rides.listByCrew(crewId, viewer)).map((r: any) => r.created_by).sort(),
      packing: (await packing.listByCrew(crewId, viewer)).map((r: any) => r.created_by).sort(),
      overlap: (await crews.getCrewPickOverlap(festId, crewId, viewer)).map((r: any) => r.userId).sort(),
      ratings: (await ratings.getCrewRatings(crewId, festId, { viewerId: viewer })).items.map((r: any) => r.userId).sort(),
    };
  }

  test('the blocker no longer sees the blocked user in any of the lists', async () => {
    const seen = await authorsFor(a);
    for (const list of Object.values(seen)) assert.deepEqual(list, [a, c]);
  });

  test('a third member still sees the blocked user', async () => {
    const seen = await authorsFor(c);
    for (const list of Object.values(seen)) assert.deepEqual(list, [a, b, c]);
  });

  test("posts are one-way: the blocked user still sees the blocker's posts, but not the blocker's status", async () => {
    const { status: statuses, ...posts } = await authorsFor(b);
    for (const list of Object.values(posts)) assert.deepEqual(list, [a, b, c]);
    // A status can carry a position, so it is hidden both ways.
    assert.deepEqual(statuses, [b, c]);
  });

  test('no viewer means no filter', async () => {
    const seen = await authorsFor();
    for (const list of Object.values(seen)) assert.deepEqual(list, [a, b, c]);
  });

  test('unblock restores the rows', async () => {
    await moderation.unblock(a, b);
    const seen = await authorsFor(a);
    for (const list of Object.values(seen)) assert.deepEqual(list, [a, b, c]);
    await moderation.block(a, b);
  });

  // Runs last: it adds activity rows that the earlier list assertions do not expect.
  test("a blocked member's SOS rows stay visible in the activity feed", async () => {
    await activity.log({ crewId, userId: b, type: 'sos_raised', detail: 'help' });
    await activity.log({ crewId, userId: b, type: 'sos_cleared', detail: 'ok' });
    const types = (await activity.getByCrew(crewId, {}, a)).items.filter((r: any) => r.user_id === b).map((r: any) => r.type).sort();
    assert.deepEqual(types, ['sos_cleared', 'sos_raised']);
  });

  test('an SOS from the blocker stays hidden from the member they blocked (owner decision 3)', async () => {
    await activity.log({ crewId, userId: a, type: 'sos_raised', detail: 'help' });
    const sosFrom = async (viewer: string) =>
      (await activity.getByCrew(crewId, {}, viewer)).items.filter((r: any) => r.user_id === a && r.type === 'sos_raised').length;
    assert.equal(await sosFrom(b), 0);
    assert.equal(await sosFrom(c), 1);
  });

  test("someone else's clear of the blocker's SOS is hidden from the member they blocked too", async () => {
    await pool.query('UPDATE users SET display_name = $2 WHERE id = $1', [a, `${a} Shown`]);
    for (const detail of [a, `${a} Shown`, b]) await activity.log({ crewId, userId: c, type: 'sos_cleared', detail });
    const clearedFor = async (viewer: string) =>
      (await activity.getByCrew(crewId, {}, viewer)).items.filter((r: any) => r.user_id === c && r.type === 'sos_cleared').map((r: any) => r.detail).sort();
    assert.deepEqual(await clearedFor(b), [b]);
    assert.deepEqual(await clearedFor(c), [a, `${a} Shown`, b]);
    assert.deepEqual(await clearedFor(a), [a, `${a} Shown`, b]);
  });
});
