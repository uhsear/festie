/**
 * Integration tests: Sign in with Discord (routes/oauth-discord.ts) — /start, /callback,
 * /redeem and /link-ticket, the Discord accept outcomes, provider dispatch, the avatar
 * import and unlink. A fetch stub stands in for discord.com and its CDN; the real
 * Discord API is never called.
 *
 * Skip-gate on TEST_DATABASE_URL (Docker test DB, port 5433, a *_test database).
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import { Pool } from 'pg';
import sharp from 'sharp';
import request from 'supertest';

import { loadConfig } from '../lib/config';
import { isProviderEnabled } from '../lib/oauth/accept';
import { discordAvatarUrl, downloadDiscordAvatar, sha256base64url } from '../lib/oauth/discord';
import { sha256hex } from '../lib/oauth/verify';
import { bootServer } from './_boot-server';
import { TEST_DATABASE_URL, skip } from './_test-schema';

const TRUSTED = 'x-festie-request';
const PASSWORD = 'discord-test-password-pass';
const RUN = `dc${Date.now().toString(36)}`;
const BASE = '/api/v1/auth/oauth/discord';
const REDIRECT_URI = 'https://staging.example.test/api/v1/auth/oauth/discord/callback';
const FLOW_COOKIE = '__Secure-festie_discord_flow';

let counter = 0;
const uniqueName = (tag: string) => `${RUN}${tag}${++counter}`.slice(0, 30);
const snowflake = () => String(100_000_000_000_000_000n + BigInt(Date.now()) * 1000n + BigInt(++counter));
const avatarHash = () => crypto.randomBytes(16).toString('hex');

async function withPool<T>(fn: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

// ── The Discord stub ──────────────────────────────────────────────────────────

interface DiscordProfileStub {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
  email: string | null;
  verified: boolean;
}
type AvatarMode = 'ok' | 'wrong-type' | 'oversize' | 'redirect' | 'timeout' | 'foreign-host';

interface DiscordStub {
  profile: DiscordProfileStub;
  tokenStatus: number;
  revokeStatus: number;
  avatarMode: AvatarMode;
  calls: Array<{ url: string; body?: URLSearchParams; auth?: string }>;
}

function newProfile(overrides: Partial<DiscordProfileStub> = {}): DiscordProfileStub {
  return {
    id: snowflake(),
    username: uniqueName('du'),
    global_name: 'Dee Jay',
    avatar: avatarHash(),
    email: `${uniqueName('de')}@example.com`,
    verified: true,
    ...overrides,
  };
}

let png: Buffer;
let tmpDir: string;

function makeFetch(stub: DiscordStub): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body instanceof URLSearchParams ? init.body : undefined;
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
    stub.calls.push({ url, body, auth });
    if (url === 'https://discord.com/api/oauth2/token') {
      return stub.tokenStatus === 200
        ? Response.json({ access_token: 'discord-access-token-secret', token_type: 'Bearer' })
        : new Response('{}', { status: stub.tokenStatus });
    }
    if (url === 'https://discord.com/api/users/@me') return Response.json(stub.profile);
    if (url === 'https://discord.com/api/oauth2/token/revoke') return new Response('{}', { status: stub.revokeStatus });
    if (url.startsWith('https://cdn.discordapp.com/avatars/')) {
      switch (stub.avatarMode) {
        case 'redirect':
          throw new TypeError('fetch failed: unexpected redirect');
        case 'timeout':
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        case 'wrong-type':
          return new Response(new Uint8Array(png), { headers: { 'content-type': 'text/html' } });
        case 'oversize':
          // No Content-Length: the stream is counted, not trusted.
          return new Response(
            new ReadableStream({
              pull(controller) {
                controller.enqueue(new Uint8Array(1024 * 1024));
              },
            }),
            { headers: { 'content-type': 'image/png' } },
          );
        case 'foreign-host': {
          const res = new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
          Object.defineProperty(res, 'url', { value: 'https://evil.example/avatar.png' });
          return res;
        }
        default:
          return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
      }
    }
    throw new Error(`unexpected fetch to ${url}`);
  }) as typeof fetch;
}

before(async () => {
  if (skip) return;
  png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#2266cc' } }).png().toBuffer();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'festie-discord-'));
});

after(async () => {
  if (skip) return;
  fs.rmSync(tmpDir, { recursive: true, force: true });
  await withPool(async (pool) => {
    const like = [`${RUN}%`];
    const ids = '(SELECT id FROM users WHERE username LIKE $1)';
    await pool.query(`DELETE FROM email_verification_tokens WHERE user_id IN ${ids}`, like);
    await pool.query(`DELETE FROM refresh_tokens WHERE user_id IN ${ids}`, like);
    await pool.query(`DELETE FROM user_sessions WHERE user_id IN ${ids}`, like);
    await pool.query(`DELETE FROM user_roles WHERE user_id IN ${ids}`, like);
    await pool.query('DELETE FROM users WHERE username LIKE $1', like);
  });
});

// ── The server ────────────────────────────────────────────────────────────────

async function startServer({ configured = true, only = 'discord' }: { configured?: boolean; only?: 'discord' | 'apple' } = {}) {
  const stub: DiscordStub = { profile: newProfile(), tokenStatus: 200, revokeStatus: 200, avatarMode: 'ok', calls: [] };
  const appleKeyPath = path.join(tmpDir, 'AuthKey_TEST.p8');
  if (only === 'apple') fs.writeFileSync(appleKeyPath, 'not a real key\n');
  const apple =
    only === 'apple'
      ? {
          APPLE_TEAM_ID: 'TEAMTEST01',
          APPLE_SIGNIN_KEY_ID: 'KEYTEST001',
          APPLE_SIGNIN_KEY_PATH: appleKeyPath,
          OAUTH_TOKEN_KEY: crypto.randomBytes(32).toString('base64'),
        }
      : { APPLE_SIGNIN_KEY_ID: '', APPLE_SIGNIN_KEY_PATH: '', OAUTH_TOKEN_KEY: '' };
  const booted = await bootServer(TEST_DATABASE_URL!, {
    MAX_USERS: 1_000_000,
    AUTH_RATE_LIMIT_MAX: 1000,
    RESEND_API_KEY: '',
    EMAIL_FROM: 'test@example.com',
    PUBLIC_DIR: tmpDir,
    GOOGLE_WEB_CLIENT_ID: '',
    GOOGLE_IOS_CLIENT_ID: '',
    GOOGLE_ANDROID_CLIENT_IDS: '',
    APPLE_SERVICES_ID: '',
    ...apple,
    DISCORD_CLIENT_ID: configured && only === 'discord' ? 'discord-client-id' : '',
    DISCORD_CLIENT_SECRET: configured && only === 'discord' ? 'discord-client-secret' : '',
    DISCORD_REDIRECT_URI: configured && only === 'discord' ? REDIRECT_URI : '',
    oauthDiscordFetch: makeFetch(stub),
  });
  return { api: request(booted.planner.server), origin: booted.baseUrl, stub, config: booted.planner.config, close: booted.close };
}

type Server = Awaited<ReturnType<typeof startServer>>;
const servers: Server[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()!.close().catch(() => {});
});
async function server(opts?: Parameters<typeof startServer>[0]) {
  const s = await startServer(opts);
  servers.push(s);
  return s;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const post = (s: Server, url: string, token: string | null, body: Record<string, unknown> = {}) => {
  const req = s.api.post(url).set(TRUSTED, '1').set('x-festie-client', 'native');
  if (token) req.set('x-user-token', token);
  return req.send(body);
};

async function passwordUser(s: Server) {
  const username = uniqueName('p');
  const res = await post(s, '/api/v1/auth/register', null, {
    username,
    password: PASSWORD,
    confirmPassword: PASSWORD,
    dateOfBirth: '1995-01-01',
    tosAccepted: true,
    email: `${username}@example.com`,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { username, email: `${username}@example.com`, token: res.body.data.token as string, userId: res.body.data.user.id as string };
}

/** A second session of the same account. */
async function secondSession(s: Server, username: string): Promise<string> {
  const res = await post(s, '/api/v1/auth/login', null, { username, password: PASSWORD });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data.token;
}

const reauthWithPassword = (s: Server, token: string) => post(s, '/api/v1/auth/reauth', token, { password: PASSWORD });

const appVerifier = () => crypto.randomBytes(32).toString('base64url');

interface Started {
  res: request.Response;
  state: string;
  location: URL;
  flowCookie: string | null;
}

function parseStart(res: request.Response): Started {
  const location = res.headers.location ? new URL(res.headers.location) : new URL('https://none.invalid/');
  const setCookie = ([] as string[]).concat((res.headers['set-cookie'] as unknown as string[]) ?? []);
  const flow = setCookie.find((c) => c.startsWith(`${FLOW_COOKIE}=`));
  return { res, state: location.searchParams.get('state') ?? '', location, flowCookie: flow ? flow.split(';')[0]!.split('=')[1]! : null };
}

/** Web /start: the session, when given, travels as the session cookie. */
async function startWeb(s: Server, query: Record<string, string>, sessionToken?: string): Promise<Started> {
  const req = s.api.get(`${BASE}/start`).query({ platform: 'web', ...query });
  if (sessionToken) req.set('Cookie', `festie_session=${sessionToken}`);
  return parseStart(await req);
}

async function startApp(s: Server, query: Record<string, string>, verifier = appVerifier()) {
  const res = await s.api.get(`${BASE}/start`).query({ platform: 'app', app_challenge: sha256base64url(verifier), ...query });
  return { ...parseStart(res), verifier };
}

async function mintTicket(s: Server, token: string, intent: 'link' | 'reauth') {
  const res = await post(s, `${BASE}/link-ticket`, token, { intent });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data.ticket as string;
}

async function callback(s: Server, started: Started, { code = 'discord-code', error, cookie }: { code?: string; error?: string; cookie?: string | null } = {}) {
  const req = s.api.get(`${BASE}/callback`).query(error ? { state: started.state, error } : { state: started.state, code });
  const flow = cookie === undefined ? started.flowCookie : cookie;
  if (flow) req.set('Cookie', `${FLOW_COOKIE}=${flow}`);
  return req;
}

const resultCodeOf = (res: request.Response): string => {
  assert.equal(res.status, 302, JSON.stringify(res.body));
  return new URL(res.headers.location!, 'https://x.invalid').searchParams.get('code')!;
};

function redeem(s: Server, code: string, { cookie, verifier, token, native = false }: { cookie?: string | null; verifier?: string; token?: string; native?: boolean } = {}) {
  const req = s.api.post(`${BASE}/redeem`).set(TRUSTED, '1');
  if (native) req.set('x-festie-client', 'native');
  else req.set('Origin', s.origin);
  if (cookie) req.set('Cookie', `${FLOW_COOKIE}=${cookie}${token && !native ? `; festie_session=${token}` : ''}`);
  else if (token && !native) req.set('Cookie', `festie_session=${token}`);
  if (token && native) req.set('x-user-token', token);
  return req.send({ code, ...(verifier ? { app_verifier: verifier } : {}) });
}

/** A full web login flow up to the redeem call. */
async function webLoginRedeem(s: Server) {
  const started = await startWeb(s, { intent: 'login' });
  const code = resultCodeOf(await callback(s, started));
  return redeem(s, code, { cookie: started.flowCookie });
}

async function completeSignup(s: Server, signupToken: string, username: string, extra: Record<string, unknown> = {}) {
  return post(s, '/api/v1/auth/oauth/complete', null, { signupToken, username, dateOfBirth: '1995-01-01', tosAccepted: true, ...extra });
}

/** Sign a new Discord user up through the app flow; returns the session token and the stub profile. */
async function discordUser(s: Server) {
  s.stub.profile = newProfile();
  const profile = s.stub.profile;
  const started = await startApp(s, { intent: 'login' });
  const code = resultCodeOf(await callback(s, started));
  const first = await redeem(s, code, { verifier: started.verifier, native: true });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const done = await completeSignup(s, first.body.data.signupToken, uniqueName('d'));
  assert.equal(done.status, 201, JSON.stringify(done.body));
  return { profile, token: done.body.data.token as string, userId: done.body.data.user.id as string };
}

/** Link `profile` to the signed-in `token` over the web flow. */
async function linkDiscord(s: Server, token: string, profile: DiscordProfileStub) {
  s.stub.profile = profile;
  const re = await reauthWithPassword(s, token);
  assert.equal(re.status, 200, JSON.stringify(re.body));
  const started = await startWeb(s, { intent: 'link' }, token);
  const code = resultCodeOf(await callback(s, started));
  return redeem(s, code, { cookie: started.flowCookie, token });
}

const stateRow = (kind: string, raw: string) =>
  withPool(async (pool) => (await pool.query('SELECT payload, expires_at FROM auth_oauth_states WHERE kind = $1 AND key_hash = $2', [kind, sha256hex(raw)])).rows[0] ?? null);

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('Discord sign-in: start', { skip, concurrency: 1 }, () => {
  test('web login stores the flow binding and redirects with every required parameter', async () => {
    const s = await server();
    const started = await startWeb(s, { intent: 'login', ref: 'tiktok' });
    assert.equal(started.res.status, 302);
    assert.equal(started.location.origin + started.location.pathname, 'https://discord.com/oauth2/authorize');
    const p = started.location.searchParams;
    assert.equal(p.get('response_type'), 'code');
    assert.equal(p.get('client_id'), 'discord-client-id');
    assert.equal(p.get('redirect_uri'), REDIRECT_URI);
    assert.equal(p.get('scope'), 'identify email');
    assert.equal(p.get('code_challenge_method'), 'S256');
    assert.equal(p.get('prompt'), null, 'login omits prompt');
    assert.ok(started.flowCookie, 'the flow cookie carries the __Secure- prefix');
    assert.match(p.get('state')!, /^[A-Za-z0-9_-]{43}$/);

    const cookie = ([] as string[]).concat(started.res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith(FLOW_COOKIE))!;
    for (const attr of ['HttpOnly', 'Secure', 'SameSite=Lax', `Path=${BASE}`, 'Max-Age=600']) assert.ok(cookie.includes(attr), `${attr} in ${cookie}`);

    const row = await stateRow('discord_state', started.state);
    assert.equal(row.payload.intent, 'login');
    assert.equal(row.payload.platform, 'web');
    assert.equal(row.payload.flowHash, sha256hex(started.flowCookie!));
    assert.equal(row.payload.ref, 'tiktok');
    assert.equal(sha256base64url(row.payload.codeVerifier), p.get('code_challenge'));
    assert.equal(row.payload.userId, undefined);
  });

  test('web link needs the session cookie and a recent re-auth; reauth needs only the session', async () => {
    const s = await server();
    const u = await passwordUser(s);

    const noSession = await startWeb(s, { intent: 'link' });
    assert.equal(noSession.res.status, 401);
    assert.equal((await startWeb(s, { intent: 'reauth' })).res.status, 401);

    const stale = await startWeb(s, { intent: 'link' }, u.token);
    assert.equal(stale.res.status, 403);
    assert.equal(stale.res.body.error.code, 'REAUTH_REQUIRED');

    const bearerOnly = await s.api.get(`${BASE}/start`).query({ platform: 'web', intent: 'reauth' }).set('x-user-token', u.token);
    assert.equal(bearerOnly.status, 401, 'a web flow rides the session cookie, not a header token');

    const reauthed = await startWeb(s, { intent: 'reauth' }, u.token);
    assert.equal(reauthed.res.status, 302);
    const reauthRow = await stateRow('discord_state', reauthed.state);
    assert.equal(reauthRow.payload.userId, u.userId);
    assert.equal(reauthRow.payload.sessionHash.length, 64);
    assert.equal(reauthed.location.searchParams.get('prompt'), 'consent', 'reauth forces the consent screen');
    assert.equal(reauthed.location.searchParams.get('scope'), 'identify', 'reauth never asks for the email');

    assert.equal((await reauthWithPassword(s, u.token)).status, 200);
    const link = await startWeb(s, { intent: 'link' }, u.token);
    assert.equal(link.res.status, 302);
    assert.equal(link.location.searchParams.get('prompt'), 'consent');
    assert.equal(link.location.searchParams.get('scope'), 'identify email', 'link keeps the email scope');
    assert.equal((await stateRow('discord_state', link.state)).payload.userId, u.userId);
  });

  test('app flows need an app_challenge, and link or reauth need a one-time ticket', async () => {
    const s = await server();
    const u = await passwordUser(s);

    const login = await startApp(s, { intent: 'login' });
    assert.equal(login.res.status, 302);
    assert.equal(login.flowCookie, null, 'the app flow sets no cookie');
    assert.equal((await stateRow('discord_state', login.state)).payload.appChallenge, sha256base64url(login.verifier));

    const noChallenge = await s.api.get(`${BASE}/start`).query({ platform: 'app', intent: 'login' });
    assert.equal(noChallenge.status, 400);
    const noTicket = await startApp(s, { intent: 'link' });
    assert.equal(noTicket.res.status, 400, 'app link without a ticket');
    const webChallenge = await s.api.get(`${BASE}/start`).query({ platform: 'web', intent: 'login', app_challenge: sha256base64url('x') });
    assert.equal(webChallenge.status, 400);

    // The link ticket itself needs the recent re-auth; the reauth ticket does not.
    const stale = await post(s, `${BASE}/link-ticket`, u.token, { intent: 'link' });
    assert.equal(stale.status, 403);
    assert.equal(stale.body.error.code, 'REAUTH_REQUIRED');
    assert.equal((await post(s, `${BASE}/link-ticket`, null, { intent: 'reauth' })).status, 401);

    const ticket = await mintTicket(s, u.token, 'reauth');
    const ticketRow = await stateRow('discord_link_ticket', ticket);
    assert.equal(ticketRow.payload.userId, u.userId);
    assert.equal(ticketRow.payload.intent, 'reauth');
    const wrongIntent = await startApp(s, { intent: 'link', ticket });
    assert.equal(wrongIntent.res.status, 400, 'a reauth ticket cannot start a link');

    const ticket2 = await mintTicket(s, u.token, 'reauth');
    const ok = await startApp(s, { intent: 'reauth', ticket: ticket2 });
    assert.equal(ok.res.status, 302);
    const stored = await stateRow('discord_state', ok.state);
    assert.equal(stored.payload.userId, u.userId);
    assert.equal(stored.payload.sessionHash, ticketRow.payload.sessionHash);
    assert.equal(await stateRow('discord_link_ticket', ticket2), null, 'the ticket is spent');
    const replay = await startApp(s, { intent: 'reauth', ticket: ticket2 });
    assert.equal(replay.res.status, 400);
  });

  test('next is accepted only as a same-site path, and never for the app', async () => {
    const s = await server();
    for (const next of ['//evil.com', '/\\evil.com', 'https://evil.com', '%2F%2Fevil.com', '/%2F%2Fevil.com', '/a%5Cb']) {
      const res = await s.api.get(`${BASE}/start`).query({ platform: 'web', intent: 'login', next });
      assert.equal(res.status, 400, `next=${next}`);
    }
    const app = await s.api.get(`${BASE}/start`).query({ platform: 'app', intent: 'login', next: '/home', app_challenge: sha256base64url('x') });
    assert.equal(app.status, 400);
    const ok = await startWeb(s, { intent: 'login', next: '/f/some-fest?view=lineup' });
    assert.equal(ok.res.status, 302);
    assert.equal((await stateRow('discord_state', ok.state)).payload.next, '/f/some-fest?view=lineup');
  });

  test('every route answers 404 when Discord is not configured', async () => {
    const s = await server({ configured: false });
    assert.equal((await s.api.get(`${BASE}/start`).query({ platform: 'web', intent: 'login' })).status, 404);
    assert.equal((await s.api.get(`${BASE}/callback`).query({ state: 'x'.repeat(43), code: 'c' })).status, 404);
    assert.equal((await redeem(s, 'x'.repeat(43))).status, 404);
    assert.equal((await post(s, `${BASE}/link-ticket`, null, { intent: 'reauth' })).status, 404);
  });
});

const STATE_INVALID_LOCATION = '/login/discord?error=DISCORD_STATE_INVALID';
const assertStateInvalidRedirect = (res: { status: number; headers: Record<string, unknown> }, label: string) => {
  assert.equal(res.status, 302, label);
  assert.equal(res.headers.location, STATE_INVALID_LOCATION, label);
  assert.match(String(res.headers['cache-control']), /no-store/, label);
  assert.equal(res.headers['referrer-policy'], 'no-referrer', label);
};

describe('Discord sign-in: callback', { skip, concurrency: 1 }, () => {
  test('a bad, replayed or expired state is refused', async () => {
    const s = await server();
    const bad = await s.api.get(`${BASE}/callback`).query({ state: 'a'.repeat(43), code: 'c' });
    assertStateInvalidRedirect(bad, 'an unknown state');
    assert.equal(s.stub.calls.length, 0, 'Discord is never called for an unbound callback');

    const started = await startWeb(s, { intent: 'login' });
    assert.equal((await callback(s, started)).status, 302);
    const replay = await callback(s, started);
    assertStateInvalidRedirect(replay, 'a replayed state');

    const expired = await startWeb(s, { intent: 'login' });
    await withPool((pool) =>
      pool.query("UPDATE auth_oauth_states SET expires_at = NOW() - INTERVAL '1 second' WHERE kind = 'discord_state' AND key_hash = $1", [sha256hex(expired.state)]),
    );
    assertStateInvalidRedirect(await callback(s, expired), 'an expired state');
  });

  test('a malformed or absent state, or no code and no error, is a JSON 400, not a redirect', async () => {
    const s = await server();
    for (const query of [{ code: 'c' }, { state: 'short', code: 'c' }, { state: 'a'.repeat(43) }]) {
      const res = await s.api.get(`${BASE}/callback`).query(query);
      assert.equal(res.status, 400, JSON.stringify(query));
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    }
    assert.equal(s.stub.calls.length, 0);
  });

  test('a web callback without the flow cookie, or with a wrong one, is refused', async () => {
    const s = await server();
    const started = await startWeb(s, { intent: 'login' });
    const none = await callback(s, started, { cookie: null });
    assertStateInvalidRedirect(none, 'no flow cookie');
    assert.equal(s.stub.calls.length, 0, 'Discord is never called for an unbound callback');

    const other = await startWeb(s, { intent: 'login' });
    const wrong = await callback(s, started, { cookie: other.flowCookie });
    assertStateInvalidRedirect(wrong, 'a wrong flow cookie');
    assert.equal(s.stub.calls.length, 0, 'Discord is never called for a mismatched cookie');
    assertStateInvalidRedirect(await callback(s, started), 'the state is single use, so even the right cookie now fails');
    const fresh = await startWeb(s, { intent: 'login' });
    assertStateInvalidRedirect(await callback(s, fresh, { cookie: other.flowCookie }), 'another browser cookie');
    assert.equal(s.stub.calls.length, 0);
  });

  test('only a web reauth landing carries the popup flag', async () => {
    const s = await server();
    const u = await discordUser(s);
    const login = await callback(s, await startWeb(s, { intent: 'login' }));
    assert.ok(!login.headers.location!.includes('popup='), login.headers.location);
    const reauth = await callback(s, await startWeb(s, { intent: 'reauth' }, u.token));
    assert.match(reauth.headers.location!, /^\/login\/discord\?code=[A-Za-z0-9_-]+&popup=1$/);
  });

  test('the token exchange sends the PKCE verifier and the stored result holds no token', async () => {
    const s = await server();
    const started = await startWeb(s, { intent: 'login' });
    const res = await callback(s, started);
    const code = resultCodeOf(res);
    assert.ok(res.headers.location!.startsWith('/login/discord?code='), res.headers.location);
    assert.equal(res.headers['referrer-policy'], 'no-referrer');

    const tokenCall = s.stub.calls.find((c) => c.url.endsWith('/oauth2/token'))!;
    assert.equal(tokenCall.body!.get('grant_type'), 'authorization_code');
    assert.equal(tokenCall.body!.get('code'), 'discord-code');
    assert.equal(tokenCall.body!.get('redirect_uri'), REDIRECT_URI);
    assert.equal(tokenCall.body!.get('client_secret'), 'discord-client-secret');
    assert.equal(sha256base64url(tokenCall.body!.get('code_verifier')!), started.location.searchParams.get('code_challenge'));

    const row = await stateRow('discord_result', code);
    const text = JSON.stringify(row.payload);
    assert.equal(row.payload.outcome, 'needs-signup');
    assert.ok(!text.includes('discord-access-token-secret'), 'no Discord token');
    assert.ok(!/session|refresh|"token"/i.test(text.replace('sessionHash', '')), text);
    assert.ok(new Date(row.expires_at).getTime() - Date.now() <= 120_000);
  });

  test('the callback revokes the access token once, after the profile read, and sign-in survives a failed revoke', async () => {
    const s = await server();
    const started = await startWeb(s, { intent: 'login' });
    assert.equal((await callback(s, started)).status, 302);
    const urls = s.stub.calls.map((c) => c.url);
    assert.deepEqual(urls, ['https://discord.com/api/oauth2/token', 'https://discord.com/api/users/@me', 'https://discord.com/api/oauth2/token/revoke']);
    const revoke = s.stub.calls[2]!;
    assert.equal(revoke.body?.get('token'), 'discord-access-token-secret');
    assert.equal(revoke.auth, `Basic ${Buffer.from('discord-client-id:discord-client-secret').toString('base64')}`);

    s.stub.calls.length = 0;
    s.stub.revokeStatus = 500;
    const second = await startWeb(s, { intent: 'login' });
    const code = resultCodeOf(await callback(s, second));
    assert.equal(s.stub.calls.filter((c) => c.url.endsWith('/token/revoke')).length, 1);
    assert.equal((await redeem(s, code, { cookie: second.flowCookie })).status, 200, 'a failed revoke never fails sign-in');
  });

  test('a callback with a wrong iss is refused; an absent or correct iss passes', async () => {
    const s = await server();
    const wrong = await startWeb(s, { intent: 'login' });
    const wrongRes = await s.api.get(`${BASE}/callback`).query({ state: wrong.state, code: 'c', iss: 'https://evil.example' }).set('Cookie', `${FLOW_COOKIE}=${wrong.flowCookie}`);
    assert.equal(wrongRes.status, 400);
    assert.equal(s.stub.calls.length, 0, 'Discord is never called for a wrong issuer');

    const right = await startWeb(s, { intent: 'login' });
    const rightRes = await s.api.get(`${BASE}/callback`).query({ state: right.state, code: 'c', iss: 'https://discord.com' }).set('Cookie', `${FLOW_COOKIE}=${right.flowCookie}`);
    assert.equal(rightRes.status, 302);
    assert.ok(resultCodeOf(rightRes));
    assert.ok(resultCodeOf(await callback(s, await startWeb(s, { intent: 'login' }))), 'no iss at all still works');
  });

  test('a Discord error is cancelled; a failed exchange is exchange_failed; the app gets error redirects', async () => {
    const s = await server();
    const cancelled = await startWeb(s, { intent: 'login' });
    const cancelRes = await callback(s, cancelled, { error: 'access_denied' });
    const out = await redeem(s, resultCodeOf(cancelRes), { cookie: cancelled.flowCookie });
    assert.equal(out.status, 400);
    assert.equal(out.body.error.code, 'DISCORD_CANCELLED');

    s.stub.tokenStatus = 500;
    const failed = await startWeb(s, { intent: 'login' });
    const failedOut = await redeem(s, resultCodeOf(await callback(s, failed)), { cookie: failed.flowCookie });
    assert.equal(failedOut.status, 502);
    assert.equal(failedOut.body.error.code, 'DISCORD_EXCHANGE_FAILED');

    const app = await startApp(s, { intent: 'login' });
    const appRes = await callback(s, app);
    assert.equal(appRes.status, 302);
    assert.equal(appRes.headers.location, 'festie://oauth/discord?error=exchange_failed');
    s.stub.tokenStatus = 200;
    const appOk = await startApp(s, { intent: 'login' });
    assert.ok((await callback(s, appOk)).headers.location!.startsWith('festie://oauth/discord?code='));
  });

  test('the web redirect carries next, relative to the host that answered', async () => {
    const s = await server();
    const started = await startWeb(s, { intent: 'login', next: '/f/x?view=times' });
    const res = await callback(s, started);
    assert.match(res.headers.location!, /^\/login\/discord\?code=[\w-]+&next=%2Ff%2Fx%3Fview%3Dtimes$/);
  });
});

describe('Discord sign-in: outcomes (accept helpers)', { skip, concurrency: 1 }, () => {
  test('a new user gets needs-signup with a prefill, then signs up with the avatar and username', async () => {
    const s = await server();
    s.stub.profile = newProfile({ username: 'Dee.Jay_99', global_name: 'Dee Jay' });
    const started = await startWeb(s, { intent: 'login', ref: 'flyer' });
    const code = resultCodeOf(await callback(s, started));
    const stored = await stateRow('discord_result', code);
    assert.equal(stored.payload.outcome, 'needs-signup');
    assert.equal(stored.payload.pending.subject, s.stub.profile.id);
    assert.match(stored.payload.pending.avatarUrl, /^https:\/\/cdn\.discordapp\.com\/avatars\/\d+\/[0-9a-f]{32}\.png\?size=512$/);

    const res = await redeem(s, code, { cookie: started.flowCookie });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.status, 'needs-signup');
    assert.equal(res.body.data.suggestedUsername, 'DeeJay_99', 'dots are stripped');
    assert.equal(res.body.data.name, 'Dee Jay');
    assert.equal(res.body.data.email, s.stub.profile.email);
    assert.ok(([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]).some((c) => c.startsWith('__Secure-festie_discord_flow=;') && c.includes('Secure')), 'the prefixed flow cookie is cleared with Secure');

    const username = uniqueName('n');
    const done = await completeSignup(s, res.body.data.signupToken, username);
    assert.equal(done.status, 201, JSON.stringify(done.body));
    const row = await withPool(async (pool) => {
      const user = (await pool.query('SELECT id, avatar_key, email_verified_at, display_name FROM users WHERE username = $1', [username])).rows[0];
      const ids = (await pool.query('SELECT provider, subject, email FROM user_identities WHERE user_id = $1', [user.id])).rows;
      const ref = (await pool.query("SELECT signups FROM signup_ref_counts WHERE ref = 'flyer' AND day = CURRENT_DATE")).rows[0];
      return { user, ids, ref };
    });
    assert.deepEqual(row.ids, [{ provider: 'discord', subject: s.stub.profile.id, email: s.stub.profile.email }]);
    assert.ok(row.user.avatar_key, 'the Discord avatar was imported');
    assert.notEqual(row.user.email_verified_at, null);
    assert.equal(row.user.display_name, 'Dee Jay');
    assert.ok(row.ref.signups >= 1, 'the ref survives to /oauth/complete');
  });

  test('an existing identity signs in: cookie for the web, body tokens for the native app', async () => {
    const s = await server();
    const u = await discordUser(s);

    s.stub.profile = u.profile;
    const web = await webLoginRedeem(s);
    assert.equal(web.status, 200, JSON.stringify(web.body));
    assert.equal(web.body.data.status, 'signed-in');
    assert.equal('token' in web.body.data, false, 'a web client gets no body token');
    assert.ok(String(web.headers['set-cookie']).includes('festie_session='));

    const started = await startApp(s, { intent: 'login' });
    const app = await redeem(s, resultCodeOf(await callback(s, started)), { verifier: started.verifier, native: true });
    assert.equal(app.status, 200);
    assert.equal(app.body.data.user.id, u.userId);
    assert.equal(typeof app.body.data.token, 'string');
    assert.equal(typeof app.body.data.refreshToken, 'string');
  });

  test('an email that belongs to another account is 409, and an unverified email counts as none', async () => {
    const s = await server();
    const owner = await passwordUser(s);
    s.stub.profile = newProfile({ email: owner.email.toUpperCase(), verified: true });
    const clash = await webLoginRedeem(s);
    assert.equal(clash.status, 409);
    assert.equal(clash.body.error.code, 'IDENTITY_EMAIL_IN_USE');

    s.stub.profile = newProfile({ email: owner.email, verified: false });
    const unverified = await webLoginRedeem(s);
    assert.equal(unverified.status, 200, JSON.stringify(unverified.body));
    assert.equal(unverified.body.data.status, 'needs-signup');
    assert.equal(unverified.body.data.email, null);
  });

  test('link attaches the identity; the same Discord account on another user is 409', async () => {
    const s = await server();
    const a = await passwordUser(s);
    const b = await passwordUser(s);
    const profile = newProfile();

    const linked = await linkDiscord(s, a.token, profile);
    assert.equal(linked.status, 201, JSON.stringify(linked.body));
    assert.equal(linked.body.data.status, 'linked');
    assert.equal(linked.body.data.identity.provider, 'discord');
    assert.equal('subject' in linked.body.data.identity, false);

    const elsewhere = await linkDiscord(s, b.token, profile);
    assert.equal(elsewhere.status, 409, JSON.stringify(elsewhere.body));
    assert.equal(elsewhere.body.error.code, 'IDENTITY_LINKED_ELSEWHERE');

    const second = await linkDiscord(s, a.token, newProfile());
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'PROVIDER_ALREADY_LINKED');
  });

  test('a link that lost a race is rechecked at redeem', async () => {
    const s = await server();
    const a = await passwordUser(s);
    const b = await passwordUser(s);
    s.stub.profile = newProfile();
    const flows = [];
    for (const u of [a, b]) {
      assert.equal((await reauthWithPassword(s, u.token)).status, 200);
      const started = await startWeb(s, { intent: 'link' }, u.token);
      flows.push({ u, started, code: resultCodeOf(await callback(s, started)) });
    }
    const first = await redeem(s, flows[0]!.code, { cookie: flows[0]!.started.flowCookie, token: a.token });
    assert.equal(first.status, 201);
    const second = await redeem(s, flows[1]!.code, { cookie: flows[1]!.started.flowCookie, token: b.token });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'IDENTITY_LINKED_ELSEWHERE');
  });

  test('reauth: a matching identity stamps only the redeeming session; a mismatch is 403', async () => {
    const s = await server();
    const u = await passwordUser(s);
    const profile = newProfile();
    assert.equal((await linkDiscord(s, u.token, profile)).status, 201);
    const other = await secondSession(s, u.username);

    s.stub.profile = newProfile();
    const mismatch = await startWeb(s, { intent: 'reauth' }, other);
    const denied = await redeem(s, resultCodeOf(await callback(s, mismatch)), { cookie: mismatch.flowCookie, token: other });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.code, 'IDENTITY_NOT_LINKED');

    s.stub.profile = profile;
    const started = await startWeb(s, { intent: 'reauth' }, other);
    const ok = await redeem(s, resultCodeOf(await callback(s, started)), { cookie: started.flowCookie, token: other });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.data.status, 'reauth-ok');
    assert.ok(Date.parse(ok.body.data.reauthUntil) > Date.now());

    const stamps = await withPool(async (pool) =>
      (await pool.query('SELECT token, reauth_at FROM user_sessions WHERE user_id = $1', [u.userId])).rows.map((r) => ({ token: r.token, stamped: r.reauth_at !== null && Date.now() - new Date(r.reauth_at).getTime() < 60_000 })),
    );
    // The first session was stamped by the password re-auth inside linkDiscord; the second only by Discord.
    assert.equal(stamps.length, 2);
    assert.ok(stamps.every((r) => r.stamped));
  });

  test('a reauth by Discord stamps one session and leaves the others unstamped', async () => {
    const s = await server();
    const u = await discordUser(s);
    // A Discord-only user has no password; add a second session through Discord sign-in.
    s.stub.profile = u.profile;
    const second = await (async () => {
      const started = await startApp(s, { intent: 'login' });
      const res = await redeem(s, resultCodeOf(await callback(s, started)), { verifier: started.verifier, native: true });
      assert.equal(res.status, 200);
      return res.body.data.token as string;
    })();
    const unlinkBefore = await s.api.delete('/api/v1/auth/identities/discord').set(TRUSTED, '1').set('x-user-token', second);
    assert.equal(unlinkBefore.status, 403, 'no recent auth yet');

    const ticket = await mintTicket(s, second, 'reauth');
    const started = await startApp(s, { intent: 'reauth', ticket });
    const out = await redeem(s, resultCodeOf(await callback(s, started)), { verifier: started.verifier, native: true, token: second });
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.equal(out.body.data.status, 'reauth-ok');

    const stamped = await withPool(async (pool) =>
      (await pool.query('SELECT reauth_at FROM user_sessions WHERE user_id = $1 AND reauth_at IS NOT NULL', [u.userId])).rowCount,
    );
    assert.equal(stamped, 1, 'only the redeeming session carries the stamp');

    // The Discord-only user can now take a destructive step: the last sign-in method guard answers, not REAUTH_REQUIRED.
    const unlink = await s.api.delete('/api/v1/auth/identities/discord').set(TRUSTED, '1').set('x-user-token', second);
    assert.equal(unlink.status, 409);
    assert.equal(unlink.body.error.code, 'LAST_SIGN_IN_METHOD');
  });
});

describe('Discord sign-in: redeem', { skip, concurrency: 1 }, () => {
  test('a result code is single use and expires', async () => {
    const s = await server();
    const started = await startWeb(s, { intent: 'login' });
    const code = resultCodeOf(await callback(s, started));
    assert.equal((await redeem(s, code, { cookie: started.flowCookie })).status, 200);
    assert.equal((await redeem(s, code, { cookie: started.flowCookie })).status, 400, 'replay');

    const late = await startWeb(s, { intent: 'login' });
    const lateCode = resultCodeOf(await callback(s, late));
    await withPool((pool) =>
      pool.query("UPDATE auth_oauth_states SET expires_at = NOW() - INTERVAL '1 second' WHERE kind = 'discord_result' AND key_hash = $1", [sha256hex(lateCode)]),
    );
    assert.equal((await redeem(s, lateCode, { cookie: late.flowCookie })).status, 400, 'expired');
  });

  test('a web redeem needs the flow cookie of its own flow', async () => {
    const s = await server();
    const started = await startWeb(s, { intent: 'login' });
    const code = resultCodeOf(await callback(s, started));
    const none = await redeem(s, code);
    assert.equal(none.status, 400);
    assert.equal(none.body.error.code, 'DISCORD_STATE_INVALID');

    const other = await startWeb(s, { intent: 'login' });
    const code2 = resultCodeOf(await callback(s, other));
    const wrong = await redeem(s, code2, { cookie: started.flowCookie });
    assert.equal(wrong.status, 400);
    assert.equal((await redeem(s, code2, { cookie: other.flowCookie })).status, 400, 'a refused redeem burns the code');
  });

  test('an app redeem needs the verifier of its own flow', async () => {
    const s = await server();
    const started = await startApp(s, { intent: 'login' });
    const code = resultCodeOf(await callback(s, started));
    assert.equal((await redeem(s, code, { native: true })).status, 400, 'no verifier');

    const second = await startApp(s, { intent: 'login' });
    const code2 = resultCodeOf(await callback(s, second));
    assert.equal((await redeem(s, code2, { verifier: appVerifier(), native: true })).status, 400, 'wrong verifier');

    const third = await startApp(s, { intent: 'login' });
    const code3 = resultCodeOf(await callback(s, third));
    assert.equal((await redeem(s, code3, { verifier: third.verifier, native: true })).status, 200);
  });

  test('a ticket from user A under user B session is refused, and a link without a session is refused', async () => {
    const s = await server();
    const a = await passwordUser(s);
    const b = await passwordUser(s);
    assert.equal((await reauthWithPassword(s, a.token)).status, 200);
    const ticket = await mintTicket(s, a.token, 'link');
    const started = await startApp(s, { intent: 'link', ticket });
    const code = resultCodeOf(await callback(s, started));
    const asB = await redeem(s, code, { verifier: started.verifier, native: true, token: b.token });
    assert.equal(asB.status, 403, JSON.stringify(asB.body));

    assert.equal((await reauthWithPassword(s, a.token)).status, 200);
    const ticket2 = await mintTicket(s, a.token, 'link');
    const started2 = await startApp(s, { intent: 'link', ticket: ticket2 });
    const code2 = resultCodeOf(await callback(s, started2));
    const anon = await redeem(s, code2, { verifier: started2.verifier, native: true });
    assert.equal(anon.status, 401);

    assert.equal((await reauthWithPassword(s, a.token)).status, 200);
    const ticket3 = await mintTicket(s, a.token, 'link');
    const started3 = await startApp(s, { intent: 'link', ticket: ticket3 });
    const code3 = resultCodeOf(await callback(s, started3));
    const ok = await redeem(s, code3, { verifier: started3.verifier, native: true, token: a.token });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  });

  test('a web link redeemed under another session of the same user is refused', async () => {
    const s = await server();
    const u = await passwordUser(s);
    const other = await secondSession(s, u.username);
    assert.equal((await reauthWithPassword(s, u.token)).status, 200);
    const started = await startWeb(s, { intent: 'link' }, u.token);
    const code = resultCodeOf(await callback(s, started));
    const res = await redeem(s, code, { cookie: started.flowCookie, token: other });
    assert.equal(res.status, 403, JSON.stringify(res.body));
  });

  test('a signed-in result is refused when the identity was unlinked before redeem', async () => {
    const s = await server();
    const u = await passwordUser(s);
    assert.equal((await linkDiscord(s, u.token, newProfile())).status, 201);
    const started = await startWeb(s, { intent: 'login' });
    const code = resultCodeOf(await callback(s, started));
    await withPool((pool) => pool.query("DELETE FROM user_identities WHERE user_id = $1 AND provider = 'discord'", [u.userId]));
    const res = await redeem(s, code, { cookie: started.flowCookie });
    assert.equal(res.status, 401, JSON.stringify(res.body));
    assert.equal(res.body.error.code, 'PROVIDER_TOKEN_INVALID');
  });

  test('a POST carrying only the flow cookie, with no Origin and no X-Festie-Request, is 403', async () => {
    const s = await server();
    const started = await startWeb(s, { intent: 'login' });
    const code = resultCodeOf(await callback(s, started));
    const res = await s.api.post(`${BASE}/redeem`).set('Cookie', `${FLOW_COOKIE}=${started.flowCookie}`).send({ code });
    assert.equal(res.status, 403, JSON.stringify(res.body));
  });

  test('a session-cookie POST with no Origin and no X-Festie-Request is 403, and does not spend the code', async () => {
    const s = await server();
    const u = await passwordUser(s);
    assert.equal((await reauthWithPassword(s, u.token)).status, 200);
    s.stub.profile = newProfile();
    const started = await startWeb(s, { intent: 'link' }, u.token);
    const code = resultCodeOf(await callback(s, started));
    const res = await s.api
      .post(`${BASE}/redeem`)
      .set('Cookie', `${FLOW_COOKIE}=${started.flowCookie}; festie_session=${u.token}`)
      .send({ code });
    assert.equal(res.status, 403);
    assert.notEqual(await stateRow('discord_result', code), null, 'the code was not spent');
    const trusted = await s.api
      .post(`${BASE}/redeem`)
      .set(TRUSTED, '1')
      .set('Cookie', `${FLOW_COOKIE}=${started.flowCookie}; festie_session=${u.token}`)
      .send({ code });
    assert.equal(trusted.status, 201, JSON.stringify(trusted.body));
  });
});

describe('Discord sign-in: provider dispatch and config', { skip, concurrency: 1 }, () => {
  test('GET /providers reports discord as {} when configured and null otherwise', async () => {
    const on = await server();
    const res = await on.api.get('/api/v1/auth/providers');
    assert.deepEqual(res.body.data, { google: null, apple: null, discord: {} });
    assert.ok(!JSON.stringify(res.body).includes('discord-client-secret'));
    const off = await server({ configured: false });
    assert.deepEqual((await off.api.get('/api/v1/auth/providers')).body.data, { google: null, apple: null, discord: null });
  });

  test('POST /oauth/discord and POST /identities/discord are refused; a Discord-only config keeps the nonce route', async () => {
    const s = await server();
    const direct = await post(s, '/api/v1/auth/oauth/discord', null, { idToken: 'x'.repeat(30) });
    assert.ok([400, 404].includes(direct.status), String(direct.status));
    const u = await passwordUser(s);
    assert.equal((await reauthWithPassword(s, u.token)).status, 200);
    const link = await post(s, '/api/v1/auth/identities/discord', u.token, { idToken: 'x'.repeat(30) });
    assert.equal(link.status, 400, 'Discord links through /oauth/discord only');
    const nonce = await s.api.post('/api/v1/auth/oauth/nonce').set(TRUSTED, '1');
    assert.equal(nonce.status, 200, 'a Discord-only server does not 404 the shared sign-in steps');
    const none = await server({ configured: false });
    assert.equal((await none.api.post('/api/v1/auth/oauth/nonce').set(TRUSTED, '1')).status, 404);
  });

  test('isProviderEnabled is an explicit map: discord is off when only Apple is set', async () => {
    const s = await server({ only: 'apple' });
    assert.equal(isProviderEnabled('apple', s.config), true);
    assert.equal(isProviderEnabled('discord', s.config), false);
    assert.equal(isProviderEnabled('nope' as never, s.config), false);
    const res = await s.api.get(`${BASE}/start`).query({ platform: 'web', intent: 'login' });
    assert.equal(res.status, 404);
  });

  test('config: Discord needs all three settings, names the missing ones, and validates the bot key hash', () => {
    const base = { DATABASE_URL: TEST_DATABASE_URL ?? 'postgresql://x@localhost:5433/x_test', DISCORD_CLIENT_ID: '', DISCORD_CLIENT_SECRET: '', DISCORD_REDIRECT_URI: '' };
    const none = loadConfig(base);
    assert.equal(none.OAUTH_DISCORD_ENABLED, false);
    assert.deepEqual(none.OAUTH_CONFIG_MISSING.discord, []);
    const partial = loadConfig({ ...base, DISCORD_CLIENT_ID: 'id' });
    assert.equal(partial.OAUTH_DISCORD_ENABLED, false);
    assert.deepEqual(partial.OAUTH_CONFIG_MISSING.discord, ['DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI']);
    const full = loadConfig({ ...base, DISCORD_CLIENT_ID: 'id', DISCORD_CLIENT_SECRET: 's', DISCORD_REDIRECT_URI: 'https://x.test/cb' });
    assert.equal(full.OAUTH_DISCORD_ENABLED, true);
    assert.deepEqual(full.OAUTH_CONFIG_MISSING.discord, []);

    const hash = crypto.createHash('sha256').update('bot-key').digest('hex');
    assert.equal(loadConfig({ ...base, DISCORD_BOT_API_KEY_SHA256: hash }).DISCORD_BOT_API_KEY_SHA256, hash);
    assert.equal(loadConfig({ ...base, DISCORD_BOT_API_KEY_SHA256: ` ${hash.toUpperCase()} ` }).DISCORD_BOT_API_KEY_SHA256, hash, 'an uppercase digest (PowerShell Get-FileHash) is lowercased');
    for (const bad of ['', 'abc', `${hash}0`, 'z'.repeat(64)]) {
      assert.equal(loadConfig({ ...base, DISCORD_BOT_API_KEY_SHA256: bad }).DISCORD_BOT_API_KEY_SHA256, '', `bad hash ${bad.slice(0, 8)}`);
    }
  });
});

describe('Discord sign-in: avatar import', { skip, concurrency: 1 }, () => {
  async function signupWith(s: Server) {
    s.stub.profile = newProfile();
    const res = await webLoginRedeem(s);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const username = uniqueName('av');
    const done = await completeSignup(s, res.body.data.signupToken, username);
    assert.equal(done.status, 201, JSON.stringify(done.body));
    return withPool(async (pool) => (await pool.query('SELECT avatar_key FROM users WHERE username = $1', [username])).rows[0].avatar_key as string | null);
  }

  test('a good avatar is imported', async () => {
    const s = await server();
    assert.ok(await signupWith(s));
    assert.ok(s.stub.calls.some((c) => c.url.startsWith('https://cdn.discordapp.com/avatars/')));
  });

  for (const mode of ['redirect', 'wrong-type', 'oversize', 'timeout', 'foreign-host'] as const) {
    test(`a ${mode} avatar is skipped and the sign-up still succeeds`, async () => {
      const s = await server();
      s.stub.avatarMode = mode;
      assert.equal(await signupWith(s), null);
    });
  }

  test('only validated ids and hashes make a CDN URL', () => {
    const id = '123456789012345678';
    const hash = 'a'.repeat(32);
    assert.equal(discordAvatarUrl(id, hash), `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=512`);
    assert.equal(discordAvatarUrl(id, `a_${hash}`), `https://cdn.discordapp.com/avatars/${id}/a_${hash}.png?size=512`);
    for (const [i, h] of [[id, '../x'], [id, 'g'.repeat(32)], ['1', hash], ['12/34', hash], [id, null]] as const) {
      assert.equal(discordAvatarUrl(i, h), null, `${i} ${h}`);
    }
  });

  test('the download refuses a non-Discord host before fetching, and a response from another host', async () => {
    let called = 0;
    const counting = (async () => {
      called += 1;
      return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
    }) as unknown as typeof fetch;
    for (const url of ['https://evil.example/avatars/123456789012345678/' + 'a'.repeat(32) + '.png?size=512', 'http://cdn.discordapp.com/avatars/123456789012345678/' + 'a'.repeat(32) + '.png?size=512', 'https://cdn.discordapp.com.evil.example/avatars/123456789012345678/' + 'a'.repeat(32) + '.png?size=512']) {
      await assert.rejects(downloadDiscordAvatar(counting, url, 1_000_000), /not a Discord CDN avatar/);
    }
    assert.equal(called, 0);
    const good = `https://cdn.discordapp.com/avatars/123456789012345678/${'a'.repeat(32)}.png?size=512`;
    assert.equal((await downloadDiscordAvatar(counting, good, 1_000_000)).length, png.length);
    await assert.rejects(downloadDiscordAvatar(counting, good, 10), /too large/);
  });
});

describe('Discord sign-in: unlink', { skip, concurrency: 1 }, () => {
  const del = (s: Server, provider: string, token: string) => s.api.delete(`/api/v1/auth/identities/${provider}`).set(TRUSTED, '1').set('x-user-token', token);

  test('DELETE /identities/discord unlinks and clears share_picks_discord in the same transaction', async () => {
    const s = await server();
    const u = await passwordUser(s);
    assert.equal((await linkDiscord(s, u.token, newProfile())).status, 201);
    await withPool((pool) => pool.query("UPDATE users SET share_picks_discord = TRUE, share_picks_discord_at = NOW(), share_picks_discord_copy_version = 'v-test' WHERE id = $1", [u.userId]));
    const flag = () => withPool(async (pool) => (await pool.query('SELECT share_picks_discord AS f FROM users WHERE id = $1', [u.userId])).rows[0].f);
    const record = () => withPool(async (pool) => (await pool.query('SELECT share_picks_discord_at AS at, share_picks_discord_copy_version AS v FROM users WHERE id = $1', [u.userId])).rows[0]);
    assert.equal(await flag(), true);

    const res = await del(s, 'discord', u.token);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.data, { unlinked: 'discord' });
    assert.equal(await flag(), false);
    assert.deepEqual(await record(), { at: null, v: null }, 'unlinking clears the consent record too');
    assert.equal((await del(s, 'discord', u.token)).status, 404, 'already unlinked');
  });

  test('the last sign-in method stays protected and keeps the sharing flag', async () => {
    const s = await server();
    const u = await discordUser(s);
    await withPool((pool) => pool.query("UPDATE users SET share_picks_discord = TRUE, share_picks_discord_at = NOW(), share_picks_discord_copy_version = 'v-test' WHERE id = $1", [u.userId]));
    // Recent auth through Discord itself, since this account has no password.
    const ticket = await mintTicket(s, u.token, 'reauth');
    const started = await startApp(s, { intent: 'reauth', ticket });
    const code = resultCodeOf(await callback(s, started));
    assert.equal((await redeem(s, code, { verifier: started.verifier, native: true, token: u.token })).status, 200);

    const res = await del(s, 'discord', u.token);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LAST_SIGN_IN_METHOD');
    const still = await withPool(async (pool) => (await pool.query('SELECT share_picks_discord AS f FROM users WHERE id = $1', [u.userId])).rows[0].f);
    assert.equal(still, true, 'the rolled-back unlink changed nothing');
    const kept = await withPool(async (pool) => (await pool.query('SELECT share_picks_discord_copy_version AS v FROM users WHERE id = $1', [u.userId])).rows[0].v);
    assert.equal(kept, 'v-test', 'and kept the consent record');
  });
});
