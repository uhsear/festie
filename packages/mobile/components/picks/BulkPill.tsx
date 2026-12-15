import {
  View,
  Text,
  ActivityIndicator,
} from 'react-native';
import AppPressable from '../AppPressable';
import { BULK_SCOPE_LABEL } from '@festie/shared/utils';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useStyles } from './styles';

/** A tappable bulk-add pill ("Main Stage · 8") used in the bulk panel. */
export default function BulkPill({
  label,
  count,
  busy,
  disabled,
  onPress,
}: {
  label: string;
  count: number;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable
      style={[styles.bulkActionPill, disabled && !busy && styles.bulkActionPillDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled, busy }}
      accessibilityLabel={`Add all ${count} ${label} sets, ${BULK_SCOPE_LABEL}`}
    >
      <Text style={styles.bulkActionPillText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
      <View style={styles.bulkActionCount}>
        <Text style={styles.bulkActionCountText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{count}</Text>
      </View>
      {busy ? <ActivityIndicator size="small" color={t.colors.accent.aqua} /> : null}
    </AppPressable>
  );
}
