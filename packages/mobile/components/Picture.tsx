import { useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  PICTURES,
  PICTURE_LOW_WINDOW,
  PICTURE_QUIET_OPACITY,
  PICTURE_VIEWBOX,
  pictureAccent,
  pictureSlot,
  pictureSlotSmall,
  type PictureName,
} from '@festie/shared/illustrations';
import { useLargeText, useTokens } from '../hooks/useTokens';

/**
 * One picture of the empty-state family, hidden from screen readers. It is smaller at large text and in a low window, so the
 * button stays in view. A screen with its own layout passes `size`.
 */
export default function Picture({ name, size }: { name: PictureName; size?: { width: number; height: number } }) {
  const { colors } = useTokens();
  const largeText = useLargeText();
  const lowWindow = useWindowDimensions().height < PICTURE_LOW_WINDOW;
  const slot = size ?? (largeText || lowWindow ? pictureSlotSmall : pictureSlot);
  const { quiet, ink, flag } = PICTURES[name];
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={slot.width} height={slot.height} viewBox={PICTURE_VIEWBOX}>
        {quiet ? <Path fill={colors.text.primary} fillOpacity={PICTURE_QUIET_OPACITY} d={quiet} /> : null}
        {ink ? <Path fill={colors.text.primary} d={ink} /> : null}
        <Path fill={colors.accent[pictureAccent(name)]} d={flag} />
      </Svg>
    </View>
  );
}
