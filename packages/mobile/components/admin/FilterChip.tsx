import type { ComponentProps } from 'react';
import { Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

export type FilterChipProps = Omit<ComponentProps<typeof PressableScale>, 'style' | 'children'> & {
  label: string;
  active: boolean;
};

/**
 * Filter and choice chip for the admin screens. The caller passes the accessibility role and state,
 * because the same look serves toggle buttons, radios and tabs.
 */
export default function FilterChip({ label, active, ...rest }: FilterChipProps) {
  const styles = useStyles();
  return (
    <PressableScale style={styles.chip} accessibilityLabel={label} {...rest}>
      {/* A sibling, not the parent of the label: Android clips a Text inside a rounded, bordered View. */}
      <View style={[styles.chipBg, active && styles.chipActive]} pointerEvents="none" />
      <Text style={[styles.text, active && styles.textActive, rest.disabled && styles.textDisabled]} textBreakStrategy="simple">
        {label}
      </Text>
    </PressableScale>
  );
}

const useStyles = makeStyles((t) => ({
  chip: {
    minHeight: 44,
    // Shapes the Android press ripple like the pill.
    borderRadius: t.radii.pill,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.secondary,
  },
  chipActive: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.ring.aqua },
  text: { ...typeStyle('label', 600), color: t.colors.text.primary },
  textActive: { color: t.colors.text.chosen },
  textDisabled: { color: t.colors.text.disabled },
}));
