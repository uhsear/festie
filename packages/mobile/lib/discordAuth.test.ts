import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@festie/shared/services';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import {
  discordErrorMessage,
  discordLink,
  discordLogin,
  discordOffered,
  discordReauth,
  discordStartBlock,
  discordSignInVisible,
  redeemDiscordLogin,
} from './discordAuth';

const m = vi.hoisted(() => ({
  discordSignIn: vi.fn(),
  redeemDiscord: vi.fn(),
  redeemDiscordCode: vi.fn(),
  createDiscordLinkTicket: vi.fn(),
  getProviders: vi.fn(),
  appleAvailable: vi.fn(),
}));

vi.mock('./nativeProviders', () => ({ discordSignIn: m.discordSignIn, appleAvailable: m.appleAvailable }));
vi.mock('@festie/shared/stores', () => ({ useAuthStore: { getState: () => ({ redeemDiscord: m.redeemDiscord }) } }));
vi.mock('@festie/shared/services', async (orig) => ({
  ...(await orig<typeof import('@festie/shared/services')>()),
  redeemDiscordCode: m.redeemDiscordCode,
  getProviders: m.getProviders,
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

  it('never opens the browser when the person left while the ticket was on its way', async () => {
    let answer: (ticket: string) => void = () => {};
    m.createDiscordLinkTicket.mockReturnValue(new Promise<string>((r) => (answer = r)));
    let left = false;
    const link = discordLink(() => left);
    left = true;
    answer('tk');
    expect(await link).toBeNull();
    expect(m.discordSignIn).not.toHaveBeenCalled();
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

describe('discordErrorMessage', () => {
  it('words known codes and falls back for anything else', () => {
    expect(discordErrorMessage('DISCORD_STATE_INVALID')).toBe(DISCORD_MOBILE_COPY.errors.DISCORD_STATE_INVALID);
    expect(discordErrorMessage(undefined)).toBe(DISCORD_MOBILE_COPY.failed);
    expect(discordErrorMessage('nope')).toBe(DISCORD_MOBILE_COPY.failed);
  });

  it('never returns an inherited Object property for a crafted code', () => {
    for (const code of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(discordErrorMessage(code)).toBe(DISCORD_MOBILE_COPY.failed);
    }
  });

  it('applies the same lookup to a server error code', async () => {
    m.redeemDiscord.mockRejectedValueOnce(new ApiClientError('x', 400, 'constructor'));
    const out = await redeemDiscordLogin('c', 'v');
    expect(out.kind === 'error' && typeof out.message).toBe('string');
  });
});

describe('discordOffered', () => {
  it('is true only when the server lists Discord', async () => {
    m.getProviders.mockResolvedValueOnce({ discord: {} });
    expect(await discordOffered()).toBe(true);
    m.getProviders.mockResolvedValueOnce({ discord: null });
    expect(await discordOffered()).toBe(false);
    m.getProviders.mockResolvedValueOnce({});
    expect(await discordOffered()).toBe(false);
  });

  it('lets a failed read throw so the caller can show the network message', async () => {
    m.getProviders.mockRejectedValueOnce(new Error('offline'));
    await expect(discordOffered()).rejects.toThrow('offline');
  });
});

describe('discordStartBlock', () => {
  it('blocks both actions when the server does not offer Discord, with link wording for link', async () => {
    m.getProviders.mockResolvedValue({ discord: null });
    expect(await discordStartBlock('signin', 'android')).toBe(DISCORD_MOBILE_COPY.unavailable);
    expect(await discordStartBlock('link', 'android')).toBe(DISCORD_MOBILE_COPY.linkUnavailable);
  });

  it('blocks sign-in on iOS without Sign in with Apple, but not link or other platforms', async () => {
    m.getProviders.mockResolvedValue({ discord: {} });
    m.appleAvailable.mockResolvedValue(false);
    expect(await discordStartBlock('signin', 'ios')).toBe(DISCORD_MOBILE_COPY.unavailable);
    expect(await discordStartBlock('link', 'ios')).toBeNull();
    expect(await discordStartBlock('signin', 'android')).toBeNull();
    m.appleAvailable.mockResolvedValue(true);
    expect(await discordStartBlock('signin', 'ios')).toBeNull();
  });

  it('propagates a failed providers read', async () => {
    m.getProviders.mockRejectedValue(new Error('offline'));
    await expect(discordStartBlock('signin', 'android')).rejects.toThrow('offline');
  });
});

describe('discordSignInVisible', () => {
  it('shows on sign-in screens only, and on iOS only beside a working Apple button', () => {
    expect(discordSignInVisible('signin', 'android', true, false)).toBe(true);
    expect(discordSignInVisible('signin', 'ios', true, true)).toBe(true);
    expect(discordSignInVisible('signin', 'ios', true, false)).toBe(false);
    expect(discordSignInVisible('signin', 'android', false, true)).toBe(false);
    expect(discordSignInVisible('link', 'android', true, true)).toBe(false);
    expect(discordSignInVisible('reauth', 'ios', true, true)).toBe(false);
  });
});
