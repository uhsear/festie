import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import { DOCK_NOW, dockPeer, dockSos, mapDockInput } from '@festie/shared/test-fixtures/mapDockInput';
import type { PeerLocation } from '@festie/shared/types';
import type { Coord, GeoState } from '@festie/shared/utils';
import { buildMapDock, type DockAction, type MapDockInput, type MapDockModel, type MapView } from '@festie/shared/utils/mapDock';

import { readGuideStart } from '../../lib/guideRoute';
import FestivalMap from './FestivalMap';

const react = await vi.hoisted(async () => (await import('../../__tests__/mini-react')).miniReact());
const h = vi.hoisted(() => ({
  os: 'ios',
  /** What differs from the fixture's evening. */
  data: {} as object,
  ended: false,
  screenReader: false,
  geo: { fix: null as unknown, geoState: 'on' as string },
  locate: vi.fn(),
  openSettings: vi.fn(),
  options: null as null | { auto: boolean; precise: boolean },
  phase: 'ready' as string,
  streets: true,
  hears: {} as Record<string, (...args: never[]) => void>,
  covers: [] as { l: number; t: number; r: number; b: number }[],
  calls: [] as unknown[][],
  scripts: [] as string[],
  back: new Set<() => boolean>(),
  heading: null as null | boolean,
  push: vi.fn(),
  navigate: vi.fn(),
  openURL: vi.fn(async (_url: string) => {}),
  endShare: vi.fn(),
  saveMap: vi.fn(),
  toast: vi.fn(),
  focused: true,
  tap: vi.fn(),
  focus: vi.fn(),
}));

vi.mock('react', async (real) => ({ ...(await real<object>()), ...react.api }));
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {}, setAccessibilityFocus: h.focus },
  BackHandler: {
    addEventListener: (_: string, fn: () => boolean) => {
      h.back.add(fn);
      return { remove: () => h.back.delete(fn) };
    },
  },
  Linking: { openURL: h.openURL },
  Platform: {
    get OS() {
      return h.os;
    },
  },
  View: 'View',
  findNodeHandle: () => 7,
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
}));
vi.mock('expo-router', () => ({
  router: { push: h.push, navigate: h.navigate },
  useFocusEffect: (effect: () => (() => void) | undefined) => react.api.useEffect(effect, [effect]),
  useIsFocused: () => h.focused,
}));
vi.mock('@festie/shared/hooks', () => ({ useFestivalEnded: () => h.ended }));
vi.mock('@festie/shared/stores', () => ({
  useFestivalModeStore: (pick: (s: object) => unknown) => pick({ lowPowerMode: false }),
  useLiveLocationStore: { getState: () => ({ endShare: h.endShare }) },
  useUIStore: { getState: () => ({ showToast: h.toast }) },
}));
vi.mock('../../hooks/useAnnounce', () => ({ useAnnounceIos: () => {} }));
vi.mock('../../hooks/useHaptics', () => ({ useHaptics: () => ({ tap: h.tap }) }));
vi.mock('../../hooks/useTokens', () => ({ makeStyles: () => () => ({}) }));
vi.mock('../../hooks/useMapLocation', () => ({
  useMapHeading: (on: boolean) => {
    h.heading = on;
  },
  useMapLocation: (options: { auto: boolean; precise: boolean }) => {
    h.options = options;
    return { ...h.geo, locate: h.locate, openSettings: h.openSettings };
  },
}));
vi.mock('../../hooks/useMapModel', () => ({
  useMapModel: ({ view, location, sosList, peers, asked }: { view: MapView; location: { fix: MapDockInput['fix']; geoState: GeoState } } & Record<string, never>) => {
    const input = mapDockInput({ ...h.data, view, fix: location.fix, location: location.geoState, sos: sosList, peers, asked, screen: { width: 390, height: 844, textScale: 1, sosInDock: true } });
    return { model: buildMapDock(input), input, sosInDock: true, saveMap: h.saveMap };
  },
}));
const page = { call: (...call: unknown[]) => void h.calls.push(call), run: (script: string) => void h.scripts.push(script) };
vi.mock('../../hooks/useMapPage', () => ({
  useMapPage: ({ covers, ...input }: { covers: typeof h.covers }) => {
    Object.assign(h, { covers, hears: input });
    return { canvas: 'the map', page: h.phase === 'loading' ? null : page, phase: h.phase, streets: h.streets, retry: () => {} };
  },
}));
vi.mock('../Button', () => ({ default: 'Button' }));
vi.mock('../EmptyState', () => ({ default: 'EmptyState' }));
vi.mock('../SosControl', () => ({ SOS_CLEARANCE: 72, SOS_CONTROL_SIZE: 64, useScreenReaderEnabled: () => h.screenReader }));
vi.mock('./MapDock', () => ({ default: 'MapDock' }));
vi.mock('./MapHeader', () => ({ default: 'MapHeader' }));
vi.mock('../Sign', () => ({ default: 'Sign' }));
vi.mock('./MapOverlay', () => ({ LocateButton: 'LocateButton', MapNote: 'MapNote', MapState: 'MapState' }));

type Props = Parameters<typeof FestivalMap>[0];
type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object') return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}

const evening = mapDockInput();
const here = evening.fix;
const spot = (d: number): Coord => ({ latitude: 41.87 + d, longitude: -87.62 });

function open(more: Partial<Props> = {}) {
  const onMapPress = vi.fn();
  const onSetMeetingPoint = vi.fn();
  const map = react.mount(FestivalMap, {
    festival: { ...evening.festival, stages: evening.stages } as Props['festival'],
    crewId: 'c1',
    readOnly: false,
    meetingPoints: [...evening.meetingPoints],
    peers: [...evening.peers],
    sosList: [],
    onAddCrew: vi.fn(),
    onMapPress,
    onSetMeetingPoint,
    focusStage: null,
    onFocusHandled: vi.fn(),
    tabBarInset: 0,
    sos: null,
    ...more,
  });
  const all = () => elements(map.now);
  const one = (type: string, testID?: string) => all().find((e) => e.type === type && (!testID || e.props.testID === testID));
  const dock = () => one('MapDock')!.props as unknown as { model: MapDockModel; onAct: (a: DockAction) => void; onClose: () => void; onHeight: (px: number) => void };
  return {
    map, one, dock, onMapPress, onSetMeetingPoint,
    view: () => dock().model.view,
    act: (action: DockAction) => map.act(() => dock().onAct(action)),
    pick: (kind: string, ...ids: string[]) => map.act(() => h.hears.onPick!(ids as never, kind as never)),
    /** Android's Back: true when the map took it. */
    back: () => {
      let took = false;
      map.act(() => {
        took = [...h.back].reverse().some((fn) => fn());
      });
      return took;
    },
  };
}
const called = (name: string) => h.calls.filter(([call]) => call === name).map(([, ...args]) => args);

beforeEach(() => {
  vi.clearAllMocks();
  h.back.clear();
  Object.assign(h, {
    os: 'ios', data: {}, ended: false, focused: true, screenReader: false, options: null, phase: 'ready', streets: true, calls: [], scripts: [], heading: null,
    geo: { fix: here, geoState: 'on' },
  });
});

describe('the position', () => {
  it('is never asked for when the map opens, and starts alone only while the festival runs', () => {
    h.geo = { fix: null, geoState: 'idle' };
    const { map } = open();
    expect(h.locate).not.toHaveBeenCalled();
    expect(h.options).toEqual({ auto: true, precise: false });
    h.ended = true;
    map.update();
    expect(h.options!.auto).toBe(false);
  });

  it('is asked for by the button, and the first one brings the map there once', () => {
    h.geo = { fix: null, geoState: 'idle' };
    const { map, one } = open();
    map.act(() => (one('Button', 'map-locate')!.props.onPress as () => void)());
    expect(h.locate).toHaveBeenCalledOnce();
    expect(called('show')).toEqual([]);
    h.geo = { fix: here, geoState: 'on' };
    map.update();
    expect(called('show')).toEqual([[{ points: [expect.objectContaining({ latitude: here!.latitude })], maxZoom: 17.2 }]]);
    map.update();
    expect(called('show')).toHaveLength(1);
  });

  it('uses the precise way only with an open card or for a while after the button', () => {
    vi.useFakeTimers();
    try {
      const { map, one, pick } = open();
      expect(h.options!.precise).toBe(false);
      pick('stage', 'stage:main');
      expect(h.options!.precise).toBe(true);
      map.act(() => h.hears.onEmpty!());
      expect(h.options!.precise).toBe(false);
      map.act(() => (one('LocateButton')!.props.onPress as () => void)());
      expect(h.options!.precise).toBe(true);
      vi.advanceTimersByTime(30_000);
      map.update();
      expect(h.options!.precise).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('far away has no locate button, because the map there is empty', () => {
    h.geo = { fix: { ...spot(1), accuracyM: 20, atMs: DOCK_NOW }, geoState: 'on' };
    const { one, dock } = open();
    expect(one('LocateButton')).toBeUndefined();
    expect(JSON.stringify(dock().model.line)).toContain('from the festival');
  });
});

describe('one tap, one card', () => {
  it.each([
    ['stage', 'stage:main', { kind: 'stage', id: 'main' }, false],
    ['place', 'place:w1', { kind: 'place', id: 'w1' }, false],
    ['meet', 'meet:totem', { kind: 'meet', id: 'totem' }, false],
    ['face', 'peer:maya', { kind: 'friend', id: 'maya' }, true],
  ] as const)('a tap on a %s opens it', (kind, id, view, taps) => {
    const map = open();
    map.pick(kind, id);
    expect(map.view()).toEqual(view);
    expect(h.tap).toHaveBeenCalledTimes(taps ? 1 : 0);
    expect(called('keepView')).toHaveLength(1);
    // The page waits for the height of the card, which the dock tells later.
    expect(called('show')).toEqual([[map.dock().model.frame, true]]);
  });

  it('a second card keeps the view that the person left, and closing brings it back', () => {
    const map = open();
    map.pick('stage', 'stage:main');
    map.pick('stage', 'stage:forest');
    expect(called('keepView')).toHaveLength(1);
    expect(called('back')).toHaveLength(0);
    map.map.act(() => map.dock().onClose());
    expect(called('back')).toHaveLength(1);
    // A screen reader goes back to the mark that opened the card.
    expect(called('focus')).toEqual([['stage:forest']]);
    expect(h.focus).toHaveBeenCalled();
  });

  it('closes a friend who stopped sharing', () => {
    const map = open();
    map.pick('face', 'peer:maya');
    map.map.update({ peers: evening.peers.filter((p) => p.userId !== 'maya') });
    expect(map.view()).toEqual({ kind: 'rest' });
    map.map.update({ peers: [...evening.peers] });
    expect(map.view(), 'the friend shares again, and no card opens by itself').toEqual({ kind: 'rest' });
  });

  it('opens the stage of a link once', () => {
    const onFocusHandled = vi.fn();
    const map = open({ focusStage: 'hill', onFocusHandled });
    expect(map.view()).toEqual({ kind: 'stage', id: 'hill' });
    expect(onFocusHandled).toHaveBeenCalledOnce();
    map.map.act(() => map.dock().onClose());
    map.map.update({ focusStage: null });
    expect(map.view()).toEqual({ kind: 'rest' });
    expect(open({ focusStage: 'gone' }).view()).toEqual({ kind: 'rest' });
  });
});

describe("Android's Back", () => {
  it.each([
    ['a card', { kind: 'stage', id: 'main' }],
    ['the list', { kind: 'list' }],
    ['the crew', { kind: 'crew' }],
    ['a new meeting point', { kind: 'placing' }],
  ] as [string, MapView][])('closes %s, and only then leaves the tab', (_name, view) => {
    const map = open();
    expect(map.back()).toBe(false);
    map.act({ do: 'view', view });
    expect(map.view()).toEqual(view);
    expect(map.back()).toBe(true);
    expect(map.view()).toEqual({ kind: 'rest' });
    expect(map.back()).toBe(false);
  });
});

describe('an SOS', () => {
  it('comes into view once, again when it is raised again, and never while a card is open', () => {
    const { map, act } = open();
    const maya = dockSos('maya', 'Maya Cruz');
    map.update({ sosList: [maya] });
    expect(called('show')).toEqual([[{ points: [expect.objectContaining({ id: 'maya' })], maxZoom: 16 }]]);
    // It moves: the person keeps the map.
    map.update({ sosList: [{ ...maya, position: { ...maya.position!, lat: maya.position!.lat + 0.001 } }] });
    expect(called('show')).toHaveLength(1);
    map.update({ sosList: [] });
    map.update({ sosList: [maya] });
    expect(called('show')).toHaveLength(2);
    act({ do: 'view', view: { kind: 'stage', id: 'main' } });
    h.calls.length = 0;
    map.update({ sosList: [maya, dockSos('jo', 'Jo Park')] });
    expect(called('show')).toEqual([]);
  });

  it('of your own never moves the map', () => {
    const { map } = open();
    map.update({ sosList: [dockSos('me', 'Me')] });
    expect(called('show')).toEqual([]);
    map.update({ sosList: [dockSos('me', 'Me'), dockSos('maya', 'Maya Cruz')] });
    expect(called('show')).toEqual([[{ points: [expect.objectContaining({ id: 'maya' })], maxZoom: 16 }]]);
  });

  it('calls 911 from its card', () => {
    open().act({ do: 'call-911' });
    expect(h.openURL).toHaveBeenCalledWith('tel:911');
  });
});

describe('what is open goes away', () => {
  const maya = dockSos('maya', 'Maya Cruz');
  const withCall = (peers: PeerLocation[]) => {
    const map = open({ peers, sosList: [maya] });
    map.pick('sos', 'sos:maya');
    expect(map.dock().model.card?.title).toBe('Maya Cruz');
    return map;
  };

  it('an SOS: says that it ended, and closes the card of who does not share', () => {
    h.data = { members: [{ userId: 'maya', name: 'Maya Cruz' }] };
    const map = withCall([]);
    map.map.update({ sosList: [] });
    expect(h.toast).toHaveBeenCalledExactlyOnceWith('SOS ended');
    expect(map.view()).toEqual({ kind: 'rest' });
  });

  it('an SOS of a friend who shares: says that it ended, and the card is about the friend', () => {
    const map = withCall([...evening.peers]);
    map.map.update({ sosList: [] });
    expect(h.toast).toHaveBeenCalledExactlyOnceWith('SOS ended');
    expect(map.dock().model.card).toMatchObject({ title: 'Maya Cruz', main: { label: 'Guide me' } });
  });

  it.each([
    ['stage', 'stage:main', { stages: [] }],
    ['meet', 'meet:totem', { meetingPoints: [] }],
  ] as const)('a %s: says that it is gone from the map, once', (kind, id, data) => {
    const map = open();
    map.pick(kind, id);
    const name = map.dock().model.card!.title;
    h.data = data;
    map.map.update();
    map.map.update();
    expect(h.toast).toHaveBeenCalledExactlyOnceWith(`${name} is gone from the map`);
    expect(map.view()).toEqual({ kind: 'rest' });
  });

  it('says nothing about another crew, and nothing under another screen', () => {
    const map = withCall([]);
    map.map.update({ crewId: 'c2', sosList: [] });
    expect(map.view()).toEqual({ kind: 'rest' });
    const covered = withCall([]);
    h.focused = false;
    covered.map.update({ sosList: [] });
    expect(covered.view()).toEqual({ kind: 'rest' });
    expect(h.toast).not.toHaveBeenCalled();
  });
});

describe('a new meeting point', () => {
  const placement = () => h.scripts.at(-1);

  it('takes the next tap on the map, hands it to the form and ends', () => {
    const map = open();
    expect(placement()).toContain('SetPlacement(false)');
    map.act({ do: 'view', view: { kind: 'placing' } });
    expect(placement()).toContain('SetPlacement(true)');
    expect(called('goHome')).toEqual([[buildMapDock(evening).home, true]]);
    expect(called('show')).toEqual([]);
    map.map.act(() => h.hears.onPlace!({ ...spot(0.001), type: 'map-longpress' } as never));
    expect(map.onMapPress).toHaveBeenCalledExactlyOnceWith(spot(0.001));
    expect(map.view()).toEqual({ kind: 'rest' });
    expect(placement()).toContain('SetPlacement(false)');
  });

  it('"Use my spot" waits for the first position, and not after the person went on', () => {
    h.geo = { fix: null, geoState: 'idle' };
    const start = () => {
      const map = open();
      map.act({ do: 'view', view: { kind: 'placing' } });
      map.act({ do: 'use-my-spot' });
      return map;
    };
    const stays = start();
    const leaves = start();
    expect(h.locate).toHaveBeenCalledTimes(2);
    leaves.map.act(() => leaves.dock().onClose());
    h.geo = { fix: here, geoState: 'on' };
    stays.map.update();
    leaves.map.update();
    expect(stays.onMapPress).toHaveBeenCalledExactlyOnceWith({ latitude: here!.latitude, longitude: here!.longitude });
    expect(leaves.onMapPress).not.toHaveBeenCalled();
  });

  it('"Use my spot" says that the location is off, with the way to turn it on', () => {
    h.geo = { fix: null, geoState: 'idle' };
    const map = open();
    map.act({ do: 'view', view: { kind: 'placing' } });
    map.act({ do: 'use-my-spot' });
    const card = () => map.dock().model.card!;
    h.geo.geoState = 'locating';
    map.map.update();
    expect(card().main).toEqual({ label: 'Finding you…', act: null });
    h.geo.geoState = 'denied';
    map.map.update();
    expect(card()).toMatchObject({ rows: [{ title: 'Location permission needed' }], main: { act: { do: 'open-settings' } } });
    map.act(card().main!.act!);
    expect(h.openSettings).toHaveBeenCalledOnce();
    // Back from the settings with a position: the wait goes on where it was.
    h.geo = { fix: here, geoState: 'on' };
    map.map.update();
    expect(map.onMapPress).toHaveBeenCalledOnce();
  });
});

describe('what a tap in the dock does', () => {
  const coord = spot(0);
  it.each([
    // By name and never by point: then the guide follows the person, and knows a no-go area and a point that is gone.
    ...[['peer:maya', 'peer:maya'], ['sos:maya', 'sos:maya'], ['place:stage:main', 'stage:main'], ['place:amenity:w1', 'amenity:w1'], ['place:meeting-point:totem', 'mp:totem']].map(
      ([id, to]) => [`guide to ${id}`, { do: 'guide', target: { id, label: 'Maya', coord } }, () => h.push, (href: unknown) => {
        expect(href).toEqual({ pathname: '/compass', params: { to } });
        expect(readGuideStart((href as { params: Record<string, string> }).params)).toEqual({ key: to });
      }],
    ),
    ['a set', { do: 'set', setId: 'tide' }, () => h.push, (to: unknown) => expect(to).toBe('/set/tide')],
    ['sign in', { do: 'sign-in' }, () => h.navigate, (to: unknown) => expect(to).toBe('/(auth)/login')],
    ['the Wrap', { do: 'wrap' }, () => h.push, (to: unknown) => expect(to).toBe('/wrap')],
    ['stop sharing', { do: 'stop-sharing' }, () => h.endShare, (why: unknown) => expect(why).toBe('user')],
  ] as [string, DockAction, () => ReturnType<typeof vi.fn>, (arg: unknown) => void][])('%s', (_name, action, on, check) => {
    open().act(action);
    expect(on()).toHaveBeenCalledOnce();
    check(on().mock.calls[0]![0]);
  });

  it('saves the map, opens the settings and starts a meeting point at a place', () => {
    const map = open();
    map.act({ do: 'save-map' });
    expect(h.saveMap).toHaveBeenCalledOnce();
    map.act({ do: 'open-settings' });
    expect(h.openSettings).toHaveBeenCalledOnce();
    const place = { id: 'main', kind: 'stage', name: 'Main Stage', kindLabel: 'Stage', coord } as const;
    map.act({ do: 'meet-here', place });
    expect(map.onSetMeetingPoint).toHaveBeenCalledWith(place);
  });

  it.each([['ios', 'https://maps.apple.com/'], ['android', 'geo:0,0?q=41.87,-87.62']])('directions open the maps app of %s', (os, url) => {
    h.os = os;
    open().act({ do: 'directions', coord });
    expect(h.openURL.mock.calls[0]![0]).toContain(url);
  });
});

describe('what lies over the map', () => {
  it('shows one note: the way back to the festival before "Streets need signal", and none under the list', () => {
    h.streets = false;
    const { map, one, act } = open();
    expect(one('MapNote')).toBeDefined();
    map.act(() => h.hears.onAway!(true as never));
    expect(one('MapNote')).toBeUndefined();
    map.act(() => (one('Button', 'map-show-festival')!.props.onPress as () => void)());
    expect(called('goHome')).toHaveLength(1);
    act({ do: 'view', view: { kind: 'list' } });
    expect([one('MapNote'), one('Button', 'map-show-festival'), one('LocateButton')]).toEqual([undefined, undefined, undefined]);
    expect(called('credit').at(-1)).toEqual([null]);
  });

  it('makes "Where am I?" a round button while a note stands beside it, and lets no mark end under the two', () => {
    h.geo = { fix: null, geoState: 'idle' };
    const { map, dock, one } = open();
    map.act(() => dock().onHeight(200));
    expect(one('Button', 'map-locate')!.props.label).toBe('Where am I?');
    h.streets = false;
    map.update();
    expect(one('Button', 'map-locate')).toBeUndefined();
    const round = one('LocateButton')!;
    expect(round.props.located).toBe(false);
    map.act(() => (round.props.onPress as () => void)());
    expect(h.locate).toHaveBeenCalled();
    const laid = (inside: string, layout: { width: number; height: number }) =>
      map.act(() => (elements(map.now).find((e) => e !== map.now && e.props.onLayout && elements(e.props.children).some((c) => c.type === inside))!.props.onLayout as (e: object) => void)({ nativeEvent: { layout } }));
    laid('LocateButton', { width: 48, height: 48 });
    laid('MapNote', { width: 170, height: 32 });
    expect(h.covers).toContainEqual({ l: 326, t: 844 - 212 - 48, r: 374, b: 844 - 212 });
    expect(h.covers).toContainEqual({ l: 52, t: 844 - 212 - 32, r: 222, b: 844 - 212 });
    // However large the text is, the note ends before the button.
    expect((one('View', 'map-note')!.props.style as { maxWidth?: number }[]).at(-1)!.maxWidth).toBe(326 - 12 - 52);
  });

  it('takes the locate button away while a tall card leaves no room for it beside the open mark', () => {
    const { map, dock, one, pick } = open();
    pick('stage', 'stage:main');
    map.act(() => dock().onHeight(400));
    expect(one('LocateButton')).toBeDefined();
    map.act(() => dock().onHeight(844 - 150));
    expect(one('LocateButton')).toBeUndefined();
    map.act(() => dock().onClose());
    expect(one('LocateButton')).toBeDefined();
  });

  it('tells the map how much the dock covers', () => {
    const { map, dock } = open();
    map.act(() => dock().onHeight(200));
    expect(h.covers).toContainEqual({ l: 0, t: 644, r: 390, b: 844 });
  });

  it('keeps the map mounted without signal, and takes it away only after it failed', () => {
    h.data = { offline: true };
    h.streets = false;
    const { map } = open();
    const shown = () => (map.now as Element).props.children as unknown[];
    expect(shown()).toContain('the map');
    h.phase = 'failed';
    map.update();
    expect(shown()).not.toContain('the map');
  });

  it('says that nobody knows where the festival is, and shows the crew as soon as one shares', () => {
    const nowhere = { ...evening.festival, stages: [], mapConfig: null } as unknown as Props['festival'];
    h.data = { festival: nowhere, stages: [], meetingPoints: [] };
    h.geo = { fix: null, geoState: 'idle' };
    const { map, one } = open({ festival: nowhere, peers: [], meetingPoints: [] });
    expect(one('EmptyState')).toBeDefined();
    map.update({ peers: [dockPeer('maya', 'Maya Cruz', 0, 0)] });
    expect(one('EmptyState')).toBeUndefined();
  });

  it('gives zoom buttons to a screen reader only', () => {
    open();
    expect(h.hears.zoomButtons).toBe(false);
    h.screenReader = true;
    open();
    expect(h.hears.zoomButtons).toBe(true);
  });
});
