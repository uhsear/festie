import type { ReactElement } from 'react';
import { Text } from 'react-native';
import AppPressable from '../AppPressable';
import { ClashSwatch } from '../ClashHatch';
import { Ionicons } from '@expo/vector-icons';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useStyles } from './styles';

/** A summary + focus-filter chip ("Must · 8"). Tapping toggles the filter. */
export default function StatChip({
  label,
  count,
  icon,
  active,
  clash,
  noun = 'pick',
  onPress,
}: {
  label: string;
  count: number;
  icon?: keyof typeof Ionicons.glyphMap | ReactElement;
  active: boolean;
  /** Draws the clash mark in place of an icon. */
  clash?: boolean;
  /** Singular noun the screen reader says after the count. */
  noun?: string;
  onPress: () => void;
}) {
  const t = useTokens();
  const styles = useStyles();
  const unit = count === 1 ? noun : `${noun}s`;
  return (
    <AppPressable
      style={[styles.statChip, active && styles.statChipActive]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`Filter: ${label}, ${count} ${unit}`}
    >
      {clash ? (
        <ClashSwatch color={t.colors.clash.mark} size={t.iconSize.xs} />
      ) : typeof icon === 'string' ? (
        <Ionicons name={icon} size={t.iconSize.xs} color={t.colors.text.muted} />
      ) : (
        icon
      )}
      <Text
        style={[styles.statLabel, active && { color: t.colors.accent.aqua }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        numberOfLines={1}
      >
        {label}
      </Text>
      <Text
        style={[styles.statCount, active && { color: t.colors.accent.aqua }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        numberOfLines={1}
      >
        {count}
      </Text>
    </AppPressable>
  );
}
