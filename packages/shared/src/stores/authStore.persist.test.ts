import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAuthStore } from './authStore';
import { configureStorage, configureSecureStorage, type StorageAdapter } from '../platform/storage';

vi.mock('../services/api', () => ({
  ApiClientError: class ApiClientError extends Error {},
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));
vi.mock('./resetStores', () => ({ resetAllStores: vi.fn() }));
vi.mock('./festivalDataStore', () => ({ useFestivalDataStore: { getState: () => ({}) } }));

const memory = (): StorageAdapter & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
};

const user = { id: 'user-1', username: 'alice', email: 'alice@test.com' };
const signedIn = { ...user, createdAt: '2026-01-01', updatedAt: '2026-01-01' };
const blob = (state: unknown) => JSON.stringify({ state, version: 0 });

let regular = memory();
let secure = memory();

async function hydrate(state: unknown, raw?: string, secureTokens: Record<string, string> = {}) {
  useAuthStore.setState({ user: null, userToken: null, isAdmin: false, adminToken: null });
  // Resetting triggers an async persist write that clears the secure store; let it finish first.
  await new Promise((r) => setTimeout(r, 20));
  for (const [k, v] of Object.entries(secureTokens)) secure.data.set(`festie-secure-${k}`, v);
  regular.data.set('festie-auth', raw ?? blob(state));
  await useAuthStore.persist.rehydrate();
  const { user: u, userToken, isAdmin, adminToken } = useAuthStore.getState();
  return { user: u, userToken, isAdmin, adminToken };
}

const EMPTY = { user: null, userToken: null, isAdmin: false, adminToken: null };

describe('authStore persisted state', () => {
  beforeEach(() => {
    regular = memory();
    configureStorage(regular);
  });

  describe('cookie mode (no secure store)', () => {
    it('hydrates a valid user and never loads a credential from the blob', async () => {
      const out = await hydrate({ user, isAdmin: true, userToken: 'tok', adminToken: 'adm' });
      expect(out).toEqual({ ...EMPTY, user, isAdmin: true });
    });

    it('remembers whose device data this is once the user is gone', async () => {
      await hydrate({ user: null, isAdmin: false, ownerId: 'user-1' });
      expect(useAuthStore.getState().ownerId).toBe('user-1');
    });

    it('drops the saved user while a sign-out is pending, and keeps the owner', async () => {
      regular.data.set('festie-logout-pending', '1');
      expect(await hydrate({ user, isAdmin: true, ownerId: 'user-1' })).toEqual(EMPTY);
      expect(useAuthStore.getState().ownerId).toBe('user-1');
    });

    it('takes the owner from the saved user on the first launch after the update, and saves it', async () => {
      useAuthStore.setState({ ownerId: null });
      await hydrate({ user, isAdmin: false });
      expect(useAuthStore.getState().ownerId).toBe('user-1');
      await vi.waitFor(() => expect(JSON.parse(regular.data.get('festie-auth')!).state.ownerId).toBe('user-1'));
    });

    it('drops an owner that is not a string', async () => {
      await hydrate({ user: null, isAdmin: false, ownerId: 7 });
      expect(useAuthStore.getState().ownerId).toBeNull();
    });

    describe('once this tab saved that nobody is signed in', () => {
      const saved = () => regular.data.get('festie-auth');
      const otherTab = blob({ user: { ...user, id: 'user-2' }, isAdmin: false, ownerId: 'user-2' });

      beforeEach(async () => {
        await useAuthStore.setState({ user: signedIn });
        await useAuthStore.setState({ user: null });
        expect(JSON.parse(saved()!).state.user).toBeNull();
        regular.data.set('festie-auth', otherTab);
      });

      it('keeps the sign-in of another tab until this tab has a change to save', async () => {
        useAuthStore.getState().setError('x');
        await useAuthStore.setState({ isLoading: true });
        expect(saved()).toBe(otherTab);
        await useAuthStore.setState({ user: signedIn });
        expect(JSON.parse(saved()!).state.user.id).toBe('user-1');
      });

      it('saves a sign-in that is undone in the same tick', () => {
        useAuthStore.setState({ user: signedIn });
        useAuthStore.setState({ user: null });
        expect(JSON.parse(saved()!).state.user).toBeNull();
      });

      it('saves the same state again after a clearStorage, a rehydrate and a failed write', async () => {
        useAuthStore.persist.clearStorage();
        await useAuthStore.setState({ error: null });
        expect(JSON.parse(saved()!).state.user).toBeNull();

        regular.data.set('festie-auth', otherTab);
        await useAuthStore.persist.rehydrate();
        await useAuthStore.setState({ user: null, ownerId: 'user-1' });
        expect(JSON.parse(saved()!).state.user).toBeNull();

        vi.spyOn(regular, 'setItem').mockImplementationOnce(() => {
          throw new Error('QuotaExceededError');
        });
        await expect(Promise.resolve(useAuthStore.setState({ isAdmin: true }))).rejects.toThrow('QuotaExceededError');
        await useAuthStore.setState({ error: null });
        expect(JSON.parse(saved()!).state.isAdmin).toBe(true);
      });
    });
  });

  describe('bearer mode (secure store configured)', () => {
    beforeEach(() => {
      secure = memory();
      configureSecureStorage(secure);
    });

    it('saves a new token when nothing else changed', async () => {
      await useAuthStore.setState({ user: signedIn, userToken: 'old' });
      const before = regular.data.get('festie-auth');
      await useAuthStore.setState({ userToken: 'new' });
      expect(regular.data.get('festie-auth')).toBe(before);
      expect(secure.data.get('festie-secure-userToken')).toBe('new');
    });

    it('hydrates a valid blob and merges secure tokens', async () => {
      const out = await hydrate({ user, isAdmin: true }, undefined, { userToken: 'tok', adminToken: 'adm' });
      expect(out).toEqual({ user, userToken: 'tok', isAdmin: true, adminToken: 'adm' });
    });

    it('keeps a legacy blob token when the secure store is empty', async () => {
      const out = await hydrate({ user, userToken: 'old', isAdmin: false, adminToken: null });
      expect(out).toEqual({ ...EMPTY, user, userToken: 'old' });
    });

    it('hydrates nothing from an empty or missing blob', async () => {
      expect(await hydrate(null, '')).toEqual(EMPTY);
    });

    it.each([
      ['not JSON', 'not json{'],
      ['null state', blob(null)],
      ['array state', blob([])],
      ['string state', blob('x')],
      ['JSON null', 'null'],
    ])('falls back to defaults for %s', async (_n, raw) => {
      expect(await hydrate(null, raw)).toEqual(EMPTY);
    });

    it.each([
      ['user is a string', { user: 'alice' }],
      ['user is an array', { user: [] }],
      ['user lacks id', { user: { username: 'alice' } }],
      ['user lacks username', { user: { id: 'u1' } }],
      ['user id is a number', { user: { id: 1, username: 'alice' } }],
    ])('drops a malformed user: %s', async (_n, state) => {
      expect((await hydrate({ ...state, isAdmin: false })).user).toBeNull();
    });

    it('drops wrongly typed isAdmin and tokens but keeps the valid user', async () => {
      const out = await hydrate({ user, isAdmin: 'yes', userToken: 42, adminToken: {} });
      expect(out).toEqual({ ...EMPTY, user });
    });
  });
});
