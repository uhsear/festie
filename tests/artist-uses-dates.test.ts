import 'dotenv/config';
/**
 * artistUses reads each festival's first and last day once per festival (a LATERAL join), ignoring
 * days with an empty date. Needs TEST_DATABASE_URL.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { artistUses } from '../lib/db/stores/artists-helpers';
import { seedFestival, skip, withPool } from './_artist-helpers';
import { ensureTestSchema, TEST_DATABASE_URL } from './_test-schema';

const PREFIX = 'uses-dates-';
const ARTIST = `${PREFIX}artist`;
const OTHER = `${PREFIX}other`;
const festivalIds = ['late', 'early', 'blank', 'mixed'].map((name) => `${PREFIX}${name}`);

const set = (id: string, artist: string) => ({ id: `${id}-set`, artist, artists: [{ id: artist, name: artist }] });

async function cleanUp() {
  await withPool(async (pool) => {
    await pool.query('DELETE FROM festival_sets WHERE festival_id = ANY($1)', [festivalIds]);
    await pool.query('DELETE FROM festival_days WHERE festival_id = ANY($1)', [festivalIds]);
    await pool.query('DELETE FROM festival_stages WHERE festival_id = ANY($1)', [festivalIds]);
    await pool.query('DELETE FROM festivals WHERE id = ANY($1)', [festivalIds]);
  });
}

describe('artistUses dates', { skip }, () => {
  before(async () => {
    await ensureTestSchema(TEST_DATABASE_URL as string);
    await cleanUp();
    await withPool(async (pool) => {
      const [late, early, blank, mixed] = festivalIds as [string, string, string, string];
      // Three days, inserted out of order: first and last must be the min and max date.
      await seedFestival(pool, { id: late, date: '2099-09-02', sets: [set(late, ARTIST)] });
      await pool.query(`INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, 1, 'Sat', '2099-09-04'), ($1, 2, 'Sun', '2099-09-03')`, [late]);
      await seedFestival(pool, { id: early, date: '2099-08-21', sets: [set(early, ARTIST)] });
      // Only an empty date: both dates are null and the festival sorts last.
      await seedFestival(pool, { id: blank, date: '', sets: [set(blank, ARTIST), set(`${blank}-b`, OTHER)] });
      // An empty date next to a real one is ignored.
      await seedFestival(pool, { id: mixed, date: '', sets: [set(mixed, OTHER)] });
      await pool.query(`INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, 1, 'Sat', '2099-07-10')`, [mixed]);
    });
  });
  after(cleanUp);

  test('an artist on several festivals gets first and last dates, newest first, undated last', async () => {
    const uses = await withPool((pool) => artistUses(pool, [ARTIST]));
    const rows = (uses.get(ARTIST) ?? []).map((u) => [u.festivalId, u.firstDate, u.lastDate]);
    assert.deepEqual(rows, [
      [festivalIds[0], '2099-09-02', '2099-09-04'],
      [festivalIds[1], '2099-08-21', '2099-08-21'],
      [festivalIds[2], null, null],
    ]);
  });

  test('an empty day date does not count as a date', async () => {
    const uses = await withPool((pool) => artistUses(pool, [OTHER]));
    const rows = (uses.get(OTHER) ?? []).map((u) => [u.festivalId, u.firstDate, u.lastDate]);
    assert.deepEqual(rows, [
      [festivalIds[3], '2099-07-10', '2099-07-10'],
      [festivalIds[2], null, null],
    ]);
  });
});
