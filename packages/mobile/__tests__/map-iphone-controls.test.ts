// There is no React renderer in this node harness, so these run OfflineMap's own blocks with stub state.
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import {
  NEAREST_AMENITY_TYPES,
  amenitiesToDraw,
  amenityChipTypes,
  amenityGlyph,
  amenityIconPath,
  mapPlaceRef,
  nearestStep,
  nearestTarget,
  nextAmenityType,
  type MapPin,
} from '@festie/shared/utils';
import { spacing } from '@festie/shared/tokens';
import { read } from './read-source';

const src = read('components/OfflineMap.tsx');

function between(from: string, to: string): string {
  const start = src.indexOf(from);
  expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
  const end = src.indexOf(to, start);
  expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
  return src.slice(start, end);
}

/** Runs a slice of OfflineMap with the given names in scope and returns one of its constants. */
function run(code: string, scope: Record<string, unknown>, result: string): unknown {
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(scope), `${js}; return ${result};`)(...Object.values(scope));
}

const amenity = (id: string, amenityType: MapPin['amenityType']): MapPin => ({
  id, kind: 'amenity', label: id, amenityType, latitude: 28.5, longitude: -81.4,
});
const PINS = [amenity('aid', 'medical'), amenity('tap', 'water'), amenity('tacos', 'food')];

describe('what the map draws', () => {
  const block = between('const aboutPin = mapPlaceRef(', '// Zone centroids feed the camera');
  const drawn = (over: Record<string, unknown> = {}) => {
    const scope = {
      useMemo: (fn: () => unknown) => fn(),
      colors: { accent: { aqua: 'aqua' } },
      stagePins: [{ id: 'main', kind: 'stage', label: 'Main', latitude: 28.5, longitude: -81.4 }],
      amenityPins: PINS,
      place: null, pursue: null, chosenAmenity: null, inEditor: false,
      amenitiesToDraw, mapPlaceRef, amenityGlyph, amenityIconPath,
      ...over,
    };
    return (run(block, scope, 'mapMarkers') as { id: string }[]).map((m) => m.id);
  };

  it('opens on the stages and first aid, and adds one chosen type', () => {
    expect(drawn()).toEqual(['main', 'aid']);
    expect(drawn({ chosenAmenity: 'food' })).toEqual(['main', 'aid', 'tacos']);
  });

  it('never hides the place that the card or the way bar is about', () => {
    expect(drawn({ place: { kind: 'amenity', id: 'tap' } })).toEqual(['main', 'aid', 'tap']);
    expect(drawn({ pursue: { id: 'amenity:tap' } })).toEqual(['main', 'aid', 'tap']);
    expect(drawn({ pursue: { id: 'sos:u1' }, chosenAmenity: 'water' })).toEqual(['main', 'aid', 'tap']);
  });

  it('draws every pin in the organizer editor, armed or not', () => {
    expect(drawn({ inEditor: true })).toEqual(['main', 'aid', 'tap', 'tacos']);
    // The editor's mode is 'off' between two targets, so the editor is known by its draft points.
    expect(src).toContain('const inEditor = draftPoints !== undefined;');
    expect(read('components/admin/festival-map/MapAuthoringPane.tsx')).toContain('draftPoints={draftPoints}');
    expect(read('app/(tabs)/map.tsx')).not.toContain('draftPoints');
    expect(src).toContain('{!inEditor && chipTypes.length > 0 ? (');
  });
});

describe('chip taps', () => {
  const block = between('const chipTypes = useMemo(', '// Phase 3A: choose the basemap');
  const tap = (type: string, over: Record<string, unknown> = {}) => {
    const calls = { setChosenAmenity: vi.fn(), setNearestNotice: vi.fn(), setPendingNearest: vi.fn(), runNearest: vi.fn(), setPlacement: vi.fn() };
    const scope = {
      useMemo: (fn: () => unknown) => fn(),
      amenityPins: PINS, readOnly: false, pursue: null, pendingNearest: null, chosenAmenity: null, placing: false,
      NEAREST_AMENITY_TYPES, amenityChipTypes, nextAmenityType,
      ...calls, ...over,
    };
    (run(block, scope, 'chooseAmenity') as (t: string) => void)(type);
    return calls;
  };

  it('Medical is chosen and starts the way to the nearest', () => {
    const calls = tap('medical');
    expect(calls.setChosenAmenity).toHaveBeenCalledWith('medical');
    expect(calls.runNearest).toHaveBeenCalledWith('medical');
  });

  it('Food only filters, and a second tap clears it', () => {
    const calls = tap('food', { chosenAmenity: 'food' });
    expect(calls.setChosenAmenity).toHaveBeenCalledWith(null);
    expect(calls.runNearest).not.toHaveBeenCalled();
  });

  it('a type with no pin is not chosen, and its tap still asks Nearest for the "none mapped" answer', () => {
    const calls = tap('toilet');
    expect(calls.setChosenAmenity).toHaveBeenCalledWith(null);
    expect(calls.runNearest).toHaveBeenCalledWith('toilet');
    // The row stays under an open card or way bar, so that answer takes the slot from both.
    for (const branch of ['liveTarget && !nearestNotice ? (', 'peerGoneName && !nearestNotice ? (', 'place && !nearestNotice ? (']) {
      expect(src).toContain(branch);
    }
  });

  it('an archived festival never starts a Nearest route', () => {
    for (const type of ['medical', 'water', 'food']) {
      const calls = tap(type, { readOnly: true });
      expect(calls.setChosenAmenity).toHaveBeenCalledWith(type);
      expect(calls.runNearest).not.toHaveBeenCalled();
    }
  });
});

describe('chip taps while placement is armed, and a festival switch', () => {
  const nearestBlock = between('const runNearest = useCallback(', 'useEffect(() => {\n    if (!selfCoord || !pendingNearest)');
  const chipBlock = between('const chipTypes = useMemo(', '// Phase 3A: choose the basemap');
  const effectBlock = between('const festivalId = festival?.id;', '// The card and bar sit outside');
  const noticeBlock = between('const slotFree = ', '// accessibilityLiveRegion is Android-only');

  type State = Record<string, unknown>;
  /** Changes the state through `act`, then runs the effects whose deps changed, as React would. */
  const step = (start: State, act: (scope: State) => void): State => {
    const state = { ...start };
    const setters = Object.fromEntries(
      Object.keys(start).map((key) => [
        `set${key.charAt(0).toUpperCase()}${key.slice(1)}`,
        (value: unknown) => { state[key] = value; },
      ]),
    );
    const scope = () => ({
      useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn,
      amenityPins: PINS, readOnly: false, selfCoord: null, locate: () => {}, flyTo: () => {},
      NEAREST_AMENITY_TYPES, amenityChipTypes, nextAmenityType, nearestStep, nearestTarget,
      ...state, ...setters, interactive: !state.placing,
      setPlacement: setters.setPlacing,
    });
    const effects = () => {
      const list: { fn: () => void; deps: unknown[] }[] = [];
      run(effectBlock, { ...scope(), useEffect: (fn: () => void, deps: unknown[]) => list.push({ fn, deps }) }, 'festivalId');
      return list;
    };
    const before = effects();
    act(scope());
    effects().forEach((e, i) => { if (e.deps.some((d, j) => d !== before[i]?.deps[j])) e.fn(); });
    return state;
  };
  const START: State = {
    festival: { id: 'f1', name: 'Fest' }, placing: false, chosenAmenity: null, pendingNearest: null,
    pendingRecenter: false, nearestNotice: null, place: null, pursue: null,
  };
  const tapChip = (start: State, type: string) =>
    step(start, (scope) => (run(`${nearestBlock}\n${chipBlock}`, scope, 'chooseAmenity') as (t: string) => void)(type));
  const noticeOf = (state: State) =>
    run(noticeBlock, {
      ...state, interactive: !state.placing, liveTarget: state.pursue, peerGoneName: null, farNoticeM: null,
      locationRefused: false, geoState: 'idle', nearestMissingCopy: (type: string) => `missing ${type}`,
      locationPromptCopy: (geo: string) => geo, farFromFestivalCopy: () => 'far',
    }, 'noticeBody');

  it('a missing type tapped while placing over an SOS way bar shows its answer and keeps the route', () => {
    const sos = { id: 'sos:u1', label: 'Alex' };
    const after = tapChip({ ...START, placing: true, pursue: sos }, 'toilet');
    expect(noticeOf(after)).toBe('missing toilet');
    expect(after.placing).toBe(false);
    expect(after.pursue).toBe(sos);
  });

  it('a Nearest tap that still waits for a fix survives the end of placement', () => {
    const after = tapChip({ ...START, placing: true }, 'water');
    expect(after).toMatchObject({ placing: false, pendingNearest: 'water' });
  });

  it('a filter chip leaves placement armed', () => {
    expect(tapChip({ ...START, placing: true }, 'food')).toMatchObject({ placing: true, chosenAmenity: 'food' });
  });

  it('arming placement drops the card and the notice, and keeps the chosen type', () => {
    const open = { ...START, chosenAmenity: 'food', nearestNotice: { kind: 'missing', type: 'toilet' }, place: { id: 'tap' } };
    const after = step(open, (scope) => (scope.setPlacement as (on: boolean) => void)(true));
    expect(after).toMatchObject({ placing: true, chosenAmenity: 'food', nearestNotice: null, place: null });
  });

  it('switching festival drops the chosen type with the card and the notice', () => {
    const open = { ...START, chosenAmenity: 'food', nearestNotice: { kind: 'missing', type: 'toilet' }, place: { id: 'tap' } };
    const after = step(open, (scope) => (scope.setFestival as (next: State) => void)({ id: 'f2', name: 'Next' }));
    expect(after).toMatchObject({ chosenAmenity: null, nearestNotice: null, place: null });
  });
});

describe('closing the way bar', () => {
  const block = between('const closePursue = useCallback(', 'const chipTypes = useMemo(');
  const close = (id: string) => {
    const setChosenAmenity = vi.fn();
    const scope = { useCallback: (fn: unknown) => fn, pursue: { id }, setPursue: () => {}, returnFocusToMap: () => {}, setChosenAmenity };
    (run(block, scope, 'closePursue') as () => void)();
    return setChosenAmenity.mock.calls;
  };

  it('clears the type a Nearest route chose, and leaves the choice alone after any other route', () => {
    expect(close('amenity:tap')).toEqual([[null]]);
    for (const id of ['place:stage:main', 'peer:u1', 'sos:u1']) expect(close(id)).toEqual([]);
  });
});

describe('locate button and one tap to go', () => {
  it('looks different with and without a fix, and is busy only while finding one', () => {
    const fab = between('testID="map-recenter-fab"', '</AppPressable>');
    expect(fab).toContain("accessibilityState={{ busy: pendingRecenter && geoState === 'locating' }}");
    expect(fab).toMatch(/\) : selfCoord \? \([\s\S]*name="locate" [^>]*accent\.aqua[\s\S]*styles\.locateDot[\s\S]*\) : \(\s*<Ionicons name="locate-outline" [^>]*text\.secondary/);
  });

  it('Show the way asks for the missing fix itself, and the way bar opens Settings when only that helps', () => {
    expect(between('onShowWay={() => {', '}}')).toContain('if (!selfCoord) locate();');
    expect(src).toContain('onPress={settingsOnly || servicesOff ? openLocationSettings : locate}');
    expect(src).toContain("numberOfLines={geoState === 'denied' ? 4 : 2}");
  });
});

describe('bottom-left corner and first view', () => {
  it('tells the document what covers the map before anything frames the camera', () => {
    const inset = src.indexOf('window.__festieSetInset(${coveredBottom}, ${columnTop}, ${columnWidth})');
    expect(inset).toBeGreaterThan(0);
    for (const later of ['window.__festieSetPins(', 'window.__festieSetPeers(', 'window.__festieFitBounds(']) {
      expect(src.indexOf(later), later).toBeGreaterThan(inset);
    }
    // An input of the document would reload the whole page on a rotation.
    expect(between('buildMapHtml(\n', 'const extraHosts')).not.toMatch(/inset|covered|column/i);
  });

  it('shows zoom buttons only in the editor or with a screen reader', () => {
    expect(src).toContain('const zoomButtons = useScreenReaderEnabled() || inEditor;');
    expect(src).toContain('window.__festieSetZoomButtons(${zoomButtons})');
  });

  it('offers Show festival only away from the festival view, also with the far notice open', () => {
    expect(src).toContain('{interactive && cameraAway && (camera.bounds || camera.center) ? (');
    const button = between('testID="map-show-festival"', '</AppPressable>');
    expect(button).toContain('onPress={showFestival}');
    expect(button).toContain('accessibilityLabel={MAP_COPY.showFestival}');
    expect(src).toContain('setCameraAway(msg.away === true);');
  });

  it('names Show festival in words, level with the locate button or clear of the zoom buttons', () => {
    const button = between('testID="map-show-festival"', '</AppPressable>');
    expect(button).toContain("{MAP_COPY.showFestival + '\\u00A0'}");
    expect(button).not.toContain('<Ionicons');
    expect(button).toMatch(/bottom: zoomButtons\s+\? [^:]*24 \+ 88[^:]*\+ coveredBottom\s+: styles\.recenterFab\.bottom \+ fabInset,/);
    // The credit (two lines, 44 high, when open) sits 8 above the tab bar, and the zoom buttons (88) sit 12 above it.
    const bottom = new Function('t', 'coveredBottom', `return ${/zoomButtons\s+\? ([^:]*\S)\s+:/.exec(button)![1]};`);
    expect(bottom({ spacing }, 0) - (8 + 44 + 12 + 88)).toBe(12);
  });

  it('marks the chosen chip with a tint and an aqua label, not the border alone', () => {
    expect(src).toMatch(/chipOn: \{\s*borderColor: t\.colors\.accent\.aqua,\s*backgroundColor: t\.colors\.ring\.aqua,/);
    expect(src).toContain('style={[styles.chipText, on ? styles.chipTextOn : null]}');
    expect(src).toMatch(/chipTextOn: \{\s*color: t\.colors\.accent\.aqua,/);
  });
});

describe('the offline list of an archived festival', () => {
  it('makes stages, amenities and meeting points plain rows, and keeps SOS and live people tappable', () => {
    const inert = /if \(readOnly\) return <View style=\{styles\.row\} accessible accessibilityLabel=\{name\}>\{body\}<\/View>;/;
    expect(between('const placeRow = (', 'const renderRow = (')).toMatch(inert);
    expect(between("case 'point': {", "case 'uncoorded': {")).toMatch(inert);
    expect(between("case 'sos': {", "case 'point': {")).not.toContain('readOnly');
  });
});
