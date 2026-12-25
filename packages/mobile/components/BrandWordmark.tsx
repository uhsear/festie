import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { AUTH_COPY } from '@festie/shared/constants';
import { festieNameArt } from '@festie/shared/brand';
import { duration as motionDuration } from '@festie/shared/tokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, useLargeText, useTokens } from '../hooks/useTokens';

const HEIGHT = 28;
const LARGE_TEXT_HEIGHT = 40;

const useStyles = makeStyles((t) => ({
  wordmark: {
    alignSelf: 'flex-start',
    // Undoes the clear space inside the drawing, so the F stands on the left edge.
    marginLeft: -t.spacing[1],
    marginBottom: t.spacing[6],
  },
}));

/** The FESTIE name on one line, at the top left of the screens before the app. `reveal` fades it in at the medium duration, with no delay, unless reduce motion is on. */
export default function BrandWordmark({ reveal }: { reveal?: boolean }) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const largeText = useLargeText();
  const { colors } = useTokens();
  const art = festieNameArt(colors);
  const height = largeText ? LARGE_TEXT_HEIGHT : HEIGHT;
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
