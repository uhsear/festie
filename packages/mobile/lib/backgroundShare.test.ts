import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Task = (body: { data: { locations: unknown[] }; error: null }) => Promise<void>;

const h = vi.hoisted(() => ({
  getBatteryLevelAsync: vi.fn(),
  postLiveFix: vi.fn(),
  stopLiveFix: vi.fn(),
  stored: new Map<string, string>(),
}));

vi.mock('expo', () => ({ requireOptionalNativeModule: () => ({}) }));
vi.mock('expo-battery', () => ({
  getBatteryLevelAsync: h.getBatteryLevelAsync,
  isLowPowerModeEnabledAsync: async () => false,
}));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  ActivityType: { Other: 1 },
  hasStartedLocationUpdatesAsync: async () => false,
  startLocationUpdatesAsync: async () => {},
}));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: () => {},
  cancelAllScheduledNotificationsAsync: async () => {},
}));
vi.mock('expo-device', () => ({}));
vi.mock('@sentry/react-native', () => ({ captureException: vi.fn() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => h.stored.get(key) ?? null,
    removeMany: async (keys: string[]) => keys.forEach((key) => h.stored.delete(key)),
  },
}));
vi.mock('react-native', () => ({ AppState: { currentState: 'active' }, Platform: { OS: 'ios' } }));
vi.mock('@festie/shared/services', async () => ({
  api: (await vi.importActual<typeof import('@festie/shared/services/api')>('@festie/shared/services/api')).api,
  isTerminalLiveFixError: () => false,
  postLiveFix: h.postLiveFix,
  stopLiveFix: h.stopLiveFix,
}));
vi.mock('@festie/shared/stores', async () => ({
  ...(await vi.importActual<object>('@festie/shared/stores/liveLocationStore')),
  useCrewStore: { getState: () => ({ activeCrew: null }) },
  useFestivalDataStore: { getState: () => ({ currentFestival: null }) },
}));

// vi.mock does not reach the lazy require of expo-task-manager, and the vmThreads pool ignores writes to
// require.cache, so the stub goes in through the .js loader.
let task: Task | undefined;
const requireCjs = createRequire(import.meta.url);
const taskManagerPath = requireCjs.resolve('expo-task-manager');
const loadJs = requireCjs.extensions['.js'];
requireCjs.extensions['.js'] = (mod, filename) => {
  if (filename === taskManagerPath) mod.exports = { defineTask: (_name: string, fn: Task) => (task = fn) };
  else loadJs(mod, filename);
};

const { useLiveLocationStore } = await import('@festie/shared/stores');
const { endShareBeforeSignOut } = await import('./backgroundShare');
const { unregisterPushOnSignOut } = await import('../hooks/useMobilePush');
const { stopLiveFix } = await vi.importActual<typeof import('@festie/shared/services/liveLocation')>(
  '@festie/shared/services/liveLocation',
);
const { configureApi, setAuthToken } = await import('@festie/shared/services/api');
const { useAuthStore } = await import('@festie/shared/stores/authStore');

const endsIn = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const EXPIRES_AT = endsIn(60);

/** Runs the task up to its pending battery read, applies `during`, then lets the read finish. */
async function fixArrives(during: () => void = () => {}): Promise<void> {
  let release!: (level: number) => void;
  h.getBatteryLevelAsync.mockReturnValueOnce(new Promise<number>((resolve) => (release = resolve)));
  const done = task!({
    data: { locations: [{ coords: { latitude: 28.5, longitude: -81.4 }, timestamp: Date.now() }] },
    error: null,
  });
  expect(h.getBatteryLevelAsync).toHaveBeenCalledTimes(1);
  during();
  release(0.5);
  await done;
}

beforeEach(() => {
  useLiveLocationStore.getState().reset();
  vi.clearAllMocks();
  h.postLiveFix.mockResolvedValue(undefined);
  h.stopLiveFix.mockResolvedValue(undefined);
  useLiveLocationStore.getState().beginShare('crew-a', EXPIRES_AT, true, true);
});

describe('background share task', () => {
  it('posts the fix once when the share is unchanged', async () => {
    await fixArrives();
    expect(h.postLiveFix).toHaveBeenCalledTimes(1);
    expect(h.postLiveFix).toHaveBeenCalledWith(
      'crew-a',
      expect.objectContaining({ lat: 28.5, lng: -81.4, battery: 50, expiresAt: EXPIRES_AT }),
    );
  });

  it.each<[string, () => void]>([
    ['Stop', () => useLiveLocationStore.getState().endShare('user')],
    ['Pause', () => useLiveLocationStore.getState().setSharePaused(true)],
    ['a crew change', () => useLiveLocationStore.getState().beginShare('crew-b', EXPIRES_AT, true, true)],
    ['a new share with another end time', () => useLiveLocationStore.getState().beginShare('crew-a', endsIn(120), true, true)],
    ['a switch to a foreground share', () => useLiveLocationStore.getState().beginShare('crew-a', EXPIRES_AT, true, false)],
  ])('posts nothing after %s during the battery read', async (_name, during) => {
    await fixArrives(during);
    expect(h.postLiveFix).not.toHaveBeenCalled();
  });
});

describe('sign-out during a background share', () => {
  let calls: string[];
  const ok = () => new Response(JSON.stringify({ data: {} }), { headers: { 'content-type': 'application/json' } });

  /** Real api and logout; only fetch is a stub. */
  function serve(onStop: () => Promise<Response>): void {
    calls = [];
    configureApi({ authMode: 'bearer' });
    setAuthToken('session-token');
    h.stopLiveFix.mockImplementation(stopLiveFix);
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const auth = new Headers(init.headers).get('authorization');
      calls.push(`${init.method} ${url.replace(/^.*\/api\/v1/, '')} ${auth}`);
      if (init.method !== 'DELETE') return ok();
      const res = await onStop();
      calls.push('stop answered');
      return res;
    });
  }

  async function signOut(): Promise<void> {
    await endShareBeforeSignOut();
    await useAuthStore.getState().logout();
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('has the stop answered with the token before logout is sent', async () => {
    serve(() => new Promise((resolve) => setTimeout(() => resolve(ok()), 20)));
    await signOut();
    expect(calls).toEqual([
      'DELETE /crews/crew-a/live-location Bearer session-token',
      'stop answered',
      'POST /auth/logout Bearer session-token',
    ]);
    expect(useLiveLocationStore.getState().shareIntent).toBeNull();
  });

  it('signs out after 1.5 s when the stop request gets no answer', async () => {
    vi.useFakeTimers();
    serve(() => new Promise<Response>(() => {}));
    const done = signOut();
    await vi.advanceTimersByTimeAsync(1499);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(calls[1]).toBe('POST /auth/logout Bearer session-token');
  });

  it.each<[string, () => Promise<Response>]>([
    ['offline', () => Promise.reject(new TypeError('Network request failed'))],
    ['a 401', async () => new Response('{}', { status: 401 })],
  ])('signs out when the stop request fails: %s', async (_name, onStop) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    serve(onStop);
    await signOut();
    expect(calls.at(-1)).toBe('POST /auth/logout Bearer session-token');
  });

  it('keeps the push token when the stop request finds the session already ended', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    serve(async () => new Response('{}', { status: 401 }));
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
    h.stored.set('festie-push-token', 'device-token');
    useAuthStore.setState({ userToken: 'session-token' });
    // As app/_layout.tsx does: a refused refresh ends the session.
    configureApi({
      onUnauthorized: async () => {
        try {
          await useAuthStore.getState().refreshToken();
          return true;
        } catch {
          await useAuthStore.getState().logout();
          return false;
        }
      },
    });
    await endShareBeforeSignOut();
    // The gate that handleLogout applies; the source test below pins it there.
    if (useAuthStore.getState().userToken) await unregisterPushOnSignOut();
    expect(useAuthStore.getState().userToken).toBeNull();
    expect(h.stored.get('festie-push-token')).toBe('device-token');
  });

  it('sends nothing but the logout when no share runs', async () => {
    useLiveLocationStore.getState().reset();
    await new Promise((resolve) => setTimeout(resolve));
    serve(async () => ok());
    await signOut();
    expect(calls).toEqual(['POST /auth/logout Bearer session-token']);
  });

  it('the account screen ends the share before it drops the push token and the session', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(join(__dirname, '..', 'app', '(tabs)', 'account.tsx'), 'utf8');
    const handler = source.slice(source.indexOf('const handleLogout'));
    const at = (call: string) => handler.indexOf(call);
    expect(at('await endShareBeforeSignOut();')).toBeGreaterThan(-1);
    expect(at('await endShareBeforeSignOut();')).toBeLessThan(at('await unregisterPushOnSignOut();'));
    expect(at('await endShareBeforeSignOut();')).toBeLessThan(at('await logout();'));
    expect(handler).toContain('if (useAuthStore.getState().userToken) await unregisterPushOnSignOut();');
  });
});
