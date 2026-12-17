import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@festie/shared/services';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { discordLink, discordLogin, discordReauth, redeemDiscordLogin } from './discordAuth';

const m = vi.hoisted(() => ({
  discordSignIn: vi.fn(),
  redeemDiscord: vi.fn(),
  redeemDiscordCode: vi.fn(),
  createDiscordLinkTicket: vi.fn(),
}));

vi.mock('./nativeProviders', () => ({ discordSignIn: m.discordSignIn }));
vi.mock('@festie/shared/stores', () => ({ useAuthStore: { getState: () => ({ redeemDiscord: m.redeemDiscord }) } }));
vi.mock('@festie/shared/services', async (orig) => ({
  ...(await orig<typeof import('@festie/shared/services')>()),
  redeemDiscordCode: m.redeemDiscordCode,
}));

vi.mock('@festie/shared/services/discordSharing', () => ({ createDiscordLinkTicket: m.createDiscordLinkTicket }));

beforeEach(() => vi.resetAllMocks());

describe('redeemDiscordLogin', () => {
  it('maps needs-signup and signed-in', async () => {
    const signup = { status: 'needs-signup', signupToken: 't' };
    m.redeemDiscord.mockResolvedValueOnce(signup);
    expect(await redeemDiscordLogin('c', 'v')).toEqual({ kind: 'needs-signup', payload: signup });
    m.redeemDiscord.mockResolvedValueOnce({ status: 'signed-in', reactivated: true });
    expect(await redeemDiscordLogin('c', 'v')).toEqual({ kind: 'signed-in', reactivated: true });
    expect(m.redeemDiscord).toHaveBeenCalledWith('c', 'v');
  });

  it('looks the failure up by err.code, and falls back to the generic message', async () => {
    m.redeemDiscord.mockRejectedValueOnce(new ApiClientError('x', 409, 'IDENTITY_LINKED_ELSEWHERE'));
    expect(await redeemDiscordLogin('c', 'v')).toEqual({
      kind: 'error',
      message: DISCORD_MOBILE_COPY.errors.IDENTITY_LINKED_ELSEWHERE,
    });
    m.redeemDiscord.mockRejectedValueOnce(new Error('boom'));
    const out = await redeemDiscordLogin('c', 'v');
    expect(out.kind).toBe('error');
  });
});

describe('discordLogin', () => {
  it('passes cancelled through and words a redirect error', async () => {
    m.discordSignIn.mockResolvedValueOnce({ kind: 'cancelled' });
    expect(await discordLogin()).toEqual({ kind: 'cancelled' });
    m.discordSignIn.mockResolvedValueOnce({ kind: 'error', error: 'DISCORD_STATE_INVALID' });
    expect(await discordLogin()).toEqual({ kind: 'error', message: DISCORD_MOBILE_COPY.errors.DISCORD_STATE_INVALID });
    m.discordSignIn.mockResolvedValueOnce({ kind: 'error', error: 'unknown_code' });
    expect(await discordLogin()).toEqual({ kind: 'error', message: DISCORD_MOBILE_COPY.failed });
  });

  it('redeems the code with its verifier, and reports a thrown start as an error', async () => {
    m.discordSignIn.mockResolvedValueOnce({ kind: 'code', code: 'c1', appVerifier: 'v1' });
    m.redeemDiscord.mockResolvedValueOnce({ status: 'signed-in', reactivated: false });
    expect(await discordLogin()).toEqual({ kind: 'signed-in', reactivated: false });
    expect(m.redeemDiscord).toHaveBeenCalledWith('c1', 'v1');
    m.discordSignIn.mockRejectedValueOnce(new Error('no random'));
    expect((await discordLogin()).kind).toBe('error');
  });
});

describe('discordLink', () => {
  it('asks for a link ticket, then redeems; only status linked counts', async () => {
    m.createDiscordLinkTicket.mockResolvedValue('tk');
    m.discordSignIn.mockResolvedValue({ kind: 'code', code: 'c', appVerifier: 'v' });
    m.redeemDiscordCode.mockResolvedValueOnce({ status: 'linked' });
    expect(await discordLink()).toEqual({ linked: true });
    expect(m.createDiscordLinkTicket).toHaveBeenCalledWith('link');
    expect(m.discordSignIn).toHaveBeenCalledWith('link', 'tk');
    m.redeemDiscordCode.mockResolvedValueOnce({ status: 'signed-in' });
    expect(await discordLink()).toEqual({ error: DISCORD_MOBILE_COPY.failed });
    m.redeemDiscordCode.mockRejectedValueOnce(new ApiClientError('x', 409, 'PROVIDER_ALREADY_LINKED'));
    expect(await discordLink()).toEqual({ error: DISCORD_MOBILE_COPY.errors.PROVIDER_ALREADY_LINKED });
  });

  it('returns null when cancelled and words a redirect error', async () => {
    m.createDiscordLinkTicket.mockResolvedValue('tk');
    m.discordSignIn.mockResolvedValueOnce({ kind: 'cancelled' });
    expect(await discordLink()).toBeNull();
    m.discordSignIn.mockResolvedValueOnce({ kind: 'error', error: 'IDENTITY_LINKED_ELSEWHERE' });
    expect(await discordLink()).toEqual({ error: DISCORD_MOBILE_COPY.errors.IDENTITY_LINKED_ELSEWHERE });
  });
});

describe('discordReauth', () => {
  it('returns the credential body for withReauth to redeem', async () => {
    m.createDiscordLinkTicket.mockResolvedValue('tk');
    m.discordSignIn.mockResolvedValueOnce({ kind: 'code', code: 'c', appVerifier: 'v' });
    expect(await discordReauth()).toEqual({ provider: 'discord', code: 'c', appVerifier: 'v' });
    expect(m.discordSignIn).toHaveBeenCalledWith('reauth', 'tk');
    m.discordSignIn.mockResolvedValueOnce({ kind: 'cancelled' });
    expect(await discordReauth()).toBeNull();
  });
});
