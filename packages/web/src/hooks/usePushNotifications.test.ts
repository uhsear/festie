import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { User } from '@festie/shared/types';

const get = vi.fn();
const post = vi.fn().mockResolvedValue(undefined);
const del = vi.fn().mockResolvedValue(undefined);
vi.mock('@festie/shared/services/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/services/api')>()),
  api: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    delete: (...a: unknown[]) => del(...a),
  },
}));

const user: User | null = { id: 'u1', username: 'one' } as User;

const subscribe = vi.fn();
const getSubscription = vi.fn();

function installBrowser() {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      ready: Promise.resolve({ pushManager: { subscribe, getSubscription } }),
      getRegistration: () => Promise.resolve({ pushManager: { subscribe, getSubscription } }),
    },
  });
  (window as unknown as { PushManager: unknown }).PushManager = function PushManager() {};
  (window as unknown as { Notification: unknown }).Notification = {
    permission: 'granted',
    requestPermission: vi.fn(),
  };
}

// The VAPID key is cached at module level, so load a fresh module per test.
async function freshHook(options?: { deferKeyUntilGranted?: boolean }) {
  vi.resetModules();
  const { useAuthStore } = await import('@festie/shared/stores/authStore');
  useAuthStore.setState({ user });
  const mod = await import('./usePushNotifications');
  return renderHook(() => mod.usePushNotifications(options));
}

function setPermission(permission: NotificationPermission) {
  (window.Notification as unknown as { permission: string }).permission = permission;
}

describe('usePushNotifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installBrowser();
  });

  it('reports not-configured when /vapid-key is 404', async () => {
    get.mockRejectedValue(Object.assign(new Error('nf'), { status: 404 }));
    getSubscription.mockResolvedValue(null);
    const { result } = await freshHook();
    await waitFor(() => expect(result.current.unsupportedReason).toBe('not-configured'));
    expect(result.current.isSupported).toBe(false);
  });

  it('reports not-configured when /vapid-key answers with a null key', async () => {
    get.mockResolvedValue({ publicKey: null });
    getSubscription.mockResolvedValue(null);
    const { result } = await freshHook();
    await waitFor(() => expect(result.current.unsupportedReason).toBe('not-configured'));
    expect(result.current.isSupported).toBe(false);
  });

  it('reports a retryable key error, not not-configured, on a 5xx', async () => {
    get.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 503 }));
    getSubscription.mockResolvedValue(null);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = await freshHook();
    expect(result.current.checking).toBe(true);
    await waitFor(() => expect(result.current.keyError).toBe(true));
    expect(result.current.unsupportedReason).toBeNull();
    expect(result.current.checking).toBe(false);
    get.mockResolvedValue({ publicKey: 'BAAA' });
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.isSupported).toBe(true));
    expect(result.current.keyError).toBe(false);
  });

  it('stays checking until the subscription is known', async () => {
    get.mockResolvedValue({ publicKey: 'BAAA' });
    let resolveSub!: (v: unknown) => void;
    getSubscription.mockReturnValue(new Promise((r) => { resolveSub = r; }));
    const { result } = await freshHook();
    await waitFor(() => expect(result.current.isSupported).toBe(true));
    expect(result.current.checking).toBe(true);
    await act(async () => resolveSub({ options: {}, endpoint: 'e' }));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.subscribed).toBe(true);
  });

  it('does not subscribe on auto-register when there is no subscription', async () => {
    get.mockResolvedValue({ publicKey: 'BAAA' });
    getSubscription.mockResolvedValue(null);
    const { result } = await freshHook();
    await waitFor(() => expect(result.current.isSupported).toBe(true));
    await act(async () => {});
    expect(user).not.toBeNull();
    expect(subscribe).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('unregisterToken sends the token in the DELETE body and unsubscribes', async () => {
    get.mockResolvedValue({ publicKey: 'BAAA' });
    const unsubscribe = vi.fn().mockResolvedValue(true);
    const sub = { toJSON: () => ({ endpoint: 'https://push.example/1' }), unsubscribe };
    getSubscription.mockResolvedValue(null);
    const { result } = await freshHook();
    await waitFor(() => expect(result.current.isSupported).toBe(true));
    getSubscription.mockResolvedValue(sub);
    await act(async () => {
      await result.current.unregisterToken();
    });
    expect(del).toHaveBeenCalledWith('/notifications/token', {
      body: { token: JSON.stringify({ endpoint: 'https://push.example/1' }) },
    });
    expect(unsubscribe).toHaveBeenCalled();
  });

  describe('with deferKeyUntilGranted (the app shell)', () => {
    it.each(['default', 'denied'] as const)('makes no /vapid-key request while permission is %s', async (permission) => {
      setPermission(permission);
      const { result } = await freshHook({ deferKeyUntilGranted: true });
      await act(async () => {});
      expect(get).not.toHaveBeenCalled();
      expect(result.current.checking).toBe(false);
      expect(post).not.toHaveBeenCalled();
    });

    it('still refreshes an existing subscription once permission is granted', async () => {
      get.mockResolvedValue({ publicKey: 'BAAA' });
      const sub = { toJSON: () => ({ endpoint: 'https://push.example/1' }), options: {}, endpoint: 'e' };
      getSubscription.mockResolvedValue(sub);
      const { result } = await freshHook({ deferKeyUntilGranted: true });
      await waitFor(() => expect(result.current.subscribed).toBe(true));
      expect(get).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(post).toHaveBeenCalledWith('/notifications/token', expect.objectContaining({ platform: 'web' })));
    });

    it('sends the token once when the shell mounts it again before the first request ends, and again after a failure', async () => {
      get.mockResolvedValue({ publicKey: 'BAAA' });
      getSubscription.mockResolvedValue({ toJSON: () => ({ endpoint: 'https://push.example/1' }), options: {} });
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      let fail!: (err: Error) => void;
      post.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
      const signInPage = await freshHook({ deferKeyUntilGranted: true });
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      signInPage.unmount();
      const { usePushNotifications } = await import('./usePushNotifications');
      const shell = renderHook(() => usePushNotifications({ deferKeyUntilGranted: true }));
      await waitFor(() => expect(shell.result.current.checking).toBe(false));
      await act(async () => {});
      expect(post).toHaveBeenCalledTimes(1);

      await act(async () => fail(new Error('offline')));
      expect(shell.result.current.subscribed).toBe(true);
      shell.unmount();
      renderHook(() => usePushNotifications({ deferKeyUntilGranted: true }));
      await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
      logged.mockRestore();
    });

    it('a screen that lets the user enable notifications still loads the key on mount', async () => {
      setPermission('default');
      get.mockResolvedValue({ publicKey: 'BAAA' });
      getSubscription.mockResolvedValue(null);
      const { result } = await freshHook();
      await waitFor(() => expect(result.current.isSupported).toBe(true));
      expect(get).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the session ends', () => {
    const token = JSON.stringify({ endpoint: 'https://push.example/1' });
    const tokenPosts = () => post.mock.calls.filter(([path]) => path === '/notifications/token');
    const unsubscribe = vi.fn();
    const status = (code: number) => Object.assign(new Error(`HTTP ${code}`), { status: code });

    /** A signed-in browser with alerts on, already registered with the server. */
    async function enrolled() {
      get.mockImplementation((path: string) =>
        path === '/notifications/vapid-key' ? Promise.resolve({ publicKey: 'BAAA' }) : Promise.reject(status(401)),
      );
      const sub = { toJSON: () => ({ endpoint: 'https://push.example/1' }), options: {}, unsubscribe };
      getSubscription.mockResolvedValue(sub);
      unsubscribe.mockImplementation(async () => {
        getSubscription.mockResolvedValue(null);
        return true;
      });
      const { result } = await freshHook();
      await waitFor(() => expect(tokenPosts()).toHaveLength(1));
      const { useAuthStore } = await import('@festie/shared/stores/authStore');
      const { unregisterPushOnSignOut } = await import('./usePushNotifications');
      return { result, auth: useAuthStore, unregisterPushOnSignOut };
    }

    async function signInAs(auth: Awaited<ReturnType<typeof enrolled>>['auth'], id: string) {
      post.mockResolvedValueOnce({ user: { id, username: id } });
      await act(async () => {
        await auth.getState().login({ username: id, password: 'pw' });
      });
      expect(auth.getState().user?.id).toBe(id);
    }

    afterEach(() => {
      vi.useRealTimers();
      post.mockReset().mockResolvedValue(undefined);
      del.mockReset().mockResolvedValue(undefined);
    });

    it.each([
      ['the same user', 'u1'],
      ['another account', 'u2'],
    ])('keeps the subscription when it only runs out, and registers it again when %s signs in on this tab', async (_, id) => {
      const { auth } = await enrolled();
      await act(async () => {
        await auth.getState().checkSession();
      });
      expect(auth.getState().user).toBeNull();
      expect(unsubscribe).not.toHaveBeenCalled();
      expect(del).not.toHaveBeenCalled();

      await signInAs(auth, id);
      await waitFor(() => expect(tokenPosts()).toHaveLength(2));
      expect(tokenPosts()[1]?.[1]).toEqual({ token, platform: 'web' });
    });

    it('keeps the subscription when a sign-in fails after the session ran out', async () => {
      const { auth } = await enrolled();
      await act(async () => {
        await auth.getState().checkSession();
        post.mockRejectedValueOnce(status(401));
        await auth.getState().login({ username: 'u1', password: 'wrong' }).catch(() => {});
      });
      expect(auth.getState().isLoading).toBe(false);
      expect(unsubscribe).not.toHaveBeenCalled();
    });

    it('registers again when another account replaces the user without a sign-out', async () => {
      const { auth } = await enrolled();
      await signInAs(auth, 'u2');
      await waitFor(() => expect(tokenPosts()).toHaveLength(2));
    });

    it('turns alerts off in this browser when the server says another account still holds the token', async () => {
      const { auth, result } = await enrolled();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      await act(async () => {
        await auth.getState().checkSession();
      });
      expect(result.current.subscribed).toBe(true);
      post.mockRejectedValue(status(400));
      await signInAs(auth, 'u2');
      await waitFor(() => expect(result.current.subscribed).toBe(false));
      expect(tokenPosts()).toHaveLength(2);
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      error.mockRestore();
    });

    it.each([
      ['a network error', new TypeError('Failed to fetch')],
      ['a 401', status(401)],
      ['a 429', status(429)],
      ['a 503', status(503)],
    ])('keeps alerts on when registering again fails with %s', async (_, failure) => {
      const { auth, result } = await enrolled();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      await act(async () => {
        await auth.getState().checkSession();
      });
      post.mockRejectedValue(failure);
      await signInAs(auth, 'u1');
      await waitFor(() => expect(error).toHaveBeenCalledWith(failure));
      expect(tokenPosts()).toHaveLength(2);
      expect(unsubscribe).not.toHaveBeenCalled();
      expect(result.current.subscribed).toBe(true);
      error.mockRestore();
    });

    it.each([
      ['this device is removed', async () => (await import('@festie/shared/realtime/revocationHandlers')).applySessionRevoked()],
      [
        'the password is reset',
        async (auth: Awaited<ReturnType<typeof enrolled>>['auth']) =>
          auth.getState().resetPassword({ token: 't', newPassword: 'p', confirmPassword: 'p' }),
      ],
      [
        'a changed email address ends every session',
        async (auth: Awaited<ReturnType<typeof enrolled>>['auth']) => {
          post.mockResolvedValueOnce({ verified: true, email: 'a@b.co', sessionsRevoked: true });
          await auth.getState().verifyEmail('t');
        },
      ],
      [
        'the account is deleted',
        async (auth: Awaited<ReturnType<typeof enrolled>>['auth']) => {
          await auth.getState().deleteAccount('pw');
        },
      ],
    ])('drops the subscription in this browser when %s', async (_, end) => {
      const { auth, result } = await enrolled();
      await act(async () => {
        await end(auth);
      });
      expect(auth.getState().user).toBeNull();
      await waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
      // The session is already gone, so a DELETE would only be refused.
      expect(del).not.toHaveBeenCalledWith('/notifications/token', expect.anything());

      await signInAs(auth, 'u2');
      await waitFor(() => expect(result.current.subscribed).toBe(false));
      expect(tokenPosts()).toHaveLength(1);
    });

    it('on a deliberate sign-out, removes the token while the session is still valid', async () => {
      const { auth, unregisterPushOnSignOut } = await enrolled();
      await act(async () => {
        await unregisterPushOnSignOut();
        await auth.getState().logout();
      });
      expect(del).toHaveBeenCalledExactlyOnceWith('/notifications/token', { body: { token } });
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      const logoutCall = post.mock.calls.findIndex(([path]) => path === '/auth/logout');
      expect(del.mock.invocationCallOrder[0]).toBeLessThan(post.mock.invocationCallOrder[logoutCall]!);
    });

    it('still unsubscribes when the server cannot be reached', async () => {
      const { unregisterPushOnSignOut } = await enrolled();
      del.mockRejectedValue(new TypeError('Failed to fetch'));
      await expect(unregisterPushOnSignOut()).resolves.toBeUndefined();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    });

    it('unsubscribes at once and does not hold the sign-out when the request hangs', async () => {
      const { unregisterPushOnSignOut } = await enrolled();
      del.mockReturnValue(new Promise(() => {}));
      vi.useFakeTimers();
      const done = vi.fn();
      void unregisterPushOnSignOut().then(done);
      await vi.advanceTimersByTimeAsync(0);
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(3000);
      expect(done).toHaveBeenCalled();
    });

    it('does not reject the sign-out when the browser refuses to unsubscribe', async () => {
      const { unregisterPushOnSignOut } = await enrolled();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      unsubscribe.mockRejectedValue(new Error('push service'));
      await expect(unregisterPushOnSignOut()).resolves.toBeUndefined();
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });

    it('does not wait for a service worker that never registered', async () => {
      const { unregisterPushOnSignOut } = await enrolled();
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: { ready: new Promise(() => {}), getRegistration: () => Promise.resolve(undefined) },
      });
      await unregisterPushOnSignOut();
      expect(del).not.toHaveBeenCalled();
    });
  });
});
