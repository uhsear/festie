import { Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useUIStore } from '@festie/shared/stores';
import { STATUS_ROW_COPY } from '@festie/shared/constants/statusRowCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import Button from './Button';

interface StaleRowProps {
  /** True while a refresh failed over cached data (festivalDataStore.refreshFailed). */
  show: boolean;
  onRetry: () => void;
  /** Added to the row, for a parent that already pads its content. */
  style?: StyleProp<ViewStyle>;
}

/**
 * Quiet row under a screen header or at the top of a crew tab when a background refresh failed and saved data is on screen.
 * Matches web StaleNote. The sentence is a polite live region, on the Text because Android ignores one on a View that is not accessible.
 */
export default function StaleRow({ show, onRetry, style }: StaleRowProps) {
  const s = useStyles();
  // Offline, the bar at the top already says the schedule is a saved copy, and a retry cannot work.
  const offline = useUIStore((st) => st.offlineMode);
  return (
    <View testID="stale-row">
      {show && !offline ? (
        <View style={[s.row, style]}>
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
