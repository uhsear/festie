// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@festie/shared/services';
import { useAuthStore, useCrewStore, useUIStore } from '@festie/shared/stores';
import type { CrewExpense } from '@festie/shared/types';
import CrewTab from '../app/(tabs)/crew';
import CrewSectionPlaceholder from '../components/CrewSectionPlaceholder';

type Part = { children?: ReactNode };
type ButtonProps = { label: string; onPress: () => void; loading?: boolean };

const h = vi.hoisted(() => {
  const token: object = new Proxy({}, { get: () => token });
  return {
    token,
    tab: 'money',
    sectionsError: null as string | null,
    stale: false,
    reload: () => {},
    retryCrew: () => {},
    buttons: [] as { label: string; onPress: () => void; loading?: boolean }[],
    host: ({ children }: Part) => children ?? null,
    named: (name: string) => ({ default: () => `[${name}]` }),
    none: { default: () => null },
  };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {} },
  Alert: {},
  AppState: {},
  BackHandler: {},
  Keyboard: {},
  Linking: {},
  Platform: { OS: 'ios' },
  Pressable: h.host,
  RefreshControl: () => null,
  ScrollView: h.host,
  Share: {},
  Text: ({ children, accessibilityRole }: Part & { accessibilityRole?: string }) => (accessibilityRole === 'alert' ? <b>{children}</b> : (children ?? null)),
  View: h.host,
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: h.host, createAnimatedComponent: () => h.host },
  FadeIn: { duration: () => undefined },
  FadeOut: {},
  LayoutAnimationConfig: h.host,
  LinearTransition: {},
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: {} }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('@sentry/react-native', () => ({}));
vi.mock('expo-router', () => ({ useFocusEffect: () => {}, useLocalSearchParams: () => ({}), useRouter: () => ({}) }));
// The real stores. A server render reads the first state of a zustand store, so these read the current one.
vi.mock('@festie/shared/stores', async (original) => {
  const real = await original<Record<string, unknown>>();
  type Store = { getState: () => unknown; setState: unknown; subscribe: unknown };
  const live = (store: Store) =>
    Object.assign((pick: (s: unknown) => unknown) => pick(store.getState()), { getState: store.getState, setState: store.setState, subscribe: store.subscribe });
  return Object.fromEntries(
    Object.entries(real).map(([name, value]) => [name, /^use\w+Store$/.test(name) ? live(value as Store) : value]),
  );
});
vi.mock('@festie/shared/hooks', () => ({
  useActiveCrew: () => ({ status: 'ready', stale: h.stale, retry: () => h.retryCrew() }),
  useCrewDaysIndex: () => null,
  useCrewSections: () => ({ error: h.sectionsError, reload: () => h.reload() }),
  useFestivalArchivedById: () => false,
  useFestivalEnded: () => false,
  useFestivalReadOnly: () => false,
}));
vi.mock('@festie/shared/hooks/useKeptState', () => ({ useKeptState: (_key: string, initial: () => unknown) => [initial(), () => {}] }));
vi.mock('@festie/shared/utils', async (original) => ({
  ...(await original<object>()),
  get DEFAULT_CREW_TAB() {
    return h.tab;
  },
}));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => h.token,
  typeScaleCap: () => 1,
  typeStyle: () => ({}),
  useLargeText: () => false,
  useTokens: () => h.token,
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../hooks/useListBottomInset', () => ({ useListBottomInset: () => 0, useTabBarInset: () => 0 }));

vi.mock('../components/DeferUntilFocused', () => ({ default: h.host }));
vi.mock('../components/SectionLabel', () => ({ default: h.host }));
vi.mock('../components/Button', () => ({
  default: (props: ButtonProps) => {
    h.buttons.push(props);
    return `[${props.label}]`;
  },
}));
vi.mock('../components/Skeleton', () => ({ Skeleton: () => null, SkeletonGroup: () => '[skeleton]' }));
vi.mock('../components/StaleRow', () => h.named('stale row'));
vi.mock('../components/crew/MoneyLead', () => h.named('money lead'));
vi.mock('../components/DisplayWords', () => h.none);
vi.mock('../components/Picture', () => h.none);
vi.mock('../components/AppPressable', () => ({ default: h.host }));
vi.mock('../components/CrewSwitcherSheet', () => h.none);
vi.mock('../components/CrewSyncMarker', () => h.none);
vi.mock('../components/CrewTabBar', () => h.none);
vi.mock('../components/FestivalChoiceSheet', () => h.none);
vi.mock('../components/FreshnessChip', () => h.none);
vi.mock('../components/HandOverSheet', () => h.none);
vi.mock('../components/InviteQRSheet', () => h.none);
vi.mock('../components/LowPowerControls', () => ({ LowPowerIndicator: () => null }));
vi.mock('../components/PullRefreshControl', () => h.none);
vi.mock('../components/ScreenHeader', () => h.none);
vi.mock('../components/SegmentedControl', () => h.none);
vi.mock('../components/SosControl', () => h.none);
vi.mock('../components/TextField', () => h.none);
vi.mock('../components/crew/CrewFormSheet', () => h.none);
vi.mock('../components/crew/CurrencyRow', () => h.none);
vi.mock('../components/crew/ExpenseRow', () => h.named('expense'));
vi.mock('../components/crew/MoneyRow', () => h.none);
vi.mock('../components/crew/CrewFindTab', () => ({ default: ({ staleNote }: { staleNote?: ReactNode }) => staleNote }));
vi.mock('../components/crew/CrewGuestState', () => h.none);
vi.mock('../components/crew/CrewInviteCard', () => h.none);
vi.mock('../components/crew/CrewJoiningState', () => h.none);
vi.mock('../components/crew/CrewLoadErrorState', () => h.none);
vi.mock('../components/crew/CrewLoadingState', () => h.none);
vi.mock('../components/crew/CrewMembersTab', () => h.none);
vi.mock('../components/crew/CrewNoCrewView', () => h.none);
vi.mock('../components/crew/CrewPlanTab', () => h.none);

const FAILED = 'The server is down';
const gas = { id: 'e1', crew_id: 'c1', paid_by: 'me', description: 'Gas', amount: 40, split_with: ['me'], category: 'other', created_at: '2026-07-01T00:00:00Z' };
const plan = { balances: [{ userId: 'me', username: 'me', balance: 0 }], settlements: [], currency: 'EUR' };

/** The list answers. The plan fails or answers. */
function server(planWorks: boolean) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (!path.endsWith('/settlement-plan')) return [gas];
    if (planWorks) return plan;
    throw new Error(FAILED);
  }) as never);
}
/** The load as useCrewSections runs it: its own error stays until a run ends well. */
async function load() {
  h.sectionsError = await useCrewStore.getState().loadExpenses('c1').then(
    () => null,
    () => 'Failed to load: expenses',
  );
}
const render = () => {
  h.buttons.length = 0;
  return renderToStaticMarkup(<CrewTab />) as string;
};
const errors = (html: string) => html.match(/<b>.*?<\/b>|\[stale row\]|Couldn(?:&#x27;|')t load/g) ?? [];

beforeEach(async () => {
  vi.restoreAllMocks();
  Object.assign(h, { tab: 'money', sectionsError: null, stale: false, reload: () => {}, retryCrew: () => {} });
  useAuthStore.setState({ user: { id: 'me', username: 'me' } as never });
  useUIStore.setState({ pendingSync: 0, failedSync: [], offlineMode: false });
  useCrewStore.setState({
    crews: [],
    activeCrew: { id: 'c1', name: 'Crew', owner: 'sam' } as never,
    crewMembers: [{ userId: 'me', name: 'Me' }] as never,
    expenses: [],
    expenseBalances: [],
    settlements: [],
    unsentPayments: [],
    expenseCurrency: 'USD',
    sectionStatus: { polls: 'loaded', meetingPoints: 'loaded', packing: 'loaded', rides: 'loaded', expenses: 'idle' },
    error: null,
    loadError: null,
  });
});

describe('Money when the plan did not load and none is saved', () => {
  it('shows one error, and one good retry leaves none', async () => {
    server(false);
    await load();
    // Also with an old crew on screen, whose stale row would be the second error.
    h.stale = true;
    const html = render();
    expect(errors(html)).toHaveLength(1);
    expect(html).toContain('load the crew currency');
    expect(html).not.toContain(FAILED);

    server(true);
    let retried: Promise<void> | undefined;
    const retryCrew = vi.fn(() => void (h.stale = false));
    Object.assign(h, { retryCrew, reload: () => void (retried = load()) });
    const again = h.buttons.filter(({ label }) => label === 'Try again');
    expect(again).toHaveLength(1);
    again[0]!.onPress();
    await retried;
    expect(retryCrew).toHaveBeenCalledTimes(1);
    const after = render();
    expect(errors(after)).toEqual([]);
    expect(after).toContain('[expense]');
  });

  it('still shows a failed add, also when it fails with the words of the load', async () => {
    server(false);
    await load();
    vi.spyOn(api, 'post').mockRejectedValue(new Error(FAILED));
    await useCrewStore.getState().addExpense('c1', { description: 'Ice', amount: 5, splitWith: ['me'], category: 'other' }).catch(() => {});
    expect(render()).toContain(`<b>${FAILED}</b>`);
  });

  it('keeps the stale row on the other tabs, and on Money once a plan is saved', async () => {
    server(false);
    await load();
    h.tab = 'find';
    expect(errors(render())).toEqual(['[stale row]']);
    h.tab = 'money';
    useCrewStore.setState({ expenseBalances: plan.balances });
    expect(render()).toContain('[stale row]');
  });

  it.each([
    [1, '1 payment is not sent yet.'],
    [2, '2 payments are not sent yet.'],
  ])('names %i payment(s) of this crew that did not go out, without an amount', async (count, line) => {
    server(false);
    const payment = (id: string, crew_id = 'c1') => ({ ...gas, id, crew_id, amount: 77, category: 'settlement', _optimistic: true }) as CrewExpense;
    useUIStore.setState({ pendingSync: 1, failedSync: [{ clientId: 'p0' }] as never });
    useCrewStore.setState({ unsentPayments: [...Array.from({ length: count }, (_, i) => payment(`p${i}`)), payment('other', 'c2')] });
    await load();
    const html = render();
    expect(html).toContain(line);
    expect(html).not.toMatch(/77|[$€]/);
  });

  it('says nothing about payments when all went out', async () => {
    server(false);
    await load();
    expect(render()).not.toContain('not sent yet');
  });
});

describe('the retry block', () => {
  it('stays with a busy button while a new load runs', () => {
    h.buttons.length = 0;
    const block = (busy: boolean) => renderToStaticMarkup(<CrewSectionPlaceholder status="error" busy={busy} noun="expenses" onRetry={() => {}} />);
    expect(block(true)).toBe(block(false));
    expect(h.buttons.map(({ label, loading }) => [label, loading])).toEqual([
      ['Try again', true],
      ['Try again', false],
    ]);
  });
});
