import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import type { FestivalSet } from '@festie/shared/types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const festivalState: Record<string, unknown> = { activeStages: [], activeGenres: [] };
const ready = { visible: false };
const authState: { user: unknown } = { user: null };
const crewState: { crew: { id: string } | null; balance: number | null; readOnly: boolean } = { crew: null, balance: null, readOnly: false };
const wrapUpBalance = vi.fn((_crewId: string | undefined, _after: boolean, _userId: string | undefined) => ({ balance: crewState.balance, balanceLoad: 'ready' }));
const nowMs = Date.UTC(2026, 10, 7, 21, 0);
const daySets = () => (festivalState.sets as FestivalSet[]).filter((s) => s.dayIndex === festivalState.selectedDay);

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(festivalState),
  useAuthStore: (sel: (s: Record<string, unknown>) => unknown) => sel(authState),
  useCrewStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ crews: [] }),
  selectMyPicks: () => null,
  selectMyInterests: () => null,
}));
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ setDetailSet: vi.fn(), setDetailAutoSpotify: vi.fn() }),
}));
vi.mock('@festie/shared/hooks', () => ({
  useFestivalReady: () => ({ visible: ready.visible, items: [], doneCount: 0, total: 4, progressLabel: '', hide: vi.fn() }),
  useCanPick: () => true,
  useCurrentFestivalCrew: () => crewState.crew,
  useFestivalReadOnly: () => crewState.readOnly,
  useWrapUpBalance: (...args: Parameters<typeof wrapUpBalance>) => wrapUpBalance(...args),
  usePicks: () => ({ getMyPick: (id: string) => (festivalState.picks as Record<string, string> | undefined)?.[id] ?? null, getOtherPicks: () => [] }),
  useFestival: () => ({
    getStageColor: () => '#ccc',
    getStageName: () => 'Main',
    getDays: () => (festivalState.days as unknown[]) ?? [],
    getCurrentDaySets: () => daySets(),
    // The day's sets pass through, unless a test turns on `hideAll` to stand in for My picks, a stage or genre filter.
    // `hideId` hides one set.
    getFilteredSets: () => (festivalState.hideAll ? [] : daySets().filter((s) => s.id !== festivalState.hideId)),
  }),
}));
vi.mock('../hooks/useSetStatus', () => ({ useNow: () => nowMs }));
vi.mock('@festie/shared/hooks/useViewAs', () => ({ useViewAs: () => ({ target: null }), useViewAsTarget: () => null }));
// The announced lineup reads the viewer's marks from the real store, which this file's store mocks replace.
vi.mock('@festie/shared/hooks/useInterest', () => ({
  useInterest: () => ({ mark: undefined, marked: false, toggle: () => Promise.resolve() }),
  useInterestedRows: () => [],
}));
vi.mock('../components/ui/Avatar', () => ({ default: () => null }));
vi.mock('../components/features/SetCard', () => ({
  default: ({ set, clashLabel, dayTba }: { set: { id: string }; clashLabel?: string; dayTba?: boolean }) => (
    <div data-testid="set-card" data-id={set.id} data-day-tba={dayTba || undefined}>{clashLabel}</div>
  ),
}));
vi.mock('../components/features/PhaseHomeActions', () => ({
  default: ({ actions, trailing }: { actions: { key: string }[]; trailing?: React.ReactNode }) => (
    <div data-testid="band" data-actions={actions.map((a) => a.key).join(' ')}>{trailing}</div>
  ),
}));
// The strip is not memoised, so it renders exactly when the page around the cards does.
const page = vi.hoisted(() => ({ renders: 0 }));
vi.mock('../components/features/NowNextStrip', () => ({
  default: function NowNextStripMock() {
    page.renders += 1;
    return <div data-testid="now-strip" />;
  },
}));
vi.mock('../components/features/OtherDayMatches', () => ({ default: () => null }));
vi.mock('../hooks/useOfflineDownload', () => ({ useOfflineDownload: () => ({ mapStatus: null }) }));
vi.mock('../components/features/OfflineStatusChip', () => ({ default: ({ className }: { className?: string }) => <div data-testid="offline-chip" className={className} /> }));
vi.mock('../components/features/ScheduleEmptyState', () => ({ default: () => <div data-testid="empty-state" /> }));
vi.mock('../components/features/SetTimesBanner', () => ({ default: () => <div data-testid="set-times-banner" /> }));
vi.mock('../components/features/DiscoverRow', () => ({ default: () => null }));
vi.mock('../components/features/FestivalReadyCard', () => ({ default: () => <div data-testid="ready-card" /> }));
vi.mock('../components/ui/skeletons/CardsSkeleton', () => ({ default: () => <div data-testid="cards-skeleton" /> }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import CardsView, { resetLineupEntrance } from './cards';
import { leavePage } from '../hooks/useScrollReset';

beforeEach(() => resetLineupEntrance());

const mkSet = (id: string, start: string, end: string): FestivalSet =>
  makeFestivalSet({ id, dayIndex: 0, startTime: start, endTime: end, stageId: 's1', artist: id });

describe('CardsView order and earlier row', () => {
  beforeEach(() => {
    Object.assign(festivalState, {
      currentProfile: null,
      currentFestival: { id: 'f1', timeZone: 'UTC', startDate: '2026-11-07', endDate: '2026-11-08' },
      days: [{ index: 0, date: '2026-11-07', label: 'Day 1' }],
      sets: [
        mkSet('late', '22:00', '23:00'),
        mkSet('early', '14:00', '15:00'),
        mkSet('mid', '18:00', '19:00'),
        mkSet('now', '20:30', '21:30'),
      ],
      selectedDay: 0,
      stages: [],
      searchQuery: '',
      isLoading: false,
      festivals: [],
      error: null,
      loadFestivals: vi.fn(),
      selectFestival: vi.fn(),
      setSelectedDay: vi.fn(),
      setActiveStages: vi.fn(),
      setOnlyMine: vi.fn(),
    });
  });

  const ids = () => screen.getAllByTestId('set-card').map((e) => e.getAttribute('data-id'));

  it('shows the load error and a retry, not the skeleton, when the festival list failed', () => {
    Object.assign(festivalState, { currentFestival: null, error: 'Network down' });
    render(<CardsView />);
    expect(screen.getByText("Couldn't load festivals")).toBeInTheDocument();
    expect(screen.getByText('Network down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByTestId('cards-skeleton')).not.toBeInTheDocument();
  });

  it('puts the offline chip in the shortcut band row when the band shows, so the lineup starts sooner', () => {
    authState.user = { id: 'u1' };
    render(<CardsView />);
    authState.user = null;
    const band = screen.getByTestId('band');
    expect(band).toContainElement(screen.getByTestId('offline-chip'));
    expect(screen.getAllByTestId('offline-chip')).toHaveLength(1);
  });

  it('keeps the offline chip on its own line when the band is replaced by the checklist', () => {
    authState.user = { id: 'u1' };
    ready.visible = true;
    render(<CardsView />);
    ready.visible = false;
    authState.user = null;
    expect(screen.queryByTestId('band')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('offline-chip')).toHaveLength(1);
  });

  it('puts the Now strip in one row with the shortcuts, above the lineup', () => {
    authState.user = { id: 'u1' };
    render(<CardsView />);
    authState.user = null;
    const row = screen.getByTestId('now-strip').parentElement!;
    expect(row).toContainElement(screen.getByTestId('band'));
    // A guest or a user with no picks and no shortcuts must get no gap.
    expect(row.className).toContain('empty:hidden');
    expect(row).not.toContainElement(screen.getByRole('region', { name: 'Card view' }));
  });

  it('keeps the checklist under the Now strip row, not inside it', () => {
    ready.visible = true;
    render(<CardsView />);
    ready.visible = false;
    expect(screen.getByTestId('now-strip').parentElement).not.toContainElement(screen.getByTestId('ready-card'));
  });

  it('folds ended sets into one collapsed row and keeps time order', () => {
    render(<CardsView />);
    expect(screen.getByRole('button', { name: 'Earlier today (2), show sets that ended earlier' })).toHaveTextContent(
      'Earlier today (2)',
    );
    expect(ids()).toEqual(['now', 'late']);
  });

  it('expands and collapses the earlier sets', async () => {
    render(<CardsView />);
    await userEvent.click(screen.getByRole('button', { name: /Earlier today \(2\), show/ }));
    // One label with its count in both states; aria-expanded and the chevron carry the direction.
    const toggle = screen.getByRole('button', { name: 'Earlier today (2)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(ids()).toEqual(['early', 'mid', 'now', 'late']);
    await userEvent.click(toggle);
    expect(ids()).toEqual(['now', 'late']);
  });

  it('keeps the clash badge of a set when a filter hides the set it clashes with', () => {
    Object.assign(festivalState, {
      sets: [mkSet('a', '21:30', '22:30'), mkSet('b', '22:00', '23:00')],
      picks: { a: 'must', b: 'must' },
      hideId: 'b',
    });
    render(<CardsView />);
    Object.assign(festivalState, { picks: undefined, hideId: undefined });
    expect(ids()).toEqual(['a']);
    expect(screen.getByText('Clashes with b (30 min)')).toBeInTheDocument();
  });

  it('names each group section by its heading', () => {
    render(<CardsView />);
    const region = screen.getByRole('region', { name: 'Card view' });
    const sections = region.querySelectorAll('section');
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      const id = section.getAttribute('aria-labelledby')!;
      expect(section.querySelector(`h2[id="${id}"]`)).not.toBeNull();
    }
  });

  it('flows time groups down balanced columns from md up, and stage groups as side-by-side columns', () => {
    const { unmount } = render(<CardsView />);
    const region = screen.getByRole('region', { name: 'Card view' });
    expect(region.className).toContain('md:[column-width:300px]');
    expect(region.classList.contains('grid')).toBe(false);
    unmount();
    festivalState.scheduleGroupBy = 'stage';
    render(<CardsView />);
    const stageRegion = screen.getByRole('region', { name: 'Card view' });
    expect(stageRegion.classList.contains('grid')).toBe(true);
    expect(stageRegion.className).not.toContain('column-width');
    delete festivalState.scheduleGroupBy;
  });

  it('lays stage groups on explicit columns and lets cards stack at their own height, with no min-height tail', () => {
    festivalState.scheduleGroupBy = 'stage';
    render(<CardsView />);
    const region = screen.getByRole('region', { name: 'Card view' });
    expect(region.className).toContain('md:[grid-template-columns:repeat(var(--cols-md),minmax(0,1fr))]');
    expect(region.className).toContain('lg:[grid-template-columns:repeat(var(--cols-lg),minmax(0,1fr))]');
    expect(region.className).toContain('xl:[grid-template-columns:repeat(var(--cols-xl),minmax(0,1fr))]');
    // The fixture has one stage, so one column at every width.
    expect(region.style.getPropertyValue('--cols-md')).toBe('1');
    // Each stage section lays its cards on rows shared with its neighbours, so card tops line up across columns.
    const section = region.querySelector('section')!;
    expect(section.className).toContain('md:[grid-template-rows:subgrid]');
    expect(section.className).toContain('xl:[grid-row:span_var(--span-xl)]');
    expect(section.style.getPropertyValue('--span-xl')).toBe(String(1 + region.querySelectorAll('section > div').length));
    const wrapper = screen.getAllByTestId('set-card')[0]!.parentElement!;
    expect(wrapper.className).not.toContain('min-h');
    delete festivalState.scheduleGroupBy;
  });

  it('shows ended sets, with no fold row, when nothing is left today', () => {
    festivalState.sets = [mkSet('early', '14:00', '15:00'), mkSet('mid', '18:00', '19:00')];
    render(<CardsView />);
    expect(screen.queryByText(/Earlier today/)).not.toBeInTheDocument();
    expect(ids()).toEqual(['early', 'mid']);
  });

  it('does not fold a search behind the earlier row', () => {
    festivalState.searchQuery = 'early';
    render(<CardsView />);
    expect(screen.queryByText(/Earlier today/)).not.toBeInTheDocument();
    expect(ids()).toEqual(['early', 'mid', 'now', 'late']);
  });

  it.each([
    ['', false],
    ['early', true],
  ])('while the search is "%s", folds the rows above the list on a phone: %s', (query, folded) => {
    festivalState.searchQuery = query;
    authState.user = { id: 'u1' };
    ready.visible = true;
    render(<CardsView />);
    ready.visible = false;
    authState.user = null;
    for (const el of [
      screen.getByTestId('now-strip').parentElement!,
      screen.getByTestId('ready-card').parentElement!,
      screen.getByTestId('set-times-banner').parentElement!,
      screen.getByTestId('offline-chip'),
    ]) {
      expect(el.classList.contains('max-md:hidden')).toBe(folded);
    }
  });

  it('shows no earlier row before the festival starts', () => {
    festivalState.days = [{ index: 0, date: '2026-11-20', label: 'Day 1' }];
    render(<CardsView />);
    expect(screen.queryByText(/Earlier today/)).not.toBeInTheDocument();
    expect(ids()).toEqual(['early', 'mid', 'now', 'late']);
  });
});

describe('CardsView announced lineup', () => {
  const entry = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
    id,
    artists: [{ name }],
    displayName: null,
    tier: null,
    dayDate: null,
    status: 'announced',
    announcedAt: '2026-10-01',
    linkedSetIds: [],
    ...extra,
  });
  const setLineup = (lineup: unknown[]) => {
    (festivalState.currentFestival as { lineup: unknown[] }).lineup = lineup;
  };

  beforeEach(() => {
    Object.assign(festivalState, {
      currentProfile: null,
      currentFestival: {
        id: 'f1',
        timeZone: 'UTC',
        startDate: '2026-11-20',
        endDate: '2026-11-21',
        lineup: [entry('1', 'Announced Act'), entry('2', 'Second Act')],
      },
      days: [
        { index: 0, date: '2026-11-20', label: 'Fri' },
        { index: 1, date: '2026-11-21', label: 'Sat' },
      ],
      sets: [],
      selectedDay: 0,
      stages: [],
      searchQuery: '',
      hideAll: false,
      isLoading: false,
      error: null,
    });
  });

  const cardIds = () => screen.queryAllByTestId('set-card').map((card) => card.getAttribute('data-id'));

  it('shows every announced act as a set card instead of "No sets for this day" when the festival has no sets', () => {
    render(<CardsView />);
    expect(cardIds()).toEqual(['lineup:1', 'lineup:2']);
    expect(screen.getByRole('heading', { name: 'Time TBA' })).toBeInTheDocument();
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
  });

  it('marks only the acts with no announced day, and none when the festival has a single day', () => {
    const dayTbaIds = () => screen.getAllByTestId('set-card').filter((c) => c.hasAttribute('data-day-tba')).map((c) => c.getAttribute('data-id'));
    setLineup([entry('1', 'Friday Act', { dayDate: '2026-11-20' }), entry('2', 'Some Day Act')]);
    const { unmount } = render(<CardsView />);
    expect(cardIds()).toEqual(['lineup:1', 'lineup:2']);
    expect(dayTbaIds()).toEqual(['lineup:2']);
    unmount();
    festivalState.days = [{ index: 0, date: '2026-11-20', label: 'Fri' }];
    render(<CardsView />);
    expect(dayTbaIds()).toEqual([]);
  });

  it('keeps a small group whole but lets a big all-TBA lineup flow across the columns, never splitting a card', async () => {
    const section = () => screen.getByRole('region', { name: 'Card view' }).querySelector('section')!;
    const { unmount } = render(<CardsView />);
    expect(section().className).toContain('md:break-inside-avoid');
    unmount();
    setLineup(Array.from({ length: 30 }, (_, i) => entry(String(i), `Act ${i}`)));
    render(<CardsView />);
    await waitFor(() => expect(cardIds()).toHaveLength(30));
    expect(section().className).not.toContain('md:break-inside-avoid');
    for (const card of screen.getAllByTestId('set-card')) expect(card.parentElement!.className).toContain('md:break-inside-avoid');
  });

  it('lays a big group on a full-width grid only when it is the only group, so mixed groups keep the column flow', async () => {
    const sections = () => [...screen.getByRole('region', { name: 'Card view' }).querySelectorAll('section')];
    setLineup(Array.from({ length: 7 }, (_, i) => entry(String(i), `Act ${i}`)));
    const { unmount } = render(<CardsView />);
    await waitFor(() => expect(cardIds()).toHaveLength(7));
    expect(sections().map((s) => s.className.includes('md:[column-span:all]'))).toEqual([true]);
    unmount();
    festivalState.sets = [mkSet('timed', '18:00', '19:00')];
    render(<CardsView />);
    await waitFor(() => expect(cardIds()).toHaveLength(8));
    expect(sections()).toHaveLength(2);
    for (const section of sections()) expect(section.className).not.toContain('column-span:all');
  });

  it('names a stage in the unscheduled group only when the festival has stages', () => {
    festivalState.stages = [{ id: 's1', name: 'Main' }];
    render(<CardsView />);
    expect(screen.getByRole('heading', { name: 'Stage and time TBA' })).toBeInTheDocument();
    festivalState.stages = [];
  });

  it('shows a load error with a retry, not "not out yet", when the lineup fetch failed', async () => {
    const selectFestival = vi.fn().mockResolvedValue(undefined);
    Object.assign(festivalState, { currentFestival: { id: 'f1', timeZone: 'UTC', lineup: [] }, error: 'Network down', selectFestival });
    render(<CardsView />);
    expect(screen.getByText('Network down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(selectFestival).toHaveBeenCalledWith('f1');
  });

  it('shows a day with no sets the cards for that day, and keeps the empty state when it has none', () => {
    festivalState.sets = [{ ...mkSet('s1', '20:00', '21:00'), artist: 'Announced Act' }];
    festivalState.selectedDay = 1;
    setLineup([entry('1', 'Announced Act'), entry('2', 'Saturday Act', { dayDate: '2026-11-21' })]);
    const { unmount } = render(<CardsView />);
    expect(cardIds()).toEqual(['lineup:2']);
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
    unmount();

    // Every act is on the timetable and day 2 has no sets: nothing to list, so the plain empty state stays.
    setLineup([entry('1', 'Announced Act')]);
    render(<CardsView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
  });

  it('lists an act with no set after the day\'s set cards, in the same grid', () => {
    festivalState.sets = [mkSet('s1', '20:00', '21:00')];
    render(<CardsView />);
    expect(cardIds()).toEqual(['s1', 'lineup:1', 'lineup:2']);
  });

  it('keeps the empty state when a filter emptied a day that has sets', () => {
    festivalState.sets = [mkSet('s1', '20:00', '21:00')];
    festivalState.hideAll = true;
    festivalState.activeGenres = ['house'];
    render(<CardsView />);
    festivalState.hideAll = false;
    festivalState.activeGenres = [];
    // A genre filter hides acts with no set too, so the filter's empty state stays.
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    // The hook that lets the page scroll with the open Filters panel while no .card-grid renders (pages.css).
    expect(screen.getByTestId('empty-state').closest('.cards-page')).not.toBeNull();
  });

  it.each([
    ['stage', { activeStages: ['s1'] }],
    ['genre', { activeGenres: ['house'] }],
  ])('an active %s filter empties a list with no sets, because the page still shows it as on', (_name, filter) => {
    Object.assign(festivalState, { stages: [{ id: 's1', name: 'Main' }, { id: 's2', name: 'Forest' }] }, filter);
    render(<CardsView />);
    Object.assign(festivalState, { stages: [], activeStages: [], activeGenres: [] });
    expect(cardIds()).toEqual([]);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
  });

  it('shows the announced acts that match a search as cards with the set results', () => {
    festivalState.sets = [mkSet('s1', '20:00', '21:00')];
    festivalState.searchQuery = 'second';
    render(<CardsView />);
    expect(cardIds()).toEqual(['s1', 'lineup:2']);
  });

  it('keeps the empty state for a festival with no announced acts', () => {
    setLineup([]);
    render(<CardsView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    expect(screen.queryByText(/acts announced/)).not.toBeInTheDocument();
  });
});

describe('CardsView sets with no times', () => {
  beforeEach(() => {
    Object.assign(festivalState, {
      currentProfile: null,
      currentFestival: {
        id: 'f1',
        timeZone: 'UTC',
        startDate: '2026-12-05',
        endDate: '2026-12-06',
        publishedAt: '2026-11-10T00:00:00.000Z',
        lineup: [],
      },
      days: [{ index: 0, date: '2026-12-05', label: 'Fri' }],
      sets: [mkSet('a', '', ''), mkSet('b', '', '')],
      selectedDay: 0,
      stages: [],
      searchQuery: '',
      hideAll: false,
      isLoading: false,
      error: null,
    });
  });

  it('shows a card, with its pick row, for every set while no set has a time', () => {
    render(<CardsView />);
    expect(screen.getAllByTestId('set-card')).toHaveLength(2);
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
  });
});

describe('CardsView settle-up shortcut after the festival', () => {
  beforeEach(() => {
    wrapUpBalance.mockClear();
    authState.user = { id: 'u1' };
    Object.assign(crewState, { crew: { id: 'c1' }, balance: -24, readOnly: false });
    Object.assign(festivalState, {
      currentProfile: null,
      // Long past on any clock: the route reads the phase from the real time.
      currentFestival: { id: 'f1', timeZone: 'UTC', startDate: '2020-11-07', endDate: '2020-11-08' },
      days: [{ index: 0, date: '2020-11-07', label: 'Day 1' }],
      sets: [mkSet('a', '20:30', '21:30')],
      selectedDay: 0,
      stages: [],
      searchQuery: '',
      hideAll: false,
      isLoading: false,
      error: null,
    });
  });
  afterEach(() => {
    authState.user = null;
    Object.assign(crewState, { crew: null, balance: null, readOnly: false });
  });

  const actions = () => screen.getByTestId('band').getAttribute('data-actions');

  it('shows it while money is owed in the crew of this festival', () => {
    render(<CardsView />);
    expect(wrapUpBalance).toHaveBeenLastCalledWith('c1', true, 'u1');
    expect(actions()).toBe('wrap settle');
  });

  it('hides it when all is settled', () => {
    crewState.balance = 0;
    render(<CardsView />);
    expect(actions()).toBe('wrap');
  });

  it('asks for no balance in an archived festival, where nothing can be settled', () => {
    crewState.readOnly = true;
    render(<CardsView />);
    expect(wrapUpBalance).toHaveBeenLastCalledWith(undefined, true, 'u1');
  });
});

describe('CardsView stale row', () => {
  beforeEach(() => {
    Object.assign(festivalState, {
      currentProfile: null,
      currentFestival: { id: 'f1', timeZone: 'UTC', startDate: '2026-11-07', endDate: '2026-11-08' },
      days: [{ index: 0, date: '2026-11-07', label: 'Day 1' }],
      sets: [mkSet('now', '20:30', '21:30')],
      selectedDay: 0,
      stages: [],
      searchQuery: '',
      hideAll: false,
      isLoading: false,
      error: null,
      selectFestival: vi.fn(() => Promise.resolve()),
    });
  });

  it("shows \"Couldn't refresh. Showing saved data.\" over cached sets and retries the festival", async () => {
    festivalState.refreshFailed = true;
    render(<CardsView />);
    expect(screen.getByText("Couldn't refresh. Showing saved data.")).toBeInTheDocument();
    expect(screen.getAllByTestId('set-card')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(festivalState.selectFestival).toHaveBeenCalledWith('f1');
  });

  it('shows no stale row when the refresh worked', () => {
    festivalState.refreshFailed = false;
    render(<CardsView />);
    expect(screen.queryByText("Couldn't refresh. Showing saved data.")).toBeNull();
  });
});

describe('CardsView progressive mount', () => {
  const COUNT = 60;
  // All in the future of `nowMs`, in time order, so the DOM order is the list order.
  const lineup = (count: number) =>
    Array.from({ length: count }, (_, i) => mkSet(`s${String(i).padStart(2, '0')}`, `${String(22 + Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`, '23:59'));
  beforeEach(() => {
    window.location.hash = '';
    Object.assign(festivalState, {
      currentProfile: null,
      currentFestival: { id: 'f1', timeZone: 'UTC', startDate: '2026-11-07', endDate: '2026-11-08' },
      days: [{ index: 0, date: '2026-11-07', label: 'Day 1' }],
      sets: lineup(COUNT),
      selectedDay: 0,
      stages: [],
      searchQuery: '',
      hideAll: false,
      isLoading: false,
      error: null,
      selectFestival: vi.fn(() => Promise.resolve()),
    });
  });

  afterEach(() => {
    window.location.hash = '';
  });

  const mounted = () => screen.queryAllByTestId('set-card').map((card) => card.getAttribute('data-id'));
  const expected = () => Array.from({ length: COUNT }, (_, i) => `s${String(i).padStart(2, '0')}`);

  it('mounts the first 12 cards at once and the rest in idle slices, in list order', async () => {
    render(<CardsView />);
    expect(mounted()).toEqual(expected().slice(0, 12));
    await waitFor(() => expect(mounted()).toHaveLength(COUNT));
    expect(mounted()).toEqual(expected());
  });

  it('mounts a list of 24 cards or fewer on the first commit, with no idle slices', () => {
    festivalState.sets = lineup(24);
    render(<CardsView />);
    expect(mounted()).toHaveLength(24);
  });

  it('slices a list of 25 cards', () => {
    festivalState.sets = lineup(25);
    render(<CardsView />);
    expect(mounted()).toHaveLength(12);
  });

  it('renders the page around the cards no more often for a big day than for a small one', async () => {
    const pageRenders = async (count: number) => {
      page.renders = 0;
      festivalState.sets = lineup(count);
      const view = render(<CardsView />);
      await waitFor(() => expect(mounted()).toHaveLength(count));
      view.unmount();
      return page.renders;
    };
    // The first mount of a visit also plays the entrance, which is not what this compares.
    await pageRenders(1);
    expect(await pageRenders(COUNT)).toBe(await pageRenders(24));
  });

  it('keeps every card mounted when a filter empties the list and is cleared', async () => {
    const { rerender } = render(<CardsView />);
    await waitFor(() => expect(mounted()).toHaveLength(COUNT));
    festivalState.hideAll = true;
    rerender(<CardsView />);
    expect(mounted()).toEqual([]);
    festivalState.hideAll = false;
    rerender(<CardsView />);
    expect(mounted()).toHaveLength(COUNT);
  });

  describe('on a return', () => {
    // The lineup was left with `id` in view, and Back brings it again.
    const comeBackTo = (id: string) => {
      const old = document.createElement('div');
      old.innerHTML = `<div style="overflow-y: auto"><div data-place="${id}"></div></div>`;
      const scroller = old.firstElementChild!;
      Object.defineProperty(scroller, 'scrollHeight', { value: 9000 });
      scroller.scrollTop = 500;
      document.body.append(old);
      leavePage('/cards', { pathname: '/picks', hash: '' }, false);
      old.remove();
      leavePage('/picks', { pathname: '/cards', hash: '' }, true);
    };
    afterEach(() => {
      delete festivalState.scheduleGroupBy;
      leavePage(undefined, { pathname: '/picks', hash: '' }, false);
    });

    it('mounts the cards up to the kept one and one slice more at once, and the rest in idle slices', async () => {
      comeBackTo('s30');
      render(<CardsView />);
      expect(mounted()).toEqual(expected().slice(0, 42));
      await waitFor(() => expect(mounted()).toEqual(expected()));
    });

    it('starts another list with the usual slice', () => {
      comeBackTo('s30');
      const { rerender } = render(<CardsView />);
      festivalState.scheduleGroupBy = 'az';
      rerender(<CardsView />);
      expect(mounted()).toHaveLength(12);
    });

    it('mounts the usual slice when the kept card is gone', () => {
      comeBackTo('gone');
      render(<CardsView />);
      expect(mounted()).toHaveLength(12);
    });
  });

  it('mounts every card at once for a URL hash, which is a deep link to an element on the page', () => {
    window.location.hash = '#cards-group-0';
    render(<CardsView />);
    expect(mounted()).toEqual(expected());
  });

  describe('at min-width 768', () => {
    afterEach(() => {
      delete festivalState.scheduleGroupBy;
      vi.mocked(window.matchMedia).mockImplementation(
        (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList,
      );
    });
    const wide = () =>
      vi.mocked(window.matchMedia).mockImplementation(
        (query: string) => ({ matches: query === '(min-width: 768px)', media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList,
      );

    it('mounts every time-grouped card on the first commit, so balanced columns never re-flow', () => {
      wide();
      render(<CardsView />);
      expect(mounted()).toEqual(expected());
    });

    it('mounts every A-Z grouped card on the first commit', () => {
      wide();
      festivalState.scheduleGroupBy = 'az';
      render(<CardsView />);
      expect(mounted()).toHaveLength(COUNT);
    });

    it('still mounts stage columns in slices', () => {
      wide();
      festivalState.scheduleGroupBy = 'stage';
      render(<CardsView />);
      expect(mounted().length).toBeLessThanOrEqual(12);
    });
  });

  it('animates only the first eight cards, where the stagger delay stops', async () => {
    render(<CardsView />);
    await waitFor(() => expect(mounted()).toHaveLength(COUNT));
    // jsdom drops the `animation` shorthand when it holds var(); the stagger delay is the field it keeps.
    const animated = screen.getAllByTestId('set-card').map((card) => card.parentElement!.style.animationDelay !== '');
    expect(animated.filter(Boolean)).toHaveLength(8);
    expect(animated.slice(0, 8).every(Boolean)).toBe(true);
  });
});

describe('CardsView list motion', () => {
  beforeEach(() => {
    Object.assign(festivalState, {
      currentFestival: { id: 'f1', timeZone: 'UTC', startDate: '2026-11-07', endDate: '2026-11-08' },
      days: [
        { index: 0, date: '2026-11-07', label: 'Day 1' },
        { index: 1, date: '2026-11-08', label: 'Day 2' },
      ],
      sets: [mkSet('a', '22:00', '23:00'), mkSet('b', '22:30', '23:30'), { ...mkSet('c', '22:00', '23:00'), dayIndex: 1 }],
      selectedDay: 0,
      stages: [],
      searchQuery: '',
      hideId: undefined,
      isLoading: false,
      error: null,
    });
  });
  afterEach(() => {
    delete festivalState.scheduleGroupBy;
    Object.assign(festivalState, { selectedDay: 0, hideId: undefined });
  });

  const grid = () => screen.getByRole('region', { name: 'Card view' });
  const delays = () => screen.getAllByTestId('set-card').map((card) => card.parentElement!.style.animationDelay);

  it('turns the block motion off for reduced motion, where the shortened animation still paints a transparent frame', () => {
    render(<CardsView />);
    expect(grid()).toHaveClass('motion-reduce:!animate-none');
  });

  it('gives a card no motion of its own for its crew row, which would replay with every new list', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/pages.css'), 'utf8');
    expect(css).not.toContain('card-crew-in');
  });

  it('enters the first list card by card, with no motion on the block', () => {
    render(<CardsView />);
    expect(delays()).toEqual(['0ms', '30ms']);
    expect(grid().className).not.toMatch(/day-enter|page-fade-in/);
  });

  it('moves the whole list once from the side of the new day, with no card entrance', () => {
    const { rerender } = render(<CardsView />);
    const first = grid();
    festivalState.selectedDay = 1;
    rerender(<CardsView />);
    expect(grid()).not.toBe(first);
    expect(grid()).toHaveClass('day-enter-next');
    expect(delays()).toEqual(['']);
    festivalState.selectedDay = 0;
    rerender(<CardsView />);
    expect(grid()).toHaveClass('day-enter-prev');
    expect(grid()).not.toHaveClass('day-enter-next');
    expect(delays()).toEqual(['', '']);
  });

  it('fades the list in after a change of grouping', () => {
    const { rerender } = render(<CardsView />);
    festivalState.scheduleGroupBy = 'az';
    rerender(<CardsView />);
    expect(grid()).toHaveClass('page-fade-in');
    expect(delays()).toEqual(['', '']);
  });

  it('keeps the list in place for a filter, and does not replay the entrance of a card it brings back', () => {
    const { rerender } = render(<CardsView />);
    const first = grid();
    festivalState.hideId = 'b';
    rerender(<CardsView />);
    festivalState.hideId = undefined;
    rerender(<CardsView />);
    expect(grid()).toBe(first);
    expect(delays()).toEqual(['0ms', '']);
  });

  it('does not slide the list again when a search empties it and is cleared', () => {
    const { rerender } = render(<CardsView />);
    festivalState.selectedDay = 1;
    rerender(<CardsView />);
    festivalState.hideId = 'c';
    rerender(<CardsView />);
    festivalState.hideId = undefined;
    rerender(<CardsView />);
    expect(grid().className).not.toMatch(/day-enter|page-fade-in/);
  });

  it('plays no entrance on a return to the Lineup', () => {
    render(<CardsView />).unmount();
    render(<CardsView />);
    expect(delays()).toEqual(['', '']);
    expect(grid().className).not.toMatch(/day-enter|page-fade-in/);
  });
});
