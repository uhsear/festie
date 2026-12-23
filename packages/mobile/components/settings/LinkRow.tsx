import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AppPressable from '../AppPressable';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';

/** A single navigational row inside a settings card: icon, title, optional hint and a trailing mark. */
export default function LinkRow({
  icon,
  title,
  hint,
  external,
  divider,
  onPress,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  hint?: string;
  /** Row leaves the app (mail, browser): open glyph and link role. */
  external?: boolean;
  /** Hairline above the row, for stacked rows in one card. */
  divider?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable
      style={[styles.row, divider && styles.rowDivider]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole={external ? 'link' : 'button'}
      testID={testID}
    >
      <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Ionicons name={icon} size={t.iconSize.md} color={t.colors.text.secondary} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>{title}</Text>
        {hint ? (
          <Text style={styles.rowHint}>
            {hint}
          </Text>
        ) : null}
      </View>
      <Ionicons name={external ? 'open-outline' : 'chevron-forward'} size={t.iconSize.action} color={t.colors.text.placeholder} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
  rowIcon: {
    width: 24,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
}));
