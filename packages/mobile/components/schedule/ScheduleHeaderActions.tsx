import { View, Text } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COPY } from '@festie/shared/constants';
import type { FestivalPhase } from '@festie/shared/utils';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useStyles } from './styles';

export default function ScheduleHeaderActions({ phase }: { phase: FestivalPhase | null }) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  // An ended festival has no "now"; the Wrap shortcut and the More tab cover that time.
  if (phase === 'post') return null;
  return (
<View style={styles.headerActions}>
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
      {COPY.nowNext.short}
    </Text>
  </AppPressable>
</View>
  );
}
