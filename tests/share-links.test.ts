import 'dotenv/config';
/**
 * Integration tests for revocable share links (T22):
 * POST /api/v1/account/share-link/:festivalId, GET /api/v1/account/sharing,
 * POST /api/v1/account/sharing/reset, and how /s/:id, /s/u/:username and
 * /cal/:token.ics answer before and after a reset.
 *
 * Skip-gate on TEST_DATABASE_URL. DELETE BY EXACT ID on teardown.
 */

import assert from 'node:assert/strict';
import { after, afterEach, describe, test } from 'node:test';
import request from 'supertest';
import { Pool } from 'pg';
import { bootServer } from './_boot-server';
import { TEST_DATABASE_URL, deleteTestUsers, skip, withPool } from './_test-schema';

// The shared helpers exit the process without a test database, so load them only when it exists.
const helpers = skip ? null : await import('./_integration-helpers');

const TRUSTED_MUTATION_HEADER = 'x-festie-request';

const RUN_ID = `sl${Date.now().toString(36)}`;
const FEST_ID = `fest-${RUN_ID}`;
const STAGE_MAIN = `main-${RUN_ID}`;
const SET_A = `set-a-${RUN_ID}`;

async function seedFestival(pool: Pool) {
  await pool.query(
    `INSERT INTO festivals (id, name, location, created_at, updated_at)
     VALUES ($1, 'Link Test Fest', 'Linkville', NOW(), NOW()) ON CONFLICT (id) DO NOTHING`,
    [FEST_ID],
  );
  await pool.query(
    `INSERT INTO festival_stages (festival_id, id, name, color, sort_order)
     VALUES ($1, $2, 'Main', '#ff3366', 0) ON CONFLICT DO NOTHING`,
    [FEST_ID, STAGE_MAIN],
  );
  await pool.query(
    `INSERT INTO festival_days (festival_id, day_index, label, date)
     VALUES ($1, 0, 'Saturday', '2026-07-10') ON CONFLICT DO NOTHING`,
    [FEST_ID],
  );
  await pool.query(
    `INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order)
     VALUES ($1, $2, 0, 'Aria', $3, '20:00', '21:00', 0) ON CONFLICT (id) DO NOTHING`,
    [SET_A, FEST_ID, STAGE_MAIN],
  );
}

async function cleanupById(pool: Pool) {
  await pool.query('DELETE FROM calendar_tokens WHERE festival_id = $1', [FEST_ID]);
  await pool.query('DELETE FROM festival_profile_picks WHERE profile_id IN (SELECT id FROM festival_profiles WHERE festival_id = $1)', [FEST_ID]);
  await pool.query('DELETE FROM festival_profiles WHERE festival_id = $1', [FEST_ID]);
  await pool.query('DELETE FROM crews WHERE festival_id = $1', [FEST_ID]);
  await pool.query('DELETE FROM festival_sets WHERE festival_id = $1', [FEST_ID]);
  await pool.query('DELETE FROM festival_days WHERE festival_id = $1', [FEST_ID]);
  await pool.query('DELETE FROM festival_stages WHERE festival_id = $1', [FEST_ID]);
  await pool.query('DELETE FROM festivals WHERE id = $1', [FEST_ID]);
  await deleteTestUsers(pool, `share-${RUN_ID}%`);
}

async function startServer() {
  return bootServer(TEST_DATABASE_URL!, {}, () => withPool(seedFestival));
}

type Server = Awaited<ReturnType<typeof startServer>>;

async function registerUser(server: Server, suffix: string) {
  const username = `share-${RUN_ID}-${suffix}`;
  return { ...(await helpers!.registerUser(server, username)), username };
}

async function joinWithPick(server: Server, token: string) {
  const res = await server.request.post('/api/v1/profiles').set('x-user-token', token).send({ festivalId: FEST_ID }).expect(200);
  const profile = res.body.data;
  await server.request
    .put(`/api/v1/profiles/${profile.id}`)
    .set('x-user-token', token)
    .set(TRUSTED_MUTATION_HEADER, '1')
    .send({ picks: { [SET_A]: 'must' } })
    .expect(200);
  return profile;
}

function post(server: Server, token: string, url: string) {
  return server.request.post(url).set('x-user-token', token).set(TRUSTED_MUTATION_HEADER, '1');
}

async function shareToken(server: Server, token: string) {
  const res = await post(server, token, `/api/v1/account/share-link/${FEST_ID}`).expect(200);
  return res.body.data.token as string;
}

async function calendarUrl(server: Server, token: string) {
  const res = await post(server, token, `/api/v1/calendar-sync/${FEST_ID}`).expect(200);
  return new URL(res.body.data.url, 'http://x').pathname;
}

const servers: Server[] = [];
afterEach(async () => {
  while (servers.length > 0) {
    try { await servers.pop()!.close(); } catch (_) { /* best-effort */ }
  }
});

after(async () => {
  if (skip) return;
  await withPool(cleanupById);
});

async function boot() {
  const server = await startServer();
  servers.push(server);
  return server;
}

describe('revocable share links', { skip, concurrency: 1 }, () => {
  test('share-link returns the same token twice, and /s/<token> renders the picks', async () => {
    const server = await boot();
    const user = await registerUser(server, 'same');
    await joinWithPick(server, user.token);

    const first = await shareToken(server, user.token);
    const second = await shareToken(server, user.token);
    assert.match(first, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(second, first);

    const page = await server.request.get(`/s/${first}`).expect(200);
    assert.match(page.text, /Link Test Fest/);
    assert.match(page.text, /Aria/);
    assert.equal(page.headers['cache-control'], 'private, no-cache');
    const json = await server.request.get(`/s/${first}/json`).expect(200);
    assert.equal(json.body.data.festivalId, FEST_ID);
    assert.equal(json.headers['cache-control'], 'private, no-cache');
  });

  test('two parallel share-link calls return the same token', async () => {
    const server = await boot();
    const user = await registerUser(server, 'race');
    await joinWithPick(server, user.token);
    const [a, b] = await Promise.all([shareToken(server, user.token), shareToken(server, user.token)]);
    assert.equal(a, b);
  });

  test('share-link answers 404 without a profile and 400 for a bad id', async () => {
    const server = await boot();
    const user = await registerUser(server, 'noprof');
    const missing = await post(server, user.token, `/api/v1/account/share-link/${FEST_ID}`).expect(404);
    assert.equal(missing.body.error.message, 'Pick a set at this festival first, then share your picks.');
    await post(server, user.token, '/api/v1/account/share-link/bad%20id!').expect(400);
  });

  test('a raw profile id never resolves; a share token resolves until Reset', async () => {
    const server = await boot();
    const user = await registerUser(server, 'reset');
    const profile = await joinWithPick(server, user.token);
    const oldToken = await shareToken(server, user.token);
    const feed = await calendarUrl(server, user.token);

    const legacy = await server.request.get(`/s/${profile.id}`).expect(404);
    assert.match(legacy.text, /ask them for a new one/);
    await server.request.get(`/s/${profile.id}/json`).expect(404);
    await server.request.get(`/s/${profile.id}/og.png`).expect(404);
    await server.request.get(`/s/${oldToken}`).expect(200);
    await server.request.get(feed).expect(200);

    const reset = await post(server, user.token, '/api/v1/account/sharing/reset').expect(200);
    assert.ok(!Number.isNaN(Date.parse(reset.body.data.linksResetAt)));

    await server.request.get(`/s/${profile.id}`).expect(404);
    await server.request.get(`/s/${oldToken}`).expect(404);
    await server.request.get(`/s/${oldToken}/json`).expect(404);
    await server.request.get(feed).expect(404);

    const newToken = await shareToken(server, user.token);
    assert.notEqual(newToken, oldToken);
    await server.request.get(`/s/${newToken}`).expect(200);

    const status = await server.request.get('/api/v1/account/sharing').set('x-user-token', user.token).expect(200);
    assert.equal(status.body.data.linksResetAt, reset.body.data.linksResetAt);
  });

  test("another user's reset does not affect your links", async () => {
    const server = await boot();
    const alice = await registerUser(server, 'alice');
    const bob = await registerUser(server, 'bob');
    await joinWithPick(server, alice.token);
    await joinWithPick(server, bob.token);
    const aliceToken = await shareToken(server, alice.token);
    const aliceFeed = await calendarUrl(server, alice.token);

    await post(server, bob.token, '/api/v1/account/sharing/reset').expect(200);

    await server.request.get(`/s/${aliceToken}`).expect(200);
    await server.request.get(aliceFeed).expect(200);
  });

  test('a profile id read from the festival attendee list opens no picks', async () => {
    const server = await boot();
    const alice = await registerUser(server, 'listed');
    const bob = await registerUser(server, 'lister');
    const aliceProfile = await joinWithPick(server, alice.token);
    await joinWithPick(server, bob.token);

    const before = await server.request.get(`/api/v1/profiles/${FEST_ID}`).set('x-user-token', bob.token).expect(200);
    assert.equal(before.body.data.find((p: { id: string }) => p.id === aliceProfile.id), undefined, 'a non-crew attendee is not listed');
    const crew = (await server.request.post('/api/v1/crews').set('x-user-token', alice.token).send({ name: 'Listed', festivalId: FEST_ID }).expect(201)).body.data;
    await server.request.post('/api/v1/crews/join').set('x-user-token', bob.token).send({ inviteCode: crew.inviteCode }).expect(200);

    const list = await server.request.get(`/api/v1/profiles/${FEST_ID}`).set('x-user-token', bob.token).expect(200);
    const seen = list.body.data.find((p: { id: string }) => p.id === aliceProfile.id);
    assert.ok(seen, 'the list exposes a crew mate profile id');

    const json = await server.request.get(`/s/${seen.id}/json`).expect(404);
    assert.equal(json.body.error.code, 'NOT_FOUND');
    await server.request.get(`/s/${seen.id}`).expect(404);
  });

  test('/s/u/<username> renders in place with the festival name; 404 when private', async () => {
    const server = await boot();
    const user = await registerUser(server, 'vanity');
    await joinWithPick(server, user.token);

    await server.request.get(`/s/u/${user.username}`).redirects(0).expect(404);

    await server.request
      .put('/api/v1/account/public-schedule')
      .set('x-user-token', user.token)
      .set(TRUSTED_MUTATION_HEADER, '1')
      .send({ publicSchedule: true })
      .expect(200);
    const res = await server.request.get(`/s/u/${user.username}`).redirects(0).expect(200);
    assert.equal(res.headers.location, undefined);
    assert.match(res.text, /Link Test Fest/);
    assert.equal(res.headers['cache-control'], 'private, no-cache');
  });

  test('GET /account/sharing names the newest festival only when the page is public', async () => {
    const server = await boot();
    const user = await registerUser(server, 'status');
    await joinWithPick(server, user.token);
    const get = () => server.request.get('/api/v1/account/sharing').set('x-user-token', user.token).expect(200);

    const off = await get();
    assert.deepEqual(off.body.data, { publicSchedule: false, sharePicksDiscord: false, publicFestival: null, linksResetAt: null, statusLocations: [] });

    await withPool((pool) => pool.query('UPDATE users SET public_schedule = TRUE WHERE username = $1', [user.username]));
    const on = await get();
    assert.equal(on.body.data.publicSchedule, true);
    assert.deepEqual(on.body.data.publicFestival, { id: FEST_ID, name: 'Link Test Fest' });
  });

  test('the public page shows the festival on now, else the next one, else the last one, whatever was joined last', async (t) => {
    const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const festivals = [
      { id: `${FEST_ID}-later`, name: 'Later Fest', days: [inDays(90), inDays(91)] },
      { id: `${FEST_ID}-older`, name: 'Older Fest', days: [inDays(-60)] },
      { id: `${FEST_ID}-ended`, name: 'Ended Fest', days: [inDays(-30), inDays(-29)] },
      { id: `${FEST_ID}-next`, name: 'Next Fest', days: [inDays(20)] },
      { id: `${FEST_ID}-now`, name: 'Now Fest', days: [inDays(-1), inDays(0), inDays(1)] },
    ];
    const ids = festivals.map((f) => f.id);
    t.after(() => withPool(async (pool) => {
      await pool.query('DELETE FROM festival_profiles WHERE festival_id = ANY($1)', [ids]);
      await pool.query('DELETE FROM festival_days WHERE festival_id = ANY($1)', [ids]);
      await pool.query('DELETE FROM festivals WHERE id = ANY($1)', [ids]);
    }));
    // Before the boot, because the server caches the festivals it knows.
    await withPool(async (pool) => {
      for (const { id, name, days } of festivals) {
        await pool.query(
          `INSERT INTO festivals (id, name, location, created_at, updated_at) VALUES ($1, $2, 'Linkville', NOW(), NOW())`,
          [id, name],
        );
        for (const [i, date] of days.entries()) {
          await pool.query('INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ($1, $2, $3, $4)', [id, i, `Day ${i + 1}`, date]);
        }
      }
    });
    const server = await boot();
    const user = await registerUser(server, 'pubpage');
    await withPool((pool) => pool.query('UPDATE users SET public_schedule = TRUE WHERE username = $1', [user.username]));
    const join = ({ id }: { id: string }) => withPool((pool) => pool.query(
      `INSERT INTO festival_profiles (id, festival_id, user_id, name, created_at) VALUES ($1, $1, (SELECT id FROM users WHERE username = $2), $2, clock_timestamp())`,
      [id, user.username],
    ));
    const shown = async () => {
      const page = await server.request.get(`/s/u/${user.username}`).expect(200);
      const sharing = await server.request.get('/api/v1/account/sharing').set('x-user-token', user.token).expect(200);
      const { name } = sharing.body.data.publicFestival;
      assert.ok(page.text.includes(name), `the page shows ${name} too`);
      return name;
    };

    const [later, older, ended, next, now] = festivals;
    await join(older!);
    assert.equal(await shown(), 'Older Fest');
    await join(later!);
    assert.equal(await shown(), 'Later Fest');
    await join(ended!);
    assert.equal(await shown(), 'Later Fest', 'a finished festival does not replace a coming one');
    await join(next!);
    assert.equal(await shown(), 'Next Fest', 'the soonest of two coming festivals');
    await join(now!);
    assert.equal(await shown(), 'Now Fest', 'the festival that is on now');
    await withPool((pool) => pool.query('UPDATE festival_profiles SET deleted_at = NOW() WHERE id = ANY($1)', [[later!.id, next!.id, now!.id]]));
    assert.equal(await shown(), 'Ended Fest', 'the last finished one when nothing is coming');
  });
});
