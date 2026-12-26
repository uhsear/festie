/**
 * The buttons that lead out of an open sheet, pressed on the real screens. React runs for real here, on parts that
 * draw nothing and keep their props. A tap closes the sheet, and the next screen opens when the sheet is gone.
 */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARCHIVE_COPY, COPY } from '@festie/shared/constants';
import { viewAsButtonLabel } from '@festie/shared/utils';
import MeetingPointNewScreen from '../app/meeting-point-new';
import SetDetailScreen from '../app/set/[setId]';
import AnnouncementBanner from '../components/AnnouncementBanner';
import ArchivedBanner from '../components/ArchivedBanner';
import SosBanner from '../components/SosBanner';
import { bindNavigation, forgetNext, transitionFinished } from '../lib/leaveSheet';
import { takeReturnTo } from '../lib/returnTo';

interface Action { label: string; onPress: () => void }
interface PartProps {
  children?: ReactNode;
  label?: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  action?: Action;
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
  const Nothing = () => null;
  const log: string[] = [];
  const path = (href: string | { pathname: string }) => (typeof href === 'string' ? href : href.pathname);
  const say = (verb: string) => (href: string | { pathname: string }) => void log.push(`${verb} ${path(href)}`);
  const store = (state: object) => Object.assign((select: (s: object) => unknown) => select(state), { getState: () => state });
  return {
    parts, Part, Nothing, log, store,
    router: { push: say('push'), navigate: say('navigate'), replace: say('replace'), dismissTo: say('dismissTo'), back: () => {}, canGoBack: () => true },
    params: {} as Record<string, string>,
    auth: { user: null as { id: string } | null },
    readOnly: false,
    festival: { sets: [], stages: [], days: [], currentFestival: null, currentFestivalId: 'f1', currentProfile: null, selectFestival: () => {}, joinFestival: () => {}, pickSync: {} } as Record<string, unknown>,
    announcements: { items: [] as object[], dismissed: [], load: () => {}, dismiss: (id: string) => void log.push(`dismiss ${id}`) },
    sos: [] as object[],
    viewAsStart: (id: string) => void log.push(`view as ${id}`),
  };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {} },
  Alert: {},
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  BackHandler: { addEventListener: () => ({ remove: () => {} }) },
  Image: h.Nothing,
  KeyboardAvoidingView: h.Part,
  Linking: {},
  Platform: { OS: 'ios' },
  ScrollView: h.Part,
  Share: {},
  StyleSheet: { create: (styles: object) => styles, absoluteFill: {} },
  Text: h.Part,
  View: h.Part,
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
}));
vi.mock('react-native-reanimated', () => {
  const transition = { duration: () => transition };
  const still = (value: unknown) => ({ value });
  return {
    default: { View: h.Part, Text: h.Part, ScrollView: h.Part },
    FadeIn: transition, FadeInDown: transition, LinearTransition: transition,
    LayoutAnimationConfig: h.Part,
    cancelAnimation: () => {}, withRepeat: () => 0, withSequence: () => 0, withTiming: () => 0,
    useAnimatedReaction: () => {}, useAnimatedScrollHandler: () => () => {}, useAnimatedStyle: () => ({}),
    useDerivedValue: () => still(0), useSharedValue: still,
  };
});
vi.mock('react-native-worklets', () => ({ scheduleOnRN: () => {} }));
vi.mock('react-native-webview', () => ({ WebView: h.Nothing }));
vi.mock('react-native-svg', () => ({ default: h.Nothing, Path: h.Nothing }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: h.Nothing }));
vi.mock('expo-notifications', () => ({ getPermissionsAsync: () => Promise.resolve({ status: 'granted' }) }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('expo-router', () => ({
  router: h.router,
  useRouter: () => h.router,
  useCanGoBack: () => true,
  useFocusEffect: () => {},
  usePathname: () => '/set/s1',
  useLocalSearchParams: () => h.params,
}));
vi.mock('@festie/shared/stores', () => ({
  selectMyPicks: () => ({}),
  useAnnouncementStore: h.store(h.announcements),
  useAuthStore: h.store(h.auth),
  useCrewStore: h.store({ error: null, crewMembers: [] }),
  useFestivalDataStore: h.store(h.festival),
  useNotificationPrefsStore: h.store({ prefs: {} }),
  useUIStore: h.store({ showToast: () => {} }),
}));
vi.mock('@festie/shared/services', () => ({
  ensureSetFestivalLoaded: () => Promise.resolve(),
  mapErrorToUserMessage: () => '',
}));
vi.mock('@festie/shared/hooks', () => ({
  useActiveCrew: () => ({ status: 'none', crew: null, retry: () => {} }),
  useActiveSos: () => h.sos,
  useCanPick: () => false,
  useDebouncedNote: () => ({ value: '', setValue: () => {}, status: 'idle', retry: () => {} }),
  useFestival: () => ({ getStageColor: () => '#ffffff', getStageName: () => 'Mesa' }),
  useFestivalEnded: () => false,
  useFestivalReadOnly: () => h.readOnly,
  useLiveLocationCrewSync: () => {},
  usePickClear: () => () => {},
  usePickSync: () => ({ sync: undefined, retry: () => Promise.resolve() }),
  usePicks: () => ({ getMyPick: () => null, savePick: () => Promise.resolve(), getPickCount: () => 1, saveReminder: () => Promise.resolve() }),
  useSetCrew: () => ({ activeCrew: { id: 'c1' }, others: [{ profileId: 'p2', name: 'Maya', priority: 'must' }], crewPicks: [] }),
  useSetMove: () => null,
  useSpotifyPreview: () => ({ status: 'none', preview: null }),
  useViewAs: () => ({ canView: () => true, start: h.viewAsStart }),
}));
vi.mock('../hooks/useTokens', () => {
  const anything: object = new Proxy({}, { get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : anything) });
  return {
    MAX_FONT_SCALE: 1.4,
    iconSize: {},
    makeStyles: () => () => new Proxy({}, { get: () => ({}) }),
    typeScaleCap: () => 1,
    typeStyle: () => ({}),
    useLargeText: () => false,
    useTokens: () => anything,
  };
});
vi.mock('../contexts/TopBannerContext', () => ({ useFestivalPickerOpen: () => false }));
vi.mock('../hooks/useAnnounce', () => ({ useAnnounceIos: () => {} }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../hooks/useListBottomInset', () => ({ useListBottomInset: () => 0 }));
vi.mock('../hooks/useNow', () => ({ useNow: () => 0 }));
vi.mock('../hooks/usePickPop', () => ({ PickPressable: h.Part, usePickPop: () => ({}), useRepeatPress: () => () => false, useShownPick: () => ({ shownPick: null, showUntilSaved: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../lib/priorityColor', () => ({ priorityColor: () => '#ffffff' }));
vi.mock('../lib/stageColor', () => ({ safeStageColor: () => '#ffffff' }));
vi.mock('../lib/stageTextContrast', () => ({ ensureStageTextContrast: () => '#ffffff' }));
vi.mock('../lib/undoNotifier', () => ({ undoNotifier: {} }));
vi.mock('../components/AppPressable', () => ({ default: h.Part }));
vi.mock('../components/Button', () => ({ default: h.Part }));
vi.mock('../components/IconButton', () => ({ default: h.Part }));
vi.mock('../components/EmptyState', () => ({ default: h.Part }));
vi.mock('../components/LoadErrorState', () => ({ default: h.Part }));
vi.mock('../components/AlsoPickedSection', () => ({ default: h.Nothing }));
vi.mock('../components/AlsoPlaysSection', () => ({ default: h.Nothing }));
vi.mock('../components/ArtistLinkPill', () => ({ default: h.Nothing }));
vi.mock('../components/ArtistSheetHost', () => ({ default: h.Nothing }));
vi.mock('../components/Avatar', () => ({ default: h.Nothing }));
vi.mock('../components/ClashPrompt', () => ({ default: h.Nothing }));
vi.mock('../components/CrewMeetingPoints', () => ({ default: h.Nothing }));
vi.mock('../components/DisplayWords', () => ({ default: h.Nothing }));
vi.mock('../components/LiveBadge', () => ({ default: h.Nothing }));
vi.mock('../components/LoadingState', () => ({ default: h.Nothing }));
vi.mock('../components/PriorityIcon', () => ({ default: h.Nothing }));
vi.mock('../components/RatingButtons', () => ({ default: h.Nothing }));
vi.mock('../components/SetContextSection', () => ({ default: h.Nothing }));
vi.mock('../components/SetReportSheet', () => ({ default: h.Nothing }));
vi.mock('../components/SpotifyAttribution', () => ({ default: h.Nothing }));
vi.mock('../components/TextField', () => ({ default: h.Nothing }));
vi.mock('../components/crew/CrewStatusBody', () => ({ default: h.Nothing }));
vi.mock('../components/guide/GuideToSet', () => ({ default: h.Nothing }));
vi.mock('../components/set-detail/CloseButton', () => ({ default: h.Nothing }));
vi.mock('../components/set-detail/NoteStatus', () => ({ default: h.Nothing }));

/** The parts make no element, only text, so React needs no more of a page than this. */
function emptyPage() {
  const nothing = () => {};
  const ownerDocument = { nodeType: 9, addEventListener: nothing, createTextNode: (nodeValue: string) => ({ nodeType: 3, nodeValue }) };
  return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument, addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
}

let root: { render: (node: ReactNode) => void; unmount: () => void };
const render = (node: ReactElement) => act(async () => root.render(node));
const labels = () => [...h.parts].map(({ props }) => props.accessibilityLabel).filter(Boolean);
const words = (node: ReactNode): string =>
  Children.toArray(node).map((child) => (isValidElement<PartProps>(child) ? words(child.props.children) : String(child))).join('');
function press(name: string | RegExp) {
  const fits = (label: string) => (typeof name === 'string' ? label === name : name.test(label));
  const buttons = [...h.parts].flatMap(({ props }): Action[] => [
    ...(props.action ? [props.action] : []),
    ...(props.onPress ? [{ label: props.accessibilityLabel ?? props.label ?? words(props.children), onPress: props.onPress }] : []),
  ]);
  const found = buttons.find(({ label }) => fits(label))?.onPress;
  if (!found) throw new Error(`No button ${name}`);
  found();
}
/** What happened at the tap, and what happened when the sheet was gone. */
function tap(name: string | RegExp) {
  press(name);
  const atOnce = [...h.log];
  transitionFinished();
  return { atOnce, after: h.log.slice(atOnce.length) };
}

const SET = { id: 's1', artist: 'Kestrel', stageId: 'mesa', startTime: '21:45', endTime: '22:45', date: '2027-03-06', dayDate: '2027-03-06', artists: [] };
const sheetState = { index: 1, key: 'root', routes: [{ key: 'tabs-1', name: '(tabs)' }, { key: 'set-1', name: 'set/[setId]' }] };

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  h.log.length = 0;
  h.params = { setId: 's1' };
  h.auth.user = null;
  h.readOnly = false;
  h.festival.sets = [SET];
  bindNavigation({ isReady: () => true, getRootState: () => sheetState, dispatch: ({ type, source }) => void h.log.push(`${type} ${source}`) });
  root = createRoot(emptyPage());
});
afterEach(() => {
  forgetNext();
  takeReturnTo();
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('the set sheet', () => {
  it('leads to the schedule after "View as"', async () => {
    await render(<SetDetailScreen />);
    expect(tap(viewAsButtonLabel('Maya'))).toEqual({ atOnce: ['view as p2', 'POP set-1'], after: ['dismissTo /(tabs)'] });
  });

  it('names the person and the pick to a screen reader', async () => {
    await render(<SetDetailScreen />);
    expect(labels()).toContain('Maya, Must See');
  });

  it('comes back to the set after sign-in', async () => {
    h.festival.currentFestival = { id: 'f1', timeZone: 'America/New_York' };
    await render(<SetDetailScreen />);
    expect(tap('Sign in')).toEqual({ atOnce: ['POP set-1'], after: ['push /(auth)/login'] });
    expect(takeReturnTo()).toBe('/set/s1');
  });

  it('leads back to the schedule when the set is gone', async () => {
    h.festival.sets = [];
    await render(<SetDetailScreen />);
    expect(tap('Back to schedule')).toEqual({ atOnce: ['POP set-1'], after: ['dismissTo /(tabs)'] });
  });
});

describe('the meeting point sheet', () => {
  it('leads to the one crew tab without a crew, and to sign-in without an account', async () => {
    await render(<MeetingPointNewScreen />);
    expect(tap('Sign in').after).toEqual(['push /(auth)/login']);
    h.log.length = 0;
    h.auth.user = { id: 'u1' };
    await render(<MeetingPointNewScreen key="signed-in" />);
    expect(tap('Create or join a crew')).toEqual({ atOnce: ['POP set-1'], after: ['dismissTo /(tabs)/crew'] });
  });
});

describe('a bar above an open sheet', () => {
  it('opens an announcement after the sheet has closed', async () => {
    h.announcements.items = [{ id: 'a1', title: 'Gates', body: 'Open', severity: 'info', screen: 'picks', createdAt: '2027-03-06T12:00:00Z' }];
    await render(<AnnouncementBanner padTop />);
    expect(tap(/^Open/)).toEqual({ atOnce: ['POP set-1'], after: ['dismissTo /(tabs)/picks', 'dismiss a1'] });
  });

  it('opens the Wrap of an archived festival after the sheet has closed', async () => {
    h.auth.user = { id: 'u1' };
    h.readOnly = true;
    await render(<ArchivedBanner padTop hidden={false} />);
    await act(async () => press(ARCHIVE_COPY.banner));
    expect(tap(COPY.wrap.openNeutral)).toEqual({ atOnce: ['POP set-1'], after: ['push /wrap'] });
  });

  it.each([
    ['the crew page', null, /to find them$/, 'dismissTo /(tabs)/crew'],
    ['the guide', { lat: 35, lng: -86 }, /Guide me to them$/, 'navigate /compass'],
  ])('opens %s for an SOS at once', async (_name, position, button, opened) => {
    h.sos = [{ userId: 'u2', displayName: 'Theo', raisedAt: '2027-03-06T12:00:00Z', position, seenBy: [] }];
    await render(<SosBanner padTop />);
    expect(tap(button)).toEqual({ atOnce: ['POP set-1', opened], after: [] });
  });
});
