/**
 * "What you caught" on the phone, run for real on parts that draw nothing and keep their props: a refused mark is taken
 * back, a list that arrives late takes no mark back, and a double tap counts once.
 */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, type ReactElement, type ReactNode, type Ref } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CaughtScreen from '../app/caught';

interface PartProps {
  children?: ReactNode;
  end?: ReactNode;
  label?: string;
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean };
  onPress?: () => void;
  onStartShouldSetResponderCapture?: () => boolean;
  ref?: Ref<unknown>;
  testID?: string;
}
interface Section {
  title: string;
  data: unknown[];
}
interface ListProps {
  sections: Section[];
  renderItem: (row: { item: unknown; index: number }) => ReactNode;
  renderSectionHeader: (of: { section: Section }) => ReactNode;
  ListHeaderComponent: ReactNode;
}

const h = await vi.hoisted(async () => {
  const { useImperativeHandle, useLayoutEffect, useState } = await import('react');
  const parts = new Set<{ props: PartProps }>();
  const Part = (props: PartProps) => {
    const [self] = useState(() => ({ props }));
    useImperativeHandle(props.ref, () => self);
    useLayoutEffect(() => {
      self.props = props;
      parts.add(self);
      return () => void parts.delete(self);
    });
    return [props.children, props.end];
  };
  const store = (state: object) => Object.assign((select: (s: object) => unknown) => select(state), { getState: () => state });
  const row = { stageId: 's', stageName: 'Main', dayIndex: 0, startTime: '18:00', endTime: '19:00', note: null };
  const list = {
    festival: { id: 'f1', name: 'Past Fest', timeZone: 'UTC', days: [{ date: '2020-04-24', label: 'Friday' }] },
    planned: [
      { ...row, setId: 'a', artist: 'Artist A', rating: null, caught: null },
      { ...row, setId: 'b', artist: 'Artist B', rating: 4, caught: true },
    ],
  };
  return { parts, Part, store, list, Nothing: () => null, fetchWrap: vi.fn(), markCaught: vi.fn(), rateSet: vi.fn(), clearSetRating: vi.fn(), setFocus: vi.fn(), refocus: () => {} };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {}, setAccessibilityFocus: h.setFocus, isScreenReaderEnabled: () => Promise.resolve(false) },
  BackHandler: {},
  Platform: { OS: 'ios' },
  Pressable: h.Part,
  SectionList: ({ sections, renderItem, renderSectionHeader, ListHeaderComponent }: ListProps) => [
    <h.Part key="top">{ListHeaderComponent}</h.Part>,
    ...sections.flatMap((s) => [
      <h.Part key={s.title}>{renderSectionHeader({ section: s })}</h.Part>,
      ...s.data.map((item, index) => <h.Part key={`${s.title}-${index}`}>{renderItem({ item, index })}</h.Part>),
    ]),
  ],
  StyleSheet: { create: (styles: object) => styles },
  Text: h.Part,
  View: h.Part,
  findNodeHandle: (part: unknown) => part,
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: h.Part, createAnimatedComponent: (part: unknown) => part },
  FadeIn: { duration: () => undefined },
  FadeInLeft: {},
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('expo-router', async () => {
  const { useEffect, useState } = await import('react');
  return {
    Stack: { Screen: h.Nothing },
    useFocusEffect: (effect: () => void) => {
      const [visit, setVisit] = useState(0);
      h.refocus = () => setVisit((n) => n + 1);
      useEffect(effect, [effect, visit]);
    },
    useLocalSearchParams: () => ({ festival: 'f1' }),
    useRouter: () => ({}),
  };
});
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: h.store({ user: { id: 'u1' } }),
  useFestivalDataStore: h.store({ currentFestival: { id: 'f1' }, sets: [], days: [], stages: [], festivals: [] }),
  useUIStore: h.store({ showToast: () => {} }),
}));
vi.mock('@festie/shared/hooks', () => ({ useFestivalArchivedById: () => false }));
vi.mock('@festie/shared/services', () => ({
  api: {},
  fetchWrap: h.fetchWrap,
  isApiClientError: () => false,
  mapErrorToUserMessage: () => '',
  markCaught: h.markCaught,
  rateSet: h.rateSet,
  clearSetRating: h.clearSetRating,
}));
vi.mock('../hooks/useTokens', () => {
  const anything: object = new Proxy({}, { get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : anything) });
  return { MAX_FONT_SCALE: 1, makeStyles: () => () => new Proxy({}, { get: () => ({}) }), typeStyle: () => ({}), useLargeText: () => false, useTokens: () => anything };
});
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: () => {}, warning: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../lib/priorityColor', () => ({ priorityColor: () => '' }));
vi.mock('../lib/prioritySymbol', () => ({ PRIORITY_BUTTONS: [] }));
vi.mock('../lib/dayOfRoutes', () => ({ SCHEDULE_HREF: '/' }));
vi.mock('../components/AppPressable', () => ({ default: h.Part }));
vi.mock('../components/ArtistName', () => ({ artistOpenActions: () => undefined }));
vi.mock('../components/Button', () => ({ default: h.Part }));
vi.mock('../components/PressableScale', () => ({ default: h.Part }));
vi.mock('../components/day/SetRow', () => ({ default: h.Part }));
vi.mock('../components/EmptyState', () => ({ default: h.Nothing }));
vi.mock('../components/IconButton', () => ({ default: h.Nothing }));
vi.mock('../components/LoadErrorState', () => ({ default: h.Nothing }));
vi.mock('../components/Notice', () => ({ default: h.Nothing }));
vi.mock('../components/PriorityIcon', () => ({ default: h.Nothing }));
vi.mock('../components/Row', () => ({ default: ({ ref }: { ref: Ref<unknown> }) => <h.Part ref={ref} testID="day" /> }));
vi.mock('../components/SetRatingSummary', () => ({ default: h.Nothing }));
vi.mock('../components/Sign', () => ({ default: h.Nothing }));
vi.mock('../components/Skeleton', () => ({ Skeleton: h.Nothing }));
vi.mock('../components/TextField', () => ({ default: h.Nothing }));

const all = () => [...h.parts].map((p) => p.props);
const named = (name: RegExp) => all().find((p) => name.test(p.accessibilityLabel ?? p.label ?? ''));
const press = (name: RegExp) => act(async () => void named(name)!.onPress!());
const missedA = () => named(/^Missed it, Artist A$/)!.accessibilityState!.selected;
const touchIsTaken = () => all().some((p) => p.onStartShouldSetResponderCapture?.());

/** The parts make no element, only text, so React needs no more of a page than this. */
function emptyPage() {
  const nothing = () => {};
  const ownerDocument = { nodeType: 9, addEventListener: nothing, createTextNode: (nodeValue: string) => ({ nodeType: 3, nodeValue }) };
  return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument, addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
}

let root: { render: (node: ReactElement) => void; unmount: () => void };
let run = 0;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['performance', 'Date'] });
  // The clock starts at 0 again, but the last touch of the test before is still known.
  vi.advanceTimersByTime((run += 1) * 60_000);
  vi.clearAllMocks();
  h.fetchWrap.mockReset().mockResolvedValue(h.list);
  h.markCaught.mockReset().mockResolvedValue(undefined);
  h.rateSet.mockReset().mockResolvedValue(undefined);
  h.clearSetRating.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  root = createRoot(emptyPage());
  await act(async () => root.render(<CaughtScreen />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a mark on What you caught', () => {
  it('stays when a list that was asked for before arrives after it', async () => {
    let arrive = () => {};
    h.fetchWrap.mockImplementationOnce(() => new Promise((done) => (arrive = () => done(h.list))));
    await act(async () => h.refocus());
    await press(/^Missed it, Artist A$/);
    await act(async () => arrive());
    expect(missedA()).toBe(true);
  });

  it('is taken back when it is refused, also when a rating makes the new list too old', async () => {
    let arrive = () => {};
    let refuse = () => {};
    h.markCaught.mockImplementationOnce(() => new Promise((_done, fail) => (refuse = () => fail(new Error('refused')))));
    h.fetchWrap.mockImplementationOnce(() => new Promise((done) => (arrive = () => done(h.list))));
    await press(/^Your rating for Artist B/);
    await press(/^Missed it, Artist A$/);
    expect(missedA()).toBe(true);
    await act(async () => refuse());
    await press(/^Nope/);
    await act(async () => arrive());
    expect(h.rateSet).toHaveBeenCalledTimes(1);
    expect(missedA()).toBe(false);
  });

  it('counts a double tap once, and clears at a second press that comes later', async () => {
    await press(/^Missed it, Artist A$/);
    vi.advanceTimersByTime(120);
    await press(/^Missed it, Artist A$/);
    expect(missedA()).toBe(true);
    vi.advanceTimersByTime(400);
    await press(/^Missed it, Artist A$/);
    expect(missedA()).toBe(false);
  });
});

describe('the focus of a screen reader after Remove', () => {
  // The parts still on the page a frame after the focus was asked for, as on the phone.
  const focusedPart = () => {
    const part = h.setFocus.mock.lastCall?.[0] as { props: PartProps } | undefined;
    return part && h.parts.has(part) ? (part.props.testID ?? part.props.label) : undefined;
  };
  const added = (setId: string) => ({ ...h.list.planned[0]!, setId, artist: `Extra ${setId}`, dayIndex: 1, caught: true });

  it('lands on the day while it has sets, and on the add button when the day went with its last set', async () => {
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
      frame();
      return 0;
    });
    const days = [...h.list.festival.days, { date: '2020-04-25', label: 'Saturday' }];
    h.fetchWrap.mockResolvedValue({ ...h.list, festival: { ...h.list.festival, days }, caughtExtra: [added('x'), added('y')] });
    await act(async () => h.refocus());
    await press(/^Remove Extra x$/);
    expect(focusedPart()).toBe('day');
    await press(/^Remove Extra y$/);
    expect(focusedPart()).toBe('Add a set');
  });
});

describe('the pill of a rating', () => {
  it('opens the five steps, and the second half of the double tap presses none of them', async () => {
    expect(touchIsTaken()).toBe(false);
    await press(/^Your rating for Artist B/);
    expect(named(/^Nope/)).toBeDefined();
    expect(touchIsTaken()).toBe(true);
    vi.advanceTimersByTime(400);
    expect(touchIsTaken()).toBe(false);
  });
});
