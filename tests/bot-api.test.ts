/**
 * Bot API (routes/bot.ts) and the Discord share toggle (routes/account.ts).
 * The first block uses stub deps and needs no database: key check, hash config, loopback check.
 * The second block is DB-gated like tests/account.test.ts (TEST_DATABASE_URL).
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, before, describe, test } from 'node:test';
import express from 'express';
import { Pool } from 'pg';
import request from 'supertest';
import createBotRoutes from '../routes/bot';
import { DISCORD_CONSENT_VERSION } from '../packages/shared/src/constants/discordCopy';
import { schemas, validateQuery } from '../lib/schemas';
import { TEST_DATABASE_URL, skip } from './_test-schema';
import type { TestServer } from './_boot-server';

const helpers = skip ? null : await import('./_integration-helpers');

const KEY = 'bot-key-for-tests';
const HASH = crypto.createHash('sha256').update(KEY).digest('hex');

function stubApp(
  hash: string,
  { peer = '127.0.0.1', stores = {}, rateLimit }: { peer?: string; stores?: Record<string, unknown>; rateLimit?: (limit: number, name: string) => express.RequestHandler } = {},
) {
  const deps: any = {
    express,
    config: { DISCORD_BOT_API_KEY_SHA256: hash },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    rateLimit: rateLimit ?? (() => (_req: any, _res: any, next: any) => next()),
    validateQuery,
    schemas,
    setNoStore: (res: any) => res.set('Cache-Control', 'no-store'),
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: number, message: string, code: string) => res.status(status).json({ data: null, error: { message, code } }),
    ErrorCodes: { NOT_FOUND: 'NOT_FOUND', FORBIDDEN: 'FORBIDDEN', AUTH_REQUIRED: 'AUTH_REQUIRED', INTERNAL_ERROR: 'INTERNAL_ERROR' },
    stores: {
      identities: { listDiscordLinks: async () => [{ discordId: '111111111111111111', sharePicks: true }] },
      ...stores,
    },
  };
  const app = express();
  // supertest always connects from loopback, so pretend the raw peer is `peer`.
  app.use((req: any, _res, next) => {
    Object.defineProperty(req.socket, 'remoteAddress', { value: peer, configurable: true });
    next();
  });
  app.use(createBotRoutes(deps));
  return app;
}

describe('bot API gate (stub deps, no database)', () => {
  test('answers 404 when the key hash is unset or malformed, even with the right key', async () => {
    for (const hash of ['', 'abc', HASH.toUpperCase(), HASH.slice(1), HASH + '0', 'g'.repeat(64)]) {
      const res = await request(stubApp(hash)).get('/discord-links').set('x-festie-bot-key', KEY);
      assert.equal(res.status, 404, `hash "${hash.slice(0, 8)}" (${hash.length})`);
    }
  });

  test('401 for a missing, wrong or empty key, with no detail', async () => {
    const app = stubApp(HASH);
    for (const key of [undefined, 'wrong', '']) {
      const req = request(app).get('/discord-links');
      const res = await (key === undefined ? req : req.set('x-festie-bot-key', key));
      assert.equal(res.status, 401);
      assert.equal(res.body.error.message, 'Unauthorized');
    }
    assert.equal((await request(app).get('/discord-links').set('authorization', `Bearer ${KEY}`)).status, 401);
  });

  test('the right key from loopback works', async () => {
    const res = await request(stubApp(HASH)).get('/discord-links').set('x-festie-bot-key', KEY);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.deepEqual(res.body.data, { links: [{ discordId: '111111111111111111', sharePicks: true }] });
  });

  test('refuses a non-loopback peer, even with the right key', async () => {
    for (const peer of ['203.0.113.5', '198.51.100.7', '::ffff:203.0.113.5', '2001:db8::1']) {
      const res = await request(stubApp(HASH, { peer })).get('/discord-links').set('x-festie-bot-key', KEY);
      assert.equal(res.status, 403, peer);
    }
  });

  test('refuses proxy headers from a loopback peer, even with the right key', async () => {
    for (const header of ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for']) {
      const res = await request(stubApp(HASH)).get('/discord-links').set('x-festie-bot-key', KEY).set(header, '1.2.3.4');
      assert.equal(res.status, 403, header);
    }
  });

  // Counting stand-in for rateLimit: answers 429 once `allowed` calls have passed.
  function countingLimiter(allowed: number) {
    const state = { factoryArgs: [] as unknown[][], reached: 0 };
    const rateLimit = (...args: [number, string]) => {
      state.factoryArgs.push(args);
      return (_req: any, res: any, next: any) => {
        state.reached += 1;
        if (state.reached > allowed) return res.status(429).json({ data: null, error: { message: 'Too many requests', code: 'RATE_LIMITED' } });
        return next();
      };
    };
    return { state, rateLimit };
  }

  test('rate limit runs before the key check: a wrong-key guesser gets 429, not 401', async () => {
    const { state, rateLimit } = countingLimiter(3);
    const app = stubApp(HASH, { rateLimit });
    assert.deepEqual(state.factoryArgs, [[60, 'bot-api']]);
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await request(app).get('/discord-links').set('x-festie-bot-key', 'wrong')).status, 401, `call ${i + 1}`);
    }
    assert.equal((await request(app).get('/discord-links').set('x-festie-bot-key', 'wrong')).status, 429);
    assert.equal((await request(app).get('/discord-links').set('x-festie-bot-key', KEY)).status, 429, 'the right key is throttled too');
    assert.equal(state.reached, 5);
  });

  test('rate limit is not reached while the key hash is unset: 404 first', async () => {
    const { state, rateLimit } = countingLimiter(0);
    const res = await request(stubApp('', { rateLimit })).get('/discord-links').set('x-festie-bot-key', 'wrong');
    assert.equal(res.status, 404);
    assert.equal(state.reached, 0);
  });

  test('picks needs a valid query: 2 to 5 distinct snowflake ids and a caller id', async () => {
    const app = stubApp(HASH);
    const bad = [
      'festivalId=fest-1&discordIds=111111111111111111&callerDiscordId=111111111111111111',
      'festivalId=fest-1&discordIds=111111111111111111,111111111111111111&callerDiscordId=111111111111111111',
      'festivalId=fest-1&discordIds=1,2&callerDiscordId=111111111111111111',
      'festivalId=fest-1&discordIds=111111111111111111,222222222222222222,333333333333333333,444444444444444444,555555555555555555,666666666666666666&callerDiscordId=111111111111111111',
      'festivalId=fest-1&discordIds=111111111111111111,222222222222222222',
      'discordIds=111111111111111111,222222222222222222&callerDiscordId=111111111111111111',
    ];
    for (const q of bad) assert.equal((await request(app).get(`/picks?${q}`).set('x-festie-bot-key', KEY)).status, 400, q);
  });
});

describe('bot API picks and Discord share toggle (database)', { concurrency: 1, skip }, () => {
  const servers: TestServer[] = [];
  afterEach(async () => {
    while (servers.length > 0) await servers.pop()?.close();
  });

  const A = '111111111111111111';
  const B = '222222222222222222';
  const C = '333333333333333333';
  const D = '444444444444444444';
  const E = '555555555555555555';
  const tag = Date.now().toString(36);
  let pool: Pool;
  before(() => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL });
  });

  async function boot(overrides: Record<string, unknown> = { DISCORD_BOT_API_KEY_SHA256: HASH }) {
    const server = await helpers!.startServer({ AUTH_RATE_LIMIT_MAX: 1000, ...overrides });
    servers.push(server);
    await pool.query("UPDATE festivals SET published_at = NOW() WHERE id = 'fest-1'");
    return server;
  }
  const bot = (server: TestServer, path: string) => server.request.get(`/api/v1/bot${path}`).set('x-festie-bot-key', KEY);
  const mutate = (r: any) => r.set(helpers!.TRUSTED_MUTATION_HEADER, '1');

  async function user(server: TestServer, name: string, discordId?: string, opts: { share?: boolean; profile?: boolean; picks?: Record<string, string | null> } = {}) {
    const { user: u, token } = await helpers!.registerUser(server, `${name}-${tag}`.slice(0, 30));
    if (discordId) {
      await pool.query("INSERT INTO user_identities (user_id, provider, subject) VALUES ($1, 'discord', $2)", [u.id, discordId]);
      await pool.query('UPDATE users SET share_picks_discord = $2 WHERE id = $1', [u.id, opts.share === true]);
    }
    let profileId: string | null = null;
    if (opts.profile) {
      profileId = `prof-${name}-${tag}`;
      await pool.query("INSERT INTO festival_profiles (id, festival_id, user_id, name, created_at) VALUES ($1, 'fest-1', $2, 'Me', NOW())", [profileId, u.id]);
      for (const [setId, priority] of Object.entries(opts.picks ?? {})) {
        await pool.query('INSERT INTO festival_profile_picks (profile_id, set_id, priority) VALUES ($1, $2, $3)', [profileId, setId, priority]);
      }
    }
    return { id: u.id as string, token: token as string, username: u.username as string, profileId };
  }
  const setIds = async () => (await pool.query("SELECT id FROM festival_sets WHERE festival_id = 'fest-1' ORDER BY sort_order LIMIT 3")).rows.map((r) => r.id as string);

  test('discord-links lists only active linked users with their consent', async () => {
    const s = await boot();
    await user(s, 'dl-on', A, { share: true });
    await user(s, 'dl-off', B);
    const gone = await user(s, 'dl-gone', C, { share: true });
    await user(s, 'dl-plain');
    await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [gone.id]);

    const res = await bot(s, '/discord-links');
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.data.links.sort((x: any, y: any) => x.discordId.localeCompare(y.discordId)),
      [{ discordId: A, sharePicks: true }, { discordId: B, sharePicks: false }],
    );
    const text = JSON.stringify(res.body);
    assert.ok(!/@example\.com|dl-on|dl-off/.test(text), 'no email or username');
  });

  // The lifecycle tests below drive the real account routes, not SQL, so a change to a route that forgets the bot API shows up here.
  const PASSWORD = helpers ? helpers.DEFAULT_PASSWORD : '';
  const linkIds = async (s: TestServer) => ((await bot(s, '/discord-links')).body.data.links as Array<{ discordId: string; sharePicks: boolean }>);
  const pickStatus = async (s: TestServer, id: string, caller: string) =>
    (await bot(s, `/picks?festivalId=fest-1&discordIds=${id},${caller}&callerDiscordId=${caller}`)).body.data.users[0].status;

  test('DELETE /account drops the user from discord-links at once; the grace-window sign-in restores the link', async () => {
    const s = await boot();
    const [s1] = await setIds();
    const gone = await user(s, 'lc-del', A, { share: true, profile: true, picks: { [s1!]: 'must' } });
    await user(s, 'lc-stay', B, { share: true, profile: true, picks: { [s1!]: 'must' } });
    assert.deepEqual((await linkIds(s)).map((l) => l.discordId).sort(), [A, B]);
    assert.equal(await pickStatus(s, A, B), 'ok');

    const res = await mutate(s.request.delete('/api/v1/account/').set('x-user-token', gone.token)).send({ password: PASSWORD });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await linkIds(s), [{ discordId: B, sharePicks: true }]);
    assert.equal(await pickStatus(s, A, B), 'not_linked', 'a soft-deleted user is not_linked for /clash');
    assert.equal((await pool.query("SELECT COUNT(*)::int AS n FROM user_identities WHERE user_id = $1 AND provider = 'discord'", [gone.id])).rows[0].n, 1, 'the identity row waits for the grace window');

    const back = await helpers!.loginUser(s, gone.username, PASSWORD);
    assert.equal(back.reactivated, true);
    assert.deepEqual((await linkIds(s)).map((l) => l.discordId).sort(), [A, B]);
  });

  test('retention purge of a user soft-deleted over 30 days ago removes the Discord link for good', async () => {
    const s = await boot();
    const old = await user(s, 'lc-old', A, { share: true });
    const fresh = await user(s, 'lc-fresh', B, { share: true });
    await pool.query("UPDATE users SET deleted_at = NOW() - INTERVAL '31 days' WHERE id = $1", [old.id]);
    await pool.query("UPDATE users SET deleted_at = NOW() - INTERVAL '29 days' WHERE id = $1", [fresh.id]);
    assert.deepEqual(await linkIds(s), [], 'both are already absent while soft-deleted');

    await pool.query('SELECT retention_cleanup()');
    const rows = (await pool.query("SELECT user_id FROM user_identities WHERE provider = 'discord' AND subject = ANY($1)", [[A, B]])).rows;
    assert.deepEqual(rows.map((r) => r.user_id), [fresh.id], 'the 31-day user and its identity are gone, the 29-day user waits');
    assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM users WHERE id = $1', [old.id])).rows[0].n, 0);
    assert.equal(await pickStatus(s, A, B), 'not_linked');
  });

  test('DELETE /auth/identities/discord drops the link and the consent at once', async () => {
    const s = await boot();
    const [s1] = await setIds();
    const un = await user(s, 'lc-unlink', A, { share: true, profile: true, picks: { [s1!]: 'must' } });
    await user(s, 'lc-other', B, { share: true, profile: true, picks: { [s1!]: 'must' } });
    assert.equal(await pickStatus(s, A, B), 'ok');

    await mutate(s.request.post('/api/v1/auth/reauth').set('x-user-token', un.token)).send({ password: PASSWORD }).expect(200);
    const res = await mutate(s.request.delete('/api/v1/auth/identities/discord').set('x-user-token', un.token));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await linkIds(s), [{ discordId: B, sharePicks: true }]);
    assert.equal(await pickStatus(s, A, B), 'not_linked');
    assert.equal((await pool.query('SELECT share_picks_discord AS f FROM users WHERE id = $1', [un.id])).rows[0].f, false, 'consent does not outlive the link');
  });

  test('turning sharing off keeps the link (role stays) but flips sharePicks to false and picks to not_sharing', async () => {
    const s = await boot();
    const [s1] = await setIds();
    const off = await user(s, 'lc-off', A, { share: true, profile: true, picks: { [s1!]: 'must' } });
    await user(s, 'lc-peer', B, { share: true, profile: true, picks: { [s1!]: 'must' } });
    const put = await mutate(s.request.put('/api/v1/account/discord-sharing').set('x-user-token', off.token)).send({ enabled: false });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.deepEqual((await linkIds(s)).sort((x, y) => x.discordId.localeCompare(y.discordId)), [{ discordId: A, sharePicks: false }, { discordId: B, sharePicks: true }]);
    assert.equal(await pickStatus(s, A, B), 'not_sharing');
  });

  test('the bot API is 404 when no key hash is configured, 401 without a key', async () => {
    const off = await boot({});
    assert.equal((await bot(off, '/discord-links')).status, 404);
    const on = await boot();
    assert.equal((await on.request.get('/api/v1/bot/discord-links')).status, 401);
  });

  test('picks covers all four statuses, a soft-deleted user and a blocked caller, with no email or username', async () => {
    const s = await boot();
    const [s1, s2, s3] = await setIds();
    const caller = await user(s, 'pk-caller', A, { share: true, profile: true, picks: { [s1!]: 'must' } });
    const ok = await user(s, 'pk-ok', B, { share: true, profile: true, picks: { [s1!]: 'must', [s2!]: 'want-to-see', [s3!]: null } });
    await user(s, 'pk-off', C, { share: false, profile: true, picks: { [s1!]: 'must' } });
    await user(s, 'pk-noprof', D, { share: true });
    const blocker = await user(s, 'pk-blocker', E, { share: true, profile: true, picks: { [s1!]: 'must' } });
    await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [blocker.id, caller.id]);

    const q = (ids: string[], caller_ = A) => `/picks?festivalId=fest-1&discordIds=${ids.join(',')}&callerDiscordId=${caller_}`;
    const res = await bot(s, q([B, C, D, E, '999999999999999999']));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.festivalId, 'fest-1');
    assert.equal(res.body.data.callerStatus, 'ok');
    assert.deepEqual(res.body.data.users, [
      { discordId: B, status: 'ok', picks: { [s1!]: 'must', [s2!]: 'want-to-see', [s3!]: 'maybe' } },
      { discordId: C, status: 'not_sharing' },
      { discordId: D, status: 'no_profile' },
      { discordId: E, status: 'not_sharing' },
      { discordId: '999999999999999999', status: 'not_linked' },
    ]);
    const text = JSON.stringify(res.body);
    assert.ok(!text.includes('@example.com') && !text.includes(ok.username) && !text.includes(ok.id), 'no email, username or user id');

    // A soft-deleted user is not_linked, and a deleted profile is no_profile.
    await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [ok.id]);
    const afterDelete = await bot(s, q([B, D]));
    assert.deepEqual(afterDelete.body.data.users, [{ discordId: B, status: 'not_linked' }, { discordId: D, status: 'no_profile' }]);
    await pool.query("UPDATE festival_profiles SET deleted_at = NOW() WHERE id = $1", [blocker.profileId]);
    const unblockedGone = await bot(s, q([A, E]));
    assert.equal(unblockedGone.body.data.users[1].status, 'not_sharing', 'the block still wins over no_profile');
  });

  test('an unlinked or soft-deleted caller gets callerStatus not_linked and no picks for anyone', async () => {
    const s = await boot();
    const [s1] = await setIds();
    await user(s, 'nl-b', B, { share: true, profile: true, picks: { [s1!]: 'must' } });
    await user(s, 'nl-c', C, { share: true, profile: true, picks: { [s1!]: 'must' } });
    const q = (caller: string) => `/picks?festivalId=fest-1&discordIds=${B},${C}&callerDiscordId=${caller}`;

    const unknown = await bot(s, q(D));
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.data.callerStatus, 'not_linked');
    assert.deepEqual(unknown.body.data.users, [{ discordId: B, status: 'not_sharing' }, { discordId: C, status: 'not_sharing' }]);

    const deleted = await user(s, 'nl-del', A, { share: true });
    await pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [deleted.id]);
    const res = await bot(s, q(A));
    assert.equal(res.body.data.callerStatus, 'not_linked');
    assert.deepEqual(res.body.data.users, [{ discordId: B, status: 'not_sharing' }, { discordId: C, status: 'not_sharing' }]);

    assert.equal((await bot(s, `/picks?festivalId=fest-1&discordIds=${B},${C}`)).status, 400, 'callerDiscordId is required');
  });

  test('picks refuses unknown, unpublished and archived festivals with 404', async () => {
    const s = await boot();
    const q = (id: string) => `/picks?festivalId=${id}&discordIds=${A},${B}&callerDiscordId=${A}`;
    assert.equal((await bot(s, q('nope'))).status, 404);
    await pool.query("UPDATE festivals SET archived_at = NOW() WHERE id = 'fest-1'");
    assert.equal((await bot(s, q('fest-1'))).status, 404, 'archived');
    await pool.query("UPDATE festivals SET archived_at = NULL, published_at = NULL WHERE id = 'fest-1'");
    assert.equal((await bot(s, q('fest-1'))).status, 404, 'unpublished');
  });

  test('share toggle: default off, needs a Discord link to turn on, off again, and 401/400 guards', async () => {
    const s = await boot();
    const u = await user(s, 'tg-user');
    const get = () => s.request.get('/api/v1/account/discord-sharing').set('x-user-token', u.token);
    const put = (body: unknown) => mutate(s.request.put('/api/v1/account/discord-sharing').set('x-user-token', u.token)).send(body as any);

    assert.equal((await s.request.get('/api/v1/account/discord-sharing')).status, 401);
    assert.deepEqual((await get()).body.data, { enabled: false });
    assert.equal((await put({ enabled: true })).status, 409, 'not linked');
    assert.equal((await put({ enabled: 'yes' })).status, 400);
    assert.equal((await put({ enabled: false })).status, 200);

    await pool.query("INSERT INTO user_identities (user_id, provider, subject) VALUES ($1, 'discord', $2)", [u.id, D]);
    assert.deepEqual((await put({ enabled: true })).body.data, { enabled: true });
    assert.deepEqual((await get()).body.data, { enabled: true });
    assert.equal((await pool.query('SELECT share_picks_discord AS f FROM users WHERE id = $1', [u.id])).rows[0].f, true);
    assert.deepEqual((await put({ enabled: false })).body.data, { enabled: false });
    assert.deepEqual((await get()).body.data, { enabled: false });
  });

  test('the share toggle writes an audit row that says which way it went', async () => {
    const s = await boot();
    const u = await user(s, 'au-user', D);
    const put = (enabled: boolean) => mutate(s.request.put('/api/v1/account/discord-sharing').set('x-user-token', u.token)).send(enabled ? { enabled, copyVersion: DISCORD_CONSENT_VERSION } : { enabled });
    assert.equal((await put(true)).status, 200);
    assert.equal((await put(false)).status, 200);
    let rows: any[] = [];
    for (let i = 0; i < 40 && rows.length < 2; i++) {
      rows = (await pool.query("SELECT details_json::jsonb AS d FROM audit_log WHERE actor_id = $1 AND details_json::jsonb ? 'enabled' ORDER BY created_at", [u.id])).rows;
      if (rows.length < 2) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.deepEqual(rows.map((r) => r.d), [{ enabled: true, copyVersion: DISCORD_CONSENT_VERSION }, { enabled: false }]);
  });

  test('picks: a linked caller who does not share gets callerStatus not_sharing and no picks, until they allow it', async () => {
    const s = await boot();
    const [s1] = await setIds();
    const caller = await user(s, 'cs-caller', A, { share: false });
    await user(s, 'cs-b', B, { share: true, profile: true, picks: { [s1!]: 'must' } });
    await user(s, 'cs-c', C, { share: true, profile: true, picks: { [s1!]: 'want-to-see' } });
    const q = `/picks?festivalId=fest-1&discordIds=${B},${C},${D}&callerDiscordId=${A}`;

    const refused = await bot(s, q);
    assert.equal(refused.status, 200);
    assert.equal(refused.body.data.callerStatus, 'not_sharing');
    assert.deepEqual(refused.body.data.users, [
      { discordId: B, status: 'not_sharing' },
      { discordId: C, status: 'not_sharing' },
      { discordId: D, status: 'not_linked' },
    ]);
    assert.ok(!JSON.stringify(refused.body).includes('picks'), 'no pick data leaves for a caller who does not share');

    const put = (enabled: boolean) => mutate(s.request.put('/api/v1/account/discord-sharing').set('x-user-token', caller.token)).send({ enabled });
    assert.equal((await put(true)).status, 200);
    const allowed = await bot(s, q);
    assert.equal(allowed.body.data.callerStatus, 'ok');
    assert.deepEqual(allowed.body.data.users.map((u: any) => u.status), ['ok', 'ok', 'not_linked']);

    assert.equal((await put(false)).status, 200);
    assert.equal((await bot(s, q)).body.data.callerStatus, 'not_sharing', 'turning it off closes comparisons for the caller at once');
  });

  test('the consent record: turning sharing on stores when and which text, the export shows it, and off clears it', async () => {
    const s = await boot();
    const u = await user(s, 'cr-user', D);
    const auth = (r: any) => r.set('x-user-token', u.token);
    const row = async () => (await pool.query('SELECT share_picks_discord AS f, share_picks_discord_at AS at, share_picks_discord_copy_version AS v FROM users WHERE id = $1', [u.id])).rows[0];

    assert.deepEqual(await row(), { f: false, at: null, v: null });
    assert.equal((await mutate(auth(s.request.put('/api/v1/account/discord-sharing'))).send({ enabled: true, copyVersion: DISCORD_CONSENT_VERSION })).status, 200);
    const on = await row();
    assert.equal(on.f, true);
    assert.equal(on.v, DISCORD_CONSENT_VERSION);
    assert.ok(Math.abs(on.at.getTime() - Date.now()) < 60_000, 'the grant time is now');
    // The export is limited to one a day, so this is the only one in the test.
    const exported = await auth(s.request.get('/api/v1/account/export'));
    assert.equal(exported.status, 200, JSON.stringify(exported.body));
    const shown = exported.body.data.user.sharing;
    assert.equal(shown.sharePicksDiscord, true);
    assert.equal(shown.sharePicksDiscordCopyVersion, DISCORD_CONSENT_VERSION);
    assert.equal(shown.sharePicksDiscordAt, on.at.toISOString());
    assert.equal(exported.body.data.exportVersion, '1.2', 'the export version does not change');

    assert.equal((await mutate(auth(s.request.put('/api/v1/account/discord-sharing'))).send({ enabled: false })).status, 200);
    assert.deepEqual(await row(), { f: false, at: null, v: null });
  });

  test('the consent record keeps the version the client sent, never the server constant, and NULL when none came', async () => {
    const s = await boot();
    const u = await user(s, 'cv-user', D);
    const put = (body: unknown) => mutate(s.request.put('/api/v1/account/discord-sharing').set('x-user-token', u.token)).send(body as any);
    const version = async () => (await pool.query('SELECT share_picks_discord_copy_version AS v FROM users WHERE id = $1', [u.id])).rows[0].v;

    assert.equal((await put({ enabled: true, copyVersion: '2020-01-02' })).status, 200);
    assert.equal(await version(), '2020-01-02', 'an older client is recorded under the text it showed');
    assert.equal((await put({ enabled: false })).status, 200);
    assert.equal((await put({ enabled: true })).status, 200);
    assert.equal(await version(), null, 'no version sent, none stored');
    assert.equal((await put({ enabled: true, copyVersion: 'not a date' })).status, 400);
    assert.equal(await version(), null, 'a malformed version is refused and changes nothing');
  });

  test('Stop all sharing clears the consent record, and deleting the account turns sharing off so a restore does not resume it', async () => {
    const s = await boot();
    const u = await user(s, 'cd-user', E);
    const auth = (r: any) => r.set('x-user-token', u.token);
    const row = async () => (await pool.query('SELECT share_picks_discord AS f, share_picks_discord_at AS at, share_picks_discord_copy_version AS v FROM users WHERE id = $1', [u.id])).rows[0];
    const grant = () => mutate(auth(s.request.put('/api/v1/account/discord-sharing'))).send({ enabled: true });

    assert.equal((await grant()).status, 200);
    assert.equal((await mutate(auth(s.request.post('/api/v1/account/stop-sharing'))).send({})).status, 200);
    assert.deepEqual(await row(), { f: false, at: null, v: null });

    assert.equal((await grant()).status, 200);
    const del = await mutate(auth(s.request.delete('/api/v1/account/'))).send({ password: 'Str0ngTest!Pw' });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    assert.deepEqual(await row(), { f: false, at: null, v: null }, 'deleted accounts hold no grant');

    const login = await mutate(s.request.post('/api/v1/auth/login')).send({ username: u.username, password: 'Str0ngTest!Pw' });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    assert.equal(login.body.data.reactivated, true);
    assert.deepEqual(await row(), { f: false, at: null, v: null }, 'the restored account starts with sharing off');
    const links = await bot(s, '/discord-links');
    assert.deepEqual(links.body.data.links.filter((l: any) => l.discordId === E), [{ discordId: E, sharePicks: false }]);
  });

  test('stop-sharing clears the flag; GET /account/sharing and the data export include sharePicksDiscord', async () => {
    const s = await boot();
    const u = await user(s, 'ss-user', A, { share: true });
    const auth = (r: any) => r.set('x-user-token', u.token);

    assert.equal((await auth(s.request.get('/api/v1/account/sharing'))).body.data.sharePicksDiscord, true);
    const exported = await auth(s.request.get('/api/v1/account/export'));
    assert.equal(exported.status, 200);
    assert.equal(exported.body.data.user.sharing.sharePicksDiscord, true);

    const stop = await mutate(auth(s.request.post('/api/v1/account/stop-sharing')));
    assert.equal(stop.status, 200);
    assert.equal((await pool.query('SELECT share_picks_discord AS f FROM users WHERE id = $1', [u.id])).rows[0].f, false);
    assert.equal((await auth(s.request.get('/api/v1/account/sharing'))).body.data.sharePicksDiscord, false);
    const afterDiscord = await bot(s, `/picks?festivalId=fest-1&discordIds=${A},${B}&callerDiscordId=${A}`);
    assert.equal(afterDiscord.body.data.users[0].status, 'not_sharing', 'the bot API stops returning picks at once');
  });
});
