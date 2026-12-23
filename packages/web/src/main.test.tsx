import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { User } from '@festie/shared';

const m = vi.hoisted(() => ({
  setOnUnauthorized: vi.fn(),
  noticeSignedOut: vi.fn(),
  clearOfflineQueue: vi.fn(),
  clearPersistedFailed: vi.fn(),
  clear: vi.fn(),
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

  it('keeps the failed list and owner when the session ends, so the same user can retry', async () => {
    const { useAuthStore } = await loadMain();
    const { useUIStore } = await import('@festie/shared/stores/uiStore');
    useAuthStore.setState({ user: user('u1') });
    useUIStore.setState({ failedSync: [{ clientId: 'c1' }] as never });
    useAuthStore.setState({ user: null });
    expect(m.clearOfflineQueue).toHaveBeenCalledTimes(1);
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
});
