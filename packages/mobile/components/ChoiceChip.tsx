import type { ReactElement } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import PressableScale from './PressableScale';

interface ChoiceChipProps {
  /** `one` is a radio: give its row the role "radiogroup". `many` is a button that stays on. `link` shows where you are. */
  kind: 'one' | 'many' | 'link';
  label: string;
  chosen: boolean;
  /** Gets the new state. A radio or link that is already chosen reports nothing, unless it is `clearable`. */
  onChange: (chosen: boolean) => void;
  /** A second tap on the chosen radio takes the answer back. */
  clearable?: boolean;
  /** A stage colour, drawn as a short bar before the words. */
  rail?: string;
  /** Any other colour, drawn as a 16 pt patch before the words. */
  patch?: string;
  /** Draws a sign before the words: `(size, color) => <Sign size={size} color={color} />`. */
  sign?: (size: number, color: string) => ReactElement;
  /** A small second line. */
  second?: string;
  disabled?: boolean;
  /** Spoken in place of `label` and `second`. Start it with `label`, so Voice Control still matches. */
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

const SIGN = 16;

/** One loose choice, the twin of the web ChoiceChip. Choices that share one track are a SegmentedControl. */
export default function ChoiceChip({
  kind,
  label,
  chosen,
  onChange,
  clearable = false,
  rail,
  patch,
  sign,
  second,
  disabled = false,
  accessibilityLabel,
  testID,
  style,
}: ChoiceChipProps) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const { width } = useWindowDimensions();
  const ink = disabled ? t.colors.text.disabled : chosen ? t.colors.text.chosen : t.colors.text.primary;
  return (
    <PressableScale
      testID={testID}
      style={[styles.chip, { paddingHorizontal: width < 360 ? 12 : 14 }, style]}
      disabled={disabled}
      onPress={() => {
        if (chosen && kind !== 'many' && !clearable) return;
        haptics.select();
        onChange(!chosen);
      }}
      accessibilityRole={kind === 'one' ? 'radio' : kind === 'link' ? 'link' : 'button'}
      accessibilityState={kind === 'one' ? { checked: chosen, disabled } : { selected: chosen, disabled }}
      accessibilityLabel={accessibilityLabel ?? (second ? `${label}, ${second}` : label)}
    >
      {/* A sibling, not the parent of the words: Android clips a Text inside a rounded, bordered View. */}
      <View style={[styles.pill, chosen && styles.pillChosen, disabled && [styles.pillDisabled, chosen && styles.pillChosenDisabled]]} pointerEvents="none" />
      {kind === 'many' && chosen ? (
        <Svg width={SIGN} height={SIGN} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M4.5 12.5L9.5 17.5L19.5 7" />
        </Svg>
      ) : null}
      {rail ? <View style={[styles.rail, { backgroundColor: rail }]} /> : null}
      {patch ? <View style={[styles.patch, { backgroundColor: patch }]} /> : null}
      {sign?.(SIGN, ink)}
      <View style={styles.words}>
        {/* The NBSP takes the room that Android measures too short for a centred line. */}
        <Text style={[styles.label, { color: ink }]} maxFontSizeMultiplier={MAX_FONT_SCALE} textBreakStrategy="simple">
          {label + '\u00A0'}
        </Text>
        {second ? (
          <Text style={[styles.second, { color: ink }]} maxFontSizeMultiplier={MAX_FONT_SCALE} textBreakStrategy="simple">
            {second + '\u00A0'}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

const useStyles = makeStyles((t) => ({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[2],
    minHeight: 44,
    maxWidth: '100%',
    paddingVertical: t.spacing[1],
    // Shapes the Android press ripple like the pill.
    borderRadius: t.radii.pill,
  },
  pill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
  },
  pillChosen: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.bg.chosen },
  pillDisabled: { borderColor: 'transparent', backgroundColor: t.colors.bg.disabled },
  // Switched off, the line is what still tells the chosen one from the rest.
  pillChosenDisabled: { borderColor: t.colors.text.disabled },
  rail: { width: 4, height: 16, borderRadius: t.radii.pill },
  patch: { width: 16, height: 16, borderRadius: t.radii.pill, borderWidth: 1, borderColor: t.colors.border.edge },
  words: { flexShrink: 1, alignItems: 'center' },
  label: { ...typeStyle('label', 600), textAlign: 'center' },
  second: { ...typeStyle('caption', 500), textAlign: 'center' },
}));
