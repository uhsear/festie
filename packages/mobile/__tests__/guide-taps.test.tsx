/**
 * What the guide panel and "Where to?" do: each tap, the focus of the screen reader, the change of the words and the
 * small arrow. React runs for real here, on parts that draw nothing and keep their props.
 */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, Children, isValidElement, type ReactElement, type ReactNode, type Ref } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { durationEffects, durationSpatial } from '@festie/shared/tokens';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import type { GuideFacts } from '@festie/shared/utils/guideWords';
import GuidePanel, { numberSize, type GuidePanelProps, type GuidePanelView } from '../components/guide/GuidePanel';
import GuideRowArrow from '../components/guide/GuideRowArrow';
import WhereToSheet, { type GuideSelf, type WhereToSheetProps } from '../components/guide/WhereToSheet';

interface PartProps {
  children?: ReactNode;
  ref?: Ref<Part>;
  style?: unknown;
  label?: string;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  maxFontSizeMultiplier?: number;
  onPress?: () => void;
  onClose?: () => void;
  onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void;
}
interface Part {
  type: string;
  props: PartProps;
}

const h = await vi.hoisted(async () => {
  const { useImperativeHandle, useLayoutEffect, useState } = await import('react');
  const parts = new Set<Part>();
  const part = (type: string) =>
    function HeldPart({ ref, ...props }: PartProps) {
      const [self] = useState<Part>(() => ({ type, props }));
      useImperativeHandle(ref, () => self);
      useLayoutEffect(() => {
        self.props = props;
        parts.add(self);
        return () => void parts.delete(self);
      });
      return props.children ?? null;
    };
  const useSharedValue = (start: number) =>
    useState(() => {
      let value = start;
      return { get: () => value, set: (next: number) => void (value = next) };
    })[0];
  return {
    parts,
    part,
    useSharedValue,
    screen: { width: 390, height: 844, large: false, reduce: false },
    focus: vi.fn<(node: Part) => void>(),
    announce: vi.fn<(message: string | null) => void>(),
    withTiming: vi.fn((to: number) => to),
  };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: { setAccessibilityFocus: h.focus },
  ScrollView: h.part('ScrollView'),
  Text: h.part('Text'),
  View: h.part('View'),
  findNodeHandle: (node: unknown) => node,
  useWindowDimensions: () => ({ width: h.screen.width, height: h.screen.height, fontScale: 1 }),
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: h.part('Animated.View') },
  Easing: { bezier: () => undefined },
  useAnimatedStyle: (read: () => object) => ({ read }),
  useSharedValue: h.useSharedValue,
  withTiming: h.withTiming,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('react-native-svg', () => ({ default: h.part('Svg'), Path: () => null }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => h.screen.reduce }));
vi.mock('../hooks/useAnnounce', () => ({ useAnnounceIos: h.announce }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  bigNumberType: (size: number) => ({ size }),
  makeStyles: () => () => new Proxy({}, { get: () => ({}) }),
  typeStyle: () => ({}),
  useLargeText: () => h.screen.large,
  useTokens: () => ({ colors: { accent: {}, bg: { secondary: '#1a1a1a' }, stage: { fallback: '#888888' }, text: {} }, iconSize: {}, spacing: { 4: 16 } }),
}));
// The parts that a finger presses. A row shows its words, and the distance as its end.
vi.mock('../components/PressableScale', () => ({ default: h.part('AppPressable') }));
vi.mock('../components/Row', () => {
  const Press = h.part('AppPressable');
  return { default: ({ name, second, end, label, onPress }: { name: string; second: ReactNode; end: ReactNode; label: string; onPress: () => void }) => <Press accessibilityLabel={label} onPress={onPress}>{name}{second}{end}</Press> };
});
vi.mock('../components/StageName', () => ({ StageRail: () => null }));
vi.mock('../components/guide/GuidePictures', () => ({ GuideDisc: () => null }));
vi.mock('../components/Sign', () => ({ default: () => null }));
vi.mock('../components/Avatar', () => ({ default: () => null }));
vi.mock('../components/Button', () => ({ default: h.part('Button') }));
vi.mock('../components/DisplayWords', () => ({ default: ({ text }: { text: string }) => text }));
vi.mock('../components/EndFade', () => ({ default: () => null, useScrollMore: () => ({ more: false, less: false, scrollProps: {} }) }));
vi.mock('../components/FestieIcon', () => ({ default: () => null }));
vi.mock('../components/CountBadge', () => ({ default: () => null }));
vi.mock('../components/SheetShell', () => ({ default: h.part('SheetShell') }));
vi.mock('../components/SosControl', () => ({ default: () => null, SOS_CLEARANCE: 72, SOS_CONTROL_SIZE: 64 }));

/** The parts make no element, only text, so React needs no more of a page than this. */
function emptyPage() {
  const nothing = () => {};
  const ownerDocument = { nodeType: 9, addEventListener: nothing, createTextNode: (nodeValue: string) => ({ nodeType: 3, nodeValue }) };
  return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument, addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
}

let root: { render: (node: ReactNode) => void; unmount: () => void };
const render = (node: ReactElement) => act(() => root.render(node));
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const all = (type: string) => [...h.parts].filter((p) => p.type === type).map((p) => p.props);
const nameOf = ({ accessibilityLabel, label }: PartProps) => accessibilityLabel ?? label;
const focused = () => h.focus.mock.calls.map(([node]) => nameOf(node.props) ?? node.props.accessibilityRole);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  Object.assign(h.screen, { width: 390, height: 844, large: false, reduce: false });
  vi.clearAllMocks();
  root = createRoot(emptyPage());
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const CACTUS: GuideFacts = { kind: 'meeting-point', name: 'The big cactus', trust: 'sure', turn: 'ahead', cardinal: 'North', distanceM: 320, errorM: 8, trouble: null, fixAgeMs: 500, units: 'imperial' };
const GO: GuidePanelView = { state: 'go', facts: CACTUS };
const FRIEND_GONE: GuidePanelView = { state: 'gone', kind: 'peer', name: 'Maya', onlyPosition: false };
const onAction = vi.fn<GuidePanelProps['onAction']>();
const onSay = vi.fn<GuidePanelProps['onSay']>();
const panel = (view: GuidePanelView, props: Partial<GuidePanelProps> = {}) => (
  <GuidePanel placeKey="mp:cactus" view={view} crewId="c1" nudge={{ status: 'idle', message: null }} onAction={onAction} onSay={onSay} {...props} />
);
const WORDS = 'Straight ahead, north. 1,050 feet to The big cactus. 5 min walk, straight line.';
const words = () => all('AppPressable').map(nameOf)[0];

describe('a tap in the panel', () => {
  it.each<[string, GuidePanelView, Record<string, string>]>([
    ['on the way', GO, { 'Change place': 'change', End: 'end', 'Show the map': 'face', 'See The big cactus? Face it and tap': 'face-it' }],
    ['no GPS', { state: 'no-fix' }, { 'Try again': 'retry', End: 'end' }],
    ['precise off', { state: 'precise-off' }, { 'Open Settings': 'settings', End: 'end' }],
    ['location off', { state: 'location-off', kind: 'stage', name: 'Mesa' }, { 'Turn on location': 'turn-on-location', End: 'end' }],
    ['far away', { state: 'far', distanceM: 96_560, units: 'imperial' }, { 'Get directions': 'directions', End: 'end' }],
    ['friend gone', FRIEND_GONE, { 'Looking for you': 'nudge', 'Change place': 'change', End: 'end' }],
    ['at an SOS', { state: 'here', facts: { ...CACTUS, kind: 'sos', name: 'Theo', targetAgeMs: 95_000 } }, { 'Call 911': 'call-911', Done: 'end' }],
  ])('does what the button says: %s', (_name, view, expected) => {
    render(panel(view, { face: 'arrow', canFaceIt: view.state === 'go' }));
    const did = all('Button').map((button) => {
      onAction.mockClear();
      button.onPress!();
      return [nameOf(button), onAction.mock.calls.flat().join()];
    });
    expect(Object.fromEntries(did)).toEqual(expected);
    expect(did).toHaveLength(Object.keys(expected).length);
  });

  it('changes the face with the small sign on a narrow screen too', () => {
    h.screen.width = 320;
    render(panel(GO, { face: 'map' }));
    all('AppPressable').find((p) => p.accessibilityLabel === 'Show the big arrow')!.onPress!();
    expect(onAction.mock.calls).toEqual([['face']]);
  });

  it('on the words says all of them again', () => {
    render(panel(GO));
    all('AppPressable')[0]!.onPress!();
    expect(onSay.mock.calls).toEqual([[WORDS]]);
  });

  it('cuts a long name on "Face it" for the eye only', () => {
    render(panel({ state: 'go', facts: { ...CACTUS, name: 'Kaleidoscope Amphitheatre' } }, { canFaceIt: true }));
    const button = all('Button').find((b) => b.label!.includes('Face it'))!;
    expect(button.label).toBe('See Kaleidoscop…? Face it and tap');
    expect(button.accessibilityLabel).toBe('See Kaleidoscope Amphitheatre? Face it and tap');
  });
});

describe('the distance', () => {
  /** The unit beside it is smaller. */
  const size = () => Math.max(...all('Text').flatMap((p) => (p.style as { size?: number }[])[0]?.size ?? []));
  it.each([[390, 844, false, 88], [390, 844, true, 88], [390, 667, false, 64], [320, 568, false, 64], [320, 568, true, 52]])('is as large as the design says on %i x %i, large text %s', (width, height, large, most) => {
    Object.assign(h.screen, { width, height, large });
    render(panel(GO));
    expect(size()).toBe(most);
  });
  it('shrinks so that the longest line fits', () => {
    h.screen.width = 320;
    render(panel({ state: 'go', facts: { ...CACTUS, trust: 'rough', distanceM: 740 } }));
    expect(size()).toBeGreaterThan(45);
    expect(size()).toBeLessThan(60);
  });
  it('keeps its size while only the digits change', () => {
    const of = (value: string) => numberSize({ about: true, value, unit: 'ft' }, 288, false, false);
    expect(of('1,100')).toBe(of('2,450'));
  });
});

describe('a new state', () => {
  const opacity = () => h.withTiming.mock.calls.map(([to]) => to);

  it('fades the old words out before the new ones come', () => {
    render(panel(GO));
    h.withTiming.mockClear();
    render(panel(FRIEND_GONE));
    expect(words()).toBe(WORDS);
    expect(opacity()).toEqual([0]);
    pass(durationEffects.fast);
    expect(words()).toMatch(/^Maya stopped sharing\./);
    expect(opacity()).toEqual([0, 1]);
  });
  it('shows at once, without a fade, with Reduce Motion', () => {
    h.screen.reduce = true;
    render(panel(GO));
    render(panel(FRIEND_GONE));
    expect(words()).toMatch(/^Maya stopped sharing\./);
    expect(opacity()).not.toContain(0);
  });
  it('shows a new number inside one state at once', () => {
    render(panel(GO));
    render(panel({ state: 'go', facts: { ...CACTUS, distanceM: 160 } }));
    expect(words()).toContain('520 feet');
  });
  it.each([false, true])('slides the ground to its new height, but not with Reduce Motion: %s', (reduce) => {
    h.screen.reduce = reduce;
    render(panel(GO));
    const layOut = (height: number) => act(() => all('View').find((v) => v.onLayout)!.onLayout!({ nativeEvent: { layout: { height } } }));
    const top = () => {
      const styles = all('Animated.View').flatMap((v) => (v.style as unknown[]).flat()) as { read?: () => { transform?: { translateY: number }[] } }[];
      return styles.map((s) => s.read?.().transform?.[0]!.translateY).find((y) => y !== undefined);
    };
    layOut(200);
    expect(opacity()).not.toContain(200);
    expect(top()).toBe(844 - 200);
    layOut(300);
    expect(opacity().includes(300)).toBe(!reduce);
    expect(top()).toBe(844 - 300);
  });
  it('speaks what became of the push, and only there', () => {
    const sent = { nudge: { status: 'sent', message: 'Sent.' } } as const;
    render(panel(FRIEND_GONE, sent));
    expect(h.announce).toHaveBeenLastCalledWith('Sent.');
    expect(all('View').map(nameOf)).toContain('Sent.');
    h.screen.reduce = true;
    render(panel(GO, sent));
    expect(h.announce).toHaveBeenLastCalledWith(null);
  });
});

describe('the screen reader', () => {
  it('starts at the words, and again for a new place', () => {
    render(panel(GO));
    expect(focused()).toEqual([WORDS]);
    render(panel(GO));
    expect(focused()).toHaveLength(1);
    render(panel(GO, { placeKey: 'stage:mesa' }));
    expect(focused()).toEqual([WORDS, WORDS]);
  });

  const openSheet = () => {
    render(panel(GO));
    render(panel(GO, { sheetOpen: true }));
    h.focus.mockClear();
  };
  it('goes to the words after a pick, once the sheet is gone', () => {
    openSheet();
    render(panel(GO, { placeKey: 'stage:mesa' }));
    pass(durationSpatial.slow - 1);
    expect(focused()).toEqual([]);
    pass(1);
    expect(focused()).toEqual([WORDS]);
  });
  it('goes to the words when the new place comes one step before or after the sheet closes', () => {
    for (const between of [{ placeKey: 'stage:mesa', sheetOpen: true }, { placeKey: 'mp:cactus' }]) {
      openSheet();
      render(panel(GO, between));
      render(panel(GO, { placeKey: 'stage:mesa' }));
      pass(durationSpatial.slow);
      expect(focused()).toEqual([WORDS]);
    }
  });
  it('goes back to "Change place" when nothing was picked', () => {
    openSheet();
    render(panel(GO));
    pass(durationSpatial.slow);
    expect(focused()).toEqual(['Change place']);
  });
  it('goes to the words when there is no such button any more', () => {
    openSheet();
    h.screen.reduce = true;
    render(panel({ state: 'no-fix' }));
    pass(durationSpatial.slow);
    expect(focused()).toEqual([expect.stringMatching(/^No GPS here\./)]);
  });
});

/** Metres east and north of the start. */
const at = (east: number, north: number) => ({ latitude: 28.5 + north / 111_195, longitude: -81.4 + east / (111_195 * Math.cos((28.5 * Math.PI) / 180)) });
const SELF: GuideSelf = { coord: at(0, 0), accuracyM: 8, ageMs: 500, headingDeg: 0, headingErrDeg: 8 };
const PLACES: GuidePlace[] = [
  { key: 'sos:theo', kind: 'sos', name: 'Theo', coord: at(-232, 140), ageMs: 95_000, accuracyM: 8 },
  { key: 'peer:maya', kind: 'peer', name: 'Maya', coord: at(160, 210), ageMs: 4000, driftMs: 4000, accuracyM: 8 },
  { key: 'amenity:far', kind: 'amenity', name: 'Refill by the gate', coord: at(400, 0), amenityType: 'water' },
  { key: 'amenity:close', kind: 'amenity', name: 'Refill behind Mesa', coord: at(60, 130), amenityType: 'water' },
  { key: 'stage:mesa', kind: 'stage', name: 'Mesa', coord: at(300, 360) },
];
const onPick = vi.fn<WhereToSheetProps['onPick']>();
const onClose = vi.fn<WhereToSheetProps['onClose']>();
const sheet = (props: Partial<WhereToSheetProps> = {}) => (
  <WhereToSheet visible onClose={onClose} onPick={onPick} places={PLACES} currentKey={null} lastKey={null} self={SELF} units="imperial" setLineOf={() => null} {...props} />
);
const choices = () => all('AppPressable').map((p) => nameOf(p)!.split(',')[0]);

describe('"Where to?"', () => {
  it('gives the key of the place that was tapped', () => {
    render(sheet());
    const picked = all('AppPressable').map((row) => {
      onPick.mockClear();
      row.onPress!();
      return [nameOf(row)!.split(',')[0], onPick.mock.calls.flat().join()];
    });
    expect(Object.fromEntries(picked)).toEqual({
      'Guide me to Theo': 'sos:theo',
      'Guide me to Maya': 'peer:maya',
      'Guide me to the nearest Water': 'amenity:close',
      'Guide me to Mesa': 'stage:mesa',
    });
    expect(onClose).not.toHaveBeenCalled();
  });
  it('closes', () => {
    render(sheet());
    all('SheetShell')[0]!.onClose!();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });
  it('sends the screen reader to its title once it stands', () => {
    render(sheet());
    expect(focused()).toEqual([]);
    pass(durationSpatial.med);
    expect(h.focus.mock.calls[0]![0].props.accessibilityRole).toBe('header');
    expect(isValidElement<{ text: string }>(h.focus.mock.calls[0]![0].props.children) && h.focus.mock.calls[0]![0].props.children.props.text).toBe('Where to?');
  });
  it('keeps the title and each group title inside the text limit', () => {
    render(sheet());
    const titles = all('Text').filter((p) => p.accessibilityRole === 'header');
    expect(titles).toHaveLength(4);
    for (const title of titles) expect(title.maxFontSizeMultiplier).toBeLessThanOrEqual(1.4);
  });
  it('calls a place the nearest only when no nearer one was left out', () => {
    render(sheet({ currentKey: 'amenity:close' }));
    expect(choices()).toContain('Guide me to the next Water');
    expect(choices()).not.toContain('Guide me to the nearest Water');
    expect(all('Text').map((p) => p.children)).toContain('Next Water');
    render(sheet({ currentKey: 'amenity:far' }));
    expect(choices()).toContain('Guide me to the nearest Water');
  });
  // The end of a Row drops under a name that gets too narrow (kit-row-faces.test.tsx).
  it('gives each place its distance, as the end of a row', () => {
    const beside = () => all('AppPressable').filter((p) => Children.toArray(p.children).some((c) => isValidElement(c) && c.type === GuideRowArrow)).length;
    const shown = () => all('Text').filter((p) => /\d ft$/.test(String(p.children))).length;
    for (const [width, large] of [[390, true], [320, false], [320, true]] as const) {
      Object.assign(h.screen, { width, large });
      render(sheet());
      expect(shown()).toBe(4);
      expect(beside(), `${width} ${large}`).toBe(4);
    }
  });
});

describe('the small arrow', () => {
  const arrow = (offDeg: number | null, distanceM = 300) => <GuideRowArrow way={{ distanceM, offDeg, inside: false }} units="metric" />;
  it('turns clockwise for a place at the right', () => {
    const turns = () => all('View').flatMap((v) => (v.style as { transform?: { rotate: string }[] }).transform ?? []);
    render(arrow(45));
    expect(turns()).toEqual([{ rotate: '45deg' }]);
    render(arrow(-90));
    expect(turns()).toEqual([{ rotate: '-90deg' }]);
    render(arrow(null));
    expect(turns()).toEqual([]);
  });
  it('holds the number for a small change, and follows a real one', () => {
    const shown = (distanceM: number) => {
      render(arrow(0, distanceM));
      return all('Text')[0]!.children;
    };
    expect(shown(300)).toBe('300 m');
    expect(shown(306)).toBe('310 m');
    // 2 m back is noise. From the 300 of the start it would be a real change.
    expect(shown(304)).toBe('310 m');
    expect(shown(290)).toBe('290 m');
  });
});
