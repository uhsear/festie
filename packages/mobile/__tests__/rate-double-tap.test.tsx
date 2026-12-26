/**
 * Rate your night on the phone, run for real on parts that draw nothing and keep their props: a double tap answers one
 * question only, and a choice made during a save is sent after it.
 */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RateScreen from '../app/rate';
import RatingButtons from '../components/RatingButtons';

interface PartProps {
  children?: ReactNode;
  label?: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  onStartShouldSetResponderCapture?: () => boolean;
  onTouchStart?: () => void;
  onTouchEnd?: () => void;
  onTouchCancel?: () => void;
}

const h = await vi.hoisted(async () => {
  const { useLayoutEffect, useState } = await import('react');
  const parts = new Set<{ props: PartProps }>();
  const Part = (props: PartProps) => {
    const [self] = useState(() => ({ props }));
    useLayoutEffect(() => {
      self.props = props;
      parts.add(self);
      return () => void parts.delete(self);
    });
    return props.children ?? null;
  };
  const store = (state: object) => Object.assign((select: (s: object) => unknown) => select(state), { getState: () => state });
  return { parts, Part, store, Nothing: () => null, screenReader: false, reduceMotion: true, width: 1024, markCaught: vi.fn(() => Promise.resolve()), rateSet: vi.fn(), clearSetRating: vi.fn() };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {}, setAccessibilityFocus: () => {}, isScreenReaderEnabled: () => Promise.resolve(h.screenReader) },
  BackHandler: {},
  Platform: { OS: 'ios' },
  Pressable: h.Part,
  ScrollView: h.Part,
  StyleSheet: { create: (styles: object) => styles },
  Text: h.Part,
  View: h.Part,
  findNodeHandle: () => null,
  useWindowDimensions: () => ({ width: h.width, height: 800, fontScale: 1 }),
}));
vi.mock('react-native-reanimated', () => ({ default: { View: h.Part, createAnimatedComponent: (part: unknown) => part }, FadeInLeft: {} }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('expo-router', () => ({
  Stack: { Screen: h.Nothing },
  useLocalSearchParams: () => ({ festival: 'f1' }),
  usePreventRemove: () => {},
  useRouter: () => ({}),
}));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: h.store({ user: { id: 'u1' } }),
  useFestivalDataStore: h.store({ currentFestival: { id: 'f1' }, stages: [], festivals: [] }),
  useUIStore: h.store({ showToast: () => {} }),
}));
vi.mock('@festie/shared/hooks', () => ({ useFestivalArchivedById: () => false }));
vi.mock('@festie/shared/services', () => ({
  fetchWrap: async () => {
    const row = { stageId: 's', stageName: 'Main', dayIndex: 0, startTime: '18:00', endTime: '19:00', rating: null, caught: null };
    return {
      festival: { id: 'f1', name: 'Past Fest', timeZone: 'UTC', days: [{ date: '2020-04-24', label: 'Friday' }] },
      planned: ['a', 'b', 'c'].map((setId) => ({ ...row, setId, artist: `Artist ${setId}` })),
    };
  },
  isApiClientError: () => false,
  mapErrorToUserMessage: () => '',
  markCaught: h.markCaught,
  rateSet: h.rateSet,
  clearSetRating: h.clearSetRating,
}));
vi.mock('../hooks/useTokens', () => {
  const anything: object = new Proxy({}, { get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : anything) });
  return { MAX_FONT_SCALE: 1, makeStyles: () => () => new Proxy({}, { get: () => ({}) }), typeScaleCap: () => 1, typeStyle: () => ({}), useTokens: () => anything };
});
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: () => {}, warning: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => h.reduceMotion }));
vi.mock('../lib/priorityColor', () => ({ priorityColor: () => '' }));
vi.mock('../lib/prioritySymbol', () => ({ PRIORITY_BUTTONS: [] }));
vi.mock('../lib/dayOfRoutes', () => ({ SCHEDULE_HREF: '/' }));
vi.mock('../components/Button', () => ({ default: h.Part }));
vi.mock('../components/PressableScale', () => ({ default: h.Part }));
vi.mock('../components/IconButton', () => ({ default: h.Nothing }));
vi.mock('../components/PriorityIcon', () => ({ default: h.Nothing }));
vi.mock('../components/Sign', () => ({ default: h.Nothing }));
vi.mock('../components/StageName', () => ({ default: h.Nothing }));
vi.mock('../components/EmptyState', () => ({ default: ({ title, message }: { title: string; message: string }) => h.Part({ label: `${title} | ${message}` }) }));
vi.mock('../components/LoadErrorState', () => ({ default: h.Nothing }));
vi.mock('../components/DisplayWords', () => ({ default: h.Nothing }));
vi.mock('../components/TextField', () => ({ default: h.Nothing }));
vi.mock('../components/SetRatingSummary', () => ({ default: h.Nothing }));
vi.mock('../components/day/ProgressLine', () => ({ default: h.Nothing }));
vi.mock('../components/Skeleton', () => ({ Skeleton: h.Nothing }));
vi.mock('../components/ArtistName', () => ({ ArtistNameInline: h.Nothing }));

const all = () => [...h.parts].map((p) => p.props);
const named = (name: RegExp) => all().find((p) => name.test(p.accessibilityLabel ?? p.label ?? ''));
const press = (name: RegExp) => act(async () => void named(name)!.onPress!());
/** What the phone asks each view from the outside in when a finger lands: true takes the touch from the buttons. */
const touchIsTaken = () => all().some((p) => p.onStartShouldSetResponderCapture?.());

/** The parts make no element, only text, so React needs no more of a page than this. */
function emptyPage() {
  const nothing = () => {};
  const ownerDocument = { nodeType: 9, addEventListener: nothing, createTextNode: (nodeValue: string) => ({ nodeType: 3, nodeValue }) };
  return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument, addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
}

let root: { render: (node: ReactElement) => void; unmount: () => void };
const show = (node: ReactElement) => act(async () => root.render(node));
let run = 0;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['performance', 'Date'] });
  // The clock starts at 0 again, but the last touch of the test before is still known.
  vi.advanceTimersByTime((run += 1) * 60_000);
  vi.clearAllMocks();
  h.screenReader = false;
  h.reduceMotion = true;
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  root = createRoot(emptyPage());
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a double tap on Rate your night', () => {
  it.each([[1024], [390]])('presses nothing in the next step for 400 ms, %i wide', async (width) => {
    h.width = width;
    await show(<RateScreen />);
    expect(touchIsTaken()).toBe(false);
    for (const answer of [/^Saw it$/, /^Skip$/, /^Missed it$/]) {
      await press(answer);
      expect(touchIsTaken()).toBe(true);
      vi.advanceTimersByTime(400);
      expect(touchIsTaken()).toBe(false);
    }
    expect(h.markCaught.mock.calls).toEqual([['a', true, 'u1'], ['b', false, 'u1']]);
  });

  it('keeps the rating after a double tap on a step and goes on, and a later second press takes it away', async () => {
    // The real 300 ms wait before the next set, so the second tap still finds the step.
    h.reduceMotion = false;
    h.rateSet.mockResolvedValue(undefined);
    h.clearSetRating.mockResolvedValue(undefined);
    await show(<RateScreen />);
    await press(/^Saw it$/);
    vi.advanceTimersByTime(400);
    await press(/^Fire/);
    vi.advanceTimersByTime(120);
    await press(/^Fire/);
    expect(h.rateSet).toHaveBeenCalledTimes(1);
    expect(h.clearSetRating).not.toHaveBeenCalled();
    vi.advanceTimersByTime(280);
    await press(/^Fire/);
    expect(h.clearSetRating).toHaveBeenCalledTimes(1);
    // The press that takes it away also stops the move to the next set.
    await act(() => new Promise((r) => setTimeout(r, 350)));
    expect(named(/^Fire/)).toBeDefined();
    await press(/^Good/);
    vi.advanceTimersByTime(120);
    await press(/^Good/);
    await act(() => new Promise((r) => setTimeout(r, 350)));
    expect(named(/^Saw it$/)).toBeDefined();
    expect(h.clearSetRating).toHaveBeenCalledTimes(1);
  });

  it('ignores no touch of a screen reader', async () => {
    h.screenReader = true;
    await show(<RateScreen />);
    await press(/^Missed it$/);
    expect(touchIsTaken()).toBe(false);
  });
});

describe('a finger on the five steps when the next set is due', () => {
  const touch = (event: 'onTouchStart' | 'onTouchEnd' | 'onTouchCancel') => act(async () => all().forEach((p) => p[event]?.()));
  const wait = () => act(() => new Promise((r) => setTimeout(r, 350)));
  const onFiveSteps = () => named(/^Fire/) !== undefined;
  beforeEach(async () => {
    h.reduceMotion = false;
    h.rateSet.mockReset().mockResolvedValue(undefined);
    await show(<RateScreen />);
    await press(/^Saw it$/);
  });

  it.each([['press, then release'], ['release, then press']])('keeps the set until the finger lifts, and the second choice counts: %s', async (order) => {
    await press(/^Good/);
    await touch('onTouchStart');
    await wait();
    expect(onFiveSteps()).toBe(true);
    if (order.startsWith('release')) await touch('onTouchEnd');
    await press(/^Nope/);
    if (order.startsWith('press')) await touch('onTouchEnd');
    expect(h.rateSet.mock.calls.map((c) => c[1])).toEqual([4, 1]);
    await wait();
    expect(onFiveSteps()).toBe(false);
  });

  it('also holds a move that comes due while the finger is down', async () => {
    let save = () => {};
    h.rateSet.mockImplementationOnce(() => new Promise<void>((done) => (save = done)));
    await press(/^Good/);
    await touch('onTouchStart');
    await act(async () => save());
    await wait();
    expect(onFiveSteps()).toBe(true);
    await touch('onTouchEnd');
    await wait();
    expect(onFiveSteps()).toBe(false);
  });

  it.each([['onTouchEnd'], ['onTouchCancel']] as const)('moves on after a touch that pressed nothing, such as a scroll: %s', async (end) => {
    await press(/^Good/);
    await touch('onTouchStart');
    await touch(end);
    await wait();
    expect(onFiveSteps()).toBe(false);
  });

  it('stays when the press took the rating away', async () => {
    h.clearSetRating.mockResolvedValue(undefined);
    await press(/^Good/);
    vi.advanceTimersByTime(400);
    await touch('onTouchStart');
    await press(/^Good/);
    await touch('onTouchEnd');
    expect(h.clearSetRating).toHaveBeenCalledTimes(1);
    await wait();
    expect(onFiveSteps()).toBe(true);
  });

  it('forgets the finger when the steps go before it lifts', async () => {
    await touch('onTouchStart');
    await press(/^Skip$/);
    await press(/^Saw it$/);
    await press(/^Good/);
    await wait();
    expect(onFiveSteps()).toBe(false);
  });

  it('moves nobody who has not rated the set', async () => {
    await touch('onTouchStart');
    await touch('onTouchCancel');
    await wait();
    expect(onFiveSteps()).toBe(true);
  });
});

describe('a choice made while another one is being saved', () => {
  it('goes out after it, and only the last one counts', async () => {
    let save = () => {};
    h.rateSet.mockImplementationOnce(() => new Promise<void>((done) => (save = done))).mockResolvedValue(undefined);
    const onRated = vi.fn();
    await show(<RatingButtons setId="a" festivalId="f1" initial={{ rating: null, note: null }} onRated={onRated} />);
    await press(/^Good/);
    await press(/^Okay/);
    await press(/^Nope/);
    expect(h.rateSet).toHaveBeenCalledTimes(1);
    await act(async () => save());
    expect(h.rateSet.mock.calls.map((c) => c[1])).toEqual([4, 1]);
    expect(onRated).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('leaves the one that was saved in the count of the end screen when the last one is refused', async () => {
    let save = () => {};
    h.rateSet.mockImplementationOnce(() => new Promise<void>((done) => (save = done))).mockRejectedValueOnce(new Error('refused'));
    await show(<RateScreen />);
    await press(/^Saw it$/);
    await press(/^Good/);
    await press(/^Nope/);
    await act(async () => save());
    expect(h.rateSet).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 3; i++) await press(/^Skip$/);
    expect(named(/One set/)).toBeDefined();
  });
});
