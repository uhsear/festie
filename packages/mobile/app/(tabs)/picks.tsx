import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  View,
  Text,
  BackHandler,
  Platform,
  Share,
  type FlatList,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useAuthStore,
  useCrewStore,
  useFestivalDataStore,
  useUIStore,
  selectMyPicks,
} from '@festie/shared/stores';
import { usePickActions, useFestival, usePicksPlan, usePickClear, useBulkAddPicks, useFestivalEnded, useFestivalReadOnly, useInterestedRows } from '@festie/shared/hooks';
import type { FestivalSet, Priority } from '@festie/shared/types';
import {
  artistDisplayName,
  buildBulkPickGroups,
  type PicksRow,
  type PicksFilter,
  type PicksGroupMode,
  type PicksOrder,
  type PlanListItem,
  type PlanListKind,
  buildListenList,
  listenListText,
  buildMyDayByDay,
  buildPlanList,
  filterPickMap,
  filterPlanListItems,
  planListWithoutPicks,
  isSetScheduled,
  markedWithoutSet,
  resolveFestivalTimeZone,
  clashBadgeBySetId,
  fmtZonedClock,
  spotifyAttributionFor,
} from '@festie/shared/utils';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { COPY, SHARE_FAILED_COPY, clashCount } from '@festie/shared/constants';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useHaptics } from '../../hooks/useHaptics';
import { useNow } from '../../hooks/useNow';
import { duration as motionDuration, durationEffects, durationSpatial, easing } from '@festie/shared/tokens';
import { safeStageColor } from '../../lib/stageColor';
import { priorityColor } from '../../lib/priorityColor';
import { undoNotifier } from '../../lib/undoNotifier';
import { setReturnTo } from '../../lib/returnTo';
import { chunkCells, useColumns } from '../../lib/columns';
import { returnedPick } from '../../lib/settle';
import { CONCEPT_IONICON } from '../../lib/conceptIcons';
import PriorityIcon from '../../components/PriorityIcon';
import ScreenHeader from '../../components/ScreenHeader';
import StaleRow from '../../components/StaleRow';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import PullRefreshControl from '../../components/PullRefreshControl';
import Button from '../../components/Button';
import AppPressable from '../../components/AppPressable';
import SetCardMobile from '../../components/SetCardMobile';
import { WalkRow, GapRow, MeetRow, PlanListRow } from '../../components/PlanRows';
import { usePicksCalendar } from '../../hooks/usePicksCalendar';
import PicksShareMenu from '../../components/picks/PicksShareMenu';
import CrewSuggestionStrip from '../../components/CrewSuggestionStrip';
import MarkedNoSet from '../../components/MarkedNoSet';
import PicksListenSection from '../../components/picks/PicksListenSection';
import PicksSummaryRow from '../../components/picks/PicksSummaryRow';
import PicksControlsRow from '../../components/picks/PicksControlsRow';
import PicksOrderRow from '../../components/picks/PicksOrderRow';
import PicksSearchField from '../../components/picks/PicksSearchField';
import PicksBulkPanel from '../../components/picks/PicksBulkPanel';
import PicksHeader from '../../components/picks/PicksHeader';
import PicksNoFestivalState from '../../components/picks/PicksNoFestivalState';
import Separator from '../../components/picks/Separator';
import PicksSkeleton from '../../components/picks/PicksSkeleton';
import { useStyles } from '../../components/picks/styles';
import OfflineReadinessCard from '../../components/OfflineReadinessCard';
import DeferUntilFocused from '../../components/DeferUntilFocused';

/**
 * A flattened list row: a collapsible group header, a sub-group header, or a
 * picked set. One FlatList (rather than nested .map in a ScrollView) keeps list
 * virtualization across the whole picks plan. Built by the shared usePicksPlan.
 */
type Row =
  | PicksRow
  | { kind: 'walk'; key: string; minutes: number; fromStage: string }
  | { kind: 'gap'; key: string; minutes: number }
  | { kind: 'meet'; key: string; label: string; location: string; timeLabel: string }
  | { kind: 'planItem'; key: string; item: PlanListItem; listKind: PlanListKind };
type SetRow = Extract<Row, { kind: 'set' }>;
/** A list row as drawn: on a wide screen, neighbouring sets share one. */
type GridRow = Row | { kind: 'cells'; key: string; items: SetRow[] };

const SCROLL_TOP_THRESHOLD = 520;

/** The row that last left or came back. Rows move only until it is settled. */
type RowMove = { id: string; phase: 'leaving' | 'returning' | 'settled' };

/** The fold mark of a group header: one chevron that turns, down when folded and up when open. */
function FoldChevron({ collapsed }: { collapsed: boolean }) {
  const t = useTokens();
  const reduceMotion = useReduceMotion();
  const to = collapsed ? 0 : 180;
  const turn = useSharedValue(to);
  useEffect(() => {
    turn.set(
      reduceMotion
        ? to
        : withTiming(to, { duration: durationSpatial.fast, easing: Easing.bezier(...easing.standard.bezier) }),
    );
  }, [to, reduceMotion, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  return (
    <Animated.View style={style}>
      <Ionicons name="chevron-down" size={t.iconSize.sm} color={t.colors.text.muted} />
    </Animated.View>
  );
}

function PicksScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const haptics = useHaptics();

  // Respect the iOS home indicator (~34pt on iPhone 12+/13+/14+) so the last
  // picks scroll clear of the tab bar / indicator with a little breathing room.
  // The static `listContent` style can't read `insets`, so layer it on inline.
  const listContentStyle = useMemo(
    () => [styles.listContent, { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) }],
    [styles.listContent, insets.bottom, t.spacing],
  );

  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const user = useAuthStore((s) => s.user);
  const currentProfile = useFestivalDataStore((s) => s.currentProfile);
  const myPicks = useFestivalDataStore(selectMyPicks);
  const [move, setMove] = useState<RowMove | null>(null);
  // Picks removed on this screen. One picked elsewhere is not an Undo, so it does not animate.
  const [removedIds, setRemovedIds] = useState<readonly string[]>([]);
  const [shownPicks, setShownPicks] = useState(myPicks);
  if (myPicks !== shownPicks) {
    setShownPicks(myPicks);
    // In the render that draws the row: from an effect, the rows would jump first.
    const id = returnedPick(removedIds, shownPicks, myPicks);
    if (id) setMove({ id, phase: 'returning' });
  }
  const sets = useFestivalDataStore((s) => s.sets);
  const stages = useFestivalDataStore((s) => s.stages);
  // Raw festival days (FestivalDay[]) — needed for the TZ-/date-aware interval
  // math in getSetTimeBounds / buildPickConflicts, which index `days[dayIndex]`
  // positionally. The lightweight `getDays()` shape below (index/label/date) is
  // kept separate for the UI grouping headers.
  const storeDays = useFestivalDataStore((s) => s.days);
  const isLoading = useFestivalDataStore((s) => s.isLoading);
  const error = useFestivalDataStore((s) => s.error);
  const refreshFailed = useFestivalDataStore((s) => s.refreshFailed);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const selectFestival = useFestivalDataStore((s) => s.selectFestival);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);

  // A cold start can land here before any screen loaded the catalogue; without this the loading state never resolves.
  useEffect(() => {
    // Read the load flags at fire time: depending on them re-fires this after every load, and an empty catalogue never stops.
    const { isLoading: loading, error: loadError } = useFestivalDataStore.getState();
    if (!currentFestival && festivals.length === 0 && !loading && !loadError) {
      loadFestivals().catch(() => {});
    }
  }, [currentFestival, festivals.length, loadFestivals]);

  const { exportBusy, handleAddToCalendar } = usePicksCalendar();
  const [bulkOpen, setBulkOpen] = useState(false);
  // The error string is store-wide and lingers until the next load, so a dismissal is keyed to the text.
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const [bulkPriority, setBulkPriority] = useState<Priority>('must');

  // ── Organize / focus controls (shared with web) ─────────────────────────
  const plan = usePicksPlan({ nowMs: useNow(60_000) });
  const {
    groupMode,
    order,
    setOrder,
    effectiveFilter,
    search,
    setSearch,
    stats,
    conflictGroups,
    openClashes,
    rows,
    filtersActive,
    toggleCollapsed,
    toggleFilter,
    setGroupMode,
    clearFilters: clearPlanFilters,
  } = plan;
  const [searchOpen, setSearchOpen] = useState(false);
  // The fold under the chips: group, order and search.
  const [optionsOpen, setOptionsOpen] = useState(false);
  // My day replaces the day/priority grouping; a plan list replaces the whole plan.
  const [myDayMode, setMyDayMode] = useState(false);
  const [planList, setPlanList] = useState<PlanListKind | null>(null);
  // Archived festivals are read-only: the controls below are disabled, and this stops any other route in.
  const readOnly = useFestivalReadOnly();
  const ended = useFestivalEnded();
  // Every clash has a set that already ended, so no clash card is left to scroll to.
  const clashesOver = conflictGroups.length > 0 && openClashes.length === 0;
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [listenOpen, setListenOpen] = useState(false);
  const listRef = useRef<FlatList<GridRow>>(null);
  // The clash chip on the schedule opens this tab with show=clashes.
  const { show } = useLocalSearchParams<{ show?: string }>();
  const [clashY, setClashY] = useState<number | null>(null);
  const selectClashFilter = useEffectEvent(() => {
    setPlanList(null);
    // A kept search would hide clashing sets, behind a field the closed fold does not show.
    setSearch('');
    setSearchOpen(false);
    if (effectiveFilter !== 'clashes') toggleFilter('clashes');
  });
  useEffect(() => {
    if (show !== 'clashes' || clashY === null) return;
    // Nothing can be decided on a read-only festival, so filter to the clashing sets instead.
    if (readOnly) {
      // A frame later: a state change does not belong in the effect body.
      requestAnimationFrame(() => selectClashFilter());
      // The tab stays mounted, and an old offset would land past the shorter list.
      listRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion });
    } else if (ended || clashesOver) {
      // Over but not archived yet, or only past clashes: it has no clash cards either.
      requestAnimationFrame(() => selectClashFilter());
      listRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion });
    } else {
      listRef.current?.scrollToOffset({ offset: clashY, animated: !reduceMotion });
    }
    const shown = ended || clashesOver ? conflictGroups.length : openClashes.length;
    AccessibilityInfo.announceForAccessibility(shown ? clashCount(shown) : COPY.clash.none);
    router.setParams({ show: undefined });
  }, [show, clashY, reduceMotion, conflictGroups.length, openClashes.length, router, readOnly, ended, clashesOver]);

  // usePicks() also follows the crew roster, which would re-render this screen on every crew mate's pick.
  const { canPick, savePick } = usePickActions();
  const { getDays, getStageColor, getStageName } = useFestival();
  const clearPick = usePickClear(undoNotifier);
  const { busyKey: bulkBusyKey, add: bulkAdd } = useBulkAddPicks(undoNotifier);

  const days = useMemo(() => getDays(), [getDays]);
  const conflictIds = plan.clashIds;
  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  const crewFestivalId = useCrewStore((s) => s.activeCrew?.festivalId);
  const festivalTimeZone = resolveFestivalTimeZone(currentFestival);
  const separator = currentFestival?.b2bSeparator;

  const clashBadges = useMemo(
    () => clashBadgeBySetId(conflictGroups.flatMap((g) => g.pairs), separator),
    [conflictGroups, separator],
  );

  const myNotes = currentProfile?.notes;
  const myReminders = currentProfile?.reminders;
  const getMyPick = useCallback(
    (setId: string) => (canPick ? (myPicks?.[setId] ?? null) : undefined),
    [canPick, myPicks],
  );
  const getMyNote = useCallback((setId: string) => myNotes?.[setId], [myNotes]);
  const getMyReminder = useCallback((setId: string) => myReminders?.[setId], [myReminders]);
  const planListInput = useMemo(
    () => ({ sets, days: storeDays, timeZone: festivalTimeZone, notes: myNotes, reminders: myReminders, myPicks: myPicks ?? undefined }),
    [sets, storeDays, festivalTimeZone, myNotes, myReminders, myPicks],
  );
  const reminderItems = useMemo(() => buildPlanList('reminders', planListInput), [planListInput]);
  const noteItems = useMemo(() => buildPlanList('notes', planListInput), [planListInput]);
  const ownPlanList = planListWithoutPicks({
    readOnly,
    picks: stats.total,
    notes: noteItems.length,
    reminders: reminderItems.length,
  });
  const planListPinned = ownPlanList !== null;
  // A list that empties (last note removed) falls back to the plan instead of stranding the user.
  const activePlanList =
    planList === 'reminders' && reminderItems.length > 0
      ? 'reminders'
      : planList === 'notes' && noteItems.length > 0
        ? 'notes'
        : ownPlanList;

  // Android Back closes transient inline modes before it leaves the tab, like the
  // Lineup tab. useFocusEffect matters because native tabs keep screens mounted.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (searchOpen) {
          setSearch('');
          setSearchOpen(false);
          return true;
        }
        if (bulkOpen) {
          setBulkOpen(false);
          return true;
        }
        if (activePlanList) {
          // A pinned list has nothing behind it, so Back leaves the tab.
          if (!planListPinned) setPlanList(null);
          return !planListPinned;
        }
        if (myDayMode) {
          setMyDayMode(false);
          return true;
        }
        return false;
      });
      return () => subscription.remove();
    }, [searchOpen, bulkOpen, activePlanList, planListPinned, myDayMode, setSearch]),
  );

  const listRows = useMemo<Row[]>(() => {
    if (activePlanList) {
      const items = filterPlanListItems(activePlanList === 'reminders' ? reminderItems : noteItems, search, stages);
      const out: Row[] = [];
      const known = new Set(days.map((d) => d.index));
      const emit = (groupId: string, label: string, groupItems: PlanListItem[]) => {
        if (groupItems.length === 0) return;
        const collapsed = plan.collapsed.has(groupId);
        out.push({ kind: 'group', key: `g-${groupId}`, groupId, label, count: groupItems.length, collapsed });
        if (collapsed) return;
        groupItems.forEach((item) =>
          out.push({ kind: 'planItem', key: `plan-${activePlanList}-${item.set.id}`, item, listKind: activePlanList }),
        );
      };
      days.forEach((day) => emit(`day-${day.index}`, day.label || day.date, items.filter((i) => i.dayIndex === day.index)));
      emit('day-tba', 'Unscheduled', items.filter((i) => i.dayIndex == null || !known.has(i.dayIndex)));
      return out;
    }
    if (!myDayMode) return rows;

    // My day covers the picks the current filter and search leave in the plan.
    // Membership ignores collapsed groups in By day / By priority, which emit only their header.
    const visiblePicks = filterPickMap({
      sets,
      picks: myPicks ?? undefined,
      stages,
      filter: effectiveFilter,
      search,
      clashIds: conflictIds,
    });
    const out: Row[] = [];
    const myDays = buildMyDayByDay({
      sets,
      myPicks: visiblePicks,
      days: storeDays,
      timeZone: festivalTimeZone,
      stages,
      meetingPoints,
      conflictGroups,
      b2bSeparator: separator,
    });
    myDays.forEach(({ dayIndex, label, myDay }) => {
      const groupId = `myday-${dayIndex}`;
      const collapsed = plan.collapsed.has(groupId);
      out.push({ kind: 'group', key: `g-${groupId}`, groupId, label, count: myDay.pickCount, collapsed });
      if (collapsed) return;
      for (const section of myDay.sections) {
        out.push({
          kind: 'subgroup',
          key: `sg-${dayIndex}-${section.part}`,
          label: section.title,
          count: section.items.filter((i) => i.kind === 'set').length,
        });
        for (const item of section.items) {
          if (item.kind === 'set') {
            // "6 min walk from Unknown" says nothing, so a walk from an unnamed stage is left out.
            const fromStage = item.walkFromPrev ? getStageName(item.walkFromPrev.fromStageId) : '';
            if (item.walkFromPrev && fromStage) {
              out.push({ kind: 'walk', key: `walk-${item.key}`, minutes: item.walkFromPrev.minutes, fromStage });
            }
            out.push({ kind: 'set', key: item.key, set: item.set, priority: visiblePicks[item.set.id]! });
          } else if (item.kind === 'gap') {
            out.push({ kind: 'gap', key: item.key, minutes: item.minutes });
          } else {
            out.push({
              kind: 'meet',
              key: item.key,
              label: item.label,
              location: item.location,
              timeLabel: fmtZonedClock(item.startMs, festivalTimeZone),
            });
          }
        }
      }
      if (myDay.unscheduled.length > 0) {
        out.push({
          kind: 'subgroup',
          key: `sg-${dayIndex}-unscheduled`,
          label: COPY.myDay.unscheduled,
          count: myDay.unscheduled.length,
        });
        myDay.unscheduled.forEach((set) =>
          out.push({ kind: 'set', key: `set-${set.id}`, set, priority: visiblePicks[set.id]! }),
        );
      }
    });
    const noDay = sets.filter((s) => visiblePicks[s.id] && !isSetScheduled(s, storeDays));
    if (noDay.length > 0) {
      const collapsed = plan.collapsed.has('myday-tba');
      out.push({ kind: 'group', key: 'g-myday-tba', groupId: 'myday-tba', label: 'Unscheduled', count: noDay.length, collapsed });
      if (!collapsed) {
        noDay.forEach((set) => out.push({ kind: 'set', key: `set-${set.id}`, set, priority: visiblePicks[set.id]! }));
      }
    }
    return out;
  }, [
    activePlanList,
    reminderItems,
    noteItems,
    search,
    separator,
    getStageName,
    days,
    plan.collapsed,
    myDayMode,
    rows,
    effectiveFilter,
    conflictIds,
    myPicks,
    sets,
    storeDays,
    festivalTimeZone,
    stages,
    meetingPoints,
    conflictGroups,
  ]);

  // My day stays one column: its walk, gap and meet rows sit between the sets and show an order in time.
  const cols = useColumns(300);
  const gridRows = useMemo(
    () => chunkCells(listRows, myDayMode ? 1 : cols, (row) => row.kind === 'set'),
    [listRows, myDayMode, cols],
  );

  // With two columns the cards change rows, so there is nothing to slide.
  const oneColumn = gridRows === listRows;
  const moving = oneColumn && !!move && move.phase !== 'settled';
  const settleRows = useCallback(
    () => setMove((cur) => (cur && cur.phase !== 'settled' ? { ...cur, phase: 'settled' } : cur)),
    [],
  );
  useEffect(() => {
    if (!move || move.phase === 'settled') return;
    // Longer than the slide, which starts a frame or more after this timer.
    const timer = setTimeout(settleRows, durationSpatial.slow);
    return () => clearTimeout(timer);
  }, [move, settleRows]);

  const handlePickChange = useCallback(
    (set: FestivalSet, priority: Priority | null) => {
      if (!currentFestival || readOnly) return;
      if (priority === null) {
        setMove({ id: set.id, phase: 'leaving' });
        setRemovedIds((ids) => (ids.includes(set.id) ? ids : [...ids, set.id]));
        // A frame later: the row must be drawn with its exit before it goes.
        requestAnimationFrame(() => clearPick(set.id, artistDisplayName(set, currentFestival.b2bSeparator)));
      } else {
        savePick(currentFestival.id, set.id, priority).catch((e) => {
          haptics.warning();
          undoNotifier.error(mapErrorToUserMessage(e, "Couldn't save your pick. Try again."));
        });
      }
    },
    [currentFestival, readOnly, savePick, clearPick, haptics],
  );

  const toggleCollapse = useCallback(
    (groupId: string) => {
      haptics.tap();
      toggleCollapsed(groupId);
    },
    [haptics, toggleCollapsed],
  );

  const setFocusFilter = useCallback(
    (next: PicksFilter) => {
      haptics.select();
      // Tap an active chip to clear it (back to the whole plan).
      setPlanList(null);
      // All also leaves My day, which draws it as not selected.
      if (next === 'all') setMyDayMode(false);
      toggleFilter(next);
    },
    [haptics, toggleFilter],
  );

  const setGroupModeHaptic = useCallback(
    (mode: PicksGroupMode | 'myday') => {
      haptics.select();
      setPlanList(null);
      setMyDayMode(mode === 'myday');
      if (mode !== 'myday') setGroupMode(mode);
    },
    [haptics, setGroupMode],
  );

  const togglePlanList = useCallback(
    (kind: PlanListKind) => {
      haptics.select();
      setPlanList((cur) => (cur === kind && !planListPinned ? null : kind));
    },
    [haptics, planListPinned],
  );

  const setOrderHaptic = useCallback(
    (next: PicksOrder) => {
      haptics.select();
      setPlanList(null);
      setOrder(next);
    },
    [haptics, setOrder],
  );

  const clearFilters = useCallback(() => {
    haptics.tap();
    clearPlanFilters();
    setPlanList(null);
    setSearchOpen(false);
  }, [haptics, clearPlanFilters]);

  // ── Bulk pick helpers ───────────────────────────────────────────────────
  // Group every cached set (all days) by stage and by artist genre so the user
  // can add a whole group in ONE coalesced write via useBulkAddPicks.
  const bulkGroups = useMemo(() => buildBulkPickGroups(sets, stages, getStageName), [sets, stages, getStageName]);
  const stageGroups = bulkGroups.stages;
  const genreGroups = bulkGroups.genres;
  // The genre groups are named from Spotify genres, so they carry the attribution (Spotify Developer Policy II.4).
  const genreAttribution = useMemo(() => spotifyAttributionFor(sets.flatMap((set) => set.artists ?? [])), [sets]);
  const hasBulkGroups = stageGroups.length > 0 || genreGroups.length > 0;

  const handleBulkApply = useCallback(
    (group: (typeof stageGroups)[number]) => {
      bulkAdd(group, bulkPriority).then((result) => {
        if (result === 'added') haptics.success();
        else if (result === 'failed') haptics.warning();
      });
    },
    [bulkAdd, bulkPriority, haptics],
  );

  const renderCard = useCallback(
    (item: SetRow) => {
      const card = (
        <SetCardMobile
          set={item.set}
          stageName={getStageName(item.set.stageId) || ''}
          stageColor={safeStageColor(getStageColor(item.set.stageId), t.colors.text.muted)}
          myPick={getMyPick(item.set.id)}
          onPickChange={(priority) => handlePickChange(item.set, priority)}
          onPress={() => router.push(`/set/${item.set.id}`)}
          hasConflict={conflictIds.has(item.set.id)}
          clashLabel={clashBadges.get(item.set.id)?.label}
          hasNote={!!getMyNote(item.set.id)}
          b2bSeparator={currentFestival?.b2bSeparator}
          onListen={() => router.push(`/set/${item.set.id}?listen=1`)}
          reminderMinutes={getMyReminder(item.set.id)}
        />
      );
      // Only the row that leaves or comes back gets motion, and only while it does: FlatList re-mounts rows
      // while scrolling, and motion on every row replayed there. A returned row keeps its wrapper once settled,
      // because taking it off would mount the card again.
      if (!oneColumn || item.set.id !== move?.id) return card;
      return (
        <Animated.View
          entering={reduceMotion ? undefined : move.phase === 'returning' ? FadeIn.duration(durationEffects.med) : undefined}
          exiting={reduceMotion ? undefined : move.phase === 'leaving' ? FadeOut.duration(durationEffects.fast) : undefined}
        >
          {card}
        </Animated.View>
      );
    },
    [
      getStageName,
      getStageColor,
      getMyPick,
      getMyNote,
      getMyReminder,
      handlePickChange,
      conflictIds,
      clashBadges,
      router,
      t,
      currentFestival?.b2bSeparator,
      move,
      oneColumn,
      reduceMotion,
    ],
  );

  const renderItem = useCallback(
    ({ item }: { item: GridRow }) => {
      if (item.kind === 'group') {
        const noun = activePlanList === 'notes' ? 'note' : activePlanList === 'reminders' ? 'reminder' : 'pick';
        return (
          <AppPressable
            style={styles.dayHeader}
            onPress={() => toggleCollapse(item.groupId)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ expanded: !item.collapsed }}
            accessibilityLabel={`${item.label}, ${item.count} ${noun}${item.count === 1 ? '' : 's'}`}
          >
            {item.priority ? <PriorityIcon priority={item.priority} size={t.iconSize.sm} color={priorityColor(t, item.priority)} filled /> : null}
            <Text style={styles.dayLabel} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>
              {item.label}
            </Text>
            <View style={styles.countPill}>
              <Text style={styles.countText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {item.count}
              </Text>
            </View>
            <FoldChevron collapsed={item.collapsed} />
          </AppPressable>
        );
      }
      if (item.kind === 'subgroup') {
        return (
          <View style={styles.sectionHeader} accessibilityRole="header">
            {item.priority ? <PriorityIcon priority={item.priority} size={t.iconSize.sm} color={priorityColor(t, item.priority)} filled /> : null}
            <Text style={styles.sectionLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {item.label}
            </Text>
            <View style={styles.countPill}>
              <Text style={styles.countText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {item.count}
              </Text>
            </View>
          </View>
        );
      }
      if (item.kind === 'walk') return <WalkRow minutes={item.minutes} fromStage={item.fromStage} />;
      if (item.kind === 'gap') return <GapRow minutes={item.minutes} />;
      if (item.kind === 'meet') {
        return <MeetRow label={item.label} location={item.location} timeLabel={item.timeLabel} />;
      }
      if (item.kind === 'planItem') {
        return (
          <PlanListRow
            item={item.item}
            listKind={item.listKind}
            stageName={getStageName(item.item.set.stageId) || ''}
            b2bSeparator={separator}
            onPress={() => router.push(`/set/${item.item.set.id}`)}
          />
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
    [styles, separator, getStageName, router, t, toggleCollapse, renderCard, cols, activePlanList],
  );

  const keyExtractor = useCallback((item: GridRow) => item.key, []);

  const handleRefresh = useCallback(async () => {
    if (currentFestival) {
      haptics.tap();
      await selectFestival(currentFestival.id).catch(() => {});
    }
  }, [currentFestival, selectFestival, haptics]);

  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    setShowScrollTop((prev) => {
      const next = y > SCROLL_TOP_THRESHOLD;
      return prev === next ? prev : next;
    });
  }, []);

  const scrollToTop = useCallback(() => {
    haptics.tap();
    listRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion });
  }, [haptics, reduceMotion]);


  // Nothing to export / share with zero picks — hide the menu so it can't
  // produce an empty .ics or share an empty plan.
  const noPicks = stats.total === 0;
  const hasOpenMarks = markedWithoutSet(useInterestedRows()).length > 0;

  // One share hub (link, QR, scan, text). The title bar hides it with no picks; the empty state offers the scanner.
  // The share link is a server page, so a guest is asked to sign in first.
  const handleSharePicks = useCallback(() => {
    haptics.tap();
    if (!user) {
      useUIStore.getState().showToast('Sign in to share your picks.', { kind: 'info' });
      setReturnTo('/(tabs)/picks');
      router.push('/(auth)/login');
      return;
    }
    router.push({ pathname: '/plan-share', params: { tab: 'link' } });
  }, [router, haptics, user]);

  // "Listen before you go": every pick by day with Spotify link-outs. No Spotify sign-in.
  const listenList = useMemo(
    () =>
      buildListenList(
        sets.filter((s) => myPicks?.[s.id]),
        storeDays,
        currentFestival?.b2bSeparator,
      ),
    [sets, myPicks, storeDays, currentFestival?.b2bSeparator],
  );
  // The share sheet offers Copy for this text list; Copy link lives in PlanLinkPanel.
  const handleShareListenList = useCallback(() => {
    if (!currentFestival) return;
    haptics.tap();
    Share.share({ message: listenListText(currentFestival.name, listenList) }).catch(() =>
      useUIStore.getState().showToast(SHARE_FAILED_COPY, { kind: 'error' }),
    );
  }, [currentFestival, listenList, haptics]);

  const listenSection =
    listenList.length > 0 ? (
      <PicksListenSection
        handleShareListenList={handleShareListenList}
        listenList={listenList}
        listenOpen={listenOpen}
        setListenOpen={setListenOpen}
      />
    ) : null;

  // ── At-a-glance summary + focus filter chips ─────────────────────────────
  const hasPlan = stats.total > 0 || reminderItems.length > 0 || noteItems.length > 0;
  const summaryRow =
    hasPlan ? (
      <PicksSummaryRow
        activePlanList={activePlanList}
        effectiveFilter={effectiveFilter}
        myDayMode={myDayMode}
        noteItems={noteItems}
        planListPinned={planListPinned}
        reminderItems={reminderItems}
        setFocusFilter={setFocusFilter}
        stats={stats}
        // A second tap returns to the last grouping.
        toggleMyDay={() => setGroupModeHaptic(myDayMode && !activePlanList ? groupMode : 'myday')}
        togglePlanList={togglePlanList}
      />
    ) : null;

  const controlsRow =
    stats.total > 0 ? (
      <PicksControlsRow
        activePlanList={activePlanList}
        groupMode={groupMode}
        myDayMode={myDayMode}
        search={search}
        searchOpen={searchOpen}
        setGroupModeHaptic={setGroupModeHaptic}
        setSearch={setSearch}
        setSearchOpen={setSearchOpen}
      />
    ) : null;

  const orderRow =
    stats.total > 0 && !myDayMode && !activePlanList ? (
      <PicksOrderRow
        order={order}
        setOrderHaptic={setOrderHaptic}
      />
    ) : null;

  const searchField =
    hasPlan && searchOpen ? (
      <PicksSearchField
        search={search}
        setSearch={setSearch}
        planList={activePlanList}
      />
    ) : null;

  const bulkPanel = hasBulkGroups && !ended ? (
    <PicksBulkPanel
      bulkBusyKey={bulkBusyKey}
      bulkOpen={bulkOpen}
      bulkPriority={bulkPriority}
      genreAttribution={genreAttribution}
      genreGroups={genreGroups}
      handleBulkApply={handleBulkApply}
      setBulkOpen={setBulkOpen}
      setBulkPriority={setBulkPriority}
      stageGroups={stageGroups}
    />
  ) : null;

  // Offline, the bar at the top already says these are saved picks, and a retry cannot work.
  const refreshErrorText = error && error !== dismissedError && stats.total > 0 && !offlineMode ? error : null;
  const refreshErrorBanner =
    refreshErrorText ? (
      <View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: t.spacing[2],
          padding: t.spacing[3],
          marginBottom: t.spacing[3],
          borderRadius: t.radii.default,
          borderWidth: 1,
          borderColor: t.colors.accent.coral,
          backgroundColor: t.colors.bg.secondary,
        }}
      >
        <Ionicons name="alert-circle-outline" size={t.iconSize.sm} color={t.colors.accent.coral} />
        <Text style={{ flexShrink: 1, flex: 1, color: t.colors.text.primary }} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {`Couldn’t refresh your picks. ${error}`}
        </Text>
        <Button label="Try again" variant="secondary" size="sm" onPress={handleRefresh} />
        <AppPressable
          onPress={() => setDismissedError(error)}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="close" size={t.iconSize.sm} color={t.colors.text.muted} />
        </AppPressable>
      </View>
    ) : null;

  useEffect(() => {
    // accessibilityLiveRegion is Android-only; announce the same text on iOS.
    if (refreshErrorText && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(`Couldn’t refresh your picks. ${refreshErrorText}`);
    }
  }, [refreshErrorText]);

  // Closing the fold keeps the choices. An empty search closes with it, so Back never closes a hidden field.
  const toggleOptions = () => {
    haptics.tap();
    if (optionsOpen && !search) setSearchOpen(false);
    setOptionsOpen(!optionsOpen);
  };

  const picksHeader = <PicksHeader
    conflictGroups={openClashes}
    controlsRow={controlsRow}
    days={days}
    noPicks={noPicks}
    optionsActive={search.length > 0 || groupMode !== 'day' || order !== 'openers'}
    optionsOpen={optionsOpen}
    orderRow={orderRow}
    pickCount={stats.total}
    refreshErrorBanner={refreshErrorBanner}
    searchField={searchField}
    setClashY={setClashY}
    summaryRow={summaryRow}
    toggleOptions={toggleOptions}
    user={user}
  />;

  // Below the rows, as on web: the first pick stays on screen.
  // itemLayoutAnimation covers only the rows, so the footer slides itself. This works because the list's own
  // footer view is flattened: a ListFooterComponentStyle that draws something would stop the slide.
  const picksFooter = (
    <Animated.View
      style={styles.footer}
      layout={reduceMotion ? undefined : moving ? LinearTransition.duration(durationSpatial.fast) : undefined}
    >
      <CrewSuggestionStrip />
      {noPicks ? null : <MarkedNoSet />}
      {currentFestival && <OfflineReadinessCard festivalId={currentFestival.id} style={styles.offlineCard} />}
      {bulkPanel}
      {listenSection}
    </Animated.View>
  );

  const refreshControl = <PullRefreshControl onRefresh={handleRefresh} />;

  // The wrap is offered only for a crew at this festival.
  const wrapFestivalId = currentFestival && crewFestivalId === currentFestival.id ? currentFestival.id : null;
  const browseAction = { label: 'Browse the lineup', onPress: () => router.navigate('/(tabs)') };
  const scanAction = {
    label: "Scan a friend's QR",
    variant: 'ghost' as const, icon: 'qr-code-outline' as const,
    onPress: () => router.push({ pathname: '/plan-share', params: { tab: 'scan' } }),
  };

  // Distinguish "you have no picks at all" from "your filter/search hid them" so
  // the empty state is honest and offers the right next action.
  const emptyComponent =
    activePlanList ? (
      <EmptyState
        icon="search-outline"
        title={`No matching ${activePlanList}`}
        message={`Nothing matches “${search.trim()}”.`}
        action={{ label: 'Clear filters', onPress: clearFilters }}
      />
    ) : stats.total === 0 && ended ? (
      <EmptyState
        illustration="picks"
        title="You had no picks here"
        action={
          wrapFestivalId
            ? {
                label: COPY.wrap.openNeutral,
                onPress: () => router.push({ pathname: '/wrap', params: { festival: wrapFestivalId, tab: 'crew' } }),
              }
            : browseAction
        }
      />
    ) : stats.total === 0 && hasOpenMarks ? (
      // The header lists the marked acts, and "No picks yet" under them reads as if the mark was lost.
      <View style={{ alignItems: 'center', gap: t.spacing[2] }}>
        <Button label={browseAction.label} onPress={browseAction.onPress} />
        <Button label={scanAction.label} variant={scanAction.variant} onPress={scanAction.onPress} />
      </View>
    ) : stats.total === 0 ? (
      <EmptyState
        illustration="picks"
        title="No picks yet"
        message="Tap Pick on any act and it shows up here."
        action={browseAction}
        secondaryAction={scanAction}
      />
    ) : (
      <EmptyState
        icon="search-outline"
        title="No matching picks"
        message={search.trim() ? `Nothing matches “${search.trim()}”.` : 'No picks in this view.'}
        action={filtersActive ? { label: 'Clear filters', onPress: clearFilters } : undefined}
      />
    );

  let body: React.ReactNode;
  if (!currentFestival) {
    body =
      <PicksNoFestivalState
        currentFestival={currentFestival}
        error={error}
        festivals={festivals}
        isLoading={isLoading}
        loadFestivals={loadFestivals}
      />;
  } else if (isLoading && stats.total === 0 && rows.length === 0 && sets.length === 0) {
    body = <PicksSkeleton />;
  } else if (error && stats.total === 0) {
    body = (
      <LoadErrorState
        title="Couldn’t load your picks"
        message={error}
        action={{ label: 'Try again', onPress: handleRefresh }}
      />
    );
  } else {
    body = (
      <>
      <Animated.FlatList
        ref={listRef}
        data={gridRows}
        itemLayoutAnimation={reduceMotion ? undefined : moving ? LinearTransition.duration(durationSpatial.fast) : undefined}
        // Without it the cells could keep the transition and replay it while scrolling.
        extraData={moving}
        onScrollBeginDrag={settleRows}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        contentContainerStyle={listContentStyle}
        contentInsetAdjustmentBehavior="automatic"
        ListHeaderComponent={picksHeader}
        ListFooterComponent={picksFooter}
        ListEmptyComponent={emptyComponent}
        ItemSeparatorComponent={Separator}
        refreshControl={refreshControl}
        onScroll={handleScroll}
        scrollEventThrottle={64}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        removeClippedSubviews={false}
      />
      </>
    );
  }

  return (
    <View style={styles.container} testID="picks-screen">
      <ScreenHeader
        title={COPY.picks.title}
        icon={CONCEPT_IONICON.picks}
        right={
          currentFestival && !noPicks ? (
            <PicksShareMenu
              exportBusy={exportBusy}
              handleAddToCalendar={handleAddToCalendar}
              handleSharePicks={handleSharePicks}
              signedIn={!!user}
            />
          ) : undefined
        }
      />
      <StaleRow show={refreshFailed} onRetry={handleRefresh} />
      <View style={styles.body}>{body}</View>
      {showScrollTop ? (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(motionDuration.fast)}
          exiting={reduceMotion ? undefined : FadeOut.duration(motionDuration.fast)}
          style={[styles.fab, { bottom: insets.bottom + t.spacing[4] }]}
          pointerEvents="box-none"
        >
          <AppPressable
            style={styles.fabButton}
            onPress={scrollToTop}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Scroll to top"
          >
            <Ionicons name="arrow-up" size={t.iconSize.md} color={t.colors.text.onLightAccent} />
          </AppPressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

export default function PicksTab() {
  return (
    <DeferUntilFocused warmUp>
      <PicksScreen />
    </DeferUntilFocused>
  );
}
