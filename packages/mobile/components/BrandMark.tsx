import Svg, { Path } from 'react-native-svg';
import { FESTIE_MARK_VIEWBOX, festieMarkPath } from '@festie/shared/brand';
import { makeStyles, useLargeText, useTokens } from '../hooks/useTokens';

const SIZE = 64;

const useStyles = makeStyles((t) => ({
  mark: {
    alignSelf: 'center',
    marginBottom: t.spacing[3],
  },
}));

/** The flag mark, drawn from the shared path data in the active theme's accent; decorative. Use it only on screens that show no name: the flag is in BrandWordmark. */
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
      <Path fill={colors.accent.aqua} d={festieMarkPath(SIZE)} />
    </Svg>
  );
}
