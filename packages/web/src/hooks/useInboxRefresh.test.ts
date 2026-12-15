import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const push = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useRouter: () => ({ history: { push } }) }));

const load = vi.fn().mockResolvedValue(undefined);
let user: { id: string } | null = { id: 'u1' };
let offlineMode = false;

vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: (sel: (s: { user: unknown }) => unknown) => sel({ user }),
}));
vi.mock('@festie/shared/stores/inboxStore', () => ({
  useInboxStore: { getState: () => ({ load }) },
}));
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: { getState: () => ({ offlineMode }) },
}));

import { useInboxRefresh } from './useInboxRefresh';

describe('useInboxRefresh', () => {
  beforeEach(() => {
    load.mockClear();
    user = { id: 'u1' };
    offlineMode = false;
  });

  it('loads on mount when signed in', () => {
    renderHook(() => useInboxRefresh());
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not load when signed out', () => {
    user = null;
    renderHook(() => useInboxRefresh());
    document.dispatchEvent(new Event('visibilitychange'));
    expect(load).not.toHaveBeenCalled();
  });

  it('does not load when offline', () => {
    offlineMode = true;
    renderHook(() => useInboxRefresh());
    expect(load).not.toHaveBeenCalled();
  });

  it('loads again when the tab becomes visible, and stops after unmount', () => {
    const { unmount } = renderHook(() => useInboxRefresh());
    document.dispatchEvent(new Event('visibilitychange'));
    expect(load).toHaveBeenCalledTimes(2);
    unmount();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(load).toHaveBeenCalledTimes(2);
  });

  describe('service worker messages', () => {
    let listeners: ((e: MessageEvent) => void)[];
    beforeEach(() => {
      listeners = [];
      push.mockClear();
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          addEventListener: (_t: string, fn: (e: MessageEvent) => void) => listeners.push(fn),
          removeEventListener: (_t: string, fn: (e: MessageEvent) => void) => {
            listeners = listeners.filter((l) => l !== fn);
          },
        },
      });
    });
    const send = (data: unknown, ports: unknown[] = []) => listeners.forEach((l) => l({ data, ports } as unknown as MessageEvent));

    it('reloads the inbox when a push arrives', () => {
      renderHook(() => useInboxRefresh());
      load.mockClear();
      send({ type: 'push' });
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('routes a notification click in the SPA and confirms it to the worker', () => {
      renderHook(() => useInboxRefresh());
      const postMessage = vi.fn();
      send({ type: 'navigate', href: `${window.location.origin}/set/s1?x=1` }, [{ postMessage }]);
      expect(push).toHaveBeenCalledWith('/set/s1?x=1');
      expect(postMessage).toHaveBeenCalledWith('ok');
    });

    it('does not route to another origin, and stops listening after unmount', () => {
      const { unmount } = renderHook(() => useInboxRefresh());
      send({ type: 'navigate', href: 'https://evil.example/x' });
      expect(push).not.toHaveBeenCalled();
      unmount();
      expect(listeners).toHaveLength(0);
    });
  });
});
