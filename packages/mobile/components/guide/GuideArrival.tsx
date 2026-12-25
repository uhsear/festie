import { useEffect, useEffectEvent, useState } from 'react';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Ellipse, Path } from 'react-native-svg';
import { FESTIE_MARK_PATH, FESTIE_MARK_VIEWBOX, compileFlag, flagFrame, gust } from '@festie/shared/brand';
import { ARROW_ROUND, foldFrame } from '@festie/shared/brand/arrowFlag';
import { durationCelebration, easing } from '@festie/shared/tokens';
import { tokensForTheme, useTokens } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { GuideLayer, guideColors } from './GuideRing';
import { ARROW_OF_RING } from './GuideArrow';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);
const FLAG = compileFlag(FESTIE_MARK_PATH);
const outCurve = Easing.bezierFn(...easing.out.bezier);
const inCurve = Easing.bezierFn(...easing.in.bezier);

/** The arrow folds into the flag and lifts. */
const FOLD_MS = 340;
/** The flag stands in the ground. The pulse plays here. */
export const LAND_MS = 520;
const END_MS = LAND_MS + durationCelebration.gust;
const RIPPLE_MS = 620;
const LIFT = 34;
/** A circle that lies on the ground, seen from above the shoulder. */
const FLAT = 0.32;
/** How far the ripple runs past the ground circle. */
const RIPPLE_REACH = 1.55;

/** Where every part is, `ms` after the arrival. A plain worklet, so a test can read each frame. */
export function arrivalFrame(ms: number, radius: number) {
  'worklet';
  const flag = Math.min(radius * 1.5, 230);
  const arrow = radius * ARROW_OF_RING * 2;
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const part = (of: number) => Math.min(1, Math.max(0, of));
  const k = part(ms / FOLD_MS);
  const grown = outCurve(k);
  const fall = inCurve(part((ms - FOLD_MS) / (LAND_MS - FOLD_MS)));
  const up = LIFT * (ms < FOLD_MS ? grown : 1 - fall);
  const g = outCurve(part(ms / LAND_MS));
  const q = part((ms - LAND_MS) / RIPPLE_MS);
  const ripple = outCurve(q);
  const flat = flag * 0.47;
  return {
    /** The fold, 0 the arrow, 1 the flag. */
    k,
    x: mix(0, flag * 0.07, grown),
    y: -up,
    scale: mix(1, flag / arrow, grown),
    /** What is left of the lean of the arrow. */
    lean: 1 - k * k * (3 - 2 * k),
    /** The ring lies down and becomes the ground. */
    ground: { g, cx: mix(0, -flag * 0.23, g), cy: mix(0, flag * 0.417, g), rx: mix(radius, flat, g), ry: mix(radius, flat * FLAT, g) },
    ripple: { rx: flat * (0.2 + (RIPPLE_REACH - 0.2) * ripple), alpha: ms > LAND_MS ? 0.7 * (1 - q) : 0, width: 5 * (1 - q) + 0.5 },
    shadow: g * (1 - (up / LIFT) * 0.6),
  };
}

/** `walkedIn`, `fromDeg` and `filled` count at the mount only, so live values cannot make the fold jump. */
interface GuideArrivalProps {
  /** Radius of the ring that was there. */
  radius: number;
  /** nextCue() said "arrive": fold the arrow into the flag. False: the guide started on the spot, so the flag stands. */
  walkedIn: boolean;
  /** The angle the arrow had, from settle(). The fold starts there. */
  fromDeg?: number;
  /** The disc was full (discFills), so the arrow starts dark and the disc starts whole. */
  filled?: boolean;
  /** One time, when the flag lands. With Reduce Motion at once. Play the `success` pulse here, not earlier. */
  onLand?: () => void;
}

/**
 * Arrival at a place: the arrow folds into the flag, the flag drops into the ground, and one gust goes through it.
 * Never for a friend or an SOS (plantsFlag): they get GuidePerson. Unmount the ring and the arrow in the same render.
 */
export default function GuideArrival({ radius, walkedIn, fromDeg = 0, filled = false, onLand }: GuideArrivalProps) {
  const t = useTokens();
  const reduceMotion = useReduceMotion();
  const daylight = t === tokensForTheme('daylight');
  const { tint, ink } = guideColors(t, false);
  const [{ folds, lands, full, from }] = useState({
    folds: walkedIn && !reduceMotion,
    lands: walkedIn,
    full: filled,
    from: Number.isFinite(fromDeg) ? fromDeg : 0,
  });
  const ms = useSharedValue(folds ? 0 : END_MS);
  const land = useEffectEvent(() => {
    if (lands) onLand?.();
  });
  useEffect(() => {
    const landed = () => land();
    if (!folds) {
      landed();
      return undefined;
    }
    ms.value = withSequence(
      withTiming(LAND_MS, { duration: LAND_MS, easing: Easing.linear }, (finished) => {
        'worklet';
        // The user ended the guide before the flag stood: no pulse for a flag that never landed.
        if (finished) scheduleOnRN(landed);
      }),
      withTiming(END_MS, { duration: durationCelebration.gust, easing: Easing.linear }),
    );
    return () => cancelAnimation(ms);
  }, [folds, ms]);

  const now = useDerivedValue(() => arrivalFrame(ms.value, radius));
  const flagStyle = useAnimatedStyle(() => {
    const { x, y, scale, lean } = now.value;
    return { transform: [{ translateX: x }, { translateY: y }, { rotate: `${from * lean}deg` }, { scale }] };
  });
  const cloth = useDerivedValue(() => {
    const { k } = now.value;
    if (k < 1) return { d: foldFrame(k), strokeWidth: ARROW_ROUND * (1 - k) };
    if (ms.value <= LAND_MS || ms.value >= END_MS) return { d: FESTIE_MARK_PATH, strokeWidth: 0 };
    const [phase, amount] = gust((ms.value - LAND_MS) / durationCelebration.gust);
    return { d: flagFrame(FLAG, phase, amount), strokeWidth: 0 };
  });
  const flagProps = useAnimatedProps(() => cloth.value);
  // The dark arrow of the full disc turns into the colour of the flag while the disc empties.
  const inkProps = useAnimatedProps(() => ({ ...cloth.value, opacity: Math.max(0, 1 - now.value.ground.g * 2.4) }));
  const discFrom = full ? (daylight ? 0.9 : 1) : 0;
  const discTo = daylight ? 0.16 : 0.22;
  const groundProps = useAnimatedProps(() => {
    const { g, cx, cy, rx, ry } = now.value.ground;
    return { cx, cy, rx, ry, fillOpacity: discFrom + (discTo - discFrom) * g, strokeWidth: 7 - 4 * g };
  });
  const flagSize = Math.min(radius * 1.5, 230);
  const foot = { cx: -flagSize * 0.23, cy: flagSize * 0.417 };
  const shadowProps = useAnimatedProps(() => ({ fillOpacity: 0.34 * now.value.shadow }));
  const rippleProps = useAnimatedProps(() => {
    const { rx, alpha, width } = now.value.ripple;
    return { rx, ry: rx * FLAT, strokeOpacity: alpha, strokeWidth: width };
  });
  const size = radius * ARROW_OF_RING * 2;
  const reach = Math.ceil(Math.max(radius + 4, flagSize));
  return (
    <GuideLayer>
      <Svg width={reach * 2} height={reach * 2} viewBox={`${-reach} ${-reach} ${reach * 2} ${reach * 2}`} style={over}>
        <AnimatedEllipse animatedProps={groundProps} fill={tint} stroke={tint} />
        <AnimatedEllipse {...foot} animatedProps={rippleProps} fill="none" stroke={daylight ? t.colors.text.primary : t.colors.text.onAccent} />
        <AnimatedEllipse {...foot} rx={flagSize * 0.1} ry={flagSize * 0.1 * FLAT} animatedProps={shadowProps} fill={t.colors.text.onDark} />
      </Svg>
      <Animated.View style={[{ width: size, height: size }, flagStyle]}>
        <Svg width={size} height={size} viewBox={FESTIE_MARK_VIEWBOX}>
          <AnimatedPath animatedProps={flagProps} fill={tint} stroke={tint} strokeLinejoin="round" />
          {folds && full ? <AnimatedPath animatedProps={inkProps} fill={ink} stroke={ink} strokeLinejoin="round" /> : null}
        </Svg>
      </Animated.View>
    </GuideLayer>
  );
}

const over = { position: 'absolute' } as const;
