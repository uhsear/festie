import { Text, ActivityIndicator } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useTokens, useLargeText, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useStyles } from './styles';

interface PicksCalendarButtonProps {
  exportBusy: boolean;
  handleAddToCalendar: () => void;
  noPicks: boolean;
}

export default function PicksCalendarButton({
  exportBusy,
  handleAddToCalendar,
  noPicks,
}: PicksCalendarButtonProps) {
  const styles = useStyles();
  const t = useTokens();
  const largeText = useLargeText();
  // Web hides Calendar with no picks; a dimmed button gave sighted users no reason.
  if (noPicks) return null;
  return (
<AppPressable
  style={[styles.calendarButton, largeText && styles.calendarButtonLarge, exportBusy && styles.calendarButtonDisabled]}
  onPress={handleAddToCalendar}
  disabled={exportBusy}
  accessibilityRole="button"
  accessibilityState={{ disabled: exportBusy }}
  accessibilityLabel="Add picks to calendar"
>
  {exportBusy ? (
    <ActivityIndicator size="small" color={t.colors.accent.aqua} />
  ) : (
    <Ionicons name="calendar-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
  )}
  <Text style={styles.calendarButtonText} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>
    {exportBusy ? 'Exporting…' : 'Calendar'}
  </Text>
</AppPressable>
  );
}
