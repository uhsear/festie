import { useCallback, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import type { LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { spring } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { TAB_ROLE } from '../lib/tabRole';
import { wordsFit } from '../lib/wordsFit';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useHaptics } from '../hooks/useHaptics';
import { useInstantChoice } from '../hooks/useInstantChoice';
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
  /** Gives the segment the disabled ground and ink and makes it inert, for a view the screen cannot show right now. */
  disabled?: boolean;
  /** Opens something else and never becomes `value`, so the thumb stays where it is. */
  momentary?: boolean;
}

export interface SlidingThumbHandle {
  moveTo: (choice: string | number, x: number) => void;
}

interface SlidingThumbProps {
  ref?: Ref<SlidingThumbHandle>;
  /** The chosen option. Only a new choice slides; the same choice in a new place (rotation, a hidden day) jumps. */
  choice: string | number;
  x: number;
  width: number;
  style: StyleProp<ViewStyle>;
}

/**
 * The tint behind the chosen option. Mount it once the option's place is known: it starts there at rest.
 * A press handler calls `moveTo`, so the slide starts before React renders; a change from outside comes by props.
 */
export function SlidingThumb({ ref, choice, x, width, style }: SlidingThumbProps) {
  const reduceMotion = useReduceMotion();
  const left = useSharedValue(x);
  const target = useRef({ choice, x });
  const moveTo = useCallback(
    (nextChoice: string | number, nextX: number) => {
      const from = target.current;
      if (from.choice === nextChoice && from.x === nextX) return;
      target.current = { choice: nextChoice, x: nextX };
      left.set(from.choice === nextChoice || reduceMotion ? nextX : withSpring(nextX, spring.touch));
    },
    [left, reduceMotion],
  );
  useImperativeHandle(ref, () => ({ moveTo }), [moveTo]);
  useLayoutEffect(() => {
    moveTo(choice, x);
  }, [choice, x, moveTo]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: left.value }] }));
  return <Animated.View pointerEvents="none" style={[style, { width }, slide]} />;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group. Printed as a small heading above the track unless `showHeading` is false. */
  accessibilityLabel?: string;
  /** Set false when the caller already prints visible text that names the group. Default true. */
  showHeading?: boolean;
  /** When the words do not fit beside each other (large text, a narrow phone), the parts become chips that wrap. */
  wrap?: boolean;
}

interface SegmentProps<T extends string> {
  option: SegmentOption<T>;
  active: boolean;
  /** Stands alone in a row that wraps, so it draws its own pill. */
  chip?: boolean;
  onPress: () => void;
}

/**
 * A single tappable segment. The press-squish lives in {@link PressableScale};
 * the tint of the chosen one is rendered by the parent's sliding thumb, not here.
 */
function Segment<T extends string>({ option, active, chip = false, onPress }: SegmentProps<T>) {
  const s = useStyles();
  const t = useTokens();
  const { width } = useWindowDimensions();
  return (
    <PressableScale
      testID={`segment-${option.value}`}
      style={[s.segment, chip ? s.chip : s.fillSlot]}
      onPress={onPress}
      disabled={option.disabled}
      accessibilityRole={TAB_ROLE}
      accessibilityState={{ selected: active, disabled: !!option.disabled }}
      accessibilityLabel={option.a11yLabel ?? option.label}
    >
      {chip || option.disabled ? (
        <View pointerEvents="none" style={[s.edge, active && s.edgeChosen, option.disabled && [s.edgeDisabled, active && s.edgeChosenDisabled]]} />
      ) : null}
      <Text
        style={[s.label, chip && s.chipLabel, active && { color: t.colors.text.chosen }, option.disabled && { color: t.colors.text.disabled }]}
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
 * The tint of the chosen segment is an absolutely-positioned "thumb" that slides between
 * segments (DC20) — measured from each segment's onLayout. It leaves on the tap,
 * one frame before the screen behind it changes. Under Reduce Motion it jumps.
 */
export default function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  showHeading = true,
  wrap = false,
}: SegmentedControlProps<T>) {
  const s = useStyles();
  const [room, setRoom] = useState(0);
  const [wordsWidth, setWordsWidth] = useState(0);
  const chips = wrap && !wordsFit(wordsWidth, options.length, room);
  const haptics = useHaptics();
  const { shown, choose } = useInstantChoice(value, onChange);
  const thumbRef = useRef<SlidingThumbHandle>(null);
  // Per-segment measured frames (x + width), indexed to `options`.
  const [frames, setFrames] = useState<Record<number, { x: number; width: number }>>({});

  const shownIndex = options.findIndex((o) => o.value === shown);
  const activeFrame = frames[shownIndex];
  // A switched-off part draws its own ground, so the tint does not stand behind it.
  const tinted = !options[shownIndex]?.disabled;
  // Without a chosen option there is no thumb, so each segment draws its own edge to look tappable.
  const unanswered = shownIndex < 0;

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

  const handlePress = (option: SegmentOption<T>, index: number) => {
    const frame = frames[index];
    if (frame && !option.momentary) thumbRef.current?.moveTo(option.value, frame.x);
    if (option.value !== shown) haptics.select();
    if (option.momentary) onChange(option.value);
    else choose(option.value);
  };

  // A label on a non-accessible View is never read on iOS, so the group is named by a visible heading instead.
  const track = chips ? (
    <View style={s.chips} accessibilityRole="tablist">
      {options.map((opt, i) => (
        <Segment key={opt.value} chip option={opt} active={opt.value === shown} onPress={() => handlePress(opt, i)} />
      ))}
    </View>
  ) : (
    <View style={s.track} accessibilityRole="tablist">
      <View pointerEvents="none" style={s.edge} />
      {activeFrame && tinted ? (
        <SlidingThumb ref={thumbRef} choice={shown} x={activeFrame.x} width={activeFrame.width} style={s.thumb} />
      ) : null}
      {options.map((opt, i) => (
        <View key={opt.value} style={s.segmentSlot} onLayout={handleSegmentLayout(i)}>
          {/* Stands in for the thumb until its segment is measured, so no screen opens without it. */}
          {opt.value === shown && !activeFrame && tinted ? <View pointerEvents="none" style={[s.thumb, s.thumbUnmeasured]} /> : null}
          {unanswered && !opt.disabled ? <View pointerEvents="none" style={s.segmentEdge} /> : null}
          <Segment option={opt} active={opt.value === shown} onPress={() => handlePress(opt, i)} />
        </View>
      ))}
    </View>
  );
  const body = wrap ? (
    <View onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      {track}
      {/* The words once more, unseen and with endless room, because a word on the track may already be cut. */}
      <View style={s.ruler} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={s.rulerWords} onLayout={(e) => setWordsWidth(e.nativeEvent.layout.width)}>
          {options.map((opt) => (
            <Text key={opt.value} style={s.label} maxFontSizeMultiplier={SEGMENT_FONT_SCALE} numberOfLines={1}>
              {opt.label + '\u00A0'}
            </Text>
          ))}
        </View>
      </View>
    </View>
  ) : (
    track
  );
  if (!showHeading || !accessibilityLabel) return body;
  return (
    <View>
      <Text style={s.heading} accessibilityRole="header" maxFontSizeMultiplier={SEGMENT_FONT_SCALE}>
        {accessibilityLabel}
      </Text>
      {body}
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
    borderRadius: t.radii.pill,
    // Pin the height: on Android (New Arch) the track was measured at ~24dp
    // while its 44dp segments overflowed below it, leaving the thumb floating
    // above the labels.
    minHeight: 44,
    alignItems: 'stretch',
    overflow: 'hidden',
  },
  // The line of the track, and of a chip. An overlay, because a border would take 2 of the 44.
  edge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
  },
  edgeChosen: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.bg.chosen,
  },
  // The disabled pair of the kit, as on ChoiceChip: a ground without a line, and a line only on the chosen one.
  edgeDisabled: {
    borderColor: 'transparent',
    backgroundColor: t.colors.bg.disabled,
  },
  edgeChosenDisabled: {
    borderColor: t.colors.text.disabled,
  },
  // The sliding tint behind the chosen segment.
  thumb: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.chosen,
  },
  // Inside the slot, so it takes the width of the slot.
  thumbUnmeasured: {
    right: 0,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  chip: {
    maxWidth: '100%',
    paddingHorizontal: 14,
  },
  chipLabel: {
    color: t.colors.text.primary,
  },
  ruler: {
    position: 'absolute',
    width: 4000,
    height: 0,
    opacity: 0,
    overflow: 'hidden',
  },
  rulerWords: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
  },
  // An overlay, so it adds no width and nothing shifts after the first answer.
  segmentEdge: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
  },
  // Size to content, then share the leftover equally. Equal flex:1 slots gave the
  // short labels ("Cards", "Grid") room they did not need and cut "Timeline" to
  // "Timel…" on a 360dp screen at a large font scale.
  segmentSlot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
  },
  // Not on a chip: there it would share out the row, and cut each word, in place of wrapping.
  fillSlot: {
    flex: 1,
  },
  segment: {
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
  label: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
}));
