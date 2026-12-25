import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { CrewDayOf } from '@festie/shared/hooks';

const mockNavigate = vi.fn().mockResolvedValue(undefined);
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
}));

let state: Record<string, unknown> = {};
let authUser: { id: string } | null = null;
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (selector: (s: Record<string, unknown>) => unknown) => selector(state),
  useAuthStore: (selector: (s: { user: unknown }) => unknown) => selector({ user: authUser }),
}));
vi.mock('../components/crew/ReformCrewButton', () => ({ default: () => <div data-testid="reform-crew" /> }));
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: Object.assign((selector: (s: Record<string, unknown>) => unknown) => selector({ setDetailSet: vi.fn() }), { subscribe: vi.fn() }),
}));

let crewDayOf: CrewDayOf = { crew: null, whereabouts: [], meet: null, crewStatus: 'ready', retryCrews: vi.fn() };
// When each state applies is tested in shared useDayOf.test.ts.
let wrapUp: { balance: number | null; balanceLoad: 'loading' | 'failed' | 'ready' } = { balance: null, balanceLoad: 'loading' };
const mockWrapUpBalance = vi.fn((..._args: unknown[]) => wrapUp);
vi.mock('@festie/shared/hooks', () => ({
  useFestival: () => ({ getStageName: () => 'Main Stage', getStageColor: () => '#112233' }),
  useCrewDayOf: () => crewDayOf,
  useWrapUpBalance: (...args: unknown[]) => mockWrapUpBalance(...args),
  useCrewPickLine: () => () => null,
}));

vi.mock('../components/festival-mode/WeatherStrip', () => ({ default: () => <div data-testid="weather-strip" /> }));
vi.mock('../components/festival-mode/CaughtNowCard', () => ({ default: () => <div data-testid="caught-now" /> }));
vi.mock('../components/layout/RefreshableView', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../components/features/OfflineStatusChip', () => ({ default: () => <div data-testid="offline-chip" /> }));
vi.mock('../components/features/FreshnessChip', () => ({ default: () => <div data-testid="freshness-chip" /> }));
vi.mock('../components/features/LowPowerIndicator', () => ({ default: () => null }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const heroProps = vi.hoisted(() => ({ walk: undefined as unknown }));
vi.mock('../hooks/useLastKnownFix', () => ({ useLastKnownFix: () => ({ coord: null, at: null }) }));
vi.mock('../components/festival-mode/NowHero', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/festival-mode/NowHero')>();
  return {
    default: (props: React.ComponentProps<typeof actual.default>) => {
      heroProps.walk = props.walk;
      return <actual.default {...props} />;
    },
  };
});

import FestivalModeView from './festival-mode';

// UTC festival zone keeps every assertion independent of the host zone.
const FESTIVAL = { id: 'f1', name: 'Bonnaroo 2026', timeZone: 'UTC' };
const DAYS = [
  { id: 'd0', date: '2026-06-12' },
  { id: 'd1', date: '2026-06-13' },
];
const SETS = [
  { id: 's1', artist: 'Odesza', stageId: 'main', dayIndex: 0, startTime: '17:00', endTime: '18:00' },
  { id: 's2', artist: 'Fred again..', stageId: 'main', dayIndex: 0, startTime: '19:00', endTime: '20:30' },
  { id: 's3', artist: 'Bicep', stageId: 'main', dayIndex: 1, startTime: '21:00', endTime: '22:00' },
];

function setup(opts: { sets?: unknown; festival?: unknown; picks?: Record<string, string> | null; user?: boolean; error?: string; festivals?: unknown[]; loading?: boolean } = {}) {
  state = {
    currentFestival: opts.festival === undefined ? FESTIVAL : opts.festival,
    sets: opts.sets ?? SETS,
    days: DAYS,
    currentProfile: opts.picks === null ? null : { picks: opts.picks ?? {} },
    festivals: opts.festivals ?? [FESTIVAL],
    isLoading: opts.loading ?? false,
    error: opts.error ?? null,
    loadFestivals: vi.fn(),
    selectFestival: vi.fn(),
  };
  authUser = opts.user ? { id: 'me' } : null;
}

describe('FestivalModeView (Now surface)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-12T17:30:00Z'));
    crewDayOf = { crew: null, whereabouts: [], meet: null, crewStatus: 'ready', retryCrews: vi.fn() };
    wrapUp = { balance: null, balanceLoad: 'loading' };
  });
  afterEach(() => vi.useRealTimers());

  it('asks for a festival when none is selected', () => {
    setup({ festival: null });
    render(<FestivalModeView />);
    expect(screen.getByRole('heading', { level: 1, name: 'No festival selected' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a festival' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('shows a skeleton, not the empty state, while the festival catalogue loads', () => {
    setup({ festival: null, festivals: [], loading: true });
    render(<FestivalModeView />);
    expect(screen.getByRole('status', { name: 'Loading Now & Next' })).toBeInTheDocument();
    expect(screen.queryByText('No festival selected')).toBeNull();
  });

  it('starts the catalogue load on a cold deep link', () => {
    setup({ festival: null, festivals: [] });
    const loadFestivals = vi.fn().mockResolvedValue(undefined);
    (state as { loadFestivals: unknown }).loadFestivals = loadFestivals;
    render(<FestivalModeView />);
    expect(loadFestivals).toHaveBeenCalledTimes(1);
  });

  it('shows the load error and a retry when the festival list failed', () => {
    setup({ festival: null, error: 'Network down' });
    render(<FestivalModeView />);
    expect(screen.getByRole('heading', { level: 1, name: 'Now & Next' })).toBeInTheDocument();
    expect(screen.getByText("Couldn't load festivals")).toBeInTheDocument();
    expect(screen.getByText('Network down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText('No festival selected')).toBeNull();
  });

  it('guest: shows what is live on the lineup and a sign-in prompt for crew', () => {
    setup({ user: false });
    render(<FestivalModeView />);
    expect(screen.getByText('Now on the lineup')).toBeInTheDocument();
    expect(screen.getByTestId('fm-now-card')).toHaveTextContent('Odesza');
    expect(screen.getByTestId('fm-now-card')).toHaveTextContent('until 6:00 PM');
    expect(screen.getByTestId('fm-now-card')).toHaveTextContent('30 min left');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/festival-mode' } });
  });

  it('signed in: shows the next pick with a countdown and where to walk', () => {
    setup({ user: true, picks: { s2: 'must', s3: 'maybe' } });
    render(<FestivalModeView />);
    // Freshness and offline status sit together in the meta row above the hero, as on mobile.
    const meta = screen.getByTestId('fm-meta-row');
    expect(screen.getByTestId('festival-mode-view').firstElementChild).toBe(meta);
    expect(meta).toContainElement(screen.getByTestId('freshness-chip'));
    expect(meta).toContainElement(screen.getByTestId('offline-chip'));
    const hero = screen.getByTestId('fm-next-hero');
    expect(hero).toHaveTextContent('Fred again..');
    expect(hero).toHaveTextContent('Head to Main Stage');
    expect(hero).toHaveTextContent('in 1 h 30 min');
    // The hero holds the first upcoming pick; the list holds the rest.
    expect(screen.getAllByTestId('fm-next-card')).toHaveLength(1);
    expect(screen.getByText('Start a crew for Bonnaroo 2026')).toBeInTheDocument();
  });

  it('does not offer to start a crew while crews load, and offers a retry when the load fails', () => {
    setup({ user: true, sets: [SETS[0]] });
    crewDayOf = { ...crewDayOf, crewStatus: 'loading' };
    const { unmount } = render(<FestivalModeView />);
    expect(screen.getByText('Finding your crew')).toBeInTheDocument();
    expect(screen.queryByText('Start a crew for Bonnaroo 2026')).toBeNull();
    unmount();
    const retryCrews = vi.fn();
    crewDayOf = { ...crewDayOf, crewStatus: 'failed', retryCrews };
    render(<FestivalModeView />);
    expect(screen.queryByText('Start a crew for Bonnaroo 2026')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retryCrews).toHaveBeenCalled();
  });

  it('hides the wrapper of a section that renders nothing, so it adds no gap under the hero', () => {
    setup({ user: false, sets: [SETS[0]] });
    render(<FestivalModeView />);
    const wrappers = [...screen.getByTestId('festival-mode-view').querySelectorAll<HTMLElement>('div')].filter((d) =>
      d.className.split(' ').includes('lg:col-start-1'),
    );
    const empty = wrappers.filter((w) => w.childElementCount === 0);
    expect(empty.length).toBeGreaterThan(0);
    for (const w of empty) expect(w.className).toContain('empty:hidden');
  });

  it('passes walk: null to the hero when there is no fix', () => {
    setup({ user: true, picks: { s2: 'must' } });
    render(<FestivalModeView />);
    expect(heroProps.walk).toBeNull();
  });

  it('signed in with no picks today: says so and offers the lineup', () => {
    setup({ user: true, picks: { s3: 'must' } });
    render(<FestivalModeView />);
    expect(screen.getByText('No picks today')).toBeInTheDocument();
    expect(screen.getByText(/Your next pick is Bicep, Sat 9:00 PM/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('fm-browse'));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('before the festival: shows when it starts', () => {
    vi.setSystemTime(new Date('2026-06-09T12:00:00Z'));
    setup({ user: true, picks: { s1: 'must' } });
    render(<FestivalModeView />);
    expect(screen.getByText('Coming up')).toBeInTheDocument();
    expect(screen.getByTestId('fm-lead-countdown')).toHaveTextContent('4 days');
    expect(screen.getByText('Fri, Jun 12')).toBeInTheDocument();
    expect(screen.getByText('First set Fri 5:00 PM')).toBeInTheDocument();
    expect(screen.queryByText(/In 4 days/)).toBeNull();
    // Set times exist, so there is a schedule to download.
    expect(screen.getByTestId('offline-chip')).toBeInTheDocument();
  });

  it('before a date-only festival: counts days, states the date, and offers no download', () => {
    vi.setSystemTime(new Date('2026-06-09T12:00:00Z'));
    setup({ user: true, sets: SETS.map(({ startTime: _s, endTime: _e, ...set }) => set) });
    render(<FestivalModeView />);
    expect(screen.getByText('Coming up')).toBeInTheDocument();
    expect(screen.getByText('Fri, Jun 12')).toBeInTheDocument();
    expect(screen.getByText("Set times aren't out yet.")).toBeInTheDocument();
    expect(screen.queryByTestId('offline-chip')).toBeNull();
  });

  it('signed in with a crew: shows who is where and the meeting point, one tap to Meet', () => {
    setup({ user: true, picks: { s1: 'must' } });
    crewDayOf = {
      crew: { id: 'c1', name: 'Night Owls', owner: 'me', members: [], createdAt: '', updatedAt: '' },
      whereabouts: [
        { userId: 'a', name: 'Ana', statusLabel: 'Here · Big tree', statusAt: null, live: 'live', liveAt: null, battery: null, lostAt: null, sos: false },
      ],
      meet: { kind: 'meeting-point', id: 'mp1', label: 'Big tree', location: 'Left of Main', atMs: null, timeText: null },
      crewStatus: 'ready',
      retryCrews: vi.fn(),
    };
    render(<FestivalModeView />);
    expect(screen.getByTestId('fm-crew')).toHaveTextContent('Ana');
    expect(screen.getByTestId('fm-crew')).toHaveTextContent('Live');
    expect(screen.getByTestId('fm-meet')).toHaveTextContent('Left of Main');
    fireEvent.click(screen.getByTestId('fm-find-crew'));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/map' });
    mockNavigate.mockClear();
    fireEvent.click(within(screen.getByTestId('fm-meet')).getByRole('button'));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'find', mp: 'mp1' } });
  });

  it('opens plain Find from Where we meet when the crew has only Home Base', () => {
    setup({ user: true, picks: { s1: 'must' } });
    crewDayOf = {
      crew: { id: 'c1', name: 'Night Owls', owner: 'me', members: [], createdAt: '', updatedAt: '' },
      whereabouts: [],
      meet: { kind: 'home-base', id: null, label: 'Home Base', location: 'Camp', atMs: null, timeText: null },
      crewStatus: 'ready',
      retryCrews: vi.fn(),
    };
    render(<FestivalModeView />);
    fireEvent.click(within(screen.getByTestId('fm-meet')).getByRole('button'));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'find' } });
  });

  it('after the festival: swaps the crew list for a wrap-up with the balance and Settle up', () => {
    vi.setSystemTime(new Date('2026-06-14T12:00:00Z'));
    setup({ user: true, picks: { s1: 'must' } });
    crewDayOf = {
      crew: { id: 'c1', name: 'Night Owls', owner: 'me', members: [], createdAt: '', updatedAt: '' },
      whereabouts: [],
      meet: null,
      crewStatus: 'ready',
      retryCrews: vi.fn(),
    };
    wrapUp = { balance: -24, balanceLoad: 'ready' };
    render(<FestivalModeView />);
    expect(screen.getByText('Crew Wrap with Night Owls')).toBeInTheDocument();
    expect(screen.getByText('You owe $24.00')).toBeInTheDocument();
    expect(screen.queryByTestId('fm-crew')).not.toBeInTheDocument();
    expect(screen.queryByTestId('fm-meet')).not.toBeInTheDocument();
    expect(mockWrapUpBalance).toHaveBeenLastCalledWith('c1', true, 'me');
    fireEvent.click(screen.getByRole('button', { name: 'Settle up' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { tab: 'money' } });
  });

  describe('wrap-up balance', () => {
    const wrapUpSetup = () => {
      vi.setSystemTime(new Date('2026-06-14T12:00:00Z'));
      setup({ user: true, picks: { s1: 'must' } });
      crewDayOf = {
        crew: { id: 'c1', name: 'Night Owls', owner: 'me', members: [], createdAt: '', updatedAt: '' },
        whereabouts: [],
        meet: null,
        crewStatus: 'ready',
        retryCrews: vi.fn(),
      };
    };

    it('does not claim "all settled up" while the balances are still loading', () => {
      wrapUpSetup();
      const { rerender } = render(<FestivalModeView />);
      expect(screen.getByText('Checking your balance')).toBeInTheDocument();
      expect(screen.queryByText("You're all settled up")).toBeNull();
      expect(screen.getByRole('button', { name: 'See expenses' })).toBeInTheDocument();
      wrapUp = { balance: 0, balanceLoad: 'ready' };
      rerender(<FestivalModeView />);
      expect(screen.getByText("You're all settled up")).toBeInTheDocument();
    });

    it('says the balance could not load when the fetch fails', () => {
      wrapUpSetup();
      wrapUp = { balance: null, balanceLoad: 'failed' };
      render(<FestivalModeView />);
      expect(screen.getByText("Couldn't load your balance. Check Money on the Crew tab.")).toBeInTheDocument();
      expect(screen.queryByText("You're all settled up")).toBeNull();
    });
  });

  it('after the festival: offers no crew prompt to a guest or a user without a crew', () => {
    vi.setSystemTime(new Date('2026-06-14T12:00:00Z'));
    setup({ user: false });
    const { unmount } = render(<FestivalModeView />);
    expect(screen.queryByTestId('fm-crew-prompt')).toBeNull();
    unmount();
    setup({ user: true, picks: { s1: 'must' } });
    render(<FestivalModeView />);
    expect(screen.queryByTestId('fm-crew-prompt')).toBeNull();
  });

  it('after the festival: drops the freshness and offline chips and keeps the festival name out of the hero', () => {
    vi.setSystemTime(new Date('2026-06-14T12:00:00Z'));
    setup({ user: true, picks: { s1: 'must' } });
    render(<FestivalModeView />);
    expect(screen.getByRole('heading', { level: 2, name: "That's a wrap" })).toBeInTheDocument();
    expect(screen.queryByTestId('freshness-chip')).toBeNull();
    expect(screen.queryByTestId('offline-chip')).toBeNull();
    expect(screen.queryByText(/Bonnaroo/)).toBeNull();
  });

  it('keeps the DOM in the phone reading order: the idle Up Next follows the crew card', () => {
    setup({ user: true, picks: { s2: 'must', s3: 'must' } });
    render(<FestivalModeView />);
    const prompt = screen.getByTestId('fm-crew-prompt');
    const next = screen.getAllByTestId('fm-next-card')[0]!;
    expect(prompt.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('gives the no-festival state an h1', () => {
    setup({ festival: null });
    render(<FestivalModeView />);
    expect(screen.getByRole('heading', { level: 1, name: 'No festival selected' })).toBeInTheDocument();
  });

  it('shows the weather strip, and the offline chip only when signed in', () => {
    setup({ user: false });
    const { unmount } = render(<FestivalModeView />);
    expect(screen.getByTestId('weather-strip')).toBeInTheDocument();
    expect(screen.queryByTestId('offline-chip')).not.toBeInTheDocument();
    unmount();
    setup({ user: true });
    render(<FestivalModeView />);
    expect(screen.getByTestId('offline-chip')).toBeInTheDocument();
  });
});
