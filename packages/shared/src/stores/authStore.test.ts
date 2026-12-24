import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAuthStore, accountDeletionNotice } from './authStore';
import { useUIStore } from './uiStore';
import { api, setAuthToken, clearAuthToken, getAuthToken } from '../services/api';
import { configureSecureStorage } from '../platform/storage';
import type { User } from '../types/domain';
import { AVATAR_COPY } from '../constants/accountSettings';

vi.mock('../services/api', () => ({
  ApiClientError: class ApiClientError extends Error {
    status: number;
    code?: string;
    isNetworkError?: boolean;
    constructor(message: string, status: number, code?: string, _retryAfter?: unknown, isNetworkError?: boolean) {
      super(message);
      this.status = status;
      this.code = code;
      this.isNetworkError = isNetworkError;
    }
  },
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));

vi.mock('./resetStores', () => ({
  resetAllStores: vi.fn(),
  resetAccountStores: vi.fn(),
}));

const mergeGuestPicks = vi.hoisted(() => vi.fn());
vi.mock('./festivalDataStore', () => ({
  useFestivalDataStore: { getState: () => ({ mergeGuestPicks }) },
}));

const mockUser: User = {
  id: 'user-1',
  username: 'alice',
  email: 'alice@test.com',
  name: 'Alice',
  isAdmin: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function resetStore() {
  useAuthStore.setState({
    user: null,
    userToken: null,
    isAdmin: false,
    adminToken: null,
    isLoading: false,
    error: null,
    sessionChecked: false,
    sessionVerified: false,
  });
}

describe('authStore', () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
    mergeGuestPicks.mockResolvedValue(undefined);
  });

  describe('guest pick merge', () => {
    it('runs once after login, register and checkSession', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ user: mockUser, token: 't' });
      await useAuthStore.getState().login({ username: 'alice', password: 'pass' });
      expect(mergeGuestPicks).toHaveBeenCalledTimes(1);

      vi.mocked(api.post).mockResolvedValueOnce({ user: mockUser, token: 't' });
      await useAuthStore
        .getState()
        .register({ username: 'alice', email: 'a@test.com', password: 'pass', confirmPassword: 'pass' } as never);
      expect(mergeGuestPicks).toHaveBeenCalledTimes(2);

      vi.mocked(api.get).mockResolvedValueOnce({ user: mockUser });
      await useAuthStore.getState().checkSession();
      expect(mergeGuestPicks).toHaveBeenCalledTimes(3);
    });

    it('does not run after a failed login', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('Bad credentials'));
      await expect(useAuthStore.getState().login({ username: 'alice', password: 'x' })).rejects.toThrow();
      expect(mergeGuestPicks).not.toHaveBeenCalled();
    });
  });

  describe('initial state', () => {
    it('starts with null user', () => {
      expect(useAuthStore.getState().user).toBeNull();
    });

    it('starts with null userToken', () => {
      expect(useAuthStore.getState().userToken).toBeNull();
    });

    it('starts with isAdmin false', () => {
      expect(useAuthStore.getState().isAdmin).toBe(false);
    });

    it('starts not loading', () => {
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('starts with null error', () => {
      expect(useAuthStore.getState().error).toBeNull();
    });

    it('starts with sessionChecked false', () => {
      expect(useAuthStore.getState().sessionChecked).toBe(false);
    });
  });

  describe('login', () => {
    it('sets user and token on successful login', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({
        user: mockUser,
        token: 'tok-123',
        roles: [],
      });
      await useAuthStore.getState().login({ username: 'alice', password: 'pass' });
      const state = useAuthStore.getState();
      expect(state.user).toEqual({ ...mockUser, isAdmin: false });
      expect(state.userToken).toBe('tok-123');
      expect(state.isLoading).toBe(false);
      expect(setAuthToken).toHaveBeenCalledWith('tok-123');
    });

    it('sets isAdmin true when roles include admin', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({
        user: mockUser,
        token: 'tok-123',
        roles: ['admin'],
      });
      await useAuthStore.getState().login({ username: 'alice', password: 'pass' });
      expect(useAuthStore.getState().isAdmin).toBe(true);
    });

    it('sets isAdmin true when user.isAdmin is true', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({
        user: { ...mockUser, isAdmin: true },
        token: 'tok-123',
      });
      await useAuthStore.getState().login({ username: 'alice', password: 'pass' });
      expect(useAuthStore.getState().isAdmin).toBe(true);
    });

    it('sets error and throws on failure', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('Bad credentials'));
      await expect(useAuthStore.getState().login({ username: 'alice', password: 'wrong' })).rejects.toThrow(
        'Bad credentials',
      );
      expect(useAuthStore.getState().error).toBe('Bad credentials');
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('handles non-Error thrown values', async () => {
      vi.mocked(api.post).mockRejectedValueOnce('string error');
      await expect(useAuthStore.getState().login({ username: 'a', password: 'b' })).rejects.toBe('string error');
      expect(useAuthStore.getState().error).toBe("Couldn't sign in. Try again.");
    });

    it('handles login response without token', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({
        user: mockUser,
        roles: [],
      });
      await useAuthStore.getState().login({ username: 'alice', password: 'pass' });
      const state = useAuthStore.getState();
      expect(state.user).toEqual({ ...mockUser, isAdmin: false });
      expect(state.userToken).toBeNull();
      expect(setAuthToken).not.toHaveBeenCalled();
    });
  });

  describe('register', () => {
    it('sets user on successful register', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({
        user: mockUser,
        token: 'tok-reg',
      });
      await useAuthStore.getState().register({
        username: 'alice',
        password: 'pass',
        confirmPassword: 'pass',
        tosAccepted: true,
        email: 'alice@example.com',
      });
      expect(useAuthStore.getState().user).toEqual(mockUser);
      expect(useAuthStore.getState().userToken).toBe('tok-reg');
      expect(setAuthToken).toHaveBeenCalledWith('tok-reg');
    });

    it('sets error and throws on failure', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('Username taken'));
      await expect(
        useAuthStore.getState().register({
          username: 'alice',
          password: 'p',
          confirmPassword: 'p',
          tosAccepted: true,
          email: 'alice@example.com',
        }),
      ).rejects.toThrow();
      expect(useAuthStore.getState().error).toBe('Username taken');
    });

    it('handles non-Error thrown values', async () => {
      vi.mocked(api.post).mockRejectedValueOnce('string error');
      await expect(
        useAuthStore.getState().register({
          username: 'alice',
          password: 'p',
          confirmPassword: 'p',
          tosAccepted: true,
          email: 'alice@example.com',
        }),
      ).rejects.toBe('string error');
      expect(useAuthStore.getState().error).toBe('Registration failed');
    });

    it('handles register response without token', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({
        user: mockUser,
      });
      await useAuthStore.getState().register({
        username: 'alice',
        password: 'pass',
        confirmPassword: 'pass',
        tosAccepted: true,
        email: 'alice@example.com',
      });
      const state = useAuthStore.getState();
      expect(state.user).toEqual(mockUser);
      expect(state.userToken).toBeNull();
      expect(setAuthToken).not.toHaveBeenCalled();
    });
  });

  describe('provider sign-in', () => {
    const idToken = 'x'.repeat(30);
    it('signed-in sets user and token', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({
        status: 'signed-in',
        user: mockUser,
        token: 'tok',
        roles: ['admin'],
        reactivated: true,
      });
      const res = await useAuthStore.getState().signInWithProvider('google', { idToken });
      expect(res).toEqual({ status: 'signed-in', reactivated: true });
      expect(vi.mocked(api.post).mock.calls[0]![0]).toBe('/auth/oauth/google');
      expect(setAuthToken).toHaveBeenCalledWith('tok');
      expect(useAuthStore.getState().user?.id).toBe('user-1');
      expect(useAuthStore.getState().userToken).toBe('tok');
      expect(useAuthStore.getState().isAdmin).toBe(true);
    });
    it('needs-signup leaves user null', async () => {
      const payload = {
        status: 'needs-signup',
        signupToken: 's'.repeat(30),
        suggestedUsername: 'al',
        email: null,
        name: null,
      };
      vi.mocked(api.post).mockResolvedValueOnce(payload);
      const res = await useAuthStore.getState().signInWithProvider('apple', { idToken });
      expect(res).toEqual(payload);
      expect(useAuthStore.getState().user).toBeNull();
    });
    it('redeemDiscord posts the code and verifier, then sets user and token like a provider sign-in', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ status: 'signed-in', user: mockUser, token: 'tok3', roles: [] });
      const res = await useAuthStore.getState().redeemDiscord('c'.repeat(43), 'v'.repeat(43));
      expect(res).toEqual({ status: 'signed-in', reactivated: false });
      expect(vi.mocked(api.post).mock.calls[0]![0]).toBe('/auth/oauth/discord/redeem');
      expect(vi.mocked(api.post).mock.calls[0]![1]).toEqual({ code: 'c'.repeat(43), app_verifier: 'v'.repeat(43) });
      expect(setAuthToken).toHaveBeenCalledWith('tok3');
      expect(useAuthStore.getState().userToken).toBe('tok3');
    });
    it('redeemDiscord returns needs-signup without a user, and refuses a link or reauth result', async () => {
      const payload = { status: 'needs-signup', signupToken: 's'.repeat(30), suggestedUsername: 'dee', email: null, name: 'Dee' };
      vi.mocked(api.post).mockResolvedValueOnce(payload);
      expect(await useAuthStore.getState().redeemDiscord('c'.repeat(43))).toEqual(payload);
      expect(useAuthStore.getState().user).toBeNull();
      vi.mocked(api.post).mockResolvedValueOnce({ status: 'reauth-ok', reauthUntil: 'x' });
      await expect(useAuthStore.getState().redeemDiscord('c'.repeat(43))).rejects.toThrow('Unexpected Discord sign-in result');
      expect(useAuthStore.getState().user).toBeNull();
    });
    it('completeProviderSignup sets the user', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ user: mockUser, token: 'tok2' });
      await useAuthStore.getState().completeProviderSignup({
        signupToken: 's'.repeat(30),
        username: 'alice',
        dateOfBirth: '1990-01-01',
        tosAccepted: true,
      });
      expect(vi.mocked(api.post).mock.calls[0]![0]).toBe('/auth/oauth/complete');
      expect(useAuthStore.getState().user?.id).toBe('user-1');
      expect(useAuthStore.getState().userToken).toBe('tok2');
    });
    it('rejections rethrow and leave error null', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('nope'));
      await expect(useAuthStore.getState().signInWithProvider('google', { idToken })).rejects.toThrow('nope');
      vi.mocked(api.post).mockRejectedValueOnce(new Error('nope2'));
      await expect(
        useAuthStore.getState().completeProviderSignup({
          signupToken: 's'.repeat(30),
          username: 'a',
          dateOfBirth: '1990-01-01',
          tosAccepted: true,
        }),
      ).rejects.toThrow('nope2');
      expect(useAuthStore.getState().error).toBeNull();
    });
  });

  describe('register emailVerificationSent', () => {
    const req = { username: 'alice', password: 'pass', confirmPassword: 'pass', tosAccepted: true, email: 'alice@example.com' };
    it('returns true when the response says so', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ user: mockUser, emailVerificationSent: true });
      await expect(useAuthStore.getState().register(req)).resolves.toEqual({ emailVerificationSent: true });
    });
    it('returns false when absent', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ user: mockUser });
      await expect(useAuthStore.getState().register(req)).resolves.toEqual({ emailVerificationSent: false });
    });
  });

  describe('resetPassword', () => {
    const req = { token: 't'.repeat(64), newPassword: 'newpassw0rd', confirmPassword: 'newpassw0rd' };
    it('posts the body and logs out a signed-in user', async () => {
      useAuthStore.setState({ user: mockUser });
      vi.mocked(api.post).mockResolvedValue(undefined);
      await useAuthStore.getState().resetPassword(req);
      expect(api.post).toHaveBeenCalledWith('/auth/reset-password', req);
      expect(api.post).toHaveBeenCalledWith('/auth/logout', {});
      expect(useAuthStore.getState().user).toBeNull();
    });
    it('does not log out when no user is set', async () => {
      vi.mocked(api.post).mockResolvedValue(undefined);
      await useAuthStore.getState().resetPassword(req);
      expect(api.post).toHaveBeenCalledTimes(1);
    });
    it('rethrows and leaves error null on rejection', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('nope'));
      await expect(useAuthStore.getState().resetPassword(req)).rejects.toThrow('nope');
      expect(useAuthStore.getState().error).toBeNull();
    });
  });

  describe('resendVerification', () => {
    beforeEach(() => {
      useUIStore.setState({ verificationSent: null });
      useAuthStore.setState({ user: mockUser });
    });
    it('records the address and time of a send, so every control sees it', async () => {
      vi.mocked(api.post).mockResolvedValueOnce(undefined);
      await useAuthStore.getState().resendVerification();
      expect(useUIStore.getState().verificationSent).toEqual({ email: 'alice@test.com', at: expect.any(Number) });
    });
    it('records nothing when the send fails', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('nope'));
      await expect(useAuthStore.getState().resendVerification()).rejects.toThrow('nope');
      expect(useUIStore.getState().verificationSent).toBeNull();
    });
  });

  describe('verifyEmail', () => {
    const token = 'a'.repeat(64);
    it('posts the token and returns the confirmed address', async () => {
      vi.mocked(api.post).mockResolvedValue({ verified: true, email: 'a@b.co', sessionsRevoked: false });
      await expect(useAuthStore.getState().verifyEmail(token)).resolves.toEqual({ email: 'a@b.co', sessionsRevoked: false });
      expect(api.post).toHaveBeenCalledWith('/auth/verify-email', { token });
    });
    it('logs out a signed-in user when the login address moved', async () => {
      useAuthStore.setState({ user: mockUser });
      vi.mocked(api.post).mockResolvedValue({ verified: true, email: 'a@b.co', sessionsRevoked: true });
      await useAuthStore.getState().verifyEmail(token);
      expect(api.post).toHaveBeenCalledWith('/auth/logout', {});
      expect(useAuthStore.getState().user).toBeNull();
    });
    it('rethrows so the page can show the reason', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('expired'));
      await expect(useAuthStore.getState().verifyEmail(token)).rejects.toThrow('expired');
    });
  });

  describe('logout', () => {
    it('clears user state and calls resetAllStores', async () => {
      useAuthStore.setState({
        user: mockUser,
        userToken: 'tok-123',
        isAdmin: true,
      });
      vi.mocked(api.post).mockResolvedValueOnce(undefined);
      await useAuthStore.getState().logout();
      const state = useAuthStore.getState();
      expect(state.user).toBeNull();
      expect(state.userToken).toBeNull();
      expect(state.isAdmin).toBe(false);
      expect(clearAuthToken).toHaveBeenCalled();
    });

    it('still clears local state even if server call fails', async () => {
      useAuthStore.setState({ user: mockUser, userToken: 'tok-123' });
      vi.mocked(api.post).mockRejectedValueOnce(new Error('Server down'));
      await useAuthStore.getState().logout();
      expect(useAuthStore.getState().user).toBeNull();
      expect(clearAuthToken).toHaveBeenCalled();
    });
  });

  describe('a sign-out the server did not get', () => {
    const PENDING_KEY = 'festie-logout-pending';
    const bob = { ...mockUser, id: 'user-2', username: 'bob' };
    const offline = Object.assign(new Error('Failed to fetch'), { status: 0, isNetworkError: true });
    // The httpOnly cookie: a sign-in reply sets it, a sign-out reply clears it.
    let cookie: User | null;
    let sent: string[];
    let onLogout: () => Promise<unknown>;
    let signInReply: () => Promise<unknown>;

    beforeEach(() => {
      localStorage.removeItem(PENDING_KEY);
      cookie = mockUser;
      sent = [];
      onLogout = async () => undefined;
      signInReply = async () => ({ status: 'signed-in', user: bob });
      vi.mocked(api.post).mockImplementation(async (path) => {
        sent.push(path);
        if (path === '/auth/logout') {
          await onLogout();
          cookie = null;
          return undefined;
        }
        const reply = (await signInReply()) as { user?: User };
        if (reply.user) cookie = reply.user;
        return reply;
      });
      vi.mocked(api.get).mockImplementation(async (path) => {
        sent.push(path);
        if (!cookie) throw Object.assign(new Error('auth'), { status: 401 });
        return { user: cookie };
      });
      useAuthStore.setState({ user: mockUser });
    });
    afterEach(() => {
      configureSecureStorage(null as never);
      vi.mocked(api.post).mockReset();
      vi.mocked(api.get).mockReset();
    });

    const failLogoutWith = (err: unknown) => {
      onLogout = () => Promise.reject(err);
    };
    const signedInAs = () => useAuthStore.getState().user?.id ?? null;
    const store = () => useAuthStore.getState();

    it.each([
      ['a network error', offline],
      ['429', Object.assign(new Error('slow down'), { status: 429 })],
      ['503', Object.assign(new Error('down'), { status: 503 })],
    ])('is sent again before the next session check after %s', async (_label, err) => {
      failLogoutWith(err);
      await store().logout();
      onLogout = async () => undefined;
      sent = [];

      expect(await store().checkSession()).toBe(false);
      expect(sent).toEqual(['/auth/logout', '/auth/me']);
      expect(signedInAs()).toBeNull();
      expect(cookie).toBeNull();

      await store().checkSession();
      expect(sent.filter((p) => p === '/auth/logout')).toHaveLength(1);
    });

    it('reports signed out without asking for the user while the server cannot be reached', async () => {
      failLogoutWith(offline);
      await store().logout();
      // Another tab can write the old user back to storage.
      useAuthStore.setState({ user: mockUser, sessionChecked: false });
      sent = [];
      expect(await store().checkSession()).toBe(false);
      expect(sent).toEqual(['/auth/logout']);
      expect(store()).toMatchObject({ user: null, sessionChecked: true, sessionVerified: false });
      expect(localStorage.getItem(PENDING_KEY)).not.toBeNull();
    });

    it('is sent when the browser comes back online', async () => {
      failLogoutWith(offline);
      await store().logout();
      onLogout = async () => undefined;
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(localStorage.getItem(PENDING_KEY)).toBeNull());
      expect(cookie).toBeNull();
    });

    it.each<[string, () => Promise<unknown>]>([
      ['login', () => store().login({ username: 'bob', password: 'p' })],
      ['register', () => store().register({ username: 'bob' } as never)],
      ['signInWithProvider', () => store().signInWithProvider('google', { idToken: 'x' })],
      ['redeemDiscord', () => store().redeemDiscord('c')],
      ['completeProviderSignup', () => store().completeProviderSignup({ username: 'bob' } as never)],
    ])('never ends the session that %s opened, even when the retry failed first', async (_name, signIn) => {
      failLogoutWith(offline);
      await store().logout();
      await signIn();
      onLogout = async () => undefined;

      window.dispatchEvent(new Event('online'));
      expect(await store().checkSession()).toBe(true);
      expect(signedInAs()).toBe('user-2');
      expect(cookie).toEqual(bob);
    });

    it('finishes before a new sign-in that starts while it is in flight', async () => {
      failLogoutWith(offline);
      await store().logout();
      let answer!: () => void;
      onLogout = () => {
        onLogout = async () => undefined;
        return new Promise<void>((resolve) => (answer = resolve));
      };
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(answer).toBeDefined());

      const signIn = store().signInWithProvider('google', { idToken: 'x' });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sent).not.toContain('/auth/oauth/google');
      answer();
      await signIn;

      expect(await store().checkSession()).toBe(true);
      expect(signedInAs()).toBe('user-2');
    });

    it('waits for a sign-in that is in flight, then has nothing to send', async () => {
      failLogoutWith(offline);
      await store().logout();
      let answer!: (reply: unknown) => void;
      signInReply = () => new Promise((resolve) => (answer = resolve));
      const signIn = store().login({ username: 'bob', password: 'p' });
      await vi.waitFor(() => expect(answer).toBeDefined());
      onLogout = async () => undefined;
      sent = [];

      window.dispatchEvent(new Event('online'));
      const check = store().checkSession();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sent).toEqual([]);
      answer({ user: bob });
      await signIn;

      expect(await check).toBe(true);
      expect(sent).toEqual(['/auth/me']);
      expect(cookie).toEqual(bob);
    });

    it('stays pending after a sign-in that failed or still needs a sign-up', async () => {
      failLogoutWith(offline);
      await store().logout();
      signInReply = () => Promise.reject(new Error('nope'));
      await expect(store().login({ username: 'bob', password: 'x' })).rejects.toThrow('nope');
      signInReply = async () => ({ status: 'needs-signup' });
      await store().redeemDiscord('c');
      expect(await store().checkSession()).toBe(false);
      expect(signedInAs()).toBeNull();
      expect(sent).not.toContain('/auth/me');
    });

    it('is not kept when the server says the session is already gone', async () => {
      failLogoutWith(Object.assign(new Error('auth'), { status: 401 }));
      await store().logout();
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    });

    it('is not kept in bearer mode, where the device deletes its own token', async () => {
      configureSecureStorage({ getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
      failLogoutWith(offline);
      await store().logout();
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    });

    it('is sent by one tab only, so a slow second tab cannot end a newer session', async () => {
      // Fake Web Locks: requests run one after another, across module instances.
      let tail: Promise<unknown> = Promise.resolve();
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
          request: (_name: string, run: () => Promise<unknown>) => {
            const turn = tail.then(run);
            tail = turn.catch(() => {});
            return turn;
          },
        },
      });
      const listen = vi.spyOn(window, 'addEventListener');
      try {
        failLogoutWith(offline);
        await store().logout();
        // A fresh module is a second tab: its own store and its own queue over the same localStorage.
        vi.resetModules();
        await import('./authStore');
        const answers: (() => void)[] = [];
        onLogout = () => new Promise<void>((resolve) => answers.push(resolve));
        sent = [];

        window.dispatchEvent(new Event('online'));
        await vi.waitFor(() => expect(answers).not.toHaveLength(0));
        const signIn = store().login({ username: 'bob', password: 'p' });
        answers[0]!();
        await signIn;
        answers[1]?.();
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(cookie).toEqual(bob);
        expect(sent).toEqual(['/auth/logout', '/auth/login']);
      } finally {
        for (const [type, listener] of listen.mock.calls) window.removeEventListener(type, listener);
        listen.mockRestore();
        Reflect.deleteProperty(navigator, 'locks');
      }
    });
  });

  describe('refreshToken', () => {
    it('updates token on success', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ token: 'tok-new' });
      await useAuthStore.getState().refreshToken();
      expect(useAuthStore.getState().userToken).toBe('tok-new');
      expect(setAuthToken).toHaveBeenCalledWith('tok-new');
    });

    it.each([401, 403])('clears auth and throws on %i', async (status) => {
      useAuthStore.setState({ user: mockUser, userToken: 'tok-old' });
      vi.mocked(api.post).mockRejectedValueOnce(Object.assign(new Error('Expired'), { status }));
      await expect(useAuthStore.getState().refreshToken()).rejects.toThrow();
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().userToken).toBeNull();
      expect(clearAuthToken).toHaveBeenCalled();
    });

    it.each([
      ['network error', { isNetworkError: true, status: 0 }],
      ['429', { status: 429 }],
      ['503', { status: 503 }],
    ])('keeps the session and rethrows on %s', async (_label, shape) => {
      useAuthStore.setState({ user: mockUser, userToken: 'tok-old' });
      vi.mocked(api.post).mockRejectedValueOnce(Object.assign(new Error('down'), shape));
      await expect(useAuthStore.getState().refreshToken()).rejects.toThrow();
      expect(useAuthStore.getState().user).toEqual(mockUser);
      expect(useAuthStore.getState().userToken).toBe('tok-old');
      expect(clearAuthToken).not.toHaveBeenCalled();
    });
  });

  describe('setUser', () => {
    it('sets user and derives isAdmin', () => {
      useAuthStore.getState().setUser({ ...mockUser, isAdmin: true });
      expect(useAuthStore.getState().user!.isAdmin).toBe(true);
      expect(useAuthStore.getState().isAdmin).toBe(true);
    });

    it('clears user with null', () => {
      useAuthStore.getState().setUser(mockUser);
      useAuthStore.getState().setUser(null);
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().isAdmin).toBe(false);
    });
  });

  describe('checkSession', () => {
    it('returns true and sets user on valid session', async () => {
      vi.mocked(api.get).mockResolvedValueOnce({
        user: mockUser,
        roles: ['admin'],
      });
      const result = await useAuthStore.getState().checkSession();
      expect(result).toBe(true);
      expect(useAuthStore.getState().user).toEqual({ ...mockUser, isAdmin: true, pendingEmail: null });
      expect(useAuthStore.getState().sessionChecked).toBe(true);
    });

    it('returns false and clears user when no user in response', async () => {
      vi.mocked(api.get).mockResolvedValueOnce({ user: null });
      const result = await useAuthStore.getState().checkSession();
      expect(result).toBe(false);
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().sessionChecked).toBe(true);
    });

    it.each([429, 500, 502, 503])('keeps the session on a transient %i', async (status) => {
      useAuthStore.getState().setUser(mockUser);
      vi.mocked(api.get).mockRejectedValueOnce(Object.assign(new Error('transient'), { status }));
      const result = await useAuthStore.getState().checkSession();
      expect(result).toBe(false);
      expect(useAuthStore.getState().user).toEqual(mockUser);
      expect(useAuthStore.getState().sessionChecked).toBe(true);
    });

    it.each([401, 403])('clears the session on %i', async (status) => {
      useAuthStore.getState().setUser(mockUser);
      vi.mocked(api.get).mockRejectedValueOnce(Object.assign(new Error('auth'), { status }));
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().user).toBeNull();
    });

    it('marks the session verified only once /auth/me confirmed the user', async () => {
      vi.mocked(api.get).mockResolvedValueOnce({ user: mockUser });
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().sessionVerified).toBe(true);
    });

    it.each([429, 503])('does not mark a session verified when /auth/me failed with %i', async (status) => {
      useAuthStore.getState().setUser(mockUser);
      vi.mocked(api.get).mockRejectedValueOnce(Object.assign(new Error('transient'), { status }));
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().sessionVerified).toBe(false);
    });

    it('clears the verified mark when the session is gone', async () => {
      useAuthStore.setState({ user: mockUser, sessionVerified: true });
      vi.mocked(api.get).mockResolvedValueOnce({ user: null });
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().sessionVerified).toBe(false);
    });

    it('does not restore a session whose logout came while /auth/me was out', async () => {
      useAuthStore.setState({ user: mockUser, sessionVerified: true });
      let answer!: (v: unknown) => void;
      vi.mocked(api.get).mockReturnValueOnce(new Promise((r) => (answer = r)));
      const check = useAuthStore.getState().checkSession();
      vi.mocked(api.post).mockResolvedValueOnce(undefined);
      await useAuthStore.getState().logout();
      answer({ user: mockUser });
      expect(await check).toBe(false);
      expect(useAuthStore.getState()).toMatchObject({ user: null, sessionVerified: false });
      expect(mergeGuestPicks).not.toHaveBeenCalled();
    });

    it('does not clear a later session on the failure of a check that predates the logout', async () => {
      useAuthStore.setState({ user: mockUser });
      let fail!: (e: unknown) => void;
      vi.mocked(api.get).mockReturnValueOnce(new Promise((_, r) => (fail = r)));
      const check = useAuthStore.getState().checkSession();
      vi.mocked(api.post).mockResolvedValueOnce(undefined);
      await useAuthStore.getState().logout();
      useAuthStore.setState({ user: mockUser, sessionChecked: false });
      fail(Object.assign(new Error('auth'), { status: 401 }));
      await check;
      expect(useAuthStore.getState()).toMatchObject({ user: mockUser, sessionChecked: false });
    });

    it('counts the session as checked when a logout overtakes the check at launch', async () => {
      useAuthStore.setState({ user: mockUser, sessionChecked: false });
      vi.mocked(api.get).mockImplementationOnce(async () => {
        await useAuthStore.getState().logout();
        throw Object.assign(new Error('auth'), { status: 401 });
      });
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState()).toMatchObject({ user: null, sessionChecked: true });
    });

    it('returns false and sets sessionChecked on error', async () => {
      vi.mocked(api.get).mockRejectedValueOnce(new Error('401'));
      const result = await useAuthStore.getState().checkSession();
      expect(result).toBe(false);
      expect(useAuthStore.getState().sessionChecked).toBe(true);
    });
  });

  describe('forgotPassword', () => {
    it('completes without error on success', async () => {
      vi.mocked(api.post).mockResolvedValueOnce(undefined);
      await useAuthStore.getState().forgotPassword({ email: 'test@test.com' });
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(useAuthStore.getState().error).toBeNull();
    });

    it('sets error on failure', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('Not found'));
      await expect(useAuthStore.getState().forgotPassword({ email: 'bad@test.com' })).rejects.toThrow();
      expect(useAuthStore.getState().error).toBe('Not found');
    });

    it('handles non-Error thrown values', async () => {
      vi.mocked(api.post).mockRejectedValueOnce('string error');
      await expect(useAuthStore.getState().forgotPassword({ email: 'bad@test.com' })).rejects.toBe('string error');
      expect(useAuthStore.getState().error).toBe('Request failed');
    });
  });

  describe('changePassword', () => {
    it('completes without error on success', async () => {
      vi.mocked(api.post).mockResolvedValueOnce(undefined);
      await useAuthStore.getState().changePassword({
        currentPassword: 'old',
        newPassword: 'new',
        confirmPassword: 'new',
      });
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('sets error on failure', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('Wrong password'));
      await expect(
        useAuthStore.getState().changePassword({
          currentPassword: 'wrong',
          newPassword: 'new',
          confirmPassword: 'new',
        }),
      ).rejects.toThrow();
      expect(useAuthStore.getState().error).toBe('Wrong password');
    });

    it('handles non-Error thrown values', async () => {
      vi.mocked(api.post).mockRejectedValueOnce('string error');
      await expect(
        useAuthStore.getState().changePassword({
          currentPassword: 'old',
          newPassword: 'new',
          confirmPassword: 'new',
        }),
      ).rejects.toBe('string error');
      expect(useAuthStore.getState().error).toBe('Change password failed');
    });
  });

  describe('changePassword body and token', () => {
    it('posts exactly the three fields the server schema requires', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ success: true });
      await useAuthStore.getState().changePassword({ currentPassword: 'old', newPassword: 'new', confirmPassword: 'new' });
      const [path, body] = vi.mocked(api.post).mock.calls[0] as [string, Record<string, unknown>];
      expect(path).toBe('/auth/change-password');
      expect(Object.keys(body).sort()).toEqual(['confirmPassword', 'currentPassword', 'newPassword']);
      expect(Object.values(body).every((v) => typeof v === 'string')).toBe(true);
      expect(body.newPassword).toBe(body.confirmPassword);
    });

    it('stores a returned token', async () => {
      useAuthStore.setState({ userToken: 't1' });
      vi.mocked(api.post).mockResolvedValueOnce({ success: true, token: 't2' });
      await useAuthStore.getState().changePassword({ currentPassword: 'o', newPassword: 'n', confirmPassword: 'n' });
      expect(setAuthToken).toHaveBeenCalledWith('t2');
      expect(useAuthStore.getState().userToken).toBe('t2');
    });

    it('keeps the token when none is returned', async () => {
      useAuthStore.setState({ userToken: 't1' });
      vi.mocked(api.post).mockResolvedValueOnce({ success: true });
      await useAuthStore.getState().changePassword({ currentPassword: 'o', newPassword: 'n', confirmPassword: 'n' });
      expect(setAuthToken).not.toHaveBeenCalled();
      expect(useAuthStore.getState().userToken).toBe('t1');
    });
  });

  describe('login reactivation', () => {
    it('returns reactivated true when the server says so', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ user: mockUser, token: 't', reactivated: true });
      await expect(useAuthStore.getState().login({ username: 'alice', password: 'p' })).resolves.toEqual({
        reactivated: true,
      });
    });

    it('returns reactivated false otherwise', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ user: mockUser, token: 't' });
      await expect(useAuthStore.getState().login({ username: 'alice', password: 'p' })).resolves.toEqual({
        reactivated: false,
      });
    });
  });

  describe('checkSession pendingEmail', () => {
    it('puts pendingEmail on the user', async () => {
      vi.mocked(api.get).mockResolvedValueOnce({ user: mockUser, pendingEmail: 'new@test.com' });
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().user?.pendingEmail).toBe('new@test.com');
    });
  });

  describe('checkSession organizations', () => {
    const orgs = [{ id: 'o1', name: 'Venue A', role: 'owner' as const, status: 'active', verified: false }];

    it('keeps the organizations that /auth/me lists, for the account menu link', async () => {
      vi.mocked(api.get).mockResolvedValueOnce({ user: mockUser, organizations: orgs });
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().user?.organizations).toEqual(orgs);
    });

    it('keeps the server flag that says the organizer platform is off, and leaves it unset when /auth/me omits it', async () => {
      vi.mocked(api.get).mockResolvedValueOnce({ user: mockUser, organizations: [], organizerPlatform: false });
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().user?.organizerPlatform).toBe(false);
      vi.mocked(api.get).mockResolvedValueOnce({ user: mockUser });
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().user?.organizerPlatform).toBeUndefined();
    });

    it('drops them once the user has none', async () => {
      vi.mocked(api.get).mockResolvedValueOnce({ user: mockUser, organizations: orgs });
      await useAuthStore.getState().checkSession();
      vi.mocked(api.get).mockResolvedValueOnce({ user: mockUser, organizations: [] });
      await useAuthStore.getState().checkSession();
      expect(useAuthStore.getState().user?.organizations).toBeUndefined();
    });
  });

  describe('deleteAccount', () => {
    it('returns the server deletionDate', async () => {
      vi.mocked(api.delete).mockResolvedValueOnce({ success: true, deletionDate: '2026-11-30T00:00:00.000Z' });
      vi.mocked(api.post).mockResolvedValueOnce({});
      await expect(useAuthStore.getState().deleteAccount('pw')).resolves.toEqual({
        deletionDate: '2026-11-30T00:00:00.000Z',
      });
    });

    it('sends crewHandover only when it is non-empty', async () => {
      vi.mocked(api.delete).mockResolvedValue({ success: true });
      vi.mocked(api.post).mockResolvedValue({});
      const choices = [{ crewId: 'c1', newOwnerId: 'u2' }];
      await useAuthStore.getState().deleteAccount('pw', choices);
      expect(api.delete).toHaveBeenLastCalledWith('/account/', { body: { password: 'pw', crewHandover: choices } });
      await useAuthStore.getState().deleteAccount('pw', []);
      expect(api.delete).toHaveBeenLastCalledWith('/account/', { body: { password: 'pw' } });
      await useAuthStore.getState().deleteAccount('pw');
      expect(api.delete).toHaveBeenLastCalledWith('/account/', { body: { password: 'pw' } });
    });

    it('sends no password for a provider-only delete', async () => {
      vi.mocked(api.delete).mockResolvedValue({ success: true });
      vi.mocked(api.post).mockResolvedValue({});
      await useAuthStore.getState().deleteAccount(undefined);
      expect(api.delete).toHaveBeenLastCalledWith('/account/', { body: {} });
      const choices = [{ crewId: 'c1', newOwnerId: 'u2' }];
      await useAuthStore.getState().deleteAccount(undefined, choices);
      expect(api.delete).toHaveBeenLastCalledWith('/account/', { body: { crewHandover: choices } });
    });
  });

  describe('accountDeletionNotice', () => {
    it('names the year for a valid date', () => {
      const text = accountDeletionNotice('2026-11-30T12:00:00.000Z');
      expect(text).toContain('2026');
      expect(text).toContain('Sign in before then to keep it.');
    });

    it('falls back to 30 days for null or a bad date', () => {
      const expected = 'Your account will be deleted in 30 days. Sign in before then to keep it.';
      expect(accountDeletionNotice(null)).toBe(expected);
      expect(accountDeletionNotice('nope')).toBe(expected);
    });
  });

  describe('uploadAvatar', () => {
    it('uploads avatar and updates user on success', async () => {
      useAuthStore.setState({ user: mockUser });
      const mockBlob = new Blob(['img'], { type: 'image/png' });
      // Raw fetch -> the server envelope { data, error } is NOT auto-unwrapped.
      // The serialized user exposes the new avatar as `avatarUrl`.
      const mockResponse = {
        ok: true,
        json: async () => ({
          data: { user: { ...mockUser, avatarUrl: 'https://cdn.test/avatar.png' } },
          error: null,
        }),
      };
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse as unknown as Response);

      const result = await useAuthStore.getState().uploadAvatar(mockBlob);
      expect(result.user.avatarUrl).toBe('https://cdn.test/avatar.png');
      expect(useAuthStore.getState().user!.avatarUrl).toBe('https://cdn.test/avatar.png');
      expect(useAuthStore.getState().isLoading).toBe(false);

      vi.mocked(globalThis.fetch).mockRestore();
    });

    it('rolls back avatar on upload failure', async () => {
      useAuthStore.setState({ user: { ...mockUser, avatarUrl: 'old-avatar.jpg' } });
      const mockBlob = new Blob(['img'], { type: 'image/png' });
      const mockResponse = {
        ok: false,
        json: async () => ({}),
      };
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse as unknown as Response);

      await expect(useAuthStore.getState().uploadAvatar(mockBlob)).rejects.toThrow(AVATAR_COPY.uploadFailed);
      expect(useAuthStore.getState().user!.avatarUrl).toBe('old-avatar.jpg');
      expect(useAuthStore.getState().error).toBe(AVATAR_COPY.uploadFailed);
      expect(useAuthStore.getState().isLoading).toBe(false);

      vi.mocked(globalThis.fetch).mockRestore();
    });

    it('does not report a non-network fetch failure as offline', async () => {
      const mockBlob = new Blob(['img'], { type: 'image/png' });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Unsupported FormDataPart implementation'));

      await expect(useAuthStore.getState().uploadAvatar(mockBlob)).rejects.toThrow(AVATAR_COPY.uploadFailed);
      expect(useAuthStore.getState().error).toBe(AVATAR_COPY.uploadFailed);

      vi.mocked(globalThis.fetch).mockRestore();
    });

    it('rolls back to undefined avatar when previous avatar was undefined', async () => {
      useAuthStore.setState({ user: { ...mockUser, avatarUrl: undefined } });
      const mockBlob = new Blob(['img'], { type: 'image/png' });
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network error'));

      await expect(useAuthStore.getState().uploadAvatar(mockBlob)).rejects.toThrow('You appear to be offline');
      expect(useAuthStore.getState().user!.avatarUrl).toBeUndefined();
      expect(useAuthStore.getState().error).toBe("You're offline. Check your connection and try again.");

      vi.mocked(globalThis.fetch).mockRestore();
    });

    it('sends the file under the avatar field', async () => {
      useAuthStore.setState({ user: mockUser });
      const mockBlob = new Blob(['img'], { type: 'image/png' });
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { user: { ...mockUser, avatarUrl: 'u' } }, error: null }),
      } as unknown as Response);

      await useAuthStore.getState().uploadAvatar(mockBlob);

      const body = fetchSpy.mock.calls[0]![1]!.body as FormData;
      expect(body.has('avatar')).toBe(true);
      expect(body.has('file')).toBe(false);
      fetchSpy.mockRestore();
    });

    it('rejects with the server message and status on a 400', async () => {
      useAuthStore.setState({ user: mockUser });
      const mockBlob = new Blob(['img'], { type: 'image/png' });
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: 'Avatar must be 5MB or smaller', code: 'INVALID_INPUT' } }),
      } as unknown as Response);

      await expect(useAuthStore.getState().uploadAvatar(mockBlob)).rejects.toMatchObject({
        message: 'Avatar must be 5MB or smaller',
        status: 400,
        code: 'INVALID_INPUT',
      });
      fetchSpy.mockRestore();
    });

    it('rejects an oversize file before any request', async () => {
      useAuthStore.setState({ user: mockUser, error: null });
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      await expect(
        useAuthStore.getState().uploadAvatar({ bytes: async () => new Uint8Array(), name: 'a.png', type: 'image/png', size: 6_000_000 }),
      ).rejects.toThrow(AVATAR_COPY.tooBig);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(useAuthStore.getState().error).toBeNull();
      fetchSpy.mockRestore();
    });

    it('includes Authorization header when bearer token exists', async () => {
      useAuthStore.setState({ user: mockUser });
      vi.mocked(getAuthToken).mockReturnValue('test-bearer-token');

      const mockBlob = new Blob(['img'], { type: 'image/png' });
      const mockResponse = {
        ok: true,
        json: async () => ({ data: { user: { ...mockUser, avatarUrl: 'https://cdn.test/avatar.png' } }, error: null }),
      };
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse as unknown as Response);

      await useAuthStore.getState().uploadAvatar(mockBlob);

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          credentials: 'omit',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-bearer-token',
          }),
        }),
      );

      fetchSpy.mockRestore();
    });

    it('handles upload when user is null', async () => {
      useAuthStore.setState({ user: null });
      const mockBlob = new Blob(['img'], { type: 'image/png' });
      const mockResponse = {
        ok: true,
        json: async () => ({ data: { user: { ...mockUser, avatarUrl: 'https://cdn.test/avatar.png' } }, error: null }),
      };
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse as unknown as Response);

      const result = await useAuthStore.getState().uploadAvatar(mockBlob);
      expect(result.user.avatarUrl).toBe('https://cdn.test/avatar.png');
      // user stays null since there's no user to update
      expect(useAuthStore.getState().user).toBeNull();

      vi.mocked(globalThis.fetch).mockRestore();
    });
  });

  describe('account settings actions', () => {
    it('updatePaymentHandles trims, PUTs the changed fields and merges all three', async () => {
      useAuthStore.setState({ user: mockUser });
      vi.mocked(api.put).mockResolvedValueOnce({
        user: { venmoHandle: 'sam', cashappCashtag: null, paypalHandle: 'sp' },
      });
      const res = await useAuthStore
        .getState()
        .updatePaymentHandles({ venmoHandle: ' sam ', cashappCashtag: '', paypalHandle: 'sp ' });
      expect(api.put).toHaveBeenCalledWith('/account/payment-handles', {
        venmoHandle: 'sam',
        paypalHandle: 'sp',
      });
      expect(res.venmoHandle).toBe('sam');
      expect(useAuthStore.getState().user).toMatchObject({ venmoHandle: 'sam', cashappCashtag: null, paypalHandle: 'sp' });
    });

    it('updatePaymentHandles sends only the handles that changed', async () => {
      useAuthStore.setState({ user: { ...mockUser, venmoHandle: 'old', cashappCashtag: 'jane_doe', paypalHandle: null } });
      vi.mocked(api.put).mockResolvedValueOnce({ user: { venmoHandle: 'new', cashappCashtag: 'jane_doe', paypalHandle: null } });
      await useAuthStore
        .getState()
        .updatePaymentHandles({ venmoHandle: 'new', cashappCashtag: 'jane_doe', paypalHandle: '' });
      expect(api.put).toHaveBeenCalledWith('/account/payment-handles', { venmoHandle: 'new' });
    });

    it('setPublicSchedule PUTs and sets the flag', async () => {
      useAuthStore.setState({ user: mockUser });
      vi.mocked(api.put).mockResolvedValueOnce({ user: { publicSchedule: true } });
      await useAuthStore.getState().setPublicSchedule(true);
      expect(api.put).toHaveBeenCalledWith('/account/public-schedule', { publicSchedule: true });
      expect(useAuthStore.getState().user!.publicSchedule).toBe(true);
    });

    it('changeEmail returns the server message', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ message: 'Check your inbox' });
      await expect(useAuthStore.getState().changeEmail('new@test.com', 'pw')).resolves.toBe('Check your inbox');
      expect(api.post).toHaveBeenCalledWith('/account/email', { email: 'new@test.com', password: 'pw' });
    });

    it('a rejected call leaves isLoading false and error null', async () => {
      useAuthStore.setState({ user: mockUser, isLoading: false, error: null });
      const boom = new Error('nope');
      vi.mocked(api.put).mockRejectedValueOnce(boom);
      vi.mocked(api.post).mockRejectedValueOnce(boom);
      await expect(useAuthStore.getState().setPublicSchedule(true)).rejects.toBe(boom);
      await expect(useAuthStore.getState().changeEmail('a@b.co', 'pw')).rejects.toBe(boom);
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(useAuthStore.getState().error).toBeNull();
    });
  });

  describe('removeAvatar', () => {
    it('clears avatar from user on success', async () => {
      useAuthStore.setState({ user: { ...mockUser, avatarUrl: 'old.jpg' } });
      vi.mocked(api.delete).mockResolvedValueOnce(undefined);
      await useAuthStore.getState().removeAvatar();
      expect(useAuthStore.getState().user!.avatarUrl).toBeUndefined();
    });

    it('sets error on failure', async () => {
      useAuthStore.setState({ user: mockUser });
      vi.mocked(api.delete).mockRejectedValueOnce(new Error('Failed'));
      await expect(useAuthStore.getState().removeAvatar()).rejects.toThrow();
      expect(useAuthStore.getState().error).toBe('Failed');
    });

    it('handles non-Error thrown values', async () => {
      useAuthStore.setState({ user: mockUser });
      vi.mocked(api.delete).mockRejectedValueOnce('string error');
      await expect(useAuthStore.getState().removeAvatar()).rejects.toBe('string error');
      expect(useAuthStore.getState().error).toBe('Remove avatar failed');
    });

    it('handles remove when user is null', async () => {
      useAuthStore.setState({ user: null });
      vi.mocked(api.delete).mockResolvedValueOnce(undefined);
      await useAuthStore.getState().removeAvatar();
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().isLoading).toBe(false);
    });
  });

  describe('setError', () => {
    it('sets error string', () => {
      useAuthStore.getState().setError('Something went wrong');
      expect(useAuthStore.getState().error).toBe('Something went wrong');
    });

    it('clears error with null', () => {
      useAuthStore.getState().setError('err');
      useAuthStore.getState().setError(null);
      expect(useAuthStore.getState().error).toBeNull();
    });
  });

  describe('requestEmailChange', () => {
    it('posts the trimmed email and returns the server message', async () => {
      vi.mocked(api.post).mockResolvedValueOnce({ message: 'Sent' });
      const msg = await useAuthStore.getState().requestEmailChange(' a@b.co ', 'x');
      expect(api.post).toHaveBeenCalledWith('/account/email', { email: 'a@b.co', password: 'x' });
      expect(msg).toBe('Sent');
    });

    it('rethrows and leaves error and user unchanged', async () => {
      useAuthStore.setState({ user: mockUser });
      vi.mocked(api.post).mockRejectedValueOnce(new Error('nope'));
      await expect(useAuthStore.getState().requestEmailChange('a@b.co', 'x')).rejects.toThrow('nope');
      expect(useAuthStore.getState().error).toBeNull();
      expect(useAuthStore.getState().user).toEqual(mockUser);
    });
  });
});
