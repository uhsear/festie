import type { TestServer } from './_boot-server';
import { afterEach, describe, test } from 'node:test';
import {
  assert,
  Pool,
  TEST_DATABASE_URL,
  startServer,
  registerUser,
  joinFestivalProfile,
  TRUSTED_MUTATION_HEADER,
} from './_integration-helpers';
import { createReengagementTriggers } from '../lib/notifications/reengagement';

const servers: TestServer[] = [];

async function savePicks(server: TestServer, token: string, profileId: string, picks: Record<string, string>) {
  await server.request.put(`/api/v1/profiles/${profileId}`).set('x-user-token', token).send({ picks }).expect(200);
}

async function createCrew(server: TestServer, token: string) {
  const res = await server.request
    .post('/api/v1/crews')
    .set('x-user-token', token)
    .set(TRUSTED_MUTATION_HEADER, '1')
    .send({ name: `Crew ${Date.now()}`, festivalId: 'fest-1' })
    .expect(201);
  return res.body.data;
}

async function joinCrew(server: TestServer, token: string, inviteCode: string) {
  await server.request
    .post('/api/v1/crews/join')
    .set('x-user-token', token)
    .set(TRUSTED_MUTATION_HEADER, '1')
    .send({ inviteCode })
    .expect(200);
}

async function getWrap(server: TestServer, token: string, query = '') {
  const res = await server.request.get(`/api/v1/ratings/wrap/fest-1${query}`).set('x-user-token', token).expect(200);
  return res.body.data;
}

async function markCaught(server: TestServer, token: string, setId: string, caught: boolean | null) {
  return server.request.put(`/api/v1/ratings/${setId}/caught`).set('x-user-token', token).send({ caught }).expect(200);
}

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await server?.close();
  }
});

describe('Integration — Ratings', { concurrency: 1 }, () => {
  test('creates a rating for a set, retrieves it by festival, then deletes it', async () => {
    const server = await startServer();
    servers.push(server);

    const alice = await registerUser(server, 'ratings-alice-' + Date.now());
    await joinFestivalProfile(server, alice.token);

    // Create rating for set-a (exists in seed data as part of fest-1)
    const createRes = await server.request
      .post('/api/v1/ratings/set-a')
      .set('x-user-token', alice.token)
      .send({ rating: 5, note: 'Amazing show!' })
      .expect(200);

    assert.equal(createRes.body.error, null);
    assert.equal(createRes.body.data.rating, 5);
    assert.equal(createRes.body.data.note, 'Amazing show!');
    assert.equal(createRes.body.data.setId, 'set-a');

    // Retrieve ratings for the festival
    const listRes = await server.request
      .get('/api/v1/ratings/festival/fest-1')
      .set('x-user-token', alice.token)
      .expect(200);

    assert.equal(listRes.body.error, null);
    assert.ok(Array.isArray(listRes.body.data.ratings));
    assert.equal(listRes.body.data.ratings.length, 1);
    assert.equal(listRes.body.data.ratings[0].setId, 'set-a');
    assert.equal(listRes.body.data.ratings[0].rating, 5);

    // Delete the rating
    const deleteRes = await server.request
      .delete('/api/v1/ratings/set-a')
      .set('x-user-token', alice.token)
      .expect(200);

    assert.equal(deleteRes.body.error, null);
    assert.equal(deleteRes.body.data.deleted, true);

    // Verify deletion
    const afterDelete = await server.request
      .get('/api/v1/ratings/festival/fest-1')
      .set('x-user-token', alice.token)
      .expect(200);

    assert.equal(afterDelete.body.data.ratings.length, 0);
  });

  test('upserts a rating when the same set is rated again', async () => {
    const server = await startServer();
    servers.push(server);

    const bob = await registerUser(server, 'ratings-bob-' + Date.now());
    await joinFestivalProfile(server, bob.token);

    // Create initial rating
    await server.request
      .post('/api/v1/ratings/set-b')
      .set('x-user-token', bob.token)
      .send({ rating: 3 })
      .expect(200);

    // Update rating for the same set
    const upsertRes = await server.request
      .post('/api/v1/ratings/set-b')
      .set('x-user-token', bob.token)
      .send({ rating: 5, note: 'Changed my mind, was great!' })
      .expect(200);

    assert.equal(upsertRes.body.data.rating, 5);
    assert.equal(upsertRes.body.data.note, 'Changed my mind, was great!');

    // Verify only one rating exists for that set
    const listRes = await server.request
      .get('/api/v1/ratings/festival/fest-1')
      .set('x-user-token', bob.token)
      .expect(200);

    assert.equal(listRes.body.data.ratings.length, 1);
    assert.equal(listRes.body.data.ratings[0].rating, 5);
  });

  test('requires authentication for rating endpoints', async () => {
    const server = await startServer();
    servers.push(server);

    // POST without auth
    await server.request
      .post('/api/v1/ratings/set-a')
      .send({ rating: 4 })
      .expect(401);

    // GET user ratings without auth
    await server.request
      .get('/api/v1/ratings/festival/fest-1')
      .expect(401);

    // DELETE without auth
    await server.request
      .delete('/api/v1/ratings/set-a')
      .expect(401);
  });

  test('rejects invalid rating values', async () => {
    const server = await startServer();
    servers.push(server);

    const charlie = await registerUser(server, 'ratings-charlie-' + Date.now());
    await joinFestivalProfile(server, charlie.token);

    // Rating too low (0)
    const tooLow = await server.request
      .post('/api/v1/ratings/set-a')
      .set('x-user-token', charlie.token)
      .send({ rating: 0 });
    assert.ok(tooLow.status >= 400, 'Rating of 0 should be rejected');

    // Rating too high (6)
    const tooHigh = await server.request
      .post('/api/v1/ratings/set-a')
      .set('x-user-token', charlie.token)
      .send({ rating: 6 });
    assert.ok(tooHigh.status >= 400, 'Rating of 6 should be rejected');

    // Non-integer rating
    const nonInt = await server.request
      .post('/api/v1/ratings/set-a')
      .set('x-user-token', charlie.token)
      .send({ rating: 3.5 });
    assert.ok(nonInt.status >= 400, 'Non-integer rating should be rejected');

    // Missing rating field
    const missing = await server.request
      .post('/api/v1/ratings/set-a')
      .set('x-user-token', charlie.token)
      .send({ note: 'no rating' });
    assert.ok(missing.status >= 400, 'Missing rating should be rejected');
  });

  test('returns 404 when rating a nonexistent set', async () => {
    const server = await startServer();
    servers.push(server);

    const dave = await registerUser(server, 'ratings-dave-' + Date.now());
    await joinFestivalProfile(server, dave.token);

    const res = await server.request
      .post('/api/v1/ratings/nonexistent-set-' + Date.now())
      .set('x-user-token', dave.token)
      .send({ rating: 4 });

    assert.equal(res.status, 404);
  });

  test('aggregate ratings endpoint returns data for all users', async () => {
    const server = await startServer();
    servers.push(server);

    const user1 = await registerUser(server, 'ratings-agg1-' + Date.now());
    const user2 = await registerUser(server, 'ratings-agg2-' + Date.now());
    await joinFestivalProfile(server, user1.token);
    await joinFestivalProfile(server, user2.token);

    // Both users rate set-c
    await server.request
      .post('/api/v1/ratings/set-c')
      .set('x-user-token', user1.token)
      .send({ rating: 4 })
      .expect(200);

    await server.request
      .post('/api/v1/ratings/set-c')
      .set('x-user-token', user2.token)
      .send({ rating: 2 })
      .expect(200);

    // Aggregate endpoint is public (no auth required)
    const aggRes = await server.request
      .get('/api/v1/ratings/festival/fest-1/all')
      .expect(200);

    assert.equal(aggRes.body.error, null);
    const setCRating = aggRes.body.data.ratings.find((r: any) => r.setId === 'set-c');
    assert.ok(setCRating, 'set-c should appear in aggregate ratings');
    assert.equal(setCRating.totalRatings, 2);
    assert.equal(setCRating.avgRating, 3); // (4+2)/2
    // Public endpoint: per-set aggregates only, never per-user rows.
    assert.equal('ratings' in setCRating, false);
    assert.ok(!JSON.stringify(aggRes.body).includes('userId'), 'aggregate response must not expose user ids');
  });

  test('wrap stats returns summary for user ratings', async () => {
    const server = await startServer();
    servers.push(server);

    const eve = await registerUser(server, 'ratings-eve-' + Date.now());
    await joinFestivalProfile(server, eve.token);

    // Rate multiple sets
    await server.request
      .post('/api/v1/ratings/set-a')
      .set('x-user-token', eve.token)
      .send({ rating: 5 })
      .expect(200);

    await server.request
      .post('/api/v1/ratings/set-d')
      .set('x-user-token', eve.token)
      .send({ rating: 4 })
      .expect(200);

    const wrapRes = await server.request
      .get('/api/v1/ratings/wrap/fest-1')
      .set('x-user-token', eve.token)
      .expect(200);

    assert.equal(wrapRes.body.error, null);
    assert.ok(wrapRes.body.data.stats);
    assert.equal(wrapRes.body.data.stats.totalRated, 2);
    assert.ok(wrapRes.body.data.stats.avgRating > 0);
    assert.ok(Array.isArray(wrapRes.body.data.topSets));
    assert.ok(Array.isArray(wrapRes.body.data.allRatings));
  });

  test('wrap lists picks for a user with no ratings', async () => {
    const server = await startServer();
    servers.push(server);

    const user = await registerUser(server, 'wrap-picks-' + Date.now());
    const profile = await joinFestivalProfile(server, user.token);
    await savePicks(server, user.token, profile.id, { 'set-a': 'must', 'set-d': 'maybe' });

    const wrap = await getWrap(server, user.token);
    assert.equal(wrap.stats.totalRated, 0);
    assert.deepEqual(
      wrap.planned.map((p: any) => [p.setId, p.priority, p.stageName, p.rating]),
      [
        ['set-a', 'must', 'Main Stage', null],
        ['set-d', 'maybe', 'Forest Stage', null],
      ],
    );
    assert.equal(wrap.festival.name, 'Test Fest');
    assert.deepEqual(wrap.festival.days, [
      { date: '2026-06-05', label: 'Friday' },
      { date: '2026-06-06', label: 'Saturday' },
    ]);
  });

  test('re-rating without a note keeps the note; an empty note clears it', async () => {
    const server = await startServer();
    servers.push(server);

    const user = await registerUser(server, 'wrap-note-' + Date.now());
    await joinFestivalProfile(server, user.token);
    const rate = (body: any) =>
      server.request.post('/api/v1/ratings/set-a').set('x-user-token', user.token).send(body).expect(200);

    await rate({ rating: 5, note: 'Front row' });
    const kept = await rate({ rating: 4 });
    assert.equal(kept.body.data.note, 'Front row');
    assert.equal(kept.body.data.rating, 4);

    const cleared = await rate({ rating: 4, note: '' });
    assert.equal(cleared.body.data.note, '');
  });

  test('crewAlso counts only other crew members who picked the set', async () => {
    const server = await startServer();
    servers.push(server);

    const stamp = Date.now();
    const alice = await registerUser(server, 'wrap-crew-a-' + stamp);
    const bob = await registerUser(server, 'wrap-crew-b-' + stamp);
    const outsider = await registerUser(server, 'wrap-crew-o-' + stamp);
    const aliceProfile = await joinFestivalProfile(server, alice.token);
    const bobProfile = await joinFestivalProfile(server, bob.token);
    const outsiderProfile = await joinFestivalProfile(server, outsider.token);

    const crew = await createCrew(server, alice.token);
    await joinCrew(server, bob.token, crew.inviteCode);
    await savePicks(server, alice.token, aliceProfile.id, { 'set-a': 'must', 'set-c': 'maybe' });
    await savePicks(server, bob.token, bobProfile.id, { 'set-a': 'must' });
    await savePicks(server, outsider.token, outsiderProfile.id, { 'set-a': 'must', 'set-c': 'must' });

    const aliceWrap = await getWrap(server, alice.token);
    assert.equal(aliceWrap.crew.id, crew.id);
    assert.equal(aliceWrap.crew.memberCount, 2);
    assert.equal(aliceWrap.planned.find((p: any) => p.setId === 'set-a').crewAlso, 1);
    assert.equal(aliceWrap.planned.find((p: any) => p.setId === 'set-c').crewAlso, 0);

    const bobWrap = await getWrap(server, bob.token);
    assert.equal(bobWrap.planned.find((p: any) => p.setId === 'set-a').crewAlso, 1);

    const outsiderWrap = await getWrap(server, outsider.token);
    assert.equal(outsiderWrap.crew, null);
    assert.ok(outsiderWrap.planned.length > 0);
    assert.ok(outsiderWrap.planned.every((p: any) => p.crewAlso === null));
  });

  test('a crewId the user is not in falls back to their own crew or null', async () => {
    const server = await startServer();
    servers.push(server);

    const stamp = Date.now();
    const alice = await registerUser(server, 'wrap-foreign-a-' + stamp);
    const bob = await registerUser(server, 'wrap-foreign-b-' + stamp);
    await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);
    const aliceCrew = await createCrew(server, alice.token);
    const bobCrew = await createCrew(server, bob.token);

    const aliceWrap = await getWrap(server, alice.token, `?crewId=${bobCrew.id}`);
    assert.equal(aliceWrap.crew.id, aliceCrew.id);

    const loner = await registerUser(server, 'wrap-foreign-l-' + stamp);
    await joinFestivalProfile(server, loner.token);
    const lonerWrap = await getWrap(server, loner.token, `?crewId=${bobCrew.id}`);
    assert.equal(lonerWrap.crew, null);
  });

  test('wrap returns 404 for an unknown festival', async () => {
    const server = await startServer();
    servers.push(server);

    const user = await registerUser(server, 'wrap-404-' + Date.now());
    const res = await server.request
      .get('/api/v1/ratings/wrap/no-such-festival')
      .set('x-user-token', user.token)
      .expect(404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('a rated set from 23:00 to 01:00 adds 2 hours', async () => {
    const server = await startServer();
    servers.push(server);

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query(
        'INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        ['set-late', 'fest-1', 0, 'Late', 'main', '23:00', '01:00', 9],
      );
    } finally {
      await pool.end();
    }

    const user = await registerUser(server, 'wrap-late-' + Date.now());
    await joinFestivalProfile(server, user.token);
    await server.request
      .post('/api/v1/ratings/set-late')
      .set('x-user-token', user.token)
      .send({ rating: 5 })
      .expect(200);

    const wrap = await getWrap(server, user.token);
    assert.equal(wrap.stats.totalHours, 2);
  });

  test('wrap top sets order equal ratings by festival day time, untimed last', async () => {
    const server = await startServer();
    servers.push(server);

    const sets: [string, string | null, number][] = [
      ['set-after', '00:30', 5],
      ['set-untimed', null, 5],
      ['set-evening', '22:00', 5],
      ['set-four', '18:00', 4],
    ];
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      for (const [id, start] of sets) {
        await pool.query(
          'INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, sort_order) VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [id, 'fest-1', 0, id, 'main', start, 9],
        );
      }
    } finally {
      await pool.end();
    }

    const user = await registerUser(server, 'wrap-order-' + Date.now());
    await joinFestivalProfile(server, user.token);
    for (const [id, , rating] of sets) {
      await server.request.post(`/api/v1/ratings/${id}`).set('x-user-token', user.token).send({ rating }).expect(200);
    }

    const wrap = await getWrap(server, user.token);
    assert.deepEqual(
      wrap.topSets.map((s: any) => s.setId),
      ['set-evening', 'set-after', 'set-untimed', 'set-four'],
    );
  });

  test('caught marks write and clear, and drive wrap hours and stages when present', async () => {
    const server = await startServer();
    servers.push(server);

    const user = await registerUser(server, 'wrap-caught-' + Date.now());
    const profile = await joinFestivalProfile(server, user.token);
    await savePicks(server, user.token, profile.id, { 'set-a': 'must', 'set-d': 'maybe' });
    for (const setId of ['set-a', 'set-b']) {
      await server.request
        .post(`/api/v1/ratings/${setId}`)
        .set('x-user-token', user.token)
        .send({ rating: 4 })
        .expect(200);
    }

    // No marks: rated sets count (set-a main + set-b forest, 1 h each).
    let wrap = await getWrap(server, user.token);
    assert.equal(wrap.stats.totalHours, 2);
    assert.equal(wrap.stats.stagesVisited, 2);

    const written = await markCaught(server, user.token, 'set-d', true);
    assert.equal(written.body.data.caught, true);
    await markCaught(server, user.token, 'set-a', false);

    // Marks exist: only caught = true sets count (set-d, forest, 1 h).
    wrap = await getWrap(server, user.token);
    assert.equal(wrap.stats.totalHours, 1);
    assert.equal(wrap.stats.stagesVisited, 1);
    assert.equal(wrap.stats.totalRated, 2);
    assert.equal(wrap.planned.find((p: any) => p.setId === 'set-a').caught, false);
    assert.equal(wrap.planned.find((p: any) => p.setId === 'set-d').caught, true);

    const cleared = await markCaught(server, user.token, 'set-d', null);
    assert.equal(cleared.body.data.caught, null);
    await markCaught(server, user.token, 'set-a', null);

    wrap = await getWrap(server, user.token);
    assert.equal(wrap.stats.totalHours, 2);
    assert.ok(wrap.planned.every((p: any) => p.caught === null));
  });

  test('saving profile picks keeps the caught mark', async () => {
    const server = await startServer();
    servers.push(server);

    const user = await registerUser(server, 'wrap-caught-keep-' + Date.now());
    const profile = await joinFestivalProfile(server, user.token);
    await savePicks(server, user.token, profile.id, { 'set-a': 'must' });
    await markCaught(server, user.token, 'set-a', true);
    await savePicks(server, user.token, profile.id, { 'set-a': 'must', 'set-c': 'maybe' });

    const wrap = await getWrap(server, user.token);
    assert.equal(wrap.planned.find((p: any) => p.setId === 'set-a').caught, true);
  });

  test('caughtExtra lists caught non-picks only', async () => {
    const server = await startServer();
    servers.push(server);

    const user = await registerUser(server, 'wrap-extra-' + Date.now());
    const profile = await joinFestivalProfile(server, user.token);
    await savePicks(server, user.token, profile.id, { 'set-a': 'must' });
    await markCaught(server, user.token, 'set-a', true);
    await markCaught(server, user.token, 'set-b', true);
    await markCaught(server, user.token, 'set-c', false);

    const wrap = await getWrap(server, user.token);
    assert.deepEqual(
      wrap.planned.map((p: any) => p.setId),
      ['set-a'],
    );
    assert.deepEqual(
      wrap.caughtExtra.map((s: any) => [s.setId, s.stageName, s.caught]),
      [['set-b', 'Forest Stage', true]],
    );
    // set-a (main) and set-b (forest), 1 h each.
    assert.equal(wrap.stats.stagesVisited, 2);
    assert.equal(wrap.stats.totalHours, 2);
  });

  test('caughtExtra is per user', async () => {
    const server = await startServer();
    servers.push(server);

    const stamp = Date.now();
    const alice = await registerUser(server, 'wrap-extra-a-' + stamp);
    const bob = await registerUser(server, 'wrap-extra-b-' + stamp);
    await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);
    await markCaught(server, bob.token, 'set-d', true);

    const aliceWrap = await getWrap(server, alice.token);
    assert.deepEqual(aliceWrap.caughtExtra, []);
    const bobWrap = await getWrap(server, bob.token);
    assert.deepEqual(
      bobWrap.caughtExtra.map((s: any) => s.setId),
      ['set-d'],
    );
  });

  test('lifetime seenMost counts festivals per artist', async () => {
    const server = await startServer();
    servers.push(server);

    const stamp = Date.now();
    const fest2 = `fest-t53-${stamp}`;
    const id = (suffix: string) => `${fest2}-${suffix}`;
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      const insertSet = (setId: string, festivalId: string, artist: string, artists: string | null, sort: number) =>
        pool.query(
          'INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order, artists) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)',
          [setId, festivalId, 0, artist, 'main', '18:00', '19:00', sort, artists],
        );
      // Extra fest-1 sets: a NULL `artists` and a padded lower-case name.
      await insertSet(id('zed-1'), 'fest-1', 'Zed', null, 20);
      await insertSet(id('omega-1'), 'fest-1', ' omega ', '[]', 21);
      // Mix has no artist id here but has one at fest2: seenMost must still join them.
      await insertSet(id('mix-1'), 'fest-1', 'Mix', '[{"name":"Mix"}]', 22);

      await pool.query(
        'INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
        [fest2, 'T53 Fest', 'Somewhere'],
      );
      await pool.query(
        'INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, $2, $3, $4, $5)',
        [fest2, 'main', 'Main Stage', '#ff3b8b', 0],
      );
      await pool.query(
        'INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, $2, $3, $4)',
        [fest2, 0, 'Friday', '2027-06-04'],
      );
      await insertSet(id('alpha'), fest2, 'Alpha', '[]', 0);
      await insertSet(id('b2b'), fest2, 'Alpha b2b Zed', '[{"name":"Alpha"},{"name":"Zed"}]', 1);
      await insertSet(id('gamma'), fest2, 'Gamma', '[]', 2);
      await insertSet(id('beta'), fest2, 'Beta', '[]', 3);
      await insertSet(id('delta'), fest2, 'Delta', '[]', 4);
      await insertSet(id('omega'), fest2, 'Omega', null, 5);
      await insertSet(id('mix-2'), fest2, 'Mix', '[{"id":"art-mix","name":"Mix"}]', 6);
      // Same artist id under two display names: topArtists must merge them.
      await insertSet(id('x1'), fest2, 'Xan', '[{"id":"art-x","name":"Xan"}]', 7);
      await insertSet(id('x2'), fest2, 'X.A.N.', '[{"id":"art-x","name":"X.A.N."}]', 8);
    } catch (err) {
      await pool.end();
      throw err;
    }

    try {
      const user = await registerUser(server, 'seen-most-' + stamp);
      const other = await registerUser(server, 'seen-most-other-' + stamp);
      const profile = await joinFestivalProfile(server, user.token);
      await joinFestivalProfile(server, user.token, fest2);
      const rate = (setId: string, rating: number) =>
        server.request
          .post(`/api/v1/ratings/${setId}`)
          .set('x-user-token', user.token)
          .send({ rating })
          .expect(200);

      // fest-1: Alpha rated, Zed rated, Gamma and omega caught, Beta rated
      // but marked skipped, Delta only picked.
      await rate('set-a', 5);
      await rate(id('zed-1'), 4);
      await markCaught(server, user.token, 'set-c', true);
      await markCaught(server, user.token, id('omega-1'), true);
      await rate('set-b', 4);
      await markCaught(server, user.token, 'set-b', false);
      await savePicks(server, user.token, profile.id, { 'set-d': 'must' });

      // fest2: Alpha twice (solo rated + B2B caught), Gamma, Beta, Delta, Omega.
      await rate(id('alpha'), 3);
      await markCaught(server, user.token, id('b2b'), true);
      await rate(id('b2b'), 5);
      await markCaught(server, user.token, id('gamma'), true);
      await rate(id('beta'), 2);
      await markCaught(server, user.token, id('delta'), true);
      await markCaught(server, user.token, id('omega'), true);
      await markCaught(server, user.token, id('mix-1'), true);
      await markCaught(server, user.token, id('mix-2'), true);
      await rate(id('x1'), 4);
      await rate(id('x2'), 2);

      // Another user's marks never count for this user.
      await joinFestivalProfile(server, other.token);
      await markCaught(server, other.token, 'set-b', true);
      await markCaught(server, other.token, 'set-d', true);

      const getSeenMost = async () => {
        const res = await server.request.get('/api/v1/ratings/lifetime').set('x-user-token', user.token).expect(200);
        return res.body.data.seenMost;
      };

      const seenMost = await getSeenMost();
      assert.ok(seenMost.every((row: any) => row.festivals === 2));
      assert.ok(seenMost.every((row: any) => row.artist === row.artist.trim()));
      assert.deepEqual(
        seenMost.map((row: any) => row.artist.toLowerCase()).sort(),
        ['alpha', 'gamma', 'mix', 'omega', 'zed'],
      );
      assert.ok(!seenMost.some((row: any) => row.artist === 'Alpha b2b Zed'));

      // topArtists splits the b2b set per performer, like seenMost.
      const lifetime = await server.request.get('/api/v1/ratings/lifetime').set('x-user-token', user.token).expect(200);
      const top = lifetime.body.data.topArtists;
      assert.ok(!top.some((row: any) => row.artist === 'Alpha b2b Zed'));
      const zed = top.find((row: any) => row.artist === 'Zed');
      assert.equal(zed.timesRated, 2);
      assert.equal(zed.bestRating, 5);
      assert.equal(top.find((row: any) => row.artist === 'Alpha').timesRated, 3);
      const xan = top.filter((row: any) => ['Xan', 'X.A.N.'].includes(row.artist));
      assert.equal(xan.length, 1);
      assert.equal(xan[0].timesRated, 2);
      assert.equal(xan[0].bestRating, 4);

      await pool.query('UPDATE festivals SET deleted_at = NOW() WHERE id = $1', [fest2]);
      const afterDelete = await getSeenMost();
      assert.ok(!afterDelete.some((row: any) => row.artist === 'Alpha'));
      assert.deepEqual(afterDelete, []);
    } finally {
      await pool.end();
    }
  });

  test('crew ratings and crew wrap refuse a user who is not in the crew', async () => {
    const server = await startServer();
    servers.push(server);

    const stamp = Date.now();
    const alice = await registerUser(server, 'ratings-gate-a-' + stamp);
    const outsider = await registerUser(server, 'ratings-gate-o-' + stamp);
    await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, outsider.token);
    const crew = await createCrew(server, alice.token);

    await server.request
      .get(`/api/v1/ratings/crew/${crew.id}/festival/fest-1`)
      .set('x-user-token', alice.token)
      .expect(200);
    await server.request
      .get(`/api/v1/ratings/crew/${crew.id}/festival/fest-1`)
      .set('x-user-token', outsider.token)
      .expect(403);
    await server.request
      .get(`/api/v1/ratings/crew-wrap/${crew.id}/fest-1`)
      .set('x-user-token', outsider.token)
      .expect(403);
  });

  test('crew wrap awards count only live crew members for this crew and festival', async () => {
    const server = await startServer();
    servers.push(server);
    const stamp = Date.now();
    const alice = await registerUser(server, 'awards-a-' + stamp);
    const bob = await registerUser(server, 'awards-b-' + stamp);
    const dan = await registerUser(server, 'awards-d-' + stamp);
    const eve = await registerUser(server, 'awards-e-' + stamp);
    const gone = await registerUser(server, 'awards-g-' + stamp);
    const outsider = await registerUser(server, 'awards-o-' + stamp);
    const aliceProfile = await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);
    await joinFestivalProfile(server, dan.token);
    const outsiderProfile = await joinFestivalProfile(server, outsider.token);
    const crew = await createCrew(server, alice.token);
    for (const u of [bob, dan, eve, gone]) await joinCrew(server, u.token, crew.inviteCode);
    const otherCrew = await createCrew(server, outsider.token);

    await savePicks(server, alice.token, aliceProfile.id, { 'set-a': 'must', 'set-b': 'must', 'set-c': 'must' });
    await savePicks(server, outsider.token, outsiderProfile.id, { 'set-a': 'must', 'set-b': 'must', 'set-c': 'must', 'set-d': 'must' });

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      const idOf = async (name: string) =>
        (await pool.query('SELECT id FROM users WHERE username = $1', [name + stamp])).rows[0].id as string;
      const bobId = await idOf('awards-b-');
      const danId = await idOf('awards-d-');
      const goneId = await idOf('awards-g-');
      const outsiderId = await idOf('awards-o-');
      const eveId = await idOf('awards-e-');
      const aliceId = await idOf('awards-a-');
      const rate = (userId: string, setId: string, rating: number) =>
        pool.query('INSERT INTO set_ratings (user_id, set_id, rating) VALUES ($1, $2, $3)', [userId, setId, rating]);
      // Eve loved three sets of this festival; her 3-star rating does not count.
      for (const setId of ['set-a', 'set-b', 'set-c']) await rate(eveId, setId, 5);
      await rate(eveId, 'set-d', 3);
      // Alice loved three sets of another festival: they must not count for this crew.
      const otherFest = `awards-fest-${stamp}`;
      await pool.query('INSERT INTO festivals (id, name, location) VALUES ($1, $2, $3)', [otherFest, 'Other Fest', 'Elsewhere']);
      await pool.query('INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, $2, $3, $4, 0)', [otherFest, 'main', 'Main', '#ff3366']);
      await pool.query('INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, 0, $2, $3)', [otherFest, 'Friday', '2026-06-05']);
      for (const n of [1, 2, 3]) {
        const setId = `awards-set-${stamp}-${n}`;
        await pool.query(
          "INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order) VALUES ($1, $2, 0, $3, 'main', '10:00', '11:00', $4)",
          [setId, otherFest, `Other ${n}`, n],
        );
        await rate(aliceId, setId, 5);
      }
      const ride = (id: string, crewId: string, by: string) =>
        pool.query('INSERT INTO crew_ride_offers (id, crew_id, created_by) VALUES ($1, $2, $3)', [id, crewId, by]);
      const packing = (id: string, by: string, claimed: boolean) =>
        pool.query(
          'INSERT INTO crew_packing_items (id, crew_id, created_by, label, brought_by, claimed) VALUES ($1, $2, $3, $4, $5, $6)',
          [id, crew.id, by, 'Tent', by, claimed],
        );
      await ride(`ride-b-${stamp}`, crew.id, bobId);
      await ride(`ride-g-${stamp}`, crew.id, goneId);
      await ride(`ride-o-${stamp}`, otherCrew.id, outsiderId);
      for (const n of [1, 2, 3]) await packing(`pack-d-${stamp}-${n}`, danId, true);
      for (const n of [1, 2, 3]) await packing(`pack-b-${stamp}-${n}`, bobId, false);

      const getWrapAwards = async (festivalId = 'fest-1') => {
        const res = await server.request
          .get(`/api/v1/ratings/crew-wrap/${crew.id}/${festivalId}`)
          .set('x-user-token', alice.token)
          .expect(200);
        return res.body.data.wrap.awards.map((a: any) => [a.name, a.kind, a.count]);
      };
      const [aliceName, bobName, danName, eveName] = [`awards-a-${stamp}`, `awards-b-${stamp}`, `awards-d-${stamp}`, `awards-e-${stamp}`];

      // Alice has 3 must picks; Bob's unclaimed packing does not count, so his ride wins him "rides";
      // Dan holds 3 claims. The ride of a deleted member and the outsider's picks and ride never count.
      await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [goneId]);
      assert.deepEqual(await getWrapAwards(), [
        [aliceName, 'most_must_sees', 3],
        [eveName, 'most_loved', 3],
        [danName, 'packing', 3],
        [bobName, 'rides', 1],
      ]);

      // A festival that is not the crew's gives no awards, even where a member loved its sets.
      assert.deepEqual(await getWrapAwards('fest-2'), []);
      assert.deepEqual(await getWrapAwards(otherFest), []);

      // Nor does it give any of their ratings there, in the wrap or in the crew list.
      const get = async (path: string) =>
        (await server.request.get(`/api/v1/ratings${path}`).set('x-user-token', alice.token).expect(200)).body.data;
      const { wrap } = await get(`/crew-wrap/${crew.id}/${otherFest}`);
      assert.deepEqual(wrap.perMember.flatMap((m: any) => m.topSets), []);
      assert.deepEqual(wrap.overlapMatrix, []);
      assert.deepEqual(wrap.setsSeenTogether, []);
      assert.deepEqual((await get(`/crew/${crew.id}/festival/${otherFest}`)).ratings, []);
    } finally {
      await pool.end();
    }
  });

  test('crew ratings never send a rating note, not even the caller\'s own', async () => {
    const server = await startServer();
    servers.push(server);

    const stamp = Date.now();
    const alice = await registerUser(server, 'ratings-note-a-' + stamp);
    const bob = await registerUser(server, 'ratings-note-b-' + stamp);
    await joinFestivalProfile(server, alice.token);
    await joinFestivalProfile(server, bob.token);
    const crew = await createCrew(server, alice.token);
    await joinCrew(server, bob.token, crew.inviteCode);

    for (const [user, note] of [[alice, 'alice secret'], [bob, 'bob secret']] as const) {
      await server.request
        .post('/api/v1/ratings/set-a')
        .set('x-user-token', user.token)
        .send({ rating: 4, note })
        .expect(200);
    }

    const read = async (token: string) => {
      const res = await server.request
        .get(`/api/v1/ratings/crew/${crew.id}/festival/fest-1`)
        .set('x-user-token', token)
        .expect(200);
      return res.body.data.ratings as any[];
    };
    for (const token of [alice.token, bob.token]) {
      const rows = await read(token);
      assert.equal(rows.length, 2);
      for (const row of rows) assert.ok(!('note' in row), 'crew ratings must not carry a note field');
      assert.ok(!JSON.stringify(rows).includes('secret'));
    }
  });

  test('a blocked member leaves the crew ratings, overlap and wrap of the blocker only', async () => {
    const server = await startServer();
    servers.push(server);

    const stamp = Date.now();
    const alice = await registerUser(server, 'block-a-' + stamp);
    const bob = await registerUser(server, 'block-b-' + stamp);
    const cat = await registerUser(server, 'block-c-' + stamp);
    const crew = await createCrew(server, alice.token);
    for (const u of [bob, cat]) await joinCrew(server, u.token, crew.inviteCode);
    for (const u of [alice, bob, cat]) {
      const profile = await joinFestivalProfile(server, u.token);
      await savePicks(server, u.token, profile.id, { 'set-a': 'must' });
    }
    // Before the block Alice shares two loved sets with Bob and one with Cat, and Bob earns "most loved".
    for (const [u, setIds] of [[alice, ['set-a', 'set-b']], [bob, ['set-a', 'set-b', 'set-c']], [cat, ['set-a']]] as const) {
      for (const setId of setIds) {
        await server.request.post(`/api/v1/ratings/${setId}`).set('x-user-token', u.token).send({ rating: 5 }).expect(200);
      }
    }
    await server.request
      .post(`/api/v1/crews/${crew.id}/expenses`)
      .set('x-user-token', bob.token)
      .send({ description: 'Dinner', amount: 30, splitWith: [alice.user.id, bob.user.id, cat.user.id] })
      .expect(201);
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query("UPDATE users SET display_name = 'Bobby' WHERE id = $1", [bob.user.id]);
    } finally {
      await pool.end();
    }

    const read = async (token: string) => {
      const get = async (path: string) => (await server.request.get(`/api/v1${path}`).set('x-user-token', token).expect(200)).body.data;
      const { ratings } = await get(`/ratings/crew/${crew.id}/festival/fest-1`);
      const { overlap, memberCount } = await get(`/crews/${crew.id}/overlap`);
      const { wrap } = await get(`/ratings/crew-wrap/${crew.id}/fest-1`);
      return {
        raters: [...new Set(ratings.map((r: any) => r.userId))].sort(),
        pickers: overlap['set-a'].map((p: any) => p.userId).sort(),
        overlapCount: memberCount,
        members: wrap.members.map((m: any) => m.userId).sort(),
        perMember: wrap.perMember.map((m: any) => m.userId).sort(),
        topOverlap: [wrap.topOverlap.aUserId, wrap.topOverlap.bUserId].sort(),
        seenTogether: wrap.setsSeenTogether.map((s: any) => [s.setId, s.count]),
        awards: wrap.awards.map((a: any) => [a.userId, a.kind]),
        crewSize: wrap.memberCount,
        spender: wrap.biggestSpender.name,
      };
    };
    const [a, b, c] = [alice.user.id, bob.user.id, cat.user.id];
    const everyone = {
      raters: [a, b, c].sort(),
      pickers: [a, b, c].sort(),
      overlapCount: 3,
      members: [a, b, c].sort(),
      perMember: [a, b, c].sort(),
      topOverlap: [a, b].sort(),
      seenTogether: [['set-a', 3], ['set-b', 2]],
      awards: [[b, 'most_loved']],
      crewSize: 3,
      spender: 'Bobby',
    };
    assert.deepEqual(await read(alice.token), everyone);

    await server.request
      .post('/api/v1/moderation/blocks')
      .set('x-user-token', alice.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ userId: b })
      .expect(200);

    // Shared money and the crew size stay whole: a block hides neither.
    assert.deepEqual(await read(alice.token), {
      raters: [a, c].sort(),
      pickers: [a, c].sort(),
      overlapCount: 2,
      members: [a, c].sort(),
      perMember: [a, c].sort(),
      topOverlap: [a, c].sort(),
      seenTogether: [['set-a', 2]],
      awards: [],
      crewSize: 3,
      spender: 'Bobby',
    });
    assert.deepEqual(await read(cat.token), everyone);
    assert.deepEqual(await read(bob.token), everyone);
  });

  test('rating and marking caught need a profile for the festival, and a published festival (SEC-RATINGS-OPEN)', async () => {
    const server = await startServer();
    servers.push(server);
    const stamp = Date.now();
    const draftId = `draft-${stamp}`;
    const draftSet = `draft-set-${stamp}`;
    const outsider = await registerUser(server, 'ratings-open-o-' + stamp);
    const member = await registerUser(server, 'ratings-open-m-' + stamp);
    await joinFestivalProfile(server, member.token);

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await pool.query(
        'INSERT INTO festivals (id, name, location, published_at) VALUES ($1, $2, $3, NULL)',
        [draftId, 'Draft Fest', 'Nowhere'],
      );
      await pool.query('INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, $2, $3, $4, 0)', [draftId, 'main', 'Main', '#ff3366']);
      await pool.query('INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, 0, $2, $3)', [draftId, 'Friday', '2026-06-05']);
      await pool.query(
        "INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order) VALUES ($1, $2, 0, $3, 'main', $4, $5, 0)",
        [draftSet, draftId, 'Hidden', '10:00', '11:00'],
      );
      const memberId = (await pool.query('SELECT id FROM users WHERE username = $1', ['ratings-open-m-' + stamp])).rows[0].id;
      await pool.query(
        'INSERT INTO festival_profiles (id, user_id, festival_id, name) VALUES ($1, $2, $3, $4)',
        [`draft-profile-${stamp}`, memberId, draftId, 'Member'],
      );

      // No profile for fest-1: refused with the same body as a missing set.
      const noProfile = await server.request.post('/api/v1/ratings/set-a').set('x-user-token', outsider.token).send({ rating: 1 }).expect(404);
      assert.equal(noProfile.body.error.message, 'Set not found');
      await server.request.put('/api/v1/ratings/set-a/caught').set('x-user-token', outsider.token).send({ caught: true }).expect(404);

      // A profile row on a draft festival still cannot rate it.
      await server.request.post(`/api/v1/ratings/${draftSet}`).set('x-user-token', member.token).send({ rating: 5 }).expect(404);
      await server.request.put(`/api/v1/ratings/${draftSet}/caught`).set('x-user-token', member.token).send({ caught: true }).expect(404);

      // A joined member of a published festival still can.
      await server.request.post('/api/v1/ratings/set-a').set('x-user-token', member.token).send({ rating: 4 }).expect(200);
      await server.request.put('/api/v1/ratings/set-a/caught').set('x-user-token', member.token).send({ caught: true }).expect(200);

      // The public aggregate never lists a draft festival's sets, even for rows already stored.
      await pool.query('INSERT INTO set_ratings (user_id, set_id, rating) VALUES ($1, $2, 5)', [memberId, draftSet]);
      const draftAgg = await server.request.get(`/api/v1/ratings/festival/${draftId}/all`).expect(200);
      assert.deepEqual(draftAgg.body.data.ratings, []);
      const missingAgg = await server.request.get('/api/v1/ratings/festival/no-such-festival/all').expect(200);
      assert.deepEqual(missingAgg.body.data.ratings, []);
      const liveAgg = await server.request.get('/api/v1/ratings/festival/fest-1/all').expect(200);
      assert.equal(liveAgg.body.data.ratings.length, 1);
    } finally {
      await pool.end();
    }
  });

  test('a person who never joined can mark a set after the join that the app sends, and the wrap lists it', async () => {
    const server = await startServer();
    servers.push(server);
    const { token } = await registerUser(server, 'first-mark-' + Date.now());
    const mark = () => server.request.put('/api/v1/ratings/set-a/caught').set('x-user-token', token).send({ caught: true });

    await mark().expect(404);
    const located = await server.request.get('/api/v1/festivals/locate-set/set-a').set('x-user-token', token).expect(200);
    await joinFestivalProfile(server, token, located.body.data.festivalId);
    await mark().expect(200);

    const wrap = await server.request.get('/api/v1/ratings/wrap/fest-1').set('x-user-token', token).expect(200);
    assert.deepEqual(wrap.body.data.caughtExtra.map((s: { setId: string }) => s.setId), ['set-a']);
  });

  test('the morning rate push counts no set that was marked as missed', async () => {
    const server = await startServer();
    servers.push(server);
    const stamp = Date.now();
    const some = await registerUser(server, 'push-some-' + stamp);
    const none = await registerUser(server, 'push-none-' + stamp);
    for (const { token } of [some, none]) {
      const profile = await joinFestivalProfile(server, token);
      await savePicks(server, token, profile.id, { 'set-a': 'must', 'set-b': 'must' });
      await markCaught(server, token, 'set-a', false);
    }
    await markCaught(server, none.token, 'set-b', false);

    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      const bodies = new Map<string, string>();
      const { sendRatePrompt } = createReengagementTriggers({
        pool,
        config: { PUBLIC_ORIGIN: 'https://festie.test' },
        stores: {
          festivals: { getById: async () => ({ name: 'Test Fest', timeZone: 'UTC', days: [{ label: 'Friday', date: '2026-06-05' }] }) as never },
          notificationLog: { existsForEvents: async () => new Set<string>() },
        },
        notificationService: {
          send: async ({ userId, body }: { userId: string; body: string }) => {
            bodies.set(userId, body);
            return { sent: 1 };
          },
        },
      });
      await sendRatePrompt('fest-1', Date.parse('2026-06-06T10:30:00Z'));
      assert.equal(bodies.get(some.user.id), 'Rate the set you picked while you still remember it.');
      assert.equal(bodies.has(none.user.id), false);
    } finally {
      await pool.end();
    }
  });

  test('lifetime hours, stages and days follow caught marks per festival, like the wrap', async () => {
    const server = await startServer();
    servers.push(server);

    const stamp = Date.now();
    const unmarked = `fest-unmarked-${stamp}`;
    const marksOnly = `fest-marks-only-${stamp}`;
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      for (const festivalId of [unmarked, marksOnly]) {
        await pool.query('INSERT INTO festivals (id, name, location) VALUES ($1, $1, $2)', [festivalId, 'Somewhere']);
        await pool.query(
          'INSERT INTO festival_stages (festival_id, id, name, color, sort_order) VALUES ($1, $2, $3, $4, 0)',
          [festivalId, 'tent', 'Tent', '#ff3366'],
        );
        await pool.query('INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, 1, $2, $3)', [
          festivalId,
          'Saturday',
          '2027-06-05',
        ]);
        await pool.query(
          "INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order) VALUES ($1, $2, 1, 'Long', 'tent', '14:00', '16:00', 0)",
          [`${festivalId}-set`, festivalId],
        );
      }
    } finally {
      await pool.end();
    }

    const user = await registerUser(server, 'lifetime-caught-' + stamp);
    for (const festivalId of ['fest-1', unmarked, marksOnly]) {
      await joinFestivalProfile(server, user.token, festivalId);
    }
    for (const setId of ['set-a', 'set-b', `${unmarked}-set`]) {
      await server.request
        .post(`/api/v1/ratings/${setId}`)
        .set('x-user-token', user.token)
        .send({ rating: 4 })
        .expect(200);
    }
    await markCaught(server, user.token, 'set-c', true);
    await markCaught(server, user.token, `${marksOnly}-set`, true);

    const res = await server.request.get('/api/v1/ratings/lifetime').set('x-user-token', user.token).expect(200);
    const { totals, byFestival } = res.body.data;
    const figures = (row: any) => [row.totalRated, row.totalHours, row.stagesVisited, row.daysAttended];
    const rows = Object.fromEntries(byFestival.map((row: any) => [row.festivalId, figures(row)]));
    const { stats } = await getWrap(server, user.token);

    // fest-1 has a mark, so only set-c counts; the unmarked festival keeps its rated set.
    assert.deepEqual(figures(stats), [2, 1, 1, 1]);
    // A festival with marks but no ratings gets no row and adds nothing to the totals.
    assert.deepEqual(rows, { 'fest-1': figures(stats), [unmarked]: [1, 2, 1, 1] });
    assert.deepEqual(figures(totals), [3, 3, 2, 2]);
    assert.equal(totals.festivalsAttended, 2);
    assert.equal(totals.avgRating, 4);
  });
});
