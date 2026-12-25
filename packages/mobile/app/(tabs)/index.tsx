import { useEffect, useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  BackHandler,
  AppState,
  useWindowDimensions,
  type ListRenderItem,
  type ScrollViewInstance,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Sentry from '@sentry/react-native';
import * as Notifications from 'expo-notifications';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  useFestivalDataStore,
  useFestivalStore,
  useAuthStore,
  useCrewStore,
  useUIStore,
  selectMyPicks,
  followTodayOnResume,
} from '@festie/shared/stores';
import AppPressable from '../../components/AppPressable';
import { useOfflineMapStatus } from '../../hooks/useOfflineDownload';
import { CONCEPT_IONICON } from '../../lib/conceptIcons';
import {
  usePickActions,
  useCanPick,
  useFestival,
  usePickClear,
  useInterestClear,
  useFestivalReady,
  useViewAsTarget,
  useCurrentFestivalCrew,
  useFestivalReadOnly,
} from '@festie/shared/hooks';
import { COPY, DISCOVER_COPY } from '@festie/shared/constants';
import {
  lineupHasNoDays,
  artistDisplayName,
  detectConflicts,
  clashBadgeBySetId,
  festivalPhase,
  splitCardsByNow,
  getHomeActions,
  festivalTimeLabel,
  resolveFestivalTimeZone,
  searchOtherDays,
  searchEmptyCopy,
  searchHiddenByFilters,
  dayHasTimedSets,
  dayTimesNotOut,
  gridTimesOff,
  groupScheduleSets,
  defaultScheduleView,
  hasAnyPickOrMark,
  hasSetOnStage,
  pickOrMarkCount,
  isStageFilterActive,
  festivalGenres,
  spotifyAttributionFor,
  scheduleEmptyCopy,
  scheduleEmptyReason,
  visibleDayIndexes,
  lineupReplacesEmptyState,
  lineupEntryName,
  splitDaySets,
  tbaListTitle,
  timelineBounds,
  type ScheduleFilterReason,
} from '@festie/shared/utils';
import type { FestivalSet, LineupEntry, Priority } from '@festie/shared/types';
import { useTokens, useLargeText, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useListBottomInset, useTabBarInset } from '../../hooks/useListBottomInset';
import { useScrollTopReveal } from '../../hooks/useScrollTopReveal';
import { chunkCells, useColumns } from '../../lib/columns';
import { MULTI_COLUMN_W } from '../../lib/compareColumns';
import { safeStageColor } from '../../lib/stageColor';
import type { TimeBounds } from '../../hooks/useNowIndicator';
import { useHaptics } from '../../hooks/useHaptics';
import { undoNotifier } from '../../lib/undoNotifier';
import { useNow } from '../../hooks/useNow';
import { useStableValue } from '../../hooks/useStableValue';
import { reuseFlatMap, reuseItems, reuseRows } from '../../lib/stableValues';
import { useAnnouncedLineup, useUnscheduledCards } from '@festie/shared/hooks/useAnnouncedLineup';
import { useMyInterests } from '@festie/shared/hooks/useInterest';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import OtherDayMatches from '../../components/OtherDayMatches';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import PullRefreshControl from '../../components/PullRefreshControl';
import ScreenHeader from '../../components/ScreenHeader';
import StaleRow from '../../components/StaleRow';
import TBASection from '../../components/TBASection';
import ScheduleDayChips from '../../components/ScheduleDayChips';
import { TimelineStatus } from '../../components/TimelineView';
import type { CardRow, GridRow, ListRow } from '../../components/schedule/listRow';
import { useStyles } from '../../components/schedule/styles';
import ScheduleSkeleton from '../../components/schedule/ScheduleSkeleton';
import SchedulePickerView from '../../components/schedule/SchedulePickerView';
import ScheduleControls from '../../components/schedule/ScheduleControls';
import ScheduleHeaderActions from '../../components/schedule/ScheduleHeaderActions';
import ScheduleViewSwitcher from '../../components/schedule/ScheduleViewSwitcher';
import ScheduleCardsView from '../../components/schedule/ScheduleCardsView';
import ScheduleTimelineView from '../../components/schedule/ScheduleTimelineView';
import { EntryRow, SetRow } from '../../components/schedule/CardRows';

const SLOT_MINUTES = 15;

export default function TimelineScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();
  const { scheduleView: scheduleViewParam } = useLocalSearchParams<{ scheduleView?: string | string[] }>();
  const requestedView = Array.isArray(scheduleViewParam) ? scheduleViewParam[0] : scheduleViewParam;
  const requestedViewMode: 'cards' | 'timeline' | null =
    requestedView === 'cards' || requestedView === 'timeline' ? requestedView : null;
  const { width, height } = useWindowDimensions();
  // Timeline view: the page scrolls as one, like Cards. These sizes let the
  // timeline fill the whole viewport once the controls scroll away.
  const [timelineViewportH, setTimelineViewportH] = useState(0);
  const [timelineControlsH, setTimelineControlsH] = useState(0);

  // One left edge for the title, the controls and the cards, at every width.
  const hPad = t.spacing[4];
  // NativeTabs floats above screen content on iOS, so end the scroll viewport at
  // the top of the bar. Keep the normal 24pt list-end cushion
  // inside that viewport; padding alone still lets rows paint under the tab bar.
  // Android's Material tab bar already lays the body out above itself.
  const listBottomPad = useListBottomInset({ includeSafeArea: false });
  const scheduleViewportBottomInset = useTabBarInset();
  const wide = width >= MULTI_COLUMN_W;
  const largeText = useLargeText();

  const festivals = useFestivalDataStore((s) => s.festivals);
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const currentFestivalId = useFestivalDataStore((s) => s.currentFestivalId);
  const currentProfile = useFestivalDataStore((s) => s.currentProfile);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  const selectFestival = useFestivalDataStore((s) => s.selectFestival);
  const loadProfiles = useFestivalDataStore((s) => s.loadProfiles);
  const user = useAuthStore((s) => s.user);
  const canPick = useCanPick();
  const myPicks = useFestivalDataStore(selectMyPicks);
  const crews = useCrewStore((s) => s.crews);
  const isLoading = useFestivalDataStore((s) => s.isLoading);
  const error = useFestivalDataStore((s) => s.error);
  const refreshFailed = useFestivalDataStore((s) => s.refreshFailed);
  const stages = useFestivalDataStore((s) => s.stages);
  const allSets = useFestivalDataStore((s) => s.sets);
  const festivalDays = useFestivalDataStore((s) => s.days);

  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const setSelectedDay = useFestivalStore((s) => s.setSelectedDay);
  const searchQuery = useFestivalStore((s) => s.searchQuery);
  const setSearchQuery = useFestivalStore((s) => s.setSearchQuery);
  const activeStages = useFestivalStore((s) => s.activeStages);
  const setActiveStages = useFestivalStore((s) => s.setActiveStages);
  const activeGenres = useFestivalStore((s) => s.activeGenres);
  const setActiveGenres = useFestivalStore((s) => s.setActiveGenres);
  const onlyMine = useFestivalStore((s) => s.onlyMine);
  const setOnlyMine = useFestivalStore((s) => s.setOnlyMine);
  const clearScheduleFilters = useFestivalStore((s) => s.clearScheduleFilters);
  const undoScheduleFilter = useFestivalStore((s) => s.undoScheduleFilter);
  const scheduleView = useFestivalStore((s) => s.scheduleView);
  const setScheduleView = useFestivalStore((s) => s.setScheduleView);
  const hiddenDays = useFestivalStore((s) => s.hiddenDays);
  const setHiddenDays = useFestivalStore((s) => s.setHiddenDays);
  const dismissedPhase = useFestivalStore((s) => s.dismissedPhase);
  const dismissPhaseBand = useFestivalStore((s) => s.dismissPhaseBand);
  const prefsFestivalId = useFestivalStore((s) => s.prefsFestivalId);
  const groupBy = useFestivalStore((s) => s.scheduleGroupBy) ?? 'time';
  const setScheduleGroupBy = useFestivalStore((s) => s.setScheduleGroupBy);

  const { getDays, getCurrentDaySets, getFilteredSets, getStageColor, getStageName } = useFestival();
  // Not usePicks or useViewAs: they follow the whole crew roster, so each crew mate's pick redrew this screen.
  const { savePick } = usePickActions();
  const getMyPick = useCallback(
    (setId: string) => (canPick ? (myPicks?.[setId] ?? null) : undefined),
    [canPick, myPicks],
  );
  const clearPick = usePickClear(undoNotifier);
  const clearInterest = useInterestClear(undoNotifier);
  // useNow ticks, so the "today" dot follows the festival's own day (06:00
  // cutoff, festival zone) rather than the device calendar.
  const nowMs = useNow(60_000);
  const announced = useAnnouncedLineup(nowMs);
  // Acts with no set yet render as the same set card, without stage or time, in a last group.
  const entryCards = useUnscheduledCards(announced);
  const myMarks = useMyInterests();
  const setInterestPriority = useFestivalStore((s) => s.setInterestPriority);

  // DC1 — search bar and the stage/my-picks + phase-action setup chrome fold
  // behind a compact icon row so the timeline owns the viewport on small
  // phones. Day chips stay always visible (the one mid-festival control). Both
  // panels auto-open when they carry active state (a live search / a stage or
  // my-picks filter) so a user can't lose track of a filter that's hiding rows.
  const [showSearch, setShowSearch] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const listRef = useRef<FlatList<GridRow>>(null);
  const timelineScrollRef = useRef<ScrollViewInstance>(null);
  // Cards view: a scroll-to-top affordance for long lineups.
  const { shown: showScrollTop, onScroll: handleCardsScroll, hide: hideScrollTop } = useScrollTopReveal();
  // Sets that ended earlier today fold into one row; collapsed by default.
  const [earlierOpen, setEarlierOpen] = useState(false);

  // The swap button opens the festival picker over the loaded lineup instead of
  // clearing it, so a failed or cancelled switch (or no signal) loses nothing.
  const [pickingFestival, setPickingFestival] = useState(false);
  const offlineMode = useUIStore((s) => s.offlineMode);

  useEffect(() => {
    if (festivals.length === 0) {
      loadFestivals().catch((err) => Sentry.captureException(err));
    }
  }, [festivals.length, loadFestivals]);

  // The persisted festival data is restored; this reloads it when only the id survived.
  // One automatic try per id: a failed fetch leaves the id with no festival, which
  // would otherwise re-fire this effect forever. The picker retries by hand.
  const reloadTriedRef = useRef<string | null>(null);
  const revalidatedRef = useRef(false);
  // A load that began with a sign-in the server refused is dropped, so a guest gets the tries again.
  useEffect(() => {
    if (user) return;
    reloadTriedRef.current = null;
    revalidatedRef.current = false;
  }, [user]);
  useEffect(() => {
    if (!currentFestivalId || currentFestival || isLoading || reloadTriedRef.current === currentFestivalId) return;
    reloadTriedRef.current = currentFestivalId;
    // This load is already fresh, so the cold-start revalidate below must not repeat it.
    revalidatedRef.current = true;
    selectFestival(currentFestivalId).catch((err) => Sentry.captureException(err));
  }, [currentFestivalId, currentFestival, isLoading, selectFestival]);

  // A cached festival shows at once, but a cold start must still revalidate it in
  // the background. Resume moves the day tab to today (no fetch).
  useEffect(() => {
    // A load seen in flight (picker choice) is already fresh; skip the duplicate.
    if (isLoading) revalidatedRef.current = true;
    if (revalidatedRef.current || !currentFestivalId || !currentFestival || isLoading) return;
    revalidatedRef.current = true;
    selectFestival(currentFestivalId).catch((err) => Sentry.captureException(err));
  }, [currentFestivalId, currentFestival, isLoading, selectFestival]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') followTodayOnResume();
    });
    return () => sub.remove();
  }, []);

  // When a guest signs in while a festival is already selected, the profiles
  // weren't fetched (selectFestival skips them for guests). Load them now so
  // picks/notes light up without forcing a manual festival re-select.
  useEffect(() => {
    if (user && currentFestivalId && !currentProfile) {
      loadProfiles(currentFestivalId).catch((err) => Sentry.captureException(err));
    }
  }, [user, currentFestivalId, currentProfile, loadProfiles]);

  // Pull-to-refresh: re-fetch the selected festival's sets/stages/profile, or
  // the festival list when sitting on the picker. Mirrors FestivalList.
  const handleRefresh = useCallback(
    () =>
      (currentFestival ? selectFestival(currentFestival.id) : loadFestivals()).catch((err) => Sentry.captureException(err)),
    [currentFestival, selectFestival, loadFestivals],
  );

  const refreshControl = <PullRefreshControl onRefresh={handleRefresh} />;

  // Does this festival have any timed sets at all? A festival whose lineup is
  // published without set times (everything TBA) renders nothing in the
  // Timeline/Grid views — Cards is the only useful view for it.
  const festivalHasTimedSets = useMemo(() => dayHasTimedSets(allSets), [allSets]);

  // Shared /cards and /timeline links carry an explicit mobile view request. It
  // is stored once the UI store has restored this festival's remembered choices
  // (a cached festival can render before that), then the one-shot param is cleared.
  useEffect(() => {
    if (!requestedViewMode || !currentFestival?.id || prefsFestivalId !== currentFestival.id) return;
    setScheduleView(requestedViewMode);
    router.setParams({ scheduleView: undefined });
  }, [currentFestival?.id, prefsFestivalId, requestedViewMode, router, setScheduleView]);

  // Android Back should dismiss transient schedule chrome before it exits the
  // root tab. useFocusEffect matters because native tabs keep screens mounted.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (showSearch) {
          setSearchQuery('');
          setShowSearch(false);
          return true;
        }
        if (showFilters) {
          setShowFilters(false);
          return true;
        }
        if (pickingFestival) {
          setPickingFestival(false);
          return true;
        }
        return false;
      });
      return () => subscription.remove();
    }, [setSearchQuery, pickingFestival, showFilters, showSearch]),
  );

  const days = useMemo(() => getDays(), [getDays]);
  const festivalTimeZone = resolveFestivalTimeZone(currentFestival);
  const zoneLabel = festivalTimeLabel(festivalTimeZone, nowMs);

  // P1-5 — festival lifecycle phase (pre / live / post), derived from the
  // festival's date range vs now (shared `festivalPhase` → `festivalStatus`).
  // Feeds the next-step band (`getHomeActions`); null when the festival has no
  // usable dates, in which case the band is empty.
  const phase = useMemo(() => festivalPhase(currentFestival, days, new Date(nowMs)), [currentFestival, days, nowMs]);
  const pickCount = pickOrMarkCount(myPicks, myMarks);
  const hasCrew = crews.some((c) => !c.festivalId || c.festivalId === currentFestival?.id);
  // The tabs layout loads the balances of the open crew. A crew of another festival, or an archived
  // festival, where nothing can be settled, gives null.
  const festivalCrew = useCurrentFestivalCrew();
  const readOnly = useFestivalReadOnly();
  const expenseBalances = useCrewStore((s) => s.expenseBalances);
  const myBalance =
    festivalCrew && !readOnly ? (expenseBalances.find((b) => b.userId === user?.id)?.balance ?? null) : null;
  // The archived banner on this screen links the Wrap, so a shortcut to it would only push the lineup down.
  const homeActions = getHomeActions({ phase, signedIn: !!user, pickCount, hasCrew, myBalance }).filter(
    (a) => !(readOnly && a.key === 'wrap'),
  );

  // Device notification permission for the Festival ready checklist. Re-read on
  // focus so it updates after the user comes back from system settings.
  const [notificationsAllowed, setNotificationsAllowed] = useState(false);
  useFocusEffect(
    useCallback(() => {
      Notifications.getPermissionsAsync()
        .then((p) => setNotificationsAllowed(p.status === 'granted'))
        .catch(() => setNotificationsAllowed(false));
    }, []),
  );
  const offlineMapStatus = useOfflineMapStatus(currentFestivalId ?? '');
  const ready = useFestivalReady(notificationsAllowed, undefined, offlineMapStatus);

  // The person's remembered view for this festival wins; otherwise Timeline on a
  // live day with timed sets, Cards. A stored 'grid' never reaches here because
  // Grid is a pushed route that is not remembered. While no set has a time the
  // timeline has nothing to lay out, so Cards shows, whatever view was remembered.
  const viewMode: 'cards' | 'timeline' = !festivalHasTimedSets
    ? 'cards'
    : scheduleView === 'cards' || scheduleView === 'timeline'
      ? scheduleView
      : defaultScheduleView({ hasTimedSets: festivalHasTimedSets, phase });
  const picks = myPicks ?? undefined;
  const canFilterMine = hasAnyPickOrMark(picks, myMarks);
  const mineActive = onlyMine && canFilterMine;
  // Before any set exists a stage or genre filter can match nothing: no chips, and a stored filter counts as off.
  const canFilterStages = useMemo(() => stages.length > 1 && hasSetOnStage(allSets, stages), [allSets, stages]);
  const stageFilterActive = canFilterStages && isStageFilterActive(activeStages, stages.length);
  const genreFilterActive = allSets.length > 0 && activeGenres.length > 0;
  const genreChips = useMemo(() => festivalGenres(allSets), [allSets]);
  // The genre chips come from Spotify, so the filter carries the attribution (Spotify Developer Policy II.4).
  const genreAttribution = useMemo(() => spotifyAttributionFor(allSets.flatMap((set) => set.artists ?? [])), [allSets]);
  const visibleDays = visibleDayIndexes(days.length, hiddenDays, selectedDay);

  // Day + stage + My picks + search filtering lives in the shared hook
  // (getFilteredSets). Time order, with sets that ended earlier today split out
  // so Cards can fold them into one row.
  const split = useMemo(
    () =>
      splitCardsByNow(getFilteredSets(), {
        days: festivalDays,
        nowMs,
        timeZone: festivalTimeZone,
        separator: currentFestival?.b2bSeparator,
      }),
    // getFilteredSets is recreated when day/stage/My picks/search/sets change.
    [getFilteredSets, currentFestival?.b2bSeparator, festivalDays, nowMs, festivalTimeZone],
  );
  // The 60 s tick rebuilds both lists but they usually hold the same sets: keep the old arrays then, so
  // everything below (rows, clashes, the list itself) sees no change.
  const earlierSets = useStableValue(split.earlier, reuseItems);
  const restSets = useStableValue(split.rest, reuseItems);
  const filteredSets = useMemo(() => [...earlierSets, ...restSets], [earlierSets, restSets]);

  // The rows of the filter panel in ScheduleControls. With none of them the filter icon would open nothing.
  const noDays = useFestivalDataStore((s) => lineupHasNoDays(s.currentFestival, s.days, s.sets));
  const hasFilterPanel =
    (!!currentProfile && canFilterMine) ||
    canFilterStages ||
    (days.length > 2 && phase !== 'post' && !noDays) ||
    genreChips.length > 0 ||
    (viewMode === 'cards' && filteredSets.length > 0);
  // An open panel hides the ready card and the status line, so close one that lost its last row: its icon is gone too.
  if (showFilters && !hasFilterPanel) setShowFilters(false);

  // Search spans every day: matches on days other than the selected one, plus the
  // first other day that has any sets (the empty states' "Show another day").
  const otherDayGroups = useMemo(
    () => (searchQuery.trim() ? searchOtherDays(allSets, searchQuery, selectedDay, stages) : []),
    [allSets, searchQuery, selectedDay, stages],
  );
  const otherDayWithSets = useMemo(
    () => days.find((d) => d.index !== selectedDay && allSets.some((s) => s.dayIndex === d.index))?.index,
    [days, allSets, selectedDay],
  );
  const selectedDayInfo = days.find((d) => d.index === selectedDay);
  const selectedDayLabel = selectedDayInfo?.label ?? selectedDayInfo?.date;
  const otherDayMatches = (
    <OtherDayMatches
      groups={otherDayGroups}
      days={days}
      getStageName={getStageName}
      b2bSeparator={currentFestival?.b2bSeparator}
      onSelectDay={setSelectedDay}
    />
  );
  const showAnotherDayAction =
    otherDayWithSets !== undefined
      ? { label: COPY.grid.showAnotherDay, onPress: () => setSelectedDay(otherDayWithSets) }
      : undefined;

  // Each clashing set names its worst overlap. Reads the whole day: a filter must not hide a clash.
  const conflicts = useMemo(() => detectConflicts(getCurrentDaySets(), getMyPick), [getCurrentDaySets, getMyPick]);
  const nextClashBadges = useMemo(
    () => clashBadgeBySetId(conflicts, currentFestival?.b2bSeparator),
    [conflicts, currentFestival?.b2bSeparator],
  );
  // A pick that changes no clash keeps the same map, so the rows' renderItem does not change.
  const clashBadges = useStableValue(nextClashBadges, reuseFlatMap);
  const conflictIds = useMemo(() => new Set(clashBadges.keys()), [clashBadges]);

  // Cards view: a header row per "Group by" section (Time, Stage or A-Z), then
  // its sets. Ended sets of today sit behind one "Earlier today (n)" row first.
  // Don't fold what the person asked for (a search) or the only thing there is
  // (late night, nothing left to come) behind the collapsed row.
  // The row stays while open so it can fold the sets away again; only the forced cases hide it.
  const earlierForced = restSets.length === 0 || searchQuery.trim() !== '';
  const showEarlier = earlierOpen || earlierForced;
  // An act with no day is listed under every day. Once some acts have one, a "Day TBA" header sets the others apart.
  const datedCards = useMemo(() => entryCards.filter((card) => noDays || !card.dayTba), [entryCards, noDays]);
  const undatedCards = useMemo(() => entryCards.filter((card) => !noDays && card.dayTba), [entryCards, noDays]);
  const nextRows = useMemo<ListRow[]>(
    () => [
      ...(earlierSets.length > 0 && !earlierForced
        ? [{ kind: 'earlier' as const, key: 'earlier' as const, count: earlierSets.length }]
        : []),
      ...groupScheduleSets(
        showEarlier ? filteredSets : restSets,
        groupBy,
        stages,
        currentFestival?.b2bSeparator,
      ).flatMap((g) => [
        {
          kind: 'groupHeader' as const,
          key: `group-${g.key}`,
          label: g.label,
          stageColor:
            groupBy === 'stage' && g.key ? safeStageColor(getStageColor(g.key), t.colors.text.muted) : undefined,
        },
        ...g.sets.map((set) => ({ kind: 'set' as const, key: set.id, set })),
      ]),
      // On a names-only list the set-times card above already says this. That card goes once any set has a time.
      ...(datedCards.length > 0 && (festivalHasTimedSets || filteredSets.length > 0)
        ? [{ kind: 'groupHeader' as const, key: 'group-lineup-tba', label: stages.length === 0 ? COPY.tba.time : COPY.tba.group }]
        : []),
      ...datedCards.map((card) => ({ kind: 'entry' as const, key: card.set.id, entry: card.entry, set: card.set })),
      ...(undatedCards.length > 0 ? [{ kind: 'groupHeader' as const, key: 'group-lineup-day-tba', label: COPY.tba.day }] : []),
      ...undatedCards.map((card) => ({ kind: 'entry' as const, key: card.set.id, entry: card.entry, set: card.set })),
    ],
    [
      earlierSets.length,
      earlierForced,
      showEarlier,
      filteredSets,
      restSets,
      groupBy,
      stages,
      currentFestival?.b2bSeparator,
      getStageColor,
      t.colors.text.muted,
      datedCards,
      undatedCards,
      festivalHasTimedSets,
    ],
  );
  const rows = useStableValue(nextRows, reuseRows);
  const cols = useColumns(300);
  // After reuseRows, so an unchanged set keeps its row object and its card does not render again.
  const gridRows = useMemo(
    () => chunkCells(rows, cols, (row) => row.kind === 'set' || row.kind === 'entry'),
    [rows, cols],
  );

  // Timeline/Grid views consume the same day-filtered set list (filteredSets
  // already applies day + active-stage + search), split into timed vs. TBA and
  // bounded by the day's earliest start / latest end — mirroring the web
  // useTimelineFilters logic, adapted to mobile's stores.
  // Timed sets on a stage with no column join the TBA list instead of vanishing.
  const { timedSets, timelessSets } = useMemo(
    () => splitDaySets(filteredSets, stages),
    [filteredSets, stages],
  );

  const timeBounds = useMemo<TimeBounds | null>(() => {
    const range = timelineBounds(timedSets, SLOT_MINUTES);
    return range && { ...range, totalSlots: (range.maxMin - range.minMin) / SLOT_MINUTES };
  }, [timedSets]);

  // Active stages (all when none/empty), preserving the festival's stage order.
  const visibleStages = useMemo(() => {
    if (!activeStages || activeStages.length === 0) return stages;
    return stages.filter((st) => activeStages.includes(st.id));
  }, [stages, activeStages]);
  // A wrong end time makes a day span hundreds of slots: the timeline would mount them all, so Cards stands in.
  const timesOff = timeBounds !== null && gridTimesOff(timeBounds.totalSlots);
  const hasTimeline = timeBounds !== null && visibleStages.length > 0 && !timesOff;

  const handlePickChange = useCallback(
    (setId: string, priority: Priority | null) => {
      if (!currentFestival) return;
      if (priority === null) {
        const found = useFestivalStore.getState().sets.find((s) => s.id === setId);
        clearPick(setId, found ? artistDisplayName(found, currentFestival.b2bSeparator) : 'pick');
        return;
      }
      // The card shows the Retry chip on failure.
      savePick(currentFestival.id, setId, priority).catch((err) => {
        Sentry.captureException(err);
        haptics.warning();
      });
    },
    [currentFestival, savePick, clearPick, haptics],
  );

  // One-tap reset for every active schedule filter (search text, my-picks, stage
  // selection) — the recoverability companion to the results summary chip.
  const viewAs = { target: useViewAsTarget() };
  const clearAllFilters = useCallback(() => {
    haptics.select();
    clearScheduleFilters();
  }, [haptics, clearScheduleFilters]);

  const scrollCardsToTop = useCallback(() => {
    haptics.select();
    hideScrollTop();
    listRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion });
  }, [haptics, hideScrollTop, reduceMotion]);

  // The filter rows and the search results start at the top of the scrolling
  // page, so bring it into view when a toggle opens them.
  const revealControls = () => {
    hideScrollTop();
    listRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion });
    timelineScrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion });
  };

  // The day tabs work from mid-list, so a new day opens at its top. A drawn Timeline keeps its hour.
  useEffect(() => {
    hideScrollTop();
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [selectedDay, hideScrollTop]);
  useEffect(() => {
    if (!hasTimeline) timelineScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [selectedDay, hasTimeline]);

  const openSet = useCallback((setId: string) => router.push(`/set/${setId}`), [router]);
  const listenSet = useCallback((setId: string) => router.push(`/set/${setId}?listen=1`), [router]);
  const handleEntryPick = useCallback(
    (entry: LineupEntry, name: string, priority: Priority | null) => {
      // Clearing offers Undo, as a set pick does. setInterestPriority rolls the mark back and sets the store error when the write fails.
      if (priority === null) clearInterest(entry.id, name);
      else setInterestPriority(entry.id, priority).catch(() => haptics.warning());
    },
    [clearInterest, setInterestPriority, haptics],
  );
  const openEntry = useCallback(
    (entry: LineupEntry, name: string) =>
      useArtistSheetStore.getState().open({ title: name, artists: entry.artists, entryId: entry.id }),
    [],
  );

  const renderCard = useCallback(
    (item: CardRow) => {
      if (item.kind === 'entry') {
        const { entry, set } = item;
        return (
          <EntryRow
            entry={entry}
            set={set}
            name={lineupEntryName(entry, currentFestival?.b2bSeparator)}
            b2bSeparator={currentFestival?.b2bSeparator}
            onEntryPick={handleEntryPick}
            onOpenEntry={openEntry}
          />
        );
      }
      const set = item.set;
      return (
        <SetRow
          set={set}
          b2bSeparator={currentFestival?.b2bSeparator}
          onListenSet={listenSet}
          stageName={getStageName(set.stageId) || (stages.length === 0 ? '' : COPY.grid.stageUnknown)}
          stageColor={safeStageColor(getStageColor(set.stageId), t.colors.text.muted)}
          hasConflict={conflictIds.has(set.id)}
          clashLabel={clashBadges.get(set.id)?.label}
          onPickChange={handlePickChange}
          onOpenSet={openSet}
        />
      );
    },
    [
      stages,
      getStageName,
      getStageColor,
      conflictIds,
      clashBadges,
      handlePickChange,
      handleEntryPick,
      openEntry,
      openSet,
      listenSet,
      currentFestival?.b2bSeparator,
      t.colors.text.muted,
    ],
  );

  const renderRow = useCallback<ListRenderItem<GridRow>>(
    ({ item }) => {
      if (item.kind === 'groupHeader') {
        return (
          <View style={styles.stageHeader} accessibilityRole="header">
            {item.stageColor ? <View style={[styles.stageDot, { backgroundColor: item.stageColor }]} /> : null}
            <Text style={styles.stageHeaderText} numberOfLines={1}>
              {item.label}
            </Text>
          </View>
        );
      }
      if (item.kind === 'earlier') {
        const label = COPY.scheduleLabels.earlierTodayA11y(item.count, earlierOpen);
        return (
          <AppPressable
            style={styles.earlierRow}
            onPress={() => {
              haptics.select();
              setEarlierOpen((open) => !open);
            }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ expanded: earlierOpen }}
            accessibilityLabel={label}
          >
            <Text style={styles.earlierText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {COPY.scheduleLabels.earlierToday(item.count)}
            </Text>
            <Ionicons name={earlierOpen ? 'chevron-up' : 'chevron-down'} size={t.iconSize.sm} color={t.colors.text.secondary} />
          </AppPressable>
        );
      }
      if (item.kind === 'cells') {
        return (
          <View style={styles.cellRow}>
            {item.items.map((cell) => (
              <View key={cell.key} style={styles.cell}>
                {renderCard(cell)}
              </View>
            ))}
            {/* Empty cells keep a lone last card at its column width. */}
            {Array.from({ length: cols - item.items.length }, (_, i) => (
              <View key={i} style={styles.cell} />
            ))}
          </View>
        );
      }
      return renderCard(item);
    },
    [styles, haptics, earlierOpen, t.colors.text.secondary, t.iconSize.sm, renderCard, cols],
  );

  const keyExtractor = useCallback((item: GridRow) => item.key, []);

  // Stable separator so FlatList doesn't recreate it on every render.
  const cardsSeparator = useCallback(() => <View style={styles.separator} />, [styles.separator]);

  // Stage color resolver that substitutes a real token for web's `var(...)`
  // fallback so the timeline/grid views never receive an unparseable color.
  const resolveStageColor = useCallback(
    (stageId: string) => safeStageColor(getStageColor(stageId), t.colors.text.muted),
    [getStageColor, t.colors.text.muted],
  );

  const handleSetPress = useCallback((set: FestivalSet) => router.push(`/set/${set.id}`), [router]);

  // The search matches only untimed sets on this day: the TBA list is the result, not an empty state.
  const untimedSearch = searchQuery.trim() !== '' && timedSets.length === 0 && timelessSets.length > 0;

  // Shared TBA section, reused as a footer across all three views.
  const tbaSection =
    timelessSets.length > 0 ? (
      <TBASection
        // defaultExpanded is read at mount only, so such a search remounts the list to open it.
        key={untimedSearch ? 'search' : 'day'}
        sets={timelessSets}
        stages={stages}
        canPick={canPick}
        currentFestival={currentFestival}
        getMyPick={getMyPick}
        getStageColor={resolveStageColor}
        onSavePick={handlePickChange}
        onOpenDetail={handleSetPress}
        defaultExpanded={timedSets.length === 0}
        allTba={
          timedSets.length === 0 && dayTimesNotOut(currentFestival, festivalDays, allSets.filter((s) => s.dayIndex === selectedDay))
        }
      />
    ) : null;

  // F2 — when the selected festival failed to load (flaky wifi refresh, cold
  // restore, server 500) `sets` stays empty; surface the real error + a retry
  // instead of the misleading "No sets for this day" empty state. Mirrors the
  // Picks tab's error ladder. Only kicks in when we genuinely have no sets to
  // show — a populated cache still renders normally even if a refetch errored.
  const scheduleLoadError = error && allSets.length === 0 ? error : null;

  // COLD LOAD: fetching with nothing cached to show. Without this the flagship
  // tab announces "No sets for this day" — and offers to switch festivals —
  // while the day's sets are still in flight on slow signal. Gated exactly like
  // the Picks tab's PicksSkeleton branch (isLoading AND nothing on screen), so
  // a pull-to-refresh over existing sets never flashes a skeleton.
  const scheduleColdLoading = isLoading && allSets.length === 0 && rows.length === 0;

  // The announced lineup stands in for "No sets for this day" only when the day has no sets at all.
  // A filter that emptied the day keeps its own empty state, which offers the button that undoes it.
  const lineupStandsIn = lineupReplacesEmptyState(announced, searchQuery);

  const errorScheduleState = (
    <LoadErrorState
      title={COPY.grid.scheduleErrorTitle}
      message={scheduleLoadError || undefined}
      action={{
        label: COPY.festivalLoad.retry,
        onPress: () => {
          if (currentFestival) selectFestival(currentFestival.id).catch((err) => Sentry.captureException(err));
        },
      }}
    />
  );

  // Search found nothing on the selected day. A selected-day match hidden by the
  // stage or my-picks filter says so; a match on another day lists those days;
  // otherwise the artist is not in the lineup.
  const searchHidden = searchHiddenByFilters(
    allSets.filter((s) => s.dayIndex === selectedDay),
    searchQuery,
    stages,
  );
  const searchCopy = searchEmptyCopy(
    searchQuery,
    selectedDayLabel ?? COPY.schedule.thisDay,
    otherDayGroups.length > 0,
    searchHidden,
  );
  const searchEmptyState = (
    <>
      <EmptyState
        align="top"
        icon="search"
        title={searchCopy.title}
        message={searchCopy.message}
        // The search field's X clears the text, so only the filters need a button here.
        action={
          searchHidden
            ? { label: searchCopy.actionLabel, onPress: () => clearScheduleFilters({ keepSearch: true }) }
            : undefined
        }
      />
      {otherDayMatches}
    </>
  );

  // The empty list blames the filter that caused it (search, then My picks, then
  // the stage filter) and offers the button that undoes it. Only an empty day
  // falls through to the day copy below.
  const emptyReason = scheduleEmptyReason({
    query: searchQuery,
    onlyMine,
    hasAnyPick: canFilterMine,
    stageFilterActive,
    genreFilterActive,
    viewAsName: viewAs.target?.name,
  });
  const filterEmptyState = (reason: ScheduleFilterReason) => {
    const copy = scheduleEmptyCopy(reason, selectedDayLabel ?? COPY.schedule.thisDay, viewAs.target?.name);
    return (
      <EmptyState
        icon={reason === 'picks' || reason === 'viewAs' ? CONCEPT_IONICON.picks : 'options-outline'}
        title={copy.title}
        message={copy.message}
        action={copy.actionLabel ? { label: copy.actionLabel, onPress: () => undoScheduleFilter(reason) } : undefined}
      />
    );
  };

  // A festival with no days at all has no "other day" to pick, so "No sets for this day" would mislead.
  const noDaysState = (
    <EmptyState
      illustration="lineup"
      title={DISCOVER_COPY.banner.title}
      message={COPY.grid.noDaysBody}
    />
  );

  // A filtered-out day still HAS sets, so the filter is blamed instead of the
  // false "No sets for this day". The timeless-sets hint still wins when the day
  // has TBA sets (timelessSets non-empty).
  // "Times not announced" is true only when no set on the day has a time. A TBA set beside timed sets
  // that a filter hid must still blame the filter, which offers the button that undoes it.
  const dayTimesPending =
    timelessSets.length > 0 &&
    dayTimesNotOut(currentFestival, festivalDays, allSets.filter((s) => s.dayIndex === selectedDay));
  const emptyScheduleState =
    untimedSearch ? null : emptyReason === 'search' ? (
      searchEmptyState
    ) : emptyReason !== 'day' && !dayTimesPending ? (
      filterEmptyState(emptyReason)
    ) : days.length === 0 ? (
      noDaysState
    ) : timesOff ? (
      <EmptyState
        icon="time-outline"
        title={COPY.grid.timesOffTitle}
        message={COPY.grid.timesOffBody}
        action={{ label: COPY.grid.openCards, onPress: () => setScheduleView('cards') }}
      />
    ) : !stages.length && timedSets.length > 0 ? (
      <EmptyState
        icon="time-outline"
        title={COPY.grid.noStagesTitle}
        message={COPY.grid.noStagesBody}
        action={{ label: COPY.grid.openCards, onPress: () => setScheduleView('cards') }}
      />
    ) : (
      <EmptyState
        icon="musical-notes"
        illustration={dayTimesPending ? 'lineup' : undefined}
        title={
          !dayTimesPending
            ? COPY.grid.noSetsTitle
            : timelessSets.some((s) => s.startTime)
              ? tbaListTitle(timelessSets)
              : COPY.grid.tbaTitle
        }
        message={dayTimesPending ? COPY.grid.tbaBody : COPY.grid.noSetsBody}
        action={dayTimesPending ? { label: COPY.grid.openCards, onPress: () => setScheduleView('cards') } : showAnotherDayAction}
      />
    );

  // Cards-view empty element. Layers the honest cases: a failed load (error +
  // retry), the filter that emptied the day, and the plain empty-day state.
  const cardsEmpty = scheduleColdLoading ? (
    // The FlatList's contentContainerStyle already applies hPad here.
    <ScheduleSkeleton />
  ) : scheduleLoadError ? (
    errorScheduleState
  ) : emptyReason === 'search' ? (
    searchEmptyState
  ) : emptyReason !== 'day' ? (
    filterEmptyState(emptyReason)
  ) : days.length === 0 ? (
    noDaysState
  ) : (
    <EmptyState
      icon="musical-notes"
      illustration={allSets.length === 0 ? 'lineup' : undefined}
      title={allSets.length === 0 ? COPY.grid.lineupNotOutTitle : COPY.grid.noSetsTitle}
      message={allSets.length === 0 ? COPY.grid.lineupNotOutBody : COPY.grid.noSetsBody}
      action={showAnotherDayAction}
    />
  );

  // No festival selected — show the festival selector. FestivalList owns its own
  // loading (skeleton), error, and empty states (F21); the screen no longer
  // pre-empts them with a separate spinner/EmptyState, which produced two
  // different-looking treatments for the identical condition.
  if (!currentFestival || pickingFestival) {
    return (
      <SchedulePickerView
        currentFestival={currentFestival}
        offlineMode={offlineMode}
        pickingFestival={pickingFestival}
        setPickingFestival={setPickingFestival}
      />
    );
  }

  // DC1 — a filter is "active" when it's currently hiding/altering rows. The
  // search and filter panels stay forced-open while their state is active so a
  // user can always see (and clear) a filter that's shrinking the schedule,
  // even though both default to collapsed.
  // Hidden days are a preference, not a filter, so they never force the panel open.
  const filtersActive = mineActive || stageFilterActive || genreFilterActive;
  const searchOpen = showSearch || searchQuery.length > 0;
  const filtersOpen = showFilters || filtersActive;
  // Any narrowing in effect ('day' means none) — gates the results-summary +
  // Clear-all chip.
  const anyFilterActive = emptyReason !== 'day';

  // Schedule controls (Now & Next, phase actions, stage filters).
  // In Cards view these ride in the FlatList's ListHeaderComponent so the WHOLE
  // page scrolls as one — the cards get full height instead of a small window
  // pinned under a tall fixed chrome stack. In Timeline view they stay fixed
  // above the bounded 2D timeline (which manages its own internal scroll).
  const controls = (
    <ScheduleControls
      activeGenres={activeGenres}
      activeStages={activeStages}
      anyFilterActive={anyFilterActive}
      canFilterMine={canFilterMine}
      canFilterStages={canFilterStages}
      clearAllFilters={clearAllFilters}
      currentProfile={currentProfile}
      days={days}
      dismissPhaseBand={dismissPhaseBand}
      dismissedPhase={dismissedPhase}
      filteredSets={filteredSets}
      entryCardCount={entryCards.length}
      filtersOpen={filtersOpen}
      genreAttribution={genreAttribution}
      genreChips={genreChips}
      genreFilterActive={genreFilterActive}
      groupBy={groupBy}
      hPad={hPad}
      hiddenDays={hiddenDays}
      homeActions={homeActions}
      mineActive={mineActive}
      onlyMine={onlyMine}
      panelOpen={showFilters}
      phase={phase}
      ready={ready}
      resolveStageColor={resolveStageColor}
      searchOpen={searchOpen}
      setActiveGenres={setActiveGenres}
      setActiveStages={setActiveStages}
      setHiddenDays={setHiddenDays}
      setOnlyMine={setOnlyMine}
      setScheduleGroupBy={setScheduleGroupBy}
      stageFilterActive={stageFilterActive}
      stages={stages}
      timelessSets={timelessSets}
      // A day with no timed set shows neither: "No clashes" above an empty day would mislead.
      timelineStatus={
        viewMode === 'timeline' && hasTimeline ? (
          <TimelineStatus allSets={allSets} days={days} picks={myPicks} b2bSeparator={currentFestival.b2bSeparator} />
        ) : null
      }
      user={user}
      viewAs={viewAs}
      viewMode={viewMode}
      visibleDays={visibleDays}
      zoneLabel={zoneLabel}
    />
  );

  // The Now button lives in the header's trailing slot. Before the festival it opens "Coming up", which
  // is empty until a set has a time.
  const headerActions = phase === 'pre' && !festivalHasTimedSets ? null : <ScheduleHeaderActions phase={phase} />;

  // A wide screen has room for the days beside the view switcher. Before set times are out the search button
  // fills that row, a one-day festival has no day chips, and large text needs both widths.
  const daysInRow = wide && !largeText && festivalHasTimedSets && days.length > 1;
  const dayChips = <ScheduleDayChips hPad={daysInRow ? 0 : hPad} />;

  return (
    // ScreenHeader owns the top safe-area inset (insets.top + spacing[2]) — the
    // native Tabs nav header is hidden (see (tabs)/_layout.tsx), so this is the
    // single top of the screen, sitting above the consolidated control row.
    <View style={styles.container} testID="schedule-screen">
      <ScreenHeader
        title={currentFestival.name}
        // Two lines only where one would cut most names: beside the Now pill, which is not drawn
        // after the festival, or in large text.
        titleLines={largeText || (headerActions && phase !== 'post') ? 2 : 1}
        // Below 375 dp or at large text a long name does not fit beside the Now pill, even on two lines.
        actionsBelow={(largeText || width < 375) && !!headerActions && phase !== 'post'}
        right={headerActions}
        onTitlePress={() => setPickingFestival(true)}
        titleAccessibilityLabel={COPY.scheduleLabels.switchFestivalA11y(currentFestival.name)}
      />
      <StaleRow show={refreshFailed} onRetry={handleRefresh} />
      {/* DC1 — one consolidated control row: the view switcher and the
          search/filter toggles, or the search row while search is open. The
          filters fold inline below (in `controls`) only when their toggle is on
          or they carry active state, reclaiming vertical space. */}
      <ScheduleViewSwitcher
        timesNotOut={!festivalHasTimedSets}
        filtersActive={filtersActive}
        filtersOpen={filtersOpen}
        hasFilterPanel={hasFilterPanel}
        hPad={hPad}
        revealControls={revealControls}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        setScheduleView={setScheduleView}
        setSearchQuery={setSearchQuery}
        setShowFilters={setShowFilters}
        setShowSearch={setShowSearch}
        showSearch={showSearch}
        viewMode={viewMode}
        wide={wide}
        dayChips={daysInRow ? dayChips : null}
      />
      {/* Outside both scrolling bodies, so the day always shows and changes without a scroll back up. */}
      {daysInRow ? null : dayChips}

      {/* Schedule body — view-mode specific. In both views the WHOLE page
          scrolls as one: Cards carries the `controls` in the FlatList's
          ListHeaderComponent, and Timeline puts them above a timeline sized to
          the full viewport, so scrolling past them shows the timeline full size. */}
      {viewMode === 'cards' ? (
        <ScheduleCardsView
          cardsEmpty={cardsEmpty}
          cardsSeparator={cardsSeparator}
          controls={controls}
          genreFilterActive={genreFilterActive}
          hPad={hPad}
          handleCardsScroll={handleCardsScroll}
          hideScrollTop={hideScrollTop}
          keyExtractor={keyExtractor}
          listBottomPad={listBottomPad}
          listRef={listRef}
          otherDayMatches={otherDayMatches}
          phase={phase}
          refreshControl={refreshControl}
          renderRow={renderRow}
          rows={gridRows}
          scheduleViewportBottomInset={scheduleViewportBottomInset}
          scrollCardsToTop={scrollCardsToTop}
          searchQuery={searchQuery}
          showScrollTop={showScrollTop}
          stageFilterActive={stageFilterActive}
        />
      ) : (
        <ScheduleTimelineView
          announced={announced}
          controls={controls}
          currentFestival={currentFestival}
          days={days}
          emptyScheduleState={emptyScheduleState}
          errorScheduleState={errorScheduleState}
          getMyPick={getMyPick}
          hPad={hPad}
          handleSetPress={handleSetPress}
          hasTimeline={hasTimeline}
          height={height}
          lineupStandsIn={lineupStandsIn}
          listBottomPad={listBottomPad}
          otherDayMatches={otherDayMatches}
          refreshControl={refreshControl}
          resolveStageColor={resolveStageColor}
          scheduleColdLoading={scheduleColdLoading}
          scheduleLoadError={scheduleLoadError}
          scheduleViewportBottomInset={scheduleViewportBottomInset}
          selectedDay={selectedDay}
          setTimelineControlsH={setTimelineControlsH}
          setTimelineViewportH={setTimelineViewportH}
          tbaSection={tbaSection}
          timeBounds={timeBounds}
          timedSets={timedSets}
          timelineControlsH={timelineControlsH}
          timelineScrollRef={timelineScrollRef}
          timelineViewportH={timelineViewportH}
          visibleStages={visibleStages}
        />
      )}
    </View>
  );
}
