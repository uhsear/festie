import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { AUTH_COPY } from '@festie/shared/constants';
import { FESTIE_DISPLAY_NAME, festieNameArt } from '@festie/shared/brand';
import { duration as motionDuration } from '@festie/shared/tokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, useLargeText, useTokens } from '../hooks/useTokens';

const DISPLAY_HEIGHT = 100;
const ONE_LINE_HEIGHT = 40;

const useStyles = makeStyles((t) => ({
  wordmark: {
    alignSelf: 'center',
    marginBottom: t.spacing[1],
  },
}));

/** The FESTIE name on the sign-in screens: the large one, or the one-line one at large text, so the form keeps the room. `reveal` fades it in at the medium duration, with no delay, unless reduce motion is on. */
export default function BrandWordmark({ reveal }: { reveal?: boolean }) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const largeText = useLargeText();
  const { colors } = useTokens();
  const art = festieNameArt(colors, largeText ? undefined : FESTIE_DISPLAY_NAME);
  const height = largeText ? ONE_LINE_HEIGHT : DISPLAY_HEIGHT;
  return (
    <Animated.View
      style={styles.wordmark}
      accessible
      accessibilityRole="header"
      accessibilityLabel={AUTH_COPY.wordmark}
      entering={reduceMotion ? undefined : reveal ? FadeIn.duration(motionDuration.med) : undefined}
    >
      <Svg width={height * art.aspect} height={height} viewBox={art.viewBox}>
        {art.parts.map((part) => (
          <Path key={part.d} fill={part.fill} d={part.d} />
        ))}
      </Svg>
    </Animated.View>
  );
}
