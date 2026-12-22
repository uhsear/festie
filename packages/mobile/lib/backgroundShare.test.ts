import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Task = (body: { data: { locations: unknown[] }; error: null }) => Promise<void>;

const h = vi.hoisted(() => ({
  getBatteryLevelAsync: vi.fn(),
  postLiveFix: vi.fn(),
  stopLiveFix: vi.fn(),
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
vi.mock('expo-notifications', () => ({}));
vi.mock('react-native', () => ({ AppState: { currentState: 'active' } }));
vi.mock('@festie/shared/services', () => ({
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
await import('./backgroundShare');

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
