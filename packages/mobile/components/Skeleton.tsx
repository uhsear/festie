import { type DimensionValue, type ViewProps, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
  interpolateColor,
} from 'react-native-reanimated';
import { useEffect } from 'react';
import { useFestivalModeStore } from '@festie/shared/stores';
import { durationEffects, easing } from '@festie/shared/tokens';
import { useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { shouldPulse } from '../lib/ambientMotion';

/**
 * R7 (design-inspiration-deep-2026-06-10): ambient-loop half-cycle aligned to
 * spec — 700ms in / 700ms out, base → hi colour. Kept as a named constant so
 * Skeleton and LiveDot share one cadence. Promote to duration.pulse token (F38)
 * when the motion.ts token pass lands.
 */
const PULSE_DURATION = 700;

interface SkeletonProps {
  /** Block width — number (px) or percentage string. Defaults to full width. */
  width?: DimensionValue;
  /** Block height in px. */
  height?: number;
  /** Corner radius (defaults to the standard token radius). */
  radius?: number;
  /**
   * R7: adds the aqua hairline border (rgba(0,232,208,0.08)) used on card-shaped
   * skeletons for rhythm continuity. Pass `card` when the skeleton represents a
   * full card container (crew member row, set card, FM card) rather than an
   * inline text/circle block.
   */
  card?: boolean;
  style?: ViewStyle | ViewStyle[];
}

/**
 * A single shimmering placeholder block. Pulses its fill between the skeleton tokens to signal "content
 * loading" and matches a real element's geometry so the layout doesn't jump when
 * data arrives. Honors the OS Reduce Motion setting and festival low-power mode (RN has no CSS
 * `prefers-reduced-motion`): when reduced, it renders a static mid-tone block
 * instead of animating. Always hidden from the accessibility tree — a
 * screen-reader user hears the screen's `progressbar`/loading label, not the
 * decorative blocks.
 *
 * Uses Reanimated (withRepeat) to match the app's single animation system
 * (LiveDot, SegmentedControl, PressableScale) rather than the legacy Animated API.
 */
export function Skeleton({ width = '100%', height = 16, radius, card = false, style }: SkeletonProps) {
  const t = useTokens();
  const reduceMotion = useReduceMotion();
  const lowPowerMode = useFestivalModeStore((st) => st.lowPowerMode);
  const pulsing = shouldPulse({ reduceMotion, lowPowerMode });
  const progress = useSharedValue(0);
  const { base, hi } = t.colors.skeleton;

  useEffect(() => {
    if (!pulsing) {
      cancelAnimation(progress);
      progress.value = 0.5;
      return;
    }
    // Pulse skeleton.base ↔ skeleton.hi forever; -1 repeats, `true` reverses each cycle.
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, { duration: PULSE_DURATION, easing: Easing.bezier(...easing.standard.bezier) }),
      -1,
      true,
    );
    return () => cancelAnimation(progress);
  }, [pulsing, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [base, hi]),
  }));

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width,
          height,
          borderRadius: radius ?? t.radii.default,
          // R7: card-shaped skeletons carry the aqua hairline so they read
          // with the same rhythm as the real cards they replace.
          ...(card && {
            borderWidth: 1,
            borderColor: t.colors.aquaAlpha[8],
          }),
        },
        animatedStyle,
        style,
      ]}
    />
  );
}

/**
 * Root of a content-shaped placeholder: the whole of it fades out as one when the content replaces it.
 * The exit belongs here, not on each block, because Reanimated keeps a plain parent (a skeleton card) at
 * full strength until its animated children finish.
 */
export function SkeletonGroup(props: ViewProps) {
  const reduceMotion = useReduceMotion();
  return (
    <Animated.View
      {...props}
      exiting={reduceMotion ? undefined : FadeOut.duration(durationEffects.fast)}
      pointerEvents="none"
    />
  );
}

export default Skeleton;
