import { Text, View } from 'react-native';
import { STATUS_ROW_COPY } from '@festie/shared/constants/statusRowCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import Button from './Button';

interface StaleRowProps {
  /** True while a refresh failed over cached data (festivalDataStore.refreshFailed). */
  show: boolean;
  onRetry: () => void;
}

/**
 * Quiet row under a screen header when a background refresh failed and saved data is on screen.
 * Matches the crew row and web StaleNote. The sentence is a polite live region, on the Text because Android ignores one on a View that is not accessible.
 */
export default function StaleRow({ show, onRetry }: StaleRowProps) {
  const s = useStyles();
  return (
    <View testID="stale-row">
      {show ? (
        <View style={s.row}>
          <Text style={s.text} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {STATUS_ROW_COPY.staleRefresh}
          </Text>
          <Button label={RETRY_LABEL} variant="ghost" size="sm" onPress={onRetry} />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
  },
  text: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
}));
