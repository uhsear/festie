import { Text, View } from 'react-native';
import AppPressable from './AppPressable';
import { makeStyles, typeStyle, MAX_FONT_SCALE, useLargeText } from '../hooks/useTokens';
import { useRepeatPress } from '../hooks/usePickPop';

interface SeenToggleProps {
  /** The artist, so each button names its row. */
  name: string;
  /** true is Saw it, false is Missed it, null is neither. */
  value: boolean | null;
  /** Pressing the active half calls this again, so the caller decides whether that clears. */
  onChange: (next: boolean) => void;
}

/** "Saw it" and "Missed it" in one track, in the look of a SegmentedControl. Not that control: a tap on the chosen half clears it. */
export default function SeenToggle({ name, value, onChange }: SeenToggleProps) {
  const styles = useStyles();
  const largeText = useLargeText();
  const isRepeat = useRepeatPress<boolean>();
  const press = (next: boolean) => {
    if (!isRepeat(next)) onChange(next);
  };
  return (
    <View style={styles.pill}>
      <View style={styles.edge} pointerEvents="none" />
      <AppPressable
        style={[styles.half, largeText && styles.halfFill, value === true && styles.chosen]}
        onPress={() => press(true)}
        accessibilityRole="button"
        accessibilityLabel={`Saw it, ${name}`}
        accessibilityState={{ selected: value === true }}
      >
        <Text style={[styles.label, value === true && styles.chosenLabel]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {'Saw it\u00A0'}
        </Text>
      </AppPressable>
      <AppPressable
        style={[styles.half, largeText && styles.halfFill, value === false && styles.chosen]}
        onPress={() => press(false)}
        accessibilityRole="button"
        accessibilityLabel={`Missed it, ${name}`}
        accessibilityState={{ selected: value === false }}
      >
        <Text style={[styles.label, value === false && styles.chosenLabel]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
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
    overflow: 'hidden',
  },
  // An overlay, because a border would take 2 of the 44.
  edge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
  },
  half: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: t.radii.pill,
  },
  // Only when the pill has its own line: growing halves beside a name take the whole row and squeeze the name out.
  halfFill: {
    flexGrow: 1,
  },
  chosen: {
    backgroundColor: t.colors.bg.chosen,
  },
  // The trailing NBSP in each label absorbs Android's under-measured centered text.
  label: {
    ...typeStyle('label', 600),
    color: t.colors.text.secondary,
  },
  chosenLabel: {
    color: t.colors.text.chosen,
  },
}));
