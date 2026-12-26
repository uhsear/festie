import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useReducedMotion } from 'motion/react';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { useFestivalStore, useAuthStore, selectMyPicks } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useOfflineReadinessStore } from '@festie/shared/stores/offlineReadinessStore';
import { useActiveCrew, useFestivalEnded, useFestivalReadOnly, usePicksPlan } from '@festie/shared/hooks';
import { useInterestedRows } from '@festie/shared/hooks/useInterest';
import type { Priority } from '@festie/shared/types';
import { COPY, GUEST_PROMPT_COPY } from '@festie/shared/constants';
import { festivalLoadState, buildClashMarks, buildMyDayByDay, buildPlanList, filterPickMap, filterPlanListItems, isSetScheduled, markedWithoutSet, planListWithoutPicks, resolveFestivalTimeZone } from '@festie/shared/utils';
import type { MyDay, PicksFilter, PicksGroupMode, PicksOrder, PicksRow } from '@festie/shared/utils';
import PriorityIcon from '../components/ui/PriorityIcon';
import { ClashMark } from '../components/ui/ClashHatch';
import FestivalLoadError from '../components/features/FestivalLoadError';
import StaleNote from '../components/crew/StaleNote';
import PicksSkeleton from '../components/ui/skeletons/PicksSkeleton';
import EmptyState from '../components/ui/EmptyState';
import Badge from '../components/ui/Badge';
import CountBadge from '../components/ui/CountBadge';
import RovingGroup from '../components/ui/RovingGroup';
import RefreshableView from '../components/layout/RefreshableView';
import PickBulkActions from '../components/PickBulkActions';
import OfflineReadinessCard from '../components/features/OfflineReadinessCard';
import CrewSuggestionStrip from '../components/features/CrewSuggestionStrip';
import GuestPicksBanner from '../components/features/GuestPicksBanner';
import PickConflicts from '../components/features/PickConflicts';
import RateNightBanner from '../components/features/RateNightBanner';
import PicksPlanRow from '../components/features/PicksPlanRow';
import ListenList from '../components/features/ListenList';
import MyDayList from '../components/features/MyDayList';
import PlanNotesList from '../components/features/PlanNotesList';
import MarkedNoSet from '../components/features/MarkedNoSet';
// Loaded when the overflow button is first pressed (warmed on pointerdown and focus): SharePicksDialog pulls in
// qrcode.react, and none of the three belongs in the Picks entry before then.
const lazyShare = createLazyMount(() => import('../components/features/SharePicksDialog'));
const lazyCalendar = createLazyMount(() => import('../components/features/CalendarDialog'));
const lazyScheduleImage = createLazyMount(() => import('../components/features/ScheduleImageDialog'));
const prefetchActions = () => {
  lazyShare.prefetch();
  lazyCalendar.prefetch();
  lazyScheduleImage.prefetch();
};
import { CalendarX, ChevronDown, Search, X, Share2, Ellipsis, SlidersHorizontal } from 'lucide-react';
import Button from '../components/ui/Button';
import { createLazyMount } from '../lib/lazyMount';
import { useToast } from '../lib/toastContext';
import { cn } from '@/lib/utils';
import { useAnswerFirst } from '../hooks/useAnswerFirst';
import { useMountLimit } from '../hooks/useMountLimit';
import { useRevealShift } from '../hooks/useRevealShift';
import { useKeptPlace } from '../hooks/useKeptPlace';
import { useNow } from '../hooks/useSetStatus';

type PicksViewMode = 'plan' | 'myday' | 'reminders' | 'notes';

// Dot accent token and the matching tint-ring Badge variant per priority —
// mirroring the mobile Picks tab where every tier shares one accent across its
// dot, count pill and the set card's left border.
const PRIORITY_STYLE: Record<Priority, { accent: string; badge: 'must' | 'want' | 'maybe' }> = {
  must: { accent: 'var(--color-priority-must)', badge: 'must' },
  'want-to-see': { accent: 'var(--color-priority-want)', badge: 'want' },
  maybe: { accent: 'var(--color-priority-maybe)', badge: 'maybe' },
};

const GROUP_MODES: Array<{ value: PicksGroupMode; label: string }> = [
  { value: 'day', label: 'By day' },
  { value: 'priority', label: 'By priority' },
];

const ORDERS: Array<{ value: PicksOrder; label: string }> = [
  { value: 'openers', label: 'Openers first' },
  { value: 'headliners', label: 'Headliners first' },
];

const chipClass = (active: boolean) =>
  `inline-flex items-center gap-1.5 rounded-full border px-3 min-h-11 text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2 ${
    active
      ? 'border-accent-aqua text-accent-aqua bg-bg-card-hover'
      : 'border-border text-text-secondary hover:bg-bg-card-hover'
  }`;

// 44px touch targets, matching the filter chips beside them.
const SEGMENT_CLASS =
  'rounded-full px-3 min-h-11 text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2';

// Views that hold a list use the wide window; an empty state or an error keeps the narrow column.
const LIST_WIDTH = 'max-w-[600px] lg:max-w-6xl mx-auto w-full';

interface PicksViewTabsProps {
  tabs: Array<{ id: PicksViewMode; label: string }>;
  view: PicksViewMode;
  onChange: (view: PicksViewMode) => void;
}

/** Its own component, so lighting the pressed tab does not re-render the page. */
function PicksViewTabs({ tabs, view, onChange }: PicksViewTabsProps) {
  const { shown, answer } = useAnswerFirst(view);
  return (
    <RovingGroup itemRole="tab" role="tablist" aria-label="Picks views" className="flex min-w-0 flex-1 flex-wrap gap-2 max-[23.4rem]:contents">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          id={`picks-tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={view === tab.id}
          aria-controls="picks-view-panel"
          className={cn(
            'min-h-[44px] px-4 rounded-full border text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
            shown === tab.id
              ? 'bg-accent-aqua/20 border-accent-aqua text-text-primary'
              : 'bg-bg-card border-border text-text-secondary hover:bg-bg-card-hover',
            // Below 375px the chips share the toolbar's lines: the buttons end the first, Reminders and Notes take the second.
            tab.id === 'myday' && 'max-[23.4rem]:mr-auto',
            (tab.id === 'reminders' || tab.id === 'notes') && 'max-[23.4rem]:order-1',
          )}
          onClick={() => answer(tab.id, () => onChange(tab.id))}
        >
          {tab.label}
        </button>
      ))}
    </RovingGroup>
  );
}

interface PlanRowsProps {
  rows: PicksRow[];
  /** Changes when the list is a different one (filter, grouping, order), so its rows mount in slices again. */
  resetKey: string;
  /** Mount every row at once, for a search. */
  all: boolean;
  /** The set of the row that a return puts back. The first list mounts it, and the rows before it, at once. */
  keptId: string | undefined;
  renderRow: (row: PicksRow) => ReactNode;
  /** What follows the last row. It waits for the first full list. */
  children: ReactNode;
}

/** The first rows at once, the rest in idle slices. Its own component, so a slice does not re-render the page. */
function PlanRows({ rows, resetKey, all, keptId, renderRow, children }: PlanRowsProps) {
  // The list whose rows have all been mounted. Opening a group or dropping the #clashes hash must not unmount them.
  const [whole, setWhole] = useState<string>();
  const [first] = useState(() => ({
    key: resetKey,
    above: keptId ? Math.max(0, rows.findIndex((row) => row.kind === 'set' && row.set.id === keptId)) : 0,
  }));
  const extra = first.key === resetKey ? first.above : 0;
  const limit = extra + useMountLimit(rows.length - extra, resetKey, all || whole === resetKey);
  if (limit >= rows.length && whole !== resetKey) setWhole(resetKey);
  let end = limit;
  // A heading waits for its first row.
  while (end > 0 && end < rows.length && rows[end - 1]?.kind !== 'set') end -= 1;
  return (
    <>
      {rows.slice(0, end).map(renderRow)}
      {/* Holds what follows the plan below the window until the last row is in, so nothing in view is pushed down. */}
      {end < rows.length && <div aria-hidden="true" data-testid="plan-rows-space" className="h-dvh lg:col-span-full" />}
      {whole !== undefined && children}
    </>
  );
}

function PicksViewInner() {
  const navigate = useNavigate();
  // Only the hash matters here: a whole-location subscription re-rendered every row on each route change.
  const hash = useLocation({ select: (l) => l.hash });
  const reducedMotion = useReducedMotion();
  const { toast } = useToast();
  const user = useAuthStore((state) => state.user);
  const currentProfile = useFestivalStore((state) => state.currentProfile);
  const myPicks = useFestivalStore(selectMyPicks);
  const currentFestival = useFestivalStore((state) => state.currentFestival);
  const sets = useFestivalStore((state) => state.sets);
  const days = useFestivalStore((state) => state.days);
  const stages = useFestivalStore((state) => state.stages);
  const readOnly = useFestivalReadOnly();
  const ended = useFestivalEnded();
  const hasOpenMarks = markedWithoutSet(useInterestedRows()).length > 0;
  const emptyTitle = ended ? 'You had no picks here' : 'No picks yet';
  const setDetailSet = useUIStore((state) => state.setDetailSet);
  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  // An offline download reads this festival again. The page stays up meanwhile, so the pressed Download keeps the focus.
  const downloading = useOfflineReadinessStore((s) => s.downloadingFestivalId === currentFestival?.id);
  const isLoading = useFestivalStore((s) => s.isLoading) && !downloading;
  // A direct load never opens a crew screen, so nothing selects a crew and the crew suggestion strip stays empty.
  // The shared hook selects the first crew once and does not retry a failed select.
  useActiveCrew();
  const keptId = useKeptPlace('/picks');
  // Null until the person opens a tab.
  const [chosenView, setView] = useState<PicksViewMode | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  // The dialogs mount on the first open and stay mounted, so each keeps its state and its focus-return target.
  // If a chunk fails to load, close the panel; the next open tries again.
  const closeActions = () => setActionsOpen(false);
  const SharePicksDialog = lazyShare.useLazyMount(actionsOpen, closeActions);
  const CalendarDialog = lazyCalendar.useLazyMount(actionsOpen, closeActions);
  const ScheduleImageDialog = lazyScheduleImage.useLazyMount(actionsOpen, closeActions);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const shiftBelow = useRevealShift(filtersOpen);
  const listRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const nowMs = useNow();
  const {
    groupMode,
    setGroupMode,
    order,
    setOrder,
    effectiveFilter,
    toggleFilter,
    search,
    listSearch,
    setSearch,
    toggleCollapsed,
    clearFilters,
    filtersActive,
    stats,
    conflictGroups,
    openClashes,
    clashIds,
    rows,
  } = usePicksPlan({ deferSearch: true, nowMs });
  const clashesOver = conflictGroups.length > 0 && openClashes.length === 0;

  // The clash chip on the schedule links here with #clashes. Show the clash cards, scroll to them, then drop the hash.
  // A festival or a clash that is over has no cards, so there the link filters the plan to the clashing sets instead.
  // While the skeleton shows there is nothing to scroll to, so the hash waits for the data.
  const ready = !!currentFestival && !(user && !currentProfile && isLoading);
  useEffect(() => {
    if (!ready || hash.replace(/^#/, '') !== 'clashes') return;
    setView('plan');
    if (ended || clashesOver) {
      // Cleared first, so the toggle always turns the filter on.
      clearFilters();
      toggleFilter('clashes');
    }
    const id = window.requestAnimationFrame(() => {
      const el = document.getElementById('clashes');
      el?.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
      el?.focus({ preventScroll: true });
      void navigate({ to: '/picks', hash: undefined, replace: true });
    });
    return () => window.cancelAnimationFrame(id);
  }, [hash, ready, ended, clashesOver, clearFilters, toggleFilter, reducedMotion, navigate]);

  // True when the profile has any pick at all, which gates the calendar export
  // independently of the active filters.
  const clashMarks = useMemo(() => buildClashMarks(conflictGroups, () => ''), [conflictGroups]);
  const pickedSets = useMemo(() => sets.filter((s) => myPicks?.[s.id]), [sets, myPicks]);
  const hasAnyPicks = pickedSets.length > 0;

  const timeZone = resolveFestivalTimeZone(currentFestival);
  const planInput = useMemo(
    () => ({ sets, days, timeZone, notes: currentProfile?.notes, reminders: currentProfile?.reminders, myPicks: myPicks ?? undefined }),
    [sets, days, timeZone, currentProfile?.notes, currentProfile?.reminders, myPicks],
  );
  const reminderItems = useMemo(() => buildPlanList('reminders', planInput), [planInput]);
  const noteItems = useMemo(() => buildPlanList('notes', planInput), [planInput]);
  // Every set has started, so an empty Reminders tab could only ask for something no set offers.
  const showReminders = !ended || reminderItems.length > 0;
  const view: PicksViewMode =
    (chosenView === 'reminders' && !showReminders ? 'plan' : chosenView) ??
    planListWithoutPicks({ readOnly, picks: stats.total, notes: noteItems.length, reminders: reminderItems.length }) ??
    'plan';

  // One MyDay per festival day, like mobile, then the picks on no known day once.
  const myDayGroups = useMemo(() => {
    if (view !== 'myday') return null;
    // The focus filter and search narrow My day the same way they narrow All picks.
    const picks = filterPickMap({ sets, picks: myPicks ?? undefined, stages, filter: effectiveFilter, search: listSearch, clashIds });
    const groups: Array<{ key: string; label: string | null; myDay: MyDay }> = buildMyDayByDay({
      sets,
      myPicks: picks,
      days,
      timeZone,
      stages,
      meetingPoints,
      conflictGroups,
      b2bSeparator: currentFestival?.b2bSeparator,
    }).map(({ dayIndex, label, myDay }) => ({ key: `day-${dayIndex}`, label, myDay }));
    const noDay = sets.filter((s) => picks[s.id] && !isSetScheduled(s, days));
    if (noDay.length > 0) {
      groups.push({ key: 'no-day', label: null, myDay: { sections: [], unscheduled: noDay, pickCount: noDay.length } });
    }
    return groups;
  }, [view, sets, myPicks, days, timeZone, stages, meetingPoints, conflictGroups, currentFestival?.b2bSeparator, effectiveFilter, listSearch, clashIds]);

  // Share needs an account (the link is a server page). The calendar file and the image draw from the
  // picks on this device, so a guest gets those and a Share button that asks them to sign in.
  const actionButtons = hasAnyPicks ? (
    <>
      {currentProfile ? (
        SharePicksDialog && <SharePicksDialog />
      ) : (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={() => {
            toast('Sign in to share your picks.', 'info');
            void navigate({ to: '/login', search: { next: '/picks' } });
          }}
        >
          <Share2 className="w-4 h-4" aria-hidden="true" />
          {COPY.picks.share}
        </Button>
      )}
      {CalendarDialog && <CalendarDialog />}
      {ScheduleImageDialog && <ScheduleImageDialog />}
    </>
  ) : null;

  // Share, Calendar and Save image fold behind one overflow button. The panel stays mounted (hidden) so each
  // dialog keeps its state and its focus-return target while it is open.
  const actionsPanel = actionButtons ? (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape bubbles up from the child buttons
    <div
      id="picks-actions"
      hidden={!actionsOpen}
      className="flex flex-wrap justify-end gap-2 mb-3 [&[hidden]]:hidden [&_button]:whitespace-nowrap"
      onKeyDown={(e) => {
        // React also bubbles the Escape that closes a dialog; hiding the row then would lose the focus return.
        if (e.key === 'Escape' && actionsOpen && e.currentTarget.contains(e.target as Node)) setActionsOpen(false);
      }}
    >
      {actionButtons}
    </div>
  ) : null;

  const guestBanner = user ? null : <GuestPicksBanner pickCount={pickedSets.length} />;

  const loadState = useFestivalStore((s) => festivalLoadState(s));
  const storeError = useFestivalStore((s) => s.error);
  const refreshFailed = useFestivalStore((s) => s.refreshFailed);
  const selectFestival = useFestivalStore((s) => s.selectFestival);
  if (!currentFestival) {
    return (
      <div className={cn('pb-5', loadState === 'loading' ? LIST_WIDTH : 'max-w-[600px] mx-auto w-full')} role="region" aria-label="My picks">
        {loadState === 'loading' ? <PicksSkeleton /> : loadState === 'error' ? <FestivalLoadError /> : <EmptyState
          icon={<CalendarX className="w-9 h-9" aria-hidden="true" />}
          title="No festival selected"
          description="Choose a festival from the top menu to start saving picks."
        />}
      </div>
    );
  }

  if (user && !currentProfile && isLoading) {
    return (
      <div className={cn('pb-5', LIST_WIDTH)}>
        <PicksSkeleton />
      </div>
    );
  }

  if (user && !currentProfile && storeError) {
    return (
      <div className="pb-5 max-w-[600px] mx-auto w-full" role="region" aria-label="My picks">
        <EmptyState
          illustration="loadError"
          title={COPY.festivalLoad.errorTitle}
          description={storeError}
          cta={{ label: COPY.festivalLoad.retry, onClick: () => void selectFestival(currentFestival.id) }}
        />
      </div>
    );
  }

  if (user && !currentProfile) {
    return (
      <div className="pb-5 max-w-[600px] mx-auto w-full" role="region" aria-label="My picks">
        <OfflineReadinessCard festivalId={currentFestival.id} className="mb-3" />
        <EmptyState
          illustration="picks"
          title={emptyTitle}
          description={
            ended
              ? undefined
              : 'Tap Must See, Want to See or Maybe on any set to start your plan. Your first pick joins the festival.'
          }
          cta={{ label: 'Browse the lineup', onClick: () => navigate({ to: '/cards' }) }}
        />
      </div>
    );
  }

  const viewTabs: Array<{ id: PicksViewMode; label: string }> = [
    { id: 'plan', label: COPY.myDay.allPicks },
    { id: 'myday', label: COPY.myDay.name },
    // A zero count adds width and says nothing, so it is left off.
    ...(showReminders
      ? [{ id: 'reminders' as const, label: reminderItems.length > 0 ? `${COPY.planLists.reminders} · ${reminderItems.length}` : COPY.planLists.reminders }]
      : []),
    { id: 'notes', label: noteItems.length > 0 ? `${COPY.planLists.notes} · ${noteItems.length}` : COPY.planLists.notes },
  ];
  const viewTabRow =
    hasAnyPicks || reminderItems.length > 0 || noteItems.length > 0 ? (
      <PicksViewTabs tabs={viewTabs} view={view} onChange={setView} />
    ) : null;

  // The key stays on this row, a direct child of the page, so arrowing between tabs keeps focus across branches.
  const filterCount = Number(effectiveFilter !== 'all') + Number(search.trim() !== '');
  const viewToolbar = viewTabRow && (
        <div key="picks-view-toolbar" className="flex items-start gap-2 mb-3 max-[23.4rem]:flex-wrap">
          {viewTabRow}
          {(view === 'plan' || view === 'myday') && stats.total > 0 && (
            <button
              type="button"
              aria-label={filterCount > 0 ? `Filters (${filterCount})` : 'Filters'}
              title="Filters"
              aria-expanded={filtersOpen}
              aria-controls="picks-filters"
              onClick={() => {
                // Not the whole RefreshableView: its pull disc is position: fixed.
                shiftBelow([listRef.current, footRef.current]);
                setFiltersOpen((v) => !v);
              }}
              className={cn(
                'relative inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border cursor-pointer',
                'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                filtersOpen ? 'border-accent-aqua text-accent-aqua' : 'border-border text-text-secondary hover:bg-bg-card-hover',
              )}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              {filterCount > 0 && (
                <CountBadge className="absolute right-0 top-0" aria-hidden="true">
                  {filterCount}
                </CountBadge>
              )}
            </button>
          )}
          {actionButtons && (
            <button
              type="button"
              aria-label="Share and export"
              title="Share and export"
              aria-expanded={actionsOpen}
              aria-controls="picks-actions"
              onPointerDown={prefetchActions}
              onFocus={prefetchActions}
              onClick={() => setActionsOpen((v) => !v)}
              className={cn(
                'inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border cursor-pointer',
                'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                actionsOpen ? 'border-accent-aqua text-accent-aqua' : 'border-border text-text-secondary hover:bg-bg-card-hover',
              )}
            >
              <Ellipsis className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
  );

  const chips: Array<{ value: PicksFilter; label: string; count: number; priority?: Priority; clash?: boolean }> = [
    { value: 'all', label: 'All', count: stats.total },
    ...(stats.must > 0 ? [{ value: 'must' as const, label: 'Must', count: stats.must, priority: 'must' as const }] : []),
    ...(stats.want > 0
      ? [{ value: 'want-to-see' as const, label: 'Want', count: stats.want, priority: 'want-to-see' as const }]
      : []),
    ...(stats.maybe > 0
      ? [{ value: 'maybe' as const, label: 'Maybe', count: stats.maybe, priority: 'maybe' as const }]
      : []),
    ...(stats.clashes > 0
      ? [{ value: 'clashes' as const, label: COPY.clash.filter, count: stats.clashes, clash: true }]
      : []),
  ];

  const trimmedSearch = listSearch.trim();
  const clashOnlyEmpty = effectiveFilter === 'clashes' && !trimmedSearch;
  // Once a set or the festival is over there is nothing to decide, and a Keep would drop picks from the user's history.
  const showClashes = !ended && !(trimmedSearch && rows.length === 0);
  const clashPane = showClashes && openClashes.length > 0;

  const filterChips = (
    <div role="group" aria-label="Filter picks" className="flex shrink-0 gap-2">
      {chips.map((c) => (
        <button
          key={c.value}
          type="button"
          aria-pressed={effectiveFilter === c.value}
          className={chipClass(effectiveFilter === c.value)}
          onClick={() => toggleFilter(c.value)}
        >
          {c.priority && (
            <span style={{ color: PRIORITY_STYLE[c.priority].accent }} className="inline-flex">
              <PriorityIcon priority={c.priority} className="w-4 h-4" filled />
            </span>
          )}
          {c.clash && <ClashMark />}
          {c.label}
          <Badge variant={c.priority ? PRIORITY_STYLE[c.priority].badge : 'count'}>{c.count}</Badge>
        </button>
      ))}
    </div>
  );
  const searchBox = (
    <div className="relative flex-1 min-w-[160px]">
      <Search
        className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="text"
        inputMode="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search artist or stage"
        aria-label={view === 'reminders' ? 'Search reminders' : view === 'notes' ? 'Search notes' : 'Filter my picks'}
        className="w-full min-h-11 rounded-full border border-border-input bg-bg-card pl-9 pr-11 text-sm max-sm:text-base"
      />
      {search && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => setSearch('')}
          className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-muted cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
  // Notes and Reminders list every set with one, picked or not, so only the text search narrows them.
  const searchRow = <div className="flex flex-wrap items-center gap-2 mb-3">{searchBox}</div>;

  // Picks live in a zustand store, not react-query, so a pull reloads the store.
  // The scroller clips at its edge, so on wide windows it reaches 4px into the page padding to keep focus rings whole.
  const refreshable = { onRefresh: () => selectFestival(currentFestival.id), className: 'pb-5 h-full lg:-mx-1 lg:px-1' };

  // Reminders and notes can exist without picks, so these lists skip the empty state.
  if (view === 'reminders' || view === 'notes') {
    const listItems = view === 'reminders' ? reminderItems : noteItems;
    const shownItems = filterPlanListItems(listItems, listSearch, stages);
    return (
      <RefreshableView {...refreshable}>
        <div role="region" aria-label="My picks" className={LIST_WIDTH}>
          {guestBanner}
          {viewToolbar}
        {actionsPanel}
          <div role="tabpanel" id="picks-view-panel" aria-labelledby={`picks-tab-${view}`}>
            {listItems.length > 0 && searchRow}
            {shownItems.length === 0 && listItems.length > 0 ? (
              <EmptyState
                icon={<CalendarX className="w-9 h-9" aria-hidden="true" />}
                title={`No matching ${view}`}
                description={`Nothing matches “${trimmedSearch}”.`}
                cta={{ label: 'Clear filters', onClick: clearFilters }}
              />
            ) : (
              <PlanNotesList
                kind={view}
                items={shownItems}
                days={days}
                onOpenSet={setDetailSet}
                guest={
                  user
                    ? undefined
                    : {
                        body: ended ? GUEST_PROMPT_COPY.setSheetOver : GUEST_PROMPT_COPY.setSheet,
                        onCreateAccount: () => navigate({ to: '/register', search: { next: '/picks' } }),
                      }
                }
              />
            )}
          </div>
        </div>
      </RefreshableView>
    );
  }

  // Global empty state: zero picks → single friendly CTA pointing at /cards,
  // rather than stacked hint blocks which looked like broken/stuck UI on first visit.
  if (stats.total === 0) {
    return (
      <RefreshableView {...refreshable}>
        <div role="region" aria-label="My picks" className="max-w-[600px] mx-auto w-full">
          {guestBanner}
          {viewToolbar}
        {actionsPanel}
          <OfflineReadinessCard festivalId={currentFestival.id} className="mb-3" />
          <div {...(viewTabRow ? { role: 'tabpanel', id: 'picks-view-panel', 'aria-labelledby': `picks-tab-${view}` } : {})}>
          <PickBulkActions />
          <ListenList
            sets={pickedSets}
            days={days}
            festivalName={currentFestival.name}
            separator={currentFestival.b2bSeparator}
          />
          <MarkedNoSet />
          {hasOpenMarks ? (
            // "No picks yet" under a marked act reads as if the mark was lost.
            <div className="flex justify-center py-4">
              <Button variant="primary" size="md" onClick={() => navigate({ to: '/cards' })}>
                Browse the lineup
              </Button>
            </div>
          ) : (
            <EmptyState
              // Guests have cards above this one, so a picture would push the button off a phone screen.
              illustration={user ? 'picks' : undefined}
              title={emptyTitle}
              description={ended ? undefined : 'Browse the lineup and tap the sets you want to see.'}
              cta={{ label: 'Browse the lineup', onClick: () => navigate({ to: '/cards' }) }}
            />
          )}
          </div>
          {/* Loads after the page paints, so it sits below the content it would otherwise push down. */}
          <div className="mt-3 empty:hidden">
            <CrewSuggestionStrip />
          </div>
        </div>
      </RefreshableView>
    );
  }

  return (
    <RefreshableView {...refreshable}>
      <div role="region" aria-label="My picks" className={cn('flex flex-col', LIST_WIDTH)}>
        <StaleNote show={refreshFailed} onRetry={() => selectFestival(currentFestival.id)} />
        {guestBanner}
        {viewToolbar}
        {actionsPanel}

        <div role="tabpanel" id="picks-view-panel" aria-labelledby={`picks-tab-${view}`}>
        {/* One chip row: priority filters, then on All picks Group by and Order, wrapping onto extra lines on phones so no control hides off-screen.
            It folds with the search behind the Filters button, so the first pick starts near the top. */}
        <div id="picks-filters" hidden={!filtersOpen} className="[&[hidden]]:hidden animate-[overlay-in_var(--duration-fast)_var(--ease-out)]">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {filterChips}
          {view === 'plan' && (
          <>
          <RovingGroup
            itemRole="radio"
            role="radiogroup"
            aria-label="Group picks by"
            className="inline-flex shrink-0 rounded-full border border-border p-0.5"
          >
            {GROUP_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={groupMode === m.value}
                onClick={() => setGroupMode(m.value)}
                className={`${SEGMENT_CLASS} ${
                  groupMode === m.value ? 'bg-bg-card-hover text-accent-aqua' : 'text-text-secondary'
                }`}
              >
                {m.label}
              </button>
            ))}
          </RovingGroup>
          <RovingGroup itemRole="radio" role="radiogroup" aria-label="Order sets" className="inline-flex shrink-0 rounded-full border border-border p-0.5">
            {ORDERS.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={order === o.value}
                onClick={() => setOrder(o.value)}
                className={`${SEGMENT_CLASS} ${
                  order === o.value ? 'bg-bg-card-hover text-accent-aqua' : 'text-text-secondary'
                }`}
              >
                {o.label}
              </button>
            ))}
          </RovingGroup>
          </>
          )}
        </div>
        {searchRow}
        </div>

        <div ref={listRef}>
        {view === 'myday' && myDayGroups && myDayGroups.length === 0 && (
          <EmptyState
            icon={<CalendarX className="w-9 h-9" aria-hidden="true" />}
            title={clashOnlyEmpty ? COPY.clash.none : 'No matching picks'}
            description={
              clashOnlyEmpty ? COPY.clash.noneBody : trimmedSearch ? `Nothing matches “${trimmedSearch}”.` : 'No picks in this view.'
            }
            cta={filtersActive ? { label: 'Clear filters', onClick: clearFilters } : undefined}
          />
        )}
        {view === 'myday' && myDayGroups && myDayGroups.length > 0 && (
          <div className={myDayGroups.length > 1 ? 'page-panes' : 'max-w-[600px]'}>
          {myDayGroups.map((group) => (
            <div key={group.key} data-testid="my-day-group">
              {group.label && <h2 className="mt-2 mb-2 text-sm font-bold text-text-primary">{group.label}</h2>}
              <MyDayList myDay={group.myDay} onOpenSet={setDetailSet} timeZone={timeZone} underDayHeading={!!group.label} dayLabel={group.label || undefined} />
            </div>
          ))}
          </div>
        )}

        {view === 'plan' && (
          <>
        <MarkedNoSet />
        {/* Wide windows: the clash cards sit beside the plan, or the rows share the width when nothing clashes. */}
        <div className={cn(clashPane && 'lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-6')}>
        {showClashes && <PickConflicts groups={openClashes} nowMs={nowMs} />}
        <div className={cn(!clashPane && 'lg:grid lg:grid-cols-[repeat(auto-fit,minmax(min(100%,30rem),1fr))] lg:gap-x-6')}>
        {rows.length === 0 && (
          <EmptyState
            className="lg:col-span-full"
            icon={<CalendarX className="w-9 h-9" aria-hidden="true" />}
            title={clashOnlyEmpty ? COPY.clash.none : 'No matching picks'}
            description={
              clashOnlyEmpty
                ? COPY.clash.noneBody
                : trimmedSearch
                  ? `Nothing matches “${trimmedSearch}”.`
                  : 'No picks in this view.'
            }
            cta={
              clashOnlyEmpty
                ? { label: 'Show all picks', onClick: clearFilters }
                : filtersActive
                  ? { label: 'Clear filters', onClick: clearFilters }
                  : undefined
            }
          />
        )}

        <PlanRows
          rows={rows}
          resetKey={`${effectiveFilter}|${groupMode}|${order}`}
          all={trimmedSearch !== ''}
          keptId={keptId}
          renderRow={(row) => {
          if (row.kind === 'set') {
            return <PicksPlanRow key={row.key} set={row.set} hasClash={clashIds.has(row.set.id)} clashMin={clashMarks.get(row.set.id)?.overlapMin} />;
          }
          const dot = row.priority && (
            <span style={{ color: PRIORITY_STYLE[row.priority].accent }} className="inline-flex">
              <PriorityIcon priority={row.priority} className="w-4 h-4" filled />
            </span>
          );
          const badge = (
            <Badge variant={row.priority ? PRIORITY_STYLE[row.priority].badge : 'count'} className="ml-auto">
              {row.count}
            </Badge>
          );
          if (row.kind === 'subgroup') {
            return (
              <h3 key={row.key} className="lg:col-span-full flex items-center gap-2 mb-2 pb-2 border-b border-border">
                {dot}
                <span className="text-sm font-medium text-text-secondary">{row.label}</span>
                {badge}
              </h3>
            );
          }
          return (
            <h2 key={row.key} className="lg:col-span-full m-0 text-base font-normal">
            <button
              type="button"
              aria-expanded={!row.collapsed}
              aria-label={`${row.label}, ${row.count} ${row.count === 1 ? 'pick' : 'picks'}`}
              onClick={() => toggleCollapsed(row.groupId)}
              className="flex items-center gap-2 w-full min-h-11 mb-1 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2 rounded-xl"
            >
              {dot}
              <span className="text-sm font-bold text-text-primary">{row.label}</span>
              {badge}
              <ChevronDown
                className={`w-4 h-4 text-text-muted transition-transform ${row.collapsed ? '-rotate-90' : ''}`}
                aria-hidden="true"
              />
            </button>
            </h2>
          );
          }}
        >
        <div className="lg:col-span-full">
        <PickBulkActions />
        <ListenList
          sets={pickedSets}
          days={days}
          festivalName={currentFestival.name}
          separator={currentFestival.b2bSeparator}
        />
        </div>
        </PlanRows>
        </div>
        </div>
          </>
        )}
        </div>
        </div>
        <div ref={footRef}>
        <OfflineReadinessCard festivalId={currentFestival.id} className="mt-3" />
        {/* These load after the page paints, so they sit last, below everything they could push down. */}
        <div className="mt-3 empty:hidden">
          {view === 'plan' && <RateNightBanner />}
          <CrewSuggestionStrip />
        </div>
        </div>
      </div>
    </RefreshableView>
  );
}

export default function PicksView() {
  return (
    <>
      <h1 className="sr-only">My picks</h1>
      <RenderErrorBoundary name="picks">
        <PicksViewInner />
      </RenderErrorBoundary>
    </>
  );
}
