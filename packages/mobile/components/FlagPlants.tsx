import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Ellipse, Path } from 'react-native-svg';
import {
  CLOTH_PATH,
  FLAG_GROUND,
  FLAG_PLANTS,
  FLAG_PLANTS_ASPECT,
  FLAG_PLANTS_EASING,
  FLAG_PLANTS_HEIGHT,
  FLAG_PLANTS_HEIGHT_SMALL,
  FLAG_PLANTS_MS,
  FLAG_PLANTS_VIEWBOX,
  FLAG_RING_WIDTH,
  FLAG_STANDS_MS,
  POLE_PATH,
  moveAt,
  type FlagMove,
} from '@festie/shared/brand/flagPlants';
import { PICTURE_LOW_WINDOW } from '@festie/shared/illustrations';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useLargeText, useTokens } from '../hooks/useTokens';

const [LEFT, TOP, , BOX_HEIGHT] = FLAG_PLANTS_VIEWBOX.split(' ').map(Number) as [number, number, number, number];
const ease = Easing.bezierFn(...FLAG_PLANTS_EASING.bezier);
const { cx, cy, rx, ry, fillOpacity } = FLAG_GROUND;
// Drawn at its widest and scaled down from there, because a drawing that grows past its own size blurs.
const RING_REACH = FLAG_PLANTS.ring.values[1];

/**
 * The flag plants itself once, in half a second, and the phone taps when the pole stands. Use it only when you arrived,
 * joined a crew, packed everything, shared a day or settled all money. Decorative, and nothing waits for it.
 */
export default function FlagPlants() {
  const { colors } = useTokens();
  const largeText = useLargeText();
  const lowWindow = useWindowDimensions().height < PICTURE_LOW_WINDOW;
  const height = largeText || lowWindow ? FLAG_PLANTS_HEIGHT_SMALL : FLAG_PLANTS_HEIGHT;
  const box = { width: height * FLAG_PLANTS_ASPECT, height };
  const { success } = useHaptics();
  const reduceMotion = useReduceMotion();
  const [still] = useState(reduceMotion);
  const ms = useSharedValue(still ? FLAG_PLANTS_MS : 0);

  useEffect(() => {
    if (!still) ms.value = withTiming(FLAG_PLANTS_MS, { duration: FLAG_PLANTS_MS, easing: Easing.linear });
    return () => cancelAnimation(ms);
  }, [still, ms]);
  useEffect(() => {
    const tap = setTimeout(success, FLAG_STANDS_MS);
    return () => clearTimeout(tap);
  }, [success]);

  const ring = useAnimatedStyle(() => {
    const scale = moveAt(FLAG_PLANTS.ring, ms.value, ease);
    return { opacity: 1 - ease(Math.min(1, ms.value / FLAG_PLANTS_MS)), transform: [{ scale: scale / RING_REACH }] };
  });
  const ground = useAnimatedStyle(() => ({ transform: [{ scale: moveAt(FLAG_PLANTS.ground, ms.value, ease) }] }));
  const pole = useAnimatedStyle(() => ({ transform: [{ scaleY: moveAt(FLAG_PLANTS.pole, ms.value, ease) }] }));
  const cloth = useAnimatedStyle(() => ({ transform: [{ scaleX: moveAt(FLAG_PLANTS.cloth, ms.value, ease) }] }));

  const layer = (move: FlagMove, moving: ComponentProps<typeof Animated.View>['style'], drawing: ReactNode) => {
    const [x, y] = move.origin;
    const px = height / BOX_HEIGHT;
    return (
      <Animated.View style={[{ position: 'absolute', transformOrigin: [(x - LEFT) * px, (y - TOP) * px, 0] }, box, moving]}>
        <Svg {...box} viewBox={FLAG_PLANTS_VIEWBOX}>
          {drawing}
        </Svg>
      </Animated.View>
    );
  };
  const { aqua } = colors.accent;
  return (
    <View style={box} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {layer(FLAG_PLANTS.ground, ground, <Ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={aqua} fillOpacity={fillOpacity} />)}
      {layer(
        FLAG_PLANTS.ring,
        ring,
        <Ellipse
          cx={cx}
          cy={cy}
          rx={rx * RING_REACH}
          ry={ry * RING_REACH}
          fill="none"
          stroke={aqua}
          strokeWidth={FLAG_RING_WIDTH * RING_REACH}
        />,
      )}
      {layer(FLAG_PLANTS.pole, pole, <Path d={POLE_PATH} fill={aqua} />)}
      {layer(FLAG_PLANTS.cloth, cloth, <Path d={CLOTH_PATH} fill={aqua} />)}
    </View>
  );
}
