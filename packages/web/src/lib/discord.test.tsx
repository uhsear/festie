import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@festie/shared/services/api', () => ({ api: { post: vi.fn() }, getApiBase: () => '/api/v1' }));
vi.mock('../hooks/useFestivalLoader', () => ({ readSignupRef: () => undefined }));

import { DISCORD_POPUP_MESSAGE, discordReauthPopup, discordStartUrl, handOffReauthCode, hasFreshPendingReauth } from './discord';

const PENDING_KEY = 'festie:discord-reauth-pending';
const CHANNEL = 'festie:discord-reauth';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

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

  it('resolves null when the user closes the popup and storage is blocked (no marker to wait on)', async () => {
    vi.useFakeTimers();
    const popup = makePopup();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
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

  describe('code handoff without window.opener (COOP can switch the browsing-context group)', () => {
    const markerFor = () => window.localStorage.getItem(PENDING_KEY);
    const sendOnChannel = (data: unknown) => {
      const channel = new BroadcastChannel(CHANNEL);
      channel.postMessage(data);
      channel.close();
    };

    it('writes the pending marker before the popup opens and clears it once the code arrives', async () => {
      const popup = makePopup();
      let markerAtOpen: string | null = null;
      vi.spyOn(window, 'open').mockImplementation(() => {
        markerAtOpen = markerFor();
        return popup;
      });
      const pending = discordReauthPopup();
      expect(markerAtOpen).toMatch(/^\d+-/);
      expect(hasFreshPendingReauth()).toBe(true);
      sendOnChannel({ type: DISCORD_POPUP_MESSAGE, code: 'via-channel' });
      await expect(pending).resolves.toEqual({ provider: 'discord', code: 'via-channel' });
      expect(markerFor()).toBeNull();
    });

    it('takes the code from the channel even though popup.closed is already true', async () => {
      const popup = makePopup();
      (popup as { closed: boolean }).closed = true;
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const pending = discordReauthPopup();
      await new Promise((r) => setTimeout(r, 700));
      sendOnChannel({ type: DISCORD_POPUP_MESSAGE, code: 'after-closed' });
      await expect(pending).resolves.toEqual({ provider: 'discord', code: 'after-closed' });
    });

    it('ignores a channel message with another type or an empty or non-string code', async () => {
      vi.spyOn(window, 'open').mockReturnValue(makePopup());
      const pending = discordReauthPopup();
      sendOnChannel({ type: 'something-else', code: 'wrong-type' });
      sendOnChannel({ type: DISCORD_POPUP_MESSAGE, code: '' });
      sendOnChannel({ type: DISCORD_POPUP_MESSAGE, code: 42 });
      sendOnChannel(null);
      sendOnChannel({ type: DISCORD_POPUP_MESSAGE, code: 'good' });
      await expect(pending).resolves.toEqual({ provider: 'discord', code: 'good' });
    });

    it('keeps waiting when popup.closed turns true while the marker is pending', async () => {
      vi.useFakeTimers();
      const popup = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      let settled = false;
      const pending = discordReauthPopup().then((v) => ((settled = true), v));
      (popup as { closed: boolean }).closed = true;
      await vi.advanceTimersByTimeAsync(5000);
      expect(settled).toBe(false);
      expect(markerFor()).not.toBeNull();
      vi.useRealTimers();
      sendOnChannel({ type: DISCORD_POPUP_MESSAGE, code: 'still-works' });
      await expect(pending).resolves.toEqual({ provider: 'discord', code: 'still-works' });
    });

    it('resolves null when the marker is cleared without a code', async () => {
      vi.useFakeTimers();
      vi.spyOn(window, 'open').mockReturnValue(makePopup());
      const pending = discordReauthPopup();
      window.localStorage.removeItem(PENDING_KEY);
      await vi.advanceTimersByTimeAsync(1100);
      await expect(pending).resolves.toBeNull();
    });

    it('resolves null once the marker is older than the state TTL, and clears it', async () => {
      vi.useFakeTimers();
      vi.spyOn(window, 'open').mockReturnValue(makePopup());
      const pending = discordReauthPopup();
      await vi.advanceTimersByTimeAsync(599_000);
      expect(markerFor()).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1500);
      await expect(pending).resolves.toBeNull();
      expect(markerFor()).toBeNull();
    });

    it('resolves null and closes the popup when the prompt is cancelled', async () => {
      const popup = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const controller = new AbortController();
      const pending = discordReauthPopup(controller.signal);
      controller.abort();
      await expect(pending).resolves.toBeNull();
      expect(popup.close).toHaveBeenCalled();
      expect(markerFor()).toBeNull();
    });

    it('lets a newer popup replace the one still waiting, and keeps the newer marker', async () => {
      vi.spyOn(window, 'open').mockReturnValue(makePopup());
      const first = discordReauthPopup();
      const second = discordReauthPopup();
      await expect(first).resolves.toBeNull();
      expect(markerFor()).not.toBeNull();
      sendOnChannel({ type: DISCORD_POPUP_MESSAGE, code: 'second' });
      await expect(second).resolves.toEqual({ provider: 'discord', code: 'second' });
    });

    it('clears the marker when the browser blocks the popup', async () => {
      vi.spyOn(window, 'open').mockReturnValue(null);
      await expect(discordReauthPopup()).rejects.toThrow(/pop-ups/);
      expect(markerFor()).toBeNull();
    });

    it('still ignores a cross-origin postMessage while waiting on the channel', async () => {
      const popup = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const pending = discordReauthPopup();
      send(popup, { type: DISCORD_POPUP_MESSAGE, code: 'evil' }, 'https://evil.example');
      sendOnChannel({ type: DISCORD_POPUP_MESSAGE, code: 'real' });
      await expect(pending).resolves.toEqual({ provider: 'discord', code: 'real' });
    });
  });
});

describe('hasFreshPendingReauth and handOffReauthCode', () => {
  it('is false without a marker, with a malformed one and with a stale one', () => {
    expect(hasFreshPendingReauth()).toBe(false);
    window.localStorage.setItem(PENDING_KEY, 'garbage');
    expect(hasFreshPendingReauth()).toBe(false);
    window.localStorage.setItem(PENDING_KEY, `${Date.now() - 600_001}-x`);
    expect(hasFreshPendingReauth()).toBe(false);
    window.localStorage.setItem(PENDING_KEY, `${Date.now() - 1000}-x`);
    expect(hasFreshPendingReauth()).toBe(true);
  });

  it('posts the code on the channel and clears the marker', async () => {
    window.localStorage.setItem(PENDING_KEY, `${Date.now()}-x`);
    const listener = new BroadcastChannel(CHANNEL);
    const got = new Promise((resolve) => (listener.onmessage = (e) => resolve(e.data)));
    expect(handOffReauthCode('abc')).toBe(true);
    await expect(got).resolves.toEqual({ type: DISCORD_POPUP_MESSAGE, code: 'abc' });
    listener.close();
    expect(window.localStorage.getItem(PENDING_KEY)).toBeNull();
  });
});
