import { Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppPressable from './AppPressable';

interface ArtistLinkPillProps {
  label: string;
  onPress: () => void;
  accessibilityLabel: string;
}

/** A link that leaves the app for one of an artist's pages. The arrow keeps it from reading as a button. */
export default function ArtistLinkPill({ label, onPress, accessibilityLabel }: ArtistLinkPillProps) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable style={styles.pill} onPress={onPress} accessibilityRole="link" accessibilityLabel={accessibilityLabel}>
      <Ionicons
        name="open-outline"
        size={t.iconSize.compact}
        color={t.colors.text.secondary}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Text style={styles.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
    </AppPressable>
  );
}

/** Also the look of the Spotify link beside these pills. */
export const useStyles = makeStyles((t) => ({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    minHeight: t.minTarget,
    minWidth: t.minTarget,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  // Quieter than the pick buttons, which are the sheet's main action.
  text: { ...typeStyle('label', 500), color: t.colors.text.secondary },
}));
