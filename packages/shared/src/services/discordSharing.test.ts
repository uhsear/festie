import { afterEach, describe, expect, it, vi } from 'vitest';
import { DISCORD_CONSENT_VERSION } from '../constants/discordCopy';
import { createDiscordLinkTicket, getDiscordSharing, setDiscordSharing } from './discordSharing';

const okFetch = (data: unknown) =>
  vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', headers: { get: () => null }, json: async () => ({ data, error: null }) }) as unknown as Response);
afterEach(() => vi.unstubAllGlobals());

describe('discord sharing and ticket calls', () => {
  it('reads and writes the sharing flag with the planned contract', async () => {
    const spy = okFetch({ enabled: true });
    vi.stubGlobal('fetch', spy);
    expect(await getDiscordSharing()).toBe(true);
    expect(await setDiscordSharing(false)).toBe(true); // the mock echoes enabled: true
    const calls = spy.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0]![0]).toContain('/account/discord-sharing');
    expect(calls[1]![1].method).toBe('PUT');
    expect(calls[1]![1].body).toBe(JSON.stringify({ enabled: false }));
  });
  it('sends the consent text version only when turning sharing on', async () => {
    const spy = okFetch({ enabled: true });
    vi.stubGlobal('fetch', spy);
    await setDiscordSharing(true);
    const call = (spy.mock.calls as unknown as Array<[string, RequestInit]>)[0]!;
    expect(call[1].body).toBe(JSON.stringify({ enabled: true, copyVersion: DISCORD_CONSENT_VERSION }));
  });
  it('asks for a ticket with the intent', async () => {
    const spy = okFetch({ ticket: 'tk' });
    vi.stubGlobal('fetch', spy);
    expect(await createDiscordLinkTicket('link')).toBe('tk');
    const call = (spy.mock.calls as unknown as Array<[string, RequestInit]>)[0]!;
    expect(call[0]).toContain('/auth/oauth/discord/link-ticket');
    expect(call[1].body).toBe(JSON.stringify({ intent: 'link' }));
  });
});
