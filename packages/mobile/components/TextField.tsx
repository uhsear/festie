import { useState, type ReactNode, type Ref } from 'react';
import { StyleSheet, Text, TextInput, View, type StyleProp, type TextInputInstance, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AUTH_COPY } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import AppPressable from './AppPressable';

const useStyles = makeStyles((t) => ({
  label: { ...typeStyle('label', 600, { brandFace: true }), color: t.colors.text.primary, marginBottom: t.spacing[2] },
  input: {
    minHeight: 48,
    backgroundColor: t.colors.bg.card,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: 11,
    ...typeStyle('body'),
    // iOS puts the extra height of a line over the letters, so at large text one line sat low in its box.
    lineHeight: undefined,
    color: t.colors.text.primary,
    marginBottom: t.spacing[3],
  },
  // Border and padding are 2px together, so a 44px button stands 2px from the edge and nothing moves on focus.
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    minHeight: 48,
    backgroundColor: t.colors.bg.card,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    marginBottom: t.spacing[3],
    padding: 1,
  },
  rowInput: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: t.spacing[4] - 2,
    paddingVertical: t.spacing[2],
    ...typeStyle('body'),
    lineHeight: undefined,
    color: t.colors.text.primary,
  },
  leading: { paddingLeft: t.spacing[4] - 2, justifyContent: 'center' as const },
  rowInputLeading: { paddingLeft: t.spacing[2] },
  multiline: { minHeight: 96, lineHeight: typeStyle('body').lineHeight, textAlignVertical: 'top' as const },
  disabled: { borderColor: 'transparent', backgroundColor: t.colors.bg.disabled },
  disabledText: { color: t.colors.text.disabled },
  invalid: { borderColor: t.colors.text.danger },
  // One line of 2px in the place of the border. The padding gives the pixel back (rowFocused, focusPadding).
  focused: { borderColor: t.colors.accent.aqua, borderWidth: 2 },
  rowFocused: { padding: 0 },
  // The words under a field stand 8px below it.
  aboveWords: { marginBottom: t.spacing[2] },
  endButton: { width: 44, height: 44, alignItems: 'center' as const, justifyContent: 'center' as const },
  errorRow: { flexDirection: 'row' as const, marginBottom: t.spacing[3] },
  errorSign: { marginRight: 6, marginTop: 2 },
  error: { ...typeStyle('label'), color: t.colors.text.danger, flex: 1 },
  help: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary, marginBottom: t.spacing[3] },
}));

type FieldSignName = 'search' | 'close' | 'eye-outline' | 'eye-off-outline' | 'alert-circle-outline';

/** Every sign of a field, so the change to the Festie signs is one line. */
function fieldSign(name: FieldSignName, size: number, color: string) {
  return <Ionicons name={name} size={size} color={color} />;
}

/** The mistake line under a field: round sign and words. The control above also carries the words as its hint. */
export function FieldError({ children }: { children: string }) {
  const styles = useStyles();
  const t = useTokens();
  return (
    <View style={styles.errorRow}>
      <View style={styles.errorSign} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {fieldSign('alert-circle-outline', t.iconSize.sm, t.colors.text.danger)}
      </View>
      <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
        {children}
      </Text>
    </View>
  );
}

/** The side and top padding of a field that has the 2px focus line, one pixel less than its own. */
function focusPadding(style: StyleProp<TextStyle>) {
  const { paddingHorizontal, paddingVertical } = StyleSheet.flatten(style) ?? {};
  return { paddingHorizontal: Number(paddingHorizontal) - 1, paddingVertical: Number(paddingVertical) - 1 };
}

interface Props extends Omit<TextInputProps, 'secureTextEntry' | 'style'> {
  /** Visible label. The input carries it as accessibilityLabel unless one is given. Omit it when the screen draws its own. */
  label?: string;
  /** Message shown under the field; it also turns the border red and becomes the hint. */
  error?: string;
  /** Words under the field while there is no error. The input carries them as its hint. */
  help?: string;
  /** Search field: magnifier in front, and an X that clears it while there is text. */
  search?: boolean;
  /** Red border without an error line, for screens that show the message elsewhere. */
  invalid?: boolean;
  /** Password field with a show/hide toggle. */
  reveal?: boolean;
  /** Controlled secure entry, for a parent that drives one reveal state for several fields. Ignored when `reveal` is set. */
  secure?: boolean;
  /** Rendered before the input inside the bordered row (e.g. an `@` prefix). */
  leading?: ReactNode;
  /** Rendered after the input inside the bordered row (e.g. a quiet button, 44 high at most). */
  trailing?: ReactNode;
  /** Layout override for the bordered row used by `reveal`, `leading` and `trailing` (e.g. `{ marginBottom: 0 }`). */
  rowStyle?: StyleProp<ViewStyle>;
  inputRef?: Ref<TextInputInstance>;
  toggleTestID?: string;
  /** Layout override for the input, applied after the field styles (e.g. `{ flex: 1, marginBottom: 0 }`). */
  style?: StyleProp<TextStyle>;
}

/** The one text field: 48 high, optional label, help, error line, search, multiline, reveal toggle and an end button. */
export default function TextField({
  label,
  error,
  help,
  search,
  invalid,
  reveal,
  secure,
  leading: ownLeading,
  trailing: ownTrailing,
  rowStyle,
  inputRef,
  toggleTestID,
  style,
  multiline,
  onFocus,
  onBlur,
  accessibilityLabel,
  accessibilityHint,
  editable,
  keyboardType,
  returnKeyType,
  ...rest
}: Props) {
  // The iOS number pads have no return key; React Native draws a bar above them only when one is named.
  const numberPad = keyboardType === 'number-pad' || keyboardType === 'decimal-pad';
  const styles = useStyles();
  const t = useTokens();
  const [focused, setFocused] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const isInvalid = invalid || !!error;
  const endButton = (name: string, onPress: () => void, icon: ReactNode, testID?: string) => (
    <AppPressable testID={testID} onPress={onPress} style={styles.endButton} borderless accessibilityRole="button" accessibilityLabel={name}>
      {icon}
    </AppPressable>
  );
  const sign = (name: FieldSignName) => fieldSign(name, t.iconSize.md, t.colors.text.secondary);
  const leading = ownLeading ?? (search ? sign('search') : null);
  const trailing =
    ownTrailing ?? (search && rest.value ? endButton('Clear search', () => rest.onChangeText?.(''), sign('close')) : null);
  const inRow = !!(reveal || leading || trailing);
  const disabled = editable === false;
  const inUse = focused && !disabled;
  // Invalid last: the field is usually focused right after its error is set, and red must win.
  const stateStyle = [
    ...(disabled ? [styles.disabled, isInvalid && styles.invalid] : [focused && styles.focused, isInvalid && styles.invalid]),
    inUse && inRow && styles.rowFocused,
    !!(error || help) && styles.aboveWords,
  ];
  const lookStyle = [styles.input, multiline && styles.multiline, disabled && styles.disabledText, style];

  const input = (
    <TextInput
      ref={inputRef}
      placeholderTextColor={t.colors.text.placeholder}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint ?? error ?? help}
      {...rest}
      editable={editable}
      keyboardType={keyboardType}
      returnKeyType={returnKeyType ?? (numberPad ? 'done' : undefined)}
      multiline={multiline}
      style={inRow ? [styles.rowInput, !!leading && styles.rowInputLeading, disabled && styles.disabledText] : [...lookStyle, ...stateStyle, inUse && focusPadding(lookStyle)]}
      secureTextEntry={reveal ? !showPw : secure}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
    />
  );

  return (
    <>
      {/* Visible only: the input carries the same accessibilityLabel, so a screen reader sees one field. */}
      {label ? (
        <Text style={styles.label} accessible={false} importantForAccessibility="no">
          {label}
        </Text>
      ) : null}
      {inRow ? (
        <View style={[styles.row, ...stateStyle, rowStyle]}>
          {leading ? <View style={styles.leading}>{leading}</View> : null}
          {input}
          {trailing}
          {reveal
            ? endButton(
                showPw ? AUTH_COPY.hidePassword : AUTH_COPY.showPassword,
                () => setShowPw((v) => !v),
                sign(showPw ? 'eye-off-outline' : 'eye-outline'),
                toggleTestID,
              )
            : null}
        </View>
      ) : (
        input
      )}
      {error ? (
        <FieldError>{error}</FieldError>
      ) : help ? (
        // Visible only, like the label: the input speaks it as its hint, unless the caller gave another one.
        <Text style={styles.help} accessible={!!accessibilityHint} importantForAccessibility={accessibilityHint ? 'auto' : 'no'}>
          {help}
        </Text>
      ) : null}
    </>
  );
}
