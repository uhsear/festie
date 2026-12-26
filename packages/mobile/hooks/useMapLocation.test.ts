import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useMapHeading, useMapLocation } from './useMapLocation';

const react = await vi.hoisted(async () => (await import('../__tests__/mini-react')).miniReact());
const h = vi.hoisted(() => ({
  os: 'ios',
  appState: 'active',
  app: new Set<(s: string) => void>(),
  /** The effect of useFocusEffect, and what ends it. */
  focus: null as null | (() => () => void),
  blur: null as null | (() => void),
  lowPower: false,
  granted: true,
  answer: 'granted',
  asked: 0,
  services: true,
  lastKnown: null as unknown,
  watches: new Set<{ options: { accuracy: number }; onFix: (p: unknown) => void; onError: (e: string) => void }>(),
  starts: 0,
  /** Holds the start of a watch until the test lets it go. */
  hold: null as Promise<void> | null,
  heading: null as null | ((r: unknown) => void),
  settings: vi.fn(async () => {}),
  network: vi.fn(async () => {}),
}));

vi.mock('react', async (real) => ({ ...(await real<object>()), ...react.api }));
vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return h.appState;
    },
    addEventListener: (_: string, fn: (s: string) => void) => {
      h.app.add(fn);
      return { remove: () => h.app.delete(fn) };
    },
  },
  Linking: { openSettings: h.settings },
  Platform: {
    get OS() {
      return h.os;
    },
  },
}));
vi.mock('expo-router', () => ({
  useFocusEffect: (effect: () => () => void) => {
    react.api.useEffect(() => {
      h.focus = effect;
      const end = effect();
      h.blur = end;
      return end;
    }, [effect]);
  },
}));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4 },
  getForegroundPermissionsAsync: async () => ({ status: h.granted ? 'granted' : 'undetermined' }),
  requestForegroundPermissionsAsync: async () => {
    h.asked += 1;
    h.granted = h.answer === 'granted';
    return { status: h.answer };
  },
  hasServicesEnabledAsync: async () => h.services,
  enableNetworkProviderAsync: h.network,
  getLastKnownPositionAsync: async () => h.lastKnown,
  watchPositionAsync: async (options: { accuracy: number }, onFix: (p: unknown) => void, onError: (e: string) => void) => {
    h.starts += 1;
    await h.hold;
    const watch = { options, onFix, onError };
    h.watches.add(watch);
    return { remove: () => h.watches.delete(watch) };
  },
  watchHeadingAsync: async (tell: (r: unknown) => void) => {
    h.heading = tell;
    return {
      remove: () => {
        h.heading = null;
      },
    };
  },
}));
vi.mock('@festie/shared/stores', () => ({
  useFestivalModeStore: (pick: (s: object) => unknown) => pick({ lowPowerMode: h.lowPower }),
}));

const at = (timestamp: number, latitude = 41.87) => ({ timestamp, coords: { latitude, longitude: -87.62, accuracy: 8 } });
const settle = () => vi.advanceTimersByTimeAsync(0);
const open = async (options = { auto: true, precise: false }) => {
  const map = react.mount(useMapLocation, options);
  await settle();
  return map;
};
const only = () => {
  expect(h.watches.size).toBe(1);
  return [...h.watches][0]!;
};

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  h.app.clear();
  h.watches.clear();
  Object.assign(h, {
    os: 'ios', appState: 'active', lowPower: false, granted: true, answer: 'granted', asked: 0, services: true, lastKnown: null,
    starts: 0, hold: null, heading: null,
  });
  h.settings.mockClear();
  h.network.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the position of the map', () => {
  it('never shows the question of the system when the map opens', async () => {
    h.granted = false;
    const map = await open();
    expect([h.asked, h.watches.size, map.now.geoState]).toEqual([0, 0, 'idle']);
    map.now.locate();
    await settle();
    expect([h.asked, h.watches.size, map.now.geoState]).toEqual([1, 1, 'locating']);
  });

  it('starts by itself after an earlier yes, but not on a finished festival', async () => {
    await open({ auto: false, precise: false });
    expect(h.watches.size).toBe(0);
    await open();
    only().onFix(at(1_000_000));
  });

  it('keeps the time of the fix, and an older one never replaces it', async () => {
    const map = await open();
    only().onFix(at(990_000));
    await settle();
    expect(map.now.fix).toEqual({ latitude: 41.87, longitude: -87.62, accuracyM: 8, atMs: 990_000 });
    only().onFix(at(980_000, 40));
    only().onFix(at(999_000, Number.NaN));
    await settle();
    expect(map.now.fix?.atMs).toBe(990_000);
  });

  it('shows the last known position while the first fix is on its way', async () => {
    h.lastKnown = at(900_000);
    const map = await open();
    expect([map.now.fix?.atMs, map.now.geoState]).toEqual([900_000, 'on']);
  });

  it('says that the signal is weak after 15 seconds, and a late fix still counts', async () => {
    const map = await open();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(map.now.geoState).toBe('unavailable');
    only().onFix(at(1_015_000));
    await settle();
    expect(map.now.geoState).toBe('on');
    only().onError('gone');
    await settle();
    expect(map.now.geoState).toBe('on');
  });

  it('ends the watch with the focus and in the background, and starts again on return', async () => {
    const map = await open();
    only().onFix(at(1_000_000));
    h.blur!();
    await settle();
    expect([h.watches.size, map.now.geoState, map.now.fix?.atMs]).toEqual([0, 'idle', 1_000_000]);
    h.focus!();
    await settle();
    only();
    h.appState = 'background';
    for (const tell of h.app) tell('background');
    expect(h.watches.size).toBe(0);
    h.appState = 'active';
    for (const tell of h.app) tell('active');
    await settle();
    only();
    map.unmount();
    expect([h.watches.size, h.app.size]).toEqual([0, 0]);
  });

  it('drops a watch that starts after the person left', async () => {
    let go = () => {};
    h.hold = new Promise((resolve) => (go = resolve));
    await open();
    h.blur!();
    go();
    await settle();
    expect([h.starts, h.watches.size]).toEqual([1, 0]);
  });

  it('never starts two watches for two quick taps', async () => {
    const map = await open({ auto: false, precise: false });
    map.now.locate();
    map.now.locate();
    await settle();
    expect(h.starts).toBe(1);
  });

  it('starts again when a phone that lies still has been silent for two minutes', async () => {
    await open();
    only().onFix(at(1_000_000));
    await vi.advanceTimersByTimeAsync(90_000);
    expect(h.starts).toBe(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.starts).toBe(2);
    only();
  });

  it('uses the precise way only while it is asked for, and never in Low Power', async () => {
    const map = await open();
    expect(only().options.accuracy).toBe(3);
    map.update({ precise: true });
    await settle();
    expect(only().options.accuracy).toBe(4);
    h.lowPower = true;
    map.update();
    await settle();
    expect(only().options.accuracy).toBe(3);
  });

  it('remembers a refusal, and leads to the settings that can change it', async () => {
    h.granted = false;
    h.answer = 'denied';
    const map = await open({ auto: false, precise: false });
    map.now.locate();
    await settle();
    expect(map.now.geoState).toBe('denied');
    // Coming back to the tab asks nothing by itself.
    h.blur!();
    h.focus!();
    await settle();
    expect([h.asked, map.now.geoState]).toEqual([1, 'denied']);
    map.now.openSettings();
    expect([h.settings.mock.calls.length, h.network.mock.calls.length]).toEqual([1, 0]);
  });

  it('opens the location switch of Android when the whole phone has it off', async () => {
    Object.assign(h, { os: 'android', services: false });
    const map = await open({ auto: false, precise: false });
    map.now.locate();
    await settle();
    expect([map.now.geoState, h.starts]).toEqual(['denied', 0]);
    h.services = true;
    map.now.openSettings();
    await settle();
    expect([h.network.mock.calls.length, h.settings.mock.calls.length, h.starts]).toEqual([1, 0, 1]);
  });
});

describe('the nose of your own dot', () => {
  const reading = (trueHeading: number, accuracy = 3) => ({ trueHeading, magHeading: trueHeading, accuracy });

  it('moves only for a real turn, goes away without a good compass, and ends with the map', async () => {
    const tell = vi.fn();
    const nose = react.mount(({ on }: { on: boolean }) => useMapHeading(on, tell), { on: true });
    await settle();
    for (const degrees of [358, 1, 5, 40]) h.heading!(reading(degrees));
    h.heading!(reading(40, 0));
    expect(tell.mock.calls.map(([d]) => d)).toEqual([358, 5, 40, null]);
    nose.update({ on: false });
    expect(h.heading).toBeNull();
    expect(tell).toHaveBeenLastCalledWith(null);
  });
});
