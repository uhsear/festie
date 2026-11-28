import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import type { FestivalSet } from '@festie/shared/types';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const festivalState: Record<string, unknown> = {};
const ready = { visible: false };
const authState: { user: unknown } = { user: null };
const nowMs = Date.UTC(2026, 10, 7, 21, 0);

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(festivalState),
  useAuthStore: (sel: (s: Record<string, unknown>) => unknown) => sel(authState),
  useCrewStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ crews: [] }),
  selectMyPicks: () => null,
}));
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ setDetailSet: vi.fn(), setDetailAutoSpotify: vi.fn() }),
}));
vi.mock('@festie/shared/hooks', () => ({
  useFestivalReady: () => ({ visible: ready.visible, items: [], doneCount: 0, total: 4, progressLabel: '', hide: vi.fn() }),
  useCanPick: () => true,
  usePicks: () => ({ getMyPick: () => null, getOtherPicks: () => [] }),
  useFestival: () => ({
    getStageColor: () => '#ccc',
    getStageName: () => 'Main',
    getDays: () => (festivalState.days as unknown[]) ?? [],
    // The day's sets pass through, unless a test turns on `hideAll` to stand in for My picks, a stage or genre filter.
    getFilteredSets: () =>
      festivalState.hideAll
        ? []
        : (festivalState.sets as { dayIndex: number }[]).filter((s) => s.dayIndex === festivalState.selectedDay),
  }),
}));
vi.mock('../hooks/useSetStatus', () => ({ useNow: () => nowMs }));
// The announced lineup reads the viewer's marks from the real store, which this file's store mocks replace.
vi.mock('@festie/shared/hooks/useInterest', () => ({
  useInterest: () => ({ mark: undefined, marked: false, toggle: () => Promise.resolve() }),
  useInterestedRows: () => [],
}));
vi.mock('../components/ui/Avatar', () => ({ default: () => null }));
vi.mock('../components/features/SetCard', () => ({
  default: ({ set }: { set: { id: string } }) => <div data-testid="set-card" data-id={set.id} />,
}));
vi.mock('../components/features/PhaseHomeActions', () => ({
  default: ({ trailing }: { trailing?: React.ReactNode }) => <div data-testid="band">{trailing}</div>,
}));
vi.mock('../components/features/OtherDayMatches', () => ({ default: () => null }));
vi.mock('../hooks/useOfflineDownload', () => ({ useOfflineDownload: () => ({ mapStatus: null }) }));
vi.mock('../components/features/OfflineStatusChip', () => ({ default: () => <div data-testid="offline-chip" /> }));
vi.mock('../components/features/ScheduleEmptyState', () => ({ default: () => <div data-testid="empty-state" /> }));
vi.mock('../components/features/SetTimesBanner', () => ({ default: () => null }));
vi.mock('../components/features/DiscoverRow', () => ({ default: () => null }));
vi.mock('../components/features/FestivalReadyCard', () => ({ default: () => <div data-testid="ready-card" /> }));
vi.mock('../components/features/LineupFlyer', () => ({ default: () => <div data-testid="lineup-flyer" /> }));
vi.mock('../components/ui/skeletons/CardsSkeleton', () => ({ default: () => <div data-testid="cards-skeleton" /> }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import CardsView from './cards';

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

  it('shows the lineup instead of "No sets for this day" when the festival has no sets', () => {
    render(<CardsView />);
    expect(screen.getByText('2 acts announced · Set times TBA')).toBeInTheDocument();
    expect(screen.getByText('Announced Act')).toBeInTheDocument();
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
  });

  it('shows a day with no sets the acts for that day, and keeps the empty state when it has none', () => {
    festivalState.sets = [{ ...mkSet('s1', '20:00', '21:00'), artist: 'Announced Act' }];
    festivalState.selectedDay = 1;
    setLineup([entry('1', 'Announced Act'), entry('2', 'Saturday Act', { dayDate: '2026-11-21' })]);
    const { unmount } = render(<CardsView />);
    expect(screen.getByText('Saturday Act')).toBeInTheDocument();
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
    unmount();

    // Every act is on the timetable and day 2 has no sets: nothing to list, so the plain empty state stays.
    setLineup([entry('1', 'Announced Act')]);
    render(<CardsView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
  });

  it('keeps the empty state when a filter emptied a day that has sets', () => {
    festivalState.sets = [mkSet('s1', '20:00', '21:00')];
    festivalState.hideAll = true;
    render(<CardsView />);
    festivalState.hideAll = false;
    // The lineup block stays above, as on any day; it must not take the filter's empty state with it.
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
  });

  it('lists the announced acts that match a search under the set results', () => {
    festivalState.sets = [mkSet('s1', '20:00', '21:00')];
    festivalState.searchQuery = 'second';
    const { container } = render(<CardsView />);
    expect(screen.getByRole('heading', { name: 'Announced acts' })).toBeInTheDocument();
    expect(screen.getByText('Second Act')).toBeInTheDocument();
    expect(screen.queryByText('Announced Act')).not.toBeInTheDocument();
    const grid = container.querySelector('[aria-label="Card view"]');
    const heading = screen.getByRole('heading', { name: 'Announced acts' });
    expect(grid && grid.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the empty state for a festival with no announced acts', () => {
    setLineup([]);
    render(<CardsView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    expect(screen.queryByText(/acts announced/)).not.toBeInTheDocument();
  });
});

describe('CardsView lineup flyer', () => {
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

  it('shows the flyer and no set cards, so no pick controls, while no set has a time', () => {
    render(<CardsView />);
    expect(screen.getByTestId('lineup-flyer')).toBeInTheDocument();
    expect(screen.queryAllByTestId('set-card')).toHaveLength(0);
  });

  it('puts the flyer, which says times are not out, above the checklist', () => {
    ready.visible = true;
    render(<CardsView />);
    ready.visible = false;
    const flyer = screen.getByTestId('lineup-flyer');
    expect(flyer.compareDocumentPosition(screen.getByTestId('ready-card')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('brings the cards back, and drops the flyer, once one set has a time', () => {
    festivalState.sets = [mkSet('a', '', ''), mkSet('b', '20:00', '21:00')];
    render(<CardsView />);
    expect(screen.queryByTestId('lineup-flyer')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('set-card').length).toBeGreaterThan(0);
  });
});
