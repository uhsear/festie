import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ConflictGroup } from '@festie/shared/utils';
import type { FestivalSet, Priority } from '@festie/shared/types';

// Mock dependencies
const storeState: Record<string, unknown> = {};

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)),
  useAuthStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)),
}));

vi.mock('../components/features/ScheduleImageDialog', () => ({ default: () => null }));

vi.mock('../hooks/useUndoNotifier', () => ({
  useUndoNotifier: () => ({ info: vi.fn(), error: vi.fn(), undo: vi.fn() }),
}));
vi.mock('../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: Object.assign(vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)), { subscribe: vi.fn() }),
}));

vi.mock('@festie/shared/stores/festivalModeStore', () => ({
  useFestivalModeStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel({ lowPowerMode: false })),
}));

vi.mock('../components/features/LowPowerIndicator', () => ({
  default: () => null,
}));

const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => mockNavigate }));

const noClashes = { count: 0, marks: new Map(), groups: [] as ConflictGroup[], picked: 0 };

// getFilteredSets runs the real shared filter against the store fixture.
vi.mock('@festie/shared/hooks', async () => {
  const { filterScheduleSets } = await import('@festie/shared/utils');
  return {
    useFestivalReadOnly: () => false,
    usePickClear: () => vi.fn(),
    useCanPick: () => storeState.canPick !== false,
    useCrew: () => ({ getCrewScopedOtherPicks: () => [] }),
    usePicks: vi.fn(() => ({
      getMyPick: vi.fn(() => null),
      getOtherPicks: vi.fn(() => storeState.otherPicks ?? []),
      savePick: vi.fn(),
    })),
    useCurrentFestivalCrew: () => storeState.festivalCrew ?? null,
    useFestival: vi.fn(() => ({
      getStageColor: vi.fn(() => '#ccc'),
      getStageName: vi.fn(() => 'Main Stage'),
      getFilteredSets: () => {
        const st = storeState as {
          sets: { dayIndex: number }[];
          stages: never[];
          selectedDay: number;
          activeStages: string[];
          onlyMine?: boolean;
          searchQuery?: string;
          currentProfile?: { picks?: Record<string, Priority> };
        };
        return filterScheduleSets(st.sets.filter((x) => x.dayIndex === st.selectedDay) as never[], {
          activeStages: st.activeStages,
          stages: st.stages,
          onlyMine: !!st.onlyMine,
          picks: st.currentProfile?.picks,
          query: st.searchQuery ?? '',
        });
      },
    })),
    useDayClashes: vi.fn(() => noClashes),
    useViewAs: () => ({ target: null, canView: () => false, start: vi.fn(), clear: vi.fn() }),
  };
});

vi.mock('../components/ui/EmptyState', () => ({
  default: ({
    title,
    description,
    cta,
  }: {
    title: string;
    description?: string;
    cta?: { label: string; onClick: () => void };
  }) => (
    <div data-testid="empty-state">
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

vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

// Lightweight stand-in: exposes the props the route owns (rowHeight, gridRef)
// and one [data-set-id] cell per set so the clash chip can find its target.
vi.mock('../components/features/TimelineGrid', () => ({
  default: ({
    gridRef,
    timedSets,
    rowHeight,
    crewBySet,
  }: {
    gridRef: React.RefObject<HTMLDivElement | null>;
    timedSets: FestivalSet[];
    rowHeight: number;
    crewBySet: Map<string, { label: string }>;
  }) => (
    <div ref={gridRef} data-testid="timeline-grid" style={{ gridTemplateRows: `auto repeat(4, ${rowHeight}px)` }}>
      {timedSets.map((s) => (
        <div key={s.id} data-set-id={s.id}>
          <button type="button" data-open>
            {s.artist}
          </button>
          {crewBySet.get(s.id)?.label}
        </div>
      ))}
    </div>
  ),
}));

vi.mock('../components/timeline/TimelineLegend', () => ({
  default: () => <div data-testid="timeline-legend" />,
}));

vi.mock('../components/grid/useGridExport', () => ({
  useGridExport: vi.fn(() => ({ exporting: false, exportGrid: vi.fn() })),
}));

// Mock the custom hooks used by GridViewInner
const mockTimelineFilters = {
  currentFestival: { id: 'f1', name: 'Bonnaroo', b2bSeparator: undefined },
  stages: [{ id: 'st1', name: 'Main Stage' }],
  selectedDay: 0,
  visibleStages: [{ id: 'st1', name: 'Main Stage' }],
  allDaySets: [],
  timedSets: [],
  timelessSets: [],
  conflictIds: new Set<string>(),
  timeBounds: null,
};

vi.mock('../hooks/useTimelineFilters', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useTimelineFilters')>()),
  useTimelineFilters: vi.fn(() => mockTimelineFilters),
}));

vi.mock('../hooks/useTimelineViewport', () => ({
  useTimelineViewport: vi.fn(() => ({ vpW: 1024, vpH: 900 })),
}));

const gridRef = { current: null as HTMLDivElement | null };

vi.mock('../hooks/useNowIndicator', () => ({
  useNowIndicator: vi.fn(() => ({
    nowIndicator: null,
    gridRef,
    scrollToNow: vi.fn(),
  })),
}));

import GridView from './grid';
import { useTimelineFilters } from '../hooks/useTimelineFilters';
import { useNowIndicator } from '../hooks/useNowIndicator';
import { useDayClashes } from '@festie/shared/hooks';
import { useCrewStore } from '@festie/shared/stores/crewStore';

function setFilters(overrides: Record<string, unknown> = {}) {
  const merged = { ...mockTimelineFilters, ...overrides };
  vi.mocked(useTimelineFilters).mockReturnValue(merged as unknown as ReturnType<typeof useTimelineFilters>);
  return merged;
}

const timedSet = { id: 's1', artist: 'Test', stageId: 'st1', startTime: '14:00', endTime: '15:00', dayIndex: 0 };
const timedDay = {
  allDaySets: [timedSet],
  timedSets: [timedSet],
  timelessSets: [],
  visibleStages: [{ id: 'st1', name: 'Main Stage' }],
  timeBounds: { minMin: 840, maxMin: 900, totalSlots: 4 },
};

describe('GridView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(storeState).forEach((k) => delete storeState[k]);
    storeState.allProfiles = [];
    Object.assign(storeState, {
      stages: [{ id: 'st1', name: 'Main Stage' }],
      // Far future so the festival never reads as over, whatever the clock says.
      days: [{ index: 0, label: 'Friday', date: '2099-06-12' }],
      activeStages: [],
      festivals: [],
      error: null,
      isLoading: false,
      loadFestivals: vi.fn(),
      selectFestival: vi.fn(),
      searchQuery: '',
      onlyMine: false,
      currentProfile: null,
      setSearchQuery: vi.fn(),
      setOnlyMine: vi.fn(),
      setActiveStages: vi.fn(),
    });
    setFilters();
    vi.mocked(useDayClashes).mockReturnValue(noClashes);
    vi.mocked(useNowIndicator).mockReturnValue({
      nowIndicator: null,
      gridRef,
      scrollToNow: vi.fn(),
    });
  });

  it('renders without crashing', () => {
    const { container } = render(<GridView />);
    expect(container).toBeTruthy();
  });

  it('shows "No festival selected" when no festival is selected', () => {
    storeState.festivals = [{ id: 'f1' }];
    setFilters({ currentFestival: null });
    render(<GridView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    expect(screen.getByText('No festival selected')).toBeInTheDocument();
    expect(screen.getByText('Choose a festival on the Lineup tab to see the schedule grid.')).toBeInTheDocument();
  });

  it('shows the skeleton, not "No festival selected", while the festival is loading', () => {
    storeState.isLoading = true;
    setFilters({ currentFestival: null });
    render(<GridView />);
    expect(screen.queryByText('No festival selected')).toBeNull();
    expect(screen.getByRole('status', { name: 'Loading timeline' })).toBeInTheDocument();
  });

  it('shows the load error and a retry when the festival list failed', () => {
    storeState.error = 'Network down';
    setFilters({ currentFestival: null });
    render(<GridView />);
    expect(screen.getByText("Couldn't load festivals")).toBeInTheDocument();
    expect(screen.getByText('Network down')).toBeInTheDocument();
    expect(screen.getByText('Try again')).toBeInTheDocument();
  });

  it('shows the TBA section with the "times aren\'t out yet" heading when only timeless sets exist', () => {
    setFilters({
      timedSets: [],
      timelessSets: [{ id: 's1', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }],
    });
    render(<GridView />);
    expect(screen.getByRole('heading', { name: "Set times aren't out yet" })).toBeInTheDocument();
    expect(screen.getByText('TBA Artist')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Schedule grid' })).toBeInTheDocument();
  });

  it('fills the scroller on a days-only page so the card does not end mid-page', () => {
    setFilters({
      timedSets: [],
      timelessSets: [{ id: 's1', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }],
    });
    render(<GridView />);
    const scroller = screen.getByRole('region', { name: 'Schedule grid' });
    expect(scroller.className).toContain('flex-col');
    expect(screen.getByRole('heading', { name: "Set times aren't out yet" }).closest('div.flex-1')).not.toBeNull();
  });

  it('does not say set times are not out once the festival is over', () => {
    storeState.days = [{ index: 0, label: 'Friday', date: '2020-06-12' }];
    setFilters({
      timedSets: [],
      timelessSets: [{ id: 's1', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }],
    });
    render(<GridView />);
    expect(screen.getByText('TBA Artist')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: "Set times aren't out yet" })).not.toBeInTheDocument();
  });

  it('says the act has no time yet, not that no times are out, when a filter leaves only an untimed set', () => {
    storeState.sets = [timedSet];
    setFilters({
      timedSets: [],
      timelessSets: [{ id: 's1', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }],
    });
    render(<GridView />);
    expect(screen.getByText('TBA Artist')).toBeInTheDocument();
    expect(screen.getByText('Times not announced yet')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: "Set times aren't out yet" })).not.toBeInTheDocument();
  });

  it('shows "No sets scheduled" when the day is empty but the festival has sets', () => {
    storeState.sets = [{ id: 'other', artist: 'Elsewhere', stageId: 'st1', dayIndex: 1 }];
    setFilters({
      allDaySets: [],
      timedSets: [],
      timelessSets: [],
      timeBounds: null,
    });
    render(<GridView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    expect(screen.getByText('No sets scheduled for this day')).toBeInTheDocument();
  });

  it('says the lineup is not out when the festival has no sets at all', () => {
    storeState.sets = [];
    setFilters({ allDaySets: [], timedSets: [], timelessSets: [], timeBounds: null });
    render(<GridView />);
    expect(screen.getByText("The lineup isn't out yet")).toBeInTheDocument();
    expect(screen.queryByText('No sets scheduled for this day')).toBeNull();
  });

  it('shows the skeleton, not an empty state, while the sets are still loading', () => {
    storeState.sets = [];
    storeState.isLoading = true;
    setFilters({ allDaySets: [], timedSets: [], timelessSets: [], timeBounds: null });
    render(<GridView />);
    expect(screen.getByRole('status', { name: 'Loading timeline' })).toBeInTheDocument();
    expect(screen.queryByText("The lineup isn't out yet")).toBeNull();
  });

  it('blames My picks when it empties the day', () => {
    Object.assign(storeState, { sets: [], onlyMine: true, currentProfile: { picks: { other: 'must' } } });
    setFilters({ allDaySets: [], timedSets: [], timelessSets: [], timeBounds: null });
    render(<GridView />);
    expect(screen.getByText('No picks for this day yet')).toBeInTheDocument();
    expect(screen.getByText('Show all sets')).toBeInTheDocument();
  });

  it('says where the artist plays when a search finds nothing on this day', () => {
    const setSelectedDay = vi.fn();
    Object.assign(storeState, {
      searchQuery: 'daft',
      selectedDay: 0,
      setSelectedDay,
      days: [
        { index: 0, dayIndex: 0, label: 'Friday', date: '2026-06-12' },
        { index: 1, dayIndex: 1, label: 'Saturday', date: '2026-06-13' },
      ],
      sets: [{ id: 's9', artist: 'Daft Punk', stageId: 'st1', startTime: '14:00', endTime: '15:00', dayIndex: 1 }],
    });
    setFilters({ allDaySets: [], timedSets: [], timelessSets: [], timeBounds: null });
    render(<GridView />);
    expect(screen.getByText('Also on Saturday')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Show Daft Punk/ }));
    expect(setSelectedDay).toHaveBeenCalledWith(1);
  });

  it('lists the other days of an artist whose only match today has no time yet', () => {
    const tba = { id: 's1', artist: 'Daft Punk', stageId: 'st1', dayIndex: 0 };
    Object.assign(storeState, {
      searchQuery: 'daft',
      selectedDay: 0,
      days: [
        { index: 0, dayIndex: 0, label: 'Friday', date: '2099-06-12' },
        { index: 1, dayIndex: 1, label: 'Saturday', date: '2099-06-13' },
      ],
      sets: [tba, { ...tba, id: 's9', dayIndex: 1 }],
    });
    setFilters({ timelessSets: [tba] });
    render(<GridView />);
    expect(screen.getByText('Also on Saturday')).toBeInTheDocument();
  });

  it('shows "No sets scheduled" when timeBounds is null', () => {
    storeState.sets = [{ id: 's1', artist: 'Test', stageId: 'st1', dayIndex: 0 }];
    setFilters({
      allDaySets: [{ id: 's1', artist: 'Test', stageId: 'st1', dayIndex: 0 }],
      timedSets: [],
      timelessSets: [],
      timeBounds: null,
    });
    render(<GridView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    expect(screen.getByText('No sets scheduled for this day')).toBeInTheDocument();
  });

  it('shows "All stages are filtered out" when no visible stages', () => {
    setFilters({ ...timedDay, visibleStages: [] });
    render(<GridView />);
    expect(screen.getByTestId('empty-state')).toBeInTheDocument();
    expect(screen.getByText('All stages are filtered out')).toBeInTheDocument();
  });

  it('clears the stage filter from the all-stages-filtered state', () => {
    const setActiveStages = vi.fn();
    Object.assign(storeState, { setActiveStages });
    setFilters({ ...timedDay, visibleStages: [] });
    render(<GridView />);
    fireEvent.click(screen.getByRole('button', { name: 'Show all stages' }));
    expect(setActiveStages).toHaveBeenCalledWith([]);
  });

  it('says the festival has no stages, and links to Cards, instead of a stage filter that does nothing', () => {
    setFilters({ ...timedDay, stages: [], visibleStages: [] });
    render(<GridView />);
    expect(screen.getByText('No stages yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show all stages' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Cards view' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('says the times look wrong, and links to Cards, when the day spans over 200 slots', () => {
    setFilters({ ...timedDay, timeBounds: { minMin: 0, maxMin: 3300, totalSlots: 220 } });
    render(<GridView />);
    expect(screen.getByText("These set times don't look right")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Cards view' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('honours the My picks filter (onlyMine)', async () => {
    const actual = await vi.importActual<typeof import('../hooks/useTimelineFilters')>('../hooks/useTimelineFilters');
    vi.mocked(useTimelineFilters).mockImplementation(actual.useTimelineFilters);
    Object.assign(storeState, {
      currentFestival: { id: 'f1', name: 'Bonnaroo' },
      sets: [{ id: 's1', artist: 'Daft Punk', stageId: 'st1', startTime: '14:00', endTime: '15:00', dayIndex: 0 }],
      stages: [{ id: 'st1', name: 'Main Stage' }],
      selectedDay: 0,
      activeStages: [],
      onlyMine: false,
      // A pick elsewhere: the shared filter ignores My picks while there are no picks at all.
      currentProfile: { picks: { other: 'must' } },
    });
    try {
      // Control: without the filter the real hook places the set on the grid.
      const { unmount } = render(<GridView />);
      expect(screen.getByTestId('timeline-grid')).toBeInTheDocument();
      unmount();
      storeState.onlyMine = true;
      render(<GridView />);
      // The only pick is on another set, so nothing on this day shows.
      expect(screen.getByText('No picks for this day yet')).toBeInTheDocument();
      expect(screen.queryByTestId('timeline-grid')).not.toBeInTheDocument();
    } finally {
      for (const k of ['currentFestival', 'sets', 'stages', 'selectedDay', 'activeStages', 'onlyMine', 'currentProfile']) delete storeState[k];
    }
  });

  it('renders the grid, legend and toolbar when timed sets and visible stages exist', () => {
    setFilters(timedDay);
    render(<GridView />);
    expect(screen.getByTestId('timeline-grid')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-legend')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share grid as image' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeInTheDocument();
  });

  it('counts everyone who picked a set while the open crew belongs to another festival, as the set sheet does', () => {
    useCrewStore.setState({ activeCrew: { id: 'c2', festivalId: 'f2' } as never });
    storeState.otherPicks = [{ profileId: 'p2', priority: 'must' }, { profileId: 'p3', priority: 'maybe' }];
    setFilters(timedDay);
    render(<GridView />);
    useCrewStore.setState({ activeCrew: null });
    expect(screen.getByText('2 others picked this')).toBeInTheDocument();
  });

  it('lets the legend and toolbar scroll away vertically so the sticky stage header row keeps the top edge', () => {
    setFilters(timedDay);
    render(<GridView />);
    // It may stick sideways (so zoom and share stay reachable while scrolling stages) but never to the top.
    const stuck = screen.getByTestId('timeline-legend').closest('.sticky');
    expect(stuck?.className ?? '').not.toContain('top-');
    expect(stuck?.className ?? '').toContain('left-0');
  });

  it('renders the grid region with the "Schedule grid" label', () => {
    setFilters(timedDay);
    render(<GridView />);
    expect(screen.getByRole('region', { name: 'Schedule grid' })).toBeInTheDocument();
  });

  it('shows "Now" button when nowIndicator is present', () => {
    setFilters(timedDay);
    vi.mocked(useNowIndicator).mockReturnValue({
      nowIndicator: 50,
      gridRef,
      scrollToNow: vi.fn(),
    });
    render(<GridView />);
    expect(screen.getByLabelText('Jump to now, scroll to the current time')).toBeInTheDocument();
    expect(screen.getByText('Jump to now')).toBeInTheDocument();
  });

  it('does not show "Now" button when nowIndicator is null', () => {
    setFilters(timedDay);
    render(<GridView />);
    expect(screen.queryByText('Jump to now')).not.toBeInTheDocument();
  });

  describe('announced lineup', () => {
    const announcedAct = {
      id: 'lu-1',
      artists: [{ name: 'Announced Act' }],
      displayName: null,
      tier: null,
      dayDate: null,
      status: 'announced',
      announcedAt: '2098-12-01',
      linkedSetIds: [],
    };
    beforeEach(() => {
      Object.assign(storeState, {
        currentFestival: { id: 'f1', name: 'Bonnaroo', startDate: '2099-06-12', endDate: '2099-06-12', lineup: [announcedAct] },
        days: [{ index: 0, label: 'Friday', date: '2099-06-12' }],
        sets: [],
        selectedDay: 0,
      });
    });

    it('stands in for "No sets scheduled" when the festival has no sets', () => {
      setFilters({ allDaySets: [], timedSets: [], timelessSets: [], timeBounds: null });
      render(<GridView />);
      expect(screen.getByText('1 act announced · Set times TBA')).toBeInTheDocument();
      expect(screen.getByText('Announced Act')).toBeInTheDocument();
      expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
    });

    it('keeps the empty state when a filter emptied a day that has sets', () => {
      storeState.sets = [timedSet];
      setFilters({ allDaySets: [], timedSets: [], timelessSets: [], timeBounds: null });
      render(<GridView />);
      expect(screen.getByTestId('empty-state')).toBeInTheDocument();
      expect(screen.queryByText('Announced Act')).not.toBeInTheDocument();
    });

    it('lists matching announced acts under the no-results state of a search', () => {
      storeState.searchQuery = 'ann';
      setFilters({ allDaySets: [], timedSets: [], timelessSets: [], timeBounds: null });
      render(<GridView />);
      expect(screen.getByTestId('empty-state')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Announced acts' })).toBeInTheDocument();
      expect(screen.getByText('Announced Act')).toBeInTheDocument();
    });

    it('leaves the empty state to the search when nothing announced matches', () => {
      storeState.searchQuery = 'zzz';
      setFilters({ allDaySets: [], timedSets: [], timelessSets: [], timeBounds: null });
      render(<GridView />);
      expect(screen.queryByRole('heading', { name: 'Announced lineup' })).not.toBeInTheDocument();
      expect(screen.queryByText('Announced Act')).not.toBeInTheDocument();
    });

    it('follows the TBA section when only timeless sets exist', () => {
      setFilters({ timedSets: [], timelessSets: [{ id: 's1', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }] });
      render(<GridView />);
      expect(screen.getByRole('heading', { name: "Set times aren't out yet" })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Announced lineup' })).toBeInTheDocument();
    });

    it('is a footer under the grid when the day has timed sets', () => {
      storeState.sets = [timedSet];
      setFilters(timedDay);
      render(<GridView />);
      expect(screen.getByTestId('timeline-grid')).toBeInTheDocument();
      expect(screen.getByText('Announced Act')).toBeInTheDocument();
    });
  });

  it('renders the TBA section alongside the grid when timeless sets exist', () => {
    setFilters({
      ...timedDay,
      timelessSets: [{ id: 's2', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }],
    });
    render(<GridView />);
    expect(screen.getByTestId('timeline-grid')).toBeInTheDocument();
    expect(screen.getByText('Times not announced yet')).toBeInTheDocument();
    expect(screen.queryByText("Set times aren't out yet")).not.toBeInTheDocument();
  });

  it('lets a guest pick from the TBA list (canPick comes from useCanPick, not the signed-in user)', () => {
    storeState.user = null;
    setFilters({
      ...timedDay,
      timelessSets: [{ id: 's2', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }],
    });
    render(<GridView />);
    expect(screen.getAllByRole('button', { name: /must/i }).length).toBeGreaterThan(0);
  });

  it('hides the TBA pick buttons before a festival is chosen to pick in', () => {
    storeState.canPick = false;
    setFilters({
      ...timedDay,
      timelessSets: [{ id: 's2', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }],
    });
    render(<GridView />);
    expect(screen.queryByRole('button', { name: /must/i })).not.toBeInTheDocument();
  });

  it('wraps content in RefreshableView', () => {
    setFilters(timedDay);
    render(<GridView />);
    expect(screen.getByTestId('refreshable-view')).toBeInTheDocument();
  });

  it.each([
    ['the timed grid', timedDay],
    ['the days-only list', { timelessSets: [{ id: 's1', artist: 'TBA Artist', stageId: 'st1', dayIndex: 0 }] }],
    ['an empty day', {}],
    ['a day with every stage filtered out', { ...timedDay, visibleStages: [] }],
    ['a day with no stages', { ...timedDay, visibleStages: [], stages: [] }],
  ])('reloads the festival from the store on a pull over %s', (_name, filters) => {
    setFilters(filters);
    render(<GridView />);
    fireEvent.touchEnd(screen.getByTestId('refreshable-view'));
    expect(storeState.selectFestival).toHaveBeenCalledExactlyOnceWith('f1');
  });

  it('zooms out from 36px to 29px rows at a 1024px viewport', () => {
    expect(window.innerWidth).toBe(1024);
    setFilters(timedDay);
    render(<GridView />);
    const grid = screen.getByTestId('timeline-grid');
    expect(grid.style.gridTemplateRows).toContain('36px');
    expect(screen.getByRole('button', { name: 'Zoom in' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(grid.style.gridTemplateRows).toContain('29px');
  });

  describe('clash chip', () => {
    const alpha = { id: 'alpha', artist: 'Alpha', stageId: 'st1', startTime: '10:00', endTime: '11:00', dayIndex: 0 };
    const beta = { id: 'beta', artist: 'Beta', stageId: 'st2', startTime: '10:30', endTime: '11:30', dayIndex: 0 };
    const pick = (set: typeof alpha, start: number) => ({
      set: set as unknown as FestivalSet,
      priority: 'want-to-see' as const,
      startMs: start,
      endMs: start + 3_600_000,
      durationMin: 60,
    });
    const group: ConflictGroup = {
      picks: [pick(alpha, 0), pick(beta, 1_800_000)],
      recommendedKeepId: 'alpha',
      overlapMin: 30,
      pairs: [],
      tight: false,
    };

    beforeEach(() => {
      mockNavigate.mockClear();
      vi.mocked(useDayClashes).mockReturnValue({ count: 1, marks: new Map(), groups: [group], picked: 2 });
    });

    it('opens Picks at the clash cards', () => {
      setFilters({ ...timedDay, allDaySets: [alpha, beta], timedSets: [alpha, beta] });
      render(<GridView />);
      fireEvent.click(screen.getByRole('button', { name: '1 clash. Open it in Picks.' }));
      expect(mockNavigate).toHaveBeenCalledWith({ to: '/picks', hash: 'clashes' });
    });
  });

  describe('stale row', () => {
    it('shows the quiet stale row with a retry that reloads the festival', () => {
      storeState.refreshFailed = true;
      setFilters({ ...timedDay });
      render(<GridView />);
      expect(screen.getByText("Couldn't refresh. Showing saved data.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(storeState.selectFestival).toHaveBeenCalledWith('f1');
    });

    it('stays quiet when the refresh worked', () => {
      storeState.refreshFailed = false;
      setFilters({ ...timedDay });
      render(<GridView />);
      expect(screen.queryByText("Couldn't refresh. Showing saved data.")).toBeNull();
    });
  });
});
