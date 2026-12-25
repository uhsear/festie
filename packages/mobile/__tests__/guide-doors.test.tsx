/** The ways into "Guide me": each button is there, opens the right place, and is gone where nobody can be led. */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FestivalModeScreen from '../app/festival-mode';
import CrewMeetingPoints from '../components/CrewMeetingPoints';
import CrewSos from '../components/CrewSos';
import { read } from './read-source';

const h = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  // Any token path reads as another token path, and as 0 in a sum, so styles resolve without the real theme.
  const token: object = new Proxy({}, { get: (_, name) => (name === Symbol.toPrimitive ? () => 0 : token) });
  const taps = new Map<string, () => void>();
  return {
    state,
    token,
    taps,
    pushed: [] as unknown[],
    readOnly: false,
    now: 0,
    meet: null as object | null,
    store: (select: (s: Record<string, unknown>) => unknown) => select(state),
    host: ({ children }: { children?: ReactNode }) => children ?? null,
    none: { default: () => null },
    button: {
      default: ({ label, accessibilityLabel = label, onPress, children }: { label?: string; accessibilityLabel?: string; onPress: () => void; children?: ReactNode }) => {
        taps.set(accessibilityLabel!, onPress);
        return children ?? null;
      },
    },
  };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: {}, ActivityIndicator: () => null, Alert: {}, BackHandler: {}, Linking: {}, Platform: { OS: 'ios' }, RefreshControl: () => null,
  ScrollView: h.host, Text: h.host, View: h.host, useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('expo-router', () => ({ Stack: { Screen: () => null }, useFocusEffect: () => {}, useRouter: () => ({ push: (to: unknown) => h.pushed.push(to) }) }));
vi.mock('expo-location', () => ({}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: {} }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('@festie/shared/services', () => ({ clearCrewSos: vi.fn(), sosErrorMessage: vi.fn(), fetchPastMeetingPoints: vi.fn() }));
vi.mock('@festie/shared/stores', () => ({
  selectMyPicks: (s: { picks: object }) => s.picks,
  useAuthStore: h.store, useCrewStore: h.store, useFestivalDataStore: h.store, useLiveLocationStore: h.store, useUIStore: h.store,
}));
vi.mock('@festie/shared/hooks', () => ({
  refreshDayOf: vi.fn(),
  useCrewDayOf: () => ({ crew: { id: 'c1', name: 'Crew' }, whereabouts: [], meet: h.meet, crewStatus: 'ready', retryCrews: () => {} }),
  useCrewPickLine: () => () => null,
  useFestival: () => ({ getStageName: () => '', getStageColor: () => '' }),
  useFestivalEnded: () => h.readOnly,
  useFestivalReadOnly: () => h.readOnly,
  useWrapUpBalance: () => ({ balance: null, balanceLoad: 'idle' }),
}));
vi.mock('../hooks/useTokens', () => ({ MAX_FONT_SCALE: 1.4, makeStyles: () => () => h.token, typeScaleCap: () => 1, typeStyle: () => ({}), useLargeText: () => false, useTokens: () => h.token }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../hooks/useNow', () => ({ useNow: () => h.now }));
vi.mock('../hooks/useLastKnownFix', () => ({ useLastKnownFix: () => ({ coord: null, at: null }) }));
vi.mock('../hooks/useUndoableRemove', () => ({ useUndoableRemove: () => ({ hiddenIds: new Set() }) }));
vi.mock('../lib/returnTo', () => ({ setReturnTo: vi.fn() }));
vi.mock('../lib/stageColor', () => ({ safeStageColor: () => '' }));
vi.mock('../components/AppPressable', () => h.button);
vi.mock('../components/Button', () => h.button);
vi.mock('../components/NowSurface', () => ({
  CrewNow: () => null, CrewPrompt: () => null, CrewWrapUp: () => null, NowHero: () => null, UpNext: () => null,
  MeetNow: ({ onOpen }: { onOpen: () => void }) => void h.taps.set('the meeting card', onOpen),
}));
vi.mock('../components/guide/GuidePanel', () => ({ nameInSentence: (name: string) => name, Note: () => null }));
vi.mock('../components/LowPowerControls', () => ({ DaylightToggle: () => null, LowPowerIndicator: () => null }));
vi.mock('../components/Skeleton', () => ({ Skeleton: () => null }));
vi.mock('../components/AppSwitch', () => h.none);
vi.mock('../components/CaughtNowCard', () => h.none);
vi.mock('../components/CrewSectionPlaceholder', () => h.none);
vi.mock('../components/CrewSyncMarker', () => h.none);
vi.mock('../components/EmptyState', () => h.none);
vi.mock('../components/FestieIcon', () => h.none);
vi.mock('../components/FreshnessChip', () => h.none);
vi.mock('../components/LoadErrorState', () => h.none);
vi.mock('../components/OfflineStatusChip', () => h.none);
vi.mock('../components/RowActions', () => h.none);
vi.mock('../components/SosControl', () => h.none);
vi.mock('../components/TextField', () => h.none);
vi.mock('../components/WeatherStrip', () => h.none);
vi.mock('../components/crew/CrewFormSheet', () => h.none);
vi.mock('../components/crew/styles', () => ({ useStyles: () => h.token }));
vi.mock('../components/crew/formStyles', () => ({ crewFormStyles: () => ({}) }));

/** Draws a screen and gives the name of each button that leads somewhere. */
function doorsOf(screen: ReactElement): string[] {
  h.taps.clear();
  renderToStaticMarkup(screen);
  return [...h.taps.keys()].filter((name) => name.startsWith('Guide me'));
}
/** Where a tap goes. */
function tap(name: string): unknown {
  h.pushed.length = 0;
  h.taps.get(name)!();
  return h.pushed.at(-1);
}
const guideTo = (key: string) => ({ pathname: '/compass', params: { to: key } });
const FIND_TAB = { pathname: '/(tabs)/crew', params: { tab: 'find' } };

const DAY = '2027-03-06';
const set = (id: string, stageId: string, startTime: string, endTime: string) => ({ id, artist: id, stageId, startTime, endTime, date: DAY, dayDate: DAY, dayIndex: 0 });
const spot = (id: string, label: string, over: object = {}) => ({ id, crew_id: 'c1', label, location: 'By the lake', type: 'meetup', latitude: 35, longitude: -86, coming: [], ...over });

beforeEach(() => {
  // 9:00 in the evening in Orlando: Kestrel plays at Mesa, and Wren starts at Dune at 9:45.
  Object.assign(h, { readOnly: false, now: Date.UTC(2027, 2, 7, 2), meet: { kind: 'meeting-point', id: 'm1', label: 'The big cactus', location: null, atMs: null, timeText: null } });
  Object.assign(h.state, {
    user: { id: 'me' }, theme: 'stage', festivals: [], festivalsLoaded: true, isLoading: false, error: null, loadFestivals: async () => {},
    currentFestival: { id: 'f1', name: 'Fest', timeZone: 'America/New_York' }, days: [{ date: DAY }], picks: { Kestrel: 'must', Wren: 'must' },
    sets: [set('Kestrel', 'mesa', '20:30', '21:30'), set('Wren', 'dune', '21:45', '22:45')],
    stages: [{ id: 'mesa', name: 'Mesa', latitude: 35, longitude: -86 }, { id: 'dune', name: 'Dune', latitude: 35.01, longitude: -86 }],
    activeCrew: { id: 'c1' }, crewMembers: [], sectionStatus: { meetingPoints: 'loaded' }, activeSosList: [],
    meetingPoints: [spot('m1', 'The big cactus'), spot('m2', 'Words only', { latitude: null, longitude: null })],
  });
});

describe('Now & Next', () => {
  it('leads to the stage of the next set, and to the meeting point by its button and its card', () => {
    expect(doorsOf(<FestivalModeScreen />)).toEqual(['Guide me to Dune', 'Guide me to The big cactus']);
    expect(tap('Guide me to Dune')).toEqual(guideTo('stage:dune'));
    expect(tap('Guide me to The big cactus')).toEqual(guideTo('mp:m1'));
    expect(tap('the meeting card')).toEqual(guideTo('mp:m1'));
  });

  it('opens the crew for a meeting point without a place', () => {
    h.meet = { ...h.meet, id: 'm2', label: 'Words only' };
    expect(doorsOf(<FestivalModeScreen />)).toEqual(['Guide me to Dune']);
    expect(tap('the meeting card')).toEqual(FIND_TAB);
  });

  it('leads nowhere at a finished festival', () => {
    h.readOnly = true;
    expect(doorsOf(<FestivalModeScreen />)).toEqual([]);
    expect(tap('the meeting card')).toEqual(FIND_TAB);
  });

  it('leads to no stage before the first day, and nowhere after the last', () => {
    h.now = Date.UTC(2027, 1, 7, 2);
    expect(doorsOf(<FestivalModeScreen />)).toEqual(['Guide me to The big cactus']);
    h.now = Date.UTC(2027, 3, 7, 2);
    expect(doorsOf(<FestivalModeScreen />)).toEqual([]);
  });
});

describe('the meeting points of the crew', () => {
  const points = () => doorsOf(<CrewMeetingPoints crewId="c1" currentUserId="me" isOwner />);

  it('leads to each one that has a place', () => {
    expect(points()).toEqual(['Guide me to The big cactus']);
    expect(tap('Guide me to The big cactus')).toEqual(guideTo('mp:m1'));
  });

  it('leads to none that is over, and to none at a finished festival', () => {
    h.state.meetingPoints = [spot('m1', 'The big cactus', { expires_at: new Date(h.now - 1_000).toISOString() })];
    expect(points()).toEqual([]);
    h.state.meetingPoints = [spot('m1', 'The big cactus')];
    h.readOnly = true;
    expect(points()).toEqual([]);
  });
});

describe('the SOS card', () => {
  const position = { lat: 35, lng: -86, capturedAt: '2027-03-07T02:00:00Z' };
  const call = (userId: string, username: string, at: object | null = position) => ({ crewId: 'c1', userId, username, raisedAt: '2027-03-07T02:00:00Z', position: at });
  const cards = (...calls: object[]) => {
    h.state.activeSosList = calls;
    return doorsOf(<CrewSos crewId="c1" currentUserId="me" />);
  };

  it('leads to the SOS of each person, not to their live position', () => {
    expect(cards(call('theo', 'Theo'), call('maya', 'Maya'))).toEqual(['Guide me to Theo', 'Guide me to Maya']);
    expect(tap('Guide me to Theo')).toEqual(guideTo('sos:theo'));
    expect(tap('Guide me to Maya')).toEqual(guideTo('sos:maya'));
  });

  it('leads nobody to their own SOS, or to one without a position', () => {
    expect(cards(call('me', 'Dana'))).toEqual([]);
    expect(cards(call('theo', 'Theo', null))).toEqual([]);
    expect(cards(call('theo', 'Theo', { ...position, lat: NaN }))).toEqual([]);
  });

  it('still leads to a person who needs help at a finished festival', () => {
    h.readOnly = true;
    expect(cards(call('theo', 'Theo'))).toEqual(['Guide me to Theo']);
  });
});

it('the set sheet leads to the stage of its set, but not at a finished festival', () => {
  // The sheet is too large to draw here. What GuideToSet opens stands in guide-to-set.test.tsx.
  expect(read('app/set/[setId].tsx').match(/<GuideToSet\b.*/g)).toEqual(['<GuideToSet set={set} />}']);
  expect(read('app/set/[setId].tsx')).toContain('{readOnly ? null : <GuideToSet set={set} />}');
});
