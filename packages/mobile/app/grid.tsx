import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  Animated,
  View,
  Text,
  ScrollView,
  AccessibilityInfo,
  ActivityIndicator,
  Share,
  ActionSheetIOS,
  Alert,
  Platform,
  useWindowDimensions,
  type HostInstance,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { selectMyInterests, selectMyPicks, useFestivalDataStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import {
  usePicks,
  useCanPick,
  useFestival,
  useDayClashes,
  useViewAs,
  useCrew,
  useCurrentFestivalCrew,
  useFestivalReadOnly,
} from '@festie/shared/hooks';
import { COPY, DISCOVER_COPY, PRIORITY_SYMBOLS, clashMinutes } from '@festie/shared/constants';
import {
  festivalLoadState,
  GRID_ZOOM_LEVELS,
  defaultZoomIndex,
  twoUpColumnWidth,
  nowPositionPercent,
  setMinuteRange,
  fmtHour,
  formatSetTimeRange,
  formatTime,
  gridShareText,
  withLink,
  buildFestivalPageUrl,
  buildHomeUrl,
  artistDisplayName,
  nextPickFromMenu,
  pickMenuItems,
  resolveFestivalTimeZone,
  hasAnyPickOrMark,
  isStageFilterActive,
  lineupReplacesEmptyState,
  scheduleEmptyCopy,
  scheduleEmptyReason,
  scheduleResultsSummary,
  buildGridCrewAvatarsBySet,
  type GridCrewProfile,
  searchEmptyCopy,
  searchHiddenByFilters,
  dayTimesNotOut,
  gridTimesOff,
  splitDaySets,
  timelineBounds,
  searchLineupEntries,
  searchOtherDays,
  type GridBounds,
  type HourMark,
} from '@festie/shared/utils';
import type { Festival, FestivalSet, Priority, Stage } from '@festie/shared/types';
import { makeStyles, typeStyle, useTokens, useLargeText, MAX_FONT_SCALE, type Tokens } from '../hooks/useTokens';
import { safeStageColor } from '../lib/stageColor';
import { fitStageColumns, MULTI_COLUMN_W } from '../lib/compareColumns';
import { cellLayout, cellTitleLines, microLineHeight } from '../lib/gridCellText';
import PriorityIcon from '../components/PriorityIcon';
import { useNow } from '../hooks/useNow';
import { useFirstShow } from '../hooks/useNowIndicator';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useAnnouncedLineup } from '@festie/shared/hooks/useAnnouncedLineup';
import { useQuickPick } from '../hooks/useQuickPick';
import AppPressable from '../components/AppPressable';
import EmptyState from '../components/EmptyState';
import LoadErrorState from '../components/LoadErrorState';
import LoadingState from '../components/LoadingState';
import { SCHEDULE_HREF } from '../lib/dayOfRoutes';
import { CONCEPT_IONICON } from '../lib/conceptIcons';
import ClashHatch from '../components/ClashHatch';
import ClashChip from '../components/ClashChip';
import FreshnessChip from '../components/FreshnessChip';
import TBASection from '../components/TBASection';
import { NowButtonFade, nowLineInView, useReveal } from '../components/TimelineView';
import AnnouncedLineup from '../components/AnnouncedLineup';
import OtherDayMatches from '../components/OtherDayMatches';
import ScheduleDayChips from '../components/ScheduleDayChips';
import ScheduleResultsRow from '../components/ScheduleResultsRow';
import EndFade, { FadeScrollRow } from '../components/EndFade';
import StageChips from '../components/schedule/StageChips';
import { useStyles as useScheduleStyles } from '../components/schedule/styles';

// Vertical scale comes from the shared GRID_ZOOM_LEVELS (px per minute, three
// steps). The screen opens at defaultZoomIndex(windowW), the middle level on a
// phone. The Zoom out / Zoom in buttons of the options row step through the levels and
// keep the time in the middle of the body on screen.
// Sticky left time gutter. Matches the timeline gutter width so the two schedule
// surfaces line up visually.
const GUTTER_W = 48;
// Fits "12 PM" in the caption role at the 1.4 cap plus the right inset and a left margin.
const GUTTER_W_LARGE = 56;
// Stage-column width is twoUpColumnWidth(windowW, gutterW) on a phone: two stages
// fill the width next to the gutter (clamped to 120-220 px). From MULTI_COLUMN_W
// fitStageColumns fills it with as many whole stages as fit, like the Timeline.
// The horizontal scroll snaps by one column.
// Header row height (stage name labels) above the scrollable body.
const HEADER_H = 40;
// WCAG 2.5.5 — a 15-min set at the smallest zoom is only 21px; bump cells to a 44px
// minimum tap target (mirrors the web grid's Math.max(..., 44)).
const MIN_CELL_H = 44;
// Overrides the hold-to-pick props on an ended festival; a tap still opens the set.
const NO_HOLD = { onLongPress: undefined, accessibilityHint: undefined };
// One shared array, so a stage without sets keeps the same prop on every render.
const NO_SETS: FestivalSet[] = [];

/** "Zoom 2 of 3" for a zoom step. */
const zoomLabel = (zoom: number) =>
  COPY.grid.zoomLevelOf.replace('{step}', String(zoom + 1)).replace('{total}', String(GRID_ZOOM_LEVELS.length));

/**
 * The two scroll offsets, and the label transforms they drive on the native thread. Made once per
 * screen: a new transform node on each render makes Animated detach and attach the labels mid-swipe.
 * bodyY is the last vertical offset JavaScript heard; an Animated.Value has no way to read one.
 * watchBodyY runs its callback on every new one, and returns the way to stop.
 */
function createGridScroll() {
  const x = new Animated.Value(0);
  const y = new Animated.Value(0);
  let bodyY = 0;
  let heard = () => {};
  return {
    x,
    y,
    left: Animated.multiply(x, -1),
    up: Animated.multiply(y, -1),
    getBodyY: () => bodyY,
    setBodyY: (next: number) => {
      bodyY = next;
      heard();
    },
    watchBodyY: (onChange: () => void) => {
      heard = onChange;
      return () => {
        heard = () => {};
      };
    },
    onBodyScroll: Animated.event([{ nativeEvent: { contentOffset: { y } } }], {
      useNativeDriver: true,
      listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        bodyY = e.nativeEvent.contentOffset.y;
        heard();
      },
    }),
  };
}

/**
 * Grid — the dense 2D stage×time schedule, a mobile port of the web `/grid`
 * route. Reachable at `/grid` (deep link + the web export's `/grid`). The phone
 * tab schedule defaults to the single-axis Timeline (see `(tabs)/index.tsx`);
 * this screen is the same data laid out as stages-as-columns / time-as-rows,
 * for users who want the at-a-glance overlap view.
 *
 * Data comes entirely from the shared stores/hooks (zero new business logic):
 * festival data store for sets/stages/festival, festivalStore for the selected
 * day + active-stage filter, usePicks for the user's pick + crew overlap,
 * useDayClashes for clash marks and the clash chip, and useFestival for stage
 * color/name resolution. The pure grid math (zoom levels, two-up column width,
 * fmtHour, bounds) is imported from @festie/shared/utils.
 *
 * Holding a cell cycles its pick (useQuickPick). Screen readers get the same
 * picks as accessibility actions. The native long-press menu (SetPickMenu) stays
 * unwired until the P6 device spike passes on both platforms. A day with only
 * TBA sets shows the stage-grouped TBA list instead of the empty state.
 *
 * Pick colors are resolved from the design tokens (t.colors.priority) rather
 * than the web grid's CSS `var(--color-accent-*)` strings, which RN can't parse.
 */
export default function GridScreen() {
  const t = useTokens();
  const styles = useStyles();
  const scheduleStyles = useScheduleStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const { width: windowW, fontScale } = useWindowDimensions(); // re-render on rotation so the body re-measures.
  const textScale = Math.min(fontScale, MAX_FONT_SCALE);
  const nowLabelH = microLineHeight(textScale);
  // Two lines of the header label outgrow the static 40 at large Dynamic Type / Android font scale.
  const headerH = Math.ceil(HEADER_H * textScale);
  const gutterW = useLargeText() ? GUTTER_W_LARGE : GUTTER_W;
  const [zoom, setZoom] = useState(() => defaultZoomIndex(windowW));
  const pxPerMin = GRID_ZOOM_LEVELS[zoom]!;
  const { count: clashCount, marks, picked } = useDayClashes();
  const viewAs = useViewAs();
  const { holdToPick, setPick } = useQuickPick();

  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const stages = useFestivalDataStore((s) => s.stages);
  const festivalDays = useFestivalDataStore((s) => s.days);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const festivalsLoading = useFestivalDataStore((s) => s.isLoading);
  const festivalsError = useFestivalDataStore((s) => s.error);
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  // A cold deep link lands here before any screen has loaded the catalogue; without this the empty state never resolves.
  useEffect(() => {
    const { isLoading, error } = useFestivalDataStore.getState();
    if (!currentFestival && festivals.length === 0 && !isLoading && !error) {
      loadFestivals().catch(() => {});
    }
  }, [currentFestival, festivals.length, loadFestivals]);
  const canPick = useCanPick();
  const readOnly = useFestivalReadOnly();
  const [stagesOpen, setStagesOpen] = useState(false);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const activeStages = useFestivalStore((s) => s.activeStages);
  const onlyMine = useFestivalStore((s) => s.onlyMine);
  const searchQuery = useFestivalStore((s) => s.searchQuery);
  const setActiveStages = useFestivalStore((s) => s.setActiveStages);
  const activeGenres = useFestivalStore((s) => s.activeGenres);
  const setSearchQuery = useFestivalStore((s) => s.setSearchQuery);
  const clearScheduleFilters = useFestivalStore((s) => s.clearScheduleFilters);
  const undoScheduleFilter = useFestivalStore((s) => s.undoScheduleFilter);
  const setSelectedDay = useFestivalStore((s) => s.setSelectedDay);
  const picks = useFestivalDataStore(selectMyPicks) ?? undefined;
  const interestMarks = useFestivalDataStore(selectMyInterests);
  const { getMyPick, getOtherPicks } = usePicks();
  const allSets = useFestivalDataStore((s) => s.sets);
  const { getStageColor, getStageName, getDays, getFilteredSets, getCurrentDaySets } = useFestival();
  const announced = useAnnouncedLineup(useNow(60_000));
  const dayLabel = getDays()[selectedDay]?.label ?? COPY.grid.title;
  const screenTitle = currentFestival?.name ?? COPY.grid.title;

  // With an active crew: crew-scoped avatars (same accessor as the set sheet). Without
  // one: the plain count, as before. Built from the persisted profiles, so they render offline.
  const { getCrewScopedOtherPicks } = useCrew();
  const hasActiveCrew = !!useCurrentFestivalCrew();
  const allProfiles = useFestivalDataStore((s) => s.allProfiles);

  // Stage color resolver that substitutes a real token for web's `var(...)`
  // fallback so cells never receive an unparseable color (matches index.tsx's
  // resolveStageColor).
  const resolveStageColor = useCallback(
    (stageId: string) => safeStageColor(getStageColor(stageId), t.colors.text.muted),
    [getStageColor, t.colors.text.muted],
  );

  // Active stages (all when none/empty), preserving the festival's stage order —
  // mirrors the web grid's visibleStages + index.tsx's filter.
  const visibleStages = useMemo<Stage[]>(() => {
    if (activeStages.length > 0 && activeStages.length < stages.length)
      return stages.filter((st) => activeStages.includes(st.id));
    return stages;
  }, [stages, activeStages]);
  const wide = windowW >= MULTI_COLUMN_W;
  const fit = fitStageColumns(windowW - gutterW, textScale, visibleStages.length);
  const colW = wide ? fit.columnW : twoUpColumnWidth(windowW, gutterW);

  // Timed sets for the selected day, through the same shared filter (stages,
  // My picks, search) as the Schedule tab. Timed sets on a stage with no column
  // join the untimed (TBA) list instead of vanishing.
  const { timedSets, timelessSets: untimedSets } = useMemo(
    () => splitDaySets(getFilteredSets(), stages),
    [getFilteredSets, stages],
  );

  // Pre-compute stageId -> sets once per render instead of filtering inside each
  // column (web grid's setsByStage).
  const setsByStage = useMemo(() => {
    const m = new Map<string, FestivalSet[]>();
    for (const s of timedSets) {
      const arr = m.get(s.stageId) || [];
      arr.push(s);
      m.set(s.stageId, arr);
    }
    return m;
  }, [timedSets]);

  const crewBySet = useMemo(
    () =>
      buildGridCrewAvatarsBySet(
        timedSets.map((st) => st.id),
        { hasActiveCrew, getCrewPicks: getCrewScopedOtherPicks, getOtherPicks },
        allProfiles as GridCrewProfile[],
      ),
    [timedSets, hasActiveCrew, getCrewScopedOtherPicks, getOtherPicks, allProfiles],
  );

  const bounds = useMemo<GridBounds | null>(() => {
    const range = timelineBounds(timedSets, 60);
    return range && { lo: range.minMin, hi: range.maxMin, span: range.maxMin - range.minMin };
  }, [timedSets]);

  const hours = useMemo<HourMark[]>(() => {
    if (!bounds) return [];
    const out: HourMark[] = [];
    for (let m = bounds.lo; m <= bounds.hi; m += 60) out.push({ m, px: (m - bounds.lo) * pxPerMin });
    return out;
  }, [bounds, pxPerMin]);

  // Live "now" minute (rolls past midnight to match the bounds). useNow ticks on
  // an interval + on foreground, so the indicator creeps forward without an
  // impure Date.now() in render.
  const nowMs = useNow(60_000);
  const dayDate = getDays()[selectedDay]?.date;
  const festivalTimeZone = resolveFestivalTimeZone(currentFestival);
  const nowPx = useMemo(() => {
    if (!bounds) return null;
    const pct = nowPositionPercent(nowMs, dayDate, { minMin: bounds.lo, maxMin: bounds.hi }, festivalTimeZone);
    return pct === null ? null : (pct / 100) * bounds.span * pxPerMin;
  }, [bounds, nowMs, dayDate, festivalTimeZone, pxPerMin]);

  const totalH = bounds ? bounds.span * pxPerMin : 0;

  // Auto-scroll the vertical body to NOW on mount (only when NOW is in bounds).
  const bodyScrollRef = useRef<ScrollViewInstance>(null);
  const colsScrollRef = useRef<ScrollViewInstance>(null);
  const [scroll] = useState(createGridScroll);
  const didAutoScroll = useRef(false);
  const [bodyH, setBodyH] = useState(0);
  // The minute to re-centre on after a zoom step.
  const zoomCentreMinRef = useRef<number | null>(null);
  // Horizontal windowing: only stage columns within one column of the viewport
  // mount their gridlines and set cells; the rest are empty same-width spacers.
  const [firstCol, setFirstCol] = useState(0);
  const lastCol = firstCol + Math.ceil(windowW / colW);
  const trackCols = useCallback(
    (x: number) => {
      // Whole columns leave a few px over, so the last stop sits just short of its column's edge.
      const col = Math.max(0, wide ? Math.round(x / colW) : Math.floor(x / colW));
      setFirstCol((prev) => (prev === col ? prev : col));
    },
    [wide, colW],
  );
  const onColsScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: scroll.x } } }], {
        useNativeDriver: true,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => trackCols(e.nativeEvent.contentOffset.x),
      }),
    [scroll, trackCols],
  );
  // A day, zoom or stage change can end the grid before the scroll position. The scroller may then clamp
  // without a scroll event, or (Android, sideways) not clamp at all, so move it and its labels together.
  const keepBodyInRange = (_w: number, h: number) => {
    const max = Math.max(0, h - bodyH);
    if (scroll.getBodyY() <= max) return;
    scroll.setBodyY(max);
    scroll.y.setValue(max);
    bodyScrollRef.current?.scrollTo({ y: max, animated: false });
  };
  const keepColsInRange = (w: number) => {
    const max = Math.max(0, w - (windowW - gutterW));
    if (firstCol * colW <= max) return;
    trackCols(max);
    scroll.x.setValue(max);
    colsScrollRef.current?.scrollTo({ x: max, animated: false });
  };
  // A day or search with nothing to draw unmounts the scrollers, and new ones start at the top left.
  const gridShown = !!currentFestival && !!bounds && stages.length > 0 && !gridTimesOff(bounds.span / 15);
  if (!gridShown && firstCol !== 0) setFirstCol(0);
  useLayoutEffect(() => {
    if (gridShown) return;
    scroll.x.setValue(0);
    scroll.y.setValue(0);
    scroll.setBodyY(0);
  }, [gridShown, scroll]);
  // The first jump to NOW is not seen. A touch before it cancels it.
  const { hidden: bodyHidden, setReveal } = useReveal(nowPx, true);
  const bodyOpacity = useFirstShow(bodyHidden, useCallback(() => setReveal('late'), [setReveal]));
  const onBodyTouch = () => {
    if (!bodyHidden) return;
    didAutoScroll.current = true;
    setReveal('touched');
  };
  // A new day starts uncentred, so today re-centres on NOW when the user comes back to it.
  useEffect(() => {
    didAutoScroll.current = false;
  }, [selectedDay]);
  useEffect(() => {
    if (didAutoScroll.current || nowPx == null || bodyH === 0) return;
    didAutoScroll.current = true;
    const target = Math.max(0, nowPx - bodyH / 2);
    // Set now: the size change of a shorter day can arrive before the scroll event, and it reads this offset.
    scroll.setBodyY(target);
    bodyScrollRef.current?.scrollTo({ y: target, animated: false });
    // A frame after the jump, so the fade never shows the old offset.
    requestAnimationFrame(() => setReveal('placed'));
  }, [nowPx, bodyH, scroll, setReveal]);

  const changeZoom = useCallback(
    (next: number) => {
      if (next < 0 || next >= GRID_ZOOM_LEVELS.length || next === zoom) return;
      if (bounds) zoomCentreMinRef.current = bounds.lo + (scroll.getBodyY() + bodyH / 2) / pxPerMin;
      setZoom(next);
      AccessibilityInfo.announceForAccessibility(zoomLabel(next));
    },
    [zoom, bounds, bodyH, pxPerMin, scroll],
  );

  // After a zoom step, scroll so the minute that was in the middle stays there.
  useEffect(() => {
    const centreMin = zoomCentreMinRef.current;
    if (centreMin == null || !bounds) return;
    zoomCentreMinRef.current = null;
    const y = Math.max(0, (centreMin - bounds.lo) * pxPerMin - bodyH / 2);
    // Set now: the size change of a zoom-out can arrive before the scroll event, and it reads this offset.
    scroll.setBodyY(y);
    bodyScrollRef.current?.scrollTo({ y, animated: false });
  }, [pxPerMin, bounds, bodyH, scroll]);

  // The Now button shows only while the NOW line is outside the visible part.
  const [nowInView, setNowInView] = useState(true);
  useEffect(() => {
    if (nowPx == null || bodyH === 0) return;
    const check = () => setNowInView(nowLineInView(nowPx, scroll.getBodyY(), bodyH));
    const id = requestAnimationFrame(check);
    const stop = scroll.watchBodyY(check);
    return () => {
      cancelAnimationFrame(id);
      stop();
    };
  }, [nowPx, bodyH, scroll]);

  // ── PNG export (replicates wrap.tsx's off-screen captureRef pipeline) ──
  const [sharing, setSharing] = useState(false);
  const posterRef = useRef<HostInstance>(null);
  const posterW = gutterW + colW * Math.max(visibleStages.length, 1);
  const posterH = headerH + totalH;

  const shareGridText = useCallback(async () => {
    if (!currentFestival) return;
    try {
      const url = currentFestival.slug ? buildFestivalPageUrl(currentFestival.slug) : buildHomeUrl();
      await Share.share({
        message: withLink(gridShareText(currentFestival.name, Object.keys(picks ?? {}).length, visibleStages.length), url),
      });
    } catch {
      // User dismissed the share sheet.
    }
  }, [currentFestival, picks, visibleStages.length]);

  const handleExport = useCallback(async () => {
    if (!currentFestival || sharing || !bounds) return;
    setSharing(true);
    // The poster only mounts while `sharing` is true (it's otherwise ~950
    // phantom off-screen Views). Wait two frames so React commits the poster and
    // lays it out before captureRef looks up its native node.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    try {
      const uri = await captureRef(posterRef, {
        format: 'png',
        quality: 1,
        width: posterW,
        height: posterH,
        result: 'tmpfile',
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          UTI: 'public.png',
          dialogTitle: COPY.grid.shareGridDialogTitle,
        });
      } else {
        // Sharing unavailable (e.g. simulator) — tell the person, then degrade to a text share.
        useUIStore.getState().showToast(COPY.grid.imageFailedFallback, { kind: 'error' });
        await shareGridText();
      }
    } catch {
      // Capture failed — tell the person before the text share opens.
      useUIStore.getState().showToast(COPY.grid.imageFailedFallback, { kind: 'error' });
      await shareGridText();
    } finally {
      setSharing(false);
    }
  }, [currentFestival, sharing, bounds, posterW, posterH, shareGridText]);

  const openSet = useCallback((s: FestivalSet) => router.push(`/set/${s.id}`), [router]);

  // ── Empty states (mirror the web grid) ──
  if (!currentFestival) {
    const loadState = festivalLoadState({ currentFestival, festivals, isLoading: festivalsLoading, error: festivalsError, festivalsLoaded });
    return (
      <View style={styles.screen} testID="grid-screen">
        <Stack.Screen options={{ title: screenTitle, headerShown: true }} />
        {loadState === 'error' ? (
          <LoadErrorState
            title={COPY.festivalLoad.errorTitle}
            message={festivalsError ?? COPY.festivalLoad.errorBody}
            action={{ label: COPY.festivalLoad.retry, onPress: () => void loadFestivals().catch(() => {}) }}
          />
        ) : loadState === 'loading' ? (
          <LoadingState />
        ) : (
          <EmptyState
            icon="calendar-outline"
            title={COPY.festivalLoad.noneTitle}
            message={COPY.grid.chooseFestival}
            action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
          />
        )}
      </View>
    );
  }
  const stageFilterActive = isStageFilterActive(activeStages, stages.length);
  const stageChipsShown = stagesOpen || stageFilterActive;
  const stageFilterLabel = stageFilterActive
    ? COPY.scheduleLabels.stagesShown(visibleStages.length, stages.length)
    : COPY.grid.stagesLabel;
  const hasAnyPick = hasAnyPickOrMark(picks, interestMarks);
  // Which filter narrows the day; 'day' means none does.
  const reason = scheduleEmptyReason({
    query: searchQuery,
    onlyMine,
    hasAnyPick,
    stageFilterActive,
    genreFilterActive: activeGenres.length > 0,
    viewAsName: viewAs.target?.name,
  });
  const otherDayGroups = searchQuery.trim() ? searchOtherDays(allSets, searchQuery, selectedDay, stages) : [];
  // The bottom panel takes grid height, so it opens only when the lineup block has rows to show.
  const lineupHasRows =
    announced.visible &&
    (searchQuery.trim()
      ? searchLineupEntries(announced.lineup, announced.cover, searchQuery).length > 0
      : announced.selection.active.length > 0 || announced.selection.cancelled.length > 0);
  // The TBA panel pads the bottom inset itself; otherwise the grid body must clear the home indicator.
  const bodyPadBottom = untimedSets.length > 0 || lineupHasRows ? 0 : insets.bottom;
  const otherDayMatches = (
    <OtherDayMatches
      groups={otherDayGroups}
      days={getDays()}
      getStageName={getStageName}
      b2bSeparator={currentFestival.b2bSeparator}
      onSelectDay={setSelectedDay}
    />
  );
  const resultsRow = reason !== 'day' ? (
    <ScheduleResultsRow
      summary={scheduleResultsSummary({
        count: timedSets.length + untimedSets.length,
        onlyMine: onlyMine && hasAnyPick,
        activeStageCount: stageFilterActive ? activeStages.length : 0,
        activeGenreCount: activeGenres.length,
        viewAsName: viewAs.target?.name,
        tbaCount: untimedSets.length,
      })}
      onClearAll={() => clearScheduleFilters()}
      hPad={t.spacing[4]}
    />
  ) : null;
  if (!timedSets.length || !bounds) {
    if (untimedSets.length > 0) {
      return (
        <View style={styles.screen} testID="grid-screen">
          <Stack.Screen options={{ title: screenTitle, headerShown: true }} />
          <ScheduleDayChips hPad={t.spacing[4]} />
          {resultsRow}
          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom }}>
            <TBASection
              sets={untimedSets}
              stages={stages}
              canPick={canPick && !readOnly}
              currentFestival={currentFestival}
              getMyPick={getMyPick}
              getStageColor={resolveStageColor}
              onSavePick={setPick}
              onOpenDetail={openSet}
              defaultExpanded
              allTba={dayTimesNotOut(currentFestival, festivalDays, getCurrentDaySets())}
            />
            <View style={{ paddingHorizontal: t.spacing[4] }}>{otherDayMatches}</View>
            <AnnouncedLineup model={announced} hPad={t.spacing[4]} />
          </ScrollView>
        </View>
      );
    }
    // The announced lineup stands in for the empty state only when the day has no sets at all.
    if (lineupReplacesEmptyState(announced, searchQuery)) {
      return (
        <View style={styles.screen} testID="grid-screen">
          <Stack.Screen options={{ title: screenTitle, headerShown: true }} />
          <ScheduleDayChips hPad={t.spacing[4]} />
          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom }}>
            <AnnouncedLineup model={announced} hPad={t.spacing[4]} />
          </ScrollView>
        </View>
      );
    }
    // Sets still in flight: a skeleton, not "No sets scheduled".
    if (festivalsLoading && allSets.length === 0) {
      return (
        <View style={styles.screen} testID="grid-screen">
          <Stack.Screen options={{ title: screenTitle, headerShown: true }} />
          <LoadingState />
        </View>
      );
    }
    let empty: { title: string; message: string; illustration?: 'lineup'; actionLabel?: string; onAction?: () => void };
    if (reason === 'search') {
      const hidden = searchHiddenByFilters(getCurrentDaySets(), searchQuery, stages);
      empty = {
        ...searchEmptyCopy(searchQuery, dayLabel, otherDayGroups.length > 0, hidden),
        onAction: hidden ? () => clearScheduleFilters({ keepSearch: true }) : () => setSearchQuery(''),
      };
    } else if (reason !== 'day') {
      empty = {
        ...scheduleEmptyCopy(reason, dayLabel, viewAs.target?.name),
        onAction: () => undoScheduleFilter(reason),
      };
    } else if (getDays().length === 0) {
      empty = { title: DISCOVER_COPY.banner.title, message: COPY.grid.noDaysBody, illustration: 'lineup' };
    } else if (allSets.length === 0) {
      empty = { title: COPY.grid.lineupNotOutTitle, message: COPY.grid.lineupNotOutBody, illustration: 'lineup' };
    } else {
      empty = {
        title: COPY.grid.noSetsTitle,
        message: COPY.grid.noSetsBody,
      };
    }
    return (
      <View style={styles.screen} testID="grid-screen">
        <Stack.Screen options={{ title: screenTitle, headerShown: true }} />
        <ScheduleDayChips hPad={t.spacing[4]} />
        {resultsRow}
        <EmptyState
          icon="time-outline"
          illustration={empty.illustration}
          title={empty.title}
          message={empty.message}
          action={empty.actionLabel && empty.onAction ? { label: empty.actionLabel, onPress: empty.onAction } : undefined}
        />
        {otherDayMatches}
        {/* A search lists the matching announced acts under the set results, even when no set matches. */}
        {searchQuery.trim() ? (
          <ScrollView style={styles.tbaWrap} contentContainerStyle={{ paddingBottom: insets.bottom }}>
            <AnnouncedLineup model={announced} hPad={t.spacing[4]} />
          </ScrollView>
        ) : null}
      </View>
    );
  }

  // Cards lists every set, so it is the way out when the grid has nothing sound to draw.
  const openCards = () => router.navigate({ pathname: SCHEDULE_HREF, params: { scheduleView: 'cards' } });
  const cannotDraw = !stages.length
    ? { title: COPY.grid.noStagesTitle, message: COPY.grid.noStagesBody }
    : gridTimesOff(bounds.span / 15)
      ? { title: COPY.grid.timesOffTitle, message: COPY.grid.timesOffBody }
      : null;
  if (cannotDraw) {
    return (
      <View style={styles.screen} testID="grid-screen">
        <Stack.Screen options={{ title: screenTitle, headerShown: true }} />
        <ScheduleDayChips hPad={t.spacing[4]} />
        <EmptyState
          icon="time-outline"
          title={cannotDraw.title}
          message={cannotDraw.message}
          action={{ label: COPY.grid.openCards, onPress: openCards }}
        />
      </View>
    );
  }

  const columnProps = (st: Stage): GridColumnProps => ({
    stageName: getStageName(st.id) || st.id,
    stageColor: resolveStageColor(st.id),
    stageSets: setsByStage.get(st.id) ?? NO_SETS,
    hours,
    bounds,
    pxPerMin,
    colW,
    totalH,
    textScale,
    b2bSeparator: currentFestival.b2bSeparator,
    crewBySet,
    marks,
    getMyPick,
    holdToPick,
    setPick,
    readOnly,
  });

  const openLockScreenImage =() => router.push('/picks-image?mode=full');
  const openShareMenu = () => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [COPY.grid.shareImageA11y, COPY.grid.lockScreenImageA11y, 'Cancel'], cancelButtonIndex: 2 },
        (index) => {
          if (index === 0) void handleExport();
          else if (index === 1) openLockScreenImage();
        },
      );
      return;
    }
    Alert.alert(
      screenTitle,
      undefined,
      [
        { text: COPY.grid.shareImageA11y, onPress: () => void handleExport() },
        { text: COPY.grid.lockScreenImageA11y, onPress: openLockScreenImage },
        { text: 'Cancel', style: 'cancel' },
      ],
      { cancelable: true },
    );
  };

  return (
    <View style={styles.screen} testID="grid-screen">
      {/* A right swipe over the stages scrolls them; only a swipe from the left edge goes back. */}
      <Stack.Screen
        options={{
          title: screenTitle,
          headerShown: true,
          fullScreenGestureEnabled: false,
          headerRight: () => (
            <AppPressable
              onPress={openShareMenu}
              disabled={sharing}
              accessibilityState={{ busy: sharing, disabled: sharing }}
              accessibilityRole="button"
              accessibilityLabel={COPY.grid.shareImageA11y}
              hitSlop={8}
              style={styles.headerButton}
            >
              {sharing ? (
                <ActivityIndicator size="small" color={t.colors.accent.aqua} />
              ) : (
                <Ionicons name="share-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
              )}
            </AppPressable>
          ),
        }}
      />

      {/* Beside the days, not in the header: a second header button cuts the year off a long festival name. */}
      <View style={styles.daysRow}>
        <View style={styles.rowFill}>
          <ScheduleDayChips hPad={t.spacing[4]} />
        </View>
        <AppPressable
          onPress={() => setStagesOpen((open) => !open)}
          accessibilityRole="button"
          accessibilityState={{ expanded: stageChipsShown }}
          accessibilityLabel={stages.length > 1 ? COPY.scheduleLabels.filterByStageA11y(stageFilterLabel) : zoomLabel(zoom)}
          accessibilityHint={stageChipsShown ? undefined : COPY.grid.zoomButtonsHint}
          style={[styles.stageToggle, stageChipsShown && scheduleStyles.toggleButtonActive]}
        >
          <Ionicons
            name="options-outline"
            size={t.iconSize.action}
            color={stageChipsShown ? t.colors.accent.aqua : t.colors.text.secondary}
            aria-hidden
          />
        </AppPressable>
      </View>
      {stageChipsShown ? (
        <View style={styles.optionsRow}>
          <View style={styles.rowFill}>
            {stages.length > 1 ? (
              <FadeScrollRow contentContainerStyle={[scheduleStyles.filterContent, { paddingHorizontal: t.spacing[4] }]}>
                <StageChips
                  stages={stages}
                  activeStages={activeStages}
                  setActiveStages={setActiveStages}
                  resolveStageColor={resolveStageColor}
                />
              </FadeScrollRow>
            ) : null}
          </View>
          <AppPressable
            onPress={() => changeZoom(zoom - 1)}
            disabled={zoom === 0}
            accessibilityRole="button"
            accessibilityLabel={COPY.grid.zoomOut}
            accessibilityHint={COPY.grid.zoomOutHint}
            accessibilityState={{ disabled: zoom === 0 }}
            style={[styles.zoomButton, zoom === 0 && styles.zoomButtonDisabled]}
          >
            <Ionicons name="remove-outline" size={t.iconSize.md} color={t.colors.text.primary} />
          </AppPressable>
          <AppPressable
            onPress={() => changeZoom(zoom + 1)}
            disabled={zoom === GRID_ZOOM_LEVELS.length - 1}
            accessibilityRole="button"
            accessibilityLabel={COPY.grid.zoomIn}
            accessibilityHint={COPY.grid.zoomInHint}
            accessibilityState={{ disabled: zoom === GRID_ZOOM_LEVELS.length - 1 }}
            style={[styles.zoomButton, zoom === GRID_ZOOM_LEVELS.length - 1 && styles.zoomButtonDisabled]}
          >
            <Ionicons name="add-outline" size={t.iconSize.md} color={t.colors.text.primary} />
          </AppPressable>
        </View>
      ) : null}
      {/* No height of its own, so it takes a row only while a chip shows. "No clashes" waits for the open options. */}
      <View style={styles.statusRow}>
        <ClashChip count={clashCount} picked={stageChipsShown ? picked : 0} />
        {/* Offline-honest freshness, like the schedule tab and the web grid. */}
        <FreshnessChip surface="schedule" />
      </View>
      {resultsRow}
      {/* The how-to line teaches a first-timer; once a set is picked it only pushes the grid down. */}
      {picked === 0 && canPick && !readOnly ? (
        <View style={styles.hintRow}>
          <Ionicons name="swap-horizontal" size={t.iconSize.xs} color={t.colors.text.muted} />
          <Text style={styles.hintText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {visibleStages.length > (wide ? fit.visible : 1) ? COPY.grid.swipeAndHold : COPY.grid.holdToPick}
          </Text>
        </View>
      ) : null}
      {/* Sticky chrome: the scrollers below drive the stage header row and the time
          gutter on the native thread, so stage names and hour labels never lag the cells. */}
      <View style={[styles.headerBar, { height: headerH }]}>
        <View style={[styles.corner, { width: gutterW }]} />
        <View style={styles.headerStrip}>
          <Animated.View style={[styles.headerRow, { height: headerH, transform: [{ translateX: scroll.left }] }]}>
            {visibleStages.map((st) => (
              <View key={st.id} style={[styles.headerCell, { width: colW }]} accessibilityRole="header">
                <View style={[styles.stageDot, { backgroundColor: resolveStageColor(st.id) }]} />
                <Text style={styles.headerCellText} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {getStageName(st.id) || st.id}
                </Text>
              </View>
            ))}
          </Animated.View>
        </View>
        {/* More stage columns sit off to the right; the hint row goes once a set is picked, the fade stays. */}
        <EndFade visible={firstCol + (wide ? fit.visible : Math.ceil((windowW - gutterW) / colW)) < visibleStages.length} chevron />
      </View>
      <View style={styles.bodyRow}>
        <Animated.View
          // Decorative: each set tile names its own times.
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.gutterStrip, { width: gutterW, opacity: bodyOpacity }]}
        >
          <Animated.View
            style={[styles.gutter, { width: gutterW, height: totalH + bodyPadBottom, transform: [{ translateY: scroll.up }] }]}
          >
            {hours.map(({ m, px }) =>
              // The NOW label takes the gutter slot an hour label would overlap.
              nowPx != null && px - nowPx > -1.5 * nowLabelH && px - nowPx < nowLabelH / 2 ? null : (
                <Text key={m} style={[styles.hourLabel, { top: px }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {fmtHour(m)}
                </Text>
              ),
            )}
            {/* In the gutter, not on the columns: a set tile's title never sits under it. */}
            {nowPx != null ? (
              <Text style={[styles.nowLabel, { top: nowPx - nowLabelH / 2 }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} aria-hidden>
                {COPY.grid.nowPill}
              </Text>
            ) : null}
          </Animated.View>
        </Animated.View>
        <Animated.ScrollView
          ref={bodyScrollRef}
          style={styles.body}
          // Never transparent itself: iOS gives no touch to a view with opacity 0.
          onTouchStart={onBodyTouch}
          showsVerticalScrollIndicator
          scrollEventThrottle={16}
          onScroll={scroll.onBodyScroll}
          onContentSizeChange={keepBodyInRange}
          onLayout={(e) => setBodyH(e.nativeEvent.layout.height)}
          contentContainerStyle={{ paddingBottom: bodyPadBottom }}
        >
          <Animated.ScrollView
            ref={colsScrollRef}
            style={{ opacity: bodyOpacity }}
            horizontal
            showsHorizontalScrollIndicator
            snapToInterval={colW}
            decelerationRate="fast"
            scrollEventThrottle={16}
            onScroll={onColsScroll}
            onContentSizeChange={keepColsInRange}
            // The horizontal scroll lives inside the vertical one so both axes
            // scroll: outer = time, inner = stages (web's outer/inner ScrollView
            // model).
            contentContainerStyle={{ height: totalH }}
          >
            <View style={styles.colsRow}>
              {/* Absolute NOW line spanning all columns. */}
              {nowPx != null ? (
                <View style={[styles.nowLine, { top: nowPx - 1, width: colW * visibleStages.length }]} pointerEvents="none" />
              ) : null}
              {visibleStages.map((st, i) =>
                i >= firstCol - 1 && i <= lastCol + 1 ? (
                  <GridColumn key={st.id} {...columnProps(st)} />
                ) : (
                  <View key={st.id} style={[styles.col, { width: colW, height: totalH }]} />
                ),
              )}
            </View>
          </Animated.ScrollView>
        </Animated.ScrollView>
        {nowPx != null ? (
          <NowButtonFade shown={!nowInView}>
            <AppPressable
              style={[styles.fab, { backgroundColor: t.colors.accent.aqua, bottom: t.spacing[5] + bodyPadBottom }]}
              onPress={() => bodyScrollRef.current?.scrollTo({ y: Math.max(0, nowPx - bodyH / 2), animated: !reduceMotion })}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={COPY.jumpToNow.a11y}
            >
              <Ionicons name={CONCEPT_IONICON.jumpToNow} size={t.iconSize.sm} color={t.colors.text.onLightAccent} />
              <Text style={styles.fabText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{COPY.jumpToNow.label}</Text>
            </AppPressable>
          </NowButtonFade>
        ) : null}
      </View>
      {untimedSets.length > 0 || lineupHasRows ? (
        <ScrollView style={styles.tbaWrap} contentContainerStyle={{ paddingBottom: insets.bottom }}>
          <TBASection
            sets={untimedSets}
            stages={stages}
            canPick={canPick && !readOnly}
            currentFestival={currentFestival}
            getMyPick={getMyPick}
            getStageColor={resolveStageColor}
            onSavePick={setPick}
            onOpenDetail={openSet}
          />
          <AnnouncedLineup model={announced} hPad={t.spacing[4]} />
        </ScrollView>
      ) : null}

      {/* Off-screen export poster: a flat clone of the grid at explicit pixel
          dimensions. collapsable={false} keeps the View in the native tree so
          react-native-view-shot can grab it on Android (matches wrap.tsx). Only
          mounted while sharing — otherwise it's a full phantom grid (~950 Views)
          rendered on every screen paint. handleExport waits two frames after
          setSharing(true) so this is committed + laid out before captureRef. */}
      {sharing ? (
      <View
        ref={posterRef}
        collapsable={false}
        style={[styles.poster, { width: posterW, height: posterH }]}
        pointerEvents="none"
      >
        <View style={[styles.gutter, { width: gutterW, height: posterH }]}>
          <View style={{ height: headerH }} />
          <View style={{ height: totalH }}>
            {hours.map(({ m, px }) => (
              <Text key={m} style={[styles.hourLabel, { top: headerH + px }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {fmtHour(m)}
              </Text>
            ))}
          </View>
        </View>
        <View>
          <View style={[styles.headerRow, { height: headerH }]}>
            {visibleStages.map((st) => (
              <View key={st.id} style={[styles.headerCell, { width: colW }]}>
                <View style={[styles.stageDot, { backgroundColor: resolveStageColor(st.id) }]} />
                <Text style={styles.headerCellText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {getStageName(st.id) || st.id}
                </Text>
              </View>
            ))}
          </View>
          <View style={styles.colsRow}>
            {visibleStages.map((st) => (
              <GridColumn key={st.id} {...columnProps(st)} forExport />
            ))}
          </View>
        </View>
      </View>
      ) : null}
    </View>
  );
}

interface GridColumnProps {
  stageName: string;
  stageColor: string;
  stageSets: FestivalSet[];
  hours: HourMark[];
  bounds: GridBounds;
  pxPerMin: number;
  colW: number;
  totalH: number;
  textScale: number;
  b2bSeparator: Festival['b2bSeparator'];
  crewBySet: ReturnType<typeof buildGridCrewAvatarsBySet>;
  marks: ReturnType<typeof useDayClashes>['marks'];
  getMyPick: ReturnType<typeof usePicks>['getMyPick'];
  holdToPick: ReturnType<typeof useQuickPick>['holdToPick'];
  setPick: ReturnType<typeof useQuickPick>['setPick'];
  readOnly: boolean;
  forExport?: boolean;
}

/**
 * One stage column body: hour gridlines + absolutely-positioned set cells. Memoised, so a swipe
 * mounts the next column without redrawing the others: keep every prop referentially stable.
 */
const GridColumn = memo(function GridColumn({
  stageName,
  stageColor,
  stageSets,
  hours,
  bounds,
  pxPerMin,
  colW,
  totalH,
  textScale,
  b2bSeparator,
  crewBySet,
  marks,
  getMyPick,
  holdToPick,
  setPick,
  readOnly,
  forExport = false,
}: GridColumnProps) {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  return (
    <View style={[styles.col, { width: colW, height: totalH }]}>
      {/* Hour gridlines (and a fainter half-hour line) */}
      {hours.map(({ m, px }) => (
        <View key={m} style={[styles.hourLine, { top: px }]} />
      ))}
      {hours.slice(0, -1).map(({ m, px }) => (
        <View key={`half-${m}`} style={[styles.halfHourLine, { top: px + 30 * pxPerMin }]} />
      ))}

      {stageSets.map((set) => {
        const { start: a, end: b } = setMinuteRange(set)!;
        const top = (a - bounds.lo) * pxPerMin;
        // The 44px tap floor must not run into the set that starts next on this stage: clip to its start.
        const nextStart = stageSets.reduce((m, o) => {
          const os = setMinuteRange(o)!.start;
          return os > a && os < m ? os : m;
        }, Infinity);
        const height = Math.min(Math.max((b - a) * pxPerMin, MIN_CELL_H), Math.max(12, (nextStart - a) * pxPerMin - 2));
        const pick = getMyPick(set.id) ?? null;
        const pickColor = pick ? t.colors.priority[pick === 'want-to-see' ? 'want' : pick] : null;
        const cellColor = pickColor ?? stageColor;
        const dn = artistDisplayName(set, b2bSeparator);
        const crew = crewBySet.get(set.id);
        const mark = marks.get(set.id);

        // The cell is opaque (tint layered over the screen bg) so the hour lines and the NOW line stay behind its text.
        const tint = pickColor ? withAlpha(t, pickColor, 0.28) : withAlpha(t, stageColor, 0.14);
        const cellStyle = {
          top,
          height,
          backgroundColor: t.colors.bg.primary,
          borderColor: cellColor,
          borderWidth: 1,
        };
        const hatchInset = mark ? styles.cellClashed : null;
        const { compact, showTime } = cellLayout(height, textScale);
        const compactPad = compact ? styles.cellCompact : null;

        // The off-screen export poster is captured by react-native-view-shot;
        // it must be a flat View (a Pressable inside a captured tree is fine,
        // but we avoid the press handler / accessibility on the clone).
        const inner = (
          <>
            <View style={[styles.cellTint, { backgroundColor: tint }]} pointerEvents="none" />
            {mark ? <ClashHatch segments={mark.segments} height={height} color={t.colors.clash.mark} /> : null}
            {/* The badge sits beside the title, not over it: the title wraps in the space the badge leaves. */}
            <View style={styles.titleRow}>
              <Text
                style={[styles.cellArtist, styles.cellTitle]}
                numberOfLines={cellTitleLines(height, textScale, showTime)}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {dn}
              </Text>
              {mark || pick ? (
                <View style={styles.iconRow}>
                  {mark ? (
                    <Text style={styles.clashMinutes} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {clashMinutes(mark.overlapMin)}
                    </Text>
                  ) : null}
                  {pick ? <PriorityIcon priority={pick} size={t.iconSize.xs} color={cellColor} filled /> : null}
                </View>
              ) : null}
            </View>
            {showTime ? (
              <Text style={styles.cellTime} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {formatSetTimeRange(set)}
              </Text>
            ) : null}
            {/* Not pressable: a tap lands on the tile and opens the set. The tile's own label names the crew. */}
            {crew && height >= MIN_CELL_H ? (
              <View style={styles.overlapBadge}>
                {/* Sub-scale badge exception: iconSize.xs (12) overwhelms this
                    tiny in-cell overlap pill (micro text, 1px vertical pad). */}
                <Ionicons name="people" size={t.iconSize.xs} color={t.colors.accent.aqua} />
                <Text style={styles.overlapCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>{crew.total}</Text>
              </View>
            ) : null}
          </>
        );

        if (forExport) {
          return (
            <View key={set.id} style={[styles.cell, cellStyle, hatchInset, compactPad]}>
              {inner}
            </View>
          );
        }

        const overlapLabel = crew
          ? `, ${crew.label}${crew.shown.length ? `: ${crew.shown.map((o) => `${o.name} (${PRIORITY_SYMBOLS[o.priority].label})`).join(', ')}` : ''}${crew.overflow ? `, and ${crew.overflow} more` : ''}`
          : '';
        return (
          <AppPressable
            key={set.id}
            style={[styles.cell, cellStyle, hatchInset, compactPad]}
            onPress={() => router.push(`/set/${set.id}`)}
            {...holdToPick(set.id, pick)}
            {...(readOnly ? NO_HOLD : null)}
            accessibilityRole="button"
            accessibilityActions={readOnly ? undefined : pickMenuItems(pick).map((item) => ({ name: item.key, label: item.label }))}
            onAccessibilityAction={readOnly ? undefined : (e) => {
              const key = e.nativeEvent.actionName as Priority | 'remove';
              setPick(set.id, nextPickFromMenu(pick, key));
            }}
            accessibilityLabel={`${COPY.scheduleLabels.cellA11y(dn, stageName, formatTime(set.startTime), set.endTime ? formatTime(set.endTime) : undefined)}${pick ? ', ' + PRIORITY_SYMBOLS[pick].label : ''}${overlapLabel}${mark ? ', ' + mark.text : ''}`}
          >
            {inner}
          </AppPressable>
        );
      })}
    </View>
  );
});

/**
 * Build an `rgba()` from a hex (or pass-through non-hex) color at the given
 * alpha. RN has no opacity-modifier syntax, so picked/stage cell tints (web's
 * color-mix) are approximated with a flat alpha over the dark grid bg. Falls
 * back to the source color when it isn't a parseable #rrggbb.
 */
function withAlpha(_t: Tokens, color: string, alpha: number): string {
  const hex = color.replace('#', '');
  if (hex.length !== 6) return color;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return color;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const useStyles = makeStyles((t: Tokens) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  headerButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
  },
  daysRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: t.spacing[1],
  },
  rowFill: {
    flex: 1,
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
  },
  // The bottom margin is the day row's own bottom padding, so the button lines up with the pills.
  stageToggle: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: t.spacing[1],
    marginBottom: t.spacing[1],
    borderRadius: t.radii.default,
  },
  zoomButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomButtonDisabled: {
    opacity: 0.4,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    paddingVertical: t.spacing[2],
  },
  hintText: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  headerBar: {
    flexDirection: 'row',
    backgroundColor: t.colors.bg.primary,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
  },
  corner: {
    width: GUTTER_W,
    borderRightWidth: 1,
    borderRightColor: t.colors.border.light,
  },
  headerStrip: {
    flex: 1,
    overflow: 'hidden',
  },
  bodyRow: {
    flex: 1,
    flexDirection: 'row',
  },
  tbaWrap: {
    maxHeight: '40%',
    flexGrow: 0,
  },
  fab: {
    position: 'absolute',
    right: t.spacing[4],
    bottom: t.spacing[5],
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.pill,
    minHeight: 44,
  },
  fabText: {
    ...typeStyle('label', 700),
    color: t.colors.text.onLightAccent,
  },
  gutterStrip: {
    width: GUTTER_W,
    overflow: 'hidden',
  },
  gutter: {
    width: GUTTER_W,
    borderRightWidth: 1,
    borderRightColor: t.colors.border.light,
    backgroundColor: t.colors.bg.primary,
  },
  hourLabel: {
    position: 'absolute',
    right: t.spacing[1],
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  headerRow: {
    flexDirection: 'row',
    backgroundColor: t.colors.bg.primary,
  },
  headerCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[2],
    borderLeftWidth: 1,
    borderLeftColor: t.colors.border.default,
  },
  headerCellText: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  stageDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  colsRow: {
    flexDirection: 'row',
    position: 'relative',
  },
  col: {
    borderLeftWidth: 1,
    borderLeftColor: t.colors.border.default,
    position: 'relative',
  },
  hourLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: t.colors.border.light,
  },
  halfHourLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: t.colors.border.default,
  },
  cell: {
    position: 'absolute',
    left: 4,
    right: 4,
    borderRadius: t.radii.sm,
    borderWidth: 1,
    paddingVertical: 5,
    paddingHorizontal: 7,
    overflow: 'hidden',
    gap: 2,
  },
  // lib/gridCellText.ts counts on these two numbers.
  cellCompact: {
    paddingVertical: 2,
    gap: 0,
  },
  cellTint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // The 6 pt clash hatch runs down the left edge; this leaves a clear gap before the title.
  cellClashed: {
    paddingLeft: t.spacing[3],
  },
  clashMinutes: {
    ...typeStyle('caption', 700),
    color: t.colors.clash.mark,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  cellTitle: {
    flex: 1,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 2,
  },
  cellArtist: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
  },
  cellTime: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  overlapBadge: {
    position: 'absolute',
    bottom: 3,
    right: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.aquaAlpha[12],
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  overlapCount: {
    ...typeStyle('micro'),
    color: t.colors.accent.aqua,
  },
  // No zIndex: the line sits behind the opaque set tiles that come after it.
  nowLine: {
    position: 'absolute',
    left: 0,
    height: 2,
    backgroundColor: t.colors.live.fill,
    opacity: 0.8,
  },
  nowLabel: {
    position: 'absolute',
    right: t.spacing[1],
    ...typeStyle('micro'),
    color: t.colors.live.text,
  },
  poster: {
    position: 'absolute',
    left: -99999,
    top: 0,
    flexDirection: 'row',
    backgroundColor: t.colors.bg.primary,
  },
}));
