import type { ReactNode, Ref } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import type { HostInstance, StyleProp, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { radii } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import AppPressable, { type AppPressableProps } from './AppPressable';

export interface CheckboxProps extends Omit<AppPressableProps, 'style' | 'children' | 'borderless'> {
  checked: boolean;
  /** Words beside the box. Leave them out only when the row draws its own, and then pass accessibilityLabel. */
  label?: ReactNode;
  description?: string;
  /** Red line round the box, for a form that names the mistake below. */
  invalid?: boolean;
  ref?: Ref<HostInstance>;
  style?: StyleProp<ViewStyle>;
}

// The one corner of 8 in the kit: 12 on a box of 24 is a disc, which means radio.
const BOX_CORNER = radii.sm;
// Also the line height of the label at 100 % text.
const BOX = 24;

/** Checkbox of a form: box of 24, and the whole row of at least 44 can be tapped. Radio has the same form. */
export default function Checkbox(props: CheckboxProps) {
  return <ChoiceRow {...props} role="checkbox" />;
}

/** The row that Checkbox and Radio share. A list that picks one thing uses a check at the end instead. */
export function ChoiceRow({
  role,
  checked,
  label,
  description,
  invalid,
  disabled,
  style,
  accessibilityState,
  ...rest
}: CheckboxProps & { role: 'checkbox' | 'radio' }) {
  const t = useTokens();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const ink = disabled ? t.colors.text.disabled : t.colors.text.onLightAccent;
  return (
    <AppPressable
      {...rest}
      disabled={disabled}
      style={[styles.row, style]}
      accessibilityRole={role}
      // TalkBack reads `checked`; VoiceOver reads `selected` for a radio.
      accessibilityState={{ ...accessibilityState, checked, disabled: !!disabled, ...(role === 'radio' ? { selected: checked } : null) }}
    >
      <View
        style={[
          styles.box,
          role === 'radio' ? styles.disc : { borderRadius: BOX_CORNER },
          label !== undefined && fontScale > 1 && { marginTop: (BOX * (fontScale - 1)) / 2 },
          invalid && styles.invalid,
          checked && styles.on,
          disabled && styles.off,
        ]}
      >
        {checked && role === 'radio' ? <View style={[styles.dot, { backgroundColor: ink }]} /> : null}
        {checked && role === 'checkbox' ? (
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M20 6 9 17l-5-5" />
          </Svg>
        ) : null}
      </View>
      {label !== undefined ? (
        <View style={styles.words}>
          <Text style={[styles.label, disabled && styles.wordsOff]}>{label}</Text>
          {description ? <Text style={[styles.description, disabled && styles.wordsOff]}>{description}</Text> : null}
        </View>
      ) : null}
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    // The box stands on the first line of the words, as on the web.
    alignItems: 'flex-start',
    minHeight: t.minTarget,
    paddingVertical: (t.minTarget - BOX) / 2,
  },
  box: {
    width: BOX,
    height: BOX,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.colors.border.input,
  },
  disc: {
    borderRadius: t.radii.pill,
  },
  invalid: {
    borderColor: t.colors.text.danger,
  },
  on: {
    borderColor: 'transparent',
    backgroundColor: t.colors.accent.aqua,
  },
  off: {
    borderColor: 'transparent',
    backgroundColor: t.colors.bg.disabled,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: t.radii.pill,
  },
  words: {
    flex: 1,
    marginLeft: t.spacing[3],
  },
  label: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  description: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  wordsOff: {
    color: t.colors.text.disabled,
  },
}));
