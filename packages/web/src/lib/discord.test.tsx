import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@festie/shared/services/api', () => ({ api: { post: vi.fn() }, getApiBase: () => '/api/v1' }));
vi.mock('../hooks/useFestivalLoader', () => ({ readSignupRef: () => undefined }));

import { DISCORD_POPUP_MESSAGE, discordReauthPopup, discordStartUrl } from './discord';

afterEach(() => vi.restoreAllMocks());

describe('discordStartUrl', () => {
  it('builds the web start URL for each intent and carries next', () => {
    expect(discordStartUrl('login')).toBe('/api/v1/auth/oauth/discord/start?intent=login&platform=web');
    expect(discordStartUrl('link')).toBe('/api/v1/auth/oauth/discord/start?intent=link&platform=web');
    expect(discordStartUrl('login', '/join/abc?x=1')).toBe(
      '/api/v1/auth/oauth/discord/start?intent=login&platform=web&next=%2Fjoin%2Fabc%3Fx%3D1',
    );
  });
});

describe('discordStartUrl next filter', () => {
  it('drops a next the server would reject, so /start never answers 400 JSON on a page navigation', () => {
    const bare = '/api/v1/auth/oauth/discord/start?intent=login&platform=web';
    expect(discordStartUrl('login', '/join/a+b')).toBe(bare);
    expect(discordStartUrl('login', '/x?y=a%20b')).toBe(bare);
    expect(discordStartUrl('login', '/x?y=%22')).toBe(bare);
    expect(discordStartUrl('login', '/x@y')).toBe(bare);
    expect(discordStartUrl('login', '/x%E0%A4%A')).toBe(bare);
    expect(discordStartUrl('login', '/' + 'a'.repeat(512))).toBe(bare);
  });
});

describe('discordReauthPopup', () => {
  const makePopup = () => ({ closed: false, close: vi.fn() }) as unknown as Window & { closed: boolean };
  const send = (source: unknown, data: unknown, origin = window.location.origin) =>
    window.dispatchEvent(new MessageEvent('message', { data, origin, source: source as MessageEventSource }));

  it('opens the reauth start URL and resolves with the code from the popup', async () => {
    const popup = makePopup();
    const open = vi.spyOn(window, 'open').mockReturnValue(popup);
    const pending = discordReauthPopup();
    expect(open.mock.calls[0]![0]).toBe('/api/v1/auth/oauth/discord/start?intent=reauth&platform=web');
    send(popup, { type: DISCORD_POPUP_MESSAGE, code: 'the-code' });
    await expect(pending).resolves.toEqual({ provider: 'discord', code: 'the-code' });
  });

  it('ignores a message from another origin, another window or another type', async () => {
    const popup = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    const pending = discordReauthPopup();
    send(popup, { type: DISCORD_POPUP_MESSAGE, code: 'evil' }, 'https://evil.example');
    send(window, { type: DISCORD_POPUP_MESSAGE, code: 'other-window' });
    send(popup, { type: 'something-else', code: 'wrong-type' });
    send(popup, { type: DISCORD_POPUP_MESSAGE, code: 'good' });
    await expect(pending).resolves.toEqual({ provider: 'discord', code: 'good' });
  });

  it('resolves null when the user closes the popup', async () => {
    vi.useFakeTimers();
    const popup = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    const pending = discordReauthPopup();
    (popup as { closed: boolean }).closed = true;
    await vi.advanceTimersByTimeAsync(600);
    await expect(pending).resolves.toBeNull();
    vi.useRealTimers();
  });

  it('keeps a code message that arrives in the same tick as the popup closing', async () => {
    vi.useFakeTimers();
    const popup = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    const pending = discordReauthPopup();
    (popup as { closed: boolean }).closed = true;
    const tick = vi.advanceTimersByTimeAsync(500);
    send(popup, { type: DISCORD_POPUP_MESSAGE, code: 'late' });
    await tick;
    await expect(pending).resolves.toEqual({ provider: 'discord', code: 'late' });
    vi.useRealTimers();
  });

  it('rejects with advice when the browser blocks the popup', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    await expect(discordReauthPopup()).rejects.toThrow(/pop-ups/);
  });
});
