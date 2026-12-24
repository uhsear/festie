import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import {
  Animated,
  View,
  Text,
  type FlatList,
  useWindowDimensions,
  type ListRenderItem,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type ViewInstance,
  type TextProps,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { FestivalSet, Priority, Stage } from '@festie/shared/types';
import {
  setMinuteRange,
  fmtShort,
  fmtHour,
  formatTime,
  artistDisplayName,
  type ClashMark,
  resolveFestivalTimeZone,
  selectNowNext,
  nextPickFromMenu,
  pickMenuItems,
} from '@festie/shared/utils';
import { useFestivalDataStore } from '@festie/shared/stores';
import { useDayClashes, useFestivalReadOnly, usePicks } from '@festie/shared/hooks';
import { makeStyles, typeStyle, useTokens, useLargeText, MAX_FONT_SCALE } from '../hooks/useTokens';
import { fitStageColumns, MULTI_COLUMN_W } from '../lib/compareColumns';
import { cellTitleLines } from '../lib/gridCellText';
import { COPY, PRIORITY_SYMBOLS, clashMinutes } from '@festie/shared/constants';
import { CONCEPT_IONICON } from '../lib/conceptIcons';
import { safeStageColor } from '../lib/stageColor';
import { ensureStageTextContrast } from '../lib/stageTextContrast';
import { useNow } from '../hooks/useNow';
import { useNowIndicator, type TimeBounds } from '../hooks/useNowIndicator';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useQuickPick } from '../hooks/useQuickPick';
import { priorityIconName } from '../lib/prioritySymbol';
import { TAB_ROLE } from '../lib/tabRole';
import { offsetAtSameHour, type DayGrid } from '../lib/timelineDayOffset';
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
const GUTTER_W = 48;
// Fits "12pm" and "21:00" in the caption role at the 1.4 cap plus the 4px left padding.
const GUTTER_W_LARGE = 56;
// Minimum: a long stage name wraps to two lines and grows the header.
const STAGE_HEADER_H = 40;
// The 44pt stage-dot targets, and so the least height of the strip that holds them.
const DOT_TARGET_H = 44;
// The least width the strip keeps for the stage name, and the width of the "Stages" heading at normal text size.
const STAGE_NAME_W = 96;
const DOTS_HEADING_W = 44;
const STAGE_DOT_W = 8;
const NOW_DOT_W = 10;

/** The columns that the sticky strip and the carousel share, so each stage name stays over its column. */
export function useTimelineColumns(stageCount: number) {
  const t = useTokens();
  const gutterW = useLargeText() ? GUTTER_W_LARGE : GUTTER_W;
  const { width, fontScale } = useWindowDimensions();
  // The carousel's sideways offset; it moves the names on the native thread, so they never lag their columns.
  const [scrollX] = useState(() => new Animated.Value(0));
  const wide = width >= MULTI_COLUMN_W;
  // Single column per page on phones, with a touch of peek so swipe is discoverable.
  if (!wide) return { wide, gutterW, columnWidth: Math.min(width - 24, 360), visible: 1, scrollX };
  const { columnW, visible } = fitStageColumns(
    width - 2 * t.spacing[3] - gutterW,
    Math.min(fontScale, MAX_FONT_SCALE),
    stageCount,
    t.spacing[2],
  );
  return { wide, gutterW, columnWidth: columnW, visible, scrollX };
}

type TimelineColumns = ReturnType<typeof useTimelineColumns>;

export interface TimelineViewProps {
  columns: TimelineColumns;
  visibleStages: Stage[];
  timedSets: FestivalSet[];
  timeBounds: TimeBounds | null;
  b2bSeparator?: string;
  getMyPick: (setId: string) => Priority | null | undefined;
  getStageColor: (stageId: string) => string;
  onSetPress: (set: FestivalSet) => void;
  nowIndicator: number | null;
  /** The centered stage. The page owns it, because the sticky strip shows it too. */
  activePage: number;
  setActivePage: Dispatch<SetStateAction<number>>;
  carouselRef: RefObject<FlatList<Stage> | null>;
  /** Reports the height of the rows above the carousel, for the jump to now and the hour a day change keeps. */
  onRowsHeight: (height: number) => void;
}

interface TimelineScrollOptions {
  timeBounds: TimeBounds | null;
  dayDate?: string;
  timeZone?: string;
  scrollRef: RefObject<ScrollViewInstance | null>;
  /** The view above the strip, whose height `controlsH` holds after its layout event. */
  controlsRef: RefObject<ViewInstance | null>;
  controlsH: number;
  viewportH: number;
  /** False while there is no timeline, or while search is open. */
  autoScroll: boolean;
  /** True once the person opens the filter panel. A panel that a saved filter holds open does not count. */
  filtersOpenedByHand: boolean;
}

/** Where NOW sits on the page, the jump to it, the automatic jump on each clock tick, and the hour a day change keeps. */
export function useTimelineScroll({
  timeBounds,
  dayDate,
  timeZone,
  scrollRef,
  controlsRef,
  controlsH,
  viewportH,
  autoScroll,
  filtersOpenedByHand,
}: TimelineScrollOptions) {
  const [stripH, setStripH] = useState(DOT_TARGET_H);
  const [rowsH, setRowsH] = useState<number | null>(null);
  // The page offset with the top of the carousel right under the strip. The strip's own height
  // cancels out: it pushes the carousel down by as much as it covers once it sticks.
  const gridOffset = controlsH > 0 && rowsH !== null ? controlsH + rowsH : null;
  const { nowIndicator, scrollToNow } = useNowIndicator(timeBounds, ROW_HEIGHT, scrollRef, gridOffset, dayDate, timeZone);

  const pageYRef = useRef(0);
  // Never pull a reading user back: once they drag or open the filters, auto-scroll stays
  // off for the life of the page, and it only fires when the NOW line is off-screen.
  const userScrolledRef = useRef(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    pageYRef.current = e.nativeEvent.contentOffset.y;
  }, []);

  // The day last drawn, and the page as a day change found it.
  const drawnRef = useRef<(DayGrid & { dayDate?: string }) | null>(null);
  const dayChangeRef = useRef<{ y: number; from: DayGrid } | null>(null);
  const onScrollBeginDrag = useCallback(() => {
    userScrolledRef.current = true;
    dayChangeRef.current = null;
  }, []);
  const showSameHour = useCallback(
    (y: number, from: DayGrid, to: DayGrid) => {
      pageYRef.current = offsetAtSameHour(y, from, to, ROW_HEIGHT / SLOT_MINUTES);
      scrollRef.current?.scrollTo({ y: pageYRef.current, animated: false });
    },
    [scrollRef],
  );
  // The new day's rows can be taller or shorter (the how-to line), so its layout sets the final offset.
  const onRowsHeight = useCallback((height: number) => {
    setRowsH(height);
    const change = dayChangeRef.current;
    dayChangeRef.current = null;
    // Measured now: the clash chip can change this height with the day, and the prop still holds the old day's.
    const controlsH = controlsRef.current?.offsetHeight ?? 0;
    if (change && timeBounds) showSameHour(change.y, change.from, { minMin: timeBounds.minMin, gridOffset: controlsH + height });
  }, [timeBounds, controlsRef, showSameHour]);
  useEffect(() => {
    const last = drawnRef.current;
    const drawn = timeBounds && gridOffset !== null ? { dayDate, minMin: timeBounds.minMin, gridOffset } : null;
    drawnRef.current = drawn;
    if (!drawn) dayChangeRef.current = null;
    if (!drawn || !last || last.dayDate === dayDate) return;
    const y = pageYRef.current;
    const change = y > last.gridOffset ? { y, from: last } : null;
    dayChangeRef.current = change;
    if (dayChangeRef.current) showSameHour(y, last, drawn);
    // Rows that keep their place and size report no layout, and a change left open would move the page at a
    // later one (a rotation). So close it here, on the second frame: a layout event can come with the first.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (change && dayChangeRef.current === change && rowsH !== null) onRowsHeight(rowsH);
      }),
    );
  }, [dayDate, timeBounds, gridOffset, rowsH, showSameHour, onRowsHeight]);

  useEffect(() => {
    if (filtersOpenedByHand) userScrolledRef.current = true;
    if (!autoScroll || nowIndicator === null || gridOffset === null || userScrolledRef.current) return;
    const id = requestAnimationFrame(() => {
      if (userScrolledRef.current || !timeBounds) return;
      const nowY = (nowIndicator / 100) * timeBounds.totalSlots * ROW_HEIGHT;
      const y = pageYRef.current - gridOffset;
      const h = viewportH - stripH;
      if (nowY >= y && nowY <= y + h) return;
      scrollToNow();
    });
    return () => cancelAnimationFrame(id);
  }, [autoScroll, filtersOpenedByHand, nowIndicator, gridOffset, timeBounds, viewportH, stripH, scrollToNow]);

  return { nowIndicator, scrollToNow, setStripH, onRowsHeight, onScroll, onScrollBeginDrag };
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
  /** 0 where one shared gutter beside the columns holds the hours. */
  gutterW: number;
}

/** The stage's colour dot and name, in the sticky strip. `live` marks a stage that has no jump dot to say so. */
function StageName({
  stage,
  stageColor,
  live = false,
  onTextLayout,
}: {
  stage: Stage;
  stageColor: string;
  live?: boolean;
  onTextLayout?: TextProps['onTextLayout'];
}) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <>
      <View style={[styles.stageDot, { backgroundColor: stageColor }]} />
      <Text
        style={[styles.stageHeaderText, { color: ensureStageTextContrast(stageColor, t.colors.bg.sticky) }]}
        numberOfLines={2}
        accessibilityRole="header"
        accessibilityLabel={live ? `${stage.name}, ${COPY.schedule.liveNow}` : undefined}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        onTextLayout={onTextLayout}
      >
        {stage.name}
      </Text>
      {live ? <View style={[styles.dot, { backgroundColor: t.colors.live.fill }]} /> : null}
    </>
  );
}

/** A line every half hour. Only whole hours carry a label, and none does without a gutter to hold it. */
function HourLines({ timeBounds, gutterW }: { timeBounds: TimeBounds; gutterW: number }) {
  const t = useTokens();
  const styles = useStyles();
  const timeLabels = useMemo(() => {
    const out: { key: string; top: number; label: string | null }[] = [];
    for (let i = 0; i < timeBounds.totalSlots; i++) {
      const mins = timeBounds.minMin + i * SLOT_MINUTES;
      const mm = mins % 60;
      if (mm === 0 || mm === 30) {
        out.push({
          key: `tl-${i}`,
          top: i * ROW_HEIGHT,
          label: mm === 0 ? fmtHour(mins) : null,
        });
      }
    }
    return out;
  }, [timeBounds.minMin, timeBounds.totalSlots]);
  return timeLabels.map((tl) => (
    <View
      key={tl.key}
      // Decorative: each set block names its own times.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.gridLine,
        {
          top: tl.top,
          borderTopColor: tl.label ? t.colors.border.light : t.colors.border.default,
        },
      ]}
    >
      {tl.label && gutterW > 0 ? (
        <Text style={[styles.timeLabel, { width: gutterW }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{tl.label}</Text>
      ) : null}
    </View>
  ));
}

/**
 * One swipeable stage column at the full height of the day: the stage's set blocks,
 * positioned absolutely by start/duration, beside its own time gutter on a phone.
 * The page scrolls it, so every column shows the same hours.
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
  gutterW,
}: StageColumnProps) {
  const t = useTokens();
  const styles = useStyles();
  const readOnly = useFestivalReadOnly();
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

  return (
    <View style={[styles.stageColumn, { width: columnWidth }]}>
      <View style={{ height: totalHeight }}>
        {/* Time gutter + slot gridlines */}
        <HourLines timeBounds={timeBounds} gutterW={gutterW} />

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
            (crew > 0 ? `, ${COPY.tba.crewPicked(crew)}` : '') +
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
              {...(readOnly ? null : holdToPick(s.id, myPick))}
              activeOpacity={0.7}
              // Short slots render at the MIN_BLOCK_H floor (28px); the vertical hitSlop lifts the
              // target toward 44pt (WCAG 2.5.5) only where no neighbouring block is in the way.
              hitSlop={{ top: slopFor(gapAbove), bottom: slopFor(gapBelow), left: 4, right: 4 }}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityActions={readOnly ? undefined : pickMenuItems(myPick ?? null).map((item) => ({ name: item.key, label: item.label }))}
              onAccessibilityAction={readOnly ? undefined : (e) => {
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
            {/* Without its own gutter the column would clip the dot; the shared gutter draws it. */}
            {gutterW > 0 ? <View style={styles.nowDot} /> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

interface TimelineStageStripProps {
  columns: TimelineColumns;
  visibleStages: Stage[];
  timedSets: FestivalSet[];
  timeBounds: TimeBounds | null;
  nowIndicator: number | null;
  activePage: number;
  setActivePage: Dispatch<SetStateAction<number>>;
  carouselRef: RefObject<FlatList<Stage> | null>;
  getStageColor: (stageId: string) => string;
  onHeight: (height: number) => void;
}

/**
 * The sticky strip over the carousel: the centered stage's name, and the dots that jump to the others.
 * Where several columns show at once it names each one, and the dots go when every stage is on screen.
 */
export function TimelineStageStrip({
  columns: { wide, gutterW, columnWidth, visible, scrollX },
  visibleStages,
  timedSets,
  timeBounds,
  nowIndicator,
  activePage,
  setActivePage,
  carouselRef,
  getStageColor,
  onHeight,
}: TimelineStageStripProps) {
  const t = useTokens();
  const styles = useStyles();
  const { width, fontScale } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  // Each stage name's width on one line, as the platform measured it.
  const [nameWidths, setNameWidths] = useState<{ name: string; w: number }[]>([]);

  const jumpToStage = (index: number) => {
    // viewOffset takes the carousel's side padding back out, so the jump lands on a snap point.
    carouselRef.current?.scrollToIndex({ index, viewOffset: wide ? 0 : t.spacing[3], animated: !reduceMotion });
    // The carousel stops with the last stage at the right edge.
    setActivePage(Math.min(index, visibleStages.length - visible));
  };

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

  // A stage filter can leave the page past the end for one render, before TimelineView clamps it.
  const stage = visibleStages[activePage] ?? visibleStages[0];
  if (!stage) return null;
  const stageColor = safeStageColor(getStageColor(stage.id), t.colors.text.muted);
  // The heading is the first thing to go: the stage's own name must stay readable, on one line.
  const roomBesideHeading =
    width - t.spacing[3] * 2 - t.spacing[2] * 2 - visibleStages.length * DOT_TARGET_H - DOTS_HEADING_W * fontScale;
  const nameWidth = nameWidths.find((n) => n.name === stage.name) ?? { name: '', w: 0 };
  const headingFits =
    nameWidth.name === stage.name &&
    roomBesideHeading >= Math.max(STAGE_NAME_W, STAGE_DOT_W + t.spacing[2] + nameWidth.w);

  return (
    <View
      style={[styles.strip, wide ? styles.stripWide : { borderBottomColor: stageColor }]}
      onLayout={(e) => onHeight(e.nativeEvent.layout.height)}
    >
      {wide ? null : (
        <View style={styles.stripStage}>
          <StageName stage={stage} stageColor={stageColor} />
        </View>
      )}
      {/* Stage position indicator. With ≤8 stages each gets a tappable dot
          (filled aqua = current page, coral = a set is live on that stage,
          tap to jump); beyond that a compact "i / N" label avoids a dot row
          that would itself need to scroll. */}
      {visibleStages.length > visible ? (
        visibleStages.length <= 8 && visibleStages.length * DOT_TARGET_H <= width - t.spacing[3] * 2 ? (
          <>
            {/* Unseen copies of every name, measured up front: a swipe to a stage not measured yet would blink the heading. */}
            <View
              style={styles.nameMeasure}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {visibleStages.map((st) => (
                <StageName
                  key={st.id}
                  stage={st}
                  stageColor={t.colors.text.muted}
                  onTextLayout={(e) => {
                    const w = Math.ceil(e.nativeEvent.lines.reduce((w, line) => w + line.width, 0));
                    setNameWidths((prev) => [...prev.filter((n) => n.name !== st.name), { name: st.name, w }]);
                  }}
                />
              ))}
            </View>
            {headingFits ? (
              <Text style={styles.dotsHeading} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {COPY.grid.stagesLabel}
              </Text>
            ) : null}
            <View style={styles.dotsRow} accessibilityRole="tablist">
              {visibleStages.map((st, i) => {
                const active = i >= activePage && i < activePage + visible;
                const live = liveStageIds.has(st.id);
                return (
                  <AppPressable
                    key={st.id}
                    onPress={() => jumpToStage(i)}
                    style={styles.dotTarget}
                    accessibilityRole={TAB_ROLE}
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
      {wide ? (
        <View style={[styles.stageNames, { paddingLeft: gutterW }]}>
          <View style={styles.stageNamesClip}>
            <Animated.View style={[styles.stageNamesRow, { transform: [{ translateX: Animated.multiply(scrollX, -1) }] }]}>
              {visibleStages.map((st) => {
                const color = safeStageColor(getStageColor(st.id), t.colors.text.muted);
                return (
                  <View key={st.id} style={[styles.stageHeader, { width: columnWidth, borderBottomColor: color }]}>
                    <StageName stage={st} stageColor={color} live={visibleStages.length <= visible && liveStageIds.has(st.id)} />
                  </View>
                );
              })}
            </Animated.View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Floats over the page, above the tab bar. */
export function TimelineNowButton({ onPress, bottomInset }: { onPress: () => void; bottomInset: number }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable
      // DC19 — aqua per the accent rule (coral is reserved for danger/SOS);
      // jumping to now is a primary navigation action. Dark ink on the aqua
      // fill keeps AA contrast (text.onLightAccent).
      style={[styles.fab, { backgroundColor: t.colors.accent.aqua, bottom: t.spacing[5] + bottomInset }]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={COPY.jumpToNow.a11y}
    >
      <Ionicons name={CONCEPT_IONICON.jumpToNow} size={t.iconSize.sm} color={t.colors.text.onLightAccent} />
      <Text style={styles.fabText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{COPY.jumpToNow.label}</Text>
    </AppPressable>
  );
}

interface TimelineStatusProps {
  allSets: FestivalSet[];
  days: { date: string }[];
  picks: Record<string, Priority> | null;
  b2bSeparator?: string;
}

/** The day's clash chip and the "up next" countdown: bare items for the schedule status line, which lays them out. */
export function TimelineStatus({ allSets, days, picks, b2bSeparator }: TimelineStatusProps) {
  const t = useTokens();
  const styles = useStyles();
  const festivalTimeZone = useFestivalDataStore((s) => resolveFestivalTimeZone(s.currentFestival));
  const { count, picked } = useDayClashes();
  // The shared clock drives the "up next" countdown, on the same tick as the NOW line.
  // Offline-native: only cached sets + the local clock, never the network.
  const nowMs = useNow();

  // Next picked set across all days, via the SHARED selectNowNext (TZ-safe,
  // post-midnight rollover), the same selector web's timeline uses.
  const nextPick = useMemo(() => {
    // Without picks selectNowNext would read the whole lineup, so bail first.
    if (!picks) return null;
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

  return (
    <>
      <ClashChip compact count={count} picked={picked} />
      {nextPickLabel ? (
        <View
          style={styles.countdownRow}
          accessible
          accessibilityRole="text"
          accessibilityLabel={COPY.scheduleLabels.upNextA11y(nextPickLabel.eta, nextPickLabel.name)}
        >
          <Ionicons name="musical-notes" size={t.iconSize.xs} color={t.colors.text.secondary} />
          <Text style={styles.countdownText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.grid.upNextIn} <Text style={styles.countdownEta}>{nextPickLabel.eta}</Text> ·{' '}
            {/* The trailing no-break space absorbs Fabric's one-glyph under-measure of a Text after an icon sibling. */}
            <Text style={styles.countdownName}>{nextPickLabel.name + '\u00A0'}</Text>
          </Text>
        </View>
      ) : null}
    </>
  );
}

/**
 * Touch-adapted timeline: a horizontally-paged carousel of stage columns, each
 * a 15-min slotted timeline (mirroring the web grid's information per stage) at
 * its natural height, scrolled by the page around it. A coral NOW line tracks
 * the current minute. TimelineStageStrip sits above it and TimelineNowButton
 * floats over it; useTimelineScroll ties the three to the page.
 */
export default function TimelineView({
  columns: { wide, gutterW, columnWidth, visible, scrollX },
  visibleStages,
  timedSets,
  timeBounds,
  b2bSeparator,
  getMyPick,
  getStageColor,
  onSetPress,
  nowIndicator,
  activePage,
  setActivePage,
  carouselRef,
  onRowsHeight,
}: TimelineViewProps) {
  const t = useTokens();
  const styles = useStyles();
  const readOnly = useFestivalReadOnly();
  const { marks, picked } = useDayClashes();
  const { getOtherPicks } = usePicks();
  const { holdToPick, setPick } = useQuickPick();
  const crewCountBySet = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of timedSets) m.set(s.id, getOtherPicks(s.id).length);
    return m;
  }, [timedSets, getOtherPicks]);

  const pageStride = columnWidth + 8;

  // A carousel that mounts (a search that found sets again) starts at its first stage. A new day does not
  // mount one, so the same stage stays up and two days can be compared.
  // Before paint, so the strip never shows the stage of the last day.
  useLayoutEffect(() => {
    setActivePage(0);
  }, [setActivePage]);
  // Which stage page is centered, for the strip. The carousel reports scroll; we
  // round to the nearest snapped page.
  const handleCarouselScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { x: number } } }) => {
      const page = Math.round(e.nativeEvent.contentOffset.x / pageStride);
      setActivePage((prev) => (prev === page ? prev : page));
    },
    [pageStride, setActivePage],
  );
  const onCarouselScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
        useNativeDriver: true,
        listener: handleCarouselScroll,
      }),
    [scrollX, handleCarouselScroll],
  );
  // A new width or stage filter can move the carousel without a scroll event, so set it and the names together.
  const lastPage = Math.max(0, visibleStages.length - visible);
  const pageRef = useRef(0);
  useEffect(() => {
    pageRef.current = activePage;
  }, [activePage]);
  useLayoutEffect(() => {
    if (!wide) return;
    const page = Math.min(pageRef.current, lastPage);
    setActivePage(page);
    scrollX.setValue(page * pageStride);
    carouselRef.current?.scrollToOffset({ offset: page * pageStride, animated: false });
  }, [wide, lastPage, pageStride, scrollX, carouselRef, setActivePage]);
  // A stage filter can shrink the carousel below the active page; the FlatList
  // clamps its offset without a guaranteed onScroll, so clamp the page here.
  useEffect(() => {
    if (activePage >= visibleStages.length) setActivePage(Math.max(0, visibleStages.length - 1));
  }, [visibleStages.length, activePage, setActivePage]);

  const getItemLayout = useCallback(
    (_: ArrayLike<Stage> | null | undefined, index: number) => ({
      length: columnWidth,
      offset: (wide ? 0 : t.spacing[3]) + index * pageStride,
      index,
    }),
    [wide, columnWidth, pageStride, t.spacing],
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
    ({ item }) => (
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
        gutterW={wide ? 0 : gutterW}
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
      wide,
      gutterW,
      t.colors.text.muted,
    ],
  );

  const keyExtractor = useCallback((s: Stage) => s.id, []);

  if (!timeBounds) return null;
  const totalHeight = timeBounds.totalSlots * ROW_HEIGHT;

  return (
    <>
      {/* The how-to line teaches a first-timer; once a set is picked on this day it is chrome
          that only pushes the timeline down. An archived festival takes no picks. */}
      {readOnly ? null : (
        <>
          {picked === 0 ? (
            <View style={styles.hintRow}>
              <Ionicons name="swap-horizontal" size={t.iconSize.xs} color={t.colors.text.muted} />
              <Text style={styles.hintText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {visibleStages.length > visible ? COPY.grid.swipeAndHold : COPY.grid.holdToPick}
              </Text>
            </View>
          ) : null}
        </>
      )}

      <View
        style={[styles.carouselRow, wide && styles.carouselRowWide]}
        onLayout={(e) => onRowsHeight(e.nativeEvent.layout.y)}
      >
        {wide ? (
          <View style={[styles.sharedGutter, { width: gutterW, height: totalHeight }]}>
            <HourLines timeBounds={timeBounds} gutterW={gutterW} />
            {nowIndicator !== null ? (
              <View style={[styles.nowDot, { left: gutterW - NOW_DOT_W, top: (nowIndicator / 100) * totalHeight - 4 }]} />
            ) : null}
          </View>
        ) : null}
        <Animated.FlatList
          ref={carouselRef}
          data={visibleStages}
          renderItem={renderStage}
          keyExtractor={keyExtractor}
          // Mount the columns on screen plus a neighbour instead of every
          // stage column at once.
          initialNumToRender={visible + 1}
          maxToRenderPerBatch={2}
          windowSize={3}
          getItemLayout={getItemLayout}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={pageStride}
          decelerationRate="fast"
          onScroll={onCarouselScroll}
          scrollEventThrottle={wide ? 16 : 32}
          // No height: the page scrolls, so the carousel is as tall as its columns.
          style={styles.carouselFill}
          contentContainerStyle={[styles.carousel, wide && styles.carouselWide]}
        />
      </View>
    </>
  );
}

const useStyles = makeStyles((t) => ({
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
    gap: t.spacing[1],
  },
  countdownText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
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
  // Wraps the dots to a second line when they leave no room for the stage name.
  strip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    columnGap: t.spacing[2],
    minHeight: DOT_TARGET_H,
    paddingHorizontal: t.spacing[3],
    borderBottomWidth: 3,
    backgroundColor: t.colors.bg.sticky,
  },
  // Each stage name carries its own coloured line.
  stripWide: {
    minHeight: 0,
    borderBottomWidth: 0,
  },
  // The full width puts the names on their own line, under the dots.
  stageNames: {
    width: '100%',
  },
  stageNamesClip: {
    overflow: 'hidden',
  },
  stageNamesRow: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  stripStage: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: STAGE_NAME_W,
    minWidth: STAGE_NAME_W,
    minHeight: t.spacing[8],
  },
  nameMeasure: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    opacity: 0,
  },
  dotsHeading: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  carouselRow: {
    flexDirection: 'row',
  },
  carouselRowWide: {
    paddingHorizontal: t.spacing[3],
  },
  // The 1px matches the columns' top border, so the hours line up.
  sharedGutter: {
    marginTop: 1,
  },
  carouselFill: {
    flex: 1,
  },
  carousel: {
    paddingHorizontal: t.spacing[3],
    gap: t.spacing[2],
  },
  carouselWide: {
    paddingHorizontal: 0,
  },
  stageColumn: {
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
    paddingHorizontal: t.spacing[2],
    borderBottomWidth: 3,
    backgroundColor: t.colors.bg.sticky,
  },
  stageDot: {
    width: STAGE_DOT_W,
    height: STAGE_DOT_W,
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
    width: NOW_DOT_W,
    height: NOW_DOT_W,
    borderRadius: NOW_DOT_W / 2,
    borderWidth: 2,
    backgroundColor: t.colors.live.fill,
    borderColor: t.colors.bg.primary,
  },
  fab: {
    position: 'absolute',
    right: t.spacing[4],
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
