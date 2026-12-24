// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CrewTab from '../app/(tabs)/crew';
import CrewPacking from '../components/CrewPacking';
import CrewPolls from '../components/CrewPolls';
import CrewRides from '../components/CrewRides';

type Part = { children?: ReactNode };

const mocks = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  const store = (selector: (s: Record<string, unknown>) => unknown) => selector(state);
  // Any token path reads as another token path, so styles resolve without the real theme.
  const token: object = new Proxy({}, { get: () => token });
  return {
    state,
    // A festival that is not listed here has not loaded yet: the real hook answers undefined for it.
    archivedById: { live: false, ended: true, 'also-ended': true } as Record<string, boolean | undefined>,
    store,
    token,
    host: ({ children }: Part) => children ?? null,
    named: (name: string) => ({ default: () => `[${name}]` }),
    none: { default: () => null },
  };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: {},
  Alert: {},
  AppState: {},
  BackHandler: {},
  Keyboard: {},
  Platform: { OS: 'ios' },
  Pressable: mocks.host,
  RefreshControl: () => null,
  ScrollView: mocks.host,
  Share: {},
  Text: mocks.host,
  View: mocks.host,
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: mocks.host, createAnimatedComponent: () => mocks.host },
  FadeIn: {},
  FadeOut: {},
  LayoutAnimationConfig: mocks.host,
  LinearTransition: {},
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: {} }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('@sentry/react-native', () => ({}));
vi.mock('expo-router', () => ({ useFocusEffect: () => {}, useLocalSearchParams: () => ({}), useRouter: () => ({}) }));
vi.mock('@festie/shared/services', () => ({ mapErrorToUserMessage: () => '' }));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: mocks.store,
  useCrewStore: mocks.store,
  useFestivalDataStore: mocks.store,
  useFestivalModeStore: mocks.store,
  useFestivalStore: mocks.store,
  useLiveLocationStore: mocks.store,
  useUIStore: mocks.store,
}));
vi.mock('@festie/shared/hooks', () => ({
  useActiveCrew: () => ({ status: 'ready' }),
  useCrewSections: () => ({}),
  useFestivalArchivedById: (id: string) => mocks.archivedById[id],
  useFestivalEnded: (crew: { festivalId?: string } | null) => !!mocks.archivedById[crew?.festivalId ?? ''],
  useFestivalReadOnly: () => !!(mocks.state.currentFestival as { archivedAt?: string } | null)?.archivedAt,
}));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => mocks.token,
  typeScaleCap: () => 1,
  typeStyle: () => ({}),
  useTokens: () => mocks.token,
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../hooks/useFormShown', () => ({ useFormShown: () => () => {} }));
vi.mock('../hooks/useUndoableRemove', () => ({ useUndoableRemove: () => ({ hiddenIds: new Set() }) }));
vi.mock('../hooks/useKeyboardScrollInset', () => ({ useKeyboardScrollInset: () => 0 }));
vi.mock('../hooks/useListBottomInset', () => ({ useListBottomInset: () => 0, useTabBarInset: () => 0 }));
vi.mock('../lib/accountFormat', () => ({ formatClockTime: () => '' }));

vi.mock('../components/DeferUntilFocused', () => ({ default: mocks.host }));
vi.mock('../components/AppPressable', () => ({ default: mocks.host }));
vi.mock('../components/SectionLabel', () => ({ default: mocks.host }));
vi.mock('../components/Button', () => ({ default: ({ label }: { label: string }) => `[${label}]` }));
vi.mock('../components/CrewLiveLocation', () => mocks.named('live location'));
vi.mock('../components/crew/CrewInviteCard', () => mocks.named('invite card'));
vi.mock('../components/CrewPhotoLink', () => ({
  default: ({ readOnly }: { readOnly: boolean }) => (readOnly ? '[photos read-only]' : '[photos]'),
}));
vi.mock('../components/AppSwitch', () => mocks.none);
vi.mock('../components/Avatar', () => mocks.none);
vi.mock('../components/BeaconModal', () => ({ BeaconRow: () => null }));
vi.mock('../components/CrewActivity', () => mocks.none);
vi.mock('../components/CrewCheckIn', () => mocks.none);
vi.mock('../components/CrewHomeBase', () => mocks.none);
vi.mock('../components/CrewMeetingPoints', () => mocks.none);
vi.mock('../components/CrewPollCard', () => mocks.none);
vi.mock('../components/CrewSectionPlaceholder', () => mocks.none);
vi.mock('../components/CrewSos', () => mocks.none);
vi.mock('../components/CrewStatus', () => mocks.none);
vi.mock('../components/CrewSwitcherSheet', () => mocks.none);
vi.mock('../components/CrewSyncMarker', () => mocks.none);
vi.mock('../components/CrewTabBar', () => mocks.none);
vi.mock('../components/EmptyState', () => mocks.none);
vi.mock('../components/FestivalChoiceSheet', () => mocks.none);
vi.mock('../components/FreshnessChip', () => mocks.none);
vi.mock('../components/HandOverSheet', () => mocks.none);
vi.mock('../components/InviteQRSheet', () => mocks.none);
vi.mock('../components/LowPowerControls', () => ({ LowPowerIndicator: () => null }));
vi.mock('../components/RowActions', () => mocks.none);
vi.mock('../components/ScreenHeader', () => mocks.none);
vi.mock('../components/SheetShell', () => mocks.none);
vi.mock('../components/SosControl', () => mocks.none);
vi.mock('../components/StaleRow', () => mocks.none);
vi.mock('../components/TextField', () => mocks.none);
vi.mock('../components/crew/CrewFacesRow', () => mocks.none);
vi.mock('../components/crew/CrewGuestState', () => mocks.none);
vi.mock('../components/crew/CrewJoiningState', () => mocks.none);
vi.mock('../components/crew/CrewLoadErrorState', () => mocks.none);
vi.mock('../components/crew/CrewLoadingState', () => mocks.none);
vi.mock('../components/crew/CrewMembersTab', () => mocks.none);
vi.mock('../components/crew/CrewMoneyTab', () => mocks.none);
vi.mock('../components/crew/CrewNoCrewView', () => mocks.none);
vi.mock('../components/crew/CrewPlanTab', () => mocks.none);

const ended = { id: 'ended', name: 'Ended', archivedAt: '2026-11-01T00:00:00Z' };

/** The ended festival is on screen; the open crew belongs to `festivalId`. */
function openCrewOf(festivalId: string) {
  mocks.state.activeCrew = { id: 'c1', name: 'Crew', owner: 'u1', festivalId, inviteCode: 'ABC123' };
}

const closed = [
  ['the ended festival', 'ended'],
  ['another ended festival', 'also-ended'],
  ['a festival that is not loaded yet', 'not-loaded'],
] as const;

const sections = [
  ['Polls', CrewPolls, '[Create poll]'],
  ['Packing', CrewPacking, '[Add packing item]'],
  ['Rides', CrewRides, '[Post a ride]'],
] as const;

beforeEach(() => {
  Object.assign(mocks.state, {
    user: { id: 'u1' },
    currentFestival: ended,
    festivals: [],
    days: [],
    sets: [],
    stages: [],
    crews: [],
    crewMembers: [],
    meetingPoints: [],
    polls: [],
    packingItems: [],
    rideOffers: [],
    expenseBalances: [],
    sectionStatus: { polls: 'loaded', packing: 'loaded', rides: 'loaded' },
  });
});

describe('crew hub with an ended festival selected', () => {
  it('keeps the invite card, live location and photo editing for a crew of another, live festival', () => {
    openCrewOf('live');
    const html = renderToStaticMarkup(<CrewTab />);
    expect(html).toContain('[invite card]');
    expect(html).toContain('[live location]');
    expect(html).toContain('[photos]');
  });

  it.each(closed)('hides them for a crew of %s', (_name, festivalId) => {
    openCrewOf(festivalId);
    const html = renderToStaticMarkup(<CrewTab />);
    expect(html).not.toContain('[invite card]');
    expect(html).not.toContain('[live location]');
    expect(html).toContain('[photos read-only]');
  });

  it.each(sections)('%s stay open for a crew of another, live festival', (_name, Section, action) => {
    openCrewOf('live');
    expect(renderToStaticMarkup(<Section crewId="c1" currentUserId="u1" isOwner />)).toContain(action);
  });

  describe.each(closed)('for a crew of %s', (_festival, festivalId) => {
    it.each(sections)('%s close', (_name, Section) => {
      openCrewOf(festivalId);
      expect(renderToStaticMarkup(<Section crewId="c1" currentUserId="u1" isOwner />)).toBe('');
    });
  });
});
