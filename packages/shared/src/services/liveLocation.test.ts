import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { postLiveFix, stopLiveFix, isTerminalLiveFixError } from './liveLocation';
import { noteUnsentStop, sendUnsentStops } from './liveStop';
import { api, ApiClientError, isOfflineEligible } from './api';
import { useAuthStore } from '../stores/authStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  api: { post: vi.fn().mockResolvedValue(undefined), delete: vi.fn().mockResolvedValue(undefined) },
}));

describe('live fix service', () => {
  it('posts the fix with an 8 s timeout', async () => {
    const body = { lat: 1, lng: 2, capturedAt: 'a', expiresAt: 'b' };
    await postLiveFix('c 1', body);
    expect(api.post).toHaveBeenCalledWith('/crews/c%201/live-location', body, { timeoutMs: 8000 });
  });

  it('deletes with an 8 s timeout', async () => {
    await stopLiveFix('c1');
    expect(api.delete).toHaveBeenCalledWith('/crews/c1/live-location', { timeoutMs: 8000 });
  });

  describe('a stop that the server may not have heard', () => {
    const deleted = () => vi.mocked(api.delete).mock.calls.map(([url]) => url);
    const share = (crewId: string) => useLiveLocationStore.getState().beginShare(crewId, new Date(Date.now() + 60_000).toISOString(), false);
    beforeEach(() => {
      vi.mocked(api.delete).mockReset().mockResolvedValue(undefined);
      useLiveLocationStore.getState().reset();
      useAuthStore.setState({ user: { id: 'ana' } as never });
    });
    afterEach(() => useAuthStore.setState({ user: null }));

    it('goes out once on the next connect, for whichever crew it was', () => {
      noteUnsentStop('c1');
      noteUnsentStop('c2');
      sendUnsentStops();
      sendUnsentStops();
      expect(deleted()).toEqual(['/crews/c1/live-location', '/crews/c2/live-location']);
    });

    it('gives way to a new share with the same crew, but not to a paused one or to another crew', () => {
      noteUnsentStop('c1');
      share('c1');
      sendUnsentStops();
      expect(deleted()).toEqual([]);
      noteUnsentStop('c1');
      useLiveLocationStore.getState().setSharePaused(true);
      sendUnsentStops();
      noteUnsentStop('c1');
      share('c2');
      sendUnsentStops();
      expect(deleted()).toEqual(['/crews/c1/live-location', '/crews/c1/live-location']);
    });

    it('is tried again after a failure, unless the server refused it', async () => {
      vi.mocked(api.delete).mockRejectedValueOnce(new ApiClientError('x', 0, undefined, null, true));
      await expect(stopLiveFix('c1')).rejects.toThrow();
      vi.mocked(api.delete).mockRejectedValueOnce(new ApiClientError('x', 403));
      sendUnsentStops();
      await new Promise((resolve) => setTimeout(resolve, 0));
      sendUnsentStops();
      expect(deleted()).toHaveLength(2);
    });

    it('is never sent in the name of the next person on this device', () => {
      noteUnsentStop('c1');
      useAuthStore.setState({ user: { id: 'ben' } as never });
      sendUnsentStops();
      expect(deleted()).toEqual([]);
      useAuthStore.setState({ user: { id: 'ana' } as never });
      sendUnsentStops();
      expect(deleted()).toHaveLength(1);
    });
  });

  it('is never queued offline', () => {
    expect(isOfflineEligible('/crews/abc/live-location')).toBe(false);
  });

  it('classifies terminal errors', () => {
    for (const status of [400, 401, 403, 404, 503]) {
      expect(isTerminalLiveFixError(new ApiClientError('x', status))).toBe(true);
    }
    for (const status of [429, 500]) {
      expect(isTerminalLiveFixError(new ApiClientError('x', status))).toBe(false);
    }
    expect(isTerminalLiveFixError(new ApiClientError('x', 0, undefined, null, true))).toBe(false);
    expect(isTerminalLiveFixError(new TypeError('Network request failed'))).toBe(false);
  });
});
