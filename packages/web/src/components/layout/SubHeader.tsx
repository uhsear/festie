import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useLocation } from '@tanstack/react-router';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestival } from '@festie/shared/hooks';
import {
  festivalStatus,
  hasAnyPickOrMark,
  toggleGenreFilter,
  toggleHiddenDay,
  toggleStageFilter,
  festivalGenres,
  spotifyAttributionFor,
  visibleDayIndexes,
  festivalTimeLabel,
  fmtZonedClock,
  formatDayChip,
  logicalDayIndexAt,
  resolveFestivalTimeZone,
  resolveStageColor,
  SCHEDULE_GROUP_BYS,
  setTimesPending,
} from '@festie/shared/utils';
import { getStageBadgeStyle } from '../ui/StageBadge';
import { useHaptics } from '../../hooks/useHaptics';
import { useNow } from '../../hooks/useSetStatus';
import { Filter, X } from 'lucide-react';
import { DISCOVER_COPY, FESTIVAL_STATUS_LABEL, genreChipLabel } from '@festie/shared/constants';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import { cn } from '../../lib/utils';
import CountBadge from '../ui/CountBadge';
import Input from '../ui/Input';
import ScrollRow from '../ui/ScrollRow';
import Skeleton from '../ui/Skeleton';
import LowPowerIndicator from '../features/LowPowerIndicator';
import ScheduleStatusLine from '../features/ScheduleStatusLine';
import SpotifyAttribution from '../features/SpotifyAttribution';
import FestivalPicker from './FestivalPicker';
import ScheduleViewSwitcher, { isSchedulePath } from './ScheduleViewSwitcher';
import ScheduleResultsRow from './ScheduleResultsRow';

const FESTIVAL_MODE_PATH = '/festival-mode';

// Routes that carry the festival/day/stage controls. Anything else (admin, 404)
// gets no schedule chrome; AppShell already hides it on account/crew; /festival-mode gets a title only.
const SUB_HEADER_PATHS = ['/', '/cards', '/timeline', '/grid', '/picks', '/wrap', '/compare', '/crew-plan', '/map', '/caught', '/rate'];

interface SubHeaderProps {
  /** Show only day tabs (no stage chips or search). Used on /picks and /compare. */
  dayOnly: boolean;
  /** Show only festival selector (no day tabs, stage chips, or search). Used on /wrap. */
  festivalOnly: boolean;
}

const PicksIcon = CONCEPT_ICON.picks;
const NO_GENRES: string[] = [];

export default function SubHeader({ dayOnly, festivalOnly }: SubHeaderProps) {
  const theme = useUIStore((s) => s.theme);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const stages = useFestivalStore((s) => s.stages);
  const days = useFestivalStore((s) => s.days);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const activeStages = useFestivalStore((s) => s.activeStages);
  const searchQuery = useFestivalStore((s) => s.searchQuery);
  const setSelectedDay = useFestivalStore((s) => s.setSelectedDay);
  const setActiveStages = useFestivalStore((s) => s.setActiveStages);
  const sets = useFestivalStore((s) => s.sets);
  const activeGenres = useFestivalStore((s) => s.activeGenres) ?? NO_GENRES;
  const setActiveGenres = useFestivalStore((s) => s.setActiveGenres);
  const setSearchQuery = useFestivalStore((s) => s.setSearchQuery);
  const hiddenDays = useFestivalStore((s) => s.hiddenDays);
  const setHiddenDays = useFestivalStore((s) => s.setHiddenDays);
  const currentProfile = useFestivalStore((s) => s.currentProfile);
  const user = useAuthStore((s) => s.user);
  const isLoading = useFestivalStore((s) => s.isLoading);
  const festivals = useFestivalStore((s) => s.festivals);
  const festivalsLoaded = useFestivalStore((s) => s.festivalsLoaded);
  const loadError = useFestivalStore((s) => s.error);
  const onlyMine = useFestivalStore((s) => s.onlyMine);
  const setOnlyMine = useFestivalStore((s) => s.setOnlyMine);
  const groupBy = useFestivalStore((s) => s.scheduleGroupBy) ?? 'time';
  const setGroupBy = useFestivalStore((s) => s.setScheduleGroupBy);
  const { getStageColor: getStageColorRaw } = useFestival();
  // Map shared's platform-neutral fallback sentinel to the web muted CSS var.
  const getStageColor = useCallback(
    (stageId: string) => resolveStageColor(getStageColorRaw(stageId), 'var(--color-text-muted)'),
    [getStageColorRaw],
  );
  const { select: selectHaptic } = useHaptics();
  // Below md the search box and every filter fold behind one Filters button; md+ folds only genres and Days I'm going.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const { pathname } = useLocation();
  const onSchedulePath = isSchedulePath(pathname);
  // Hidden days only apply on the Lineup views; /picks and the rest list every day.
  const visibleDays = onSchedulePath
    ? visibleDayIndexes(days.length, hiddenDays, selectedDay)
    : days.map((_, i) => i);

  const handleDaySelect = useCallback(
    (dayIndex: number) => {
      selectHaptic();
      setSelectedDay(dayIndex);
    },
    [selectHaptic, setSelectedDay],
  );

  const handleStageToggle = useCallback(
    (stageId: string) => {
      selectHaptic();
      setActiveStages(
        toggleStageFilter(
          activeStages,
          stages.map((st) => st.id),
          stageId,
        ),
      );
    },
    [activeStages, stages, setActiveStages, selectHaptic],
  );

  // Same logical-day rule as selectFestival: 06:00 in the festival zone, so a 1 AM clock is still the previous night.
  const nowMs = useNow();
  const timeZone = resolveFestivalTimeZone(currentFestival);
  const todayIndex = logicalDayIndexAt(days, nowMs, timeZone);
  const timeLabel = festivalTimeLabel(timeZone, nowMs);

  const showDayTabs = !festivalOnly && currentFestival && days.length > 0;
  const showStageFilter = !dayOnly && !festivalOnly && currentFestival && stages.length > 0;
  const showSearch = !dayOnly && !festivalOnly;
  // Only the Lineup views filter by picks: /picks lists only picks, and /compare, /wrap and /crew-plan ignore the filter.
  const showMyPicks = !festivalOnly && !!currentFestival && !!currentProfile && onSchedulePath;
  // Profile still loading for a signed-in user: hold the My picks chip's place so it does not pop in.
  const showMyPicksSkeleton =
    !festivalOnly && !!currentFestival && !!user && !currentProfile && isLoading && onSchedulePath;
  const canFilterMine = hasAnyPickOrMark(currentProfile?.picks, currentProfile?.interests);
  // Until the festival list answers and one is picked. A finished load with no festival, or a failed one, is not pending.
  const festivalPending = !currentFestival && !loadError && (!festivalsLoaded || festivals.length > 0);
  // CLS: while the festival is pending, reserve the day-tab and
  // stage-chip rows' height with skeletons instead of letting them pop in
  // once data lands (was growing the sub-header 1 -> 2-3 rows post-paint).
  const showDaySkeleton = !festivalOnly && festivalPending;
  const showStageSkeleton = !dayOnly && !festivalOnly && festivalPending;
  // Pass the store's days array — the currentFestival payload carries neither
  // startDate/endDate nor embedded days, so without it festivalStatus returns
  // null and the pill never renders.
  const genreChips = useMemo(() => festivalGenres(sets ?? []), [sets]);
  const showGenreFilter = !!showStageFilter && genreChips.length > 0;
  // The genre chips come from Spotify, so the filter carries the attribution (Spotify Developer Policy II.4).
  const genreAttribution = useMemo(() => spotifyAttributionFor((sets ?? []).flatMap((set) => set.artists ?? [])), [sets]);
  const showFold = showSearch || !!showStageFilter;
  // Group by only changes the Cards view, so only that view lists it.
  const showGroupBy = pathname === '/' || pathname === '/cards';
  // From md up the stage chips stay in view; only genres and Days I'm going fold behind Filters, so the schedule keeps the screen.
  const showDaysGoing = onSchedulePath && days.length > 1;
  const hasWideFold = showGenreFilter || showDaysGoing;
  const filterCount = Number(activeStages.length > 0) + Number(activeGenres.length > 0) + Number(onlyMine) + Number(searchQuery !== '');
  const currentStatus = currentFestival ? festivalStatus(currentFestival, days) : null;

  // Now & Next carries no controls: the festival name is its page title, so the lead object owns the surface.
  if (pathname === FESTIVAL_MODE_PATH) {
    // While pending, hold the bar's height so <main> does not move when the title arrives.
    if (!currentFestival && !festivalPending) return null;
    return (
      <section aria-label="Festival title and clock" aria-hidden={festivalPending ? true : undefined} className="px-6 py-2 [@media(max-height:480px)_and_(orientation:landscape)]:py-1 border-b border-border bg-[var(--color-bg-chrome)] shrink-0 min-w-0">
        {/* Same column as the page below (festival-mode PAGE), so the title and the content share one left edge. */}
        <div className="flex w-full min-w-0 max-w-[560px] lg:max-w-5xl mx-auto items-center justify-between gap-3">
          {currentFestival ? (
            <h1 className="type-title text-text-primary break-words min-w-0" data-testid="festival-mode-title">
              {currentFestival.name}
            </h1>
          ) : (
            <span className="type-title min-w-0">{'\u00a0'}</span>
          )}
          <div className={cn('flex items-center gap-2 shrink-0', festivalPending && 'invisible')}>
            <LowPowerIndicator />
            <div className="flex flex-col items-end" role="group" aria-label="Festival time">
              <span className="type-numeral text-text-secondary">{fmtZonedClock(nowMs, timeZone)}</span>
              {timeLabel && <span className="type-caption text-text-muted">{timeLabel}</span>}
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (!SUB_HEADER_PATHS.includes(pathname)) return null;

  return (
    <div>
      <nav
        className={cn(
          'sub-header',
          // Density: compact (tighter) on <640px, comfortable on desktop. px-6 is the page gutter, so the chrome and the content below share one left edge.
          'flex items-center px-6 py-2 gap-[var(--space-3)]',
          'sm:py-3 sm:gap-[var(--space-6)]',
          // Short landscape phones: tighten the rows so the schedule keeps the height.
          '[@media(max-height:480px)_and_(orientation:landscape)]:py-1 [@media(max-height:480px)_and_(orientation:landscape)]:gap-y-1',
          'bg-[var(--color-bg-chrome)] backdrop-saturate-150 backdrop-blur-sm',
          'border-b border-border flex-wrap shrink-0',
          // --space-9 never existed in the scale (invalid var -> column-gap
          // silently dropped); --space-8 (2rem) is the nearest real step.
          'sm:[column-gap:var(--space-8)]',
          // md up the rows are planned (see the breaks below), so the gaps tighten to fit.
          'md:[column-gap:var(--space-4)] md:[row-gap:var(--space-2)]',
          '[backdrop-filter:saturate(150%)_blur(12px)]',
          '[box-shadow:0_1px_0_var(--color-overlay-1)]',
        )}
        aria-label="Festival view controls"
      >
        {/* Festival selector */}
        <FestivalPicker />

        {/* Festival status pill — moved out of the (truncatable) option text
            so long festival names don't push "· Live" off the visible edge. */}
        {currentStatus && (
          <span
            className={cn(
              // 12px, because the 10px micro role is unreadable for a status the user needs.
              'type-micro !text-[length:var(--font-size-12)] inline-block shrink-0 rounded-full px-2 py-1',
              // Live reads the `live` token group (OD-3).
              currentStatus === 'ongoing' && 'bg-live-fill text-[var(--text-on-light-accent)]',
              currentStatus === 'upcoming' && 'border border-[var(--color-aqua-a4)] text-accent-aqua',
              currentStatus === 'past' && 'bg-[var(--color-bg-input)] text-text-secondary',
            )}
            data-testid="festival-status-pill"
          >
            {FESTIVAL_STATUS_LABEL[currentStatus]}
          </span>
        )}

        {onSchedulePath && <ScheduleViewSwitcher className="ml-0 max-md:order-3" />}

        {/* No box of its own: the day rail and the Filters button join the nav's flex lines, so `order` can place each one. */}
        <div className="contents">
        {showFold && (
          <>
            <button
              type="button"
              className={cn(
                // Row 2 from md up, beside Search, so row 1 keeps its width for the day chips; with the view switch below md.
                'relative order-2 inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold min-h-[44px]',
                !hasWideFold && 'md:hidden',
                'cursor-pointer border-2 border-border text-text-secondary',
                'transition-[scale] duration-(--duration-med) ease-(--ease-out) press-scale',
                'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
              )}
              aria-expanded={filtersOpen}
              aria-controls="subheader-filters"
              aria-label={filterCount > 0 ? `Filters (${filterCount})` : 'Filters'}
              title="Filters"
              onClick={() => {
                selectHaptic();
                setFiltersOpen((v) => !v);
              }}
            >
              <Filter className="w-4 h-4" aria-hidden="true" />
              <span className="max-sm:hidden md:hidden" aria-hidden="true">Filters</span>
              {filterCount > 0 && (
                <CountBadge tone="solid" aria-hidden="true">
                  {filterCount}
                </CountBadge>
              )}
            </button>
          </>
        )}

        {/* Day tabs */}
        {showDaySkeleton && (
          <div
            className="day-tabs flex gap-[var(--space-3)] overflow-x-auto scrollbar-hide min-w-0 max-md:order-1 max-md:w-full md:flex-[1_1_auto]"
            aria-hidden="true"
          >
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-[44px] w-[72px] rounded-full shrink-0" />
            ))}
          </div>
        )}

        {showDayTabs && (
          <div
            className={cn(
              // The time-zone label wraps under the chips on a narrow row instead of being cut off.
              'day-tabs-scroll relative min-w-0 flex flex-wrap items-center gap-x-[var(--space-3)] gap-y-1',
              // Below md the day rail owns the second chrome row.
              'max-md:order-1 max-md:w-full',
              // From md up the rail asks for the width of its whole chip set, so it wraps to a row of its own before a chip is cut,
              // and scrolls (with a fade) only when the set is wider than the nav itself.
              'md:flex-[1_1_auto]',
            )}
          >
            <ScrollRow
              label="Festival days"
              selectedKey={selectedDay}
              className="max-w-full max-md:w-full"
              trackClassName="snap-x snap-proximity scroll-smooth"
            >
              {/* w-max sizes the row to its chips; below md min-w-full stretches a row that fits across the rail. */}
              <div className="flex gap-[var(--space-3)] w-max max-md:min-w-full">
              {/* Equal cells: every column takes the widest day chip's width, or an even share of the stretched row. */}
              <div className="day-chip-grid grid grid-flow-col auto-cols-fr gap-[var(--space-3)] flex-1">
              {visibleDays.map((i) => {
                const day = days[i];
                if (!day) return null;
                const isActive = selectedDay === i;
                const isToday = i === todayIndex;
                const chip = formatDayChip(day);
                return (
                  <button
                    key={day.id || i}
                    className={cn(
                      'day-tab-underline',
                      'py-1.5 px-3 rounded-full cursor-pointer leading-tight',
                      'whitespace-nowrap snap-center min-h-[44px] min-w-[64px] inline-flex flex-col items-center justify-center',
                      'transition-[background,color,border-color,box-shadow,scale] duration-(--duration-med) ease-(--ease-out)',
                      'press-scale',
                      'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2 focus-visible:border-accent-aqua',
                      isActive
                        ? [
                            'active',
                            // Accent rule: aqua = selection/primary, dark ink = text.onLightAccent.
                            // No glow: the scroller clips a shadow into a hard-edged rectangle, and the fill already marks the day.
                            'bg-day-tab-active text-[var(--text-on-light-accent)] border-day-tab-active font-bold',
                          ]
                        : 'bg-bg-card border border-border-light text-text-secondary',
                    )}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleDaySelect(i)}
                  >
                    <span className="inline-flex items-center gap-1.5 text-[length:var(--font-size-14)] font-semibold">
                      {isToday && (
                        <span
                          className={cn(
                            'inline-block w-1.5 h-1.5 rounded-full',
                            isActive ? 'bg-[var(--text-on-light-accent)]' : 'bg-accent-aqua',
                          )}
                          aria-hidden="true"
                        />
                      )}
                      {chip.short}
                    </span>
                    {/* The space keeps the accessible name "Sat Nov 28", the visible text; a flex column does not render it. */}
                    {chip.date && (
                      <>
                        {' '}
                        <span className="text-[length:var(--font-size-12)] font-medium">{chip.date}</span>
                      </>
                    )}
                    {isToday && <span className="sr-only">, today</span>}
                  </button>
                );
              })}
              </div>
              {/* Outside the equal-width share, so its longer label does not widen every day chip. */}
              {onSchedulePath && hiddenDays.length > 0 && (
                <button
                  type="button"
                  className={cn(
                    'py-1.5 px-3 rounded-full text-[length:var(--font-size-14)] font-semibold cursor-pointer',
                    'shrink-0 whitespace-nowrap snap-center min-h-[44px] min-w-[64px] inline-flex items-center justify-center',
                    'bg-bg-card border border-border-light text-text-secondary',
                    'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                  )}
                  aria-label={`+${hiddenDays.length} hidden ${hiddenDays.length === 1 ? 'day' : 'days'}, show all`}
                  onClick={() => {
                    selectHaptic();
                    setHiddenDays([]);
                  }}
                >
                  {`+${hiddenDays.length} hidden`}
                </button>
              )}
              </div>
            </ScrollRow>
            {timeLabel && <span className="shrink-0 whitespace-nowrap text-xs text-text-muted">{timeLabel}</span>}
          </div>
        )}

        </div>

        {(currentProfile || onSchedulePath) && (
          <ScheduleStatusLine showFreshness={onSchedulePath && !setTimesPending(sets)} className="max-md:order-4 md:order-3 md:max-xl:order-5" />
        )}

        {/* md up: a full-width zero-height line between row 1 (picker, status pill, view, day chips, and from xl Group by) and row 2 (Filters, search, My picks, Group by below xl, and from xl the stage chips and status; below xl those two take row 3). A flex line never shrinks below zero, so the two row gaps around it stay. */}
        {/* Only when there is a row 2: festival-only and day-only pages have just the status line there, which sits on row 1. */}
        {!dayOnly && !festivalOnly && (
          <>
            <div
              aria-hidden="true"
              data-testid="subheader-row-break"
              className="hidden md:order-1 md:block md:h-0 md:basis-full"
            />

            {/* Below xl the stage chips and the status line take a third row of their own, so a long stage list never runs into the status. */}
            <div
              aria-hidden="true"
              data-testid="subheader-row-break-2"
              className="hidden md:max-xl:order-3 md:max-xl:block md:max-xl:h-0 md:max-xl:basis-full"
            />
          </>
        )}

        {/* md:contents keeps desktop layout identical; below md the wrapper folds. */}
        <div
          id="subheader-filters"
          className={cn('md:contents max-md:w-full max-md:min-w-0 max-md:order-5 empty:hidden', showFold && !filtersOpen && 'max-md:hidden')}
        >
        {/* Artist search. Inside the filters wrapper: below md it folds behind Filters; from md up the wrapper is `contents`, so it shares the day-tab row. */}
        {showSearch && (
          <div
            id="subheader-search"
            ref={searchBoxRef}
            className={cn(
              // From md up a fixed width of at least 15rem, which shows the whole placeholder; below md it folds behind Filters.
              'search-box w-full min-w-0 sm:w-auto sm:min-w-56 sm:flex-1 md:order-2 md:flex-none md:w-[clamp(15rem,18vw,16.25rem)]',
            )}
            role="search"
          >
            {/* Sized so the full placeholder fits from 640px up. */}
            <div className="relative w-full sm:max-w-[clamp(100px,34vw,240px)] md:max-w-none">
              <Input
                variant="search"
                className={cn('min-h-[44px] w-full text-[length:var(--font-size-14)]', searchQuery !== '' && 'pr-11')}
                placeholder="Search artists or stages"
                value={searchQuery}
                aria-label="Search festival artists"
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery !== '' && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery('');
                    searchBoxRef.current?.querySelector('input')?.focus();
                  }}
                  className={cn(
                    'absolute right-0 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-11 min-w-11',
                    'text-text-muted hover:text-text-secondary cursor-pointer',
                    'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                  )}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {showGroupBy && (
          <div className="flex items-center gap-2 md:order-2 xl:order-none" role="group" aria-labelledby="cards-group-by">
            <span id="cards-group-by" className="text-[length:var(--font-size-14)] text-text-secondary">
              Group by
            </span>
            <div className="flex gap-0.5 p-0.5 rounded-full bg-bg-secondary">
              {SCHEDULE_GROUP_BYS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={groupBy === key}
                  onClick={() => {
                    selectHaptic();
                    setGroupBy(key);
                  }}
                  className={cn(
                    'rounded-full px-3 min-h-11 text-[length:var(--font-size-14)] font-semibold cursor-pointer',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
                    groupBy === key
                      ? 'bg-accent-aqua text-[var(--text-on-light-accent)]'
                      : 'bg-transparent text-text-secondary hover:text-text-primary',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* My picks filter */}
        {showMyPicks && (
          <button
            type="button"
            onClick={() => {
              if (!canFilterMine) return;
              selectHaptic();
              setOnlyMine(!onlyMine);
            }}
            aria-pressed={canFilterMine && onlyMine}
            aria-disabled={!canFilterMine || undefined}
            aria-label={canFilterMine ? 'Show only my picks' : undefined}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold min-h-[44px] md:order-2',
              'border-2 transition-[border-color,background-color,color] duration-(--duration-med)',
              'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
              !canFilterMine
                ? 'cursor-not-allowed border-border text-text-muted opacity-60'
                : onlyMine
                  ? 'cursor-pointer border-accent-aqua bg-[var(--color-aqua-a08)] text-accent-aqua'
                  : 'cursor-pointer border-border text-text-secondary hover:text-text-primary',
            )}
          >
            <PicksIcon className="w-4 h-4" aria-hidden="true" />
            {canFilterMine ? 'My picks' : 'Pick a set first'}
          </button>
        )}

        {showMyPicksSkeleton && (
          <div className="shrink-0 md:order-2" aria-hidden="true">
            <Skeleton className="h-[44px] w-[104px] rounded-full" />
          </div>
        )}

        {/* Stage filter chips */}
        {showStageSkeleton && (
          <div className="stage-filter-scroll relative min-w-0 w-full md:order-2 md:max-xl:order-4 md:w-auto md:flex-[1_1_8rem]" aria-hidden="true">
            <div className="filter-stage flex gap-[var(--space-3)] flex-nowrap overflow-x-auto scrollbar-hide">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-[44px] w-[76px] rounded-full shrink-0" />
              ))}
            </div>
          </div>
        )}

        {showStageFilter && (
          <ScrollRow
            label="Filter by stage"
            selectedKey={activeStages.join(',')}
            className="stage-filter-scroll w-full md:order-2 md:max-xl:order-4 md:w-auto md:flex-[1_1_8rem]"
            trackClassName="filter-stage flex gap-[var(--space-3)] flex-nowrap"
          >
              <button
                type="button"
                aria-pressed={activeStages.length === 0}
                onClick={() => {
                  selectHaptic();
                  setActiveStages([]);
                }}
                className={cn(
                  'inline-flex items-center justify-center rounded-full px-3 py-2 text-xs font-semibold',
                  'min-h-[44px] min-w-[44px] cursor-pointer border-2 transition-[border-color,background-color,color] duration-(--duration-med)',
                  'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                  activeStages.length === 0
                    ? 'border-accent-aqua bg-[var(--color-aqua-a08)] text-accent-aqua'
                    : 'border-border text-text-secondary hover:text-text-primary',
                )}
              >
                All stages
              </button>
              {stages.map((stage) => {
                const color = getStageColor(stage.id);
                // Only explicitly chosen stages read as selected; "All stages" owns the empty state.
                const isActive = activeStages.includes(stage.id);
                const style = getStageBadgeStyle(color, 'chip', isActive, theme);
                return (
                  <button
                    key={stage.id}
                    className={cn(
                      'inline-flex items-center justify-center rounded-full px-3 py-2 text-xs font-semibold',
                      'min-h-[44px] min-w-[44px] shrink-0 whitespace-nowrap',
                      'cursor-pointer border-2 border-transparent transition-[border-color,background-color,color] duration-(--duration-med)',
                      isActive && 'border-current',
                    )}
                    style={style}
                    type="button"
                    aria-pressed={isActive}
                    title={stage.name}
                    onClick={() => handleStageToggle(stage.id)}
                  >
                    {stage.name}
                  </button>
                );
              })}
          </ScrollRow>
        )}

        {showGenreFilter && (
          <div
            className={cn(
              'genre-filter-scroll relative min-w-0 w-full md:order-6 md:flex md:items-center md:gap-[var(--space-3)]',
              !filtersOpen && 'md:hidden',
            )}
          >
            <ScrollRow
              label={DISCOVER_COPY.genres.groupA11y}
              className="md:flex-1"
              trackClassName="filter-genre flex gap-[var(--space-3)] flex-nowrap"
            >
              <button
                type="button"
                aria-pressed={activeGenres.length === 0}
                onClick={() => {
                  selectHaptic();
                  setActiveGenres([]);
                }}
                className={cn(
                  'inline-flex shrink-0 items-center justify-center rounded-full px-3 py-2 text-xs font-semibold whitespace-nowrap',
                  'min-h-[44px] min-w-[44px] cursor-pointer border-2 transition-[border-color,background-color,color] duration-(--duration-med)',
                  'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                  activeGenres.length === 0
                    ? 'border-accent-aqua bg-[var(--color-aqua-a08)] text-accent-aqua'
                    : 'border-border text-text-secondary hover:text-text-primary',
                )}
              >
                {DISCOVER_COPY.genres.clear}
              </button>
              {genreChips.map((genre) => {
                const isActive = activeGenres.some((g) => g.toLocaleLowerCase() === genre.toLocaleLowerCase());
                return (
                  <button
                    key={genre}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      selectHaptic();
                      setActiveGenres(toggleGenreFilter(activeGenres, genre));
                    }}
                    className={cn(
                      'inline-flex shrink-0 items-center justify-center rounded-full px-3 py-2 text-xs font-semibold whitespace-nowrap',
                      'min-h-[44px] min-w-[44px] cursor-pointer border-2 transition-[border-color,background-color,color] duration-(--duration-med)',
                      'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                      isActive
                        ? 'border-accent-aqua bg-[var(--color-aqua-a08)] text-accent-aqua'
                        : 'border-border text-text-secondary hover:text-text-primary',
                    )}
                  >
                    {genreChipLabel(genre)}
                  </button>
                );
              })}
            </ScrollRow>
            {genreAttribution && <SpotifyAttribution href={genreAttribution.href} className="md:shrink-0" />}
          </div>
        )}

        {showDaysGoing && (
          <div
            role="group"
            aria-label="Days I'm going"
            className={cn('flex items-center gap-[var(--space-3)] flex-wrap w-full md:order-6', !filtersOpen && 'md:hidden')}
          >
            <span className="type-caption text-text-muted">Days I'm going</span>
            {days.map((day, i) => {
              const shown = !hiddenDays.includes(i);
              const onlyVisible = shown && visibleDays.length === 1;
              return (
                <button
                  key={day.id || i}
                  type="button"
                  aria-pressed={shown}
                  aria-disabled={onlyVisible || undefined}
                  onClick={() => {
                    if (onlyVisible) return;
                    selectHaptic();
                    setHiddenDays(toggleHiddenDay(hiddenDays, days.length, i));
                  }}
                  className={cn(
                    'inline-flex items-center justify-center rounded-full px-3 py-2 text-xs font-semibold',
                    'min-h-[44px] min-w-[44px] cursor-pointer border-2 transition-[border-color,background-color,color] duration-(--duration-med)',
                    'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                    shown
                      ? 'border-accent-aqua bg-[var(--color-aqua-a08)] text-accent-aqua'
                      : 'border-border text-text-secondary hover:text-text-primary',
                  )}
                >
                  {day.label || day.date}
                </button>
              );
            })}
          </div>
        )}

        </div>

      </nav>
      {onSchedulePath && <ScheduleResultsRow />}
    </div>
  );
}
