import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { configureStorage, configureSecureStorage, type StorageAdapter } from '../platform/storage';
import { clearAuthToken, configureApi, setAuthToken } from '../services/api';
import { isTransientAuthError, useAuthStore } from './authStore';
import { useFestivalDataStore } from './festivalDataStore';
import { useUIStore } from './uiStore';
import type { Festival, Profile, User } from '../types/domain';

// A stored sign-in that the server no longer accepts. Real stores and API client; only fetch is a stand-in.

const user = { id: 'user-1', username: 'alice', name: 'Alice' } as User;
const festival = { id: 'f1', name: 'Moonlit Orchard' } as Festival;
const store = () => useFestivalDataStore.getState();

function memoryStorage(): StorageAdapter {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

const reply = (status: number, data: unknown) =>
  new Response(JSON.stringify({ data, error: status === 200 ? null : { message: 'Please log in', code: 'AUTH_REQUIRED' } }), { status });

/** Set to hold back the festival list answers. */
let listGate: Promise<void> | null = null;
let listRequests = 0;

// As the server does it: festivals are public, everything else needs a session, and this one has ended.
async function serve(url: string): Promise<Response> {
  const path = url.split('/api/v1')[1]!;
  if (path === '/festivals') {
    listRequests += 1;
    await listGate;
    return reply(200, [festival]);
  }
  if (path === '/festivals/f1') return reply(200, { ...festival, stages: [], days: [] });
  return reply(401, null);
}

/** As the phone's Lineup tab does it: an empty list is loaded. */
const loadListWhenEmpty = () =>
  useFestivalDataStore.subscribe((now, prev) => {
    if (now.festivals.length === 0 && prev.festivals.length > 0) void now.loadFestivals();
  });

describe('a stored sign-in that has ended', () => {
  let stopListLoads: () => void;

  beforeEach(() => {
    vi.stubGlobal('fetch', serve);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    listGate = null;
    listRequests = 0;
    configureStorage(memoryStorage());
    configureSecureStorage(memoryStorage());
    configureApi({
      baseUrl: 'https://festie.test/api/v1',
      authMode: 'bearer',
      // As packages/mobile/app/_layout.tsx wires it.
      onUnauthorized: async () => {
        if (!useAuthStore.getState().userToken) return false;
        try {
          await useAuthStore.getState().refreshToken();
          return true;
        } catch (err) {
          if (isTransientAuthError(err)) throw err;
          await useAuthStore.getState().logout();
          return false;
        }
      },
    });
    setAuthToken('dead');
    useUIStore.setState({ offlineMode: false, pendingSync: 0 });
    useAuthStore.setState({ user, userToken: 'dead' });
    useFestivalDataStore.setState({
      festivals: [festival], festivalsLoaded: true, currentFestivalId: 'f1', currentFestival: null, currentProfile: null, sets: [], isLoading: false, error: null, refreshFailed: false,
    });
    stopListLoads = loadListWhenEmpty();
  });

  afterEach(() => {
    stopListLoads();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearAuthToken();
    configureApi({ baseUrl: '/api/v1', authMode: 'cookie', onUnauthorized: async () => false });
  });

  it('loads the festivals again as a guest and shows no error', async () => {
    await expect(store().loadProfiles('f1')).rejects.toMatchObject({ status: 401 });
    await vi.waitFor(() => expect(store().festivals).toEqual([festival]));
    expect(useAuthStore.getState()).toMatchObject({ user: null, userToken: null });
    expect(listRequests).toBe(1);
    expect(store()).toMatchObject({ error: null, isLoading: false, refreshFailed: false });
  });

  it.each<[string, () => Promise<unknown>]>([
    ['profiles', () => store().loadProfiles('f1').catch(() => {})],
    ['festival', () => store().selectFestival('f1')],
  ])('keeps the loading state while the guest list is on its way (%s read)', async (_name, read) => {
    let answerList!: () => void;
    listGate = new Promise((resolve) => (answerList = resolve));
    await read();
    expect(listRequests).toBe(1);
    expect(store()).toMatchObject({ festivals: [], isLoading: true, error: null });
    answerList();
    await vi.waitFor(() => expect(store()).toMatchObject({ festivals: [festival], isLoading: false, error: null }));
  });

  it('shows no error after a pick that found the sign-in ended', async () => {
    useFestivalDataStore.setState({ currentProfile: { id: 'p1', userId: 'user-1', festivalId: 'f1', picks: {}, notes: {}, updatedAt: '' } as Profile });
    await expect(store().savePick({ festivalId: 'f1', setId: 's1', priority: 'must' })).rejects.toMatchObject({ status: 401 });
    expect(store().error).toBeNull();
  });

  // The web keeps the open festival when a session ends: it clears the user and does not reset the stores.
  it('shows no error on the web either', async () => {
    configureApi({
      authMode: 'cookie',
      onUnauthorized: async () => {
        useAuthStore.getState().setUser(null);
        return false;
      },
    });
    await expect(store().loadProfiles('f1')).rejects.toMatchObject({ status: 401 });
    expect(store()).toMatchObject({ festivals: [festival], error: null, isLoading: false, refreshFailed: false });
  });

  it('still reports a 401 while the person is signed in', async () => {
    configureApi({ onUnauthorized: async () => false });
    await expect(store().loadProfiles('f1')).rejects.toMatchObject({ status: 401 });
    expect(store()).toMatchObject({ error: 'Please log in', isLoading: false });
  });
});
