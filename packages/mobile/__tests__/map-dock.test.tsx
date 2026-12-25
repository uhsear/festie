// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  accessibilityState?: { disabled?: boolean };
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
  label?: string;
  loading?: boolean;
  variant?: string;
}

const m = vi.hoisted(() => ({
  theme: 'stage' as string,
  scale: 1,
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
    PanResponder: { create: () => ({ panHandlers: {} }) },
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
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: m.scale }),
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

const model = (view: MapView, more: object = {}, screen: object = {}) =>
  buildMapDock({
    nowMs: NOW,
    festival: {
      id: 'f1',
      name: 'Demo Fest 2027',
      startDate: '2026-08-01',
      endDate: '2026-08-02',
      timeZone: 'America/Chicago',
      ...at(0),
      mapConfig: { version: 1, amenities: { type: 'FeatureCollection', features: PLACES }, zones: { type: 'FeatureCollection', features: [] } },
    },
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
    const order = [html.indexOf('Maya Cruz sent an SOS'), html.indexOf('Restrooms'), html.indexOf('Main Stage')];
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
});

describe('the header', () => {
  const header = (more: object) => {
    const dock = model({ kind: 'rest' }, more);
    return words(
      renderToStaticMarkup(
        <MapHeader name="Demo Fest 2027" status={dock.status} shape={dock.shape} listOpen={false} onList={() => {}} onHeight={() => {}} />,
      ) as string,
    );
  };
  it('says that you share, and leaves "Offline" to the row over every screen', () => {
    expect(header({ share: { expiresAt: new Date(NOW + 24e5).toISOString(), paused: false } })).toContain('Sharing your spot');
    expect(header({ offline: true })).not.toMatch(/offline/i);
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
