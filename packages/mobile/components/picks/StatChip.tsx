import { View, Text } from 'react-native';
import AppPressable from '../AppPressable';
import { ClashSwatch } from '../ClashHatch';
import { Ionicons } from '@expo/vector-icons';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useStyles } from './styles';

/** A summary + focus-filter chip ("Must · 8"). Tapping toggles the filter. */
export default function StatChip({
  label,
  count,
  color,
  icon,
  active,
  clash,
  unit = 'picks',
  onPress,
}: {
  label: string;
  count: number;
  color?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  active: boolean;
  /** Draws the clash hatch swatch in place of an icon. */
  clash?: boolean;
  /** Noun the screen reader says after the count. */
  unit?: string;
  onPress: () => void;
}) {
  const t = useTokens();
  const styles = useStyles();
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
        <ClashSwatch color={t.colors.clash.mark} />
      ) : icon ? (
        <Ionicons name={icon} size={t.iconSize.xs} color={color ?? t.colors.text.muted} />
      ) : color ? (
        <View style={[styles.statDot, { backgroundColor: color }]} />
      ) : null}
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
