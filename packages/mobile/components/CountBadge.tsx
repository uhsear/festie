import { View, Text, type ViewProps } from 'react-native';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';

/**
 * The one count, the mobile twin of web's CountBadge. `solid` (default) is a filled aqua disc, 20 high: this
 * number needs you. `plain` is only the number in second ink: how many of something there are.
 * Callers position it (absolute over an icon, or inline after a label) and pass
 * accessibility props when the parent does not already carry the count.
 */
export default function CountBadge({
  children,
  kind = 'solid',
  style,
  ...rest
}: ViewProps & { children: string | number; kind?: 'solid' | 'plain' }) {
  const styles = useStyles();
  return (
    <View style={[kind === 'solid' && styles.disc, style]} {...rest}>
      <Text style={[styles.text, kind === 'plain' && styles.plain]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {children}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  disc: {
    minWidth: 20,
    minHeight: 20,
    paddingHorizontal: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent.aqua,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    ...typeStyle('caption', 600),
    color: t.colors.text.onLightAccent,
    fontVariant: ['tabular-nums'],
  },
  plain: {
    color: t.colors.text.secondary,
  },
}));
