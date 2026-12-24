// Stages that all carry one placeholder coordinate have no spot yet, so the crew map draws one marker for them.
// There is no React renderer in this node harness: OfflineMap's own blocks run with stub state, and the card is
// called as a plain function.
import type { ReactElement } from 'react';
import ts from 'typescript';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  extractStagePins,
  formatDistance,
  formatStaleness,
  groupStagePins,
  haversineDistance,
  nearStageName,
  placeFromPin,
  type MapPin,
  type MapPlace,
} from '@festie/shared/utils';
import { buildMapHtml } from '../lib/mapDocument';
import { read } from './read-source';

const h = vi.hoisted(() => ({ readOnly: false, sets: [] as { stageId: string; dayIndex: number }[] }));
vi.mock('react', async (original) => ({ ...(await original<object>()), useEffect: () => {} }));
vi.mock('react-native', () => ({
  View: 'View', Text: 'Text', ScrollView: 'ScrollView', Share: {}, AccessibilityInfo: {},
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('expo-router', () => ({ useRouter: () => ({}) }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => h.readOnly }));
vi.mock('@festie/shared/stores', () => ({
  useFestivalDataStore: (sel: (s: unknown) => unknown) => sel({ sets: h.sets, stages: [{}, {}, {}, {}], days: [], currentFestival: null }),
  useFestivalUIStore: (sel: (s: unknown) => unknown) => sel({ selectedDay: 0 }),
}));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => ({}), typeStyle: () => ({}), useLargeText: () => false, MAX_FONT_SCALE: 1.4,
  useTokens: () => ({ iconSize: {}, colors: { text: {} } }),
}));
vi.mock('../hooks/useNow', () => ({ useNow: () => 0 }));
vi.mock('../lib/dayOfRoutes', () => ({ SCHEDULE_HREF: '/' }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));

const { default: MapPlaceCard } = await import('../components/MapPlaceCard');

const src = read('components/OfflineMap.tsx');

/** Runs the slices of OfflineMap between each pair of markers and returns one expression. */
function run(slices: [string, string][], scope: Record<string, unknown>, result: string): unknown {
  const code = slices.map(([from, to]) => {
    const start = src.indexOf(from);
    expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
    const end = src.indexOf(to, start);
    expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
    return src.slice(start, end);
  }).join('\n');
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  return new Function(...Object.keys(scope), `${js}; return ${result};`)(...Object.values(scope));
}

const stage = (id: string, name: string, latitude: number) => ({ id, name, color: '#ff00aa', latitude, longitude: -81.4 });
const festival = {
  stages: [stage('b', 'Basscon', 28.5), stage('m', 'Mutate', 28.5), stage('main', 'Main', 28.51), stage('u', 'Unreal', 28.5)],
};
const STAGES: [string, string] = ['const groupColor = ','const amenityPins ='];
const scope = (inEditor: boolean) => ({
  useMemo: (fn: () => unknown) => fn(),
  t: { colors: { border: { default: 'neutral' } } },
  festival, inEditor, extractStagePins, groupStagePins,
});
const drawn = (inEditor: boolean) => run([STAGES], scope(inEditor), 'stagePins') as MapPin[];
const group = () => drawn(false).find((p) => p.memberIds)!;

describe('stages that share one placeholder point', () => {
  it('are one neutral marker on the crew map, beside the placed stages', () => {
    expect(drawn(false).map((p) => [p.label, p.color])).toEqual([
      ['Main', '#ff00aa'],
      ['3 stages, locations TBA', 'neutral'],
    ]);
  });

  it('stay separate pins in the organizer editor, so each can be moved', () => {
    expect(drawn(true).map((p) => p.id)).toEqual(['b', 'm', 'main', 'u']);
  });

  it('never name where a crewmate is', () => {
    const near = (lat: number) =>
      run([STAGES, ['const livePins = useMemo', '// Meeting points present but']], {
        ...scope(false),
        peers: [{ userId: 'u1', username: 'Dana', lat, lng: -81.4, serverAt: new Date().toISOString() }],
        sosList: [], now: Date.now(), nearStageName, formatStaleness,
        isPeerStale: () => false, headingToArrow: () => null, formatBatteryLabel: () => null, formatShareWindow: () => null,
        getInitials: () => 'D', FIND_FRIEND_COPY: { nearStage: (name: string) => `near ${name}` },
      }, 'livePins[0].sublabel') as string;
    expect(near(28.5)).not.toContain('near');
    expect(near(28.51)).toContain('near Main');
  });

  it.each([['u', 'stages:b'], ['main', 'main']])('show on map for stage %s opens the card of %s', (focusPinId, opened) => {
    const selectPin = vi.fn();
    run([STAGES, ['const focusedPinRef = ', '// Toggle placement mode in the WebView']], {
      ...scope(false), focusPinId, selectPin,
      useRef: (current: unknown) => ({ current }), useEffect: (fn: () => void) => fn(),
      phase: 'map', docGen: 1, webRef: { current: {} }, focusZoomRef: {}, onFocusHandled: undefined,
    }, 'null');
    expect(selectPin).toHaveBeenCalledTimes(1);
    expect(selectPin.mock.calls[0]![0].id).toBe(opened);
  });

  it('are one offline row with the names under it, and the row leads nowhere', () => {
    expect(src).toContain("listedStages.map((pin) => ({ kind: 'place', pin, sub: pin.memberNames?.join(', '), glyph: false }))");
    const row = (pin: MapPin) => run([['const awayFrom = (', 'const renderRow = (']], {
      React: { createElement: (type: unknown, props: unknown) => ({ type, props }) },
      View: 'View', Text: 'Text', AppPressable: 'AppPressable', styles: {}, readOnly: false, MAP_COPY: {},
      selfCoord: { latitude: 28.52, longitude: -81.4 }, haversineDistance, formatDistance, pin,
    }, "placeRow(pin, pin.memberNames?.join(', '), null)") as Node;
    expect(row(group())).toMatchObject({
      type: 'View', props: { accessibilityLabel: '3 stages, locations TBA, Basscon, Mutate, Unreal' },
    });
    expect(row(drawn(false)[0]!)).toMatchObject({
      type: 'AppPressable', props: { accessibilityLabel: expect.stringMatching(/^Main, .+ away$/) },
    });
  });

  it('show their whole label in the map document, and a stage name keeps its width limit', () => {
    const html = buildMapHtml(null, {}, null);
    const code = html.slice(html.indexOf('function renderMapData('), html.indexOf('// Zone polygons (Phase 4A).'));
    const made: { style: Record<string, string>; attrs: Record<string, string>; textContent?: string }[] = [];
    const createElement = () => {
      const attrs: Record<string, string> = {};
      const el = { style: {}, attrs, appendChild: () => {}, addEventListener: () => {}, setAttribute: (k: string, v: string) => void (attrs[k] = v) };
      made.push(el);
      return el;
    };
    class Marker { setLngLat() { return this; } addTo() { return this; } }
    new Function(
      'document', 'maplibregl', 'markers',
      `var DISC_MAP, KEEP_ALL_DISCS, MAPDATA_MARKERS = []; function shade(c) { return c; } function markSelected() {} ${code}; renderMapData({}, markers);`,
    )({ createElement }, { Marker }, [{ kind: 'stage', label: group().label, group: true }, { kind: 'stage', label: 'Main' }]);
    const tags = made.filter((el) => el.textContent);
    expect(tags.map((el) => [el.style.maxWidth, el.attrs['aria-label']])).toEqual([
      ['none', '3 stages, locations TBA'],
      [undefined, 'Stage: Main'],
    ]);
  });
});

type Node = ReactElement<Record<string, unknown> & { children?: unknown }>;

/** The text and the control names of the card, in order. */
function card(place: MapPlace, titleLines: unknown[] = []): string[] {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node === 'string') return void out.push(node);
    if (!node || typeof node !== 'object') return;
    const { type, props } = node as Node;
    if (typeof type === 'function') return walk((type as (p: unknown) => unknown)(props));
    if (type === 'Button' || type === 'AppPressable') out.push(`[${String(props.label ?? props.accessibilityLabel)}]`);
    if (props.accessibilityRole === 'header') titleLines.push(props.numberOfLines);
    walk(props.children);
  };
  walk(MapPlaceCard({
    place, selfCoord: { latitude: 28.501, longitude: -81.4 }, geoState: 'on',
    onShowWay: () => {}, onSetMeetingPoint: () => {}, onLocate: () => {}, onClose: () => {},
  }));
  return out;
}

describe('the card of stages with no spot', () => {
  beforeEach(() => { h.readOnly = false; h.sets = []; });

  it('has the names, that the locations are not out, and Close, on a live and on an ended festival', () => {
    const expected = ['Basscon, Mutate, Unreal', 'Exact locations not announced yet', '[Close]'];
    expect(card(placeFromPin(group()))).toEqual(expected);
    h.readOnly = true;
    expect(card(placeFromPin(group()))).toEqual(expected);
  });

  it('leads to the sets of its stages once one has a set', () => {
    h.sets = [{ stageId: 'u', dayIndex: 1 }];
    expect(card(placeFromPin(group()))).toEqual([
      'Basscon, Mutate, Unreal', 'Exact locations not announced yet', "[See these stages' sets]", "See these stages' sets", '[Close]',
    ]);
  });

  it('never cuts the names of a group, and keeps the limit on one long name', () => {
    const lines: unknown[] = [];
    card(placeFromPin(group()), lines);
    card(placeFromPin(drawn(false)[0]!), lines);
    expect(lines).toEqual([undefined, 3]);
  });

  it('keeps every action on a placed stage', () => {
    const labels = card(placeFromPin(drawn(false)[0]!));
    expect(labels).toEqual(expect.arrayContaining(['[Share]', '[Close]', '[Show the way]', '[Set as meeting point]']));
  });
});
