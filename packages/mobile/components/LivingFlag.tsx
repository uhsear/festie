import { useEffect, useState } from 'react';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_MARK_PATH, FESTIE_MARK_VIEWBOX, breeze, compileFlag, flagFrame, gust } from '@festie/shared/brand';
import { useFestivalModeStore } from '@festie/shared/stores';
import { duration, durationCelebration, easing } from '@festie/shared/tokens';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const FLAG = compileFlag(FESTIE_MARK_PATH);
/** A wait shorter than this shows no movement. */
export const FLAG_WAIT_MS = 300;
// shortcut: the breeze stops after a minute, raise it if a wait can last longer
const BREEZE_MS = 60_000;

interface LivingFlagProps {
  size: number;
  color: string;
  /** still: the logo. breeze: waves while something loads, after FLAG_WAIT_MS. gust: blows once, then stands still. */
  motion: 'still' | 'breeze' | 'gust';
  viewBox?: string;
}

/**
 * The flag mark, moving on the UI thread. Every movement starts from the still mark. Reduce Motion keeps it still, and
 * low-power mode keeps the breeze still, because that is a loop. Decorative.
 */
export default function LivingFlag({ size, color, motion, viewBox = FESTIE_MARK_VIEWBOX }: LivingFlagProps) {
  const reduceMotion = useReduceMotion();
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  const shown = reduceMotion || (lowPowerMode && motion === 'breeze') ? 'still' : motion;
  // One linear clock. A gust ends by itself, so no frame callback has to stop itself.
  const ms = useSharedValue(0);
  useEffect(() => {
    ms.value = 0;
    if (shown === 'still') return undefined;
    const total = shown === 'gust' ? durationCelebration.gust : BREEZE_MS;
    ms.value = withTiming(total, { duration: total, easing: Easing.linear });
    return () => cancelAnimation(ms);
  }, [shown, ms]);
  const animatedProps = useAnimatedProps(() => {
    if (shown === 'still') return { d: FESTIE_MARK_PATH };
    const [phase, amount] = shown === 'gust' ? gust(ms.value / durationCelebration.gust) : breeze(ms.value - FLAG_WAIT_MS);
    return { d: flagFrame(FLAG, phase, amount) };
  });
  return (
    <Svg width={size} height={size} viewBox={viewBox} accessible={false} importantForAccessibility="no">
      <AnimatedPath fill={color} d={FESTIE_MARK_PATH} animatedProps={animatedProps} />
    </Svg>
  );
}

const FALL_PX = 28;
const fallCurve = Easing.bezierFn(...easing.in.bezier);

interface PlantedFlagProps {
  size: number;
  color: string;
  /** True on mount: the flag falls into the ground, the phone taps once and one gust blows. False: it already stands. */
  planting: boolean;
}

/** The flag where the crew meets. Give it a key per place, because it reads `planting` only when it mounts. */
export function PlantedFlag({ size, color, planting }: PlantedFlagProps) {
  const reduceMotion = useReduceMotion();
  const { success } = useHaptics();
  const [falls] = useState(planting);
  const [landed, setLanded] = useState(false);
  const ms = useSharedValue(falls ? 0 : duration.med);
  useEffect(() => {
    if (!falls) return undefined;
    const land = () => {
      setLanded(true);
      success();
    };
    ms.value = withTiming(duration.med, { duration: duration.med, easing: Easing.linear }, (finished) => {
      'worklet';
      // Walking away cancels the fall: no tap for a flag that never landed.
      if (finished) scheduleOnRN(land);
    });
    return () => cancelAnimation(ms);
  }, [falls, ms, success]);
  const fallStyle = useAnimatedStyle(() =>
    reduceMotion
      ? { opacity: 1, transform: [{ translateY: 0 }] }
      : {
          opacity: Math.min(1, ms.value / duration.fast),
          transform: [{ translateY: FALL_PX * (fallCurve(ms.value / duration.med) - 1) }],
        },
  );
  return (
    <Animated.View style={fallStyle}>
      <LivingFlag size={size} color={color} motion={landed ? 'gust' : 'still'} />
    </Animated.View>
  );
}
