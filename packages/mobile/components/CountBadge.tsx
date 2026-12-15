import { View, Text, type ViewProps } from 'react-native';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';

/**
 * The one count pill: an aqua-tinted capsule, the mobile twin of web's CountBadge.
 * Callers position it (absolute over an icon, or inline after a label) and pass
 * accessibility props when the parent does not already carry the count.
 */
export default function CountBadge({ children, style, ...rest }: ViewProps & { children: string | number }) {
  const styles = useStyles();
  return (
    <View style={[styles.pill, style]} {...rest}>
      <Text style={styles.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {children}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  pill: {
    minWidth: 18,
    paddingHorizontal: t.spacing[1],
    paddingVertical: 1,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.aquaAlpha[20],
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    ...typeStyle('caption', 700),
    color: t.colors.accent.aqua,
  },
}));
