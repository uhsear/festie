import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import type { FestivalSet } from '@festie/shared/types';
import type { MyDay } from '@festie/shared/utils';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';

// Mock dependencies
const mockNavigate = vi.fn().mockResolvedValue(undefined);
let mockHash = '';
const mockUseLocation = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useLocation: (opts?: { select?: (l: { hash: string }) => unknown }) => {
    mockUseLocation(opts);
    const location = { hash: mockHash };
    return opts?.select ? opts.select(location) : location;
  },
}));

vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: { get: vi.fn().mockResolvedValue([]), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

vi.mock('@festie/shared/utils', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  buildPicksIcsExport: vi.fn(() => ({ ics: 'BEGIN:VCALENDAR', timed: 1, timeTba: 0, skipped: 0 })),
  describeIcsExport: vi.fn(() => 'Added 1 set to your calendar file.'),
}));

vi.mock('../components/ui/EmptyState', () => ({
  default: ({
    title,
    description,
    cta,
    illustration,
  }: {
    illustration?: string;
    title: string;
    description?: string;
    cta?: { label: string; onClick: () => void };
  }) => (
    <div data-testid="empty-state" data-illustration={illustration}>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {cta && <button onClick={cta.onClick}>{cta.label}</button>}
    </div>
  ),
}));

vi.mock('../components/layout/RefreshableView', () => ({
  // The gesture has its own test; here a touchend stands for a full pull.
  default: ({ children, onRefresh }: { children: React.ReactNode; onRefresh?: () => void }) => (
    <div data-testid="refreshable-view" onTouchEnd={() => onRefresh?.()}>{children}</div>
  ),
}));

// OfflineReadinessCard, PickBulkActions, CrewSuggestionStrip, PicksPlanRow and
// PickConflicts have their own tests; stub them so PicksView tests stay focused
// on the plan (real stores + the real usePicksPlan drive the rows).
vi.mock('../components/features/OfflineReadinessCard', () => ({
  default: () => <div data-testid="offline-readiness-card" />,
}));
vi.mock('../components/features/ListenList', () => ({
  default: () => <div data-testid="listen-list" />,
}));
vi.mock('../components/features/CrewSuggestionStrip', () => ({ default: () => <div data-testid="crew-strip" /> }));
vi.mock('../components/features/RateNightBanner', () => ({ default: () => <div data-testid="rate-banner" /> }));
vi.mock('../components/PickBulkActions', () => ({ default: () => <div data-testid="bulk-actions" /> }));
vi.mock('../components/features/PicksPlanRow', () => ({
  default: ({ set }: { set: { artist: string } }) => <div data-testid="plan-row">{set.artist}</div>,
}));
vi.mock('../components/features/MyDayList', () => ({
  default: ({ myDay }: { myDay: MyDay }) => (
    <div data-testid="my-day-list">
      {myDay.sections.flatMap((s) => s.items).map((i) => i.kind === 'set' && <p key={i.key}>{`${i.set.artist}: ${i.clashLabel}`}</p>)}
    </div>
  ),
}));
vi.mock('../components/features/PlanNotesList', () => ({
  default: ({ kind, items, guest }: { kind: string; items: unknown[]; guest?: { body: string } }) => (
    <div data-testid="plan-notes-list">
      {kind}:{items.length}
      {guest?.body}
    </div>
  ),
}));
vi.mock('../components/features/PickConflicts', () => ({
  default: ({ groups }: { groups?: unknown[] }) => <div id="clashes" tabIndex={-1} data-testid="pick-conflicts">{groups?.length ?? 0}</div>,
}));

vi.mock('../components/features/GuestPicksBanner', () => ({
  default: ({ pickCount }: { pickCount: number }) => <div data-testid="guest-picks-banner" data-pick-count={pickCount} />,
}));

// SharePicksDialog has its own test (it needs router, crew store and QR mocks).
// Its field stands for the dialog, which a portal draws outside the row.
vi.mock('../components/features/SharePicksDialog', async () => {
  const { createPortal } = await import('react-dom');
  return {
    default: () => (
      <>
        <button type="button">Share picks</button>
        {createPortal(<input aria-label="Dialog field" />, document.body)}
      </>
    ),
  };
});

// The shared minute clock reads the real time at import; these tests set the date per case.
vi.mock('../hooks/useSetStatus', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useNow: () => Date.now(),
}));

// ScheduleImageDialog has its own test (it needs the capture and export mocks).
vi.mock('../components/features/ScheduleImageDialog', () => ({
  default: () => <button type="button">Save image</button>,
}));

const mockToast = vi.fn();
vi.mock('../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast, toastError: vi.fn(), toastUndo: vi.fn() }),
}));

import PicksView from './picks';
import { leavePage } from '../hooks/useScrollReset';
import { useFestivalStore, useAuthStore, useCrewStore } from '@festie/shared/stores';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useOfflineReadinessStore } from '@festie/shared/stores/offlineReadinessStore';
import { buildPicksIcsExport, describeIcsExport } from '@festie/shared/utils';

const DAYS = [
  { id: 'd0', festivalId: 'f1', date: '2026-06-10', label: 'Day 1', createdAt: '', updatedAt: '' },
  { id: 'd1', festivalId: 'f1', date: '2026-06-11', label: 'Day 2', createdAt: '', updatedAt: '' },
];
const STAGES = [
  { id: 'st1', name: 'Main Stage' },
  { id: 'st2', name: 'Sahara' },
];

function makeSet(id: string, artist: string, extra: Partial<FestivalSet> = {}): FestivalSet {
  return makeFestivalSet({ id, festivalId: 'f1', artist, stageId: 'st1', dayIndex: 0, createdAt: '', updatedAt: '', ...extra });
}

const picksOf = (picks: Record<string, string>) => ({ id: 'p1', userId: 'u1', picks, notes: {} });

interface StateOpts {
  user?: unknown;
  festival?: unknown;
  profile?: unknown;
  sets?: unknown[];
  selectedDay?: number;
  error?: string | null;
}

function setStoreState(opts: StateOpts = {}) {
  const has = (k: keyof StateOpts) => k in opts;
  useAuthStore.setState({
    user: (has('user') ? opts.user : { id: 'u1', username: 'testuser' }) as never,
  });
  useFestivalStore.setState({
    currentFestival: (has('festival') ? opts.festival : { id: 'f1', name: 'Bonnaroo', timeZone: 'UTC' }) as never,
    currentFestivalId: 'f1',
    currentProfile: (has('profile') ? opts.profile : picksOf({})) as never,
    sets: (opts.sets ?? []) as never,
    stages: STAGES as never,
    days: DAYS as never,
    selectedDay: opts.selectedDay ?? 0,
    festivals: [],
    isLoading: false,
    error: opts.error ?? null,
  });
  useFestivalDataStore.setState({ refreshFailed: false });
}

const openFilters = () => fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
// A pressed view tab lights up first and its view follows one frame later.
const tabShown = (name: string | RegExp) => waitFor(() => expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true'));
const openTab = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('tab', { name }));
  await tabShown(name);
};

describe('PicksView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The first festival day, so the festival is not over.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-10T12:00:00Z') });
    mockHash = '';
    setStoreState();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('once the festival is over', () => {
    const clashing = [
      makeSet('s1', 'Daft Punk', { startTime: '20:00', endTime: '21:00' }),
      makeSet('s2', 'Odesza', { startTime: '20:30', endTime: '21:30', stageId: 'st2' }),
      makeSet('s3', 'Bonobo', { startTime: '23:00', endTime: '23:30' }),
    ];
    const planRows = () => screen.getAllByTestId('plan-row').map((r) => r.textContent);
    beforeEach(() => {
      vi.setSystemTime(new Date('2026-06-12T12:00:00Z'));
      setStoreState({ sets: clashing, profile: picksOf({ s1: 'must', s2: 'maybe', s3: 'must' }) });
    });

    it('shows no clash cards to resolve, and keeps the Clashes filter', () => {
      render(<PicksView />);
      expect(screen.queryByTestId('pick-conflicts')).toBeNull();
      openFilters();
      expect(screen.getByRole('button', { name: /^Clashes/ })).toBeInTheDocument();
      expect(planRows()).toHaveLength(3);
    });

    it('filters the plan to the clashing sets for #clashes', async () => {
      mockHash = 'clashes';
      render(<PicksView />);
      expect(planRows()).toEqual(['Daft Punk', 'Odesza']);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/picks', hash: undefined, replace: true }));
    });

    it.each([
      ['a member with no picks', { id: 'u1', username: 'testuser' }, picksOf({})],
      ['a member with no profile', { id: 'u1', username: 'testuser' }, null],
      ['a guest', null, null],
    ])('asks %s for no picks', (_, user, profile) => {
      setStoreState({ sets: clashing, user, profile });
      render(<PicksView />);
      expect(screen.getByRole('heading', { name: 'You had no picks here' })).toBeInTheDocument();
      expect(screen.queryByText(/to start your plan|tap the sets/)).toBeNull();
    });

    it('drops an empty Reminders tab, even when it was open, and keeps one with reminders', async () => {
      vi.setSystemTime(new Date('2026-06-10T12:00:00Z'));
      const { unmount } = render(<PicksView />);
      await openTab('Reminders');
      vi.setSystemTime(new Date('2026-06-12T12:00:00Z'));
      act(() => useFestivalStore.setState({ days: [...DAYS] as never }));
      expect(screen.queryByRole('tab', { name: /^Reminders/ })).toBeNull();
      expect(screen.getByRole('tab', { name: 'All picks' })).toHaveAttribute('aria-selected', 'true');
      unmount();

      setStoreState({ sets: clashing, profile: { ...picksOf({ s1: 'must' }), reminders: { s1: 15 } } });
      render(<PicksView />);
      expect(screen.getByRole('tab', { name: 'Reminders · 1' })).toBeInTheDocument();
    });
  });

  describe('during the festival, with a clash from yesterday', () => {
    const yesterday = [
      makeSet('s1', 'Daft Punk', { startTime: '20:00', endTime: '21:00' }),
      makeSet('s2', 'Odesza', { startTime: '20:30', endTime: '21:30', stageId: 'st2' }),
    ];
    const tonight = [
      makeSet('s3', 'Bonobo', { startTime: '20:00', endTime: '21:00', dayIndex: 1 }),
      makeSet('s4', 'Fisher', { startTime: '20:30', endTime: '21:30', dayIndex: 1, stageId: 'st2' }),
    ];
    beforeEach(() => vi.setSystemTime(new Date('2026-06-11T12:00:00Z')));

    it('shows a card for the clash still to come only, and filters to both', () => {
      setStoreState({ sets: [...yesterday, ...tonight], profile: picksOf({ s1: 'must', s2: 'maybe', s3: 'must', s4: 'maybe' }) });
      render(<PicksView />);
      expect(screen.getByTestId('pick-conflicts')).toHaveTextContent('1');
      openFilters();
      fireEvent.click(screen.getByRole('button', { name: /^Clashes/ }));
      expect(screen.getAllByTestId('plan-row')).toHaveLength(4);
    });

    it('filters the plan for #clashes when every clash is over', async () => {
      Element.prototype.scrollIntoView = vi.fn();
      mockHash = 'clashes';
      setStoreState({
        sets: [...yesterday, makeSet('s5', 'Four Tet', { startTime: '10:00', endTime: '11:00' })],
        profile: picksOf({ s1: 'must', s2: 'maybe', s5: 'must' }),
      });
      render(<PicksView />);
      expect(screen.getByTestId('pick-conflicts')).toHaveTextContent('0');
      await waitFor(() => expect(screen.getAllByTestId('plan-row').map((r) => r.textContent)).toEqual(['Daft Punk', 'Odesza']));
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/picks', hash: undefined, replace: true }));
    });
  });

  it('opens the plan view, scrolls to the clash cards and clears the hash for #clashes', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    mockHash = 'clashes';
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledOnce());
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('clashes'));
    expect(document.activeElement).toBe(document.getElementById('clashes'));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/picks', hash: undefined, replace: true });
  });

  it('lists a guest pick under its priority with the banner, not a teaser', () => {
    setStoreState({ user: null, profile: null, sets: [makeSet('s1', 'Daft Punk')] });
    useFestivalStore.setState({ guestPicks: { f1: { s1: 'must' } } } as never);
    render(<PicksView />);
    expect(screen.getByTestId('guest-picks-banner')).toBeInTheDocument();
    expect(screen.getByTestId('plan-row')).toHaveTextContent('Daft Punk');
  });

  it('counts guest picks from the lineup, not from picks on removed sets', () => {
    setStoreState({ user: null, profile: null, sets: [makeSet('s1', 'Daft Punk')] });
    useFestivalStore.setState({ guestPicks: { f1: { s1: 'must', 'removed-set': 'want-to-see' } } } as never);
    render(<PicksView />);
    expect(screen.getByTestId('guest-picks-banner')).toHaveAttribute('data-pick-count', '1');
  });

  it('gives a guest with picks the calendar file and the image, and a Share button that asks them to sign in', async () => {
    setStoreState({ user: null, profile: null, sets: [makeSet('s1', 'Daft Punk')] });
    useFestivalStore.setState({ guestPicks: { f1: { s1: 'must' } } } as never);
    const createObjectURL = vi.fn(() => 'blob:mock');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<PicksView />);

    fireEvent.click(screen.getByRole('button', { name: 'Share and export' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Download .ics calendar file of your picks' }, { timeout: 5000 }));
    expect(buildPicksIcsExport).toHaveBeenCalledWith(expect.objectContaining({ picks: { s1: 'must' } }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Save image' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Share picks' }));
    expect(mockToast).toHaveBeenCalledWith('Sign in to share your picks.', 'info');
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/picks' } });
    clickSpy.mockRestore();
  });

  it('shows no export buttons to a guest with no picks', () => {
    setStoreState({ user: null, profile: null, sets: [makeSet('s1', 'Daft Punk')] });
    useFestivalStore.setState({ guestPicks: {} } as never);
    render(<PicksView />);
    expect(screen.queryByLabelText('Share picks')).toBeNull();
    expect(screen.queryByLabelText('Save image')).toBeNull();
  });

  it('shows "No festival selected" when no festival', () => {
    setStoreState({ festival: null });
    useFestivalStore.setState({ festivals: [{ id: 'f1' }] } as never);
    render(<PicksView />);
    expect(screen.getByText('No festival selected')).toBeInTheDocument();
  });

  it('shows the skeleton, not "No festival selected", while the festival loads', () => {
    setStoreState({ festival: null });
    useFestivalStore.setState({ isLoading: true });
    render(<PicksView />);
    expect(screen.getByRole('status', { name: 'Loading picks' })).toBeInTheDocument();
    expect(screen.queryByText('No festival selected')).toBeNull();
  });

  it('shows the skeleton, not "No picks yet", while the profile loads', () => {
    setStoreState({ profile: null });
    useFestivalStore.setState({ isLoading: true });
    render(<PicksView />);
    expect(screen.getByRole('status', { name: 'Loading picks' })).toBeInTheDocument();
    expect(screen.queryByText('No picks yet')).toBeNull();
  });

  it('keeps the offline card on the page while its download reads the festival again', () => {
    setStoreState({ profile: null });
    render(<PicksView />);
    const card = screen.getByTestId('offline-readiness-card');
    act(() => {
      useOfflineReadinessStore.setState({ downloadingFestivalId: 'f1' });
      useFestivalStore.setState({ isLoading: true });
    });
    try {
      expect(screen.getByTestId('offline-readiness-card')).toBe(card);
    } finally {
      act(() => useOfflineReadinessStore.setState({ downloadingFestivalId: null }));
    }
    expect(screen.getByRole('status', { name: 'Loading picks' })).toBeInTheDocument();
  });

  it('shows the skeleton while the profile loads and another festival downloads', () => {
    setStoreState({ profile: null });
    useFestivalStore.setState({ isLoading: true });
    useOfflineReadinessStore.setState({ downloadingFestivalId: 'f2' });
    try {
      render(<PicksView />);
      expect(screen.getByRole('status', { name: 'Loading picks' })).toBeInTheDocument();
      expect(screen.queryByText('No picks yet')).toBeNull();
    } finally {
      act(() => useOfflineReadinessStore.setState({ downloadingFestivalId: null }));
    }
  });

  it('shows a retry, not "No picks yet", when the profile failed to load', () => {
    setStoreState({ profile: null, error: 'Network down' });
    render(<PicksView />);
    expect(screen.getByText('Network down')).toBeInTheDocument();
    expect(screen.getByText('Try again')).toBeInTheDocument();
    expect(screen.queryByText('No picks yet')).toBeNull();
  });

  it('shows the load error and a retry when the festival list failed', () => {
    setStoreState({ festival: null, error: 'Network down' });
    render(<PicksView />);
    expect(screen.getByText("Couldn't load festivals")).toBeInTheDocument();
    expect(screen.getByText('Network down')).toBeInTheDocument();
    expect(screen.getByText('Try again')).toBeInTheDocument();
    expect(screen.queryByText('No festival selected')).toBeNull();
  });

  it('shows "No picks yet" when no profile', () => {
    setStoreState({ profile: null });
    render(<PicksView />);
    expect(screen.getByText('No picks yet')).toBeInTheDocument();
  });

  it.each([
    ['an empty profile', picksOf({})],
    ['no profile', null],
  ])('draws the picks picture for a signed-in user with %s', (_, profile) => {
    setStoreState({ profile });
    render(<PicksView />);
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-illustration', 'picks');
  });

  it('keeps the empty state to words for a guest, so the button stays on screen', () => {
    setStoreState({ user: null, profile: null });
    useFestivalStore.setState({ guestPicks: {} } as never);
    render(<PicksView />);
    expect(screen.getByTestId('empty-state')).not.toHaveAttribute('data-illustration');
  });

  it('offers the offline download when a signed-in user has no profile yet', () => {
    setStoreState({ profile: null });
    render(<PicksView />);
    expect(screen.getByTestId('offline-readiness-card')).toBeInTheDocument();
  });

  it('shows "No picks yet" with no day name when the user has zero picks', () => {
    render(<PicksView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    expect(screen.getByText('No picks yet')).toBeInTheDocument();
    expect(screen.queryByText(/Day 1/)).toBeNull();
  });

  it('lists a marked act without "No picks yet" under it, and keeps the way to the lineup', () => {
    const entry = { id: 'lu-1', artists: [{ name: 'Marked Act' }], displayName: null, tier: null, dayDate: null, status: 'announced', announcedAt: '2026-01-01', linkedSetIds: [] };
    setStoreState({
      festival: { id: 'f1', name: 'Bonnaroo', timeZone: 'UTC', lineup: [entry] },
      profile: { ...picksOf({}), interests: { 'lu-1': { state: 'open' } } },
    });
    render(<PicksView />);
    expect(screen.getByText('Marked Act')).toBeInTheDocument();
    expect(screen.queryByText('No picks yet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Browse the lineup' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it.each([
    ['joined with no picks', picksOf({})],
    ['never joined', null],
  ])('does not ask for picks on an archived festival: %s', (_case, profile) => {
    setStoreState({
      festival: { id: 'f1', name: 'Bonnaroo', timeZone: 'UTC', archivedAt: '2026-07-01T00:00:00.000Z' },
      profile,
    });
    render(<PicksView />);
    expect(screen.getByText('You had no picks here')).toBeInTheDocument();
    expect(screen.queryByText('No picks yet')).toBeNull();
    expect(screen.queryByText(/tap /i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Browse the lineup' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('"Browse the lineup" CTA in empty state navigates to the schedule', () => {
    render(<PicksView />);
    fireEvent.click(screen.getByText('Browse the lineup'));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('renders both day headers while the selected day is the other one', () => {
    setStoreState({
      sets: [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Odesza', { dayIndex: 1 })],
      profile: picksOf({ s1: 'must', s2: 'maybe' }),
      selectedDay: 1,
    });
    render(<PicksView />);
    expect(screen.getByRole('button', { name: 'Day 1, 1 pick' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Day 2, 1 pick' })).toBeInTheDocument();
    expect(screen.getByText('Daft Punk')).toBeInTheDocument();
    expect(screen.getByText('Odesza')).toBeInTheDocument();
    expect(screen.queryByText(/No picks yet/)).toBeNull();
  });

  it('puts the crew strip and the rate prompt below the list, so their late mount pushes nothing down', () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    const row = screen.getByTestId('plan-row');
    const follows = (id: string) => row.compareDocumentPosition(screen.getByTestId(id)) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(follows('rate-banner')).toBeTruthy();
    expect(follows('crew-strip')).toBeTruthy();
  });

  it('puts the crew strip below the empty state when there are no picks', () => {
    render(<PicksView />);
    const empty = screen.getByTestId('empty-state');
    expect(empty.compareDocumentPosition(screen.getByTestId('crew-strip')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders a pick on an unscheduled (TBA) set under Unscheduled', () => {
    setStoreState({
      sets: [
        makeSet('s1', 'Daft Punk'),
        makeSet('s2', 'Four Tet', { dayIndex: undefined, startTime: undefined, endTime: undefined }),
      ],
      profile: picksOf({ s1: 'must', s2: 'want-to-see' }),
    });
    render(<PicksView />);
    expect(screen.getByText('Four Tet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unscheduled, 1 pick' })).toBeInTheDocument();
  });

  it('folds the priority chips and the search behind one Filters button that counts what is active', () => {
    setStoreState({
      sets: [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Odesza', { startTime: '16:00', endTime: '17:00' })],
      profile: picksOf({ s1: 'must', s2: 'maybe' }),
    });
    render(<PicksView />);
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('group', { name: 'Filter picks' })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter picks' })).getByRole('button', { name: /Must/ }));
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
  });

  it('the Must chip filters rows and toggles back to all', () => {
    setStoreState({
      sets: [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Odesza', { startTime: '16:00', endTime: '17:00' })],
      profile: picksOf({ s1: 'must', s2: 'maybe' }),
    });
    render(<PicksView />);
    openFilters();
    const group = screen.getByRole('group', { name: 'Filter picks' });
    fireEvent.click(within(group).getByRole('button', { name: /Must/ }));
    expect(screen.getByText('Daft Punk')).toBeInTheDocument();
    expect(screen.queryByText('Odesza')).toBeNull();
    fireEvent.click(within(group).getByRole('button', { name: /Must/ }));
    expect(screen.getByText('Odesza')).toBeInTheDocument();
  });

  it('Headliners first lists the latest set first and Openers first restores it', () => {
    localStorage.clear();
    setStoreState({
      sets: [
        makeSet('s1', 'Early', { startTime: '22:00', endTime: '23:00' }),
        makeSet('s2', 'Late', { startTime: '01:00', endTime: '02:00' }),
      ],
      profile: picksOf({ s1: 'must', s2: 'must' }),
    });
    render(<PicksView />);
    openFilters();
    const names = () => screen.getAllByTestId('plan-row').map((r) => r.textContent);
    expect(names()).toEqual(['Early', 'Late']);
    const order = screen.getByRole('radiogroup', { name: 'Order sets' });
    fireEvent.click(within(order).getByRole('radio', { name: 'Headliners first' }));
    expect(names()).toEqual(['Late', 'Early']);
    fireEvent.click(within(order).getByRole('radio', { name: 'Openers first' }));
    expect(names()).toEqual(['Early', 'Late']);
  });

  it('shows the clash chip only when picks overlap', () => {
    setStoreState({
      sets: [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Odesza', { startTime: '14:30', endTime: '15:30' })],
      profile: picksOf({ s1: 'must', s2: 'maybe' }),
    });
    const { unmount } = render(<PicksView />);
    openFilters();
    expect(screen.getByRole('button', { name: /Clashes/ })).toBeInTheDocument();
    expect(screen.getByTestId('pick-conflicts')).toHaveTextContent('1');
    unmount();

    setStoreState({
      sets: [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Odesza', { startTime: '16:00', endTime: '17:00' })],
      profile: picksOf({ s1: 'must', s2: 'maybe' }),
    });
    render(<PicksView />);
    openFilters();
    expect(screen.queryByRole('button', { name: /Clashes/ })).toBeNull();
  });

  it('hides the clash card when a search matches no pick', () => {
    setStoreState({
      sets: [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Odesza', { startTime: '14:30', endTime: '15:30' })],
      profile: picksOf({ s1: 'must', s2: 'maybe' }),
    });
    render(<PicksView />);
    expect(screen.getByTestId('pick-conflicts')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter my picks'), { target: { value: 'zzzqq' } });
    expect(screen.getByText('No matching picks')).toBeInTheDocument();
    expect(screen.queryByTestId('pick-conflicts')).toBeNull();
  });

  it('selects the first crew on a direct load so crew suggestions can show', () => {
    const selectCrew = vi.fn().mockResolvedValue(undefined);
    useCrewStore.setState({ activeCrew: null, crews: [{ id: 'c1' } as never], crewLoading: false, selectCrew });
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    expect(selectCrew).toHaveBeenCalledWith('c1');
    useCrewStore.setState(useCrewStore.getInitialState(), true);
  });

  it('does not retry selecting the first crew when the select fails', async () => {
    // The real store flips crewLoading around a select; a failed select must not re-trigger the effect.
    let finishSelect!: () => void;
    const selectGate = new Promise<void>((r) => (finishSelect = r));
    const selectCrew = vi.fn().mockImplementation(async () => {
      useCrewStore.setState({ crewLoading: true });
      await selectGate;
      useCrewStore.setState({ crewLoading: false });
      throw new Error('boom');
    });
    useCrewStore.setState({ activeCrew: null, crews: [{ id: 'c1' } as never], crewLoading: false, selectCrew });
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    expect(selectCrew).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishSelect();
      await selectGate;
    });
    expect(useCrewStore.getState().crewLoading).toBe(false);
    expect(selectCrew).toHaveBeenCalledTimes(1);
    useCrewStore.setState(useCrewStore.getInitialState(), true);
  });

  it('the search input filters by stage name', () => {
    setStoreState({
      sets: [
        makeSet('s1', 'Daft Punk'),
        makeSet('s2', 'Odesza', { stageId: 'st2', startTime: '16:00', endTime: '17:00' }),
      ],
      profile: picksOf({ s1: 'must', s2: 'must' }),
    });
    render(<PicksView />);
    fireEvent.change(screen.getByLabelText('Filter my picks'), { target: { value: 'sahara' } });
    expect(screen.getByText('Odesza')).toBeInTheDocument();
    expect(screen.queryByText('Daft Punk')).toBeNull();
    fireEvent.change(screen.getByLabelText('Filter my picks'), { target: { value: 'zzz' } });
    expect(screen.getByText('No matching picks')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Clear filters'));
    expect(screen.getByText('Daft Punk')).toBeInTheDocument();
  });

  it('folding a day group hides its rows', () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    fireEvent.click(screen.getByRole('button', { name: 'Day 1, 1 pick' }));
    expect(screen.queryByText('Daft Punk')).toBeNull();
  });

  it('switches to My day and renders MyDayList', async () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    expect(screen.queryByTestId('my-day-list')).toBeNull();
    await openTab('My day');
    expect(screen.getByTestId('my-day-list')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'My day' })).toHaveAttribute('aria-selected', 'true');
  });

  // jsdom has no layout, so these pin the classes that open the panes on a wide window.
  it('puts the clash cards in their own pane before the plan', () => {
    setStoreState({
      sets: [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Odesza', { stageId: 'st2' })],
      profile: picksOf({ s1: 'must', s2: 'maybe' }),
    });
    render(<PicksView />);
    const clashes = screen.getByTestId('pick-conflicts');
    const planPane = screen.getAllByTestId('plan-row')[0]!.parentElement!;
    expect(clashes).toHaveTextContent('1');
    expect(clashes.nextElementSibling).toBe(planPane);
    expect(clashes.parentElement).toHaveClass('lg:grid', 'lg:items-start');
    expect(planPane).not.toHaveClass('lg:grid');
    expect(planPane).toContainElement(screen.getByTestId('bulk-actions'));
    expect(planPane).toContainElement(screen.getByTestId('listen-list'));
  });

  it('lays the plan rows side by side when nothing clashes, with headings and panels at full width', () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    const planPane = screen.getByTestId('plan-row').parentElement!;
    expect(planPane).toHaveClass('lg:grid');
    expect(planPane.parentElement).not.toHaveClass('lg:grid');
    for (const child of planPane.children) {
      if (child !== screen.getByTestId('plan-row')) expect(child).toHaveClass('lg:col-span-full');
    }
  });

  it('gives My day one pane per day, and keeps a single day at the reading width', async () => {
    const sets = [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Odesza', { dayIndex: 1 })];
    setStoreState({ sets, profile: picksOf({ s1: 'must', s2: 'maybe' }) });
    render(<PicksView />);
    await openTab('My day');
    const panes = screen.getAllByTestId('my-day-group')[0]!.parentElement!;
    expect(panes.children).toHaveLength(2);
    expect(panes).toHaveClass('page-panes');
    act(() => setStoreState({ sets, profile: picksOf({ s1: 'must' }) }));
    const single = screen.getByTestId('my-day-group').parentElement!;
    expect(single).not.toHaveClass('page-panes');
    expect(single).toHaveClass('max-w-[600px]');
  });

  it('moves between the view tabs and the group radios with the arrow keys, one tab stop each', async () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    openFilters();
    const allPicks = screen.getByRole('tab', { name: 'All picks' });
    expect(allPicks).toHaveAttribute('aria-controls', 'picks-view-panel');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'picks-view-panel');
    allPicks.focus();
    fireEvent.keyDown(allPicks, { key: 'ArrowRight' });
    await tabShown('My day');
    expect(screen.getByRole('tab', { name: 'My day' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'picks-tab-myday');
    await openTab('All picks');

    const group = screen.getByRole('radiogroup', { name: 'Group picks by' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.tabIndex)).toEqual([0, ...radios.slice(1).map(() => -1)]);
    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: 'ArrowRight' });
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
  });

  it('leaves the zero count off the Reminders tab and wraps the tab row so no tab is ever clipped', () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    expect(screen.getByRole('tab', { name: 'Reminders' })).toBeInTheDocument();
    const row = screen.getByRole('tablist', { name: 'Picks views' }).className;
    expect(row).toContain('flex-wrap');
    expect(row).not.toContain('overflow-x');
    expect(row).not.toContain('mask-image');
  });

  it('offers no Filters button when only notes exist, and keeps the guest banner on Notes', async () => {
    setStoreState({
      user: null,
      sets: [makeSet('s1', 'Daft Punk')],
      profile: { id: 'p1', userId: 'u1', picks: {}, notes: { s1: 'Bring water' } },
    });
    render(<PicksView />);
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
    await openTab(/^Notes/);
    expect(screen.getByTestId('guest-picks-banner')).toBeInTheDocument();
  });

  it('makes each plan group a heading with an expandable button', () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    const toggle = screen.getAllByRole('button').find((b) => b.hasAttribute('aria-expanded') && b.closest('h2'));
    expect(toggle).toBeDefined();
  });

  it('keeps keyboard focus on the tab when arrowing from the plan views into Reminders and back', async () => {
    setStoreState({
      sets: [makeSet('s1', 'Daft Punk')],
      profile: { id: 'p1', userId: 'u1', picks: { s1: 'must' }, notes: { s1: 'Bring water' } },
    });
    render(<PicksView />);
    const myDay = screen.getByRole('tab', { name: 'My day' });
    myDay.focus();
    fireEvent.keyDown(myDay, { key: 'ArrowRight' });
    await tabShown(/^Reminders/);
    const reminders = screen.getByRole('tab', { name: /^Reminders/ });
    expect(reminders).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(reminders);
    fireEvent.keyDown(reminders, { key: 'ArrowRight' });
    await tabShown(/^Notes/);
    const notes = screen.getByRole('tab', { name: /^Notes/ });
    fireEvent.keyDown(notes, { key: 'ArrowLeft' });
    await tabShown(/^Reminders/);
    fireEvent.keyDown(screen.getByRole('tab', { name: /^Reminders/ }), { key: 'ArrowLeft' });
    await tabShown('My day');
    expect(screen.getByRole('tab', { name: 'My day' })).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'My day' }));
  });

  it('uses a plain text field, not a search field, so the browser adds no second clear button', () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    const field = screen.getByLabelText('Filter my picks');
    expect(field).toHaveAttribute('type', 'text');
    expect(field).toHaveAttribute('inputmode', 'search');
  });

  it('My day lists each day with picks once and dayless picks in one group', async () => {
    setStoreState({
      sets: [
        makeSet('s1', 'Daft Punk'),
        makeSet('s2', 'Justice', { dayIndex: 1 }),
        makeSet('s3', 'Mystery', { dayIndex: undefined, startTime: '' }),
      ],
      profile: picksOf({ s1: 'must', s2: 'want-to-see', s3: 'maybe' }),
    });
    render(<PicksView />);
    await openTab('My day');
    expect(screen.getAllByTestId('my-day-list')).toHaveLength(3);
    expect(screen.getByRole('heading', { name: 'Day 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Day 2' })).toBeInTheDocument();
  });

  describe('My day filters and search', () => {
    const mixed = () =>
      setStoreState({
        sets: [
          makeSet('s1', 'Daft Punk'),
          makeSet('s2', 'Justice', { dayIndex: 1 }),
          makeSet('s3', 'Odesza', { dayIndex: 1, stageId: 'st2' }),
        ],
        profile: picksOf({ s1: 'must', s2: 'want-to-see', s3: 'maybe' }),
      });
    const openMyDay = async () => {
      mixed();
      render(<PicksView />);
      await openTab('My day');
      openFilters();
    };

    it('shows the priority chips and the search box on My day', async () => {
      await openMyDay();
      expect(screen.getByRole('group', { name: 'Filter picks' })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: 'Filter my picks' })).toBeInTheDocument();
      expect(screen.getAllByTestId('my-day-list')).toHaveLength(2);
    });

    it('keeps only the days that hold the chosen priority', async () => {
      await openMyDay();
      fireEvent.click(screen.getByRole('button', { name: /^Must/ }));
      expect(screen.getAllByTestId('my-day-list')).toHaveLength(1);
      expect(screen.getByRole('heading', { name: 'Day 1' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Day 2' })).toBeNull();
    });

    it('filters by artist or stage name and explains an empty result', async () => {
      await openMyDay();
      const box = screen.getByRole('textbox', { name: 'Filter my picks' });
      fireEvent.change(box, { target: { value: 'sahara' } });
      expect(screen.getAllByTestId('my-day-list')).toHaveLength(1);
      fireEvent.change(box, { target: { value: 'zzz' } });
      expect(screen.queryByTestId('my-day-list')).toBeNull();
      expect(screen.getByText('Nothing matches “zzz”.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
      expect(screen.getAllByTestId('my-day-list')).toHaveLength(2);
    });

    it('keeps the clash label when a filter or a search hides the other set', async () => {
      setStoreState({
        sets: [
          makeSet('s1', 'Alpha', { startTime: '20:00', endTime: '21:00' }),
          makeSet('s2', 'Bravo', { startTime: '20:30', endTime: '21:30' }),
        ],
        profile: picksOf({ s1: 'must', s2: 'maybe' }),
      });
      render(<PicksView />);
      await openTab('My day');
      openFilters();
      const list = () => screen.getByTestId('my-day-list').textContent;
      fireEvent.click(screen.getByRole('button', { name: /^Must/ }));
      expect(list()).toBe('Alpha: Clashes with Bravo (30 min)');
      fireEvent.click(screen.getByRole('button', { name: /^Must/ }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Filter my picks' }), { target: { value: 'bravo' } });
      expect(list()).toBe('Bravo: Clashes with Alpha (30 min)');
    });

    it('keeps the filters when the person switches to All picks and back', async () => {
      await openMyDay();
      fireEvent.click(screen.getByRole('button', { name: /^Must/ }));
      await openTab('All picks');
      expect(screen.getByRole('button', { name: /^Must/ })).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('Notes and Reminders search', () => {
    const withNotes = async () => {
      setStoreState({
        sets: [makeSet('s1', 'Daft Punk'), makeSet('s2', 'Justice', { dayIndex: 1 })],
        profile: { id: 'p1', userId: 'u1', picks: { s1: 'must' }, notes: { s1: 'Bring water', s2: 'Meet Sam' } },
      });
      render(<PicksView />);
      await openTab(/^Notes/);
    };

    it('searches the notes list by artist', async () => {
      await withNotes();
      expect(screen.getByTestId('plan-notes-list')).toHaveTextContent('notes:2');
      fireEvent.change(screen.getByRole('textbox', { name: 'Search notes' }), { target: { value: 'justice' } });
      expect(screen.getByTestId('plan-notes-list')).toHaveTextContent('notes:1');
    });

    it('explains a search that matches no note', async () => {
      await withNotes();
      fireEvent.change(screen.getByRole('textbox', { name: 'Search notes' }), { target: { value: 'zzz' } });
      expect(screen.queryByTestId('plan-notes-list')).toBeNull();
      expect(screen.getByText('Nothing matches “zzz”.')).toBeInTheDocument();
    });

    it('shows no search box when the list is empty', async () => {
      setStoreState({
        sets: [makeSet('s1', 'Daft Punk')],
        profile: { id: 'p1', userId: 'u1', picks: { s1: 'must' }, notes: {} },
      });
      render(<PicksView />);
      await openTab(/^Notes/);
      expect(screen.queryByRole('textbox', { name: 'Search notes' })).toBeNull();
    });
  });

  it('gives a guest with picks the My day tab', async () => {
    setStoreState({ user: null, profile: null, sets: [makeSet('s1', 'Daft Punk')] });
    useFestivalStore.setState({ guestPicks: { f1: { s1: 'must' } } } as never);
    render(<PicksView />);
    await openTab('My day');
    expect(screen.getByTestId('my-day-list')).toBeInTheDocument();
  });

  it.each([
    ['a coming festival', undefined, 'Create a free account to keep private notes, set reminders and compare crew overlap.'],
    ['a finished festival', '2026-07-01T00:00:00.000Z', 'Create a free account to keep private notes and compare crew overlap.'],
  ])('tells a guest on the Notes tab of %s that notes need an account', async (_name, archivedAt, body) => {
    setStoreState({
      festival: { id: 'f1', name: 'Bonnaroo', timeZone: 'UTC', archivedAt },
      user: null, profile: null, sets: [makeSet('s1', 'Daft Punk')],
    });
    useFestivalStore.setState({ guestPicks: { f1: { s1: 'must' } } } as never);
    render(<PicksView />);
    await openTab('Notes');
    expect(screen.getByTestId('plan-notes-list')).toHaveTextContent(body);
  });

  it('says nothing about an account to a signed-in person on the Notes tab', async () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: { id: 'p1', userId: 'u1', picks: { s1: 'must' }, notes: {} } });
    render(<PicksView />);
    await openTab('Notes');
    expect(screen.getByTestId('plan-notes-list')).not.toHaveTextContent('account');
  });

  it('shows the tab row and the Notes list for a user with only a note', async () => {
    setStoreState({
      sets: [makeSet('s1', 'Daft Punk')],
      profile: { id: 'p1', userId: 'u1', picks: {}, notes: { s1: 'Bring water' } },
    });
    render(<PicksView />);
    await openTab('Notes · 1');
    expect(screen.getByTestId('plan-notes-list')).toHaveTextContent('notes:1');
    expect(screen.queryByTestId('empty-state')).toBeNull();
  });

  it.each([
    ['notes', { notes: { s1: 'Bring water' }, reminders: { s1: 15 } }],
    ['reminders', { notes: {}, reminders: { s1: 15 } }],
  ])('opens an archived festival with no picks on its %s, and All picks stays reachable', async (kind, lists) => {
    setStoreState({
      festival: { id: 'f1', name: 'Bonnaroo', timeZone: 'UTC', archivedAt: '2026-07-01T00:00:00.000Z' },
      sets: [makeSet('s1', 'Daft Punk')],
      profile: { id: 'p1', userId: 'u1', picks: {}, ...lists },
    });
    render(<PicksView />);
    expect(screen.getByTestId('plan-notes-list')).toHaveTextContent(`${kind}:1`);
    expect(screen.queryByText('You had no picks here')).toBeNull();
    await openTab('All picks');
    expect(screen.getByText('You had no picks here')).toBeInTheDocument();
  });

  it('hides the tab row when there are no picks, notes or reminders', () => {
    render(<PicksView />);
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('renders the region with aria-label "My picks"', () => {
    render(<PicksView />);
    expect(screen.getByRole('region', { name: 'My picks' })).toBeInTheDocument();
  });

  it('hides the calendar export button when the profile has no picks', () => {
    render(<PicksView />);
    expect(screen.queryByRole('button', { name: 'Add to calendar' })).toBeNull();
  });

  it('shows the calendar button and downloads an .ics via Download once', async () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });

    // jsdom lacks URL.createObjectURL/revokeObjectURL; stub them and the anchor
    // click so the download path runs without a real navigation.
    const createObjectURL = vi.fn(() => 'blob:mock');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<PicksView />);
    fireEvent.click(screen.getByRole('button', { name: 'Share and export' }));
    // CalendarDialog is lazy and unmocked; its cold import can pass findByRole's 1s default.
    fireEvent.click(await screen.findByRole('button', { name: 'Add to calendar' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Download once' }));

    expect(buildPicksIcsExport).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(describeIcsExport).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith('Added 1 set to your calendar file.', 'success');

    clickSpy.mockRestore();
  });

  it('renders the Share picks button when the profile has picks', async () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    expect(screen.queryByRole('button', { name: 'Share picks' })).toBeNull();
    const more = screen.getByRole('button', { name: 'Share and export' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('button', { name: 'Share picks' })).toBeInTheDocument();
  });

  it('mounts no export dialog until the overflow button opens, then keeps them mounted when it closes', async () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    const panel = document.getElementById('picks-actions');
    expect(panel).toHaveAttribute('hidden');
    expect(screen.queryByRole('button', { name: 'Share picks', hidden: true })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save image', hidden: true })).toBeNull();

    const more = screen.getByRole('button', { name: 'Share and export' });
    fireEvent.click(more);
    expect(await screen.findByRole('button', { name: 'Share picks' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Save image' })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Save image' }), { key: 'Escape' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(panel).toHaveAttribute('hidden');
    expect(screen.getByRole('button', { name: 'Share picks', hidden: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save image', hidden: true })).toBeInTheDocument();
  });

  it('keeps the row open for the Escape that closes a dialog opened from it', async () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    const more = screen.getByRole('button', { name: 'Share and export' });
    fireEvent.click(more);
    fireEvent.keyDown(await screen.findByLabelText('Dialog field'), { key: 'Escape' });
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('picks-actions')).not.toHaveAttribute('hidden');
  });

  it('subscribes to the location hash only', () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    mockUseLocation.mockClear();
    render(<PicksView />);
    expect(mockUseLocation).toHaveBeenCalled();
    for (const [opts] of mockUseLocation.mock.calls) {
      expect(opts?.select?.({ hash: 'x', pathname: '/picks', search: {} })).toBe('x');
    }
  });

  it('renders the Save image button when the profile has picks', async () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    fireEvent.click(screen.getByRole('button', { name: 'Share and export' }));
    expect(await screen.findByRole('button', { name: 'Save image' })).toBeInTheDocument();
  });

  it('shows the quiet stale row over saved picks and retries the festival', () => {
    const selectFestival = vi.fn(() => Promise.resolve());
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    useFestivalDataStore.setState({ refreshFailed: true, selectFestival } as never);
    render(<PicksView />);
    expect(screen.getByText("Couldn't refresh. Showing saved data.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(selectFestival).toHaveBeenCalledWith('f1');
  });

  it.each([
    ['the plan', { s1: 'must' }, {}, null],
    ['the empty state', {}, {}, null],
    ['the notes list', { s1: 'must' }, { s1: 'Bring water' }, /^Notes/],
  ] as const)('reloads the festival from the store on a pull over %s', async (_name, picks, notes, tab) => {
    const selectFestival = vi.fn(() => Promise.resolve());
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: { ...picksOf(picks), notes } });
    useFestivalDataStore.setState({ selectFestival } as never);
    render(<PicksView />);
    if (tab) await openTab(tab);
    fireEvent.touchEnd(screen.getByTestId('refreshable-view'));
    expect(selectFestival).toHaveBeenCalledExactlyOnceWith('f1');
  });

  describe('a long plan mounts in slices', () => {
    const COUNT = 40;
    const mounted = () => screen.queryAllByTestId('plan-row').length;
    // Day 1 is a day heading, a priority heading and 9 picks, so the first 12 rows end with the Day 2 heading.
    const DAY_1 = 9;
    const longPlan = () => {
      const sets = Array.from({ length: COUNT }, (_, i) => makeSet(`s${i}`, `Artist ${i}`, { dayIndex: i < DAY_1 ? 0 : 1, startTime: '', endTime: '' }));
      setStoreState({ sets, profile: picksOf(Object.fromEntries(sets.map((s) => [s.id, 'must']))) });
    };
    afterEach(() => {
      window.location.hash = '';
    });

    it('shows the first rows at once and the rest, then the panels, in idle slices', async () => {
      longPlan();
      render(<PicksView />);
      expect(mounted()).toBeGreaterThan(0);
      expect(mounted()).toBeLessThanOrEqual(12);
      expect(screen.queryByTestId('bulk-actions')).toBeNull();
      await waitFor(() => expect(mounted()).toBe(COUNT));
      expect(screen.getByTestId('bulk-actions')).toBeInTheDocument();
      expect(screen.queryByTestId('plan-rows-space')).toBeNull();
    });

    it('never leaves a heading without a row under it', () => {
      longPlan();
      render(<PicksView />);
      expect(mounted()).toBe(DAY_1);
      expect(screen.getAllByTestId('plan-row').at(-1)!.nextElementSibling).toBe(screen.getByTestId('plan-rows-space'));
      expect(screen.queryByRole('button', { name: /^Day 2/ })).toBeNull();
    });

    it('mounts every row at once for a hash, and keeps them when the hash goes', () => {
      longPlan();
      window.location.hash = '#clashes';
      const { rerender } = render(<PicksView />);
      expect(mounted()).toBe(COUNT);
      window.location.hash = '';
      rerender(<PicksView />);
      expect(mounted()).toBe(COUNT);
    });

    it('mounts the rows up to the kept one at once on a return', async () => {
      longPlan();
      const old = document.createElement('div');
      old.innerHTML = '<div style="overflow-y: auto"><div data-place="s12"></div></div>';
      Object.defineProperty(old.firstElementChild, 'scrollHeight', { value: 9000 });
      old.firstElementChild!.scrollTop = 500;
      document.body.append(old);
      leavePage('/picks', { pathname: '/crew', hash: '' }, false);
      old.remove();
      leavePage('/crew', { pathname: '/picks', hash: '' }, true);
      render(<PicksView />);
      leavePage(undefined, { pathname: '/crew', hash: '' }, false);
      expect(screen.getByText('Artist 12')).toBeInTheDocument();
      expect(mounted()).toBeLessThan(COUNT);
      await waitFor(() => expect(mounted()).toBe(COUNT));
    });

    it('mounts every match at once for a search', () => {
      longPlan();
      render(<PicksView />);
      openFilters();
      fireEvent.change(screen.getByRole('textbox', { name: 'Filter my picks' }), { target: { value: 'artist' } });
      expect(mounted()).toBe(COUNT);
    });

    it('keeps the rows and the panels mounted when a folded day opens', async () => {
      longPlan();
      render(<PicksView />);
      await waitFor(() => expect(mounted()).toBe(COUNT));
      const panels = screen.getByTestId('bulk-actions');
      const day = () => screen.getByRole('button', { name: /^Day 2/ });
      fireEvent.click(day());
      expect(mounted()).toBe(DAY_1);
      fireEvent.click(day());
      expect(mounted()).toBe(COUNT);
      expect(screen.getByTestId('bulk-actions')).toBe(panels);
    });
  });

  it('shows no stale row when the refresh worked', () => {
    setStoreState({ sets: [makeSet('s1', 'Daft Punk')], profile: picksOf({ s1: 'must' }) });
    render(<PicksView />);
    expect(screen.queryByText("Couldn't refresh. Showing saved data.")).toBeNull();
  });
});
