import { useState, type ReactNode, type Ref } from 'react';
import { Text, TextInput, View, type StyleProp, type TextInputInstance, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AUTH_COPY } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import AppPressable from './AppPressable';

const useStyles = makeStyles((t) => ({
  label: { ...typeStyle('label', 600), color: t.colors.text.primary, marginBottom: t.spacing[1] },
  input: {
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    ...typeStyle('body'),
    color: t.colors.text.primary,
    marginBottom: t.spacing[3],
  },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    marginBottom: t.spacing[3],
    paddingRight: t.spacing[2],
  },
  rowInput: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  leading: { paddingLeft: t.spacing[4], justifyContent: 'center' as const },
  rowInputLeading: { paddingLeft: t.spacing[1] },
  multiline: { minHeight: 96, textAlignVertical: 'top' as const },
  disabled: { borderColor: t.colors.border.light },
  disabledText: { color: t.colors.text.disabled },
  invalid: { borderColor: t.colors.text.danger },
  // iOS has no input ripple, so mark the focused field with an accent border and aqua ring.
  focused: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.ring.aqua },
  eyeButton: { padding: t.spacing[2], minWidth: 44, minHeight: 44, alignItems: 'center' as const, justifyContent: 'center' as const },
  error: { ...typeStyle('label'), color: t.colors.text.danger, marginTop: t.spacing[1], marginBottom: t.spacing[2] },
}));

interface Props extends Omit<TextInputProps, 'secureTextEntry' | 'style'> {
  /** Visible label. The input carries it as accessibilityLabel unless one is given. Omit it when the screen draws its own. */
  label?: string;
  /** Message shown under the field; it also turns the border red and becomes the hint. */
  error?: string;
  /** Red border without an error line, for screens that show the message elsewhere. */
  invalid?: boolean;
  /** Password field with a show/hide toggle. */
  reveal?: boolean;
  /** Controlled secure entry, for a parent that drives one reveal state for several fields. Ignored when `reveal` is set. */
  secure?: boolean;
  /** Rendered before the input inside the bordered row (e.g. an `@` prefix). */
  leading?: ReactNode;
  /** Rendered after the input inside the bordered row (e.g. a clear button). */
  trailing?: ReactNode;
  /** Layout override for the bordered row used by `reveal`, `leading` and `trailing` (e.g. `{ marginBottom: 0 }`). */
  rowStyle?: StyleProp<ViewStyle>;
  inputRef?: Ref<TextInputInstance>;
  toggleTestID?: string;
  /** Layout override for the input, applied after the field styles (e.g. `{ flex: 1, marginBottom: 0 }`). */
  style?: StyleProp<TextStyle>;
}

/** The shared mobile text field: optional label, input, focus and invalid states, error line, multiline, reveal toggle. */
export default function TextField({
  label,
  error,
  invalid,
  reveal,
  secure,
  leading,
  trailing,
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
  // Invalid last: the field is usually focused right after its error is set, and red must win.
  const inRow = !!(reveal || leading || trailing);
  const disabled = editable === false;
  const stateStyle = disabled ? [styles.disabled, isInvalid && styles.invalid] : [focused && styles.focused, isInvalid && styles.invalid];

  const input = (
    <TextInput
      ref={inputRef}
      placeholderTextColor={t.colors.text.placeholder}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint ?? error}
      {...rest}
      editable={editable}
      keyboardType={keyboardType}
      returnKeyType={returnKeyType ?? (numberPad ? 'done' : undefined)}
      multiline={multiline}
      style={inRow ? [styles.rowInput, !!leading && styles.rowInputLeading, disabled && styles.disabledText] : [styles.input, multiline && styles.multiline, disabled && styles.disabledText, ...stateStyle, style]}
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
          {reveal ? (
          <AppPressable
            testID={toggleTestID}
            onPress={() => setShowPw((v) => !v)}
            style={styles.eyeButton}
            borderless
            accessibilityRole="button"
            accessibilityLabel={showPw ? AUTH_COPY.hidePassword : AUTH_COPY.showPassword}
          >
            <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={t.iconSize.md} color={t.colors.text.secondary} />
          </AppPressable>
          ) : null}
        </View>
      ) : (
        input
      )}
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {error}
        </Text>
      ) : null}
    </>
  );
}
