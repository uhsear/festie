/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Discord REST pieces of Sign in with Discord (routes/oauth-discord.ts): the PKCE pair, the
 * code exchange, the profile read and the avatar download. Festie keeps no Discord token:
 * the access token lives for one request, then Discord is told to revoke it.
 */

import crypto from 'node:crypto';
import { ALLOWED_AVATAR_MIME_TYPES } from '../constants';

export const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
const DISCORD_REVOKE_URL = 'https://discord.com/api/oauth2/token/revoke';
const DISCORD_ME_URL = 'https://discord.com/api/users/@me';
const DISCORD_TIMEOUT_MS = 10_000;
const REVOKE_TIMEOUT_MS = 3_000;
const AVATAR_TIMEOUT_MS = 5_000;
const USER_AGENT = 'Festie (https://festie.us)';

type FetchFn = typeof fetch;

export interface DiscordProfile {
  id: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
  /** Lower-cased, and null unless Discord says the address is verified. */
  email: string | null;
}

class DiscordExchangeError extends Error {}

// Distinct reasons for the statuses that say what is wrong on our side. Discord bans an IP after
// 10,000 invalid responses (401, 403, 429) in 10 minutes, so these must be easy to count in the logs.
const TOKEN_ENDPOINT_REASONS: Record<number, string> = {
  400: 'token endpoint rejected the grant (400)',
  401: 'token endpoint rejected the client credentials (401)',
  403: 'token endpoint forbade the request (403)',
  429: 'token endpoint rate limited us (429)',
};

// The __Secure- prefix makes browsers refuse the cookie unless it is set with Secure over HTTPS.
export const DISCORD_FLOW_COOKIE = '__Secure-festie_discord_flow';

export const sha256base64url = (value: string): string => crypto.createHash('sha256').update(value).digest('base64url');

/** A PKCE verifier (43 characters) and its S256 challenge. */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: sha256base64url(verifier) };
}

interface ExchangeArgs {
  fetchFn: FetchFn;
  config: { DISCORD_CLIENT_ID: string; DISCORD_CLIENT_SECRET: string; DISCORD_REDIRECT_URI: string };
  code: string;
  codeVerifier: string;
  log?: { warn: (message: string, meta?: Record<string, unknown>) => void };
}

/** Tell Discord to revoke the access token (RFC 7009). Never throws: a failure only costs a warning. */
async function revokeAccessToken({ fetchFn, config, log }: ExchangeArgs, accessToken: string): Promise<void> {
  try {
    const basic = Buffer.from(`${config.DISCORD_CLIENT_ID}:${config.DISCORD_CLIENT_SECRET}`).toString('base64');
    const res = await fetchFn(DISCORD_REVOKE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Authorization: `Basic ${basic}`,
        'User-Agent': USER_AGENT,
      },
      body: new URLSearchParams({ token: accessToken, token_type_hint: 'access_token' }),
      redirect: 'error',
      signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
    });
    if (!res.ok) log?.warn('oauth:discord-revoke-failed', { reason: `revoke endpoint answered ${res.status}` });
  } catch (err) {
    log?.warn('oauth:discord-revoke-failed', { reason: (err as Error)?.name ?? 'request failed' });
  }
}

/** Trade the authorization code for the Discord profile. Throws DiscordExchangeError. */
export async function fetchDiscordProfile(args: ExchangeArgs): Promise<DiscordProfile> {
  const { fetchFn, config, code, codeVerifier } = args;
  try {
    const tokenRes = await fetchFn(DISCORD_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': USER_AGENT },
      body: new URLSearchParams({
        client_id: config.DISCORD_CLIENT_ID,
        client_secret: config.DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.DISCORD_REDIRECT_URI,
        code_verifier: codeVerifier,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    });
    if (!tokenRes.ok) throw new DiscordExchangeError(TOKEN_ENDPOINT_REASONS[tokenRes.status] ?? `token endpoint answered ${tokenRes.status}`);
    const accessToken = ((await tokenRes.json()) as { access_token?: unknown }).access_token;
    if (typeof accessToken !== 'string' || !accessToken) throw new DiscordExchangeError('no access token');

    try {
      const meRes = await fetchFn(DISCORD_ME_URL, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', 'User-Agent': USER_AGENT },
        redirect: 'error',
        signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
      });
      if (!meRes.ok) throw new DiscordExchangeError(`profile endpoint answered ${meRes.status}`);
      const me = (await meRes.json()) as Record<string, unknown>;
      if (typeof me.id !== 'string' || !/^\d{17,20}$/.test(me.id)) throw new DiscordExchangeError('profile has no valid id');
      const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null);
      // An unverified address is no address: it stops someone squatting an email they do not own.
      const email = me.verified === true ? str(me.email, 254) : null;
      return {
        id: me.id,
        username: str(me.username, 100) ?? 'discord-user',
        globalName: str(me.global_name, 100),
        avatar: str(me.avatar, 64),
        email: email ? email.toLowerCase() : null,
      };
    } finally {
      await revokeAccessToken(args, accessToken);
    }
  } catch (err) {
    if (err instanceof DiscordExchangeError) throw err;
    // Network, timeout and JSON failures: the message names no secret.
    throw new DiscordExchangeError((err as Error)?.name ?? 'request failed');
  }
}

const AVATAR_ID = /^\d{17,20}$/;
const AVATAR_HASH = /^(?:a_)?[0-9a-f]{32}$/;
const AVATAR_ORIGIN = 'https://cdn.discordapp.com';
const AVATAR_URL = /^https:\/\/cdn\.discordapp\.com\/avatars\/\d{17,20}\/(?:a_)?[0-9a-f]{32}\.png\?size=512$/;

/** The CDN URL for a profile avatar, built only from a validated id and hash; null when there is none. */
export function discordAvatarUrl(id: string, hash: string | null): string | null {
  if (!hash || !AVATAR_ID.test(id) || !AVATAR_HASH.test(hash)) return null;
  return `${AVATAR_ORIGIN}/avatars/${id}/${hash}.png?size=512`;
}

/**
 * Download a Discord avatar. Refuses any URL that is not a Discord CDN avatar, any redirect, a
 * wrong content type, and a body over `maxBytes` (counted while streaming). Throws on failure.
 */
export async function downloadDiscordAvatar(fetchFn: FetchFn, url: string, maxBytes: number): Promise<Buffer> {
  if (!AVATAR_URL.test(url)) throw new Error('avatar URL is not a Discord CDN avatar');
  const res = await fetchFn(url, { redirect: 'error', signal: AbortSignal.timeout(AVATAR_TIMEOUT_MS) });
  if (new URL(res.url || url).origin !== AVATAR_ORIGIN) throw new Error('avatar response came from another host');
  if (!res.ok) throw new Error(`avatar download answered ${res.status}`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!ALLOWED_AVATAR_MIME_TYPES.has(type)) throw new Error('avatar content type is not allowed');
  if (!res.body) throw new Error('avatar response has no body');

  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('avatar is too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
