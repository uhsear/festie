import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { AUTH_COPY } from '@festie/shared/constants';
import { FESTIE_WORDMARK_PATH, FESTIE_WORDMARK_VIEWBOX } from '@festie/shared/brand';
import { duration as motionDuration } from '@festie/shared/tokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, useTokens } from '../hooks/useTokens';

const WORDMARK_HEIGHT = 40;
const [, , VB_W, VB_H] = FESTIE_WORDMARK_VIEWBOX.split(' ').map(Number) as [number, number, number, number];

const useStyles = makeStyles((t) => ({
  wordmark: {
    alignSelf: 'center',
    marginBottom: t.spacing[1],
  },
}));

/** The FESTIE wordmark on the sign-in screens: the kit's drawn capitals in text.primary. The BrandMark above it is the mark. `reveal` fades it in at the medium duration, with no delay, unless reduce motion is on. */
export default function BrandWordmark({ reveal }: { reveal?: boolean }) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const { colors } = useTokens();
  return (
    <Animated.View
      style={styles.wordmark}
      accessible
      accessibilityRole="header"
      accessibilityLabel={AUTH_COPY.wordmark}
      entering={reduceMotion ? undefined : reveal ? FadeIn.duration(motionDuration.med) : undefined}
    >
      <Svg width={(WORDMARK_HEIGHT * VB_W) / VB_H} height={WORDMARK_HEIGHT} viewBox={FESTIE_WORDMARK_VIEWBOX}>
        <Path fill={colors.text.primary} d={FESTIE_WORDMARK_PATH} />
      </Svg>
    </Animated.View>
  );
}
