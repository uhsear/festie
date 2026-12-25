import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFestivalStore, useAuthStore, useCrewStore, selectMyPicks, selectMyInterests } from '@festie/shared/stores';
import { COPY } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { stagger, staggerDelay } from '@festie/shared/tokens';
import {
  usePicks,
  useFestival,
  useCanPick,
  useFestivalReady,
  useCurrentFestivalCrew,
  useFestivalReadOnly,
  useWrapUpBalance,
} from '@festie/shared/hooks';
import {
  getHomeActions,
  festivalLoadState,
  resolveFestivalTimeZone,
  splitCardsByNow,
  detectConflicts,
  clashBadgeBySetId,
  festivalPhase,
  groupScheduleSets,
  resolveStageColor,
  searchOtherDays,
  lineupEntryName,
  pickOrMarkCount,
} from '@festie/shared/utils';
import { useNow } from '../hooks/useSetStatus';
import { useAnnouncedLineup, useUnscheduledCards } from '@festie/shared/hooks/useAnnouncedLineup';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useListQuery } from '../hooks/useListQuery';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useMountLimit } from '../hooks/useMountLimit';
import { useKeptPlace } from '../hooks/useKeptPlace';
import SetCard from '../components/features/SetCard';
import NowNextStrip from '../components/features/NowNextStrip';
import PhaseHomeActions from '../components/features/PhaseHomeActions';
import OfflineStatusChip from '../components/features/OfflineStatusChip';
import FestivalReadyCard from '../components/features/FestivalReadyCard';
import OtherDayMatches from '../components/features/OtherDayMatches';
import ScheduleEmptyState from '../components/features/ScheduleEmptyState';
import SetTimesBanner from '../components/features/SetTimesBanner';
import DiscoverRow from '../components/features/DiscoverRow';
import EmptyState from '../components/ui/EmptyState';
import FestivalLoadError from '../components/features/FestivalLoadError';
import StaleNote from '../components/crew/StaleNote';
import { useOfflineDownload } from '../hooks/useOfflineDownload';
import CardsSkeleton from '../components/ui/skeletons/CardsSkeleton';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../lib/utils';
import { stageColumnCounts, stageRowSpans } from '../lib/stageColumns';

// Time and A-Z groups up to this many cards stay whole in one column; bigger groups flow across columns.
const KEEP_GROUP_WHOLE_MAX = 6;

// Module level, so it outlives the route: the card-by-card entrance answers the skeleton, once a visit.
let lineupEntered = false;

export function resetLineupEntrance() {
  lineupEntered = false;
}

/**
 * What moves when the list changes: the first cards one by one on the first lineup of the visit, the whole grid from
 * the new day's side on a day change, a plain fade on a regroup. A filter, a search or a return moves nothing.
 */
function useListMotion(day: number, groupBy: string, cards: ReadonlyMap<string, number>, ready: boolean) {
  const [list, setList] = useState({ day, groupBy, className: '' });
  const changed = list.day !== day || list.groupBy !== groupBy;
  if (changed) {
    const move = list.day === day ? 'page-fade-in' : day > list.day ? 'day-enter-next' : 'day-enter-prev';
    setList({ day, groupBy, className: lineupEntered ? move : '' });
  } else if (list.className && cards.size === 0) {
    // The grid unmounts with an empty list, so filling it again would repeat the move.
    setList({ ...list, className: '' });
  }
  // The cards owed their entrance. A regroup or leaving the list strikes a card off, so it cannot play again.
  const [entering, setEntering] = useState<ReadonlySet<string> | null>(null);
  if (!entering) {
    if (ready) setEntering(new Set(lineupEntered ? [] : [...cards.keys()].slice(0, stagger.maxItems)));
  } else if ([...entering].some((id) => changed || !cards.has(id))) {
    setEntering(new Set(changed ? [] : [...entering].filter((id) => cards.has(id))));
  }
  useEffect(() => {
    if (ready) lineupEntered = true;
  }, [ready]);
  return { className: list.className, entering };
}

export default function CardsView() {
  return (
    // `cards-page` makes the sub-header scroll with the page (pages.css), also when the list is empty and no .card-grid renders.
    <div className="cards-page contents">
      <h1 className="sr-only">Schedule</h1>
      <RenderErrorBoundary name="cards">
        <CardsViewInner />
      </RenderErrorBoundary>
    </div>
  );
}

/**
 * Reduce-motion guard. Tracks `prefers-reduced-motion: reduce` so the card
 * stagger entrance can be skipped entirely (matching the global a11y media
 * query in animations.css) rather than just shortened.
 */
function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}

interface CardSlicesProps {
  total: number;
  /** Changes when the list is a different one (day, grouping, width), so its cards mount in slices again. */
  resetKey: string;
  /** Mount every card at once. */
  all: boolean;
  /** Cards that the first list mounts on top of the first slice, so a return finds its row. */
  above: number;
  children: (mountLimit: number) => React.ReactNode;
}

/** Holds the mount limit, so an idle slice renders the cards again and not the page around them. */
function CardSlices({ total, resetKey, all, above, children }: CardSlicesProps) {
  const [first] = useState({ key: resetKey, above });
  const extra = first.key === resetKey ? first.above : 0;
  return children(extra + useMountLimit(total - extra, resetKey, all));
}

function CardsViewInner() {
  const currentFestival = useFestivalStore((state) => state.currentFestival);
  const days = useFestivalStore((state) => state.days);
  const myPicks = useFestivalStore(selectMyPicks);
  const myMarks = useFestivalStore(selectMyInterests);
  const user = useAuthStore((state) => state.user);
  const crews = useCrewStore((state) => state.crews);
  const sets = useFestivalStore((state) => state.sets);
  const selectedDay = useFestivalStore((state) => state.selectedDay);
  const stages = useFestivalStore((state) => state.stages);
  const lineupLoading = useFestivalStore((state) => state.isLoading);
  const lineupError = useFestivalStore((state) => state.error);
  const refreshFailed = useFestivalStore((state) => state.refreshFailed);
  const selectFestival = useFestivalStore((state) => state.selectFestival);
  const setSelectedDay = useFestivalStore((state) => state.setSelectedDay);
  const searchQuery = useListQuery();
  const dismissedPhase = useFestivalStore((state) => state.dismissedPhase);
  const dismissPhaseBand = useFestivalStore((state) => state.dismissPhaseBand);
  const groupBy = useFestivalStore((state) => state.scheduleGroupBy) ?? 'time';
  const stageColumns = groupBy === 'stage';

  const setDetailSet = useUIStore((state) => state.setDetailSet);
  const setDetailAutoSpotify = useUIStore((state) => state.setDetailAutoSpotify);
  const { getMyPick, getOtherPicks } = usePicks();
  const canPick = useCanPick();
  const { getStageColor: getStageColorRaw, getStageName, getDays, getCurrentDaySets, getFilteredSets } = useFestival(searchQuery);
  // Map shared's platform-neutral fallback sentinel to the web stage-fallback CSS var.
  const getStageColor = useCallback(
    (stageId: string) => resolveStageColor(getStageColorRaw(stageId), 'var(--color-stage-fallback)'),
    [getStageColorRaw],
  );
  const prefersReducedMotion = usePrefersReducedMotion();

  const handlePreview = useCallback(
    (set: Parameters<typeof setDetailSet>[0]) => {
      setDetailAutoSpotify(true);
      setDetailSet(set);
    },
    [setDetailAutoSpotify, setDetailSet],
  );

  const nowMs = useNow();
  const [showEarlier, setShowEarlier] = useState(false);

  // Day, stage chips, My picks and search all come from the shared filter.
  // Time order; sets already over today fold into one "Earlier today" row.
  const { earlier, rest } = useMemo(
    () =>
      splitCardsByNow(getFilteredSets(), {
        days,
        nowMs,
        timeZone: resolveFestivalTimeZone(currentFestival),
        separator: currentFestival?.b2bSeparator,
      }),
    [getFilteredSets, days, nowMs, currentFestival],
  );
  const filteredSets = useMemo(() => [...earlier, ...rest], [earlier, rest]);
  // Don't fold a search, or the only sets left (late night), behind the collapsed row.
  const earlierForced = rest.length === 0 || searchQuery.trim() !== '';
  const visibleSets = showEarlier || earlierForced ? filteredSets : rest;
  // Sections for the remembered "Group by" (Time, Stage or A-Z).
  const announced = useAnnouncedLineup(nowMs);
  // Acts with no set yet render as the same set card, with Stage TBA and Time TBA, in a last group.
  // The sub-header keeps its stage chips before any set exists, so a pressed one must filter.
  const entryCards = useUnscheduledCards(announced, { filtersNeedSets: false, query: searchQuery });
  const cardBySetId = useMemo(() => new Map(entryCards.map((card) => [card.set.id, card])), [entryCards]);
  const groups = useMemo(() => {
    const setGroups = groupScheduleSets(visibleSets, groupBy, stages, currentFestival?.b2bSeparator);
    if (entryCards.length === 0) return setGroups;
    return [...setGroups, { key: 'lineup-tba', label: stages.length === 0 ? COPY.tba.time : COPY.tba.group, sets: entryCards.map((card) => card.set) }];
  }, [visibleSets, groupBy, stages, currentFestival?.b2bSeparator, entryCards]);
  const openArtistSheet = useArtistSheetStore((s) => s.open);
  const columnCounts = stageColumnCounts(groups.length);
  const rowSpans = stageRowSpans(groups.map((group) => group.sets.length));
  // Position in render order, for the stagger entrance.
  const renderIndex = useMemo(() => new Map(groups.flatMap((g) => g.sets).map((set, i) => [set.id, i])), [groups]);
  const motion = useListMotion(selectedDay, groupBy, renderIndex, !!currentFestival && renderIndex.size > 0);
  // Mount order. Side-by-side stage columns fill row by row, so every column has its first cards before any has its last.
  const wideColumns = useMediaQuery('(min-width: 768px)');
  const { mountRank, mountTotal } = useMemo(() => {
    const rank = new Map<string, number>();
    const across = stageColumns && wideColumns;
    let total = 0;
    groups.forEach((g, gi) =>
      g.sets.forEach((set, i) => {
        const r = across ? i * groups.length + gi : (renderIndex.get(set.id) ?? 0);
        rank.set(set.id, r);
        total = Math.max(total, r + 1);
      }),
    );
    return { mountRank: rank, mountTotal: total };
  }, [groups, renderIndex, stageColumns, wideColumns]);
  const keptId = useKeptPlace('/cards');
  const keptRank = (keptId && mountRank.get(keptId)) || 0;

  // Matches on the other days, so a search never dead-ends on the selected day.
  const otherDayGroups = useMemo(
    () => (searchQuery.trim() ? searchOtherDays(sets, searchQuery, selectedDay, stages) : []),
    [sets, searchQuery, selectedDay, stages],
  );
  const dayLabels = useMemo(() => {
    const map: Record<number, string> = {};
    for (const d of getDays()) map[d.index] = d.label || d.date;
    return map;
  }, [getDays]);
  const q = searchQuery.trim();
  // On a phone the rows above the list that are not results step aside while a search is on.
  const phoneSearchFold = q !== '' && 'max-md:hidden';

  // Per-set badge naming the other set it clashes with and the overlap. Reads the whole day: a filter must not hide a clash.
  const clashBadges = useMemo(
    () => clashBadgeBySetId(detectConflicts(getCurrentDaySets(), getMyPick), currentFestival?.b2bSeparator),
    [getCurrentDaySets, getMyPick, currentFestival?.b2bSeparator],
  );

  // P1-5 — festival lifecycle phase (pre / live / post), derived from the
  // festival's date range vs now (shared `festivalPhase`). Drives the
  // phase-aware home action band; null when the festival has no usable dates.
  const phase = useMemo(() => festivalPhase(currentFestival, days), [currentFestival, days]);
  // An archived festival is read-only: its Money tab has nothing to settle with.
  const readOnly = useFestivalReadOnly();
  const crew = useCurrentFestivalCrew();
  const { balance: myBalance } = useWrapUpBalance(readOnly ? undefined : crew?.id, phase === 'post', user?.id);

  // AppShell already runs usePushNotifications; read the permission directly instead of a second instance.
  const notificationsAllowed = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  const { mapStatus } = useOfflineDownload(currentFestival?.id ?? '');
  const ready = useFestivalReady(notificationsAllowed, undefined, mapStatus);

  // Show layout-matched skeleton while festivals are being fetched on boot
  // — same component the router uses for the chunk-load fallback so the
  // visual is continuous across route-transition → data-fetch.
  const loadState = useFestivalStore((s) => festivalLoadState(s));
  if (!currentFestival) {
    if (loadState === 'error') return <FestivalLoadError />;
    return <CardsSkeleton />;
  }

  const hasCrew = crews.some((c) => !c.festivalId || c.festivalId === currentFestival.id);
  const actions = getHomeActions({
    phase,
    signedIn: !!user,
    pickCount: pickOrMarkCount(myPicks, myMarks),
    hasCrew,
    myBalance,
  });

  const shortcutsShown = !ready.visible && actions.length > 0 && !!phase && dismissedPhase !== phase;

  return (
    <>
      <StaleNote show={refreshFailed} onRetry={() => selectFestival(currentFestival.id)} />
      {/* The Now strip and this phase's next steps share one row where they fit. Both can render nothing, so an empty row takes no space. */}
      <div className={cn('empty:hidden flex flex-wrap items-center gap-x-4 gap-y-2 w-full max-w-[1440px] mx-auto mb-[var(--space-3)]', phoneSearchFold)}>
        <NowNextStrip />
        {shortcutsShown ? (
          <PhaseHomeActions
            actions={actions}
            onDismiss={() => dismissPhaseBand(phase)}
            trailing={user ? <OfflineStatusChip remind compact /> : null}
          />
        ) : null}
      </div>
      {/* Before the festival the Festival ready checklist takes the next steps' place until it is done or hidden. */}
      <div className={cn(phoneSearchFold)}>
        {ready.visible && <FestivalReadyCard ready={ready} />}
        <SetTimesBanner />
      </div>
      <DiscoverRow />

      {/* With the shortcut band showing, the chip rides its row instead (above), so the lineup starts sooner. */}
      {user && !shortcutsShown ? <OfflineStatusChip className={cn('mb-[var(--space-4)]', phoneSearchFold)} remind /> : null}

      {/* Card grid. The slices also wrap the empty states, so clearing a search brings every card back at once. */}
      <CardSlices
        total={mountTotal}
        resetKey={`${selectedDay}|${groupBy}|${wideColumns}`}
        // Time and A-Z groups sit in balanced CSS columns from md up, so they cannot mount in slices: the columns
        // re-flow on every appended slice, and cards already on screen would jump between them.
        all={wideColumns && !stageColumns}
        // Stage columns stand in rows of columns, so a card that mounts late above the kept row would push it down.
        above={keptRank && wideColumns ? mountTotal : keptRank}
      >
      {(mountLimit) => filteredSets.length === 0 && entryCards.length === 0 && lineupLoading && sets.length === 0 ? (
        <CardsSkeleton />
      ) : filteredSets.length === 0 && entryCards.length === 0 && sets.length === 0 && lineupError ? (
        <EmptyState
          illustration="loadError"
          title={COPY.festivalLoad.errorTitle}
          description={lineupError}
          cta={{ label: COPY.festivalLoad.retry, onClick: () => void selectFestival(currentFestival.id).catch(() => {}) }}
        />
      ) : filteredSets.length === 0 && entryCards.length === 0 ? (
        <ScheduleEmptyState
            dayLabel={dayLabels[selectedDay] ?? 'this day'}
            dayFallback={
              sets.length === 0
                ? { title: COPY.grid.lineupNotOutTitle, description: COPY.grid.lineupNotOutBody, illustration: 'lineup' }
                : {
                    title: 'No sets for this day',
                    description: 'Pick another day from the day selector to browse the schedule.',
                  }
            }
            otherDayMatches={
              q && otherDayGroups.length > 0 ? (
                <OtherDayMatches
                  groups={otherDayGroups}
                  dayLabels={dayLabels}
                  stages={stages}
                  b2bSeparator={currentFestival?.b2bSeparator}
                  onSelectDay={setSelectedDay}
                />
              ) : undefined
            }
          />
      ) : (
        <div
          // A new node per day and grouping, so a second tap in the same direction restarts the move.
          key={`${selectedDay}|${groupBy}`}
          // `card-grid` is kept for its behavioral hooks (scroll-container
          // detection, focus-visible, priority-button styling).
          // Layout: one column on a phone. From md up, stage groups are side-by-side columns (one column of
          // cards per stage), and time or A-Z groups flow down balanced columns, so a group of one to three
          // cards no longer leaves most of a 1440px page blank. Top/side padding is intentionally NOT set
          // here: the shell `#main-content` (`px-4 sm:px-6 py-4`) owns the single inset for every route.
          className={cn(
            'card-grid w-full mx-auto max-w-[1440px] md:[--cards-gap:var(--space-4)]',
            motion.className,
            // The global reduced-motion rule only shortens an animation, so the block would still paint its transparent first frame.
            'motion-reduce:!animate-none',
            stageColumns
              ? [
                  'grid items-start',
                  // One column on a phone. From md up the counts are explicit (see stageColumnCounts) so the last stage never wraps alone.
                  // 300px keeps the Must/Want/Maybe row inside the card; 260px clipped Maybe.
                  '[grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))]',
                  'md:[grid-template-columns:repeat(var(--cols-md),minmax(0,1fr))]',
                  'lg:[grid-template-columns:repeat(var(--cols-lg),minmax(0,1fr))]',
                  'xl:[grid-template-columns:repeat(var(--cols-xl),minmax(0,1fr))]',
                ]
              : 'flex flex-col gap-[var(--cards-gap,var(--space-3))] md:block md:[column-width:300px] md:[column-gap:var(--space-4)]',
          )}
          style={
            stageColumns
              ? ({
                  gap: 'var(--cards-gap, var(--space-3))',
                  '--cols-md': columnCounts.md,
                  '--cols-lg': columnCounts.lg,
                  '--cols-xl': columnCounts.xl,
                } as React.CSSProperties)
              : undefined
          }
          role="region"
          aria-label="Card view"
        >
          {earlier.length > 0 && !earlierForced && (
            <button
              type="button"
              className="col-span-full [column-span:all] mb-3 flex w-full items-center justify-center gap-1.5 min-h-11 rounded-lg border border-glass-border bg-bg-card text-sm font-medium text-text-secondary cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2"
              aria-expanded={showEarlier}
              aria-label={showEarlier ? undefined : `Earlier today (${earlier.length}), show sets that ended earlier`}
              onClick={() => setShowEarlier((v) => !v)}
            >
              {/* One label in both states: the count stays and the chevron says which way it goes. */}
              {`Earlier today (${earlier.length})`}
              {showEarlier ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          )}
          {groups.map((group, groupIndex) =>
            // A group with no card mounted yet waits, so no heading stands alone. Groups mount in order, so only trailing ones wait.
            group.sets.length > 0 && (mountRank.get(group.sets[0]!.id) ?? 0) >= mountLimit ? null : (
            <section
              key={group.key || 'other'}
              aria-labelledby={`cards-group-${groupIndex}`}
              className={cn(
                'min-w-0 flex flex-col gap-[var(--cards-gap,var(--space-3))]',
                stageColumns
                  ? [
                      // From md the section lays its heading and cards on rows it shares with its neighbours (see stageRowSpans).
                      'md:grid md:items-start md:[grid-template-rows:subgrid]',
                      'md:[grid-row:span_var(--span-md)] lg:[grid-row:span_var(--span-lg)] xl:[grid-row:span_var(--span-xl)]',
                    ]
                  : // A small group stays whole in one column; a big one flows across them, so it is not one long scroll.
                    // A lone big group (a lineup that is all "Stage and time TBA") is a grid instead, so its cards line up.
                    // Beside other groups a full-width grid would cut the columns and leave blanks. Cards never split.
                    cn(
                      // Padding, not a margin: WebKit carries a margin over a column break, so the next column starts lower.
                      'md:pb-4',
                      group.sets.length <= KEEP_GROUP_WHOLE_MAX
                        ? 'md:break-inside-avoid'
                        : groups.length === 1 &&
                            'md:grid md:items-start md:[column-span:all] md:[grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]',
                    ),
              )}
              style={
                stageColumns
                  ? ({
                      '--span-md': rowSpans[groupIndex]?.md,
                      '--span-lg': rowSpans[groupIndex]?.lg,
                      '--span-xl': rowSpans[groupIndex]?.xl,
                    } as React.CSSProperties)
                  : undefined
              }
            >
              <h2 id={`cards-group-${groupIndex}`} className={cn('mt-[var(--space-2)] text-[length:var(--font-size-14)] font-semibold text-text-secondary md:break-after-avoid', !stageColumns && 'md:col-span-full')}>
                {group.label}
              </h2>
              {group.sets.map((set) => {
                if ((mountRank.get(set.id) ?? 0) >= mountLimit) return null;
                const idx = renderIndex.get(set.id) ?? 0;
                const card = cardBySetId.get(set.id);
                const entry = card?.entry;
                const sc = entry ? 'var(--color-overlay-3)' : getStageColor(set.stageId);
                // A festival with no stages has nothing to be "TBA" about, so the card drops the stage line.
                const unknownStage = stages.length === 0 ? '' : COPY.tba.stage;
                const sn = entry ? unknownStage : getStageName(set.stageId) || set.stageName || unknownStage;
                const others = entry ? [] : getOtherPicks(set.id);
                const open = entry
                  ? () =>
                      openArtistSheet({
                        title: lineupEntryName(entry, currentFestival?.b2bSeparator),
                        artists: entry.artists,
                        entryId: entry.id,
                      })
                  : undefined;

                return (
                  <div
                    key={set.id}
                    data-place={set.id}
                    // No windowing lib is a dependency, so the interim quick win:
                    // content-visibility:auto lets the browser skip layout/paint for
                    // off-screen cards, with contain-intrinsic-size reserving an
                    // approximate box so the scrollbar stays stable (144 px: a guest card is 143 px, a
                    // signed-in card with a picks row 168 px; 240 made WebKit jump on first paint). Cuts render cost
                    // on long single-day lineups without virtualization machinery.
                    // It also clips the card at its box; the clip margin leaves room for the 24 px pick glow and the hover lift.
                    className="[content-visibility:auto] [overflow-clip-margin:24px] [contain-intrinsic-size:auto_144px] md:break-inside-avoid"
                    // Softened stagger entrance on the motion tokens
                    // (duration.med + easing.out). Skipped entirely when the user
                    // prefers reduced motion. Only the first screenful animates: staggerDelay stops
                    // at the eighth item, so later cards would all fade in together, unseen.
                    style={
                      prefersReducedMotion || !motion.entering?.has(set.id)
                        ? undefined
                        : ({
                            animation: 'stagger-fade-in var(--duration-med) var(--ease-out) both',
                            animationDelay: `${staggerDelay(idx)}ms`,
                          } as React.CSSProperties)
                    }
                  >
                    <SetCard
                      set={set}
                      entryId={entry?.id}
                      dayTba={card?.dayTba}
                      onTap={open ?? (() => setDetailSet(set))}
                      onPreview={entry ? undefined : () => handlePreview(set)}
                      showPicks={canPick}
                      stageName={sn}
                      stageColor={sc}
                      friendProfiles={others}
                      clashLabel={clashBadges.get(set.id)?.base}
                      clashMore={clashBadges.get(set.id)?.more}
                      b2bSeparator={currentFestival?.b2bSeparator}
                    />
                  </div>
                );
              })}
            </section>
            ),
          )}
        </div>
      )}
      </CardSlices>
      {q && filteredSets.length > 0 && (
        <OtherDayMatches
          groups={otherDayGroups}
          dayLabels={dayLabels}
          stages={stages}
          b2bSeparator={currentFestival?.b2bSeparator}
          onSelectDay={setSelectedDay}
        />
      )}
    </>
  );
}
