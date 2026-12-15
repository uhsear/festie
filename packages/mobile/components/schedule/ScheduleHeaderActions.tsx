import {
  View,
  Text,
  ActivityIndicator,
} from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COPY } from '@festie/shared/constants';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useStyles } from './styles';

interface ScheduleHeaderActionsProps {
  handleRefresh: () => void;
  isLoading: boolean;
  viewMode: "timeline" | "cards";
  width: number;
}

export default function ScheduleHeaderActions({
  handleRefresh,
  isLoading,
  viewMode,
  width,
}: ScheduleHeaderActionsProps) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  return (
<View style={styles.headerActions}>
  {/* Manual refresh for ALL views — the RefreshControls only cover the Cards
      list + fallback scroll, leaving Timeline with no pull-to-refresh. */}
  {/* Cards has pull-to-refresh, so the button only shows in Timeline. */}
  {width >= 400 && viewMode === 'timeline' ? (
    <AppPressable
      style={styles.headerIconButton}
      onPress={handleRefresh}
      disabled={isLoading}
      activeOpacity={0.7}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={COPY.grid.refreshSchedule}
      accessibilityState={{ busy: isLoading }}
    >
      {isLoading ? (
        <ActivityIndicator size="small" color={t.colors.accent.aqua} />
      ) : (
        <Ionicons name="refresh" size={t.iconSize.lg} color={t.colors.accent.aqua} />
      )}
    </AppPressable>
  ) : null}
  <AppPressable
    style={styles.headerNowPill}
    onPress={() => router.push('/festival-mode')}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityLabel={COPY.nowNext.open}
  >
    {/* "Live" is reserved for location (P1-2); flash = Now & Next. */}
    <Ionicons name="flash" size={t.iconSize.md} color={t.colors.accent.aqua} />
    <Text style={styles.headerNowText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {COPY.nowNext.name}
    </Text>
  </AppPressable>
</View>
  );
}
