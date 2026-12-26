import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE_LOCATION } from '@festie/shared/constants';
import type { GuideStart } from '../lib/guideRoute';
import { deviceUnits, useGuide, type UseGuideInput } from './useGuide';

/** There is no renderer in this node harness, so a small one runs the hooks in the order of React. */
const react = vi.hoisted(() => {
  type Fn = (...args: unknown[]) => unknown;
  interface Cell { v: unknown; deps?: unknown[]; cleanup?: unknown }
  interface Root { cells: Cell[]; i: number; dirty: boolean; effects: (() => void)[]; dead: boolean; renders: number; flush: () => void }
  let root: Root;
  let ids = 0;
  const cell = (first: () => unknown): Cell => (root.cells[root.i++] ??= { v: first() });
  const changed = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((x, i) => !Object.is(x, b[i]));
  const useRef = (v: unknown) => cell(() => ({ current: v })).v as { current: unknown };
  const useState = (first: unknown) => {
    const c = cell(() => (typeof first === 'function' ? (first as Fn)() : first));
    const own = root;
    const set = useRef(null);
    set.current ??= (v: unknown) => {
      const next = typeof v === 'function' ? (v as Fn)(c.v) : v;
      if (Object.is(next, c.v) || own.dead) return;
      c.v = next;
      own.dirty = true;
      queueMicrotask(own.flush);
    };
    return [c.v, set.current];
  };
  const memo = (make: Fn, deps: unknown[]) => {
    const c = cell(() => undefined);
    if (changed(c.deps, deps)) Object.assign(c, { v: make(), deps });
    return c.v;
  };
  const effect = (run: Fn, deps?: unknown[]) => {
    const c = cell(() => undefined);
    if (!changed(c.deps, deps)) return;
    root.effects.push(() => {
      (c.cleanup as Fn | undefined)?.();
      Object.assign(c, { deps, cleanup: run() });
    });
  };
  const useEffectEvent = (fn: Fn) => {
    const latest = useRef(fn);
    latest.current = fn;
    return (...args: unknown[]) => (latest.current as Fn)(...args);
  };
  const useSyncExternalStore = (subscribe: (tell: () => void) => Fn, get: () => unknown) => {
    const [, again] = useState(0) as [number, Fn];
    effect(() => subscribe(() => again((n: unknown) => (n as number) + 1)), []);
    return get();
  };
  const api = {
    useRef, useState, useEffectEvent, useSyncExternalStore, useMemo: memo, useEffect: effect,
    useCallback: (fn: Fn, deps: unknown[]) => memo(() => fn, deps),
    useId: () => cell(() => `:r${++ids}:`).v,
  };
  const mount = <P, R>(hook: (p: P) => R, first: P) => {
    let props = first;
    let result!: R;
    const own: Root = { cells: [], i: 0, dirty: true, effects: [], dead: false, renders: 0, flush: () => {} };
    let busy = false;
    own.flush = () => {
      if (busy || own.dead) return;
      busy = true;
      for (let n = 0; own.dirty; n++) {
        if (n > 50) throw new Error('The hook renders for ever');
        Object.assign(own, { dirty: false, i: 0, effects: [] });
        root = own;
        result = hook(props);
        own.renders += 1;
        for (const run of own.effects) run();
      }
      busy = false;
    };
    const render = () => {
      own.dirty = true;
      own.flush();
    };
    render();
    return {
      get now() { return result; },
      get renders() { return own.renders; },
      update: (next: Partial<P>) => {
        props = { ...props, ...next };
        render();
      },
      unmount: () => {
        own.dead = true;
        for (const c of own.cells) (c.cleanup as Fn | undefined)?.();
      },
    };
  };
  return { api, mount };
});

const h = vi.hoisted(() => {
  const state = {
    os: 'ios',
    appState: 'active',
    permission: 'granted',
    opened: [] as string[],
    openFails: false,
    said: [] as string[],
    felt: [] as string[],
    toasts: [] as string[],
    settings: 0,
    network: 0,
    faced: [] as number[],
    retries: 0,
    nudge: { send: vi.fn(), status: 'idle', message: null as string | null },
    sos: [] as unknown[],
    readOnly: false,
    enabled: [] as boolean[],
    sensors: {} as Record<string, unknown>,
    heading: { value: null as { deg: number; errDeg: number } | null },
    /** The reactions of the UI thread. The test runs them, as a new value would. */
    reactions: [] as (() => void)[],
    stores: {} as Record<'auth' | 'crew' | 'festival' | 'live' | 'moderation', Record<string, unknown>>,
  };
  return state;
});

vi.mock('react', () => react.api);
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: (line: string) => h.said.push(line) },
  AppState: { get currentState() { return h.appState; } },
  Linking: {
    openURL: (url: string) => {
      h.opened.push(url);
      return h.openFails ? Promise.reject(new Error('no app')) : Promise.resolve();
    },
    openSettings: async () => { h.settings += 1; },
  },
  Platform: { get OS() { return h.os; } },
}));
vi.mock('expo-location', () => ({
  getForegroundPermissionsAsync: async () => ({ status: h.permission }),
  enableNetworkProviderAsync: async () => { h.network += 1; },
}));
vi.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: (...a: unknown[]) => void, ...args: unknown[]) => fn(...args) }));
vi.mock('react-native-reanimated', () => ({
  Easing: { bezier: () => undefined },
  ReduceMotion: { Never: 'never' },
  withTiming: (to: number) => to,
  useSharedValue: (first: unknown) => {
    const made = { value: first, get: () => made.value, set: (v: unknown) => { made.value = v; } };
    return react.api.useRef(made).current;
  },
  useDerivedValue: (get: () => unknown) => ({ get value() { return get(); } }),
  useAnimatedReaction: (prepare: () => unknown, react_: (now: unknown) => void) => { h.reactions = [() => react_(prepare())]; },
}));
vi.mock('@festie/shared/hooks', () => ({ useActiveSos: () => h.sos, useFestivalReadOnly: () => h.readOnly, useNudge: () => h.nudge }));
vi.mock('@festie/shared/stores', () => {
  const store = (name: keyof typeof h.stores) => (select: (s: Record<string, unknown>) => unknown) => select(h.stores[name]);
  return {
    useAuthStore: store('auth'), useCrewStore: store('crew'), useFestivalDataStore: store('festival'), useLiveLocationStore: store('live'), useModerationStore: store('moderation'),
    useUIStore: { getState: () => ({ showToast: (line: string) => h.toasts.push(line) }) },
  };
});
vi.mock('./useHaptics', () => ({ haptic: (kind: string) => h.felt.push(kind) }));
vi.mock('./useGuideSensors', () => ({
  positionAt: (fix: { coord: object }) => fix.coord,
  useGuideSensors: ({ enabled }: { enabled: boolean }) => {
    h.enabled.push(enabled);
    return { ...h.sensors, heading: h.heading, retry: () => { h.retries += 1; }, faceIt: (deg: number) => h.faced.push(deg) };
  },
}));
// panelText() is real. What the panel draws is not needed here.
vi.mock('react-native-safe-area-context', () => ({}));
vi.mock('./useAnnounce', () => ({}));
vi.mock('./useReduceMotion', () => ({}));
vi.mock('./useTokens', () => ({ makeStyles: () => () => ({}) }));
vi.mock('../components/FestieIcon', () => ({ default: () => null }));
vi.mock('../components/IconButton', () => ({ default: () => null }));
vi.mock('../components/PressableScale', () => ({ default: () => null }));
vi.mock('../components/Sign', () => ({ default: () => null }));
vi.mock('../components/Button', () => ({ default: () => null }));
vi.mock('../components/DisplayWords', () => ({ default: () => null }));
vi.mock('../components/SosControl', () => ({ default: () => null }));

const T0 = Date.UTC(2027, 2, 6, 20);
const north = (m: number) => ({ latitude: 35 + m / 111_195, longitude: -86 });
const FACING = { usable: true, source: 'compass', hasCompass: true, level: 3, errDeg: 5 };
const iso = (ms: number) => new Date(ms).toISOString();

/** You stand so many metres north of the start, with a new fix. */
function stand(m: number) {
  h.sensors = { ...h.sensors, location: 'ok', fix: { coord: north(m), accuracyM: 5, t: Date.now(), speed: 1, course: 0 } };
}
function face(deg: number) {
  h.heading.value = { deg, errDeg: 5 };
  h.reactions[0]!();
}
const peer = (m = 200) => ({ userId: 'ben', username: 'ben', lat: north(m).latitude, lng: -86, accuracy: 5, capturedAt: iso(Date.now()), serverAt: iso(Date.now()) });

const mounted: { unmount: () => void }[] = [];
const onClose = vi.fn();
function open(start: GuideStart, over: Partial<UseGuideInput> = {}) {
  const guide = react.mount(useGuide, { start, focused: true, onClose, ...over });
  mounted.push(guide);
  return guide;
}
type Mounted = ReturnType<typeof open>;
/** Walks on with a new fix each second. */
async function walk(guide: Mounted, spots: number[]) {
  for (const m of spots) {
    stand(m);
    guide.update({});
    await vi.advanceTimersByTimeAsync(1_000);
  }
}
const title = (guide: Mounted) => guide.now.walk?.view.state;

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  onClose.mockClear();
  Object.assign(h, {
    os: 'ios', appState: 'active', permission: 'granted', opened: [], openFails: false, said: [], felt: [], toasts: [], settings: 0, network: 0, faced: [], retries: 0,
    sos: [], readOnly: false, enabled: [], nudge: { send: vi.fn(), status: 'idle', message: null }, heading: { value: null }, reactions: [],
    sensors: { facing: FACING, location: 'finding', fix: null, lowPower: false },
    stores: {
      auth: { user: { id: 'me' } },
      crew: {
        activeCrew: { id: 'c1' }, crewMembers: [{ userId: 'ben', name: 'Ben' }],
        meetingPoints: [{ id: 'm1', crew_id: 'c1', label: 'The big cactus', latitude: north(320).latitude, longitude: -86 }],
      },
      festival: {
        currentFestival: { id: 'f1', name: 'Fest', mapConfig: null }, sets: [], days: [],
        stages: [{ id: 'mesa', name: 'Mesa', color: '#ff0000', ...north(100) }, { id: 'dune', name: 'Dune', ...north(900) }],
      },
      live: { peers: {}, lostContact: {} },
      moderation: { blockedUserIds: [] },
    },
  });
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.useRealTimers();
});

describe('the way on the screen', () => {
  it('looks for you first, then leads you', async () => {
    const guide = open({ key: 'stage:mesa' });
    expect(guide.now.place?.name).toBe('Mesa');
    expect(title(guide)).toBe('finding');
    face(0);
    await walk(guide, [0]);
    expect(guide.now.walk).toMatchObject({ view: { state: 'go' }, trust: 'sure', onCourse: true });
    expect(guide.now.aims.distanceM.value).toBeCloseTo(100, 0);
    expect(guide.now.colors['stage:mesa']).toBe('#ff0000');
  });

  it('draws nothing new while nothing changed', async () => {
    const guide = open({ key: 'stage:mesa' });
    face(0);
    await walk(guide, [0]);
    const before = guide.renders;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(guide.renders).toBe(before);
  });

  it('changes a number at most three times a second', async () => {
    const guide = open({ key: 'stage:dune' });
    face(0);
    await walk(guide, [0]);
    const before = guide.renders;
    // A train, so that each step has a new number.
    for (let i = 1; i <= 20; i++) {
      stand(i * 25);
      guide.update({});
      await vi.advanceTimersByTimeAsync(100);
    }
    const byTheGuide = guide.renders - before - 20;
    expect(byTheGuide).toBeGreaterThanOrEqual(4);
    expect(byTheGuide).toBeLessThanOrEqual(6);
  });

  it('shows a new direction at once', async () => {
    const guide = open({ key: 'stage:mesa' });
    face(0);
    await walk(guide, [0]);
    face(120);
    await vi.advanceTimersByTimeAsync(100);
    expect(guide.now.walk?.onCourse).toBe(false);
  });

  it('leaves the arrow where it was through a short loss of direction, and has none after it', async () => {
    const guide = open({ key: 'stage:mesa' });
    face(8);
    await walk(guide, [0]);
    h.heading.value = null;
    h.reactions[0]!();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(guide.now.walk?.trust).toBe('sure');
    expect(guide.now.aims.heading.value).toBe(8);
    await vi.advanceTimersByTimeAsync(700);
    expect(guide.now.walk?.trust).toBe('none');
    expect(guide.now.aims.heading.value).toBeNaN();
  });

  it('turns the bearing the short way when the place changes sides of north', async () => {
    const guide = open({ name: 'Tent', coord: { latitude: 35.002, longitude: -86.0002 } });
    await walk(guide, [0]);
    const before = guide.now.aims.bearing.value;
    h.sensors = { ...h.sensors, fix: { coord: { latitude: 35, longitude: -86.0004 }, accuracyM: 5, t: Date.now(), speed: 1, course: 0 } };
    guide.update({});
    await vi.advanceTimersByTimeAsync(100);
    expect(Math.abs(guide.now.aims.bearing.value - before)).toBeLessThan(30);
  });

  it('takes no step in the background', async () => {
    const guide = open({ key: 'stage:mesa' });
    face(0);
    h.appState = 'background';
    await walk(guide, [0, 50, 95]);
    expect(title(guide)).toBe('finding');
    expect(h.felt).toEqual([]);
    h.appState = 'active';
    await vi.advanceTimersByTimeAsync(100);
    expect(title(guide)).not.toBe('finding');
  });

  it('stops its clock when it closes', () => {
    open({ key: 'stage:mesa' });
    mounted.pop()!.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the hand and the voice', () => {
  const ALL_THE_WAY = [...Array.from({ length: 12 }, (_, i) => 40 + i * 5), ...Array<number>(12).fill(100)];

  it('feels the way, and the flag gives its pulse when it lands', async () => {
    const guide = open({ key: 'stage:mesa' });
    face(0);
    await walk(guide, ALL_THE_WAY);
    expect(guide.now.beats).toBeGreaterThan(2);
    expect(guide.now.walk?.arrived?.walkedIn).toBe(true);
    expect(h.felt).not.toContain('success');
    guide.now.onLand();
    expect(h.felt).toContain('success');
  });

  it('is still under the open list, and the voice too', async () => {
    const guide = open({ key: 'stage:mesa' });
    face(0);
    await walk(guide, [0]);
    guide.now.act('change');
    await vi.advanceTimersByTimeAsync(0);
    expect(guide.now.sheetOpen).toBe(true);
    Object.assign(h, { felt: [], said: [] });
    await walk(guide, ALL_THE_WAY);
    expect(h.felt).toEqual([]);
    expect(h.said).toEqual([]);
  });

  it('leaves the first words to the panel, then says a new state', async () => {
    const guide = open({ key: 'stage:mesa' });
    face(0);
    expect(h.said).toEqual([]);
    await walk(guide, [0, 1, 2, 3]);
    expect(h.said.join(' ')).toMatch(/Straight ahead/);
    expect(h.said.length).toBeLessThan(3);
  });

  it('does not say the first words a second time while they stay', async () => {
    open({ key: 'stage:mesa' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.said).toEqual([]);
  });

  it('pulses twice, 140 ms apart, when you lose the way', async () => {
    const guide = open({ key: 'stage:dune' });
    face(0);
    await walk(guide, [0, 1, 2, 3]);
    h.felt = [];
    face(120);
    for (let ms = 0; h.felt.length === 0 && ms < 3_000; ms += 100) await vi.advanceTimersByTimeAsync(100);
    expect(h.felt).toEqual(['light']);
    await vi.advanceTimersByTimeAsync(139);
    expect(h.felt).toEqual(['light']);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.felt).toEqual(['light', 'light']);
  });
});

describe('another place', () => {
  it('says the new place, starts a new guide and can go back', async () => {
    const guide = open({ key: 'stage:mesa' });
    await walk(guide, [0]);
    guide.now.act('change');
    guide.now.pick('mp:m1');
    await vi.advanceTimersByTimeAsync(100);
    expect(h.said).toContain('Guiding you to The big cactus');
    expect(guide.now).toMatchObject({ place: { key: 'mp:m1' }, lastKey: 'stage:mesa', sheetOpen: false });
  });

  it('comes back to its first place when a button asks for that again, and else walks on', async () => {
    const guide = open({ key: 'stage:mesa' }, { visit: '1' });
    await walk(guide, [0, 20]);
    const before = guide.now.walk;
    guide.update({ start: { key: 'stage:mesa' }, visit: '2' });
    expect(guide.now.walk).toBe(before);
    guide.now.act('change');
    guide.now.pick('mp:m1');
    await vi.advanceTimersByTimeAsync(100);
    expect(guide.now.place?.key).toBe('mp:m1');
    guide.now.act('change');
    guide.update({ start: { key: 'stage:mesa' }, visit: '3' });
    await vi.advanceTimersByTimeAsync(100);
    expect(guide.now).toMatchObject({ place: { key: 'stage:mesa' }, sheetOpen: false });
  });

  it('opens the list for an unknown place, and the place when it loads', async () => {
    const guide = open({ key: 'stage:late' });
    expect(guide.now).toMatchObject({ place: null, sheetOpen: true });
    h.stores.festival = { ...h.stores.festival, stages: [{ id: 'late', name: 'Late', ...north(300) }] };
    guide.update({});
    await vi.advanceTimersByTimeAsync(100);
    expect(guide.now).toMatchObject({ place: { name: 'Late' }, sheetOpen: false });
  });

  it('closes the guide when the list closes without a place', () => {
    open(null).now.closeSheet();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks for no location before there is a place', async () => {
    h.permission = 'undetermined';
    open(null);
    await vi.advanceTimersByTimeAsync(200);
    expect(h.enabled).not.toContain(true);
  });

  it('measures the list for someone who allowed the location before', async () => {
    const guide = open(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.enabled.at(-1)).toBe(true);
    await walk(guide, [0]);
    expect(guide.now.self).toMatchObject({ coord: north(0), accuracyM: 5 });
  });
});

describe('a target that changes on the way', () => {
  it('says that a friend stopped, and leads again when they are back', async () => {
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open({ key: 'peer:ben' });
    await walk(guide, [0]);
    expect(title(guide)).toBe('go');
    expect(guide.now.nudge).toEqual({ status: 'idle', message: null });
    h.stores.live = { peers: {}, lostContact: {} };
    guide.update({});
    await vi.advanceTimersByTimeAsync(100);
    expect(guide.now.walk?.view).toMatchObject({ state: 'gone', name: 'Ben', onlyPosition: false });
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    guide.update({});
    await vi.advanceTimersByTimeAsync(100);
    expect(title(guide)).toBe('go');
  });

  it('turns the way to a friend into the way to their SOS, and tells when it ended', async () => {
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open({ key: 'peer:ben' });
    face(0);
    await walk(guide, [0]);
    h.sos = [{ crewId: 'c1', userId: 'ben', username: 'ben', raisedAt: iso(Date.now()), position: { lat: north(200).latitude, lng: -86, accuracy: 5, capturedAt: iso(Date.now()) } }];
    await walk(guide, [0]);
    expect(guide.now.place).toMatchObject({ key: 'sos:ben', kind: 'sos', name: 'Ben' });
    expect(title(guide)).toBe('go');
    expect(guide.now.nudge).toBeNull();
    h.sos = [];
    await walk(guide, [0]);
    expect(guide.now.place?.key).toBe('sos:ben');
    expect(title(guide)).toBe('gone');
  });

  it('offers the push only for a friend', async () => {
    const guide = open({ key: 'stage:mesa' });
    await walk(guide, [0]);
    expect(guide.now.crewId).toBe('c1');
    expect(guide.now.nudge).toBeNull();
  });

  it('shows a guest nothing of the crew that the phone still holds', async () => {
    h.stores.auth = { user: null };
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open(null);
    await vi.advanceTimersByTimeAsync(100);
    expect(guide.now.places.map((p) => p.key).sort()).toEqual(['stage:dune', 'stage:mesa']);
  });

  it('asks to close one time also when another screen covers it', async () => {
    const guide = open({ key: 'stage:mesa' });
    await walk(guide, [0]);
    guide.update({ focused: false });
    // A tapped push for another crew: the crew goes to null first, then the new one comes.
    h.stores.crew = { ...h.stores.crew, activeCrew: null };
    guide.update({});
    h.stores.crew = { ...h.stores.crew, activeCrew: { id: 'c2' } };
    guide.update({});
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes when the crew, the festival or the account changes, but not when they load', async () => {
    h.stores.crew = { ...h.stores.crew, activeCrew: null };
    const guide = open({ key: 'stage:mesa' });
    h.stores.crew = { ...h.stores.crew, activeCrew: { id: 'c1' } };
    guide.update({});
    expect(onClose).not.toHaveBeenCalled();
    h.stores.crew = { ...h.stores.crew, activeCrew: { id: 'c2' } };
    guide.update({});
    h.stores.auth = { user: null };
    guide.update({});
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('an area that nobody may enter', () => {
  const RED = '#FF5277';
  /** 60 m high, from `m` metres north of the start. */
  const area = (id: string, label: string, color: string, m: number) => ({
    type: 'Feature', properties: { id, label, color },
    geometry: { type: 'Polygon', coordinates: [[[-86.0005, north(m).latitude], [-85.9995, north(m).latitude], [-85.9995, north(m + 60).latitude], [-86.0005, north(m + 60).latitude], [-86.0005, north(m).latitude]]] },
  });
  const AREAS = [area('camp', 'Camping', '#3ad29f', 200), area('stop', 'No-go', RED, 400), area('unnamed', '', RED, 600), area('words', 'Closed for repairs', '#3ad29f', 800)];
  const setAreas = (features: object[]) => {
    h.stores.festival = { ...h.stores.festival, currentFestival: { id: 'f1', name: 'Fest', mapConfig: { version: 1, zones: { type: 'FeatureCollection', features } } } };
  };

  it('is not in "Where to?", with a name or without one', async () => {
    setAreas(AREAS);
    const guide = open(null);
    await walk(guide, [0]);
    expect(guide.now.places.filter((p) => p.kind === 'zone').map((p) => p.key)).toEqual(['zone:camp']);
  });

  it.each(['zone:stop', 'zone:unnamed', 'zone:words'])('opens "Where to?" for a link to %s', async (key) => {
    setAreas(AREAS);
    const guide = open({ key });
    face(0);
    await walk(guide, [0, 1]);
    expect(guide.now).toMatchObject({ place: null, walk: null, sheetOpen: true });
  });

  it('opens "Where to?" for an old link that knows only the point', async () => {
    setAreas(AREAS);
    const guide = open({ name: 'No-go', coord: north(430) });
    await walk(guide, [0]);
    expect(guide.now).toMatchObject({ place: null, sheetOpen: true });
    const camp = open({ name: 'Camping', coord: north(230) });
    await walk(camp, [0]);
    expect(camp.now.place?.key).toBe('zone:camp');
  });

  it('checks an old point again when the areas have loaded, and refuses each point inside', async () => {
    h.stores.festival = { ...h.stores.festival, currentFestival: null, stages: [] };
    const early = open({ name: 'Link', coord: north(410) });
    face(0);
    await walk(early, [0]);
    expect(title(early)).toBe('go');
    setAreas(AREAS);
    await walk(early, [1]);
    expect(early.now).toMatchObject({ place: null, walk: null, sheetOpen: true });
  });

  it('leads to an SOS, a meeting spot and a friend inside one, with a warning that is said one time', async () => {
    setAreas([area('stop', '', RED, 200)]);
    h.sos = [{ crewId: 'c1', userId: 'ann', username: 'Ann', raisedAt: iso(T0), position: { lat: north(230).latitude, lng: -86, accuracy: 5, capturedAt: iso(T0) } }];
    h.stores.live = { peers: { ben: peer(230) }, lostContact: {} };
    h.stores.crew = { ...h.stores.crew, meetingPoints: [{ id: 'm1', crew_id: 'c1', label: 'Tent', latitude: north(230).latitude, longitude: -86 }] };
    for (const start of [{ key: 'sos:ann' }, { key: 'mp:m1' }, { key: 'peer:ben' }, { name: 'Ann', coord: north(230) }]) {
      h.said = [];
      // With a position from the start, the words that take the focus have the warning already.
      h.sensors = { ...h.sensors, location: 'finding', fix: null };
      const guide = open(start);
      face(0);
      await walk(guide, [0, 1, 2, 3, 4]);
      expect(guide.now.walk).toMatchObject({ view: { state: 'go', facts: { noGo: true } }, trust: 'sure', onCourse: true });
      // Each turn is a new line.
      face(90);
      await walk(guide, [5, 6, 7, 8, 9]);
      face(0);
      await walk(guide, [10, 11, 12, 13, 14]);
      expect(h.said.length).toBeGreaterThanOrEqual(3);
      expect(h.said.filter((line) => line.includes('Inside a no-go area')), JSON.stringify(start)).toHaveLength(1);
      mounted.pop()!.unmount();
    }
  });

  it('says the warning when a friend walks into one, and not again when they come back to it', async () => {
    setAreas([area('stop', '', RED, 200)]);
    const guide = open({ key: 'peer:ben' });
    face(0);
    const friendAt = async (m: number) => {
      for (let s = 0; s < 6; s++) {
        h.stores.live = { peers: { ben: peer(m) }, lostContact: {} };
        await walk(guide, [0]);
      }
    };
    const warnings = () => h.said.filter((line) => line.includes('Inside a no-go area')).length;
    await friendAt(180);
    expect(warnings()).toBe(0);
    await friendAt(220);
    expect(warnings()).toBe(1);
    const lines = h.said.length;
    await friendAt(180);
    await friendAt(220);
    // Nothing at all: a friend at the edge would bring a line with each step.
    expect(h.said).toHaveLength(lines);
    expect(guide.now.walk?.view).toMatchObject({ facts: { noGo: true } });
  });

  it.each([1, 2, 4])('says one line more, not one for each crossing, while a friend walks along the edge and crosses it every %d s', async (every) => {
    const talk = async (features: object[]) => {
      setAreas(features);
      h.said = [];
      const guide = open({ key: 'peer:ben' });
      face(0);
      for (let s = 0; s < 60; s++) {
        h.stores.live = { peers: { ben: peer(Math.floor(s / every) % 2 ? 203 : 197) }, lostContact: {} };
        await walk(guide, [0]);
      }
      mounted.pop()!.unmount();
      return h.said;
    };
    const plain = await talk([]);
    const edge = await talk([area('stop', '', RED, 200)]);
    expect(edge.filter((line) => line.includes('Inside a no-go area')).length).toBeLessThanOrEqual(1);
    expect(edge.length).toBeLessThanOrEqual(plain.length + 1);
  });

  it('stops leading there when the area closes on the way, and does not offer it as the last place', async () => {
    setAreas([area('camp', 'Camping', '#3ad29f', 200)]);
    const guide = open({ key: 'zone:camp' });
    face(0);
    await walk(guide, [0]);
    expect(title(guide)).toBe('go');
    setAreas([area('camp', 'Camping', RED, 200)]);
    guide.update({});
    // Also with a fix inside it there is no arrival.
    await walk(guide, [100, 230, 231, 232, 233]);
    expect(guide.now.walk).toMatchObject({ view: { state: 'gone' }, arrived: null, cue: null });
    guide.now.act('change');
    guide.now.pick('stage:mesa');
    await vi.advanceTimersByTimeAsync(100);
    expect(guide.now.lastKey).toBe('zone:camp');
    expect(guide.now.places.map((p) => p.key)).not.toContain('zone:camp');
  });
});

describe('the privacy of friends', () => {
  it('never shows a friend whom you blocked, and ends the guide to them', async () => {
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open({ key: 'peer:ben' });
    await walk(guide, [0]);
    expect(title(guide)).toBe('go');
    expect(guide.now.nudge).not.toBeNull();
    h.stores.moderation = { blockedUserIds: ['ben'] };
    guide.update({});
    await vi.advanceTimersByTimeAsync(100);
    expect(title(guide)).toBe('gone');
    // No "Looking for you" to a person whom you blocked.
    expect(guide.now.nudge).toBeNull();
    expect(guide.now.places.map((p) => p.key)).not.toContain('peer:ben');
  });

  it('tells a friend whose position only got too old from one who stopped', async () => {
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open({ key: 'peer:ben' });
    await walk(guide, [0]);
    h.stores.live = { peers: {}, lostContact: { ben: 'Ben' } };
    guide.update({});
    await vi.advanceTimersByTimeAsync(100);
    expect(guide.now.walk?.view).toMatchObject({ state: 'gone', onlyPosition: true });
  });
});

describe('a friend on the move', () => {
  it('leads to where they are now, not to where they were', async () => {
    h.stores.live = { peers: { ben: peer(200) }, lostContact: {} };
    const guide = open({ key: 'peer:ben' });
    face(0);
    await walk(guide, [0, 0]);
    expect(guide.now.walk?.distanceM).toBeCloseTo(200, 0);
    for (const m of [230, 260, 300]) {
      h.stores.live = { peers: { ben: peer(m) }, lostContact: {} };
      await walk(guide, [0]);
    }
    expect(guide.now.walk?.distanceM).toBeCloseTo(300, 0);
    expect(guide.now.aims.distanceM.value).toBeCloseTo(300, 0);
    expect(guide.now.place?.coord.latitude).toBeCloseTo(north(300).latitude, 6);
  });

  it('is never called "stopped sharing" while they are only quiet, on the screen or by the voice', async () => {
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open({ key: 'peer:ben' });
    face(0);
    const view = async (seconds: number) => {
      await walk(guide, Array<number>(seconds).fill(0));
      return guide.now.walk?.view;
    };
    // The store has not moved Ben to lostContact yet.
    expect(await view(LIVE_LOCATION.STALE_MS / 1000 + 10)).toMatchObject({ state: 'gone', onlyPosition: true });
    h.stores.live = { peers: {}, lostContact: { ben: iso(T0) } };
    expect(await view(5)).toMatchObject({ state: 'gone', onlyPosition: true });
    expect(h.said.join(' ')).toContain('Lost contact with Ben');
    expect(h.said.join(' ')).not.toContain('stopped sharing');
  });
});

it('gives the list no position of yours while your location is off, although an old one is known', async () => {
  const guide = open(null);
  await walk(guide, [0]);
  expect(guide.now.self).not.toBeNull();
  h.sensors = { ...h.sensors, location: 'services-off' };
  guide.update({});
  await vi.advanceTimersByTimeAsync(1_000);
  expect(guide.now.self).toBeNull();
});

describe('time alone', () => {
  it('goes on with the distance and the voice after the phone clock was set back an hour', async () => {
    const guide = open({ key: 'stage:dune' });
    face(0);
    await walk(guide, [0, 1, 2, 3, 4, 5]);
    vi.setSystemTime(Date.now() - 3_600_000);
    h.said = [];
    await walk(guide, Array.from({ length: 150 }, (_, i) => 6 + i * 3));
    expect(guide.now.walk?.view).toMatchObject({ facts: { distanceM: expect.closeTo(447, -1) } });
    expect(h.said.join(' ')).toMatch(/to Dune/);
  });

  it('goes on with the beats, and arrives, after the phone clock was set back an hour', async () => {
    const guide = open({ key: 'stage:mesa' });
    face(0);
    await walk(guide, [40, 42, 44, 46, 48]);
    vi.setSystemTime(Date.now() - 3_600_000);
    const { beats } = guide.now;
    await walk(guide, [50, 51, 52, 53, 54, 55]);
    expect(guide.now.beats).toBeGreaterThan(beats + 2);
    vi.setSystemTime(Date.now() - 3_600_000);
    await walk(guide, [80, 100, 100, 100, 100]);
    expect(title(guide)).toBe('here');
  });

  it.each([100, 600, 900])('says a line that waited for %d ms when the phone clock was set back', async (ms) => {
    const guide = open({ key: 'stage:dune' });
    face(0);
    await walk(guide, [0, 1, 2, 3, 4, 5]);
    h.said = [];
    face(90);
    await vi.advanceTimersByTimeAsync(ms);
    expect(h.said).toEqual([]);
    vi.setSystemTime(Date.now() - 3_600_000);
    await walk(guide, [6, 7, 8, 9]);
    expect(h.said).toEqual([expect.stringContaining('Turn left')]);
  });

  it('ends the way to a friend whose position gets too old, without any new data', async () => {
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open({ key: 'peer:ben' });
    await walk(guide, [0]);
    expect(title(guide)).toBe('go');
    await vi.advanceTimersByTimeAsync(LIVE_LOCATION.STALE_MS + 5_000);
    expect(title(guide)).toBe('gone');
    expect(guide.now.places.map((p) => p.key)).not.toContain('peer:ben');
  });

  it('keeps the ages in the open list going between two reads of the data', async () => {
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open(null);
    await walk(guide, [0]);
    const age = () => guide.now.places.find((p) => p.key === 'peer:ben')!.ageMs!;
    const before = age();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(age() - before).toBeGreaterThanOrEqual(1_500);
  });

  it('says that the GPS is lost, although the word stays the same', async () => {
    const guide = open({ key: 'stage:dune' });
    face(20);
    // Rough from the start, so a lost GPS changes only the line of trouble.
    h.sensors = { ...h.sensors, facing: { ...FACING, level: 2, errDeg: 40 } };
    await walk(guide, [0, 1, 2, 3, 4]);
    const before = guide.now.walk?.view;
    expect(before).toMatchObject({ state: 'go', facts: { trust: 'rough', trouble: 'compass-unsure' } });
    h.said = [];
    await vi.advanceTimersByTimeAsync(20_000);
    expect(guide.now.walk?.view).toMatchObject({ state: 'go', facts: { trust: 'rough', trouble: 'old-fix' } });
    expect(h.said.join(' ')).toContain('No GPS for');
  });
});

describe('two guides', () => {
  it('gives the sensors to the newest, and back to the other one', async () => {
    const first = open({ key: 'stage:mesa' });
    expect(h.enabled.at(-1)).toBe(true);
    const second = open({ key: 'stage:dune' });
    h.enabled = [];
    first.update({});
    expect(h.enabled).toEqual([false]);
    second.update({ focused: false });
    h.enabled = [];
    first.update({});
    expect(h.enabled).toEqual([true]);
  });
});

describe('the buttons', () => {
  const ready = async () => {
    const guide = open({ key: 'stage:mesa' });
    await walk(guide, [0]);
    return guide;
  };

  it('opens the maps app, and says when that fails', async () => {
    const guide = await ready();
    h.openFails = true;
    guide.now.act('directions');
    await vi.advanceTimersByTimeAsync(0);
    expect(h.opened[0]).toMatch(/^https:\/\/maps\.google\.com\/\?q=35\.0/);
    expect(h.toasts).toEqual(["Couldn't open directions. Try again."]);
  });

  it('calls 911, and says how when the phone cannot', async () => {
    const guide = await ready();
    h.openFails = true;
    guide.now.act('call-911');
    await vi.advanceTimersByTimeAsync(0);
    expect(h.opened).toEqual(['tel:911']);
    expect(h.toasts[0]).toMatch(/Dial 911/);
  });

  it('mends the location: settings on an iPhone, the switch and a new try on Android', async () => {
    const guide = await ready();
    guide.now.act('settings');
    guide.now.act('turn-on-location');
    expect([h.settings, h.network]).toEqual([2, 0]);
    h.os = 'android';
    guide.now.act('turn-on-location');
    await vi.advanceTimersByTimeAsync(0);
    expect([h.settings, h.network, h.retries]).toEqual([2, 1, 1]);
    guide.now.act('retry');
    expect(h.retries).toBe(2);
  });

  it('gives the compass the bearing of the place that you face', async () => {
    const guide = await ready();
    guide.now.act('face-it');
    expect(Math.abs(h.faced[0]! % 360)).toBeLessThan(0.1);
  });

  it('nudges a friend, and pulses when it was sent', async () => {
    h.stores.live = { peers: { ben: peer() }, lostContact: {} };
    const guide = open({ key: 'peer:ben' });
    guide.now.act('nudge');
    expect(h.nudge.send).toHaveBeenCalledTimes(1);
    h.nudge = { ...h.nudge, status: 'sent' };
    guide.update({});
    expect(h.felt).toContain('success');
  });

  it('ends one time', async () => {
    const guide = await ready();
    guide.now.act('end');
    guide.now.act('end');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

it.each([['en-US', 'imperial'], ['de-DE', 'metric'], ['sr-Latn-RS', 'metric'], ['en', 'metric']])('measures for %s in %s units', (locale, units) => {
  expect(deviceUnits(locale)).toBe(units);
});
