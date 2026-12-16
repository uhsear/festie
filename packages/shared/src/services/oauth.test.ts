import { afterEach, describe, it, expect, vi } from 'vitest';
import { availableProviders, redeemDiscordCode } from './oauth';
import type { ProvidersConfig } from '../types/oauth';

const google = { webClientId: 'g', iosClientId: 'gi' };
const apple = { servicesId: 'us.festie.web', redirectUri: 'https://festie.us/login' };
const cfg = (g: boolean, a: boolean, d = false): ProvidersConfig => ({
  google: g ? google : null,
  apple: a ? apple : null,
  discord: d ? {} : null,
});

describe('availableProviders', () => {
  it('web lists apple, google, then discord', () => {
    expect(availableProviders(cfg(true, true, true), 'web')).toEqual(['apple', 'google', 'discord']);
    expect(availableProviders(cfg(true, true), 'web')).toEqual(['apple', 'google']);
    expect(availableProviders(cfg(true, false), 'web')).toEqual(['google']);
    expect(availableProviders(cfg(false, true), 'web')).toEqual(['apple']);
    expect(availableProviders(cfg(false, false, true), 'web')).toEqual(['discord']);
  });
  it('web hides apple without a services id', () => {
    expect(availableProviders({ google: null, apple: { redirectUri: 'x' } }, 'web')).toEqual([]);
    expect(availableProviders({ google: null, apple: { redirectUri: 'x' }, discord: {} }, 'web')).toEqual(['discord']);
  });
  it('ios leads with apple, needs apple for google and discord, and ends with discord', () => {
    expect(availableProviders(cfg(true, true, true), 'ios')).toEqual(['apple', 'google', 'discord']);
    expect(availableProviders(cfg(true, true), 'ios')).toEqual(['apple', 'google']);
    expect(availableProviders(cfg(false, true), 'ios')).toEqual(['apple']);
    expect(availableProviders(cfg(false, true, true), 'ios')).toEqual(['apple', 'discord']);
    expect(availableProviders(cfg(true, false), 'ios')).toEqual([]);
    expect(availableProviders(cfg(true, false, true), 'ios')).toEqual([]);
  });
  it('android is google then discord, and never apple', () => {
    expect(availableProviders(cfg(true, true, true), 'android')).toEqual(['google', 'discord']);
    expect(availableProviders(cfg(true, true), 'android')).toEqual(['google']);
    expect(availableProviders(cfg(false, true), 'android')).toEqual([]);
    expect(availableProviders(cfg(false, false, true), 'android')).toEqual(['discord']);
  });
  it('treats a server without the discord field as discord off', () => {
    expect(availableProviders({ google, apple }, 'android')).toEqual(['google']);
  });
  it('returns nothing without config', () => {
    expect(availableProviders(null, 'web')).toEqual([]);
  });
});

describe('redeemDiscordCode', () => {
  const okFetch = (data: unknown) =>
    vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', headers: { get: () => null }, json: async () => ({ data, error: null }) }) as unknown as Response);
  afterEach(() => vi.unstubAllGlobals());

  it('posts the code, with the app verifier only when there is one', async () => {
    const fetchSpy = okFetch({ status: 'reauth-ok', reauthUntil: 'x' });
    vi.stubGlobal('fetch', fetchSpy);
    await redeemDiscordCode('c'.repeat(43), 'v'.repeat(43));
    await redeemDiscordCode('c'.repeat(43));
    const calls = fetchSpy.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0]![0]).toContain('/auth/oauth/discord/redeem');
    expect(calls[0]![1].body).toBe(JSON.stringify({ code: 'c'.repeat(43), app_verifier: 'v'.repeat(43) }));
    expect(calls[1]![1].body).toBe(JSON.stringify({ code: 'c'.repeat(43) }));
  });
});
