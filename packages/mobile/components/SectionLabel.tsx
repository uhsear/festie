import type { ReactNode } from 'react';
import { Text, View, type StyleProp, type TextStyle } from 'react-native';
import { makeStyles, typeStyle } from '../hooks/useTokens';

interface SectionLabelProps {
  children: ReactNode;
  /**
   * Color emphasis. `secondary` (default) is the AA-safe section divider color;
   * `muted` de-emphasizes (e.g. a "Past" group header).
   */
  tone?: 'secondary' | 'muted';
  /** Optional style override (e.g. to clear a default margin in a custom row). */
  style?: StyleProp<TextStyle>;
  /** A quiet button at the right end, for example "See all". */
  action?: ReactNode;
}

/** The one label above a group of rows or cards: 14/600 in sentence case, the same as the web SectionLabel. */
export default function SectionLabel({ children, tone = 'secondary', style, action }: SectionLabelProps) {
  const styles = useStyles();
  const words = (
    <Text accessibilityRole="header" style={[styles.label, tone === 'muted' && styles.muted, style, action ? styles.beside : null]}>
      {children}
    </Text>
  );
  if (!action) return words;
  return (
    <View style={styles.row}>
      {words}
      {action}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // The screens put a gap of 12 to 16 between their blocks. With it, the space above comes to 24 or more.
  label: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.secondary,
    marginTop: t.spacing[3],
    marginBottom: t.spacing[1],
  },
  muted: {
    color: t.colors.text.muted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: t.minTarget,
    marginTop: t.spacing[3],
    marginBottom: t.spacing[1],
  },
  beside: {
    flex: 1,
    marginTop: 0,
    marginBottom: 0,
  },
}));
