/**
 * Unit tests: the Discord REST helpers (lib/oauth/discord.ts) and the callback query schema.
 * No database: a fetch stub stands in for discord.com.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { fetchDiscordProfile } from '../lib/oauth/discord';
import { discordCallbackQuerySchema } from '../lib/schemas/oauth-discord';

const config = { DISCORD_CLIENT_ID: 'client-id', DISCORD_CLIENT_SECRET: 'client-secret', DISCORD_REDIRECT_URI: 'https://example.test/cb' };
const PROFILE = { id: '123456789012345678', username: 'dee', global_name: 'Dee', avatar: null, email: 'dee@example.com', verified: true };

interface Call {
  url: string;
  init?: RequestInit;
}

function stubFetch(opts: { tokenStatus?: number; meStatus?: number; revoke?: 'ok' | 'fail' | 'throw' | 'hang' } = {}) {
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/oauth2/token')) {
      return opts.tokenStatus && opts.tokenStatus !== 200 ? new Response('{}', { status: opts.tokenStatus }) : Response.json({ access_token: 'tok-secret' });
    }
    if (url.endsWith('/users/@me')) return opts.meStatus && opts.meStatus !== 200 ? new Response('{}', { status: opts.meStatus }) : Response.json(PROFILE);
    if (url.endsWith('/oauth2/token/revoke')) {
      if (opts.revoke === 'throw') throw new TypeError('fetch failed');
      if (opts.revoke === 'hang') return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
      return new Response('{}', { status: opts.revoke === 'fail' ? 500 : 200 });
    }
    throw new Error(`unexpected fetch to ${url}`);
  }) as typeof fetch;
  return { fetchFn, calls };
}

function warnLog() {
  const warnings: Array<{ message: string; meta?: Record<string, unknown> }> = [];
  return { warnings, log: { warn: (message: string, meta?: Record<string, unknown>) => void warnings.push({ message, meta }) } };
}

describe('fetchDiscordProfile token revoke', () => {
  test('revokes the access token once, after the profile read, with Basic client auth', async () => {
    const { fetchFn, calls } = stubFetch();
    const profile = await fetchDiscordProfile({ fetchFn, config, code: 'c', codeVerifier: 'v' });
    assert.equal(profile.id, PROFILE.id);
    assert.deepEqual(
      calls.map((c) => c.url),
      ['https://discord.com/api/oauth2/token', 'https://discord.com/api/users/@me', 'https://discord.com/api/oauth2/token/revoke'],
    );
    const revoke = calls[2]!.init!;
    assert.equal(revoke.method, 'POST');
    assert.equal(revoke.redirect, 'error');
    assert.ok(revoke.signal, 'the revoke call has a timeout');
    assert.equal((revoke.headers as Record<string, string>).Authorization, `Basic ${Buffer.from('client-id:client-secret').toString('base64')}`);
    const body = revoke.body as URLSearchParams;
    assert.equal(body.get('token'), 'tok-secret');
    assert.equal(body.get('token_type_hint'), 'access_token');
    assert.equal(body.get('client_secret'), null, 'the secret travels in the Authorization header only');
  });

  test('revokes the token when the profile read fails, and never when the code exchange fails', async () => {
    const failed = stubFetch({ meStatus: 500 });
    await assert.rejects(fetchDiscordProfile({ fetchFn: failed.fetchFn, config, code: 'c', codeVerifier: 'v' }), /profile endpoint answered 500/);
    assert.equal(failed.calls.filter((c) => c.url.endsWith('/token/revoke')).length, 1);

    const noToken = stubFetch({ tokenStatus: 400 });
    await assert.rejects(fetchDiscordProfile({ fetchFn: noToken.fetchFn, config, code: 'c', codeVerifier: 'v' }));
    assert.equal(noToken.calls.filter((c) => c.url.endsWith('/token/revoke')).length, 0);
  });

  for (const revoke of ['fail', 'throw'] as const) {
    test(`a revoke that ${revoke}s still returns the profile and logs a warning`, async () => {
      const { fetchFn } = stubFetch({ revoke });
      const { log, warnings } = warnLog();
      const profile = await fetchDiscordProfile({ fetchFn, config, code: 'c', codeVerifier: 'v', log });
      assert.equal(profile.id, PROFILE.id);
      assert.equal(warnings.length, 1);
      assert.equal(warnings[0]!.message, 'oauth:discord-revoke-failed');
      assert.doesNotMatch(JSON.stringify(warnings), /tok-secret|client-secret/);
    });
  }

  test('a revoke that hangs is cut off after about 3 seconds and sign-in still succeeds', { timeout: 8000 }, async () => {
    const { fetchFn } = stubFetch({ revoke: 'hang' });
    const { log, warnings } = warnLog();
    const keepAlive = setTimeout(() => {}, 7000); // AbortSignal.timeout timers are unref'd, so hold the loop open
    const started = Date.now();
    const profile = await fetchDiscordProfile({ fetchFn, config, code: 'c', codeVerifier: 'v', log });
    const elapsed = Date.now() - started;
    clearTimeout(keepAlive);
    assert.equal(profile.id, PROFILE.id);
    assert.ok(elapsed >= 2500 && elapsed < 5000, `revoke timed out in ${elapsed} ms`);
    assert.equal(warnings.length, 1);
  });
});

describe('fetchDiscordProfile token endpoint errors', () => {
  const cases: Array<[number, RegExp]> = [
    [400, /rejected the grant \(400\)/],
    [401, /rejected the client credentials \(401\)/],
    [403, /forbade the request \(403\)/],
    [429, /rate limited us \(429\)/],
    [500, /token endpoint answered 500/],
  ];
  for (const [status, reason] of cases) {
    test(`status ${status} has its own reason`, async () => {
      const { fetchFn } = stubFetch({ tokenStatus: status });
      await assert.rejects(fetchDiscordProfile({ fetchFn, config, code: 'c', codeVerifier: 'v' }), reason);
    });
  }
});

describe('discordCallbackQuerySchema iss', () => {
  const base = { state: 'a'.repeat(43), code: 'abc' };
  test('accepts an absent iss', () => assert.equal(discordCallbackQuerySchema.safeParse(base).success, true));
  test('accepts the Discord issuer', () => assert.equal(discordCallbackQuerySchema.safeParse({ ...base, iss: 'https://discord.com' }).success, true));
  test('rejects any other issuer', () => {
    for (const iss of ['https://evil.example', 'https://discord.com/', 'http://discord.com', '']) {
      assert.equal(discordCallbackQuerySchema.safeParse({ ...base, iss }).success, false, iss);
    }
  });
});
