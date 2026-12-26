// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { StackRouter } from 'expo-router/build/react-navigation/routers/StackRouter';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import type { GuideFacts } from '@festie/shared/utils/guideWords';
import GuideView, { landmarksFrom, offersFaceIt, outlineFrom } from '../components/guide/GuideView';
import type { GuidePanelView } from '../components/guide/GuidePanel';
import type { Guide } from '../hooks/useGuide';
import { read } from './read-source';

interface GuideStack {
  type: 'stack';
  stale: false;
  key: string;
  routeNames: string[];
  index: number;
  routes: { key: string; name: string }[];
}
const h = vi.hoisted(() => ({ guide: {} as Record<string, unknown>, asked: [] as unknown[], params: {} as Record<string, string>, focused: true, ownTop: 47, stack: null! as GuideStack }));
/** Draws a part as its name and the props that matter here. */
const part = vi.hoisted(() => (name: string, ...props: string[]) => function Part(given: Record<string, unknown>) {
  return createElement('i', null, `${[name, ...props.filter((p) => given[p] !== undefined).map((p) => `${p}=${JSON.stringify(given[p])}`)].join(' ')};`);
});
vi.mock('react', async (original) => ({
  ...(await original<object>()),
  // There is no layout in this node harness, so the free space is known from the start.
  useState: (first: unknown) => [first === null ? { width: 390, height: 460 } : typeof first === 'function' ? (first as () => unknown)() : first, () => {}],
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  View: ({ style, children }: { style?: unknown; children?: ReactNode }) => createElement('div', { title: JSON.stringify(style) }, children),
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: { children?: ReactNode }) => createElement('div', null, children) },
  Easing: { bezier: () => undefined }, useAnimatedStyle: () => ({}), useSharedValue: () => ({ get: () => 0, set: () => {} }), withTiming: (v: number) => v,
}));
vi.mock('react-native-safe-area-context', async () => {
  const { createContext, useContext } = await import('react');
  const Insets = createContext({ top: 47, bottom: 34 });
  // A provider measures the room of its own view, whatever the root says.
  return { useSafeAreaInsets: () => useContext(Insets), SafeAreaProvider: ({ children }: { children?: ReactNode }) => createElement(Insets, { value: { top: h.ownTop, bottom: 34 } }, children) };
});
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../hooks/useTokens', () => ({ makeStyles: () => () => ({}) }));
vi.mock('../hooks/useGuide', () => ({ useGuide: (input: unknown) => { h.asked.push(input); return h.guide; } }));
vi.mock('../components/guide/GuideRing', () => ({
  default: part('ring', 'aim'), GuideSpot: part('spot', 'kind', 'outline'), GuideLandmarks: part('landmarks', 'stages'),
  SPOT_FROM_M: 95, guideRingRadius: () => 150, useGuideTurn: () => ({}),
}));
vi.mock('../components/guide/GuideArrow', () => ({ default: part('arrow', 'aim') }));
vi.mock('../components/guide/GuideArrival', () => ({ default: part('arrival', 'walkedIn', 'fromDeg', 'filled') }));
vi.mock('../components/guide/GuidePictures', () => ({
  GuideDial: part('dial', 'bearingDeg'), GuideEight: part('eight'), GuideNear: part('near', 'errorM', 'sos'), GuidePerson: part('person', 'lost'), GuideSearch: part('search', 'searching'),
}));
vi.mock('../components/guide/GuidePanel', () => ({ default: part('panel', 'view', 'canFaceIt', 'crewId', 'face') }));
vi.mock('../components/guide/WhereToSheet', () => ({ default: part('sheet', 'visible') }));
vi.mock('expo-router', () => ({
  Stack: { Screen: part('screen', 'options') },
  useIsFocused: () => h.focused,
  useLocalSearchParams: () => h.params,
  useRoute: () => h.stack.routes.find((r) => r.name === 'compass'),
  useNavigation: () => ({ getState: () => h.stack, dispatch: (action: object) => navigate(action) }),
}));

/** The real router of the app, so an action without the right source closes the wrong screen here too. */
const router = StackRouter({}) as unknown as { getStateForAction: (stack: GuideStack, action: object, screens: object) => { state: GuideStack } | string | null };
const ROUTE_NAMES = ['(tabs)', 'compass', 'set/[setId]'];
function navigate(action: object) {
  const next = router.getStateForAction(h.stack, action, { routeNames: ROUTE_NAMES, routeParamList: {}, routeGetIdList: {} });
  if (next === null || typeof next === 'string') throw new Error(`The stack does not know ${JSON.stringify(action)}`);
  h.stack = next.state;
}
function openStack(first: string, ...above: string[]) {
  h.stack = { type: 'stack', stale: false, key: 'root', routeNames: ROUTE_NAMES, index: 0, routes: [{ key: 'first', name: first }] };
  for (const name of above) navigate({ type: 'PUSH', payload: { name } });
}
const screens = () => h.stack.routes.map((r) => r.name);

const SELF = { latitude: 35, longitude: -86 };
const north = (m: number) => ({ latitude: 35 + m / 111_195, longitude: -86 });
const place = (over: Partial<GuidePlace> = {}): GuidePlace => ({ key: 'mp:1', kind: 'meeting-point', name: 'The big cactus', coord: north(200), ...over });
const FACTS: GuideFacts = { kind: 'meeting-point', name: 'The big cactus', trust: 'sure', turn: 'ahead', cardinal: 'North', distanceM: 200, errorM: 8, trouble: null, fixAgeMs: 500, units: 'metric' };
const go = (facts: Partial<GuideFacts> = {}): GuidePanelView => ({ state: 'go', facts: { ...FACTS, ...facts } });

function guide(view: GuidePanelView, walk: object = {}, at: GuidePlace = place(), over: object = {}): Guide {
  return {
    place: at, places: [at], colors: {}, aims: {}, beats: 0, lowPower: false, crewId: 'c1', sheetOpen: false, lastKey: null, nudge: null, self: null, units: 'metric',
    walk: { view, trust: 'sure', onCourse: false, self: SELF, distanceM: 200, bearingDeg: 0, circleM: 30, arrived: null, ...walk }, ...over,
  } as unknown as Guide;
}
const draw = (now: Guide) => {
  h.guide = now as unknown as Record<string, unknown>;
  return renderToStaticMarkup(<GuideView start={{ key: 'mp:1' }} focused onClose={() => {}} />).split(/<[^>]*>/).join('').replace(/&quot;/g, '"') as string;
};
const picture = (now: Guide) => draw(now).split('panel')[0]!;

beforeEach(() => {
  Object.assign(h, { asked: [], params: {}, focused: true, ownTop: 47 });
  openStack('(tabs)', 'compass');
});

describe('the picture of each state', () => {
  const person = place({ key: 'peer:u2', kind: 'peer', name: 'Maya' });

  it('draws the spot, the ring, the stages and the arrow, from back to front', () => {
    expect(picture(guide(go())).match(/spot|ring|landmarks|arrow/g)).toEqual(['spot', 'ring', 'landmarks', 'arrow']);
  });

  it.each<[string, Guide, RegExp]>([
    ['no direction yet', guide(go({ trust: 'none', trouble: 'no-compass' }), { trust: 'none' }), /^dial bearingDeg=0;$/],
    ['a compass to calibrate', guide(go({ trust: 'none', trouble: 'calibrate' }), { trust: 'none' }), /^eight;$/],
    ['inside an area', guide(go({ trust: 'none' }), { trust: 'none', bearingDeg: NaN }), /^near errorM=30 sos=false;$/],
    ['close', guide({ state: 'near', facts: FACTS }), /^near errorM=30 sos=false;$/],
    ['walked in', guide({ state: 'here', facts: FACTS }, { arrived: { walkedIn: true, fromDeg: 12, wasOnCourse: true } }), /^arrival walkedIn=true fromDeg=12 filled=true;$/],
    ['opened at the place', guide({ state: 'here', facts: FACTS }, { arrived: { walkedIn: false, fromDeg: 0, wasOnCourse: false } }), /^arrival walkedIn=false fromDeg=0 filled=false;$/],
    ['with a friend', guide({ state: 'here', facts: FACTS }, { arrived: { walkedIn: true, fromDeg: 0, wasOnCourse: true } }, person), /^person;$/],
    ['a friend who stopped', guide({ state: 'gone', kind: 'peer', name: 'Maya', onlyPosition: false }, {}, person), /^person lost=true;$/],
    ['looking for you', guide({ state: 'finding', kind: 'peer', name: 'Maya' }), /^search searching=true;$/],
    ['no permission', guide({ state: 'no-permission', kind: 'peer', name: 'Maya' }), /^search searching=false;$/],
    ['location off', guide({ state: 'location-off', kind: 'peer', name: 'Maya' }), /^search searching=false;$/],
    ['no fix', guide({ state: 'no-fix' }), /^search searching=false;$/],
    ['far away', guide({ state: 'far', distanceM: 9_000, units: 'metric' }), /^search searching=false;$/],
    ['a spot without a position', guide({ state: 'no-spot', name: 'x' }), /^search searching=false;$/],
  ])('%s', (_name, now, expected) => expect(picture(now)).toMatch(expected));

  it('keeps the words, the SOS button of the panel and the list in every state', () => {
    for (const view of [go(), { state: 'no-fix' }, { state: 'no-permission', kind: 'peer', name: 'Maya' }] as GuidePanelView[]) {
      const html = draw(guide(view));
      expect(html).toContain('crewId="c1"');
      expect(html).toContain('sheet visible=false');
    }
  });

  it('has only the list without a place', () => {
    expect(draw({ ...guide(go()), place: null, walk: null, sheetOpen: true } as Guide)).toBe('sheet visible=true;');
  });

  it('fills the arrow red for an SOS and saves the light on a low battery', () => {
    const sos = guide(go(), {}, place({ key: 'sos:u3', kind: 'sos' }), { lowPower: true });
    expect(picture(sos)).toContain('arrow aim={"trust":"sure","onCourse":false,"lowPower":true,"sos":true}');
  });
});

describe('the ground around you', () => {
  it('draws an area in metres from you, only when it is close', () => {
    const rings: [number, number][][] = [[[-86, 35], [-86, 35 + 50 / 111_195], [-86 + 0.001, 35]]];
    const [first, second, third] = outlineFrom(SELF, rings)[0]!;
    expect([...first!, ...second!].map(Math.round)).toEqual([0, 0, 0, 50]);
    expect(third![0]).toBeCloseTo(111.195 * Math.cos((35 * Math.PI) / 180), 1);
    const area = place({ key: 'zone:1', kind: 'zone', rings } as Partial<GuidePlace>);
    expect(picture(guide(go(), { distanceM: 80 }, area))).toContain('outline=');
    expect(picture(guide(go(), { distanceM: 120 }, area))).not.toContain('outline=');
  });

  it('names the closest stages, not the target and not one that you stand at', () => {
    const stage = (key: string, m: number) => place({ key, kind: 'stage', name: key, coord: north(m) });
    const places = [stage('far', 500), stage('target', 200), stage('close', 100), stage('beside', 3), place({ key: 'mp:2' })];
    const marks = landmarksFrom(SELF, { places, place: stage('target', 200), colors: { close: '#f00' } });
    expect(marks.map((m) => m.id)).toEqual(['close', 'far']);
    expect(marks[0]).toMatchObject({ name: 'close', color: '#f00' });
  });
});

describe('"Face it and tap"', () => {
  const offers = (facts: Partial<GuideFacts>, free = 400, walk: object = {}, at?: GuidePlace) => offersFaceIt(guide(go(facts), walk, at), free, false);

  it('is there only when the compass is the trouble and the place is in sight', () => {
    expect(offers({ trouble: 'calibrate' })).toBe(true);
    expect(offers({ trouble: 'compass-unsure' })).toBe(true);
    expect(offers({ trouble: 'gps-wide' })).toBe(false);
    expect(offers({ trouble: 'hold' })).toBe(false);
    expect(offers({ trouble: 'calibrate' }, 400, { distanceM: 401 })).toBe(false);
    expect(offers({ trouble: 'calibrate' }, 400, {}, place({ kind: 'zone' }))).toBe(false);
  });

  it('leaves the arrow its room, and does not flicker at the edge', () => {
    const weak = guide(go({ trouble: 'compass-unsure' }));
    expect(offersFaceIt(weak, 250, false)).toBe(false);
    expect(offersFaceIt(weak, 250, true)).toBe(true);
    expect(offersFaceIt(weak, 190, true)).toBe(false);
  });
});

describe('the route', () => {
  const visit = async () => {
    const { default: GuideScreen } = await import('../app/compass');
    h.guide = guide(go()) as unknown as Record<string, unknown>;
    const html: string = renderToStaticMarkup(<GuideScreen />);
    return { ...(h.asked.at(-1) as { start: unknown; focused: boolean; onClose: () => void }), html };
  };

  it.each<[string, Record<string, string>, unknown]>([
    ['a place key', { to: 'stage:mesa' }, { key: 'stage:mesa' }],
    ['an old meeting link', { mpId: 'm1' }, { key: 'mp:m1' }],
    ['an old friend link', { peer: 'u2' }, { key: 'peer:u2' }],
    ['no target', {}, null],
  ])('opens the guide for %s', async (_name, params, start) => {
    h.params = params;
    expect(await visit()).toMatchObject({ start, focused: true });
  });

  it('takes a second tap on the same SOS itself, and hears of it', async () => {
    openStack('(tabs)');
    for (const at of ['1', '2']) {
      navigate({ type: 'NAVIGATE', payload: { name: 'compass', params: { to: 'sos:u2', at } } });
      h.params = { to: 'sos:u2', at };
      expect(await visit()).toMatchObject({ start: { key: 'sos:u2' }, visit: at });
    }
    expect(screens()).toEqual(['(tabs)', 'compass']);
  });

  it('tells the guide when another screen covers it, so the sensors rest', async () => {
    h.focused = false;
    expect(await visit()).toMatchObject({ focused: false });
  });

  it('goes back to the screen that opened it', async () => {
    openStack('(tabs)', 'set/[setId]', 'compass');
    (await visit()).onClose();
    expect(screens()).toEqual(['(tabs)', 'set/[setId]']);
  });

  it('closes only itself under another screen, and that screen stays', async () => {
    openStack('(tabs)', 'compass', '(tabs)', 'set/[setId]');
    const above = h.stack.routes.slice(2);
    (await visit()).onClose();
    expect(screens()).toEqual(['(tabs)', '(tabs)', 'set/[setId]']);
    expect(h.stack.routes.slice(1)).toEqual(above);
    expect(h.stack.index).toBe(2);
  });

  it('leaves the Lineup in its place when a link opened it first, also under another screen', async () => {
    openStack('compass');
    (await visit()).onClose();
    expect(screens()).toEqual(['(tabs)']);
    openStack('compass', 'set/[setId]');
    (await visit()).onClose();
    expect(screens()).toEqual(['(tabs)', 'set/[setId]']);
  });

  it('keeps clear of the status bar by its own place on the screen, so a page sheet has no empty band', async () => {
    const free = async () => /marginTop&quot;:(\d+)/.exec((await visit()).html)?.[1];
    expect(await free()).toBe('47');
    h.ownTop = 0;
    expect(await free()).toBe('0');
  });
});

describe('the doors', () => {
  it.each(['app/set/[setId].tsx', 'app/festival-mode.tsx', 'components/CrewMeetingPoints.tsx', 'components/CrewSos.tsx', 'app/compass.tsx'])('%s has nothing of the old compass', (file) => {
    expect(read(file)).not.toMatch(/MeetingPointCompass|compassHref|lib\/compass'|mpId/);
  });
});
