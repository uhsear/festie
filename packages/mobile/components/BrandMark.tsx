import Svg, { Path } from 'react-native-svg';
import { FESTIE_MARK_VIEWBOX, festieMarkParts } from '@festie/shared/brand';
import { makeStyles, useLargeText, useTokens } from '../hooks/useTokens';

const SIZE = 64;

const useStyles = makeStyles((t) => ({
  mark: {
    alignSelf: 'center',
    marginBottom: t.spacing[3],
  },
}));

/** The Trail F mark, drawn from the shared path data in the active theme's token colours; decorative, the wordmark beside it names the app. */
export default function BrandMark() {
  const styles = useStyles();
  const largeText = useLargeText();
  const { colors } = useTokens();
  if (largeText) return null;
  return (
    <Svg
      width={SIZE}
      height={SIZE}
      viewBox={FESTIE_MARK_VIEWBOX}
      style={styles.mark}
      accessible={false}
      importantForAccessibility="no"
    >
      {festieMarkParts(colors, SIZE).map((part) => (
        <Path key={part.d} fill={part.fill} fillRule="evenodd" d={part.d} />
      ))}
    </Svg>
  );
}
