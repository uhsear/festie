import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestivalModeStore } from '@festie/shared/stores/festivalModeStore';
import {
  usePicks,
  useCanPick,
  useFestival,
  useDayClashes,
  usePickClear,
  useViewAs,
  useCrew,
  useCurrentFestivalCrew,
} from '@festie/shared/hooks';
import { Priority } from '@festie/shared/types';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import {
  artistDisplayName,
  festivalLoadState,
  searchOtherDays,
  GRID_ZOOM_LEVELS,
  defaultZoomIndex,
  buildGridCrewAvatarsBySet,
  lineupReplacesEmptyState,
  dayTimesNotOut,
  gridTimesOff,
  type GridCrewProfile,
} from '@festie/shared/utils';
import RefreshableView from '../components/layout/RefreshableView';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import TimelineSkeleton from '../components/ui/skeletons/TimelineSkeleton';
import TimelineGrid from '../components/features/TimelineGrid';
import FestivalLoadError from '../components/features/FestivalLoadError';
import StaleNote from '../components/crew/StaleNote';
import EmptyState from '../components/ui/EmptyState';
import ScheduleEmptyState from '../components/features/ScheduleEmptyState';
import OtherDayMatches from '../components/features/OtherDayMatches';
import TBASection from '../components/timeline/TBASection';
import AnnouncedLineup from '../components/features/AnnouncedLineup';
import TimelineLegend from '../components/timeline/TimelineLegend';
import LowPowerIndicator from '../components/features/LowPowerIndicator';
import GridToolbar from '../components/grid/GridToolbar';
import LockscreenEntry from '../components/features/LockscreenEntry';
import { useGridExport } from '../components/grid/useGridExport';
import { useListQuery } from '../hooks/useListQuery';
import { useTimelineFilters } from '../hooks/useTimelineFilters';
import { useTimelineViewport } from '../hooks/useTimelineViewport';
import { useNowIndicator } from '../hooks/useNowIndicator';
import { useScrollProgress } from '../hooks/useScrollProgress';
import { useNow } from '../hooks/useSetStatus';
import { useStageColor } from '../hooks/useStageColor';
import { useAnnouncedLineup } from '@festie/shared/hooks/useAnnouncedLineup';
import { CalendarX, Music, SlidersHorizontal } from 'lucide-react';
import { COPY } from '@festie/shared/constants';
import { CONCEPT_ICON } from '../lib/conceptIcons';
import { cn } from '../lib/utils';
import { useUndoNotifier } from '../hooks/useUndoNotifier';
import { useToast } from '../lib/toastContext';

const JumpToNowIcon = CONCEPT_ICON.jumpToNow;

// A reader who scrolled away is left alone this long before the clock pulls back to now.
const USER_SCROLL_HOLD_MS = 120_000;

export default function GridView() {
  return (
    <>
      <h1 className="sr-only">{COPY.grid.title}</h1>
      <RenderErrorBoundary name="grid">
        <GridViewInner />
      </RenderErrorBoundary>
    </>
  );
}

function GridViewInner() {
  const canPick = useCanPick();
  const days = useFestivalStore((state) => state.days);
  const sets = useFestivalStore((state) => state.sets);
  const lineupLoading = useFestivalStore((state) => state.isLoading);
  const searchQuery = useListQuery();
  const setSelectedDay = useFestivalStore((state) => state.setSelectedDay);
  const setActiveStages = useFestivalStore((state) => state.setActiveStages);
  const setDetailSet = useUIStore((state) => state.setDetailSet);
  // Low-power mode backs off the per-tick auto-scroll-to-now (an aggressive,
  // battery-costing reflow loop). The manual "Now" button stays available.
  const lowPowerMode = useFestivalModeStore((state) => state.lowPowerMode);
  const { getMyPick, getOtherPicks, savePick } = usePicks();
  const { getCrewScopedOtherPicks } = useCrew();
  const hasActiveCrew = !!useCurrentFestivalCrew();
  const allProfiles = useFestivalStore((state) => state.allProfiles);
  const clearPick = usePickClear(useUndoNotifier());
  const { toast } = useToast();
  const { getStageColor: getStageColorRaw } = useFestival(searchQuery);
  const getStageColor = useStageColor(getStageColorRaw);

  const {
    currentFestival,
    stages,
    selectedDay,
    visibleStages,
    allDaySets,
    timedSets,
    timelessSets,
    timeBounds,
  } = useTimelineFilters(searchQuery);

  // With an active crew: crew-scoped avatars only (same accessor as the set sheet). Without one: the plain count, as before.
  const crewBySet = useMemo(
    () =>
      buildGridCrewAvatarsBySet(
        timedSets.map((s) => s.id),
        { hasActiveCrew, getCrewPicks: getCrewScopedOtherPicks, getOtherPicks },
        allProfiles as GridCrewProfile[],
      ),
    [timedSets, hasActiveCrew, getCrewScopedOtherPicks, getOtherPicks, allProfiles],
  );

  // Matches on the other days, so a search that finds nothing here says where the artist plays.
  const otherDayGroups = useMemo(
    () => (searchQuery.trim() ? searchOtherDays(sets, searchQuery, selectedDay, stages) : []),
    [sets, searchQuery, selectedDay, stages],
  );
  const dayLabels = useMemo(
    () => Object.fromEntries((days ?? []).map((d) => [d.dayIndex, d.label || d.date])) as Record<number, string>,
    [days],
  );

  const announced = useAnnouncedLineup(useNow());

  const { vpW } = useTimelineViewport();
  const { nowIndicator, gridRef, scrollToNow } = useNowIndicator(timeBounds, selectedDay);
  const { count: clashCount, marks: clashMarks, picked } = useDayClashes();
  const { target: viewAsTarget } = useViewAs();
  const navigate = useNavigate();
  const { exporting, exportGrid } = useGridExport(
    gridRef,
    selectedDay,
    days?.[selectedDay]?.label ?? `day-${selectedDay + 1}`,
  );

  // Same gutter rule as TimelineGrid, so snapped columns land beside the time labels.
  const gutterW = vpW <= 430 ? 52 : 70;
  const [zoom, setZoom] = useState(() => defaultZoomIndex(window.innerWidth));
  const rowHeight = Math.round((GRID_ZOOM_LEVELS[zoom] ?? GRID_ZOOM_LEVELS[0]) * 15);

  // R11: scroll-driven aqua beam in the left gutter. The hook updates a
  // --scroll-progress custom property on the beam itself (fallback path);
  // modern engines fill the beam natively via animation-timeline: scroll().
  const { ref: scrollRef, varsRef: beamRef, handleScroll: handleBeamScroll } = useScrollProgress<HTMLDivElement>();

  // --- Live mode -----------------------------------------------------------
  // A 60s shared-clock tick drives the auto-scroll.
  // Fully offline-native: reads only cached sets + the local clock, never the
  // network. Set-time math comes from the SHARED getSetTimeBounds (TZ-safe,
  // post-midnight rollover) — never a local parseSetMs. Shares the single
  // module-level clock (useNow) with every SetCard instead of a second interval.
  const nowMs = useNow();

  // Track active user scrolling so the tick-driven auto-scroll never fights a
  // user who is reading another part of the timeline. Any scroll on the
  // container arms the flag for 2 min; while armed, the tick won't yank the view.
  const recentlyScrolledRef = useRef(false);
  const scrollArmTimerRef = useRef<number | null>(null);

  const handleUserScroll = useCallback(() => {
    recentlyScrolledRef.current = true;
    if (scrollArmTimerRef.current !== null) window.clearTimeout(scrollArmTimerRef.current);
    scrollArmTimerRef.current = window.setTimeout(() => {
      recentlyScrolledRef.current = false;
    }, USER_SCROLL_HOLD_MS);
  }, []);

  useEffect(
    () => () => {
      if (scrollArmTimerRef.current !== null) window.clearTimeout(scrollArmTimerRef.current);
    },
    [],
  );

  // Keep the time in the middle of the view in place across a zoom change.
  const zoomAnchorRef = useRef<number | null>(null);
  const handleZoom = useCallback(
    (next: number) => {
      const el = scrollRef.current;
      if (el && el.scrollHeight > 0) zoomAnchorRef.current = (el.scrollTop + el.clientHeight / 2) / el.scrollHeight;
      setZoom(Math.max(0, Math.min(GRID_ZOOM_LEVELS.length - 1, next)));
    },
    [scrollRef],
  );
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const frac = zoomAnchorRef.current;
    zoomAnchorRef.current = null;
    if (!el || frac === null) return;
    el.scrollTop = frac * el.scrollHeight - el.clientHeight / 2;
    handleUserScroll();
  }, [rowHeight, scrollRef, handleUserScroll]);

  const openClashes = useCallback(() => navigate({ to: '/picks', hash: 'clashes' }), [navigate]);

  // Auto-scroll to now on each tick — but only when the user isn't actively
  // scrolling and a now-line exists for the current day.
  useEffect(() => {
    if (lowPowerMode) return; // back off the auto-scroll loop to save battery
    if (nowIndicator === null) return;
    if (recentlyScrolledRef.current) return;
    const id = window.requestAnimationFrame(() => {
      if (!recentlyScrolledRef.current) scrollToNow();
    });
    return () => window.cancelAnimationFrame(id);
  }, [nowMs, nowIndicator, scrollToNow, lowPowerMode]);

  const handleSavePick = useCallback(
    async (setId: string, priority: string | null) => {
      if (!currentFestival) return;
      if (priority === null) {
        const found = allDaySets.find((s) => s.id === setId);
        clearPick(setId, found ? artistDisplayName(found, currentFestival.b2bSeparator) : 'pick');
        return;
      }
      try {
        await savePick(currentFestival.id, setId, priority as Priority);
      } catch (err) {
        // Grid and TBA cells show no failed chip, so a failed save (first-pick join included) toasts.
        toast(mapErrorToUserMessage(err, "Couldn't save your pick. Try again."), 'error');
      }
    },
    [currentFestival, savePick, clearPick, allDaySets, toast],
  );

  const loadState = useFestivalStore((s) => festivalLoadState(s));
  const refreshFailed = useFestivalStore((s) => s.refreshFailed);
  const selectFestival = useFestivalStore((s) => s.selectFestival);
  if (!currentFestival) {
    if (loadState === 'error') return <FestivalLoadError />;
    if (loadState === 'loading') return <TimelineSkeleton />;
    return (
      <EmptyState
        icon={<CalendarX className="w-12 h-12" aria-hidden="true" />}
        title={COPY.festivalLoad.noneTitle}
        description={COPY.grid.chooseFestival}
      />
    );
  }

  // The lineup lives in a zustand store, not react-query, so a pull reloads the store.
  const refreshable = { onRefresh: () => selectFestival(currentFestival.id), className: 'timeline-view' };

  // Sets still in flight: a skeleton, not "No sets scheduled".
  if (lineupLoading && !sets?.length) return <TimelineSkeleton />;

  const otherDayMatches =
    otherDayGroups.length > 0 ? (
      <OtherDayMatches
        groups={otherDayGroups}
        dayLabels={dayLabels}
        stages={stages}
        b2bSeparator={currentFestival.b2bSeparator}
        onSelectDay={setSelectedDay}
      />
    ) : undefined;

  // Filters left only untimed sets. The "times aren't out yet" copy fits only when the whole day has no times.
  if (timedSets.length === 0 && timelessSets.length > 0) {
    const timesNotOut = dayTimesNotOut(currentFestival, days, (sets ?? []).filter((s) => s.dayIndex === selectedDay));
    return (
      <RefreshableView {...refreshable}>
        <div
          className="relative flex flex-col overflow-auto h-full [-webkit-overflow-scrolling:touch] overscroll-contain"
          role="region"
          aria-label={COPY.grid.regionLabel}
          data-scroll-sentinel
        >
          <TBASection
            className="flex-1 mb-5"
            allTba={timesNotOut}
            sets={timelessSets}
            stages={stages}
            getMyPick={getMyPick}
            getOtherPicks={getOtherPicks}
            canPick={canPick}
            currentFestival={currentFestival}
            getStageColor={getStageColor}
            onSavePick={handleSavePick}
            onOpenDetail={setDetailSet}
          />
          {otherDayMatches && <div className="max-sm:px-4 max-md:px-6 pb-5">{otherDayMatches}</div>}
          <AnnouncedLineup model={announced} className="mt-5 max-sm:mx-4 max-md:mx-6" />
        </div>
      </RefreshableView>
    );
  }

  // The announced lineup stands in for "No sets scheduled for this day" only when the day has no sets at all.
  if (lineupReplacesEmptyState(announced, searchQuery)) {
    return (
      <RefreshableView {...refreshable}>
        <div
          className="relative overflow-auto h-full [-webkit-overflow-scrolling:touch] overscroll-contain pt-4"
          role="region"
          aria-label={COPY.grid.regionLabel}
          data-scroll-sentinel
        >
          <AnnouncedLineup model={announced} className="mt-5 max-sm:mx-4 max-md:mx-6" />
        </div>
      </RefreshableView>
    );
  }

  const timesOff = !!timeBounds && gridTimesOff(timeBounds.totalSlots);
  if (!allDaySets.length || !timeBounds || timeBounds.totalSlots <= 0 || timesOff) {
    return (
      <RefreshableView {...refreshable}>
        {allDaySets.length ? (
          // Sets exist but the day cannot be drawn: wrong end times make a huge span, so say that and offer Cards.
          <EmptyState
            icon={<Music className="w-9 h-9" aria-hidden="true" />}
            title={timesOff ? COPY.grid.timesOffTitle : COPY.grid.noSetsTitle}
            description={timesOff ? COPY.grid.timesOffBody : COPY.grid.noSetsBody}
            cta={timesOff ? { label: COPY.grid.openCards, onClick: () => navigate({ to: '/cards' }) } : undefined}
          />
        ) : (
          <ScheduleEmptyState
            dayLabel={days?.[selectedDay]?.label ?? COPY.schedule.thisDay}
            dayFallback={
              sets?.length
                ? { title: COPY.grid.noSetsTitle, description: COPY.grid.noSetsBody }
                : { title: COPY.grid.lineupNotOutTitle, description: COPY.grid.lineupNotOutBody, illustration: 'lineup' }
            }
            otherDayMatches={otherDayMatches}
          />
        )}
        {/* A search lists the matching announced acts under the set results, even when no set matches. */}
        {!allDaySets.length && searchQuery.trim() ? <AnnouncedLineup model={announced} className="mt-5 max-sm:mx-4 max-md:mx-6" /> : null}
      </RefreshableView>
    );
  }

  if (!visibleStages.length) {
    // No stages at all is not a filter: "Show all stages" would do nothing, so send the person to Cards.
    if (!stages.length) {
      return (
        <RefreshableView {...refreshable}>
          <EmptyState
            icon={<Music className="w-9 h-9" aria-hidden="true" />}
            title={COPY.grid.noStagesTitle}
            description={COPY.grid.noStagesBody}
            cta={{ label: COPY.grid.openCards, onClick: () => navigate({ to: '/cards' }) }}
          />
        </RefreshableView>
      );
    }
    return (
      <RefreshableView {...refreshable}>
        <EmptyState
          icon={<SlidersHorizontal className="w-9 h-9" aria-hidden="true" />}
          title={COPY.grid.stagesFilteredTitle}
          description={COPY.grid.stagesFilteredBody}
          cta={{ label: COPY.grid.showAllStages, onClick: () => setActiveStages([]) }}
        />
      </RefreshableView>
    );
  }

  return (
    <RefreshableView {...refreshable}>
      <div
        ref={scrollRef}
        onScroll={() => {
          handleUserScroll();
          handleBeamScroll();
        }}
        className="timeline-scroll relative overflow-auto h-full [-webkit-overflow-scrolling:touch] overscroll-contain [scroll-snap-type:both_proximity]"
        // shortcut: 40px approximates the two-line sticky stage header; measure it if snapped hours land under it
        style={{ scrollPaddingLeft: `max(${gutterW}px, 2.75rem)`, scrollPaddingTop: 40 }}
        role="region"
        aria-label={COPY.grid.regionLabel}
        data-scroll-sentinel
      >
        {/* R11 — full-height content wrapper so the beam's % height resolves
            against scroll content, not the viewport. The beam fills top→current
            scroll position in the left gutter. */}
        <div className="timeline-content relative min-h-full max-w-[1440px] mx-auto">
          <div ref={beamRef} className="timeline-beam" aria-hidden="true" />
          {/* Not sticky: it scrolls away so the stage header row owns the top edge (stage names stay visible).
              Its own snap point keeps the proximity snap on the hour rows from pinning it out of view at scrollTop 0.
              z-30: sticky traps the toolbar's fixed zoom and share cluster in this box, so the box itself must paint above the tiles and gutter. */}
          <div className="bg-bg-sticky [scroll-snap-align:start_none] sticky left-0 z-30">
            <StaleNote show={refreshFailed} onRetry={() => selectFestival(currentFestival.id)} />
            <div className="flex items-center justify-between gap-2 flex-wrap px-3">
              <TimelineLegend />
              <div className="flex items-center gap-1.5 flex-wrap py-0.5">
                <GridToolbar
                  clashCount={clashCount}
                  pickedCount={picked}
                  viewAsOn={viewAsTarget !== null}
                  onShowClash={openClashes}
                  zoom={zoom}
                  onZoom={handleZoom}
                  exporting={exporting}
                  onExport={exportGrid}
                />
                <LockscreenEntry />
                <LowPowerIndicator />
              </div>
            </div>
          </div>
          <TimelineGrid
            visibleStages={visibleStages}
            timedSets={timedSets}
            timeBounds={timeBounds}
            selectedDay={selectedDay}
            rowHeight={rowHeight}
            vpW={vpW}
            nowIndicator={nowIndicator}
            clashMarks={clashMarks}
            canPick={canPick}
            currentFestival={currentFestival}
            gridRef={gridRef}
            getMyPick={getMyPick}
            crewBySet={crewBySet}
            getStageColor={getStageColor}
            onSetClick={setDetailSet}
            onSavePick={handleSavePick}
          />

          {nowIndicator !== null && (
            <button
              type="button"
              className={cn(
                'fixed right-[calc(1rem+var(--nav-rail-w,0px))]',
                'bottom-[calc(var(--bottom-nav-h,88px)+8px+env(safe-area-inset-bottom,0px))]',
                // With large text on a phone even the icon does not fit beside the zoom and share pill, so it sits above it.
                'max-[14.5rem]:bottom-[calc(var(--bottom-nav-h,88px)+8px+env(safe-area-inset-bottom,0px)+3.5rem)]',
                'lg:bottom-6',
                'inline-flex items-center gap-1.5',
                'px-3.5 py-2.5 rounded-full',
                'bg-accent-aqua',
                'text-[var(--text-on-light-accent)]',
                'border-none text-[length:var(--font-size-14)] font-bold tracking-[var(--letter-spacing-caps)]',
                'cursor-pointer z-30 min-h-11',
                'shadow-[var(--shadow-glow-aqua),0_1px_3px_rgba(0,0,0,0.25)]',
                'transition-[scale,box-shadow] duration-(--duration-med)',
                'ease-out',
                'hover:shadow-[0_8px_24px_var(--color-aqua-a4),0_1px_4px_rgba(0,0,0,0.3)]',
                'press-scale',
              )}
              aria-label={COPY.jumpToNow.a11y}
              onClick={scrollToNow}
            >
              <JumpToNowIcon aria-hidden="true" className="w-4 h-4" />
              {/* Icon only below 360px (in rem, so also with large text): the label would run under the zoom and share pill on the same line. */}
              <span className="max-[22.49rem]:sr-only">{COPY.jumpToNow.label}</span>
            </button>
          )}

          {timelessSets.length > 0 && (
            <TBASection
              sets={timelessSets}
              stages={stages}
              getMyPick={getMyPick}
              getOtherPicks={getOtherPicks}
              canPick={canPick}
              currentFestival={currentFestival}
              getStageColor={getStageColor}
              onSavePick={handleSavePick}
              onOpenDetail={setDetailSet}
            />
          )}
          <AnnouncedLineup model={announced} className="mt-5 max-sm:mx-4 max-md:mx-6" />
        </div>
      </div>
    </RefreshableView>
  );
}
