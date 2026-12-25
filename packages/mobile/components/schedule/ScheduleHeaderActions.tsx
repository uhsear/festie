import { Text } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COPY } from '@festie/shared/constants';
import type { FestivalPhase } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';

/** The Now & Next pill in the Lineup header, the same as on the web. */
export default function ScheduleHeaderActions({ phase }: { phase: FestivalPhase | null }) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  // An ended festival has no "now"; the Wrap shortcut and the More tab cover that time.
  if (phase === 'post') return null;
  return (
    <AppPressable
      style={styles.pill}
      onPress={() => router.push('/festival-mode')}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={COPY.nowNext.open}
    >
      {/* "Live" is reserved for location (P1-2); flash = Now & Next. */}
      <Ionicons name="flash-outline" size={t.iconSize.sm} color={t.colors.text.primary} />
      <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {COPY.nowNext.short}
      </Text>
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    borderRadius: t.radii.pill,
  },
  label: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
}));
