import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { configureStorage, configureSecureStorage, type StorageAdapter } from '../platform/storage';
import { api, clearAuthToken, configureApi, getAuthToken, setAuthToken } from '../services/api';
import { discardQueued, enqueueMutation } from '../services/offlineQueue';
import { isTransientAuthError, renewAgingSession, useAuthStore } from './authStore';
import { useUIStore } from './uiStore';
import type { User } from '../types/domain';

const DAY = 86_400_000;
const user = { id: 'user-1', username: 'alice', name: 'Alice' } as User;

function memoryStorage(): StorageAdapter {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

// As the server does it: the old session ends before the answer to its renewal leaves.
const server = {
  token: 'old' as string | null,
  startedAt: 0,
  calls: [] as string[],
  /** Runs once the server renewed the session, while its answer is still on the way. */
  beforeAnswer: async (): Promise<void> => {},
  reachable: true,
  /** Runs while the list of sessions is on the way. */
  whileListing: async (): Promise<unknown> => undefined,
};

const reply = (status: number, data: unknown) =>
  new Response(JSON.stringify({ data, error: status === 200 ? null : { message: 'Unauthorized' } }), { status });

async function serve(url: string, init: RequestInit): Promise<Response> {
  const path = url.split('/api/v1')[1]!;
  const token = (init.headers as Record<string, string>).Authorization?.replace('Bearer ', '');
  server.calls.push(`${path} ${token}`);
  if (path === '/auth/refresh' && !server.reachable) throw new TypeError('Network request failed');
  const live = token !== undefined && token === server.token;
  if (path === '/auth/logout') {
    if (live) server.token = null;
    return reply(200, { success: true });
  }
  if (!live) return reply(401, null);
  if (path === '/auth/refresh') {
    server.token = 'new';
    server.startedAt = Date.now();
    await server.beforeAnswer();
    return reply(200, { user, token: 'new' });
  }
  if (path === '/auth/sessions') {
    await server.whileListing();
    const other = { createdAt: new Date(0).toISOString(), lastAccess: new Date().toISOString(), current: false };
    return reply(200, [
      other,
      { createdAt: new Date(server.startedAt).toISOString(), lastAccess: new Date().toISOString(), current: true },
    ]);
  }
  return reply(200, { user, roles: [] });
}

const renewals = () => server.calls.filter((c) => c.startsWith('/auth/refresh'));
const signedIn = () => [useAuthStore.getState().user?.id, useAuthStore.getState().userToken, getAuthToken()];

describe('renewAgingSession', () => {
  const signedOut = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 31) });
    vi.stubGlobal('fetch', serve);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    configureStorage(memoryStorage());
    configureSecureStorage(memoryStorage());
    Object.assign(server, { token: 'old', startedAt: Date.now() - 16 * DAY, calls: [], reachable: true, beforeAnswer: async () => {}, whileListing: async () => {} });
    signedOut.mockClear();
    // As packages/mobile/app/_layout.tsx wires it.
    configureApi({
      baseUrl: 'https://festie.test/api/v1',
      authMode: 'bearer',
      onUnauthorized: async () => {
        try {
          await useAuthStore.getState().refreshToken();
          return true;
        } catch (err) {
          if (isTransientAuthError(err)) throw err;
          await useAuthStore.getState().logout();
          signedOut();
          return false;
        }
      },
    });
    setAuthToken('old');
    useAuthStore.setState({ user, userToken: 'old' });
    useUIStore.setState({ pendingSync: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearAuthToken();
  });

  it('renews a session past half its life, and looks again only a day later', async () => {
    await renewAgingSession();
    expect(signedIn()).toEqual(['user-1', 'new', 'new']);
    expect(server.calls).toEqual(['/auth/sessions old', '/auth/refresh old']);

    vi.setSystemTime(Date.now() + DAY - 1);
    await renewAgingSession();
    expect(server.calls).toHaveLength(2);
    vi.setSystemTime(Date.now() + 1);
    await renewAgingSession();
    expect(server.calls.slice(2)).toEqual(['/auth/sessions new']);
  });

  it('leaves a younger session alone', async () => {
    server.startedAt = Date.now() - 14 * DAY;
    await renewAgingSession();
    expect(renewals()).toEqual([]);
    expect(signedIn()).toEqual(['user-1', 'old', 'old']);
  });

  it('asks nothing for a guest', async () => {
    useAuthStore.setState({ user: null, userToken: null });
    await renewAgingSession();
    expect(server.calls).toEqual([]);
  });

  it('waits until unsent changes are sent, because a lost answer would drop them', async () => {
    useUIStore.setState({ pendingSync: 1 });
    await renewAgingSession();
    expect(server.calls).toEqual([]);
    useUIStore.setState({ pendingSync: 0 });
    await renewAgingSession();
    expect(renewals()).toHaveLength(1);
  });

  const queueWrite = () => enqueueMutation({ clientId: 'w1', url: '/festivals/f1/picks', method: 'PUT', body: {} });

  it.each<[string, () => Promise<void>]>([
    ['saved by an earlier run and not counted yet', async () => {
      await queueWrite();
      useUIStore.setState({ pendingSync: 0 });
    }],
    ['queued while the age of the session is on the way', async () => {
      server.whileListing = queueWrite;
    }],
  ])('waits for a change %s, and looks again as soon as it is sent', async (_label, arrange) => {
    await arrange();
    await renewAgingSession();
    expect(renewals()).toEqual([]);

    server.whileListing = async () => {};
    expect(await discardQueued(() => true)).toEqual(['w1']);
    await renewAgingSession();
    expect(renewals()).toHaveLength(1);
  });

  it.each<[string, () => Promise<unknown>, unknown]>([
    ['a request', () => api.get('/festivals/f1/picks'), { user, roles: [] }],
    ['the session check', () => useAuthStore.getState().checkSession(), true],
    ['the socket the server refused', () => useAuthStore.getState().refreshToken(), undefined],
  ])('keeps the session when %s uses the old token while the answer is on the way', async (_label, ask, result) => {
    let asked: Promise<unknown> | undefined;
    server.beforeAnswer = async () => {
      asked = ask();
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    await renewAgingSession();
    expect(await asked).toEqual(result);
    expect(renewals()).toEqual(['/auth/refresh old']);
    expect(signedOut).not.toHaveBeenCalled();
    expect(signedIn()).toEqual(['user-1', 'new', 'new']);
  });

  it('keeps the session when the renewal does not reach the server, and tries again the next day', async () => {
    server.reachable = false;
    await renewAgingSession();
    expect(signedOut).not.toHaveBeenCalled();
    expect(signedIn()).toEqual(['user-1', 'old', 'old']);
    expect(await api.get('/festivals/f1/picks')).toBeTruthy();

    server.reachable = true;
    await renewAgingSession();
    expect(renewals()).toHaveLength(1);
    vi.setSystemTime(Date.now() + DAY);
    await renewAgingSession();
    expect(signedIn()).toEqual(['user-1', 'new', 'new']);
  });

  it('ends the renewed session when the person signs out before the answer', async () => {
    let logout: Promise<void> | undefined;
    server.beforeAnswer = async () => {
      logout = useAuthStore.getState().logout();
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    await renewAgingSession();
    await logout;
    expect(server.token).toBeNull();
    expect(signedIn()).toEqual([undefined, null, null]);
  });
});
