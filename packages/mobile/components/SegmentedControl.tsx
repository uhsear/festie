import { useCallback, useEffect, useState } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { duration, easing } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { inkOnFill } from '../lib/inkOnFill';
import { TAB_ROLE } from '../lib/tabRole';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useHaptics } from '../hooks/useHaptics';
import PressableScale from './PressableScale';

// "Timeline" clips at the 1.4 global cap; segments size to their label, and 1.2 keeps
// three labels in a 360dp row.
const SEGMENT_FONT_SCALE = 1.2;
// Below 360dp the schedule row still has two buttons beside the track, and 1.2 cut "Cards" and "Timeline".
const NARROW_W = 360;
const SEGMENT_FONT_SCALE_NARROW = 1.05;

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** What a screen reader says instead of `label`; start it with `label` so Voice Control still matches. */
  a11yLabel?: string;
  /** Dims the segment and makes it inert, for a view the screen cannot show right now. */
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group. Printed as a small heading above the track unless `showHeading` is false. */
  accessibilityLabel?: string;
  /** Set false when the caller already prints visible text that names the group. Default true. */
  showHeading?: boolean;
}

interface SegmentProps<T extends string> {
  option: SegmentOption<T>;
  active: boolean;
  onPress: (value: T) => void;
}

/**
 * A single tappable segment. The press-squish lives in {@link PressableScale};
 * the active aqua fill is rendered by the parent's sliding thumb, not here.
 */
function Segment<T extends string>({ option, active, onPress }: SegmentProps<T>) {
  const s = useStyles();
  const t = useTokens();
  const { width } = useWindowDimensions();
  // Aqua is dark on Daylight, so the selected ink must flip to white there.
  const activeInk = inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent);
  return (
    <PressableScale
      testID={`segment-${option.value}`}
      style={[s.segment, option.disabled && s.segmentDisabled]}
      onPress={() => onPress(option.value)}
      disabled={option.disabled}
      accessibilityRole={TAB_ROLE}
      accessibilityState={{ selected: active, disabled: !!option.disabled }}
      accessibilityLabel={option.a11yLabel ?? option.label}
    >
      <Text
        style={[s.label, active && { color: activeInk }]}
        // A capped scale, not shrink-to-fit: on iOS shrink-to-fit made "Timeline" about 8 pt at XL text.
        maxFontSizeMultiplier={width < NARROW_W ? SEGMENT_FONT_SCALE_NARROW : SEGMENT_FONT_SCALE}
        textBreakStrategy="simple"
        numberOfLines={1}
      >
        {/* Trailing NBSP: Android under-measures a center-aligned single-line
            Text node and tail-clips the last glyph ("Timeli…", "Car…") even
            with ~300px to spare; the sacrificial space absorbs the shortfall
            (same under-measurement family as Button.tsx / useTokens.ts). */}
        {option.label + '\u00A0'}
      </Text>
    </PressableScale>
  );
}

/**
 * A compact iOS-style segmented control built on the shared tokens. Used by
 * the Timeline tab to switch schedule view modes without adding bottom tabs.
 *
 * The active aqua fill is an absolutely-positioned "thumb" that slides between
 * segments (DC20) — measured from each segment's onLayout. Under Reduce Motion
 * the thumb jumps instantly (withTiming(duration 0)).
 */
export default function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  showHeading = true,
}: SegmentedControlProps<T>) {
  const s = useStyles();
  const reduceMotion = useReduceMotion();
  const haptics = useHaptics();
  // Per-segment measured frames (x + width), indexed to `options`.
  const [frames, setFrames] = useState<Record<number, { x: number; width: number }>>({});

  const thumbX = useSharedValue(0);
  const thumbW = useSharedValue(0);

  const activeIndex = options.findIndex((o) => o.value === value);

  const moveThumb = useCallback(
    (index: number, framesMap: Record<number, { x: number; width: number }>) => {
      const f = framesMap[index];
      if (!f) return;
      const config = { duration: reduceMotion ? 0 : duration.med, easing: Easing.bezier(...easing.standard.bezier) };
      // eslint-disable-next-line react-hooks/immutability -- imperative Reanimated shared-value write; .value mutation is the sliding-thumb animation API, no derived-state equivalent
      thumbX.value = withTiming(f.x, config);
      // eslint-disable-next-line react-hooks/immutability -- imperative Reanimated shared-value write; .value mutation is the sliding-thumb animation API, no derived-state equivalent
      thumbW.value = withTiming(f.width, config);
    },
    [reduceMotion, thumbX, thumbW],
  );

  const handleSegmentLayout = useCallback(
    (index: number) => (e: LayoutChangeEvent) => {
      const { x, width } = e.nativeEvent.layout;
      setFrames((prev) => {
        const cur = prev[index];
        return cur && cur.x === x && cur.width === width ? prev : { ...prev, [index]: { x, width } };
      });
    },
    [],
  );

  // The thumb follows `value`, not the last tap: the screen can change the view
  // itself (per-festival default, deep link), and frames arrive after first paint.
  useEffect(() => {
    moveThumb(activeIndex, frames);
  }, [activeIndex, frames, moveThumb]);

  const handleChange = useCallback(
    (next: T) => {
      if (next !== value) haptics.select();
      onChange(next);
    },
    [value, haptics, onChange],
  );

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: thumbX.value }],
    width: thumbW.value,
  }));

  // A label on a non-accessible View is never read on iOS, so the group is named by a visible heading instead.
  const track = (
    <View style={s.track} accessibilityRole="tablist">
      <Animated.View pointerEvents="none" style={[s.thumb, thumbStyle]} />
      {options.map((opt, i) => (
        <View key={opt.value} style={s.segmentSlot} onLayout={handleSegmentLayout(i)}>
          <Segment option={opt} active={opt.value === value} onPress={handleChange} />
        </View>
      ))}
    </View>
  );
  if (!showHeading || !accessibilityLabel) return track;
  return (
    <View>
      <Text style={s.heading} accessibilityRole="header" maxFontSizeMultiplier={SEGMENT_FONT_SCALE}>
        {accessibilityLabel}
      </Text>
      {track}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  heading: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
    marginBottom: t.spacing[1],
  },
  track: {
    flexDirection: 'row',
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.pill,
    padding: t.spacing[1],
    gap: t.spacing[1],
    // Pin the height: on Android (New Arch) the track was measured at ~24dp
    // while its 44dp segments overflowed below it, leaving the thumb floating
    // above the labels. 44 (WCAG segment min) + the 4px padding each side.
    minHeight: 44 + t.spacing[1] * 2,
    alignItems: 'stretch',
    overflow: 'hidden',
  },
  // The sliding aqua fill behind the active segment. RN positions absolute
  // children relative to the parent's border box, but the slots are laid out
  // inside the track's padding — inset the thumb by the same padding so it
  // registers exactly over the active slot instead of overhanging 4px on
  // every edge (the iOS "label half under the pill" misalignment).
  thumb: {
    position: 'absolute',
    top: t.spacing[1],
    bottom: t.spacing[1],
    left: 0,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent.aqua,
  },
  // Size to content, then share the leftover equally. Equal flex:1 slots gave the
  // short labels ("Cards", "Grid") room they did not need and cut "Timeline" to
  // "Timel…" on a 360dp screen at a large font scale.
  segmentSlot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: t.spacing[2],
    // spacing[1]: tight side padding keeps the longest label ("Timeline") whole
    // at 360dp and a large font scale; minWidth keeps the 44 touch target.
    paddingHorizontal: t.spacing[1],
    minWidth: 44,
    borderRadius: t.radii.pill,
    minHeight: 44, // WCAG 2.5.5 / Apple HIG minimum touch target
  },
  segmentDisabled: {
    opacity: 0.4,
  },
  label: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
}));
