import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { User } from '@festie/shared';

const m = vi.hoisted(() => ({
  setOnUnauthorized: vi.fn(),
  noticeSignedOut: vi.fn(),
  clearOfflineQueue: vi.fn(),
  clearPersistedFailed: vi.fn(),
  clear: vi.fn(),
  setQueryDefaults: vi.fn(),
  render: vi.fn(),
  sentryInit: vi.fn(),
}));

vi.mock('react-dom/client', () => ({
  default: { createRoot: () => ({ render: m.render }) },
}));
vi.mock('@tanstack/react-query', async (orig) => {
  const actual = await orig<typeof import('@tanstack/react-query')>();
  class FakeClient extends actual.QueryClient {
    clear = m.clear;
    setQueryDefaults = m.setQueryDefaults;
  }
  return { ...actual, QueryClient: FakeClient };
});
vi.mock('@festie/shared/services', async (orig) => ({
  ...(await orig<typeof import('@festie/shared/services')>()),
  setOnUnauthorized: m.setOnUnauthorized,
  noticeSignedOut: m.noticeSignedOut,
  clearPersistedFailed: m.clearPersistedFailed,
}));
vi.mock('./hooks/useOfflineQueue', () => ({ clearOfflineQueue: m.clearOfflineQueue }));
vi.mock('@sentry/react', async (orig) => ({
  ...(await orig<typeof import('@sentry/react')>()),
  init: m.sentryInit,
  tanstackRouterBrowserTracingIntegration: () => ({ name: 'stub' }),
}));
vi.mock('./router', () => ({ router: {} }));
vi.mock('./lib/web-vitals', () => ({ initWebVitals: vi.fn() }));
vi.mock('./styles/globals.css', () => ({}));

const user = (id: string) => ({ id }) as User;

async function loadMain() {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
  await import('./main');
  const { useAuthStore } = await import('@festie/shared');
  const handler = m.setOnUnauthorized.mock.calls[0]![0] as () => Promise<boolean>;
  return { useAuthStore, handler };
}

describe('main.tsx wiring', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.clearOfflineQueue.mockResolvedValue(undefined);
    m.clearPersistedFailed.mockResolvedValue(undefined);
    localStorage.clear();
    vi.spyOn(window, 'addEventListener');
  });

  // Each loadMain() adds a storage listener to the one shared window.
  afterEach(() => {
    const addListener = vi.mocked(window.addEventListener);
    for (const [type, listener] of addListener.mock.calls as [string, EventListener][]) {
      if (type === 'storage') window.removeEventListener(type, listener);
    }
    addListener.mockRestore();
  });

  it('refreshes the token on 401 and reports success', async () => {
    const { useAuthStore, handler } = await loadMain();
    const refreshToken = vi.fn().mockResolvedValue(undefined);
    useAuthStore.setState({ user: user('u1'), refreshToken });
    await expect(handler()).resolves.toBe(true);
    expect(m.noticeSignedOut).not.toHaveBeenCalled();
  });

  it('signs out and notices when refresh fails for a signed-in user', async () => {
    const { useAuthStore, handler } = await loadMain();
    // The real refreshToken clears the user before rethrowing, so wasSignedIn must be read first.
    const refreshToken = vi.fn(async () => {
      useAuthStore.setState({ user: null });
      throw new Error('no');
    });
    useAuthStore.setState({ user: user('u1'), refreshToken });
    await expect(handler()).resolves.toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(m.noticeSignedOut).toHaveBeenCalledWith(true);
  });

  it.each([
    ['a network error', { isNetworkError: true, status: 0 }],
    ['a 503', { status: 503 }],
  ])('keeps the user and the offline queue, and rethrows, on %s', async (_label, shape) => {
    const { useAuthStore, handler } = await loadMain();
    const err = Object.assign(new Error('down'), shape);
    useAuthStore.setState({ user: user('u1'), refreshToken: vi.fn().mockRejectedValue(err) });
    await expect(handler()).rejects.toBe(err);
    expect(useAuthStore.getState().user).toEqual(user('u1'));
    expect(m.noticeSignedOut).not.toHaveBeenCalled();
    expect(m.clearOfflineQueue).not.toHaveBeenCalled();
  });

  it('passes wasSignedIn=false when no user was signed in', async () => {
    const { useAuthStore, handler } = await loadMain();
    useAuthStore.setState({ user: null, refreshToken: vi.fn().mockRejectedValue(new Error('no')) });
    await handler();
    expect(m.noticeSignedOut).toHaveBeenCalledWith(false);
  });

  it('keeps the saved crew lists for 24 hours', async () => {
    await loadMain();
    expect(m.setQueryDefaults).toHaveBeenCalledWith(['meeting-points'], { gcTime: 24 * 60 * 60 * 1000 });
  });

  it('clears the query cache and offline queue when the user changes', async () => {
    const { useAuthStore } = await loadMain();
    useAuthStore.setState({ user: user('u1') });
    expect(m.clear).not.toHaveBeenCalled();
    useAuthStore.setState({ user: user('u2') });
    expect(m.clear).toHaveBeenCalledTimes(1);
    expect(m.clearOfflineQueue).toHaveBeenCalledTimes(1);
  });

  it('clears the previous owner queue and failed list when a different user signs in on a fresh load', async () => {
    localStorage.setItem('festie-offline-owner', 'u1');
    const { useAuthStore } = await loadMain();
    const { useUIStore } = await import('@festie/shared/stores/uiStore');
    useUIStore.setState({ failedSync: [{ clientId: 'c1' }] as never });
    useAuthStore.setState({ user: user('u2') });
    expect(m.clearOfflineQueue).toHaveBeenCalledTimes(1);
    expect(m.clearPersistedFailed).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState().failedSync).toEqual([]);
    expect(localStorage.getItem('festie-offline-owner')).toBe('u2');
  });

  it('keeps the queue and failed list when the same user signs in on a fresh load', async () => {
    localStorage.setItem('festie-offline-owner', 'u1');
    const { useAuthStore } = await loadMain();
    const { useUIStore } = await import('@festie/shared/stores/uiStore');
    useUIStore.setState({ failedSync: [{ clientId: 'c1' }] as never });
    useAuthStore.setState({ user: user('u1') });
    expect(m.clearOfflineQueue).not.toHaveBeenCalled();
    expect(m.clearPersistedFailed).not.toHaveBeenCalled();
    expect(useUIStore.getState().failedSync).toEqual([{ clientId: 'c1' }]);
    expect(localStorage.getItem('festie-offline-owner')).toBe('u1');
  });

  it('clears the failed list when the user switches in-session', async () => {
    const { useAuthStore } = await loadMain();
    const { useUIStore } = await import('@festie/shared/stores/uiStore');
    useAuthStore.setState({ user: user('u1') });
    useUIStore.setState({ failedSync: [{ clientId: 'c1' }] as never });
    useAuthStore.setState({ user: user('u2') });
    expect(m.clearPersistedFailed).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState().failedSync).toEqual([]);
  });

  it('wipes for another account after an expired session when localStorage cannot say who the owner is', async () => {
    const { useAuthStore } = await loadMain();
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    try {
      useAuthStore.setState({ user: user('u1') });
      useAuthStore.setState({ user: null });
      useAuthStore.setState({ user: user('u1') });
      expect(m.clearOfflineQueue).not.toHaveBeenCalled();
      useAuthStore.setState({ user: null });
      useAuthStore.setState({ user: user('u2') });
      expect(m.clearOfflineQueue).toHaveBeenCalledTimes(1);
    } finally {
      getItem.mockRestore();
    }
  });

  it('keeps the queue, failed list and owner when the session ends, so the same user can send and retry', async () => {
    const { useAuthStore } = await loadMain();
    const { useUIStore } = await import('@festie/shared/stores/uiStore');
    useAuthStore.setState({ user: user('u1') });
    useUIStore.setState({ failedSync: [{ clientId: 'c1' }] as never });
    useAuthStore.setState({ user: null });
    expect(m.clearOfflineQueue).not.toHaveBeenCalled();
    expect(m.clearPersistedFailed).not.toHaveBeenCalled();
    expect(useUIStore.getState().failedSync).toEqual([{ clientId: 'c1' }]);
    expect(localStorage.getItem('festie-offline-owner')).toBe('u1');
  });

  it('clears on sign-out but not on first sign-in', async () => {
    const { useAuthStore } = await loadMain();
    useAuthStore.setState({ user: user('u1') });
    expect(m.clear).not.toHaveBeenCalled();
    useAuthStore.setState({ user: null });
    expect(m.clear).toHaveBeenCalledTimes(1);
  });

  it('swallows clearOfflineQueue rejection', async () => {
    m.clearOfflineQueue.mockRejectedValue(new Error('idb'));
    const { useAuthStore } = await loadMain();
    useAuthStore.setState({ user: user('u1') });
    useAuthStore.setState({ user: user('u2') });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      process.off('unhandledRejection', unhandled);
    }
    expect(m.clearOfflineQueue).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  describe('when another tab saves the auth state', () => {
    const reload = vi.fn();
    beforeEach(() => {
      vi.stubGlobal('location', { ...window.location, reload });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const otherTabSaves = (newValue: string | null, key = 'festie-auth') =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue }));

    /** Signs this tab in as `id` and returns blobs the store itself wrote, so the tests follow its key and format. */
    async function loadAs(id: string | null) {
      const { useAuthStore } = await loadMain();
      await vi.waitFor(() => expect(useAuthStore.persist.hasHydrated()).toBe(true));
      const blob = (saved: User | null) => {
        useAuthStore.setState({ user: saved });
        return localStorage.getItem('festie-auth')!;
      };
      const blobs = { u1: blob({ ...user('u1'), displayName: 'New name' } as User), u2: blob(user('u2')), none: blob(null) };
      useAuthStore.setState({ user: id ? user(id) : null });
      return blobs;
    }

    it('reloads when a different account signed in there', async () => {
      const blobs = await loadAs('u1');
      otherTabSaves(blobs.u2);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('reloads when the account signed out there', async () => {
      const blobs = await loadAs('u1');
      otherTabSaves(blobs.none);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('reloads when the saved state was removed', async () => {
      await loadAs('u1');
      otherTabSaves(null);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('does not reload for an update to the same account', async () => {
      const blobs = await loadAs('u1');
      otherTabSaves(blobs.u1);
      expect(reload).not.toHaveBeenCalled();
    });

    it('does not reload a guest tab', async () => {
      const blobs = await loadAs(null);
      otherTabSaves(blobs.u2);
      otherTabSaves(null);
      expect(reload).not.toHaveBeenCalled();
    });

    it('does not reload for another key', async () => {
      await loadAs('u1');
      otherTabSaves(null, 'festie-offline-owner');
      expect(reload).not.toHaveBeenCalled();
    });

    it('logs unreadable saved state and does not reload', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await loadAs('u1');
      otherTabSaves('{not json');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('another tab'), expect.any(SyntaxError));
      expect(reload).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  it('keeps the v10 sendDefaultPii:false baseline under @sentry/react 11', async () => {
    vi.stubEnv('VITE_SENTRY_DSN', 'https://fake@sentry.io/1');
    try {
      await loadMain();
      // Sentry loads in its own chunk, so init runs after the dynamic import resolves.
      await vi.waitFor(() => expect(m.sentryInit).toHaveBeenCalledTimes(1));
    } finally {
      vi.unstubAllEnvs();
    }
    const dc = m.sentryInit.mock.calls[0]![0].dataCollection;
    expect(dc.userInfo).toBe(false);
    expect(dc.cookies).toBe(false);
    expect(dc.httpBodies).toEqual([]);
    expect(dc.databaseQueryData).toBe(false);
    expect(dc.queues).toBe(false);
    expect(dc.httpHeaders.request.deny).toContain('referer');
    expect(dc.urlQueryParams.deny).toContain('token');
  });

  // Last in the file: these cases use the real queue and services, and a mock removed here stays removed.
  describe('three queued writes when the session expires', () => {
    let cookie: string | null;
    let sent: string[];
    const stored = () => JSON.parse(localStorage.getItem('festie-offline-queue') ?? '[]') as unknown[];

    beforeEach(() => {
      vi.doUnmock('./hooks/useOfflineQueue');
      vi.doUnmock('@festie/shared/services');
      cookie = null;
      sent = [];
      vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
        const answer = (status: number, data: unknown) => new Response(JSON.stringify({ data, error: null }), { status });
        if (url.endsWith('/auth/login')) cookie = JSON.parse(init.body!).username;
        if (!cookie) return answer(401, null);
        if (init.method !== 'GET' && !url.includes('/auth/')) sent.push(`${cookie} ${JSON.parse(init.body!).name}`);
        return answer(200, { id: `real-${sent.length}`, user: { id: cookie, username: cookie } });
      });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** A page load: main.tsx plus the bridge that AppShell mounts. */
    async function openApp() {
      vi.resetModules();
      document.body.innerHTML = '<div id="root"></div>';
      await import('./main');
      const { useAuthStore } = await import('@festie/shared');
      const { api } = await import('@festie/shared/services');
      const { useUIStore } = await import('@festie/shared/stores/uiStore');
      const { useOfflineQueueBridge } = await import('./hooks/useOfflineQueueBridge');
      const { ToastProvider } = await import('./lib/toastContext');
      const { queryClientWrapper } = await import('./test-utils');
      const Query = queryClientWrapper();
      const { unmount } = renderHook(() => useOfflineQueueBridge(), {
        wrapper: ({ children }) => <Query><ToastProvider>{children}</ToastProvider></Query>,
      });
      const login = (id: string) => act(() => useAuthStore.getState().login({ username: id, password: 'p' }));
      return { useAuthStore, useUIStore, api, unmount, login };
    }

    it.each([
      ['in the open tab', 'u1', ['u1 a', 'u1 b', 'u1 c']],
      ['in the open tab', 'u2', []],
      ['while the tab is closed', 'u1', ['u1 a', 'u1 b', 'u1 c']],
      ['while the tab is closed', 'u2', []],
    ])('%s, then %s signs in', async (when, next, expected) => {
      const inOpenTab = when === 'in the open tab';
      const first = await openApp();
      await first.login('u1');
      first.useUIStore.getState().setOfflineMode(true);
      for (const name of ['a', 'b', 'c']) await act(() => first.api.post('/crews/c1/packing', { name }));
      expect(stored()).toHaveLength(3);

      cookie = null;
      if (!inOpenTab) first.unmount();
      const app = inOpenTab ? first : await openApp();
      if (inOpenTab) {
        app.useUIStore.getState().setOfflineMode(false);
        window.dispatchEvent(new Event('online'));
      } else {
        await act(() => app.useAuthStore.getState().checkSession());
        // Marked offline, so the answer to the sign-in itself starts a drain, before the new user is set.
        app.useUIStore.getState().setOfflineMode(true);
      }
      await vi.waitFor(() => expect(app.useAuthStore.getState().user).toBeNull());
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(stored()).toHaveLength(3);
      expect(sent).toEqual([]);
      expect(app.useUIStore.getState().failedSync).toEqual([]);

      await app.login(next);
      await vi.waitFor(() => expect(stored()).toEqual([]));
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(sent).toEqual(expected);
      expect(app.useUIStore.getState().failedSync).toEqual([]);
      app.unmount();
    });
  });
});
