import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useNotificationPrefsStore } from '@festie/shared/stores/notificationPrefsStore';

import {
  relinkPushToken,
  reportLocalRemindersFestival,
  reregisterRotatedToken,
  resetRemindersOnForcedSignOut,
  unregisterPushOnSignOut,
  useMobilePush,
  usePushTokenRotation,
} from './useMobilePush';

const h = vi.hoisted(() => ({
  store: new Map<string, string>(),
  post: vi.fn(),
  del: vi.fn(),
  deviceToken: vi.fn(),
  permission: 'granted',
  capture: vi.fn(),
  cancelAll: vi.fn(),
  auth: { sessionChecked: true, userToken: 'session-1' as string | null, user: { id: 'user-1' } },
  appState: new Set<(s: string) => void>(),
  slots: [] as any[],
  cursor: 0,
}));
// No React renderer in this node harness: state, refs and effects live in slots that last between renders,
// and an effect runs again (after its cleanup) only when its deps change.
vi.mock('react', async (importActual) => {
  const slot = (init: () => any) => (h.slots[h.cursor++] ??= init());
  return {
    ...(await importActual<typeof import('react')>()),
    useCallback: (fn: unknown) => fn,
    useRef: (current: unknown) => slot(() => ({ current })),
    useState: (value: unknown) => {
      const s = slot(() => ({ value }));
      return [s.value, (next: unknown) => void (s.value = next)];
    },
    useEffect: (fn: () => void | (() => void), deps: unknown[]) => {
      const s = slot(() => ({}));
      if (s.deps?.every((d: unknown, i: number) => d === deps[i])) return;
      s.cleanup?.();
      s.deps = deps;
      s.cleanup = fn();
    },
  };
});
vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_: string, fn: (s: string) => void) => {
      h.appState.add(fn);
      return { remove: () => h.appState.delete(fn) };
    },
  },
  Platform: { OS: 'ios' },
}));
vi.mock('expo-device', () => ({ deviceName: 'Pixel' }));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: vi.fn(),
  addPushTokenListener: () => ({ remove: () => {} }),
  getPermissionsAsync: async () => ({ status: h.permission, canAskAgain: true }),
  getDevicePushTokenAsync: h.deviceToken,
  cancelAllScheduledNotificationsAsync: h.cancelAll,
}));
vi.mock('@sentry/react-native', () => ({ captureException: h.capture }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => h.store.get(k) ?? null,
    setItem: async (k: string, v: string) => void h.store.set(k, v),
    removeItem: async (k: string) => void h.store.delete(k),
    removeMany: async (ks: string[]) => ks.forEach((k) => h.store.delete(k)),
  },
}));
vi.mock('@festie/shared/services', () => ({
  api: { post: h.post, delete: h.del },
  isApiClientError: (e: unknown) => typeof (e as { status?: number })?.status === 'number',
  mapErrorToUserMessage: () => '',
}));
vi.mock('@festie/shared/stores/authStore', async (importActual) => ({
  ...(await importActual<typeof import('@festie/shared/stores/authStore')>()),
  useAuthStore: Object.assign((select: (s: typeof h.auth) => unknown) => select(h.auth), { getState: () => h.auth }),
}));

const SAVED = 'festie-push-token';
const FESTIVAL = 'festie-push-local-festival';
const failure = (props: object) => Object.assign(new Error('failed'), props);

function render<T>(hook: () => T): T {
  h.cursor = 0;
  return hook();
}
function unmount(): void {
  h.slots.forEach((s) => s.cleanup?.());
  h.slots = [];
}
const foreground = () => h.appState.forEach((fn) => fn('active'));
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  h.store.clear();
  h.post.mockReset().mockResolvedValue(undefined);
  h.del.mockReset().mockResolvedValue(undefined);
  h.deviceToken.mockReset().mockResolvedValue({ data: 'token-1' });
  h.capture.mockReset();
  h.permission = 'granted';
  h.auth = { sessionChecked: true, userToken: 'session-1', user: { id: 'user-1' } };
});

describe('relinkPushToken', () => {
  it('registers an unchanged token again, tied to the session', async () => {
    h.store.set(SAVED, 'token-1');
    await relinkPushToken();
    expect(h.post).toHaveBeenCalledWith(
      '/notifications/token',
      expect.objectContaining({ token: 'token-1', linkSession: true }),
    );
  });

  it('does nothing when notifications are off on this phone', async () => {
    await relinkPushToken();
    h.store.set(SAVED, 'token-1');
    h.permission = 'denied';
    await relinkPushToken();
    expect(h.post).not.toHaveBeenCalled();
  });

  it('turns the switch off when another account holds the token, and keeps it on a network error', async () => {
    h.store.set(SAVED, 'token-1');
    h.post.mockRejectedValueOnce(Object.assign(new Error('offline'), { isNetworkError: true }));
    await relinkPushToken();
    expect(h.store.get(SAVED)).toBe('token-1');
    h.post.mockRejectedValueOnce(Object.assign(new Error('taken'), { status: 400 }));
    await relinkPushToken();
    expect(h.store.has(SAVED)).toBe(false);
    expect(h.capture).not.toHaveBeenCalled();
  });

  it('never lands after a newer reminder report with the older festival', async () => {
    h.store.set(SAVED, 'token-1');
    h.store.set(FESTIVAL, 'fest-old');
    const landed: unknown[] = [];
    let release = () => {};
    h.post.mockImplementationOnce(async (_path, body) => {
      await new Promise<void>((resolve) => (release = resolve));
      landed.push(body.localRemindersFestivalId);
    });
    h.post.mockImplementation(async (_path, body) => void landed.push(body.localRemindersFestivalId));

    const relink = relinkPushToken();
    await vi.waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    const report = reportLocalRemindersFestival('fest-new');
    const nextRelink = relinkPushToken();
    // Time for an unordered report to overtake the relink that is still out.
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    await Promise.all([relink, report, nextRelink]);
    expect(landed).toEqual(['fest-old', 'fest-new', 'fest-new']);
  });

  it('sends nothing when the phone signs out while the relink waits its turn', async () => {
    h.store.set(SAVED, 'token-1');
    let release = () => {};
    h.post.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
    const report = reportLocalRemindersFestival('fest-1');
    await vi.waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    const relink = relinkPushToken();
    await vi.waitFor(() => expect(h.deviceToken).toHaveBeenCalledTimes(1));
    h.store.delete(SAVED);
    release();
    await Promise.all([report, relink]);
    expect(h.post).toHaveBeenCalledTimes(1);
  });
});

describe('a session that ran out', () => {
  it('keeps the token quiet while signed out, and the next sign-in ties the phone to that account', async () => {
    h.store.set(SAVED, 'token-1');
    h.store.set(FESTIVAL, 'fest-1');
    h.auth.userToken = null;
    await resetRemindersOnForcedSignOut();
    expect(h.cancelAll).toHaveBeenCalled();
    expect(h.store.has(FESTIVAL)).toBe(false);

    await reregisterRotatedToken('token-2');
    await reportLocalRemindersFestival('fest-1');
    expect(h.post).not.toHaveBeenCalled();

    h.auth.userToken = 'session-2';
    expect(await relinkPushToken()).toBe(true);
    expect(h.post).toHaveBeenCalledWith('/notifications/token', expect.objectContaining({ token: 'token-1', linkSession: true }));
  });
});

describe('unregisterPushOnSignOut', () => {
  it('forgets the token on a sign-out, also offline or after the account is deleted', async () => {
    h.store.set(SAVED, 'token-1');
    h.del.mockRejectedValueOnce(Object.assign(new Error('offline'), { isNetworkError: true }));
    await unregisterPushOnSignOut();
    expect(h.store.has(SAVED)).toBe(false);

    h.store.set(SAVED, 'token-1');
    h.auth.userToken = null;
    await unregisterPushOnSignOut();
    expect(h.store.has(SAVED)).toBe(false);
  });

  it('keeps the token when the session had already run out, so the next sign-in takes the phone over', async () => {
    h.store.set(SAVED, 'token-1');
    h.store.set(FESTIVAL, 'fest-1');
    h.del.mockImplementationOnce(async () => {
      h.auth.userToken = null;
      throw failure({ status: 401 });
    });
    await unregisterPushOnSignOut();
    expect(h.store.has(SAVED)).toBe(true);
    expect(h.store.has(FESTIVAL)).toBe(false);
  });
});

describe('usePushTokenRotation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.store.set(SAVED, 'token-1');
  });
  afterEach(() => {
    unmount();
    vi.useRealTimers();
  });

  it('relinks once per session, and not before the session is checked', async () => {
    h.auth.sessionChecked = false;
    render(usePushTokenRotation);
    await flush();
    expect(h.post).not.toHaveBeenCalled();

    h.auth.sessionChecked = true;
    render(usePushTokenRotation);
    await flush();
    render(usePushTokenRotation);
    foreground();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(h.post).toHaveBeenCalledTimes(1);

    h.auth.userToken = 'session-2';
    render(usePushTokenRotation);
    await flush();
    expect(h.post).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['network error', { isNetworkError: true }],
    ['429', { status: 429 }],
    ['5xx', { status: 503 }],
  ])('after a %s it tries again each minute, with one timer, until it succeeds', async (_name, props) => {
    h.post.mockRejectedValueOnce(failure(props)).mockRejectedValueOnce(failure(props));
    render(usePushTokenRotation);
    await flush();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(h.post).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.post).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(h.post).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tries again on foreground without a second timer or an overlapping try', async () => {
    h.post.mockRejectedValue(failure({ isNetworkError: true }));
    render(usePushTokenRotation);
    foreground();
    await flush();
    expect(h.post).toHaveBeenCalledTimes(1);
    foreground();
    foreground();
    await flush();
    expect(h.post).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('tries again when the device token was not available, and reports that once', async () => {
    h.deviceToken.mockRejectedValueOnce(new Error('SERVICE_NOT_AVAILABLE')).mockRejectedValueOnce(new Error('SERVICE_NOT_AVAILABLE'));
    render(usePushTokenRotation);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(h.post).toHaveBeenCalledTimes(1);
    expect(h.capture).toHaveBeenCalledTimes(1);
  });

  it('does not try again after a 400', async () => {
    h.post.mockRejectedValue(failure({ status: 400 }));
    render(usePushTokenRotation);
    await flush();
    // Even with a token saved again, only a new session or the switch registers it.
    h.store.set(SAVED, 'token-1');
    foreground();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(h.post).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['sign-out', () => { h.auth.userToken = null; render(usePushTokenRotation); }],
    ['unmount', unmount],
  ])('stops at %s, also while a try is out', async (_name, stop) => {
    for (const whileOut of [false, true]) {
      h.auth.userToken = 'session-1';
      h.post.mockReset().mockRejectedValue(failure({ isNetworkError: true }));
      render(usePushTokenRotation);
      if (!whileOut) await flush();
      stop();
      await flush();
      const sent = h.post.mock.calls.length;
      foreground();
      await vi.advanceTimersByTimeAsync(300_000);
      expect(h.post).toHaveBeenCalledTimes(sent);
      expect(vi.getTimerCount()).toBe(0);
      unmount();
    }
  });
});

describe('useMobilePush', () => {
  afterEach(unmount);

  it('turns an open switch off when a relink drops the token', async () => {
    h.store.set(SAVED, 'token-1');
    render(useMobilePush);
    await vi.waitFor(() => expect(render(useMobilePush).registered).toBe(true));
    h.post.mockRejectedValueOnce(failure({ status: 400 }));
    await relinkPushToken();
    await vi.waitFor(() => expect(render(useMobilePush).registered).toBe(false));
  });
});

describe('a reminder report after another device changed the profile', () => {
  const loaded = (updatedAt: string) =>
    useFestivalDataStore.setState({ currentProfile: { id: 'p1', userId: 'user-1', festivalId: 'fest-1', picks: {}, notes: {}, updatedAt } });

  beforeEach(async () => {
    await resetRemindersOnForcedSignOut();
    h.store.set(SAVED, 'token-1');
    loaded('v1');
    await reportLocalRemindersFestival('fest-1', 500);
    h.post.mockClear();
  });
  afterEach(() => useFestivalDataStore.setState({ currentProfile: null }));

  it('goes out once per reloaded version, although the festival and cutoff are unchanged', async () => {
    await reportLocalRemindersFestival('fest-1', 500);
    expect(h.post).not.toHaveBeenCalled();
    loaded('v2');
    await reportLocalRemindersFestival('fest-1', 500);
    await reportLocalRemindersFestival('fest-1', 500);
    expect(h.post).toHaveBeenCalledExactlyOnceWith(
      '/notifications/token',
      expect.objectContaining({ localRemindersFestivalId: 'fest-1', localRemindersCoversUntil: 500 }),
    );
  });

  it('is tried again after a failed send', async () => {
    loaded('v2');
    h.post.mockRejectedValueOnce(failure({ isNetworkError: true }));
    await reportLocalRemindersFestival('fest-1', 500);
    await reportLocalRemindersFestival('fest-1', 500);
    expect(h.post).toHaveBeenCalledTimes(2);
  });

  it('is not repeated while the phone covers nothing', async () => {
    await reportLocalRemindersFestival(null);
    loaded('v2');
    await reportLocalRemindersFestival(null);
    expect(h.post).toHaveBeenCalledTimes(1);
  });
});

describe('turning notifications on with reminders already on the phone', () => {
  const COVERS = 'festie-push-local-covers-until';
  const register = () => render(useMobilePush).register();
  const signIn = (id: string) => (h.auth = { sessionChecked: true, userToken: `session-${id}`, user: { id } });
  const covered = (localRemindersFestivalId: string | null, localRemindersCoversUntil: number | null = null) =>
    expect.objectContaining({ token: 'token-1', localRemindersFestivalId, localRemindersCoversUntil });

  beforeEach(() => resetRemindersOnForcedSignOut());
  afterEach(unmount);

  it('reports them in the same request, and the next reconcile sends nothing', async () => {
    await reportLocalRemindersFestival('fest-1', 500);
    expect(h.post).not.toHaveBeenCalled();
    await register();
    expect(h.post).toHaveBeenCalledExactlyOnceWith('/notifications/token', covered('fest-1', 500));
    await reportLocalRemindersFestival('fest-1', 500);
    expect(h.post).toHaveBeenCalledTimes(1);
  });

  it('reports them again after the switch goes off and on', async () => {
    await register();
    await reportLocalRemindersFestival('fest-1');
    await render(useMobilePush).unregister();
    await register();
    expect(h.post).toHaveBeenLastCalledWith('/notifications/token', covered('fest-1'));
  });

  it('keeps the server push on when the last schedule failed', async () => {
    await reportLocalRemindersFestival('fest-1', 500);
    await reportLocalRemindersFestival(null);
    await register();
    expect(h.post).toHaveBeenLastCalledWith('/notifications/token', covered(null));
  });

  it('claims nothing while set reminders are off, and reports again once they are back on', async () => {
    const { prefs } = useNotificationPrefsStore.getState();
    await reportLocalRemindersFestival('fest-1', 500);
    useNotificationPrefsStore.setState({ prefs: { ...prefs, setReminders: false } });
    try {
      await register();
      expect(h.post).toHaveBeenCalledExactlyOnceWith('/notifications/token', covered(null));
    } finally {
      useNotificationPrefsStore.setState({ prefs });
    }
    await reportLocalRemindersFestival('fest-1', 500);
    expect(h.post).toHaveBeenCalledTimes(2);
    expect(h.post).toHaveBeenLastCalledWith('/notifications/token', covered('fest-1', 500));
  });

  it.each([
    ['a sign-out', 'user-2', unregisterPushOnSignOut],
    ['a sign-out', 'user-1', unregisterPushOnSignOut],
    ['a session that ran out', 'user-2', resetRemindersOnForcedSignOut],
    ['a session that ran out', 'user-1', resetRemindersOnForcedSignOut],
  ])('claims nothing after %s, when %s registers', async (_name, next, signOut) => {
    await reportLocalRemindersFestival('fest-1');
    await signOut();
    signIn(next);
    await register();
    expect(h.post).toHaveBeenCalledExactlyOnceWith('/notifications/token', covered(null));
    expect(h.store.has(FESTIVAL)).toBe(false);
  });

  it('claims nothing for the next account when a report lands between the cleanup and the sign-out', async () => {
    await unregisterPushOnSignOut();
    await reportLocalRemindersFestival('fest-1');
    signIn('user-2');
    await register();
    expect(h.post).toHaveBeenCalledExactlyOnceWith('/notifications/token', covered(null));
  });

  it('saves no coverage when the reminders are cancelled while the request is out', async () => {
    await reportLocalRemindersFestival('fest-1', 500);
    h.post.mockImplementationOnce(() => resetRemindersOnForcedSignOut());
    await register();
    expect(h.store.has(FESTIVAL)).toBe(false);
    expect(h.store.has(COVERS)).toBe(false);
  });

  it('lets a report made while the request is out land last', async () => {
    await reportLocalRemindersFestival('fest-1');
    let report: Promise<void> | undefined;
    h.post.mockImplementationOnce(async () => {
      report = reportLocalRemindersFestival(null);
      // Time for an unordered report to look for the token before it is stored.
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await register();
    await report;
    expect(h.post).toHaveBeenCalledTimes(2);
    expect(h.post).toHaveBeenLastCalledWith('/notifications/token', covered(null));
  });
});
