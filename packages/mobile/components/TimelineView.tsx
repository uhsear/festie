import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  FlatList,
  AppState,
  useWindowDimensions,
  type ListRenderItem,
  type ScrollViewInstance,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { FestivalSet, Priority, Stage } from '@festie/shared/types';
import {
  setMinuteRange,
  fmtShort,
  fmtAxisHour,
  formatTime,
  artistDisplayName,
  type ClashMark,
  resolveFestivalTimeZone,
  selectNowNext,
  nextPickFromMenu,
  pickMenuItems,
} from '@festie/shared/utils';
import { useFestivalDataStore } from '@festie/shared/stores';
import { useDayClashes, usePicks } from '@festie/shared/hooks';
import { makeStyles, typeStyle, useTokens, useLargeText, MAX_FONT_SCALE } from '../hooks/useTokens';
import { cellTitleLines } from '../lib/gridCellText';
import { COPY, PRIORITY_SYMBOLS, clashMinutes } from '@festie/shared/constants';
import { CONCEPT_IONICON } from '../lib/conceptIcons';
import { safeStageColor } from '../lib/stageColor';
import { ensureStageTextContrast } from '../lib/stageTextContrast';
import { useNowIndicator, type TimeBounds } from '../hooks/useNowIndicator';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useQuickPick } from '../hooks/useQuickPick';
import { priorityIconName } from '../lib/prioritySymbol';
import AppPressable from './AppPressable';
import ClashHatch from './ClashHatch';
import ClashChip from './ClashChip';

const SLOT_MINUTES = 15;
/**
 * Px per 15-min slot. The web grid uses ~36px/15min; mobile narrows this so a
 * full festival day stays scrollable without feeling endless. 22px/slot ≈
 * 1.47 px/min, inside the spec's 1.4–1.6 px/min target.
 */
const ROW_HEIGHT = 22;
// DC11 — minimum rendered block height. 28px + the block's 8+8 vertical hitSlop
// reaches the 44pt WCAG touch-target floor; the px/min scale is preserved for
// any set ≥19 min (everything shorter snaps up to this floor).
const MIN_BLOCK_H = 28;
const GUTTER_W = 44;
// Fits "12:30P" in the micro role at the 1.4 cap plus the 4px left padding.
const GUTTER_W_LARGE = 56;
// Minimum: a long stage name wraps to two lines and grows the header.
const STAGE_HEADER_H = 40;
// Height of the 44pt stage-dot targets under the carousel. The Now button sits above them.
const DOT_TARGET_H = 44;

export interface TimelineViewProps {
  visibleStages: Stage[];
  timedSets: FestivalSet[];
  timeBounds: TimeBounds | null;
  selectedDay: number;
  b2bSeparator?: string;
  getMyPick: (setId: string) => Priority | null | undefined;
  getStageColor: (stageId: string) => string;
  onSetPress: (set: FestivalSet) => void;
  /**
   * Live mode inputs (optional so existing callers keep working): the festival
   * day records + the full set list power the "up next" countdown, which is
   * computed off the SHARED getSetTimeBounds. Omit them and the countdown
   * simply doesn't render. `days` is the screen's lightweight day shape
   * (`getDays()` → `{ index, date }`); getSetTimeBounds only reads `.date` by
   * dayIndex, so the minimal `{ date }` structure is all that's required.
   */
  days?: { date: string }[];
  allSets?: FestivalSet[];
  picks?: Record<string, Priority> | null;
}

/** Block top in px. Shared by the block and the clash chip so they cannot drift. */
function blockTop(s: FestivalSet, minMin: number): number {
  const { start } = setMinuteRange(s)!;
  return ((start - minMin) / SLOT_MINUTES) * ROW_HEIGHT;
}

interface StageColumnProps {
  stage: Stage;
  sets: FestivalSet[];
  timeBounds: TimeBounds;
  stageColor: string;
  nowIndicator: number | null;
  marks: Map<string, ClashMark>;
  crewCountBySet: Map<string, number>;
  holdToPick: ReturnType<typeof useQuickPick>['holdToPick'];
  setPick: ReturnType<typeof useQuickPick>['setPick'];
  b2bSeparator?: string;
  getMyPick: (setId: string) => Priority | null | undefined;
  onSetPress: (set: FestivalSet) => void;
  columnWidth: number;
  /**
   * Callback ref: every column registers its vertical ScrollView so the parent
   * can keep the shared now-scroll target pointed at whichever stage page is
   * currently centered (not a fixed column 0, which goes off-screen after the
   * first swipe — leaving the Now FAB + auto-scroll dead).
   */
  registerScrollRef?: (node: ScrollViewInstance | null) => void;
  onUserScroll?: () => void;
  onViewport?: (y: number, h: number) => void;
  /** Vertical offset this column had when FlatList windowing last unmounted it. */
  initialScrollY: number;
  onScrollSettled: (y: number) => void;
}

/**
 * One swipeable stage viewport: a sticky stage header, a left time gutter, and
 * the stage's set blocks positioned absolutely by start/duration. Only the
 * first (currently-centered) column receives the shared scrollRef so the NOW
 * button + day-change auto-scroll have a target.
 */
function StageColumn({
  stage,
  sets,
  timeBounds,
  stageColor,
  nowIndicator,
  marks,
  crewCountBySet,
  holdToPick,
  setPick,
  b2bSeparator,
  getMyPick,
  onSetPress,
  columnWidth,
  registerScrollRef,
  onUserScroll,
  onViewport,
  initialScrollY,
  onScrollSettled,
}: StageColumnProps) {
  const t = useTokens();
  const styles = useStyles();
  const gutterW = useLargeText() ? GUTTER_W_LARGE : GUTTER_W;
  const { fontScale } = useWindowDimensions();
  // DC11: a 28px floor keeps short sets tappable; the block clips at the next set on this stage so it never runs into it.
  const heightOf = (s: FestivalSet) => {
    const { start, end } = setMinuteRange(s)!;
    const rawHeight = Math.max(ROW_HEIGHT, ((end - start) / SLOT_MINUTES) * ROW_HEIGHT);
    const nextStart = sets.reduce((m, o) => {
      const os = setMinuteRange(o)!.start;
      return os > start && os < m ? os : m;
    }, Infinity);
    return Math.min(
      Math.max(MIN_BLOCK_H, rawHeight - 4),
      Math.max(12, ((nextStart - start) / SLOT_MINUTES) * ROW_HEIGHT - 4),
    );
  };
  const totalHeight = timeBounds.totalSlots * ROW_HEIGHT;
  // Read once at mount: a later prop change must not move a column already on screen.
  const [startY] = useState(initialScrollY);

  const timeLabels = useMemo(() => {
    const out: { key: string; top: number; label: string; hour: boolean }[] = [];
    for (let i = 0; i < timeBounds.totalSlots; i++) {
      const mins = timeBounds.minMin + i * SLOT_MINUTES;
      const mm = mins % 60;
      if (mm === 0 || mm === 30) {
        out.push({
          key: `tl-${i}`,
          top: i * ROW_HEIGHT,
          label: fmtAxisHour(mins),
          hour: mm === 0,
        });
      }
    }
    return out;
  }, [timeBounds.minMin, timeBounds.totalSlots]);

  return (
    <View style={[styles.stageColumn, { width: columnWidth }]}>
      <View style={[styles.stageHeader, { borderBottomColor: stageColor }]} accessibilityRole="header">
        <View style={[styles.stageDot, { backgroundColor: stageColor }]} />
        <Text
          style={[styles.stageHeaderText, { color: ensureStageTextContrast(stageColor, t.colors.bg.sticky) }]}
          numberOfLines={2}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {stage.name}
        </Text>
      </View>

      <ScrollView
        ref={registerScrollRef}
        style={styles.columnScroll}
        contentContainerStyle={{ height: totalHeight }}
        // The schedule page scrolls vertically too; Android needs this to hand the drag to the column.
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={onUserScroll}
        scrollEventThrottle={100}
        onScroll={(e) => onViewport?.(e.nativeEvent.contentOffset.y, e.nativeEvent.layoutMeasurement.height)}
        onLayout={(e) => onViewport?.(startY, e.nativeEvent.layout.height)}
        contentOffset={startY ? { x: 0, y: startY } : undefined}
        onScrollEndDrag={(e) => onScrollSettled(e.nativeEvent.contentOffset.y)}
        onMomentumScrollEnd={(e) => onScrollSettled(e.nativeEvent.contentOffset.y)}
      >
        {/* Time gutter + slot gridlines */}
        {timeLabels.map((tl) => (
          <View
            key={tl.key}
            // Decorative: each set block names its own times.
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.gridLine,
              {
                top: tl.top,
                borderTopColor: tl.hour ? t.colors.border.light : t.colors.border.default,
              },
            ]}
          >
            <Text style={[styles.timeLabel, { width: gutterW }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{tl.label}</Text>
          </View>
        ))}

        {sets.length === 0 ? (
          <Text style={[styles.emptyCue, { left: gutterW }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.grid.noSetsToday}
          </Text>
        ) : null}

        {/* Set blocks */}
        {sets.map((s) => {
          const { start: startMin } = setMinuteRange(s)!;
          const top = blockTop(s, timeBounds.minMin);
          const height = heightOf(s);
          // Grow the touch target by up to 8px a side, but never into the neighbouring block:
          // an overlap sends the tap to the later sibling and opens the wrong set.
          const prev = sets.reduce<FestivalSet | null>((p, o) => {
            const os = setMinuteRange(o)!.start;
            return os < startMin && (!p || os > setMinuteRange(p)!.start) ? o : p;
          }, null);
          const next = sets.reduce<FestivalSet | null>((n, o) => {
            const os = setMinuteRange(o)!.start;
            return os > startMin && (!n || os < setMinuteRange(n)!.start) ? o : n;
          }, null);
          const gapAbove = prev ? top - (blockTop(prev, timeBounds.minMin) + heightOf(prev)) : Infinity;
          const gapBelow = next ? blockTop(next, timeBounds.minMin) - (top + height) : Infinity;
          const slopFor = (gap: number) => Math.max(0, Math.min(8, Math.floor(gap / 2)));
          const myPick = getMyPick(s.id);
          const mark = marks.get(s.id);
          const crew = crewCountBySet.get(s.id) ?? 0;
          const name = artistDisplayName(s, b2bSeparator);
          // F49 — express the priority tier on the block: thicken + tint the
          // left rail by must/want/maybe, mirroring web's P1-3. A clash keeps
          // its distinct clash border (incl. the left rail) and the warning icon,
          // so it always wins visually over the priority tint.
          const pickColor = myPick ? t.colors.priority[myPick === 'want-to-see' ? 'want' : myPick] : null;
          const timeText = s.endTime ? `${fmtShort(s.startTime)}–${fmtShort(s.endTime)}` : fmtShort(s.startTime);
          const label =
            `${name}, ${stage.name}, ${formatTime(s.startTime)}${s.endTime ? ` to ${formatTime(s.endTime)}` : ''}` +
            (myPick ? `, ${PRIORITY_SYMBOLS[myPick].label}` : '') +
            (crew > 0 ? `, ${COPY.tba.crewAlsoPicked(crew)}` : '') +
            (mark ? `, ${mark.text}` : '');
          return (
            <AppPressable
              key={s.id}
              style={[
                styles.setBlock,
                mark ? styles.setBlockClashed : null,
                {
                  top: top + 2,
                  height,
                  left: gutterW + 2,
                  right: 2,
                  borderLeftColor: pickColor ?? stageColor,
                  borderLeftWidth: myPick ? 4 : 3,
                  // Opaque base (the column's own fill) under the card tint: the NOW line cannot show through.
                  backgroundColor: t.colors.bg.secondary,
                },
              ]}
              onPress={() => onSetPress(s)}
              {...holdToPick(s.id, myPick)}
              activeOpacity={0.7}
              // Short slots render at the MIN_BLOCK_H floor (28px); the vertical hitSlop lifts the
              // target toward 44pt (WCAG 2.5.5) only where no neighbouring block is in the way.
              hitSlop={{ top: slopFor(gapAbove), bottom: slopFor(gapBelow), left: 4, right: 4 }}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityActions={pickMenuItems(myPick ?? null).map((item) => ({ name: item.key, label: item.label }))}
              onAccessibilityAction={(e) => {
                setPick(s.id, nextPickFromMenu(myPick ?? null, e.nativeEvent.actionName as Priority | 'remove'));
              }}
            >
              <View
                style={[styles.setBlockTint, { backgroundColor: myPick ? t.colors.bg.hover : t.colors.bg.card }]}
                pointerEvents="none"
              />
              {mark ? <ClashHatch segments={mark.segments} height={height} color={t.colors.clash.mark} /> : null}
              {/* The badge sits beside the title, not over it: the title wraps in the space the badge leaves. */}
              <View style={styles.titleRow}>
                <Text
                  style={[styles.setArtist, styles.setTitle]}
                  numberOfLines={cellTitleLines(height, Math.min(fontScale, MAX_FONT_SCALE), height > ROW_HEIGHT * 1.5)}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {name}
                </Text>
                {mark || myPick ? (
                  <View style={styles.iconRow}>
                    {mark ? (
                      <Text style={styles.clashMinutes} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {clashMinutes(mark.overlapMin)}
                      </Text>
                    ) : null}
                    {myPick && pickColor ? (
                      <Ionicons name={priorityIconName(myPick)} size={t.iconSize.xs} color={pickColor} />
                    ) : null}
                  </View>
                ) : null}
              </View>
              {height > ROW_HEIGHT * 1.5 ? (
                <Text style={styles.setTime} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {timeText}
                </Text>
              ) : null}
              {mark && height >= ROW_HEIGHT * 3 ? (
                <Text style={styles.clashText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {mark.text}
                </Text>
              ) : null}
              {crew > 0 && height >= ROW_HEIGHT * 2 ? (
                <View style={styles.crewBadge}>
                  <Ionicons name="people" size={t.iconSize.xs} color={t.colors.accent.aqua} />
                  <Text style={styles.crewCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>{crew}</Text>
                </View>
              ) : null}
            </AppPressable>
          );
        })}

        {/* NOW line across this stage column */}
        {nowIndicator !== null ? (
          <View
            style={[
              styles.nowLine,
              {
                left: gutterW,
                top: (nowIndicator / 100) * totalHeight,
                backgroundColor: t.colors.live.fill,
              },
            ]}
            pointerEvents="none"
          >
            <View
              style={[
                styles.nowDot,
                {
                  backgroundColor: t.colors.live.fill,
                  borderColor: t.colors.bg.primary,
                },
              ]}
            />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

// A reader who scrolled away is left alone this long before the clock pulls back to now.

/**
 * Touch-adapted timeline: a horizontally-paged carousel of stage columns, each
 * a vertical 15-min slotted timeline (mirroring the web grid's information per
 * stage). A coral NOW line tracks the current minute; the floating NOW button
 * scrolls the centered stage's timeline to it.
 */
export default function TimelineView({
  visibleStages,
  timedSets,
  timeBounds,
  selectedDay,
  b2bSeparator,
  getMyPick,
  getStageColor,
  onSetPress,
  days,
  allSets,
  picks,
}: TimelineViewProps) {
  const t = useTokens();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const festivalTimeZone = useFestivalDataStore((s) => resolveFestivalTimeZone(s.currentFestival));
  const { nowIndicator, scrollRef, scrollToNow } = useNowIndicator(
    timeBounds,
    selectedDay,
    ROW_HEIGHT,
    days?.[selectedDay]?.date,
    festivalTimeZone,
  );
  const reduceMotion = useReduceMotion();
  const { count, marks, picked } = useDayClashes();
  const { getOtherPicks } = usePicks();
  const { holdToPick, setPick } = useQuickPick();
  const crewCountBySet = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of timedSets) m.set(s.id, getOtherPicks(s.id).length);
    return m;
  }, [timedSets, getOtherPicks]);

  // --- Live mode ----------------------------------------------------------
  // 60s device-clock tick drives the "up next" countdown + the auto-scroll.
  // Offline-native: only cached sets + the local clock, never the network.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    // iOS suspends JS timers while backgrounded, so the tick stops and the
    // countdown/auto-scroll go stale. Snap to the real clock the moment the app
    // returns to the foreground, alongside the interval.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNowMs(Date.now());
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);

  // Next picked set across all days, via the SHARED selectNowNext (TZ-safe,
  // post-midnight rollover), the same selector web's timeline uses.
  const nextPick = useMemo(() => {
    // Without picks selectNowNext would read the whole lineup, so bail first.
    if (!picks || !allSets || !days) return null;
    const next = selectNowNext({ sets: allSets, days, picks, nowMs, timeZone: festivalTimeZone, upcomingLimit: 1 })
      .upcoming[0];
    return next ? { set: next.set, startMs: next.start } : null;
  }, [picks, allSets, days, nowMs, festivalTimeZone]);

  const nextPickLabel = useMemo(() => {
    if (!nextPick) return null;
    const totalMin = Math.max(0, Math.round((nextPick.startMs - nowMs) / 60_000));
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    const eta = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
    return { eta, name: artistDisplayName(nextPick.set, b2bSeparator) };
  }, [nextPick, nowMs, b2bSeparator]);

  // Never pull a reading user back: once they drag, auto-scroll stays off for the
  // life of this component, and it only fires when the NOW line is off-screen.
  const userScrolledRef = useRef(false);
  const handleUserScroll = useCallback(() => {
    userScrolledRef.current = true;
  }, []);
  // Per column: mounted neighbours report too, so read the centered page's entry.
  const viewportByPage = useRef(new Map<number, { y: number; h: number }>());
  const handleViewport = useCallback((index: number, y: number, h: number) => {
    viewportByPage.current.set(index, { y, h });
  }, []);

  // Auto-scroll to now on each tick, unless the user has scrolled or NOW is visible.
  useEffect(() => {
    if (nowIndicator === null || userScrolledRef.current) return;
    const id = requestAnimationFrame(() => {
      if (userScrolledRef.current || !timeBounds) return;
      const nowY = (nowIndicator / 100) * timeBounds.totalSlots * ROW_HEIGHT;
      const { y, h } = viewportByPage.current.get(activePageRef.current) ?? { y: 0, h: 0 };
      if (h > 0 && nowY >= y && nowY <= y + h) return;
      scrollToNow();
    });
    return () => cancelAnimationFrame(id);
  }, [nowMs, nowIndicator, scrollToNow, timeBounds]);

  // Single column per page on phones, with a touch of peek so swipe is discoverable.
  // A tablet shows two or three stage columns, like the Full grid screen does.
  const columnWidth = useMemo(() => {
    if (width < 600) return Math.min(width - 24, 360);
    const perPage = width >= 900 ? 3 : 2;
    return Math.floor((width - 2 * t.spacing[3] - 8 * (perPage - 1)) / perPage);
  }, [width, t.spacing]);
  const pageStride = columnWidth + 8;

  // Which stage page is centered, for the position indicator + dot jumps. The
  // carousel reports scroll; we round to the nearest snapped page.
  const carouselRef = useRef<FlatList<Stage>>(null);
  const [activePage, setActivePage] = useState(0);
  const handleCarouselScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { x: number } } }) => {
      const page = Math.round(e.nativeEvent.contentOffset.x / pageStride);
      setActivePage((prev) => (prev === page ? prev : page));
    },
    [pageStride],
  );
  const jumpToStage = useCallback(
    (index: number) => {
      carouselRef.current?.scrollToOffset({ offset: index * pageStride, animated: !reduceMotion });
      setActivePage(index);
    },
    [pageStride, reduceMotion],
  );

  // --- Active-page scroll target ------------------------------------------
  // The Now FAB + the 60s auto-scroll drive ONE shared scrollRef (from
  // useNowIndicator). Keep it pointed at whichever stage column is currently
  // centered — NOT a fixed column 0. After the first swipe column 0 is
  // off-screen, so the old fixed binding left both the FAB and the tick dead
  // while the coral NOW line still rendered on the visible column. Each column
  // registers its vertical ScrollView here; we re-aim scrollRef on page change
  // and again whenever the active column (re)mounts under FlatList windowing.
  const columnRefs = useRef<Map<number, ScrollViewInstance | null>>(new Map());
  const activePageRef = useRef(activePage);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- ref mirrors the page for scroll callbacks
    activePageRef.current = activePage;
    scrollRef.current = columnRefs.current.get(activePage) ?? null;
  }, [activePage, scrollRef]);
  // A stage filter can shrink the carousel below the active page; the FlatList
  // clamps its offset without a guaranteed onScroll, so clamp the page here and
  // the effect above re-aims scrollRef at the column that is now registered.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clamps the page when a stage filter shrinks the carousel
    if (activePage >= visibleStages.length) setActivePage(Math.max(0, visibleStages.length - 1));
  }, [visibleStages.length, activePage]);
  const registerColumnRef = useCallback(
    (index: number, node: ScrollViewInstance | null) => {
      if (node) columnRefs.current.set(index, node);
      else columnRefs.current.delete(index);
      if (index === activePageRef.current) scrollRef.current = node;
    },
    [scrollRef],
  );

  // Stage ids with a set on stage RIGHT NOW (for the live dot in the indicator).
  // Derived from the existing now-line position (nowIndicator %) mapped back to
  // an absolute minute, so it agrees exactly with the coral NOW line per column.
  const liveStageIds = useMemo(() => {
    const ids = new Set<string>();
    if (nowIndicator === null || !timeBounds) return ids;
    const nowMin = timeBounds.minMin + (nowIndicator / 100) * (timeBounds.maxMin - timeBounds.minMin);
    for (const s of timedSets) {
      const { start, end } = setMinuteRange(s)!;
      if (start <= nowMin && nowMin < end) ids.add(s.stageId);
    }
    return ids;
  }, [nowIndicator, timeBounds, timedSets]);

  // The carousel windows its columns (only the centered one and its neighbours
  // mount). Remember each column's vertical offset so a re-mounted column
  // reopens where the user left it, as it did when every column stayed mounted.
  const scrollYByStage = useRef(new Map<string, number>());
  const rememberScrollY = useCallback((stageId: string, y: number) => {
    scrollYByStage.current.set(stageId, y);
  }, []);
  const getItemLayout = useCallback(
    (_: ArrayLike<Stage> | null | undefined, index: number) => ({
      length: columnWidth,
      offset: t.spacing[3] + index * pageStride,
      index,
    }),
    [columnWidth, pageStride, t.spacing],
  );

  const setsByStage = useMemo(() => {
    const m = new Map<string, FestivalSet[]>();
    for (const s of timedSets) {
      const arr = m.get(s.stageId) || [];
      arr.push(s);
      m.set(s.stageId, arr);
    }
    return m;
  }, [timedSets]);

  const renderStage = useCallback<ListRenderItem<Stage>>(
    ({ item, index }) => (
      <StageColumn
        stage={item}
        sets={setsByStage.get(item.id) || []}
        timeBounds={timeBounds!}
        stageColor={safeStageColor(getStageColor(item.id), t.colors.text.muted)}
        nowIndicator={nowIndicator}
        marks={marks}
        crewCountBySet={crewCountBySet}
        holdToPick={holdToPick}
        setPick={setPick}
        b2bSeparator={b2bSeparator}
        getMyPick={getMyPick}
        onSetPress={onSetPress}
        columnWidth={columnWidth}
        // Every column registers its ScrollView; the shared now-scroll target is
        // kept pointed at the centered page (see registerColumnRef) so the Now
        // FAB + 60s auto-scroll always drive the visible stage. Any column's drag
        // arms the "user is scrolling" guard so the tick won't fight it.
        registerScrollRef={(node) => registerColumnRef(index, node)}
        onUserScroll={handleUserScroll}
        onViewport={(y, h) => handleViewport(index, y, h)}
        initialScrollY={scrollYByStage.current.get(item.id) ?? 0}
        onScrollSettled={(y) => rememberScrollY(item.id, y)}
      />
    ),
    [
      setsByStage,
      timeBounds,
      getStageColor,
      nowIndicator,
      marks,
      crewCountBySet,
      holdToPick,
      setPick,
      b2bSeparator,
      getMyPick,
      onSetPress,
      columnWidth,
      registerColumnRef,
      handleUserScroll,
      handleViewport,
      rememberScrollY,
      t.colors.text.muted,
    ],
  );

  const keyExtractor = useCallback((s: Stage) => s.id, []);

  if (!timeBounds) return null;

  return (
    <View style={styles.root}>
      {/* The how-to line teaches a first-timer; once a set is picked on this day it is chrome
          that only pushes the timeline down. */}
      {picked === 0 ? (
        <View style={styles.hintRow}>
          <Ionicons name="swap-horizontal" size={t.iconSize.xs} color={t.colors.text.muted} />
          <Text style={styles.hintText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {visibleStages.length > 1 ? COPY.grid.swipeAndHold : COPY.grid.holdToPick}
          </Text>
        </View>
      ) : null}

      {/* The clash chip and the up-next line share one row; the up-next text wraps beside the chip. */}
      <View style={styles.statusRow}>
        <ClashChip count={count} picked={picked} />
        {nextPickLabel ? (
          <View
            style={styles.countdownRow}
            accessible
            accessibilityRole="text"
            accessibilityLabel={COPY.scheduleLabels.upNextA11y(nextPickLabel.eta, nextPickLabel.name)}
          >
            <Ionicons name="musical-notes" size={t.iconSize.xs} color={t.colors.text.secondary} />
            <Text style={styles.countdownText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {COPY.grid.upNextIn} <Text style={styles.countdownEta}>{nextPickLabel.eta}</Text> ·{' '}
              <Text style={styles.countdownName}>{nextPickLabel.name}</Text>
            </Text>
          </View>
        ) : null}
      </View>

      <FlatList
        ref={carouselRef}
        data={visibleStages}
        renderItem={renderStage}
        keyExtractor={keyExtractor}
        // One column fills the screen: mount it plus one neighbour each side
        // instead of every stage column at once.
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={3}
        getItemLayout={getItemLayout}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={pageStride}
        decelerationRate="fast"
        onScroll={handleCarouselScroll}
        scrollEventThrottle={32}
        // flex:1 binds the carousel (and thus each stage column's flex:1 height)
        // to the parent's available height. Without it the list sizes to its
        // tall content and overflows the frame, which both breaks the per-column
        // vertical scroll and lets content paint over the tab bar.
        style={styles.carouselList}
        contentContainerStyle={styles.carousel}
      />

      {/* Stage position indicator. With ≤8 stages each gets a tappable dot
          (filled aqua = current page, coral = a set is live on that stage,
          tap to jump); beyond that a compact "i / N" label avoids a dot row
          that would itself need to scroll. */}
      {visibleStages.length > 1 ? (
        visibleStages.length <= 8 && visibleStages.length * DOT_TARGET_H <= width - t.spacing[4] * 2 ? (
          <>
          <Text style={styles.dotsHeading} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.grid.stagesLabel}
          </Text>
          <View style={styles.dotsRow} accessibilityRole="tablist">
            {visibleStages.map((st, i) => {
              const active = i === activePage;
              const live = liveStageIds.has(st.id);
              return (
                <AppPressable
                  key={st.id}
                  onPress={() => jumpToStage(i)}
                  style={styles.dotTarget}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${st.name}${live ? `, ${COPY.schedule.liveNow}` : ''}`}
                >
                  <View
                    style={[
                      styles.dot,
                      active && styles.dotActive,
                      live && { backgroundColor: t.colors.live.fill },
                    ]}
                  />
                </AppPressable>
              );
            })}
          </View>
          </>
        ) : (
          <View style={styles.dotsRow} accessible accessibilityRole="text" accessibilityLabel={COPY.scheduleLabels.stagePosition(activePage + 1, visibleStages.length)}>
            <Text style={styles.pageLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {activePage + 1} / {visibleStages.length}
            </Text>
          </View>
        )
      ) : null}

      {nowIndicator !== null ? (
        <AppPressable
          // DC19 — aqua per the accent rule (coral is reserved for danger/SOS);
          // jumping to now is a primary navigation action. Dark ink on the aqua
          // fill keeps AA contrast (text.onLightAccent).
          style={[styles.fab, { backgroundColor: t.colors.accent.aqua }, visibleStages.length > 1 && { bottom: DOT_TARGET_H + t.spacing[1] * 2 + t.spacing[2] }]}
          onPress={scrollToNow}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={COPY.jumpToNow.a11y}
        >
          <Ionicons name={CONCEPT_IONICON.jumpToNow} size={t.iconSize.sm} color={t.colors.text.onLightAccent} />
          <Text style={styles.fabText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{COPY.jumpToNow.label}</Text>
        </AppPressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  root: {
    flex: 1,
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
  countdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: t.spacing[1],
  },
  countdownText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  // Re-spread at the heavier weight so the proper font cut loads (a bare
  // fontWeight over the weighted base family fake-bolds and clips on Android).
  countdownEta: {
    ...typeStyle('caption', 700),
    color: t.colors.text.primary,
  },
  countdownName: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  carouselList: {
    flex: 1,
  },
  dotsHeading: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
    textAlign: 'center',
    paddingTop: t.spacing[1],
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: t.spacing[1],
  },
  // 44pt tap target (WCAG 2.5.8) around the small visual dot.
  dotTarget: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.text.muted,
  },
  dotActive: {
    backgroundColor: t.colors.accent.aqua,
    // A touch wider so the current page reads clearly even at a glance.
    width: 18,
    // The ring keeps the active page readable when the live fill replaces the aqua.
    borderWidth: 2,
    borderColor: t.colors.accent.aqua,
  },
  pageLabel: {
    ...typeStyle('caption', 600),
    color: t.colors.text.muted,
  },
  carousel: {
    paddingHorizontal: t.spacing[3],
    gap: t.spacing[2],
  },
  stageColumn: {
    flex: 1,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.secondary,
    overflow: 'hidden',
  },
  stageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[2],
    minHeight: STAGE_HEADER_H,
    paddingHorizontal: t.spacing[3],
    borderBottomWidth: 3,
    backgroundColor: t.colors.bg.sticky,
  },
  stageDot: {
    width: 8,
    height: 8,
    borderRadius: t.radii.pill,
  },
  emptyCue: {
    position: 'absolute',
    right: 0,
    top: t.spacing[4],
    textAlign: 'center',
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  stageHeaderText: {
    ...typeStyle('label'),
    flexShrink: 1,
  },
  columnScroll: {
    flex: 1,
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    paddingLeft: t.spacing[1],
  },
  timeLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  setBlock: {
    position: 'absolute',
    borderRadius: t.radii.sm,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderLeftWidth: 3,
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    overflow: 'hidden',
    zIndex: 1,
  },
  setBlockTint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // The 6 pt clash hatch runs down the left edge; this leaves a clear gap before the title.
  setBlockClashed: {
    paddingLeft: t.spacing[3],
  },
  setArtist: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  setTime: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  clashText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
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
  setTitle: {
    flex: 1,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 2,
  },
  crewBadge: {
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
  crewCount: {
    ...typeStyle('micro'),
    color: t.colors.accent.aqua,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingBottom: t.spacing[2],
  },
  nowLine: {
    position: 'absolute',
    right: 0,
    height: 2,
    // Below set blocks (zIndex 1): the opaque card hides the line instead of striking through its text.
    zIndex: 0,
  },
  nowDot: {
    position: 'absolute',
    left: -5,
    top: -4,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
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
}));
