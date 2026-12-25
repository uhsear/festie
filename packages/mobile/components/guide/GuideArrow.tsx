import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { ARROW_PATH, ARROW_ROUND } from '@festie/shared/brand/arrowFlag';
import { FESTIE_MARK_VIEWBOX } from '@festie/shared/brand';
import { settle } from '@festie/shared/utils/guide';
import { useTokens } from '../../hooks/useTokens';
import { GuideLayer, discFills, guideColors, useFade, type GuideAim, type GuideTurn } from './GuideRing';

/** From the middle of the ring to the tip, as a part of the ring. */
export const ARROW_OF_RING = 0.86;

const over = { position: 'absolute', top: 0, left: 0 } as const;

/** One look of the arrow. It never changes: the views round it turn and fade. */
function Shape({ size, fill, stroke, strokeWidth = ARROW_ROUND }: { size: number; fill: string; stroke: string; strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox={FESTIE_MARK_VIEWBOX}>
      <Path d={ARROW_PATH} fill={fill} stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round" />
    </Svg>
  );
}

interface GuideArrowProps {
  /** Radius of the ring round it. */
  radius: number;
  aim: GuideAim;
  turn: GuideTurn;
  /** courseDoor() in degrees. */
  door: SharedValue<number>;
}

/**
 * The arrow. Solid when the direction is sure, only its outline when it is rough, dark on the full disc. Mount it with
 * the first direction and unmount it with the arrival: it is right on its first frame and leaves nothing behind.
 */
export default function GuideArrow({ radius, aim, turn, door }: GuideArrowProps) {
  const t = useTokens();
  const { tint, ink } = guideColors(t, aim.sos);
  const size = radius * ARROW_OF_RING * 2;
  const solid = useFade(aim.trust === 'sure');
  const cut = useFade(discFills(aim));
  const drawn = useDerivedValue(() => settle(turn.off.value, door.value));
  // No direction, no arrow: a wrong one is worse than none for the frames before the picture takes over.
  const turned = useAnimatedStyle(() => {
    const known = Number.isFinite(drawn.value);
    return { opacity: known ? 1 : 0, transform: [{ rotate: `${known ? drawn.value : 0}deg` }] };
  });
  // The opacity sits on a whole layer, so the fill and its round edge never show through each other.
  const solidLayer = useAnimatedStyle(() => ({ opacity: solid.value }));
  const cutLayer = useAnimatedStyle(() => ({ opacity: cut.value }));
  const hollowLayer = useAnimatedStyle(() => ({ opacity: 1 - solid.value }));
  const outline = Math.max((4 / size) * 512, ARROW_ROUND * 0.95);
  return (
    <GuideLayer>
      <Animated.View style={[{ width: size, height: size }, turned]}>
        <Animated.View style={[over, solidLayer]}>
          <Shape size={size} fill={tint} stroke={tint} />
        </Animated.View>
        <Animated.View style={[over, cutLayer]}>
          <Shape size={size} fill={ink} stroke={ink} />
        </Animated.View>
        <Animated.View style={[over, hollowLayer]}>
          <Shape size={size} fill={t.colors.bg.primary} stroke={tint} strokeWidth={outline} />
        </Animated.View>
      </Animated.View>
    </GuideLayer>
  );
}
