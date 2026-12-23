import { Text, View } from 'react-native';
import AppPressable from './AppPressable';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE, useLargeText } from '../hooks/useTokens';
import { inkOnFill } from '../lib/inkOnFill';

interface SeenToggleProps {
  /** The artist, so each button names its row. */
  name: string;
  /** true is Saw it, false is Missed it, null is neither. */
  value: boolean | null;
  /** Pressing the active half calls this again, so the caller decides whether that clears. */
  onChange: (next: boolean) => void;
}

/** One joined "Saw it | Missed it" pill, as web's SeenToggle. */
export default function SeenToggle({ name, value, onChange }: SeenToggleProps) {
  const styles = useStyles();
  const t = useTokens();
  const largeText = useLargeText();
  // Aqua is dark on Daylight, so the ink on Saw it flips to white there.
  const sawInk = inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent);
  return (
    <View style={styles.pill}>
      <AppPressable
        style={[styles.half, largeText && styles.halfFill, value === true && styles.saw]}
        onPress={() => onChange(true)}
        accessibilityRole="button"
        accessibilityLabel={`Saw it, ${name}`}
        accessibilityState={{ selected: value === true }}
      >
        <Text style={[styles.label, value === true && { color: sawInk }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {'Saw it\u00A0'}
        </Text>
      </AppPressable>
      <AppPressable
        style={[styles.half, largeText && styles.halfFill, styles.divider, value === false && styles.missed]}
        onPress={() => onChange(false)}
        accessibilityRole="button"
        accessibilityLabel={`Missed it, ${name}`}
        accessibilityState={{ selected: value === false }}
      >
        <Text style={[styles.label, value === false && styles.missedLabel]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {'Missed it\u00A0'}
        </Text>
      </AppPressable>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  pill: {
    flexDirection: 'row',
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  half: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
  },
  // Only when the pill has its own line: growing halves beside a name take the whole row and squeeze the name out.
  halfFill: {
    flexGrow: 1,
  },
  divider: {
    borderLeftWidth: 1,
    borderLeftColor: t.colors.border.default,
  },
  saw: {
    backgroundColor: t.colors.accent.aqua,
  },
  missed: {
    backgroundColor: t.colors.bg.secondary,
  },
  // The trailing NBSP in each label absorbs Android's under-measured centered text.
  label: {
    ...typeStyle('label', 600),
    color: t.colors.text.secondary,
  },
  missedLabel: {
    color: t.colors.text.primary,
  },
}));
