// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMapDock, type MapDockInput, type MapView } from '@festie/shared/utils/mapDock';
import AmenityIcon from '../components/AmenityIcon';
import MapDock from '../components/map/MapDock';
import MapHeader from '../components/map/MapHeader';

type Style = Record<string, unknown>;
interface Props {
  children?: ReactNode;
  style?: unknown;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  accessibilityState?: { disabled?: boolean; expanded?: boolean };
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
  label?: string;
  loading?: boolean;
  variant?: string;
  ref?: { current: unknown };
  maxFontSizeMultiplier?: number;
  numberOfLines?: number;
  /** What the stubs below add. */
  tag?: string;
  pan?: boolean;
  onStartShouldSetResponderCapture?: () => boolean;
  onAccessibilityEscape?: () => void;
}
interface Pan {
  onStartShouldSetPanResponderCapture: (event: { nativeEvent: { touches: unknown[] } }) => boolean;
  onMoveShouldSetPanResponder: (event: null, gesture: { dx: number; dy: number }) => boolean;
  onPanResponderRelease: (event: null, gesture: { dy: number; vy: number }) => void;
  onPanResponderTerminate?: (event: null, gesture: { dy: number; vy: number }) => void;
}

const m = vi.hoisted(() => ({
  theme: 'stage' as string,
  scale: 1,
  width: 390,
  pan: null as unknown,
  /** What the hooks of the dock hold from one drawing to the next. It is the first to call them. */
  refs: [] as { current: unknown }[],
  states: [] as unknown[],
  at: { ref: 0, state: 0 },
  effects: [] as (() => unknown)[],
  presses: [] as Record<string, unknown>[],
  views: [] as Record<string, unknown>[],
  focus: vi.fn(),
  share: vi.fn(() => Promise.resolve()),
  send: vi.fn(() => Promise.resolve()),
  tap: vi.fn(),
  nudge: { status: 'idle', message: null as string | null },
}));

const flat = (style: unknown): Style =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : ((style || {}) as Style);

// Effects do not run in static markup, so they are kept and run by hand.
vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useEffect: (effect: () => unknown) => void m.effects.push(effect),
  useEffectEvent: (run: unknown) => run,
  useRef: (first: unknown) => (m.refs[m.at.ref++] ??= { current: first }),
  useState: (first: unknown) => {
    const i = m.at.state++;
    if (!(i in m.states)) m.states[i] = typeof first === 'function' ? first() : first;
    return [m.states[i], (next: unknown) => (m.states[i] = next)];
  },
}));
vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const host = (tag: string) => (props: Props) => {
    m.views.push({ tag, ...props });
    return createElement(tag, { 'aria-label': props.accessibilityLabel, role: props.accessibilityRole }, props.children);
  };
  type Section = { key: string; title: string; data: { key: string }[] };
  return {
    AccessibilityInfo: { setAccessibilityFocus: m.focus },
    PanResponder: { create: (pan: unknown) => ((m.pan = pan), { panHandlers: { pan: true } }) },
    Platform: { OS: 'ios', select: (o: { ios?: unknown; default?: unknown }) => o.ios ?? o.default },
    ScrollView: host('main'),
    SectionList: (props: {
      sections: Section[];
      ListHeaderComponent?: ReactNode;
      renderItem: (i: { item: object }) => ReactNode;
      renderSectionHeader: (i: { section: Section }) => ReactNode;
    }) =>
      createElement(
        'main',
        null,
        props.ListHeaderComponent,
        ...props.sections.flatMap((section) => [props.renderSectionHeader({ section }), ...section.data.map((item) => props.renderItem({ item }))]),
      ),
    Share: { share: m.share },
    StyleSheet: { create: (s: object) => s, hairlineWidth: 1 },
    Text: host('span'),
    View: host('div'),
    findNodeHandle: () => 7,
    useWindowDimensions: () => ({ width: m.width, height: 844, scale: 2, fontScale: m.scale }),
  };
});
vi.mock('react-native-reanimated', async () => ({
  default: { View: (await import('react-native')).View },
  Easing: { bezier: () => null },
  useAnimatedStyle: () => ({}),
  useSharedValue: () => ({ get: () => 0, set: () => {} }),
  withTiming: (v: number) => v,
}));
vi.mock('react-native-svg', () => {
  const part = (name: string) => (props: object) => {
    m.views.push({ tag: name, ...props });
    return null;
  };
  return {
    default: ({ children }: Props) => children,
    Defs: part('Defs'),
    LinearGradient: part('LinearGradient'),
    Path: part('Path'),
    Rect: part('Rect'),
    Stop: part('Stop'),
  };
});
vi.mock('@festie/shared/stores', () => ({ useUIStore: (pick: (s: object) => unknown) => pick({ theme: m.theme }) }));
vi.mock('@festie/shared/hooks', () => ({ useNudge: () => ({ send: m.send, ...m.nudge }) }));
vi.mock('../hooks/useTokens', async () => {
  const tokens = await import('@festie/shared/tokens');
  const t = { ...tokens, colors: tokens.colors, radii: { ...tokens.radii, default: 12, lg: 20, pill: 999 }, iconSize: { compact: 14, sm: 16, action: 18, md: 20, lg: 24 } };
  return {
    makeStyles: (make: (x: object) => object) => () => make(t),
    typeScaleCap: () => 1.2,
    typeStyle: (role: string) => ({ role }),
    useLargeText: () => m.scale >= 1.3,
    useTokens: () => t,
  };
});
vi.mock('../hooks/useAnnounce', () => ({ useAnnounce: () => {} }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ tap: m.tap, success: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../contexts/TopBannerContext', () => ({ useHeaderTopInset: () => 54 }));
vi.mock('../components/Avatar', () => ({ default: (props: object) => (m.views.push({ tag: 'Avatar', ...props }), null) }));
vi.mock('../components/EndFade', () => ({ default: () => null, useScrollMore: () => ({ more: false, scrollProps: {} }) }));
vi.mock('../components/FestieIcon', () => ({ default: () => null }));
vi.mock('../components/InboxBell', () => ({ default: () => 'bell' }));
vi.mock('../components/DisplayWords', () => ({ default: ({ text }: { text: string }) => text }));
vi.mock('../components/PressableScale', async () => {
  const { createElement } = await import('react');
  return {
    default: (props: Props) => {
      m.presses.push({ ...props });
      return createElement('button', { 'aria-label': props.accessibilityLabel }, props.children);
    },
  };
});
vi.mock('../components/Button', async () => {
  const { createElement } = await import('react');
  return {
    default: (props: Props) => {
      m.presses.push({ ...props, main: true });
      return createElement('button', { 'aria-label': props.accessibilityLabel }, props.label);
    },
  };
});

const NOW = Date.parse('2026-08-02T02:53:00Z');
const at = (north: number) => ({ latitude: 41.87 + north / 111195, longitude: -87.62 });
const stage = (id: string, name: string, north: number) => ({ id, name, color: '#00e8d0', festivalId: 'f1', ...at(north), createdAt: '', updatedAt: '' });
const point = (id: string, amenityType: string, north: number) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [at(north).longitude, at(north).latitude] },
  properties: { id, amenityType, label: '' },
});
const PLACES = [point('w', 'water', 60), point('t', 'toilet', 90), point('a', 'medical', -90), point('x', 'exit', 200)];
const friend = (id: string, username: string, ageMs = 1000) => ({
  crewId: 'c1',
  userId: id,
  username,
  lat: at(60).latitude,
  lng: at(60).longitude,
  capturedAt: new Date(NOW - ageMs).toISOString(),
  serverAt: new Date(NOW - ageMs).toISOString(),
  expiresAt: new Date(NOW + 9e6).toISOString(),
});
const call = { crewId: 'c1', userId: 'u1', username: 'Maya Cruz', raisedAt: new Date(NOW - 12e4).toISOString(), message: 'Feeling dizzy', position: null };

const FESTIVAL = {
  id: 'f1',
  name: 'Demo Fest 2027',
  startDate: '2026-08-01',
  endDate: '2026-08-02',
  timeZone: 'America/Chicago',
  ...at(0),
  mapConfig: { version: 1, amenities: { type: 'FeatureCollection', features: PLACES }, zones: { type: 'FeatureCollection', features: [] } },
};
const model = (view: MapView, more: object = {}, screen: object = {}) =>
  buildMapDock({
    nowMs: NOW,
    festival: FESTIVAL,
    days: [{ id: 'd', festivalId: 'f1', date: '2026-08-01', dayIndex: 0, createdAt: '', updatedAt: '' }],
    stages: [stage('forest', 'Forest Stage', 60), stage('main', 'Main Stage', -330)],
    sets: [
      { id: 'n', stageId: 'forest', artist: 'Neon Pulse', artists: [], startTime: '22:15', endTime: '23:30', dayIndex: 0, festivalId: 'f1', createdAt: '', updatedAt: '' },
    ],
    picks: { n: 'must' },
    who: 'crew',
    selfUserId: 'me',
    members: [],
    peers: [friend('u1', 'Maya Cruz')],
    sos: [],
    meetingPoints: [],
    share: null,
    fix: { ...at(-120), accuracyM: 10, atMs: NOW },
    location: 'on',
    asked: false,
    offline: false,
    mapSaved: true,
    save: null,
    view,
    screen: { width: 390, height: 844, textScale: m.scale, sosInDock: true, ...screen },
    ...more,
  } as unknown as MapDockInput);

const onAct = vi.fn();
const onClose = vi.fn();
const draw = (dock: ReturnType<typeof model>, sos = true, room = 640): string => {
  m.refs = [];
  m.states = [];
  return redraw(dock, sos, room);
};
/** The same dock with a new model: it keeps what its hooks hold. */
const redraw = (dock: ReturnType<typeof model>, sos = true, room = 640): string => {
  m.at = { ref: 0, state: 0 };
  m.presses = [];
  m.views = [];
  m.effects = [];
  return renderToStaticMarkup(
    <MapDock model={dock} crewId="c1" sos={sos} room={room} bottomInset={82} onAct={onAct} onClose={onClose} onHeight={() => {}} />,
  ) as string;
};
const presses = () => m.presses as Props[];
const named = (name: string) => {
  const found = presses().find((p) => p.accessibilityLabel?.startsWith(name) || p.label === name);
  if (!found) throw new Error(`no control "${name}" in ${presses().map((p) => p.accessibilityLabel ?? p.label).join(' | ')}`);
  return found;
};
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

beforeEach(() => {
  vi.clearAllMocks();
  m.theme = 'stage';
  m.scale = 1;
  m.width = 390;
  m.nudge = { status: 'idle', message: null };
});

describe('the resting dock', () => {
  it('shows the tiles and one line, and reports each tap', () => {
    const html = words(draw(model({ kind: 'rest' })));
    for (const word of ['Crew', '1 live', 'Water', 'Restrooms', 'First aid', 'Way out', 'Neon Pulse']) expect(html).toContain(word);
    named('First aid, ').onPress!();
    expect(onAct).toHaveBeenLastCalledWith({ do: 'view', view: { kind: 'near', key: 'medical' } });
    named('Next for you').onPress!();
    expect(onAct).toHaveBeenLastCalledWith({ do: 'view', view: { kind: 'stage', id: 'forest' } });
    named('Open the list').onPress!();
    expect(onAct).toHaveBeenLastCalledWith({ do: 'view', view: { kind: 'list' } });
  });

  it('keeps the words of the last row clear of the round SOS button, on a phone only', () => {
    const clear = () => (m.views as Props[]).some((v) => flat(v.style).paddingRight === 76);
    draw(model({ kind: 'rest' }));
    expect(clear()).toBe(true);
    draw(model({ kind: 'rest' }), false);
    expect(clear()).toBe(false);
    draw(model({ kind: 'rest' }, {}, { width: 1280, height: 800 }));
    expect(clear()).toBe(false);
  });

  it('names a call for help and the caller on the smallest phone too', () => {
    const html = words(draw(model({ kind: 'rest' }, { sos: [call] }, { width: 320, height: 568 })));
    expect(html).toContain('SOS from your crew');
    expect(html).toContain('Maya Cruz');
    // The words and the name need a row each there.
    const row = named('SOS from your crew').children;
    m.views = [];
    renderToStaticMarkup(<>{row}</>);
    expect((m.views as Props[]).some((v) => flat(v.style).flexDirection === 'column-reverse')).toBe(true);
  });

  it.each([
    ['a normal phone', {}, 1],
    ['a small phone', { width: 320, height: 568 }, 1],
    ['large text', {}, 2],
  ])('gives each tile 44 px or more on %s', (_, screen, scale) => {
    m.scale = scale;
    draw(model({ kind: 'rest' }, {}, screen));
    const tiles = presses().filter((p) => p.testID?.startsWith('map-tile-'));
    expect(tiles.length).toBeGreaterThanOrEqual(4);
    for (const { style } of tiles) {
      expect(flat(style).minWidth).toBeGreaterThanOrEqual(44);
      expect(flat(style).minHeight).toBeGreaterThanOrEqual(44);
    }
  });
});

describe('one row of tiles', () => {
  // The advance widths in the font files of the app, at 12 px for a label and 14 px for a value.
  const WIDTH: Record<string, number> = {
    Crew: 28.9, Water: 34.7, Restrooms: 62.4, 'First aid': 46.7, 'Way out': 48.2,
    'None live': 61.3, '1 spot': 43.5, '2 spots': 50.9, '12 spots': 59.6, 'Ask staff': 61.7,
  };
  const phones = [320, 360, 375, 390, 430].map((width) => ({ width, height: width === 320 ? 568 : 844 }));
  const panels = [{ width: 740, height: 360 }, { width: 820, height: 1100 }];
  const cases = [...phones, ...panels].flatMap((screen) => [1, 1.15, 1.24, 1.29].map((scale) => ({ ...screen, scale })));

  const times = (n: number) => Array.from({ length: n }, (_, i) => PLACES.map((p) => ({ ...p, properties: { ...p.properties, id: `${p.properties.id}${i}` } }))).flat();
  const PLACE_SETS = [
    { places: 'one of each', of: PLACES },
    { places: 'two of each', of: times(2) },
    { places: 'twelve of each', of: times(12) },
    { places: 'two of each and no first aid', of: times(2).filter(({ properties }) => properties.amenityType !== 'medical') },
  ];
  it.each(cases.flatMap((c) => PLACE_SETS.map((set) => ({ ...c, ...set }))))('fits $width x $height at text $scale with $places and nobody live', ({ width, height, scale, of }) => {
    m.scale = scale;
    m.width = width;
    const festival = { ...FESTIVAL, mapConfig: { version: 1, amenities: { type: 'FeatureCollection', features: of }, zones: { type: 'FeatureCollection', features: [] } } };
    const dock = model({ kind: 'rest' }, { fix: null, location: 'denied', peers: [], festival }, { width, height });
    const compact = dock.shape.form === 'compact';
    draw(dock);
    // The dock less its margins, its padding and its border, and less the round SOS button on the smallest phone.
    const room = (dock.shape.panelWidth ?? width - 16) - 18 - (compact ? 64 : 0);
    const words = (m.views as Props[]).filter((v) => v.maxFontSizeMultiplier && dock.tiles.some((tile) => [tile.label, tile.value].includes(String(v.children))));
    expect(words).toHaveLength(2 * dock.tiles.length);
    const caps = new Set(words.map((v) => v.maxFontSizeMultiplier!));
    expect(caps.size).toBe(1);
    const grow = Math.min(scale, ...caps);
    expect(grow).toBeGreaterThanOrEqual(1);
    const values = words.filter((v) => dock.tiles.some((tile) => tile.value === v.children));
    const small = values.every((v) => flat(v.style).role === 'caption');
    const needed = dock.tiles.reduce((sum, tile) => sum + Math.max(WIDTH[tile.label]!, WIDTH[tile.value]! * (small ? 12 / 14 : 1)) * grow, 0);
    expect(needed).not.toBeNaN();
    // Air for each tile: 2 px, and at least 1 beside SOS on the smallest phone.
    expect(needed + (compact ? 1 : 2) * dock.tiles.length).toBeLessThanOrEqual(room);
    // A value that is longer still stays inside its own tile.
    for (const tile of presses().filter((p) => p.testID?.startsWith('map-tile-'))) expect(flat(tile.style).flexShrink).toBe(1);
  });

  it('keeps short values at full size on the smallest phone', () => {
    m.width = 320;
    const peers = Array.from({ length: 4 }, (_, i) => friend(`u${i}`, `Friend ${i}`));
    const dock = model({ kind: 'rest' }, { peers }, { width: 320, height: 568 });
    draw(dock);
    const crew = (m.views as Props[]).find((v) => v.children === '4 live')!;
    expect(flat(crew.style).role).toBe('numeral');
  });
});

describe('a swipe on the dock', () => {
  const swipe = (dy: number) => {
    (m.pan as Pan).onPanResponderRelease(null, { dy, vy: 0 });
  };
  const settle = (dock: ReturnType<typeof model>) => {
    redraw(dock);
    m.effects.forEach((run) => run());
  };
  const HANDLE: [string, MapView][] = [['Open the list', { kind: 'rest' }], ['Show less', { kind: 'list' }], ['Open the list', { kind: 'stage', id: 'forest' }]];

  beforeEach(() => void vi.stubGlobal('requestAnimationFrame', () => 1));
  afterEach(() => vi.unstubAllGlobals());

  it.each(HANDLE)('starts on the handle "%s" too', (label, view) => {
    draw(model(view));
    const area = (m.views as Props[]).filter((v) => v.pan);
    expect(area).toHaveLength(1);
    const html = renderToStaticMarkup(<>{area[0]!.children}</>) as string;
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain('Forest Stage');
  });

  it('opens the list with a swipe up, and closes a list or a card with a swipe down', () => {
    const rest = model({ kind: 'rest' });
    draw(rest);
    swipe(-40);
    settle(rest);
    expect(onAct).not.toHaveBeenCalled();
    swipe(-120);
    settle(rest);
    expect(onAct).toHaveBeenCalledExactlyOnceWith({ do: 'view', view: { kind: 'list' } });
    for (const view of [{ kind: 'list' }, { kind: 'stage', id: 'forest' }] as MapView[]) {
      onClose.mockClear();
      const open = model(view);
      draw(open);
      swipe(120);
      settle(open);
      expect(onClose).toHaveBeenCalledOnce();
    }
  });
});

describe('where a swipe on the dock may start', () => {
  /** A new touch on the control or words that `part` names: every area round it answers, from the outside in. */
  const touch = (part: string, fingers = 1) => {
    const areas = (m.views as Props[]).filter((v) => v.onStartShouldSetResponderCapture);
    const round = areas.filter((v) => (renderToStaticMarkup(<>{v.children}</>) as string).includes(part));
    const pan = m.pan as Pan;
    expect(pan.onStartShouldSetPanResponderCapture({ nativeEvent: { touches: Array(fingers).fill({}) } })).toBe(false);
    for (const area of round) expect(area.onStartShouldSetResponderCapture!()).toBe(false);
  };
  const claims = (dx: number, dy: number) => (m.pan as Pan).onMoveShouldSetPanResponder(null, { dx, dy });
  const LIST: MapView = { kind: 'list' };
  const CARD: MapView = { kind: 'stage', id: 'forest' };
  const CREW: MapView = { kind: 'crew' };
  const REST: MapView = { kind: 'rest' };

  it.each<[string, MapView, string, number]>([
    ['the handle at rest', REST, 'Open the list', 1],
    ['a tile at rest', REST, 'Restrooms, ', 1],
    ['the line at rest', REST, 'Neon Pulse', 1],
    ['the handle at rest, at large text', REST, 'Open the list', 2],
    ['the handle of the list', LIST, 'Show less', 1],
    ['the tiles over the list', LIST, 'Restrooms, ', 1],
    ['the handle of the list, at large text', LIST, 'Show less', 2],
    ['the handle of a card', CARD, 'Open the list', 1],
    ['the head of a card', CARD, 'aria-label="Forest Stage"', 1],
    ['the handle of a card, at large text', CARD, 'Open the list', 2],
    ['the handle of "Your crew"', CREW, 'Open the list', 1],
    ['the last row of a card', CARD, 'Guide me', 1],
    ['the last row of the list', LIST, 'Next for you', 1],
  ])('takes a drag up or down from %s, and no tap or sideways move', (_, view, part, scale) => {
    m.scale = scale;
    expect(draw(model(view))).toContain(part);
    touch(part);
    expect(claims(0, -7)).toBe(true);
    expect(claims(0, 7)).toBe(true);
    expect(claims(0, -6)).toBe(false);
    expect(claims(0, 6)).toBe(false);
    expect(claims(20, 7)).toBe(false);
    expect(claims(-20, -7)).toBe(false);
  });

  it.each<[string, MapView, string, number, object?]>([
    ['a row of the list', LIST, 'Main Stage', 1],
    ['a row of the list, at large text', LIST, 'Main Stage', 2],
    ['a call for help in the list', LIST, 'Maya Cruz needs help', 1, { sos: [call] }],
    ['the tiles that scroll under a call for help', LIST, 'Restrooms, ', 1, { sos: [call] }],
    ['a row of a card', CARD, 'Neon Pulse', 1],
    ['a row of a card, at large text', CARD, 'Neon Pulse', 2],
    ['a person in "Your crew"', CREW, 'Maya Cruz', 1],
    ['a person in "Your crew", at large text', CREW, 'Maya Cruz', 2],
  ])('leaves every drag from %s to the scroller', (_, view, part, scale, more) => {
    m.scale = scale;
    expect(draw(model(view, more))).toContain(part);
    touch(part);
    for (const [dx, dy] of [[0, -7], [0, 7], [0, -200], [0, 200], [20, 7]] as const) expect(claims(dx, dy)).toBe(false);
    // The next touch on the handle works again.
    touch(view.kind === 'list' ? 'Show less' : 'Open the list');
    expect(claims(0, 7)).toBe(true);
  });

  it.each<[string, MapView, string, string]>([
    ['the handle of the list', LIST, 'Main Stage', 'Show less'],
    ['the last row of the list', LIST, 'Main Stage', 'Next for you'],
    ['the last row of a card', CARD, 'Neon Pulse', 'Guide me'],
  ])('stays with the scroller when a second finger lands on %s', (_, view, row, second) => {
    draw(model(view));
    touch(row);
    touch(second, 2);
    expect(claims(0, 120)).toBe(false);
  });

  it.each<[string, MapView]>([['list', LIST], ['card', CARD]])('lets the body of the %s shrink, so the last row stays inside', (_, view) => {
    draw(model(view));
    const area = (m.views as Props[]).find((v) => v.onStartShouldSetResponderCapture)!;
    const scroller = area.children as ReactElement<Props>;
    for (const { style } of [area, scroller.props]) expect(flat(style)).toMatchObject({ flexGrow: 0, flexShrink: 1 });
  });

  it('counts a fast short flick, and drops a touch that the system cancels', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    const dock = model(CARD);
    const settle = () => {
      redraw(dock);
      m.effects.forEach((run) => run());
    };
    draw(dock);
    (m.pan as Pan).onPanResponderTerminate?.(null, { dy: 200, vy: 2 });
    settle();
    expect(onClose).not.toHaveBeenCalled();
    (m.pan as Pan).onPanResponderRelease(null, { dy: 30, vy: 1 });
    settle();
    expect(onClose).toHaveBeenCalledOnce();
    (m.pan as Pan).onPanResponderRelease(null, { dy: -30, vy: -1 });
    settle();
    expect(onAct).toHaveBeenCalledExactlyOnceWith({ do: 'view', view: LIST });
    vi.unstubAllGlobals();
  });

  it('closes the list or a card with the escape gesture of a screen reader', () => {
    const escape = (view: MapView) => {
      draw(model(view));
      return (m.views as Props[]).find((v) => v.testID === 'map-dock')!.onAccessibilityEscape;
    };
    expect(escape(REST)).toBeUndefined();
    escape(LIST)!();
    escape(CARD)!();
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it.each<[string, MapView, number, string]>([
    ['up at rest', REST, -120, 'Open the list'],
    ['down on the list', LIST, 120, 'Show less'],
    ['up on a card', CARD, -120, 'Open the list'],
    ['down on a card', CARD, 120, 'Close'],
  ])('has a tap that does the same as a swipe %s', (_, view, dy, button) => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    const dock = model(view);
    const done = () => [onAct.mock.calls.splice(0), onClose.mock.calls.splice(0).length];
    draw(dock);
    (m.pan as Pan).onPanResponderRelease(null, { dy, vy: 0 });
    redraw(dock);
    m.effects.forEach((run) => run());
    const swiped = done();
    expect(swiped).toEqual(dy < 0 ? [[[{ do: 'view', view: LIST }]], 0] : [[], 1]);
    named(button).onPress!();
    expect(done()).toEqual(swiped);
    vi.unstubAllGlobals();
  });
});

describe('the words of the one line', () => {
  const NO_SPOTS = { picks: {}, stages: [{ ...stage('a', 'Dune Stage', 0), latitude: null, longitude: null }] };
  const rowsOf = (text: string) => (m.views as Props[]).find((v) => v.tag === 'span' && v.children === text)?.numberOfLines;

  it.each([['a normal phone', {}], ['the smallest phone', { width: 320, height: 568 }]])('take two rows on %s when the app wrote them', (_, screen) => {
    draw(model({ kind: 'rest' }, NO_SPOTS, screen));
    expect(rowsOf('Stage spots are not out yet')).toBe(2);
    draw(model({ kind: 'rest' }, { picks: {}, save: { bytes: 38e6 } }, screen));
    expect(rowsOf('Save the map for offline')).toBe(2);
    draw(model({ kind: 'rest' }, {}, screen));
    expect(rowsOf('Neon Pulse')).toBe(1);
  });

  it('stay under the handle on the smallest phone when they can take two rows', () => {
    const lifted = (more: object) => {
      draw(model({ kind: 'rest' }, more, { width: 320, height: 568 }));
      return (m.views as Props[]).some((v) => Number(flat(v.style).marginTop) < 0);
    };
    expect(lifted({})).toBe(true);
    expect(lifted(NO_SPOTS)).toBe(false);
  });
});

describe('the focus of a screen reader', () => {
  const FOREST: MapView = { kind: 'stage', id: 'forest' };
  const PANEL = { width: 1280, height: 800 };
  /** Draws the next view and gives the control that focus should come back to a node of its own. */
  const next = (view: MapView, home = 'Open the list', screen = {}) => {
    redraw(model(view, {}, screen));
    m.focus.mockClear();
    const { ref } = named(home);
    if (ref) ref.current = {};
    m.effects.forEach((run) => run());
  };
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    m.refs = [];
    m.states = [];
  });
  afterEach(() => vi.unstubAllGlobals());

  it('comes back to the handle after a card that the dock opened', () => {
    next({ kind: 'rest' });
    named('Next for you').onPress!();
    next(FOREST);
    expect(m.focus).not.toHaveBeenCalled();
    next({ kind: 'rest' });
    expect(m.focus).toHaveBeenCalledExactlyOnceWith(7);
    next({ kind: 'rest' });
    expect(m.focus).not.toHaveBeenCalled();
  });

  it('stays with the map after a card that a mark opened, also when a tile opened the list before', () => {
    m.scale = 2; // The "List" tile is there at large text.
    next({ kind: 'rest' });
    named('List, ').onPress!();
    next({ kind: 'list' }, 'Show less');
    next({ kind: 'rest' });
    next(FOREST);
    next({ kind: 'rest' });
    expect(m.focus).not.toHaveBeenCalled();
  });

  it('stays with the map when a mark replaced the card of the dock', () => {
    next({ kind: 'rest' });
    named('Next for you').onPress!();
    next(FOREST);
    next({ kind: 'stage', id: 'main' });
    next({ kind: 'rest' });
    expect(m.focus).not.toHaveBeenCalled();
  });

  it('comes back to the line in a side panel, which has no handle', () => {
    next({ kind: 'rest' }, 'Next for you', PANEL);
    named('Next for you').onPress!();
    redraw(model(FOREST, {}, PANEL));
    m.effects.forEach((run) => run());
    next({ kind: 'rest' }, 'Next for you', PANEL);
    expect(m.focus).toHaveBeenCalledExactlyOnceWith(7);
  });
});

describe('a card', () => {
  it('has one main button, a share, a close, and moves the reader to its title', () => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 1));
    // The title's ref is empty in static markup, so give the hook a node through the first Text with a ref.
    const html = words(draw(model({ kind: 'stage', id: 'forest' })));
    expect(html).toContain('Forest Stage');
    expect(html).toMatch(/min walk , \d+ ft N/);
    const title = m.views.find((v) => v.accessibilityRole === 'header') as { ref?: { current: unknown } };
    title.ref!.current = {};
    m.effects.forEach((run) => run());
    expect(m.focus).toHaveBeenCalledWith(7);
    expect(m.presses.filter((p) => p.main)).toHaveLength(1);
    named('Guide me').onPress!();
    expect(onAct.mock.lastCall![0]).toMatchObject({ do: 'guide' });
    named('Share').onPress!();
    expect(m.share).toHaveBeenCalledOnce();
    named('Close').onPress!();
    expect(onClose).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('keeps a long name to two lines, and a screen reader hears all of it', () => {
    const name = 'The Extraordinarily Long Neon Garden Pavilion of Dreams and Echoes by the Northern Lake and the Hills';
    draw(model({ kind: 'stage', id: 'forest' }, { stages: [stage('forest', name, 60)] }));
    expect((m.views as Props[]).find((v) => v.accessibilityRole === 'header')).toMatchObject({ numberOfLines: 2, accessibilityLabel: name });
  });

  it('lets the distance scroll with the rows at large text, so the last row stays whole', () => {
    const scrolls = () => {
      const body = (m.views as Props[]).find((v) => v.tag === 'main')!;
      return words(renderToStaticMarkup(<>{body.children}</>) as string).includes('min walk');
    };
    expect(words(draw(model({ kind: 'stage', id: 'forest' })))).toContain('min walk');
    expect(scrolls()).toBe(false);
    m.scale = 2;
    expect(words(draw(model({ kind: 'stage', id: 'forest' }))).match(/min walk/g)).toHaveLength(1);
    expect(scrolls()).toBe(true);
  });

  it('starts at its top when it replaces another card', () => {
    const keyOf = (view: MapView) => {
      draw(model(view));
      const inside = (m.views as Props[]).find((v) => flat(v.style).maxHeight && flat(v.style).paddingTop)!;
      return (inside.children as ReactElement).key;
    };
    const keys = [keyOf({ kind: 'stage', id: 'forest' }), keyOf({ kind: 'stage', id: 'main' }), keyOf({ kind: 'crew' })];
    expect(new Set(keys).size).toBe(3);
  });

  it('waits for the first position instead of offering a dead button', () => {
    draw(model({ kind: 'stage', id: 'forest' }, { fix: null, location: 'locating' }));
    expect(m.presses.find((p) => p.main)).toMatchObject({ loading: true, label: 'Finding you…' });
  });

  it('sends one nudge, and offers no second while it is out', () => {
    draw(model({ kind: 'friend', id: 'u1' }));
    const nudge = () => presses().find((p) => p.accessibilityLabel?.includes('Maya Cruz') && !p.label)!;
    nudge().onPress!();
    expect(m.send).toHaveBeenCalledOnce();
    expect(onAct).not.toHaveBeenCalled();
    m.nudge = { status: 'sent', message: 'Sent' };
    draw(model({ kind: 'friend', id: 'u1' }));
    expect(nudge().disabled).toBe(true);
  });

  it('draws a person 40 wide in a row, live, old or calling for help', () => {
    const discs = () => (m.views as Props[]).map((v) => flat(v.style)).filter((v) => v.borderRadius === 999 && v.width === v.height && Number(v.width) > 30);
    draw(model({ kind: 'crew' }));
    expect(m.views.filter((v) => v.tag === 'Avatar').map((v) => v.size)).toEqual(['md']);
    draw(model({ kind: 'crew' }, { peers: [friend('u2', 'Finn Moss', 70_000)], sos: [call] }));
    expect(discs().map((v) => v.width)).toEqual([40, 40]);
  });

  it('stops a share from "Your crew"', () => {
    const html = words(draw(model({ kind: 'crew' }, { share: { expiresAt: new Date(NOW + 24e5).toISOString(), paused: false } })));
    expect(html).toContain('40 min left');
    const stop = presses().find((p) => p.accessibilityLabel?.includes('Stop'))!;
    stop.onPress!();
    expect(onAct).toHaveBeenCalledWith({ do: 'stop-sharing' });
  });
});

describe('the list', () => {
  it('puts a call for help over the tiles and the stages', () => {
    const html = words(draw(model({ kind: 'list' }, { sos: [call] })));
    const order = [html.indexOf('Maya Cruz needs help'), html.indexOf('Restrooms'), html.indexOf('Main Stage')];
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    named('Show less').onPress!();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('is always open in a side panel with room, and folded in a short one', () => {
    const wide = model({ kind: 'rest' }, {}, { width: 1280, height: 800 });
    expect(words(draw(wide, true, 700))).toContain('Main Stage');
    expect(presses().some((p) => p.accessibilityLabel === 'Show less')).toBe(false);
    expect(words(draw(wide, true, 300))).not.toContain('Main Stage');
    named('Open the list');
  });

  const NO_SPOTS = { picks: {}, stages: [{ ...stage('a', 'Dune Stage', 0), latitude: null, longitude: null }] };
  const line = () => presses().find((p) => p.testID === 'map-line')!;

  it.each([['a phone', {}], ['the smallest phone', { width: 320, height: 568 }], ['a side panel', { width: 1280, height: 800 }]])(
    'has no button that only opens the list on %s', (_, screen) => {
      const html = draw(model({ kind: 'list' }, NO_SPOTS, screen), true, 700);
      expect(words(html)).toContain('Stage spots are not out yet');
      expect(line()).toMatchObject({ disabled: true, accessibilityRole: 'text' });
      // At rest the same line does open it.
      draw(model({ kind: 'rest' }, NO_SPOTS), true, 700);
      expect(line()).toMatchObject({ disabled: false, accessibilityRole: 'button' });
    },
  );

  it('keeps its last line as low as the SOS button at the largest text', () => {
    m.scale = 3;
    const grows = (view: MapView) => {
      draw(model(view));
      return (m.views as Props[]).find((v) => v.tag === 'span' && v.children === 'Neon Pulse' && v.maxFontSizeMultiplier)?.maxFontSizeMultiplier;
    };
    expect(grows({ kind: 'rest' })).toBe(2);
    expect(grows({ kind: 'list' })).toBe(1.2);
    // It is in the row of the SOS button (64), and its words end left of that button.
    expect((m.views as Props[]).map((v) => flat(v.style)).filter((v) => v.paddingRight === 76)).toMatchObject([{ minHeight: 64 }]);
  });
});

describe('the header', () => {
  const header = (more: object) => {
    const dock = model({ kind: 'rest' }, more);
    return words(
      renderToStaticMarkup(
        <MapHeader name="Demo Fest 2027" sharing={dock.sharing} shape={dock.shape} listOpen={false} onList={() => {}} onHeight={() => {}} />,
      ) as string,
    );
  };
  it('says that you share, and leaves "Offline" to the row over every screen', () => {
    const share = { expiresAt: new Date(NOW + 24e5).toISOString(), paused: false };
    expect(header({ share })).toContain('Sharing your spot');
    expect(header({ offline: true })).not.toMatch(/offline/i);
    // The share runs on without signal, so the header goes on saying it.
    expect(header({ share, offline: true })).toContain('Sharing your spot');
  });
});

describe('the list button of the header', () => {
  it.each([[false, 'Open the list'], [true, 'Show less']])('says whether the list is open: %s', (listOpen, name) => {
    const { sharing, shape } = model({ kind: 'rest' });
    m.presses = [];
    renderToStaticMarkup(<MapHeader name="Demo Fest 2027" sharing={sharing} shape={shape} listOpen={listOpen} onList={() => {}} onHeight={() => {}} />);
    expect(named(name).accessibilityState).toEqual({ expanded: listOpen });
  });
});

describe('the sign of first aid', () => {
  const plate = (size: number) => {
    m.views = [];
    renderToStaticMarkup(<AmenityIcon type="medical" size={size} color="#123456" />);
    return m.views.find((v) => v.tag === 'Rect')!;
  };
  it('is a white cross on green and never takes the ink of its row', () => {
    expect(plate(22).fill).not.toBe('#123456');
    expect(m.views.find((v) => v.tag === 'Path')!.stroke).toBe(plate(22).stroke);
  });
  it('has no rim on the disc of the map editor', () => {
    expect(plate(14).strokeWidth).toBe(0);
    expect(plate(22).strokeWidth).toBeGreaterThan(0);
  });
});
