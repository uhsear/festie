import { beforeEach, describe, expect, it, vi } from 'vitest';

const browser = vi.hoisted(() => ({ openAuthSessionAsync: vi.fn() }));

vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: {} } } }));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {},
  TurboModuleRegistry: { get: () => null },
}));
vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
vi.mock('expo-web-browser', () => browser);

const load = async () => {
  vi.resetModules();
  return import('./nativeProviders');
};

beforeEach(() => vi.clearAllMocks());

describe('discordSignIn', () => {
  it('opens the start url with a challenge, keeps the verifier out of it, and returns code plus verifier', async () => {
    const { discordSignIn } = await load();
    browser.openAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'festie://oauth/discord?code=abc' });
    const result = await discordSignIn('link', 'tk1');
    const [url, redirect] = browser.openAuthSessionAsync.mock.calls[0]!;
    expect(redirect).toBe('festie://oauth/discord');
    const u = new URL(url as string);
    expect(u.pathname).toBe('/api/v1/auth/oauth/discord/start');
    expect(u.searchParams.get('intent')).toBe('link');
    expect(u.searchParams.get('platform')).toBe('app');
    expect(u.searchParams.get('ticket')).toBe('tk1');
    expect(result.kind).toBe('code');
    if (result.kind !== 'code') return;
    expect(result.code).toBe('abc');
    expect(result.appVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url).not.toContain(result.appVerifier);
    const { appChallenge } = await import('@festie/shared/utils/discordFlow');
    expect(u.searchParams.get('app_challenge')).toBe(appChallenge(result.appVerifier));
  });

  it('uses a new verifier for every flow', async () => {
    const { discordSignIn } = await load();
    browser.openAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'festie://oauth/discord?code=abc' });
    const a = await discordSignIn('login');
    const b = await discordSignIn('login');
    expect(a.kind === 'code' && b.kind === 'code' && a.appVerifier !== b.appVerifier).toBe(true);
  });

  it('reports a dismissed browser and a cancelled redirect as cancelled', async () => {
    const { discordSignIn } = await load();
    browser.openAuthSessionAsync.mockResolvedValueOnce({ type: 'dismiss' });
    expect(await discordSignIn('login')).toEqual({ kind: 'cancelled' });
    browser.openAuthSessionAsync.mockResolvedValueOnce({ type: 'success', url: 'festie://oauth/discord?error=cancelled' });
    expect(await discordSignIn('login')).toEqual({ kind: 'cancelled' });
  });

  it('passes a server error code through', async () => {
    const { discordSignIn } = await load();
    browser.openAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'festie://oauth/discord?error=IDENTITY_EMAIL_IN_USE' });
    expect(await discordSignIn('login')).toEqual({ kind: 'error', error: 'IDENTITY_EMAIL_IN_USE' });
  });

  it('ignores a result that is not a Discord redirect', async () => {
    const { discordSignIn } = await load();
    browser.openAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'festie://oauth/other?code=abc' });
    expect(await discordSignIn('login')).toEqual({ kind: 'cancelled' });
  });
});

describe('unsolicited festie://oauth/discord links', () => {
  it('finds no flow to claim when this app started none', async () => {
    const { discordFlow } = await load();
    expect(discordFlow.claim()).toBeNull();
  });

  it('lets the route finish a login whose browser session ended without the redirect', async () => {
    const { discordSignIn, discordFlow } = await load();
    browser.openAuthSessionAsync.mockResolvedValue({ type: 'dismiss' });
    await discordSignIn('login');
    expect(discordFlow.claim()?.intent).toBe('login');
    expect(discordFlow.claim()).toBeNull();
  });

  it('never lets the route finish a flow the browser session already handled', async () => {
    const { discordSignIn, discordFlow } = await load();
    browser.openAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'festie://oauth/discord?code=abc' });
    await discordSignIn('login');
    expect(discordFlow.claim()).toBeNull();
  });
});
