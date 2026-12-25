import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Keyboard, View, Text, TextInput, ScrollView, Platform, type HostInstance, type StyleProp, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors } from '@festie/shared/tokens';
import { useUIStore } from '@festie/shared/stores';
import { DEFAULT_STAGE_COLORS } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { inkOnFill } from '../../lib/inkOnFill';
import AppPressable from '../AppPressable';
import Button from '../Button';
import SheetShell from '../SheetShell';
import TextField from '../TextField';
import DialogTitle from './DialogTitle';
import {
  HEX_RE,
  isValidDate,
  isValidTime,
  isTbaFallback,
  filterOptions,
  pickerDateFromValue,
  valueFromPickerDate,
} from '../../lib/adminValidators';

// Re-export the pure validators (lifted to lib/adminValidators.ts so they can be
// unit-tested without RN) so existing importers of this module are unchanged.
export { HEX_RE, isValidDate, isValidTime };

/**
 * Form primitives for the admin edit surfaces. Every list to choose from is a sheet,
 * every field a token-styled <TextInput>. The one native piece is the DateField /
 * TimeField picker (Android dialog, iOS spinner), which uses the datetimepicker
 * module already in the binary, so the admin write surface stays OTA-able. Every field has the ground, line and corner
 * of TextField.
 */

// ---------------------------------------------------------------------------
// The signs of these fields, the X that clears one, and the search field.
// ---------------------------------------------------------------------------

function Sign({ name, size, color, style }: { name: keyof typeof Ionicons.glyphMap; size: number; color: string; style?: StyleProp<TextStyle> }) {
  return <Ionicons name={name} size={size} color={color} style={style} accessibilityElementsHidden importantForAccessibility="no" />;
}

/** A bare X with a full touch target. `label` says what it clears. */
export function ClearButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable onPress={onPress} disabled={disabled} style={styles.clearButton} borderless accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}>
      <Sign name="close" size={t.iconSize.md} color={disabled ? t.colors.text.disabled : t.colors.text.secondary} />
    </AppPressable>
  );
}

/** "Start time for Alpha" becomes "Clear the start time for Alpha". */
const clearLabel = (spoken: string) => `Clear the ${spoken.charAt(0).toLowerCase()}${spoken.slice(1)}`;

/** Search above a list: a magnifier, an X, and no visible label. */
export function SearchField({ label, placeholder, value, onChangeText }: { label: string; placeholder: string; value: string; onChangeText: (text: string) => void }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <TextField
      leading={<Sign name="search" size={t.iconSize.md} color={t.colors.text.secondary} />}
      // Always drawn inside the row: a field that changes its shape while someone types loses the focus.
      trailing={value ? <ClearButton label="Clear search" onPress={() => onChangeText('')} /> : <></>}
      rowStyle={styles.rowField}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      accessibilityLabel={label}
    />
  );
}

// ---------------------------------------------------------------------------
// FieldError — the one error line for every field. accessibilityLiveRegion is
// Android-only, so useAnnounceIos speaks the message to VoiceOver when it appears.
// ---------------------------------------------------------------------------

export function FieldError({ message }: { message: string }) {
  const t = useTokens();
  const styles = useStyles();
  useAnnounceIos(message);
  return (
    <View style={styles.errorRow}>
      <Sign name="alert-circle-outline" size={t.iconSize.sm} color={t.colors.text.danger} style={styles.errorSign} />
      <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {message}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// LabeledTextInput — a labeled, focus-aware text field with optional hint/error.
// ---------------------------------------------------------------------------

export interface LabeledTextInputProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string | null;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  keyboardType?: 'default' | 'numeric' | 'email-address' | 'url';
  maxLength?: number;
  editable?: boolean;
  multiline?: boolean;
  secureTextEntry?: boolean;
  accessibilityLabel?: string;
  onSubmitEditing?: () => void;
  /** Lets a screen scroll to this field and focus it, for example from an error list. */
  fieldRef?: Ref<HostInstance>;
  /** Drawn inside the field before the text, for example a search icon. */
  leading?: ReactNode;
}

export function LabeledTextInput({
  label,
  value,
  onChangeText,
  placeholder,
  hint,
  error,
  autoCapitalize = 'sentences',
  keyboardType = 'default',
  maxLength,
  editable = true,
  multiline = false,
  secureTextEntry,
  accessibilityLabel,
  onSubmitEditing,
  fieldRef,
  leading,
}: LabeledTextInputProps) {
  const styles = useStyles();

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextField
        inputRef={fieldRef as Ref<ComponentRef<typeof TextInput>>}
        style={styles.fieldInput}
        leading={leading}
        rowStyle={leading ? styles.fieldInput : undefined}
        invalid={!!error}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        keyboardType={keyboardType}
        maxLength={maxLength}
        editable={editable}
        multiline={multiline}
        reveal={secureTextEntry}
        {...(onSubmitEditing ? { returnKeyType: 'done' as const, onSubmitEditing } : {})}
        {...(secureTextEntry ? { textContentType: 'password' as const, autoComplete: 'current-password' as const } : {})}
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={error ?? undefined}
      />
      {error ? (
        <FieldError message={error} />
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// ModalSelect — tap to open a sheet with the options (stage / timezone etc).
// ---------------------------------------------------------------------------

export interface SelectOption {
  label: string;
  value: string;
}

export interface ModalSelectProps {
  label: string;
  value: string | null;
  options: SelectOption[];
  onSelect: (value: string) => void;
  placeholder?: string;
  hint?: string;
  editable?: boolean;
  /** Read-only: the select does not open, looks off and is announced as disabled. */
  disabled?: boolean;
  /** Spoken name of the button when several selects share one visible label. */
  accessibilityLabel?: string;
  /** Show a search box above the list that filters options by label. */
  searchable?: boolean;
  /** Lets a screen scroll to this select and move focus to it. */
  fieldRef?: Ref<HostInstance>;
  /** 'row' draws a settings-card row, with the value and a chevron at the end, in place of the form field. */
  variant?: 'field' | 'row';
}

export function ModalSelect({
  label,
  value,
  options,
  onSelect,
  placeholder = 'Select…',
  hint,
  editable: editableProp = true,
  disabled = false,
  accessibilityLabel,
  searchable = false,
  fieldRef,
  variant = 'field',
}: ModalSelectProps) {
  const isRow = variant === 'row';
  const editable = editableProp && !disabled;
  const t = useTokens();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const visibleOptions = searchable ? filterOptions(options, query) : options;

  const selected = options.find((o) => o.value === value) ?? null;

  return (
    <View ref={fieldRef} style={styles.field}>
      {isRow ? null : <Text style={styles.label}>{label}</Text>}
      <AppPressable
        style={[isRow ? styles.settingsRow : [styles.input, styles.selectRow], !editable && styles.inputDisabled]}
        onPress={() => {
          if (!editable) return;
          setQuery('');
          setOpen(true);
        }}
        activeOpacity={0.7}
        disabled={!editable}
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel ?? label}: ${selected?.label ?? placeholder}`}
        accessibilityState={{ expanded: open, disabled: !editable }}
      >
        {isRow ? <Text style={styles.settingsRowLabel}>{label}</Text> : null}
        <Text
          style={[isRow ? styles.settingsRowValue : selected ? styles.selectValue : styles.selectPlaceholder, !editable && styles.textDisabled]}
          numberOfLines={isRow ? undefined : 1}
        >
          {selected?.label ?? placeholder}
        </Text>
        <Sign name={isRow ? 'chevron-forward' : 'chevron-down'} size={t.iconSize.md} color={editable ? t.colors.text.secondary : t.colors.text.disabled} />
      </AppPressable>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}

      <SheetShell visible={open} onClose={() => setOpen(false)} backdropLabel="Close" keyboardAvoiding={searchable}>
        <DialogTitle text={label} />
        {searchable ? <SearchField label={`Search ${label}`} placeholder="Search" value={query} onChangeText={setQuery} /> : null}
        <ScrollView style={styles.sheetList} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {visibleOptions.length === 0 ? <Text style={styles.hint}>No matches</Text> : null}
          {visibleOptions.map((opt, i) => {
            const isActive = opt.value === value;
            return (
              <AppPressable
                key={opt.value}
                style={[styles.optionRow, i > 0 && styles.optionLine]}
                onPress={() => {
                  onSelect(opt.value);
                  setOpen(false);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={opt.label}
                accessibilityState={{ selected: isActive }}
              >
                <Text style={styles.optionLabel}>{opt.label}</Text>
                {isActive ? <Sign name="checkmark" size={t.iconSize.md} color={t.colors.accent.aqua} /> : null}
              </AppPressable>
            );
          })}
        </ScrollView>
      </SheetShell>
    </View>
  );
}

// ---------------------------------------------------------------------------
// HexColorField — text input for a #RRGGBB value + a tappable swatch grid drawn
// from the app's stage/brand palette. NO native color picker.
// ---------------------------------------------------------------------------

/**
 * The stage-color preset palette. The muted colours a new stage starts with come first, because
 * they are none of the signal colours, so a stage rail never reads as a state. The app's own token
 * hues follow for more variety. A free hex entry remains available for anything off-palette.
 */
const [stageBlue, stageIndigo, stageOlive, stagePlum] = DEFAULT_STAGE_COLORS;

export const STAGE_COLOR_PRESETS: readonly string[] = [
  stageBlue,
  stageIndigo,
  stageOlive,
  stagePlum,
  colors.accent.aqua,
  colors.accent.coral,
  colors.accent.amber,
  colors.accent.green,
  colors.stage.purpleAccessible,
  colors.accent.coralStrong,
  colors.status.warning,
  colors.status.verified,
  colors.text.danger,
  colors.spotify.brand,
  colors.text.primary,
  colors.stage.fallback,
];

/** Spoken names for STAGE_COLOR_PRESETS, in the same order. */
export const STAGE_COLOR_NAMES: readonly string[] = [
  'Blue',
  'Indigo',
  'Olive',
  'Plum',
  'Aqua',
  'Coral',
  'Amber',
  'Green',
  'Purple',
  'Deep red',
  'Orange',
  'Verified green',
  'Red',
  'Spotify green',
  'White',
  'Grey',
];

export const HEX_ERROR = `Use 6 hex digits, for example ${colors.accent.aqua}`;

export interface HexColorFieldProps {
  label: string;
  accessibilityLabel?: string;
  value: string;
  onChangeText: (text: string) => void;
  hint?: string;
  error?: string | null;
  editable?: boolean;
}

export function HexColorField({ label, accessibilityLabel, value, onChangeText, hint, error, editable = true }: HexColorFieldProps) {
  const t = useTokens();
  const styles = useStyles();

  const isValid = HEX_RE.test(value.trim());
  const previewColor = isValid ? value.trim() : t.colors.stage.fallback;
  const shownError = error ?? (value.trim() !== '' && !isValid ? HEX_ERROR : null);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.hexRow}>
        <View style={[styles.swatchPreview, { backgroundColor: previewColor }]} accessible accessibilityLabel="Selected color preview" />
        <TextField
          style={[styles.fieldInput, styles.hexInput]}
          invalid={!!shownError}
          value={value}
          onChangeText={onChangeText}
          placeholder="#00e8d0"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={7}
          editable={editable}
          accessibilityLabel={`${accessibilityLabel ?? label} hex value`}
          accessibilityHint={shownError ?? undefined}
        />
      </View>

      <View style={styles.swatchGrid}>
        {STAGE_COLOR_PRESETS.map((hex, i) => {
          const isActive = hex.toLowerCase() === value.trim().toLowerCase();
          return (
            <AppPressable
              key={hex}
              style={[styles.swatch, { backgroundColor: hex }, isActive && styles.swatchActive]}
              onPress={() => editable && onChangeText(hex)}
              disabled={!editable}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Use ${STAGE_COLOR_NAMES[i] ?? 'color'} ${hex}`}
              accessibilityState={{ selected: isActive, disabled: !editable }}
            >
              {isActive ? (
                <Sign name="checkmark" size={t.iconSize.sm} color={inkOnFill(hex, t.colors.text.onLightAccent, t.colors.text.onDark)} />
              ) : null}
            </AppPressable>
          );
        })}
      </View>

      {shownError ? (
        <FieldError message={shownError} />
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// DateField / TimeField — the whole field opens the picker of the system, and an X inside it
// clears the value. Android shows the system dialog (DateTimePickerAndroid). On iOS the field is a
// validated text input (YYYY-MM-DD, HH:MM) and the spinner opens below it. Both modules are already
// in the binary. Empty/"TBA" is a permitted fallback (returns '').
// ---------------------------------------------------------------------------

const DATE_ERROR = 'Use YYYY-MM-DD, or leave blank / “TBA”.';

export interface DateTimeFieldProps {
  label: string;
  /** Spoken name when several fields share one visible label (every set row has a Start). */
  accessibilityLabel?: string;
  value: string;
  onChangeText: (text: string) => void;
  hint?: string;
  editable?: boolean;
  /** Lets a screen scroll to this field and move focus to it. Android has no focusable input, so it takes the field View; iOS takes the text input. */
  fieldRef?: Ref<HostInstance>;
}

type PickerKind = 'date' | 'time';

function AndroidPickerField({
  kind,
  label,
  accessibilityLabel,
  value,
  onChangeText,
  hint,
  editable,
  error,
  fieldRef,
}: DateTimeFieldProps & { kind: PickerKind; error: string | null }) {
  const styles = useStyles();
  const isBlank = value.trim() === '';
  const noun = kind === 'date' ? 'date' : 'time';
  const spoken = accessibilityLabel ?? label;

  const open = () => {
    if (!editable) return;
    DateTimePickerAndroid.open({
      value: pickerDateFromValue(kind, value),
      mode: kind,
      is24Hour: true,
      onChange: (event, d) => {
        if (event.type === 'set' && d) onChangeText(valueFromPickerDate(kind, d));
      },
    });
  };

  return (
    <View ref={fieldRef} style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.input, styles.selectRow, styles.pickerField, !editable && styles.inputDisabled, error && styles.inputError]}>
        <AppPressable
          style={styles.pickerHit}
          onPress={open}
          activeOpacity={0.7}
          disabled={!editable}
          accessibilityRole="button"
          accessibilityLabel={`${spoken}, ${isBlank ? 'not set' : value}`}
          accessibilityHint={`Opens the ${noun} picker`}
          accessibilityState={{ disabled: !editable }}
        >
          <Text style={[isBlank ? styles.selectPlaceholder : styles.selectValue, !editable && styles.textDisabled]} numberOfLines={1}>
            {isBlank ? `Choose a ${noun}` : value}
          </Text>
        </AppPressable>
        {!isBlank && editable ? <ClearButton label={clearLabel(spoken)} onPress={() => onChangeText('')} /> : null}
      </View>
      {error ? <FieldError message={error} /> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

// iOS: a tap anywhere in the field opens the native spinner in place of the keyboard. The field stays a text input, so
// paste, a hardware keyboard and VoiceOver still reach the value. Web has no spinner, so typing is the way there.
function IosPickerField({
  kind,
  label,
  accessibilityLabel,
  value,
  onChangeText,
  hint,
  editable,
  error,
  fieldRef,
}: DateTimeFieldProps & { kind: PickerKind; error: string | null }) {
  const t = useTokens();
  const styles = useStyles();
  const [picking, setPicking] = useState(false);
  const pickerTheme = useUIStore((s) => s.theme) === 'daylight' ? 'light' : 'dark';
  const isDate = kind === 'date';
  const spoken = accessibilityLabel ?? label;
  const hasSpinner = Platform.OS === 'ios';

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextField
        inputRef={fieldRef as Ref<ComponentRef<typeof TextInput>>}
        // Always drawn inside the row: a field that changes its shape while someone types loses the focus.
        trailing={value.trim() !== '' && editable ? <ClearButton label={clearLabel(spoken)} onPress={() => onChangeText('')} /> : <></>}
        rowStyle={styles.rowField}
        invalid={!!error}
        value={value}
        onChangeText={onChangeText}
        placeholder={isDate ? 'YYYY-MM-DD' : 'HH:MM'}
        autoCapitalize="characters"
        autoCorrect={false}
        keyboardType="numbers-and-punctuation"
        maxLength={isDate ? 10 : 5}
        editable={editable}
        showSoftInputOnFocus={!hasSpinner}
        onFocus={() => setPicking(hasSpinner)}
        onBlur={() => setPicking(false)}
        accessibilityLabel={`${spoken}, ${isDate ? 'format year month day' : 'format hours minutes 24 hour'}`}
        accessibilityHint={error ?? (hasSpinner ? `Opens the ${kind} picker` : undefined)}
      />
      {picking && editable ? (
        <>
          <DateTimePicker
            style={{ alignSelf: 'center' }}
            value={pickerDateFromValue(kind, value)}
            mode={kind}
            display="spinner"
            is24Hour
            onChange={(_evt, d) => {
              if (d) onChangeText(valueFromPickerDate(kind, d));
            }}
            themeVariant={pickerTheme}
            textColor={t.colors.text.primary}
          />
          <Button label="Done" variant="utility" onPress={() => Keyboard.dismiss()} accessibilityLabel={`Done, ${spoken}`} />
        </>
      ) : null}
      {error ? <FieldError message={error} /> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function DateField({ label, accessibilityLabel, value, onChangeText, hint, editable = true, fieldRef }: DateTimeFieldProps) {
  const showError = !isTbaFallback(value) && !isValidDate(value);
  const Field = Platform.OS === 'android' ? AndroidPickerField : IosPickerField;
  return (
    <Field
      kind="date"
      label={label}
      accessibilityLabel={accessibilityLabel}
      value={value}
      onChangeText={onChangeText}
      hint={hint}
      editable={editable}
      fieldRef={fieldRef}
      error={showError ? DATE_ERROR : null}
    />
  );
}

export interface TimeFieldProps extends DateTimeFieldProps {
  /** A blank value is an error, and `errorText` replaces the admin wording ("or leave blank / TBA"). */
  required?: boolean;
  errorText?: string;
}

export function TimeField({
  label,
  accessibilityLabel,
  value,
  onChangeText,
  hint,
  editable = true,
  fieldRef,
  required = false,
  errorText = 'Use HH:MM (24h), or leave blank / “TBA”.',
}: TimeFieldProps) {
  const showError = required ? !isValidTime(value) : !isTbaFallback(value) && !isValidTime(value);
  const Field = Platform.OS === 'android' ? AndroidPickerField : IosPickerField;
  return (
    <Field
      kind="time"
      label={label}
      accessibilityLabel={accessibilityLabel}
      value={value}
      onChangeText={onChangeText}
      hint={hint}
      editable={editable}
      fieldRef={fieldRef}
      error={showError ? errorText : null}
    />
  );
}

const useStyles = makeStyles((t) => ({
  field: {
    gap: t.spacing[2],
  },
  label: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  input: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    backgroundColor: t.colors.bg.input,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 48,
  },
  fieldInput: { marginBottom: 0 },
  // A field with an X at its end: the X brings its own room.
  rowField: { marginBottom: 0, paddingRight: 0 },
  inputError: {
    borderColor: t.colors.text.danger,
  },
  // The same disabled look as TextField: a faint line and disabled ink, never a fade.
  inputDisabled: {
    borderColor: t.colors.border.light,
  },
  textDisabled: {
    color: t.colors.text.disabled,
  },
  hint: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
  },
  errorRow: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  // Centres the sign on the first line of the words.
  errorSign: { marginTop: 2 },
  error: {
    ...typeStyle('label', 400),
    color: t.colors.text.danger,
    flex: 1,
  },
  // ModalSelect ------------------------------------------------------------
  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
  },
  selectValue: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flex: 1,
  },
  selectPlaceholder: {
    ...typeStyle('body'),
    color: t.colors.text.placeholder,
    flex: 1,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingVertical: t.spacing[3],
    paddingRight: t.spacing[4],
    // Past the 24 pt icon column, so the label starts level with the titles of the rows around it.
    paddingLeft: t.spacing[4] + 24 + t.spacing[3],
    minHeight: 56,
  },
  settingsRowLabel: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flexGrow: 1,
    flexShrink: 1,
  },
  settingsRowValue: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    // Wraps at large text, so the label keeps room for its longest word.
    maxWidth: '45%',
    textAlign: 'right',
  },
  sheetList: {
    flexGrow: 0,
    flexShrink: 1,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 56,
  },
  optionLine: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.edge,
  },
  optionLabel: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
    flex: 1,
  },
  // Date and time ------------------------------------------------------------
  pickerField: {
    paddingHorizontal: 0,
    paddingVertical: 0,
    gap: 0,
  },
  pickerHit: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: t.spacing[4],
  },
  clearButton: {
    width: t.minTarget,
    height: t.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // HexColorField ----------------------------------------------------------
  hexRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  swatchPreview: {
    width: 40,
    height: 40,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.light,
  },
  hexInput: {
    flex: 1,
  },
  swatchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  swatch: {
    width: 44,
    height: 44,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchActive: {
    borderWidth: 2,
    borderColor: t.colors.text.primary,
  },
}));
