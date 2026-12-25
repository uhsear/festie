// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useOffline } from './useOffline';
import { registerOfflineQueue } from '../services/offlineQueueRegistry';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import type { User } from '../types';

const ok = () => new Response(JSON.stringify({ data: {}, error: null }), { status: 200 });
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const setOnLine = (value: boolean) => Object.defineProperty(navigator, 'onLine', { writable: true, value });
const setVisibility =(state: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

describe('useOffline: a change waits after one failed request', () => {
  const fetchSpy = vi.fn<typeof fetch>();
  const processQueue = vi.fn(async () => useUIStore.getState().setPendingSync(0));
  let unregister: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchSpy.mockReset().mockResolvedValue(ok());
    vi.stubGlobal('fetch', fetchSpy);
    processQueue.mockClear();
    unregister = registerOfflineQueue({
      queueMutation: vi.fn(),
      processQueue,
      discard: vi.fn(async () => []),
      rewrite: vi.fn(async () => []),
    });
    setOnLine(true);
    useAuthStore.setState({ user: { id: 'u1' } as User });
  });

  afterEach(() => {
    unregister();
    useAuthStore.setState({ user: null });
    useUIStore.setState({ offlineMode: false, pendingSync: 0 });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** One write failed on a line the browser calls good. */
  const failOneWrite = () => {
    const hook = renderHook(() => useOffline());
    act(() => useUIStore.setState({ offlineMode: true, pendingSync: 1 }));
    return hook;
  };

  it('checks the connection by itself and sends the change', async () => {
    failOneWrite();
    await wait(5_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]![1]).toMatchObject({ method: 'GET' });
    expect(processQueue).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState()).toMatchObject({ offlineMode: false, pendingSync: 0 });
    await wait(600_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('waits twice as long after each failure, up to five minutes, and never drains on a failure', async () => {
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));
    failOneWrite();
    const at: number[] = [];
    const start = Date.now();
    fetchSpy.mockImplementation(async () => {
      at.push((Date.now() - start) / 1000);
      throw new TypeError('Failed to fetch');
    });
    await wait(1_300_000);
    expect(at).toEqual([5, 15, 35, 75, 155, 315, 615, 915, 1215]);
    expect(processQueue).not.toHaveBeenCalled();
  });

  it('asks one question at a time on a line where requests hang', async () => {
    fetchSpy.mockImplementation((_url, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    failOneWrite();
    await wait(5_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    // Other changes keep arriving, and each one makes the probe look again. The request gives up after 15 seconds.
    act(() => useUIStore.setState({ pendingSync: 2 }));
    await wait(14_000);
    act(() => useUIStore.setState({ pendingSync: 3 }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    // 15 s for the first one, then the next wait of 10 s.
    await wait(10_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await wait(1_000);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('keeps the longer wait when the check works but the change still cannot be sent', async () => {
    // One write that always gets a 502 would otherwise use up its edge tries within seconds.
    processQueue.mockImplementation(async () => useUIStore.getState().setOfflineMode(true));
    fetchSpy.mockImplementation(async () => ok());
    failOneWrite();
    await wait(5_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await wait(9_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await wait(1_000);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    processQueue.mockImplementation(async () => useUIStore.getState().setPendingSync(0));
  });

  it('sleeps while the page is hidden and starts again with a short wait', async () => {
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));
    failOneWrite();
    await wait(20_000);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    setVisibility('hidden');
    await wait(3_600_000);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    setVisibility('visible');
    await wait(5_000);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['nothing waits', () => useUIStore.setState({ pendingSync: 0 })],
    ['nobody is signed in', () => useAuthStore.setState({ user: null })],
    ['the browser has no network', () => setOnLine(false)],
  ])('asks nothing while %s', async (_name, change) => {
    failOneWrite();
    act(() => {
      change();
      useUIStore.setState({ offlineMode: true });
    });
    await wait(600_000);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('stops with the app', async () => {
    failOneWrite().unmount();
    await wait(600_000);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
