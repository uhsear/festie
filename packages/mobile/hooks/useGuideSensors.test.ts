import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Cleanup = void | (() => void);
type Inputs = import('./useGuideSensors').GuideSensorsInput;
type Result = import('./useGuideSensors').GuideSensors;
type Shared<T> = { value: T; set: (v: T) => void };
type Sample = { yaw: number; pitch: number; roll: number; x: number; y: number; z: number };

/** There is no renderer in this node harness, so a small one runs the hooks in the order of React. */
const react = vi.hoisted(() => {
  interface Cell { v: unknown; deps?: unknown[]; cleanup?: Cleanup }
  interface Root { cells: Cell[]; i: number; dirty: boolean; effects: (() => void)[]; cleanups: (() => void)[]; flush: () => void; renders: number; dead: boolean }
  const box = { root: null as unknown as Root, busy: false };
  const cell = (make: () => unknown): [Cell, Root] => {
    const root = box.root;
    const c = (root.cells[root.i] ??= { v: make() });
    root.i += 1;
    return [c, root];
  };
  const changed = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((x, i) => !Object.is(x, b[i]));
  const put = (c: Cell, root: Root, v: unknown) => {
    if (Object.is(c.v, v) || root.dead) return;
    c.v = v;
    root.dirty = true;
    if (!box.busy) queueMicrotask(root.flush);
  };
  const make = (v: unknown) => (typeof v === 'function' ? (v as () => unknown)() : v);
  const useRef = (v: unknown) => cell(() => ({ current: v }))[0].v;
  const useState = (init: unknown) => {
    const [c, root] = cell(() => make(init));
    const setter = useRef(null) as { current: unknown };
    setter.current ??= (v: unknown) => put(c, root, typeof v === 'function' ? (v as (p: unknown) => unknown)(c.v) : v);
    return [c.v, setter.current];
  };
  const useReducer = (reduce: (s: unknown) => unknown, init: unknown) => {
    const [v, set] = useState(init) as [unknown, (f: (s: unknown) => unknown) => void];
    const send = useRef(null) as { current: unknown };
    send.current ??= () => set(reduce);
    return [v, send.current];
  };
  const memo = (fn: () => unknown, deps: unknown[]) => {
    const [c] = cell(() => undefined);
    if (changed(c.deps, deps)) Object.assign(c, { v: fn(), deps });
    return c.v;
  };
  const effect = (fn: () => Cleanup, deps?: unknown[]) => {
    const [c, root] = cell(() => undefined);
    if (!changed(c.deps, deps)) return;
    root.cleanups.push(() => c.cleanup?.());
    root.effects.push(() => {
      c.deps = deps;
      c.cleanup = fn();
    });
  };
  const mount = <P, R>(hook: (p: P) => R, first: P) => {
    const out = { result: undefined as R, props: first };
    const root: Root = { cells: [], i: 0, dirty: true, effects: [], cleanups: [], renders: 0, dead: false, flush: () => {} };
    root.flush = () => {
      if (box.busy || root.dead) return;
      box.busy = true;
      for (let n = 0; root.dirty; n++) {
        if (n > 50) throw new Error('The hook renders for ever');
        Object.assign(root, { dirty: false, i: 0, effects: [], cleanups: [] });
        box.root = root;
        out.result = hook(out.props);
        root.renders += 1;
        if (root.dirty) continue;
        for (const run of [...root.cleanups, ...root.effects]) run();
      }
      box.busy = false;
    };
    root.flush();
    return {
      get now() { return out.result; },
      get renders() { return root.renders; },
      update: (p: Partial<P>) => {
        out.props = { ...out.props, ...p };
        root.dirty = true;
        root.flush();
      },
      unmount: () => {
        root.dead = true;
        for (const c of root.cells) c.cleanup?.();
      },
    };
  };
  const api = { useRef, useState, useReducer, useMemo: memo, useEffect: effect, useCallback: (fn: unknown, deps: unknown[]) => memo(() => fn, deps) };
  return { api, mount };
});

const h = vi.hoisted(() => ({
  os: 'ios',
  appState: 'active',
  appListeners: new Set<(s: string) => void>(),
  lowPower: false,
  osLowPower: false,
  permission: { status: 'undetermined', canAskAgain: true } as { status: string; canAskAgain: boolean; ios?: object; android?: object },
  answer: 'granted',
  services: true,
  asked: 0,
  /** Settles when the user answers the prompt. */
  prompt: null as Promise<void> | null,
  lastKnown: null as unknown,
  holdWatch: null as Promise<void> | null,
  watchFails: false,
  noHeading: false,
  gps: new Set<{ options: Record<string, unknown>; onFix: (p: unknown) => void; onError: (e: string) => void }>(),
  gpsStarts: [] as Record<string, unknown>[],
  compass: new Set<(r: unknown) => void>(),
  compassStarts: 0,
  /** The error of the newest compass watch. */
  compassFails: (_: string) => {},
  holdCompass: null as Promise<void> | null,
  /** Calls from the UI thread to React. */
  toReact: 0,
  awake: new Set<string>(),
  /** Sensor types that the phone has: 4 magnetic field, 5 rotation. */
  has: [4, 5],
  native: new Map<string, { type: number; interval: number }>(),
  sensors: new Map<string, { listeners: number; interval: number; data: { value: unknown } }>(),
  mappers: new Set<() => void>(),
  frames: new Set<{ active: boolean; run: (f: { timeSincePreviousFrame: number }) => void }>(),
}));

vi.mock('react', () => react.api);
vi.mock('react-native', () => ({
  Platform: { get OS() { return h.os; } },
  AppState: {
    get currentState() { return h.appState; },
    addEventListener: (_: string, fn: (s: string) => void) => {
      h.appListeners.add(fn);
      return { remove: () => h.appListeners.delete(fn) };
    },
  },
}));
vi.mock('react-native-worklets', () => {
  const now = (fn: (...a: unknown[]) => void, ...args: unknown[]) => fn(...args);
  const toReact: typeof now = (fn, ...args) => {
    h.toReact += 1;
    fn(...args);
  };
  return { scheduleOnRN: toReact, scheduleOnUI: now };
});
/** The container and the hook of Reanimated 4.7.1, with its habits: one sensor for each frame, and it keeps its first interval. */
vi.mock('react-native-reanimated', () => {
  const { useEffect: effect, useMemo: memo, useRef, useState } = react.api;
  const blank = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0 };
  interface Config { interval: number; iosReferenceFrame: number }
  const sensorOf = (type: number, { interval, iosReferenceFrame }: Config) => {
    const id = `${type}:${iosReferenceFrame}`;
    if (!h.sensors.has(id)) h.sensors.set(id, { listeners: 0, interval, data: { value: blank } });
    return { id, type, ...h.sensors.get(id)! };
  };
  const register = (type: number, config: Config) => {
    const { id, interval } = sensorOf(type, config);
    if (!h.has.includes(type)) return { isAvailable: false, unregister: () => {} };
    h.sensors.get(id)!.listeners += 1;
    h.native.set(id, { type, interval });
    const unregister = () => {
      const s = h.sensors.get(id)!;
      if (!h.native.has(id)) return;
      s.listeners -= 1;
      if (s.listeners === 0) h.native.delete(id);
    };
    return { isAvailable: true, unregister };
  };
  return {
    IOSReferenceFrame: { XArbitraryZVertical: 0, Auto: 4 },
    SensorType: { MAGNETIC_FIELD: 4, ROTATION: 5 },
    useSharedValue: (init: unknown) =>
      (useState(() => {
        const shared: Shared<unknown> = { value: typeof init === 'function' ? (init as () => unknown)() : init, set: (v) => { shared.value = v; } };
        return shared;
      }) as unknown[])[0],
    useAnimatedSensor: (type: number, config: Config) => {
      const fixed = memo(() => config, [config.interval, config.iosReferenceFrame]) as Config;
      const make = () => ({ sensor: sensorOf(type, fixed).data, config: fixed, isAvailable: false, unregister: () => {} });
      const ref = useRef(null) as { current: ReturnType<typeof make> };
      ref.current ??= make();
      effect(() => {
        ref.current = { ...make(), ...register(type, fixed) };
        return () => ref.current.unregister();
      }, [type, fixed]);
      return ref.current;
    },
    useAnimatedReaction: (prepare: () => unknown, then: (now: unknown, before: unknown) => void, deps: unknown[]) => {
      const before = useRef(null) as { current: unknown };
      effect(() => {
        const run = () => {
          const now = prepare();
          then(now, before.current);
          before.current = now;
        };
        run();
        h.mappers.add(run);
        return () => { h.mappers.delete(run); };
      }, deps);
    },
    useFrameCallback: (run: (f: { timeSincePreviousFrame: number }) => void) => {
      const ref = useRef(null) as { current: { active: boolean; run: typeof run; setActive: (on: boolean) => void } };
      ref.current ??= { active: false, run, setActive: (on) => { ref.current.active = on; } };
      effect(() => {
        h.frames.add(ref.current);
        return () => { h.frames.delete(ref.current); };
      }, [run]);
      return ref.current;
    },
  };
});
vi.mock('expo-battery', () => ({ useLowPowerMode: () => h.osLowPower }));
vi.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async (tag: string) => void h.awake.add(tag),
  deactivateKeepAwake: async (tag: string) => void h.awake.delete(tag),
}));
vi.mock('expo-location', () => ({
  Accuracy: { High: 'high', Highest: 'highest' },
  getForegroundPermissionsAsync: async () => h.permission,
  requestForegroundPermissionsAsync: async () => {
    h.asked += 1;
    await h.prompt;
    if (h.permission.status === 'undetermined') h.permission = { ...h.permission, status: h.answer };
    return h.permission;
  },
  hasServicesEnabledAsync: async () => h.services,
  getLastKnownPositionAsync: async () => h.lastKnown,
  watchPositionAsync: async (options: Record<string, unknown>, onFix: (p: unknown) => void, onError: (e: string) => void) => {
    h.gpsStarts.push(options);
    if (h.watchFails) throw new Error('no location');
    const watch = { options, onFix, onError };
    h.gps.add(watch);
    await h.holdWatch;
    return { remove: () => h.gps.delete(watch) };
  },
  watchHeadingAsync: async (onHeading: (r: unknown) => void, onError: (e: string) => void) => {
    h.compassStarts += 1;
    if (h.noHeading) throw new Error('no compass');
    h.compass.add(onHeading);
    h.compassFails = onError;
    await h.holdCompass;
    return { remove: () => h.compass.delete(onHeading) };
  },
}));
vi.mock('@festie/shared/stores', () => ({ useFestivalModeStore: (pick: (s: object) => unknown) => pick({ lowPowerMode: h.lowPower }) }));

let hook: typeof import('./useGuideSensors');
const mounted: { unmount: () => void }[] = [];
const warnings = vi.spyOn(console, 'warn');

async function open(input: Partial<Inputs> = {}) {
  const guide = react.mount<Inputs, Result>((p) => hook.useGuideSensors(p), { enabled: true, distanceM: 200, phase: 'far', ...input });
  mounted.push(guide);
  await wait(0);
  return guide;
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const rad = (deg: number) => (deg * Math.PI) / 180;

const running = () => [...h.native.values()].map((s) => s.type).sort();
/** Everything that costs battery. */
const nothingRuns = () => {
  expect(running()).toEqual([]);
  expect(h.gps.size).toBe(0);
  expect(h.compass.size).toBe(0);
  expect([...h.frames].filter((f) => f.active)).toEqual([]);
  expect(h.awake.size).toBe(0);
};
const everythingRuns = () => {
  expect(running()).toContain(5);
  expect(h.gps.size).toBe(1);
  expect(h.compass.size).toBe(1);
  expect([...h.awake]).toEqual(['festie-guide']);
};

/** The app goes to a state. Android calls a system dialog the background too. */
async function app(state: string) {
  h.appState = state;
  h.appListeners.forEach((fn) => fn(state));
  await wait(0);
}
const HERE = { latitude: 28.5, longitude: -81.4 };
const gpsFix = (o: Record<string, unknown> = {}, ageMs = 0) => ({
  timestamp: Date.now() - ageMs,
  coords: { ...HERE, accuracy: 6, speed: 0, heading: -1, ...o },
});
async function sendFix(o?: Record<string, unknown>, ageMs?: number) {
  h.gps.forEach((w) => w.onFix(gpsFix(o, ageMs)));
  await wait(0);
}
function sample(type: number, data: Partial<Sample>) {
  for (const [id, s] of h.sensors) if (h.native.get(id)?.type === type) s.data.value = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0, ...data };
  h.mappers.forEach((run) => run());
}
/** The phone held toward `facing` in the frame of its sensor, with compass readings when `north` is given. */
async function hold(ms: number, facing: number, compass?: { magHeading: number; trueHeading?: number; accuracy?: number }, tilt: Partial<Sample> = {}) {
  for (let t = 0; t < ms; t += 20) {
    await wait(20);
    sample(5, { yaw: rad(-facing), ...tilt });
    if (compass && t % 100 === 0) h.compass.forEach((fn) => fn({ trueHeading: compass.magHeading, accuracy: 3, ...compass }));
    h.frames.forEach((f) => f.active && f.run({ timeSincePreviousFrame: 20 }));
  }
}

async function phone(os: 'ios' | 'android') {
  h.os = os;
  vi.resetModules();
  hook = await import('./useGuideSensors');
}

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  Object.assign(h, {
    appState: 'active', lowPower: false, osLowPower: false, permission: { status: 'undetermined', canAskAgain: true }, answer: 'granted', services: true,
    asked: 0, prompt: null, lastKnown: null, holdWatch: null, watchFails: false, noHeading: false, gpsStarts: [], has: [4, 5],
    compassStarts: 0, holdCompass: null, toReact: 0,
  });
  for (const set of [h.appListeners, h.gps, h.compass, h.awake, h.native, h.sensors, h.mappers, h.frames]) set.clear();
  warnings.mockReset();
  await phone('ios');
});
afterEach(() => {
  mounted.splice(0).forEach((m) => m.unmount());
  vi.useRealTimers();
});

describe('permission', () => {
  it('asks for nothing and runs nothing before the guide starts', async () => {
    const guide = await open({ enabled: false });
    await wait(60_000);
    expect(h.asked).toBe(0);
    nothingRuns();
    guide.update({ enabled: true });
    await wait(0);
    expect(h.asked).toBe(1);
    everythingRuns();
  });

  it('denied: runs nothing, asks once, and only "Try again" asks again', async () => {
    h.answer = 'denied';
    const guide = await open();
    expect(guide.now.location).toBe('denied');
    nothingRuns();
    await app('background');
    await app('active');
    await wait(60_000);
    expect(h.asked).toBe(1);
    guide.now.retry();
    await wait(0);
    expect(h.asked).toBe(2);
    expect(guide.now.location).toBe('denied');
  });

  it('starts by itself when the user comes back from Settings with the permission', async () => {
    h.answer = 'denied';
    const guide = await open();
    await app('background');
    h.permission = { status: 'granted', canAskAgain: true };
    await app('active');
    expect(guide.now.location).toBe('finding');
    everythingRuns();
    expect(h.asked).toBe(1);
  });

  it('works when the Android prompt itself sends the app to the background', async () => {
    await phone('android');
    let answer!: () => void;
    h.prompt = new Promise((r) => (answer = r));
    const guide = await open();
    await app('background');
    nothingRuns();
    answer();
    await app('active');
    everythingRuns();
    expect(guide.now.location).toBe('finding');
    expect(h.asked).toBe(1);
  });

  it.each([
    ['ios', { ios: { scope: 'whenInUse', accuracy: 'reduced' } }],
    ['android', { android: { accuracy: 'coarse' } }],
  ] as const)('approximate only on %s: says so and searches for nothing', async (os, detail) => {
    await phone(os);
    h.permission = { status: 'granted', canAskAgain: true, ...detail };
    const guide = await open();
    expect(guide.now.location).toBe('precise-off');
    nothingRuns();
    await wait(30_000);
    expect(guide.now.location).toBe('precise-off');
  });

  it('says denied, and logs it, when the phone cannot even answer', async () => {
    warnings.mockImplementation(() => {});
    h.permission = null as never;
    const guide = await open();
    expect(guide.now.location).toBe('denied');
    expect(warnings).toHaveBeenCalledTimes(1);
  });

  it('notices within 15 s that the permission went away while guiding', async () => {
    const guide = await open();
    await sendFix();
    expect(guide.now.location).toBe('ok');
    h.permission = { status: 'denied', canAskAgain: false };
    await wait(15_000);
    expect(guide.now.location).toBe('denied');
    nothingRuns();
    expect(h.asked).toBe(1);
  });

  it('notices it also after the clock of the phone was set back', async () => {
    const guide = await open();
    await sendFix();
    vi.setSystemTime(Date.now() - 3_600_000);
    h.permission = { status: 'denied', canAskAgain: false };
    await wait(15_000);
    expect(guide.now.location).toBe('denied');
  });

  it('says nothing about a prompt that the user has not answered yet', async () => {
    let answer!: () => void;
    h.prompt = new Promise((r) => (answer = r));
    const guide = await open();
    await wait(18_000);
    expect(guide.now.location).toBe('finding');
    answer();
    await wait(0);
    expect(guide.now.location).toBe('finding');
    everythingRuns();
    expect(h.asked).toBe(1);
  });

  it('ignores an answer that comes after the end of the guide', async () => {
    let answer!: () => void;
    h.prompt = new Promise((r) => (answer = r));
    h.answer = 'denied';
    const guide = await open();
    guide.update({ enabled: false });
    const before = guide.renders;
    answer();
    await wait(1_000);
    expect(guide.now.location).toBe('finding');
    expect(guide.renders).toBe(before);
  });

  it('never prompts for a guide that ended before the prompt could show', async () => {
    const guide = react.mount<Inputs, Result>((p) => hook.useGuideSensors(p), { enabled: true, distanceM: null, phase: 'far' });
    guide.unmount();
    await wait(1_000);
    expect(h.asked).toBe(0);
  });
});

describe('location off on the phone', () => {
  it.each([
    ['comes back from Settings', async () => { await app('background'); h.services = true; await app('active'); }],
    ['uses the control centre', async () => { h.services = true; await wait(5_000); }],
    ['taps "Try again" first', async (guide: { now: Result }) => { guide.now.retry(); await wait(0); h.services = true; await wait(5_000); }],
  ] as const)('a new iPhone user gets the one prompt once location is on: %s', async (_, turnOn) => {
    // While location is off, iOS says denied and shows no prompt.
    h.services = false;
    h.permission = { status: 'denied', canAskAgain: false };
    const guide = await open();
    await wait(20_000);
    expect(guide.now.location).toBe('services-off');
    expect(h.asked).toBe(0);
    h.permission = { status: 'undetermined', canAskAgain: true };
    await turnOn(guide);
    expect(h.asked).toBe(1);
    expect(guide.now.location).toBe('finding');
    everythingRuns();
    await wait(20_000);
    expect(h.asked).toBe(1);
  });

  it('Android can ask while location is off, so it does, once', async () => {
    await phone('android');
    h.services = false;
    const guide = await open();
    expect(h.asked).toBe(1);
    expect(guide.now.location).toBe('services-off');
    h.services = true;
    await wait(5_000);
    expect(guide.now.location).toBe('finding');
    expect(h.asked).toBe(1);
  });

  it('says so, and goes on by itself when it comes back', async () => {
    h.services = false;
    const guide = await open();
    expect(guide.now.location).toBe('services-off');
    nothingRuns();
    h.services = true;
    await wait(5_000);
    expect(guide.now.location).toBe('finding');
    everythingRuns();
  });

  it('is not called "denied" on iOS, where the permission reads denied while location is off', async () => {
    h.services = false;
    h.answer = 'denied';
    expect((await open()).now.location).toBe('services-off');
    await phone('android');
    expect((await open()).now.location).toBe('denied');
  });

  it('goes off midway: the guide stops within 15 s instead of showing an old arrow', async () => {
    const guide = await open();
    await sendFix();
    await hold(1_000, 10, { magHeading: 100 });
    expect(guide.now.heading.value).not.toBeNull();
    h.services = false;
    await wait(15_000);
    expect(guide.now.location).toBe('services-off');
    expect(guide.now.heading.value).toBeNull();
    nothingRuns();
  });
});

describe('position', () => {
  it('finding, then "no GPS" after 20 s with the search still on, then ok', async () => {
    const guide = await open();
    await wait(19_900);
    expect(guide.now.location).toBe('finding');
    await wait(200);
    expect(guide.now.location).toBe('no-fix');
    expect(h.gps.size).toBe(1);
    await sendFix();
    expect(guide.now.location).toBe('ok');
    expect(guide.now.fix).toEqual({ coord: HERE, accuracyM: 6, t: Date.now(), speed: 0, course: null });
  });

  it('"Try again" gives the search another 20 s', async () => {
    const guide = await open();
    await wait(21_000);
    guide.now.retry();
    await wait(19_000);
    expect(guide.now.location).toBe('finding');
    await wait(1_100);
    expect(guide.now.location).toBe('no-fix');
  });

  it('shows the last known position at once, and never lets it replace a newer fix', async () => {
    h.lastKnown = gpsFix({ latitude: 28.501 }, 30_000);
    const guide = await open();
    expect(guide.now.fix?.coord.latitude).toBe(28.501);
    expect(guide.now.fix?.t).toBe(Date.now() - 30_000);
    await sendFix({ latitude: 28.50101 });
    h.lastKnown = gpsFix({ latitude: 28.50102 }, 20_000);
    await app('background');
    await app('active');
    expect(guide.now.fix?.coord.latitude).toBe(28.50101);
  });

  it('drops a fix that is too wide, has no accuracy or position, or jumps', async () => {
    const guide = await open();
    await sendFix({ accuracy: 2_000 });
    await sendFix({ accuracy: null });
    await sendFix({ latitude: NaN });
    expect(guide.now.fix).toBeNull();
    await sendFix();
    await wait(1_000);
    await sendFix({ latitude: 28.51 });
    expect(guide.now.fix?.coord).toEqual(HERE);
  });

  it('takes new fixes after the clock of the phone was set back', async () => {
    const guide = await open();
    await sendFix();
    vi.setSystemTime(Date.now() - 3_600_000);
    await sendFix({ latitude: 28.50001 });
    expect(guide.now.fix?.coord.latitude).toBe(28.50001);
  });

  it('gives a fix with a time in the future the time of now, so it gets old like any other', async () => {
    const guide = await open();
    await sendFix({}, -60_000);
    expect(guide.now.fix?.t).toBe(Date.now());
  });

  describe('when the clock of the phone is not the GPS time', () => {
    const ageOf = (guide: { now: Result }) => Date.now() - guide.now.fix!.t;
    /** One fix a second, all of them new, from a phone whose clock is this far ahead. */
    const live = async (seconds: number, aheadMs: number, o?: Record<string, unknown>) => {
      for (let i = 0; i < seconds; i++) {
        await wait(1_000);
        await sendFix(o, aheadMs);
      }
    };

    it.each([95_000, -95_000])('gives a new fix the time of now from the second one on: %d ms ahead', async (aheadMs) => {
      const guide = await open();
      await live(2, aheadMs);
      expect(ageOf(guide)).toBe(0);
      // And a fix that comes 6 s late is 6 s old.
      await wait(10_000);
      await sendFix({}, aheadMs + 6_000);
      expect(ageOf(guide)).toBe(6_000);
    });

    it('learns the direction from the walk, and holds the screen for it', async () => {
      await phone('android');
      h.has = [];
      const guide = await open();
      await live(90, 95_000, { speed: 1.3, heading: 200 });
      await hold(100, 0);
      expect(guide.now.heading.value?.deg).toBeCloseTo(200);
      expect(h.awake.size).toBe(1);
    });

    it('does not take the old fix that a watch can start with for a new one', async () => {
      const guide = await open();
      await sendFix({}, 60_000);
      expect(ageOf(guide)).toBe(60_000);
      guide.now.retry();
      await wait(0);
      await sendFix({}, 40_000);
      expect(ageOf(guide)).toBe(40_000);
    });

    it.each([['two old fixes', 1_000], ['the same old fix twice', 0]])('does not take %s at the start for new ones', async (_, stepMs) => {
      const guide = await open();
      const there = { latitude: HERE.latitude + 50 / 111_195 };
      await sendFix(there, 40_000);
      await sendFix(there, 40_000 - stepMs);
      expect(ageOf(guide)).toBe(40_000 - stepMs);
      // So the first new one is no jump, although the user walked 50 m meanwhile.
      await live(1, 0);
      expect(guide.now.fix?.coord).toEqual(HERE);
    });

    it('lets a position get old that the phone sends again and again', async () => {
      const guide = await open();
      await live(2, 0);
      const pos = gpsFix();
      for (let i = 0; i < 30; i++) {
        await wait(1_000);
        h.gps.forEach((w) => w.onFix(pos));
      }
      await wait(0);
      expect(ageOf(guide)).toBe(30_000);
    });

    it('keeps what it learned when the watch starts again', async () => {
      const guide = await open();
      await live(3, 95_000);
      await app('background');
      await wait(1_000);
      await app('active');
      await sendFix({}, 95_000);
      expect(ageOf(guide)).toBe(0);
    });

    it('notices within five fixes that the clock was set forward', async () => {
      const guide = await open();
      await live(10, 0);
      vi.setSystemTime(Date.now() + 95_000);
      await live(5, 95_000);
      expect(ageOf(guide)).toBe(0);
    });
  });

  it('ignores a last known position that arrives after the app left', async () => {
    let found!: (v: unknown) => void;
    h.lastKnown = new Promise((r) => (found = r));
    const guide = await open();
    await app('background');
    found(gpsFix());
    await wait(0);
    expect(guide.now.fix).toBeNull();
  });

  it('starts a broken watch again every 5 s, without a prompt or a settings dialog', async () => {
    warnings.mockImplementation(() => {});
    h.watchFails = true;
    const guide = await open();
    await wait(20_100);
    expect(h.gpsStarts).toHaveLength(5);
    expect(h.gpsStarts.every((o) => o.mayShowUserSettingsDialog === false)).toBe(true);
    expect(guide.now.location).toBe('no-fix');
    expect(h.asked).toBe(1);
    h.watchFails = false;
    await wait(5_000);
    h.gps.forEach((w) => w.onError('unavailable'));
    await wait(5_000);
    expect(h.gps.size).toBe(1);
    await sendFix();
    expect(guide.now.location).toBe('ok');
  });

  it('moves on along the course between two fixes, for 3 s at most, and only when walking', () => {
    const fix = { coord: HERE, accuracyM: 6, t: 1_000, speed: 1.5, course: 90 };
    const eastM = (t: number, f = fix) => (hook.positionAt(f, t).longitude - HERE.longitude) * 111_195 * Math.cos(rad(HERE.latitude));
    expect(eastM(1_000)).toBeCloseTo(0);
    expect(eastM(3_000)).toBeCloseTo(3);
    expect(eastM(60_000)).toBeCloseTo(4.5);
    expect(eastM(0)).toBeCloseTo(0);
    expect(hook.positionAt({ ...fix, course: 0 }, 3_000).latitude).toBeGreaterThan(HERE.latitude);
    expect(hook.positionAt({ ...fix, speed: 0.2 }, 3_000)).toBe(HERE);
    expect(hook.positionAt({ ...fix, course: null as never }, 3_000)).toBe(HERE);
  });
});

describe('facing', () => {
  it('iPhone: joins the rotation sensor and the compass to true north', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100, trueHeading: 93 });
    expect(guide.now.heading.value?.deg).toBeCloseTo(93);
    expect(guide.now.facing).toMatchObject({ usable: true, source: 'compass', hasCompass: true, level: 3 });
    expect(guide.now.facing.errDeg).toBeLessThanOrEqual(13);
    await hold(1_000, 30);
    expect(guide.now.heading.value?.deg).toBeCloseTo(113);
  });

  it('Android: reads a west declination right on both sides of north', async () => {
    await phone('android');
    const guide = await open();
    await hold(1_000, 3, { magHeading: 3, trueHeading: -4 });
    expect(guide.now.heading.value?.deg).toBeCloseTo(356);
    await hold(500, 9);
    expect(guide.now.heading.value?.deg).toBeCloseTo(2);
  });

  it('has no arrow while the phone lies face down, and says to hold it flat', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100 });
    await hold(500, 10, undefined, { roll: rad(180) });
    expect(guide.now.heading.value).toBeNull();
    expect(guide.now.facing.usable).toBe(false);
  });

  it.each([
    ['ios', 'face down', { roll: rad(180) }], ['ios', 'on its long side', { roll: rad(80) }],
    ['android', 'face down', { roll: rad(180) }], ['android', 'on its long side', { roll: rad(80) }],
    ['ios', 'top end down', { pitch: rad(-85) }], ['android', 'top end down', { pitch: rad(-85) }],
  ] as const)('%s: opened %s, it says to hold the phone flat from the start, and a tap changes nothing', async (os, _, wrong) => {
    await phone(os);
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100 }, wrong);
    expect(guide.now.facing).toMatchObject({ usable: false, source: 'none' });
    guide.now.faceIt(250);
    await hold(500, 10, { magHeading: 100 }, wrong);
    expect(guide.now.facing).toMatchObject({ usable: false, source: 'none' });
    expect(guide.now.heading.value).toBeNull();
    await hold(1_000, 100, { magHeading: 100 });
    expect(guide.now.facing).toMatchObject({ usable: true, source: 'compass' });
    expect(guide.now.heading.value?.deg).toBeCloseTo(100);
  });

  it.each([['a rotation sensor', [4, 5]], ['only a compass', [4]]])('with %s, no word about the pose before the first sample', async (_, has) => {
    h.has = has;
    const guide = await open();
    // Frames only: no sensor has spoken yet.
    for (let i = 0; i < 25; i++) {
      await wait(20);
      h.frames.forEach((f) => f.active && f.run({ timeSincePreviousFrame: 20 }));
      expect(guide.now.facing.usable).toBe(true);
    }
  });

  it('a compass that needs calibration never gives a small error', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100, accuracy: 0 });
    expect(guide.now.facing).toMatchObject({ source: 'compass', level: 0 });
    expect(guide.now.facing.errDeg).toBeGreaterThan(55);
  });

  it('Android: doubts the arrow beside a speaker, where the field is too strong', async () => {
    await phone('android');
    const guide = await open();
    await hold(1_000, 10, { magHeading: 10 });
    const good = guide.now.facing.errDeg!;
    sample(4, { x: 90 });
    await hold(500, 10);
    expect(guide.now.facing.errDeg).toBeGreaterThan(good + 30);
  });

  it('no compass: no arrow while standing, then the arrow follows the walk', async () => {
    warnings.mockImplementation(() => {});
    h.noHeading = true;
    const guide = await open();
    await hold(5_500, 10);
    expect(guide.now.facing).toMatchObject({ source: 'none', hasCompass: false, errDeg: null });
    for (let i = 0; i < 5; i++) {
      await sendFix({ speed: 1.3, heading: 90 });
      await hold(1_000, 10);
    }
    expect(guide.now.heading.value?.deg).toBeCloseTo(90, 0);
    expect(guide.now.facing.source).toBe('walk');
    expect(guide.now.facing.errDeg).toBeGreaterThanOrEqual(25);
  });

  it.each(['ios', 'android'] as const)('no rotation sensor on %s: the compass moves the arrow smoothly, also over north and while it is silent', async (os) => {
    await phone(os);
    h.has = [4];
    const guide = await open();
    await hold(1_000, 0, { magHeading: 350 });
    expect(guide.now.heading.value?.deg).toBeCloseTo(350);
    h.compass.forEach((fn) => fn({ trueHeading: 20, magHeading: 20, accuracy: 3 }));
    await hold(40, 0);
    const between = guide.now.heading.value!.deg;
    expect(between > 350 || between < 20).toBe(true);
    await hold(3_000, 0);
    expect(guide.now.heading.value!.deg).toBeCloseTo(20, 0);
    expect(guide.now.facing.source).toBe('compass');
    await app('background');
    nothingRuns();
  });

  it('a compass that fails midway starts again after 10 s, and no arrow is sure until it speaks', async () => {
    warnings.mockImplementation(() => {});
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100 });
    expect(guide.now.facing.errDeg).toBeLessThanOrEqual(13);
    h.compassFails('strong magnet');
    expect(h.compass.size).toBe(0);
    await hold(500, 10);
    // 30 is the most that arrowTrust() ever calls sure.
    expect(guide.now.facing).toMatchObject({ usable: true, source: 'compass' });
    expect(guide.now.facing.errDeg).toBeGreaterThan(30);
    expect(guide.now.heading.value?.deg).toBeCloseTo(100);
    await hold(9_000, 10);
    expect(h.compassStarts).toBe(1);
    await hold(1_000, 10);
    expect(h.compassStarts).toBe(2);
    expect(guide.now.facing.errDeg).toBeGreaterThan(30);
    await hold(1_000, 10, { magHeading: 100 });
    expect(guide.now.facing.errDeg).toBeLessThanOrEqual(13);
    expect(guide.now.heading.value?.deg).toBeCloseTo(100);
  });

  it('a compass that failed at the start is tried every 10 s, with one line in the log, and used once it works', async () => {
    warnings.mockImplementation(() => {});
    h.noHeading = true;
    const guide = await open();
    await hold(61_000, 10);
    expect(h.compassStarts).toBe(7);
    expect(warnings).toHaveBeenCalledTimes(1);
    expect(guide.now.facing).toMatchObject({ source: 'none', hasCompass: false });
    h.noHeading = false;
    await hold(10_000, 10, { magHeading: 100 });
    expect(h.compass.size).toBe(1);
    expect(guide.now.heading.value?.deg).toBeCloseTo(100);
    expect(guide.now.facing).toMatchObject({ source: 'compass', hasCompass: true });
  });

  it('without a rotation sensor, a compass that fails leaves no arrow behind, only the walk', async () => {
    warnings.mockImplementation(() => {});
    await phone('android');
    h.has = [4];
    const guide = await open();
    await hold(1_000, 0, { magHeading: 100 });
    h.noHeading = true;
    h.compassFails('gone');
    await hold(6_000, 0);
    expect(guide.now.heading.value).toBeNull();
    expect(guide.now.facing).toMatchObject({ source: 'none', hasCompass: false, errDeg: null });
    await sendFix({ speed: 1.3, heading: 200 });
    await hold(20_000, 0);
    expect(guide.now.heading.value?.deg).toBeCloseTo(200);
    expect(guide.now.facing.source).toBe('walk');
  });

  it('tells React the truth also after the clock of the phone was set back', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100 });
    vi.setSystemTime(Date.now() - 600_000);
    await hold(500, 10, undefined, { roll: rad(180) });
    expect(guide.now.heading.value).toBeNull();
    expect(guide.now.facing).toMatchObject({ usable: false, errDeg: null });
  });

  it('says that there is no compass also after the clock of the phone was set back', async () => {
    warnings.mockImplementation(() => {});
    h.noHeading = true;
    const guide = await open();
    await hold(1_000, 10);
    vi.setSystemTime(Date.now() - 600_000);
    await hold(5_500, 10);
    expect(guide.now.facing.hasCompass).toBe(false);
  });

  it('gives React whole degrees of error, never fewer than there are', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100 });
    await hold(1_000, 10, { magHeading: 107 });
    const exact = guide.now.heading.value!.errDeg;
    expect(Number.isInteger(exact)).toBe(false);
    expect(guide.now.facing.errDeg).toBe(Math.ceil(exact));
  });

  it('does not count the empty sample that a new sensor starts with', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100 });
    h.lowPower = true;
    guide.update({});
    await wait(0);
    h.compass.forEach((fn) => fn({ trueHeading: 200, magHeading: 200, accuracy: 3 }));
    expect(guide.now.heading.value).toBeNull();
    await hold(200, 50, { magHeading: 200 });
    expect(guide.now.heading.value?.deg).toBeCloseTo(200);
  });

  it('forgets the walk once a compass that was silent speaks', async () => {
    await phone('android');
    h.has = [4];
    const guide = await open();
    await sendFix({ speed: 1.3, heading: 200 });
    await hold(200, 0);
    expect(guide.now.facing.source).toBe('walk');
    await hold(3_000, 0, { magHeading: 107, trueHeading: 100 });
    expect(guide.now.heading.value?.deg).toBeCloseTo(100, 0);
    expect(guide.now.facing.source).toBe('compass');
  });

  it('neither sensor: the arrow follows the last course and is never sure', async () => {
    await phone('android');
    h.has = [];
    const guide = await open();
    await hold(5_500, 0);
    expect(guide.now.heading.value).toBeNull();
    expect(guide.now.facing).toMatchObject({ usable: true, source: 'none', hasCompass: false });
    await sendFix({ speed: 1.3, heading: 200 });
    await hold(1_000, 0);
    expect(guide.now.heading.value?.deg).toBeCloseTo(200);
    expect(guide.now.facing).toMatchObject({ source: 'walk', hasCompass: false });
    expect(guide.now.facing.errDeg).toBeGreaterThanOrEqual(25);
  });

  it('takes no course from an old fix', async () => {
    await phone('android');
    h.has = [];
    const guide = await open();
    await sendFix({ speed: 1.3, heading: 200 }, 5_000);
    await hold(1_000, 0);
    expect(guide.now.heading.value).toBeNull();
  });

  it('without a rotation sensor, a walk does not replace a compass that works', async () => {
    await phone('android');
    h.has = [4];
    const guide = await open();
    await hold(1_000, 0, { magHeading: 100 });
    await sendFix({ speed: 1.3, heading: 200 });
    await hold(1_000, 0);
    expect(guide.now.heading.value?.deg).toBeCloseTo(100);
    expect(guide.now.facing.source).toBe('compass');
  });

  it('without a rotation sensor, the answer by hand stays when the compass was silent, and turns with it', async () => {
    await phone('android');
    h.has = [4];
    const guide = await open();
    await hold(1_000, 0, { magHeading: 100 });
    guide.now.faceIt(250);
    await hold(3_000, 0);
    await hold(3_000, 0, { magHeading: 120 });
    expect(guide.now.heading.value?.deg).toBeCloseTo(270, 0);
    expect(guide.now.facing.errDeg).toBeLessThanOrEqual(13);
  });

  it('without a rotation sensor, a clock that was set back ends the answer by hand for good', async () => {
    await phone('android');
    h.has = [4];
    const guide = await open();
    await hold(1_000, 0, { magHeading: 100 });
    guide.now.faceIt(250);
    await hold(3_000, 0);
    expect(guide.now.heading.value?.deg).toBeCloseTo(250, 0);
    vi.setSystemTime(Date.now() - 180_000);
    await hold(3_000, 0);
    expect(guide.now.heading.value?.deg).toBeCloseTo(100, 0);
    expect(guide.now.facing.errDeg).toBeGreaterThanOrEqual(15);
    // The clock is back at the time of the tap.
    await wait(180_000);
    await hold(3_000, 0);
    expect(guide.now.heading.value?.deg).toBeCloseTo(100, 0);
  });

  it('Android: a phone at rest, where the compass sends nothing, still has a compass', async () => {
    await phone('android');
    const guide = await open();
    await hold(8_000, 10);
    expect(guide.now.facing).toMatchObject({ source: 'compass', hasCompass: true });
  });

  it('tells React a new level when nothing else changed', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100 });
    guide.now.faceIt(100);
    await hold(1_000, 10, { magHeading: 100 });
    const before = guide.now.facing;
    await hold(1_000, 10, { magHeading: 100, accuracy: 0 });
    expect(guide.now.facing).toEqual({ ...before, level: 0 });
  });

  it('tells React a new source when nothing else changed', async () => {
    const guide = await open();
    await hold(400, 10);
    const faceDown = { roll: rad(180) };
    await hold(40, 10, undefined, faceDown);
    const before = guide.now.facing;
    expect(before).toMatchObject({ usable: false, source: 'none', level: 0 });
    await hold(20, 10, { magHeading: 100, accuracy: 0 }, faceDown);
    await hold(500, 10, undefined, faceDown);
    expect(guide.now.facing).toEqual({ ...before, source: 'compass' });
  });

  it('"Face it and tap" sets the direction by hand', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100, accuracy: 0 });
    guide.now.faceIt(250);
    await hold(500, 20);
    expect(guide.now.heading.value?.deg).toBeCloseTo(260);
    expect(guide.now.facing.errDeg).toBeLessThanOrEqual(13);
  });
});

describe('a walk with the screen in the pocket', () => {
  type V = [number, number, number];
  const turned = ([x, y, z]: V, axis: 'x' | 'y' | 'z', deg: number): V => {
    const [c, s] = [Math.cos(rad(deg)), Math.sin(rad(deg))];
    if (axis === 'x') return [x, c * y - s * z, s * y + c * z];
    if (axis === 'y') return [c * x + s * z, y, c * z - s * x];
    return [c * x - s * y, s * x + c * y, z];
  };
  /** The angles that both platforms give for a body that faces `body`. `tilt`: 0 flat, 90 upright, -90 top end down. */
  function angles(body: number, tilt: number, roll: number) {
    const place = (v: V) => turned(turned(turned(v, 'y', roll), 'x', tilt), 'z', -body);
    const [right, top, out] = [place([1, 0, 0]), place([0, 1, 0]), place([0, 0, 1])];
    return { yaw: -Math.atan2(top[0], top[1]), pitch: Math.asin(Math.max(-1, Math.min(1, top[2]))), roll: Math.atan2(-right[2], out[2]) };
  }
  const deg = (r: number) => wrap360((r * 180) / Math.PI);
  const wrap360 = (d: number) => ((d % 360) + 360) % 360;

  interface Way {
    os: 'ios' | 'android';
    /** Nobody documents what an iPhone compass measures from upside down. */
    compassBy?: 'body' | 'top';
    tilt: (s: number) => number;
    roll?: (s: number) => number;
    body?: (s: number) => number;
    compass?: { offDeg: number; accuracy: number };
    /** "Face it and tap" at this second. */
    tapAt?: number;
  }
  /**
   * 40 s straight to a stage in the north. Counts the pulses, and the changes of the words or the arrow, after 10 s, when
   * the guide has said what it had to say.
   */
  async function walkThere({ os, compassBy = 'body', tilt, roll = () => 0, body: bodyAt = () => 0, compass = { offDeg: 0, accuracy: 3 }, tapAt }: Way) {
    await phone(os);
    const { startWalk, stepGuide } = await import('../lib/guideWalk');
    const north = (m: number) => ({ ...HERE, latitude: HERE.latitude + m / 111_195 });
    const place = { key: 'stage:mesa', kind: 'stage' as const, name: 'Mesa', coord: north(280) } as Parameters<typeof startWalk>[0];
    const guide = await open();
    let walk = startWalk(place);
    let pulses = 0;
    let changes = 0;
    let shown = '';
    for (let i = 0; i < 2_000; i++) {
      const s = i / 50;
      await wait(20);
      const body = bodyAt(s);
      const a = angles(body, tilt(s), roll(s));
      // The zero of an iPhone is anywhere.
      sample(5, { ...a, yaw: a.yaw + (os === 'ios' ? 1 : 0) });
      if (i % 5 === 0) {
        const magHeading = wrap360((compassBy === 'top' ? deg(-a.yaw) : body) + compass.offDeg);
        h.compass.forEach((fn) => fn({ magHeading, trueHeading: magHeading, accuracy: compass.accuracy }));
      }
      if (s === tapAt) guide.now.faceIt(0);
      if (i % 50 === 0) await sendFix({ ...north(1.3 * s), speed: 1.3, heading: 0 });
      if (i % 5 !== 4) continue;
      const { fix, location, facing, heading } = guide.now;
      walk = stepGuide(walk, {
        t: Date.now(), place, lost: null, location, fix, self: fix && fix.coord, headingDeg: heading.value?.deg ?? null, facing, units: 'imperial', dayEndMs: null, clock: String,
      });
      if (!('facts' in walk.view)) throw new Error(`No way in "${walk.view.state}"`);
      const { trust, trouble } = walk.view.facts;
      const now = `${trust} ${trouble}`;
      if (s >= 10 && walk.cue) pulses += 1;
      if (s >= 10 && now !== shown) changes += 1;
      shown = now;
      if (i === 1_999) return { pulses, changes, trust, trouble, heading: heading.value };
    }
    throw new Error('The walk has no end');
  }
  /** The thigh swings the phone by `swing` with each step. */
  const pocket = (os: 'ios' | 'android', compassBy: 'body' | 'top', tilt: number, swing: number) => walkThere({
    os, compassBy, tilt: (s) => tilt + swing * Math.sin(s * 6 + 1), roll: (s) => 5 * Math.sin(s * 3), body: (s) => 8 * Math.sin(s * 6),
  });

  it.each([
    ['ios', 'body', -85, 6], ['ios', 'body', -105, 15], ['ios', 'top', -90, 15], ['android', 'body', -90, 15],
  ] as const)('%s, compass by %s, top end down at %d±%d: silent, and it says how to hold the phone', async (os, compassBy, tilt, swing) => {
    expect(await pocket(os, compassBy, tilt, swing)).toMatchObject({ pulses: 0, changes: 0, trust: 'none', trouble: 'hold' });
  });
  it.each([
    ['ios', 'body', 60, 25], ['ios', 'top', 75, 15], ['android', 'body', 88, 6],
  ] as const)('%s, compass by %s, top end up at %d±%d: sure of the way, with no pulse at each step', async (os, compassBy, tilt, swing) => {
    expect(await pocket(os, compassBy, tilt, swing)).toMatchObject({ pulses: 0, changes: 0, trust: 'sure', trouble: null });
  });
  it.each([
    ['ios', 'body', 90, 25], ['ios', 'body', -45, 25], ['android', 'body', 100, 15], ['android', 'body', -30, 15],
  ] as const)('%s, compass by %s, at %d±%d: no pulse at each step that hides the direction', async (os, compassBy, tilt, swing) => {
    expect((await pocket(os, compassBy, tilt, swing)).pulses).toBe(0);
  });

  it.each([['ios', 'body'], ['ios', 'top'], ['android', 'body']] as const)('%s, compass by %s: an arm that hangs for 4 s keeps the answer of "Face it and tap"', async (os, compassBy) => {
    const arm = (s: number) => (s > 12 && s < 16 ? -80 + 20 * Math.sin(s * 6) : 30);
    const { heading, trust } = await walkThere({ os, compassBy, tilt: arm, compass: { offDeg: 70, accuracy: 1 }, tapAt: 5 });
    expect(trust).toBe('sure');
    expect(heading!.deg).toBeCloseTo(0);
    expect(heading!.errDeg).toBeLessThan(16);
  });
  it.each([
    ['low at the hip, with each step', { tilt: (s: number) => -24 + 8 * Math.sin(s * 11) }, 'sure'],
    ['at the limit of top end down', { tilt: (s: number) => -31.3 + Math.sin(s * 9) }, 'none'],
    ['at the limit of its long side', { tilt: () => 0, roll: (s: number) => 58.2 + Math.sin(s * 9) }, 'none'],
    ['at the limit of face down', { tilt: (s: number) => 110.5 + Math.sin(s * 9) }, 'none'],
  ] as const)('the words and the arrow stay calm when the phone shakes %s', async (_, pose, trust) => {
    for (const os of ['ios', 'android'] as const) expect(await walkThere({ os, ...pose })).toMatchObject({ pulses: 0, changes: 0, trust });
  });
  it('keeps the wider door through short losses: 10 to 17 degrees off is no drift', async () => {
    expect(await walkThere({ os: 'ios', tilt: (s) => (s % 1 < 0.5 ? 20 : -80), body: (s) => (s < 6 ? 0 : 13.5 + 3.5 * Math.sin(s / 2)) })).toMatchObject({ pulses: 0, changes: 0, trust: 'sure' });
  });
});

describe('app in the background, or the screen off', () => {
  it('stops everything and goes on without a prompt', async () => {
    const guide = await open();
    await sendFix();
    await hold(1_000, 10, { magHeading: 100 });
    await app('inactive');
    everythingRuns();
    await app('background');
    nothingRuns();
    expect(guide.now.heading.value).toBeNull();
    const before = guide.renders;
    await wait(60_000);
    expect(guide.renders).toBe(before);
    await app('active');
    everythingRuns();
    expect(h.asked).toBe(1);
    expect(guide.now.fix).not.toBeNull();
  });

  it('forgets what it said about the direction, so the return starts without an old answer', async () => {
    const guide = await open();
    const start = guide.now.facing;
    await hold(1_000, 10, { magHeading: 100 });
    expect(guide.now.facing).not.toEqual(start);
    await app('background');
    expect(guide.now.facing).toEqual(start);
  });

  it('removes a compass watch that only became ready after the app left', async () => {
    let ready!: () => void;
    h.holdCompass = new Promise((r) => (ready = r));
    await open();
    await app('background');
    ready();
    await wait(0);
    nothingRuns();
  });

  it('does not start a failed compass again while the app is away', async () => {
    warnings.mockImplementation(() => {});
    await open();
    h.compassFails('strong magnet');
    await app('background');
    await wait(60_000);
    expect(h.compassStarts).toBe(1);
    nothingRuns();
  });

  it('learns north again, because an iPhone starts at a new zero, also after less than a second', async () => {
    const guide = await open();
    await hold(1_000, 10, { magHeading: 100 });
    await app('background');
    await app('active');
    await hold(200, 200);
    expect(guide.now.heading.value).toBeNull();
    await hold(200, 200, { magHeading: 100 });
    expect(guide.now.heading.value?.deg).toBeCloseTo(100);
  });

  it.each([
    ['Android, before the compass speaks', 'android', undefined],
    ['iPhone, while true north is unknown', 'ios', { magHeading: 40, trueHeading: -1 }],
  ] as const)('keeps the declination: %s', async (_, os, compass) => {
    await phone(os);
    const guide = await open();
    await hold(1_000, 40, { magHeading: 40, trueHeading: 33 });
    await app('background');
    await app('active');
    await hold(200, 40, compass);
    expect(guide.now.heading.value?.deg).toBeCloseTo(33);
  });

  it('forgets a position from before a long absence, and keeps a recent one', async () => {
    const guide = await open();
    await sendFix();
    await app('background');
    await wait(60_000);
    await app('active');
    expect(guide.now.location).toBe('ok');
    await app('background');
    await wait(3_600_000);
    await app('active');
    expect(guide.now.location).toBe('finding');
    expect(guide.now.fix).toBeNull();
  });

  it('removes a GPS watch that only became ready after the app left', async () => {
    let ready!: () => void;
    h.holdWatch = new Promise((r) => (ready = r));
    await open();
    await app('background');
    ready();
    await wait(0);
    nothingRuns();
  });

  it('does not start when it opens behind a locked screen', async () => {
    h.appState = 'background';
    await open();
    expect(h.asked).toBe(0);
    nothingRuns();
  });
});

describe('battery', () => {
  const lastGps = () => h.gpsStarts.at(-1);

  it('near: the best accuracy each second. Far: every 3 s, and still without a distance filter', async () => {
    const guide = await open({ distanceM: 200 });
    expect(lastGps()).toMatchObject({ accuracy: 'highest', timeInterval: 1_000, distanceInterval: 0 });
    guide.update({ distanceM: 1_000 });
    await wait(0);
    // A person who stands still far away must get fixes too, or the guide says "No GPS".
    expect(lastGps()).toMatchObject({ accuracy: 'high', timeInterval: 3_000, distanceInterval: 0 });
    expect(h.gps.size).toBe(1);
  });

  it('does not start the GPS again and again at the border', async () => {
    const guide = await open({ distanceM: 299 });
    for (const distanceM of [301, 299, 310, 298, 325]) guide.update({ distanceM });
    await wait(0);
    expect(h.gpsStarts).toHaveLength(1);
  });

  it.each(['lowPower', 'osLowPower'] as const)('low power (%s): slower GPS and a slower sensor', async (setting) => {
    const guide = await open();
    expect([...h.native.values()].find((s) => s.type === 5)!.interval).toBeLessThanOrEqual(11);
    h[setting] = true;
    guide.update({});
    await wait(0);
    expect(guide.now.lowPower).toBe(true);
    expect(lastGps()).toMatchObject({ accuracy: 'high', timeInterval: 2_000 });
    const rotation = [...h.native.values()].filter((s) => s.type === 5);
    expect(rotation).toHaveLength(1);
    expect(rotation[0]!.interval).toBeGreaterThanOrEqual(30);
    await hold(1_000, 10, { magHeading: 100 });
    expect(guide.now.heading.value?.deg).toBeCloseTo(100);
  });

  it('low power from the start, also behind a locked screen: never the fast sensor', async () => {
    h.lowPower = true;
    h.appState = 'background';
    await open();
    await app('active');
    expect([...h.native.values()].find((s) => s.type === 5)!.interval).toBeGreaterThanOrEqual(30);
  });

  it('gives React at most three changes a second in ten seconds of turning', async () => {
    const guide = await open();
    await hold(1_000, 0, { magHeading: 0 });
    const before = guide.renders;
    for (let s = 0; s < 100; s++) await hold(100, s * 20, { magHeading: (s * 31) % 360, accuracy: s % 4 });
    expect(guide.renders - before).toBeLessThanOrEqual(31);
    expect(guide.renders - before).toBeGreaterThan(3);
  });

  it('lets the screen sleep after 60 s without a turn or a step, and holds it again at a turn', async () => {
    await open();
    await hold(1_000, 10, { magHeading: 100 });
    await wait(55_000);
    expect(h.awake.size).toBe(1);
    await wait(10_000);
    expect(h.awake.size).toBe(0);
    await hold(100, 60);
    expect(h.awake.size).toBe(1);
  });

  it('holds the screen while the user walks straight ahead', async () => {
    await open();
    for (let i = 0; i < 90; i++) {
      await wait(1_000);
      await sendFix({ speed: 1.3, heading: 90, latitude: HERE.latitude + i / 1e5 });
    }
    expect(h.awake.size).toBe(1);
  });

  it.each([['null', null], ['0, as Android does without one', 0]])('holds it also when the GPS gives no speed: %s', async (_, speed) => {
    await open();
    // A cold GPS starts with a wide fix. 1.2e-5 degrees are 1.3 m.
    await sendFix({ speed, accuracy: 80 });
    for (let i = 1; i <= 150; i++) {
      await wait(1_000);
      await sendFix({ speed, latitude: HERE.latitude + i * 1.2e-5 });
      expect(h.awake.size).toBe(1);
    }
  });

  it.each([0.3, 0.45])('holds it during a slow walk through a crowd: %d m/s', async (speed) => {
    await open();
    for (let i = 1; i <= 180; i++) {
      await wait(1_000);
      await sendFix({ speed, latitude: HERE.latitude + (i * speed) / 111_195 });
      expect(h.awake.size).toBe(1);
    }
  });

  it('lets it sleep when a phone at rest reports a small speed', async () => {
    await open();
    for (let i = 0; i < 70; i++) {
      await wait(1_000);
      await sendFix({ speed: 0.3, latitude: HERE.latitude + (i % 2) * 9e-5 });
    }
    expect(h.awake.size).toBe(0);
  });

  it('lets it sleep when the position only trembles within its error', async () => {
    await open();
    for (let i = 0; i < 70; i++) {
      await wait(1_000);
      await sendFix({ speed: null, latitude: HERE.latitude + (i % 2) * 9e-5 });
    }
    expect(h.awake.size).toBe(0);
  });

  it('holds the screen at once when the user comes back after it slept', async () => {
    await open();
    await wait(70_000);
    expect(h.awake.size).toBe(0);
    await app('background');
    await app('active');
    expect(h.awake.size).toBe(1);
  });

  it('lets the screen sleep also after the clock of the phone was set back', async () => {
    await open();
    vi.setSystemTime(Date.now() - 3_600_000);
    await wait(70_000);
    expect(h.awake.size).toBe(0);
  });

  it('calls React at most once a second for the turns of a phone that spins', async () => {
    await open();
    await hold(1_000, 0, { magHeading: 0 });
    h.toReact = 0;
    for (let i = 0; i < 100; i++) await hold(100, i * 40);
    expect(h.toReact).toBeGreaterThan(5);
    expect(h.toReact).toBeLessThanOrEqual(10 + 31);
  });

  it('lets the screen sleep 20 s after the arrival', async () => {
    const guide = await open();
    guide.update({ phase: 'here' });
    await wait(15_000);
    expect(h.awake.size).toBe(1);
    await wait(10_000);
    expect(h.awake.size).toBe(0);
  });
});

describe('clean-up', () => {
  it.each(['ios', 'android'] as const)('unmount on %s leaves no watch, sensor, timer or listener', async (os) => {
    await phone(os);
    const guide = await open();
    await sendFix();
    await hold(500, 10, { magHeading: 100 });
    everythingRuns();
    expect(running()).toEqual(os === 'android' ? [4, 5] : [5]);
    guide.unmount();
    await wait(0);
    nothingRuns();
    expect(h.appListeners.size + h.mappers.size + h.frames.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('"End" stops everything', async () => {
    const guide = await open();
    guide.update({ enabled: false });
    await wait(0);
    nothingRuns();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('unmount during the start leaves nothing behind', async () => {
    const guide = react.mount<Inputs, Result>((p) => hook.useGuideSensors(p), { enabled: true, distanceM: null, phase: 'far' });
    guide.unmount();
    await wait(1_000);
    nothingRuns();
  });

  it('a covered guide does not switch off the sensor of the one on top', async () => {
    const below = await open();
    const top = await open();
    below.update({ enabled: false });
    await wait(0);
    below.update({ distanceM: 100 });
    await wait(0);
    below.unmount();
    expect(running()).toEqual([5]);
    expect(h.awake.size).toBe(1);
    await hold(1_000, 10, { magHeading: 100 });
    expect(top.now.heading.value?.deg).toBeCloseTo(100);
    top.unmount();
    await wait(0);
    nothingRuns();
  });

  it('the end of the guide on top does not let the screen sleep under the one below', async () => {
    const below = await open();
    const top = await open();
    top.unmount();
    await wait(0);
    expect(h.awake.size).toBe(1);
    below.update({ enabled: false });
    await wait(0);
    expect(h.awake.size).toBe(0);
  });
});
