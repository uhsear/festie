import { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, Platform, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { useFestivalDataStore, useFestivalStore } from '@festie/shared/stores';
import { useFestival } from '@festie/shared/hooks';
import { formatDayChip, lineupHasNoDays, logicalDayIndexAt, resolveFestivalTimeZone, visibleDayIndexes } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE, type Tokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useInstantChoice } from '../hooks/useInstantChoice';
import AppPressable from './AppPressable';
import { SlidingThumb, type SlidingThumbHandle } from './SegmentedControl';
import { useNow } from '../hooks/useNow';
import { useReduceMotion } from '../hooks/useReduceMotion';
import EndFade, { useScrollMore } from './EndFade';
import { dayChipWidth } from '../lib/dayChipWidth';

/**
 * Day selector row. Hidden days drop out; a trailing "+N hidden" chip restores them. No row while no act has a day.
 * Every chip takes one width: the widest chip's, or an even share of the row when that is wider.
 * A row that does not fit scrolls, with a fade and chevron on each side that has hidden days.
 * The aqua thumb leaves on the tap, one frame before the lists start to build the new day.
 */
export default function ScheduleDayChips({ hPad }: { hPad: number }) {
  const styles = useStyles();
  const t = useTokens();
  const { fontScale } = useWindowDimensions();
  const { more, less, scrollProps } = useScrollMore();
  const haptics = useHaptics();
  const { getDays } = useFestival();
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const noDays = useFestivalDataStore((s) => lineupHasNoDays(s.currentFestival, s.days, s.sets));
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const setSelectedDay = useFestivalStore((s) => s.setSelectedDay);
  const { shown, choose } = useInstantChoice(selectedDay, setSelectedDay);
  const thumbRef = useRef<SlidingThumbHandle>(null);
  const hiddenDays = useFestivalStore((s) => s.hiddenDays);
  const setHiddenDays = useFestivalStore((s) => s.setHiddenDays);
  const nowMs = useNow(60_000);
  const reduceMotion = useReduceMotion();
  // A long festival overflows the row, so bring the shown day into view whenever it
  // changes (a tap, cold-start restore, resume-to-today, "Show another day"). Only scroll when the
  // chip is outside the view, and keep it clear of the edge fade.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const chipX = useRef(new Map<number, { x: number; w: number }>());
  const scroll = useRef({ x: 0, view: 0 });
  const [viewW, setViewW] = useState(0);
  const scrollToDay = (chip: { x: number; w: number } | undefined) => {
    if (!chip) return;
    const { x, view } = scroll.current;
    const edge = t.spacing[8];
    let target: number | null = null;
    if (chip.x - edge < x) target = chip.x - edge;
    else if (view > 0 && chip.x + chip.w + edge > x + view) target = chip.x + chip.w + edge - view;
    if (target === null) return;
    scrollRef.current?.scrollTo({ x: Math.max(0, target), animated: !reduceMotion });
  };
  useEffect(() => {
    scrollToDay(chipX.current.get(shown));
    // scrollToDay only reads refs and hPad.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scrollToDay only reads refs and hPad
  }, [shown, hPad]);

  const days = getDays();
  const todayIndex = logicalDayIndexAt(days, nowMs, resolveFestivalTimeZone(currentFestival));
  const visible = visibleDayIndexes(days.length, hiddenDays, selectedDay);
  const hiddenCount = hiddenDays.length;

  // Widest chip content, measured per label set and font scale (a new set re-measures from zero).
  const sig = `${visible.map((i) => formatDayChip(days[i] ?? { date: '' }).short).join('|')}|${fontScale}`;
  const [measured, setMeasured] = useState({ sig: '', w: 0 });
  const contentMax = measured.sig === sig ? measured.w : 0;
  const measure = (w: number) =>
    setMeasured((m) => (m.sig !== sig ? { sig, w } : w > m.w ? { sig, w } : m));
  // The "+N hidden" chip keeps its own width outside the share, so its longer label does not widen every day.
  const [hiddenW, setHiddenW] = useState(0);
  const extra = hiddenCount > 0 ? hiddenW + t.spacing[2] : 0;
  const gap = t.spacing[2];
  const share = (viewW - 2 * hPad - extra - gap * (visible.length - 1)) / visible.length;
  // First pass renders content-sized chips to measure them; then every chip takes one width.
  const chipWidth = contentMax > 0 && viewW > 0 ? { width: dayChipWidth(contentMax, share, t.spacing[3]) } : null;
  const chipLeft = (place: number) => hPad + place * ((chipWidth?.width ?? 0) + gap);
  const shownPlace = visible.findIndex((dayPos) => days[dayPos]?.index === shown);

  if (days.length <= 1 || noDays) return null;

  return (
    <View style={styles.daysWrap}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.daysContent, { paddingHorizontal: hPad }]}
        {...scrollProps}
        onLayout={(e) => {
          scrollProps.onLayout(e);
          scroll.current.view = e.nativeEvent.layout.width;
          setViewW(e.nativeEvent.layout.width);
        }}
        onScroll={(e) => {
          scrollProps.onScroll(e);
          scroll.current.x = e.nativeEvent.contentOffset.x;
        }}
      >
        {/* Resting pills, then the thumb, then the labels: a pill inside each chip would draw its line over the thumb. */}
        {chipWidth ? (
          <View style={styles.pills} pointerEvents="none">
            {visible.map((dayPos, place) => (
              <View key={dayPos} style={[styles.dayChipBg, chipWidth, { left: chipLeft(place) }]} />
            ))}
            {shownPlace >= 0 ? (
              <SlidingThumb
                ref={thumbRef}
                choice={shown}
                x={chipLeft(shownPlace)}
                width={chipWidth.width}
                style={[styles.dayChipBg, styles.dayChipBgActive]}
              />
            ) : null}
          </View>
        ) : null}
        {visible.map((dayPos, place) => {
          const day = days[dayPos];
          if (!day) return null;
          const active = day.index === shown;
          const isToday = dayPos === todayIndex;
          const chip = formatDayChip(day);
          return (
            <AppPressable
              key={day.index}
              style={[styles.dayChip, chipWidth]}
              // The thumb is the feedback. A ripple would draw its square corners over the pill below.
              rippleColor="transparent"
              onPress={() => {
                thumbRef.current?.moveTo(day.index, chipLeft(place));
                if (!active) haptics.select();
                choose(day.index);
              }}
              onLayout={(e) => {
                const box = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
                chipX.current.set(day.index, box);
                if (active) scrollToDay(box);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Day: ${chip.a11y}${isToday ? ' (today)' : ''}`}
            >
              {chipWidth ? null : <View style={[styles.dayChipBg, active && styles.dayChipBgActive]} pointerEvents="none" />}
              <View style={styles.dayChipContent} onLayout={(e) => measure(e.nativeEvent.layout.width)}>
                <View style={styles.dayLine}>
                  {isToday ? <View style={[styles.todayDot, active && styles.todayDotActive]} /> : null}
                  <Text
                    style={[styles.dayText, active && styles.dayTextActive]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    textBreakStrategy="simple"
                  >
                    {chip.short}
                  </Text>
                </View>
                {chip.date ? (
                  <Text
                    style={[styles.dayText, styles.dayDate, active && styles.dayTextActive]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    textBreakStrategy="simple"
                  >
                    {chip.date + ' '}
                  </Text>
                ) : null}
              </View>
            </AppPressable>
          );
        })}
        {hiddenCount > 0 ? (
          <AppPressable
            style={styles.dayChip}
            onLayout={(e) => setHiddenW(e.nativeEvent.layout.width)}
            onPress={() => {
              haptics.select();
              setHiddenDays([]);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Show ${hiddenCount} hidden ${hiddenCount === 1 ? 'day' : 'days'}`}
          >
            <View style={styles.dayChipBg} pointerEvents="none" />
            <View style={styles.dayChipContent}>
              <Text style={styles.dayText} maxFontSizeMultiplier={MAX_FONT_SCALE} textBreakStrategy="simple">
                +{hiddenCount} hidden
              </Text>
            </View>
          </AppPressable>
        ) : null}
      </ScrollView>
      <EndFade side="left" visible={less} chevron />
      <EndFade visible={more} chevron />
    </View>
  );
}

const useStyles = makeStyles((t: Tokens) => ({
  daysWrap: {
    position: 'relative',
    // On a tablet the chips share this width instead of the whole window.
    maxWidth: 760,
    paddingTop: t.spacing[2],
    paddingBottom: t.spacing[1],
  },
  daysContent: {
    paddingHorizontal: t.spacing[4],
    gap: t.spacing[2],
  },
  dayChip: {
    alignItems: 'center',
    justifyContent: 'center',
    // spacing[3]: the compact two-line chip ("Sat" over "Nov 28") still clears the pill's
    // rounded edge (the bg-sibling stops the clip), and three chips fit a 320 dp row.
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[1],
    // WCAG 2.5.5 / 2.5.8 minimum 44x44px touch target (motor accessibility).
    minHeight: 44,
  },
  // Sized to its text (the chip centres it), so its width is the chip's natural content width.
  dayChipContent: {
    alignItems: 'center',
  },
  dayLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  pills: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  // Visual (bg/border/radius) lives on this absolutely-positioned view,
  // painted behind the label — not on dayChip itself. A Text that's a CHILD of
  // a bg+borderRadius View gets clipped to the rounded bounds on Android; as a
  // sibling it can't be (see SegmentedControl's thumb for the same pattern).
  dayChipBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
  },
  dayChipBgActive: {
    backgroundColor: t.colors.bg.chosen,
    borderColor: t.colors.accent.aqua,
  },
  dayText: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  dayDate: {
    ...typeStyle('caption', 500),
    fontFamily: Platform.OS === 'android' ? undefined : typeStyle('caption', 500).fontFamily,
    // Over the 600 of dayText, which would thicken this lighter face.
    fontWeight: '500',
  },
  dayTextActive: {
    color: t.colors.text.chosen,
  },
  todayDot: {
    width: 6,
    height: 6,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.text.primary,
  },
  todayDotActive: {
    backgroundColor: t.colors.text.chosen,
  },
}));
