import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAuthStore } from './authStore';
import { api, clearAuthToken, getAuthToken } from '../services/api';
import { configureSecureStorage, type StorageAdapter } from '../platform/storage';

vi.mock('../services/api', () => ({
  ApiClientError: class ApiClientError extends Error {},
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));
vi.mock('./resetStores', () => ({ resetAllStores: vi.fn() }));
vi.mock('./festivalDataStore', () => ({
  useFestivalDataStore: { getState: () => ({ mergeGuestPicks: () => Promise.resolve() }) },
}));

const secure: StorageAdapter = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
const user = { id: 'user-1', username: 'alice', email: 'alice@test.com' } as never;

function reset(state: Partial<ReturnType<typeof useAuthStore.getState>> = {}) {
  useAuthStore.setState({ user: null, userToken: null, isAdmin: false, adminToken: null, sessionChecked: false, ...state });
}

describe('checkSession without a bearer credential', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthToken).mockReturnValue(null);
  });

  describe('bearer mode', () => {
    beforeEach(() => configureSecureStorage(secure));

    it('skips /auth/me for a guest and lands in the 401 state', async () => {
      reset();
      expect(await useAuthStore.getState().checkSession()).toBe(false);
      expect(api.get).not.toHaveBeenCalled();
      expect(clearAuthToken).toHaveBeenCalledTimes(1);
      const s = useAuthStore.getState();
      expect([s.user, s.userToken, s.isAdmin, s.sessionChecked]).toEqual([null, null, false, true]);
    });

    it('still asks the server when a user was persisted', async () => {
      reset({ user });
      vi.mocked(api.get).mockResolvedValueOnce({ user });
      expect(await useAuthStore.getState().checkSession()).toBe(true);
      expect(api.get).toHaveBeenCalledWith('/auth/me');
    });

    it('still asks the server when only a token is held', async () => {
      reset({ userToken: 'tok' });
      vi.mocked(api.get).mockResolvedValueOnce({ user: null });
      await useAuthStore.getState().checkSession();
      expect(api.get).toHaveBeenCalledTimes(1);
    });

    it('still asks the server when only the in-memory bearer token is set', async () => {
      reset();
      vi.mocked(getAuthToken).mockReturnValue('tok');
      vi.mocked(api.get).mockResolvedValueOnce({ user: null });
      await useAuthStore.getState().checkSession();
      expect(api.get).toHaveBeenCalledTimes(1);
    });
  });

  describe('cookie mode', () => {
    beforeEach(() => configureSecureStorage(null as never));

    it('still asks the server, because an httpOnly cookie is invisible', async () => {
      reset();
      vi.mocked(api.get).mockRejectedValueOnce(Object.assign(new Error('auth'), { status: 401 }));
      await useAuthStore.getState().checkSession();
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(useAuthStore.getState().sessionChecked).toBe(true);
    });
  });
});
