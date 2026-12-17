/**
 * Contract between Festie and the Discord bot (uhsear/festie-discord-bot, src/festie-api.ts). The bot reads
 * GET /api/v1/festivals, GET /api/v1/festivals/:id and the loopback-only /api/v1/bot routes. This file pins
 * only what the bot depends on: field names and types, enum values, status codes, the { data, error } envelope
 * and the rate-limit headers. Changing any of them here needs a matching bot release.
 * DB-gated like tests/bot-api.test.ts (TEST_DATABASE_URL). Gate and key-handling rules stay in that file.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import { TEST_DATABASE_URL, skip } from './_test-schema';
import type { TestServer } from './_boot-server';

const helpers = skip ? null : await import('./_integration-helpers');

const KEY = 'bot-contract-key';
const HASH = crypto.createHash('sha256').update(KEY).digest('hex');
const A = '111111111111111111';
const B = '222222222222222222';
const C = '333333333333333333';

/** Mirror of the bot's unwrapEnvelope: a 2xx with error == null and data != null, else a failure with the status. */
function botUnwrap(status: number, body: any): { ok: true; data: any } | { ok: false; status: number; message: string } {
  if (status >= 200 && status < 300 && body && body.error == null && body.data != null) return { ok: true, data: body.data };
  return { ok: false, status, message: body?.error?.message ?? 'unexpected response' };
}

const isStringOrNull = (v: unknown) => v === null || typeof v === 'string';
const isClockOrNull = (v: unknown) => v === null || (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v));
const DATE = /^\d{4}-\d{2}-\d{2}$/;

describe('bot contract: public festival endpoints and bot API (database)', { concurrency: 1, skip }, () => {
  const servers: TestServer[] = [];
  afterEach(async () => {
    while (servers.length > 0) await servers.pop()?.close();
  });
  let pool: Pool;
  before(() => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
  });

  // Seeds the standard fixture, then runs `setup` before the planner starts, so its in-memory cache sees the rows.
  async function boot(setup: () => Promise<void> = async () => {}) {
    const server = await helpers!.startServer({ AUTH_RATE_LIMIT_MAX: 1000, DISCORD_BOT_API_KEY_SHA256: HASH }, async () => {
      await helpers!.truncateAllTables(TEST_DATABASE_URL!);
      await helpers!.seedTestData(TEST_DATABASE_URL!);
      await pool.query("UPDATE festivals SET published_at = NOW() WHERE id = 'fest-1'");
      await setup();
    });
    servers.push(server);
    return server;
  }
  const bot = (server: TestServer, path: string) => server.request.get(`/api/v1/bot${path}`).set('x-festie-bot-key', KEY);

  async function linkedUser(server: TestServer, name: string, discordId: string, picks: Record<string, string | null>) {
    const { user } = await helpers!.registerUser(server, `${name}-${Date.now().toString(36)}`.slice(0, 30));
    await pool.query("INSERT INTO user_identities (user_id, provider, subject) VALUES ($1, 'discord', $2)", [user.id, discordId]);
    await pool.query('UPDATE users SET share_picks_discord = true WHERE id = $1', [user.id]);
    const profileId = `prof-${name}-${Date.now().toString(36)}`;
    await pool.query("INSERT INTO festival_profiles (id, festival_id, user_id, name, created_at) VALUES ($1, 'fest-1', $2, 'Me', NOW())", [profileId, user.id]);
    for (const [setId, priority] of Object.entries(picks)) {
      await pool.query('INSERT INTO festival_profile_picks (profile_id, set_id, priority) VALUES ($1, $2, $3)', [profileId, setId, priority]);
    }
  }

  test('GET /festivals: the list item has the fields the bot reads, archived and unpublished festivals are left out', async () => {
    const s = await boot(async () => {
      await pool.query("UPDATE festivals SET time_zone = 'America/New_York', slug = 'test-fest' WHERE id = 'fest-1'");
      await pool.query("INSERT INTO festivals (id, name, location, published_at) VALUES ('fest-draft', 'Draft', 'x', NULL), ('fest-old', 'Old', 'x', NOW())");
      await pool.query("UPDATE festivals SET archived_at = NOW() WHERE id = 'fest-old'");
    });

    const res = await s.request.get('/api/v1/festivals');
    assert.equal(res.status, 200);
    const unwrapped = botUnwrap(res.status, res.body);
    assert.ok(unwrapped.ok);
    assert.ok(Array.isArray(unwrapped.data));
    assert.deepEqual(unwrapped.data.map((f: any) => f.id), ['fest-1'], 'no draft, no archived festival');
    const item = unwrapped.data[0];
    assert.equal(typeof item.id, 'string');
    assert.equal(typeof item.name, 'string');
    assert.ok(isStringOrNull(item.location));
    assert.ok([null, 'times', 'days', 'lineup'].includes(item.scheduleProgress), `scheduleProgress ${item.scheduleProgress}`);
    assert.match(item.startDate, DATE);
    assert.match(item.endDate, DATE);
    assert.equal(item.timeZone, 'America/New_York');
    assert.equal(item.slug, 'test-fest');
    assert.ok(!('seriesId' in item) && !('published' in item), 'admin-only fields stay out of the public list');
    assert.ok(res.headers.etag, 'the list is revalidated by ETag, and a request without If-None-Match never gets a 304');
  });

  test('GET /festivals/:id: the full document has the shape the bot reads (stages, days, sets, lineup, b2bSeparator, timeZone)', async () => {
    const lineup = [
      { id: 'l-1', artists: [{ name: 'Alpha' }], displayName: 'Alpha live', tier: null, dayDate: '2026-06-05', status: 'announced', announcedAt: '2026-03-01T00:00:00.000Z', linkedSetIds: ['set-a'] },
      { id: 'l-2', artists: [{ name: 'Zed' }], displayName: null, tier: null, dayDate: null, status: 'cancelled', announcedAt: '2026-03-01T00:00:00.000Z', linkedSetIds: [] },
    ];
    const s = await boot(async () => {
      await pool.query("UPDATE festivals SET time_zone = 'America/New_York', b2b_separator = ' B2B ', slug = 'test-fest', lineup = $1::jsonb WHERE id = 'fest-1'", [JSON.stringify(lineup)]);
      await pool.query("UPDATE festival_sets SET artists = '[{\"name\":\"Alpha\"}]'::jsonb, display_name = 'Alpha live' WHERE id = 'set-a'");
    });

    const res = await s.request.get('/api/v1/festivals/fest-1');
    const unwrapped = botUnwrap(res.status, res.body);
    assert.ok(unwrapped.ok, JSON.stringify(res.body));
    const f = unwrapped.data;
    assert.equal(f.id, 'fest-1');
    assert.equal(typeof f.name, 'string');
    assert.equal(f.slug, 'test-fest');
    assert.equal(f.timeZone, 'America/New_York');
    assert.equal(f.b2bSeparator, ' B2B ');
    assert.ok(!('seriesId' in f), 'seriesId is admin only');

    assert.ok(Array.isArray(f.stages) && f.stages.length > 0);
    for (const stage of f.stages) assert.ok(typeof stage.id === 'string' && typeof stage.name === 'string');

    assert.ok(Array.isArray(f.days) && f.days.length === 2);
    for (const day of f.days) {
      assert.equal(typeof day.label, 'string');
      assert.match(day.date, DATE);
      assert.ok(Array.isArray(day.sets));
      for (const set of day.sets) {
        assert.equal(typeof set.id, 'string');
        assert.ok(isStringOrNull(set.artist));
        assert.ok(Array.isArray(set.artists), 'artists is always an array');
        for (const a of set.artists) assert.equal(typeof a.name, 'string');
        assert.ok(isStringOrNull(set.stageId));
        assert.ok(isClockOrNull(set.startTime) && isClockOrNull(set.endTime), `${set.startTime}-${set.endTime}`);
        assert.ok(set.displayName === undefined || isStringOrNull(set.displayName));
      }
    }
    const setA = f.days[0].sets.find((x: any) => x.id === 'set-a');
    assert.deepEqual(setA.artists, [{ name: 'Alpha' }]);
    assert.equal(setA.displayName, 'Alpha live');

    assert.ok(Array.isArray(f.lineup));
    assert.equal(f.lineup.length, 2);
    for (const entry of f.lineup) {
      assert.equal(typeof entry.id, 'string');
      assert.ok(Array.isArray(entry.artists));
      assert.ok(isStringOrNull(entry.displayName));
      assert.ok(['announced', 'cancelled'].includes(entry.status));
      assert.ok(isStringOrNull(entry.dayDate));
      assert.ok(Array.isArray(entry.linkedSetIds));
    }
    assert.deepEqual(f.lineup.map((e: any) => [e.id, e.status, e.linkedSetIds]), [['l-1', 'announced', ['set-a']], ['l-2', 'cancelled', []]]);
  });

  test('GET /festivals/:id: an unknown, unpublished or archived festival is 404 in the envelope the bot decodes', async () => {
    const s = await boot(async () => {
      await pool.query("INSERT INTO festivals (id, name, location, published_at) VALUES ('fest-draft', 'Draft', 'x', NULL), ('fest-old', 'Old', 'x', NOW())");
      await pool.query("UPDATE festivals SET archived_at = NOW() WHERE id = 'fest-old'");
    });
    for (const id of ['nope', 'fest-draft']) {
      const res = await s.request.get(`/api/v1/festivals/${id}`);
      assert.equal(res.status, 404, id);
      assert.equal(res.body.data, null);
      assert.equal(typeof res.body.error.message, 'string');
      const unwrapped = botUnwrap(res.status, res.body);
      assert.ok(!unwrapped.ok && unwrapped.status === 404);
    }
  });

  test('bot routes: discord-links and picks use the { data, error: null } envelope with the documented enums', async () => {
    const s = await boot();
    const sets = (await pool.query("SELECT id FROM festival_sets WHERE festival_id = 'fest-1' ORDER BY sort_order LIMIT 3")).rows.map((r) => r.id as string);
    await linkedUser(s, 'ct-caller', A, { [sets[0]!]: 'must' });
    await linkedUser(s, 'ct-friend', B, { [sets[0]!]: 'want-to-see', [sets[1]!]: null, [sets[2]!]: 'must' });

    const links = await bot(s, '/discord-links');
    assert.equal(links.status, 200);
    assert.equal(links.body.error, null);
    for (const link of links.body.data.links) assert.deepEqual(Object.keys(link).sort(), ['discordId', 'sharePicks']);

    // festivalId with a space goes through URLSearchParams ('+') exactly like the bot builds it: decoded, then 404, never 400 or 500.
    const odd = new URLSearchParams({ festivalId: 'a b', discordIds: `${A},${B}`, callerDiscordId: A });
    assert.equal((await bot(s, `/picks?${odd.toString()}`)).status, 404);

    const query = new URLSearchParams({ festivalId: 'fest-1', discordIds: `${A},${B},${C}`, callerDiscordId: A });
    const res = await bot(s, `/picks?${query.toString()}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const data = res.body.data;
    assert.deepEqual(Object.keys(data).sort(), ['callerStatus', 'festivalId', 'users']);
    assert.equal(data.callerStatus, 'ok');
    assert.equal(data.users.length, 3);
    assert.deepEqual(data.users.map((u: any) => u.discordId), [A, B, C], 'same order as requested');
    for (const user of data.users) {
      assert.ok(['ok', 'not_linked', 'not_sharing', 'no_profile'].includes(user.status));
      assert.equal('picks' in user, user.status === 'ok', 'picks are present exactly when status is ok');
      for (const level of Object.values(user.picks ?? {})) assert.ok(['must', 'want-to-see', 'maybe'].includes(level as string));
    }
    assert.deepEqual(data.users[1].picks, { [sets[0]!]: 'want-to-see', [sets[1]!]: 'maybe', [sets[2]!]: 'must' });
    assert.equal(data.users[2].status, 'not_linked');

    // callerStatus has three values. A linked caller who does not share gets not_sharing, and no target carries picks.
    // The bot must handle this value: it is new with the symmetric /clash rule.
    await pool.query("UPDATE users SET share_picks_discord = false WHERE id = (SELECT user_id FROM user_identities WHERE provider = 'discord' AND subject = $1)", [A]);
    const closed = await bot(s, `/picks?${query.toString()}`);
    assert.equal(closed.status, 200);
    assert.deepEqual(Object.keys(closed.body.data).sort(), ['callerStatus', 'festivalId', 'users']);
    assert.equal(closed.body.data.callerStatus, 'not_sharing');
    assert.deepEqual(closed.body.data.users.map((u: any) => [u.discordId, u.status, 'picks' in u]), [[A, 'not_sharing', false], [B, 'not_sharing', false], [C, 'not_linked', false]]);
    const unlinked = await bot(s, `/picks?${new URLSearchParams({ festivalId: 'fest-1', discordIds: `${A},${B}`, callerDiscordId: C }).toString()}`);
    assert.equal(unlinked.body.data.callerStatus, 'not_linked');
  });

  test('bot routes: failures keep the envelope (data null, error.message) with 400, 401, 404 and 403', async () => {
    const s = await boot();
    const missingCaller = await bot(s, `/picks?festivalId=fest-1&discordIds=${A},${B}`);
    const wrongKey = await s.request.get('/api/v1/bot/discord-links').set('x-festie-bot-key', 'wrong');
    const noFestival = await bot(s, `/picks?festivalId=nope&discordIds=${A},${B}&callerDiscordId=${A}`);
    const proxied = await bot(s, '/discord-links').set('x-forwarded-for', '1.2.3.4');
    for (const [res, status] of [[missingCaller, 400], [wrongKey, 401], [noFestival, 404], [proxied, 403]] as const) {
      assert.equal(res.status, status);
      assert.equal(res.body.data, null);
      assert.equal(typeof res.body.error.message, 'string');
      assert.ok(!botUnwrap(res.status, res.body).ok);
    }
  });

  test('bot routes: every answer carries X-RateLimit-*, and the 61st call in a window is 429 with Retry-After', async () => {
    const s = await boot();
    const first = await bot(s, '/discord-links');
    assert.equal(first.status, 200);
    assert.equal(first.headers['x-ratelimit-limit'], '60');
    assert.equal(first.headers['x-ratelimit-remaining'], '59');
    assert.match(first.headers['x-ratelimit-reset'] ?? '', /^\d+$/);
    for (let i = 1; i < 60; i += 1) assert.equal((await bot(s, '/discord-links')).status, 200, `call ${i + 1}`);
    const limited = await bot(s, '/discord-links');
    assert.equal(limited.status, 429);
    assert.equal(limited.headers['x-ratelimit-remaining'], '0');
    assert.match(limited.headers['retry-after'] ?? '', /^\d+$/);
    assert.equal(limited.body.data, null);
    assert.equal(typeof limited.body.error.message, 'string');
    assert.ok(!botUnwrap(limited.status, limited.body).ok);
  });
});
