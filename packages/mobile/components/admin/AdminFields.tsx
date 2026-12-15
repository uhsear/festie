import { useState, type ComponentRef, type Ref } from 'react';
import { View, Text, TextInput, ScrollView, Platform, type HostInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors } from '@festie/shared/tokens';
import { useUIStore } from '@festie/shared/stores';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { inkOnFill } from '../../lib/inkOnFill';
import DialogShell from '../DialogShell';
import AppPressable from '../AppPressable';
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
 * Form primitives for the admin edit surfaces. Every picker is a core <Modal>,
 * every field a token-styled <TextInput>. The one native piece is the DateField /
 * TimeField picker (Android dialog, iOS spinner), which uses the datetimepicker
 * module already in the binary, so the admin write surface stays OTA-able. All inputs follow the focus affordance from the Account inline
 * sections (accent border + subtle aqua ring on focus).
 */

// ---------------------------------------------------------------------------
// FieldError — the one error line for every field. accessibilityLiveRegion is
// Android-only, so useAnnounceIos speaks the message to VoiceOver when it appears.
// ---------------------------------------------------------------------------

export function FieldError({ message }: { message: string }) {
  const styles = useStyles();
  useAnnounceIos(message);
  return (
    <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
      {message}
    </Text>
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
}: LabeledTextInputProps) {
  const t = useTokens();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={fieldRef as Ref<ComponentRef<typeof TextInput>>}
        style={[styles.input, multiline && styles.inputMultiline, focused && styles.inputFocused, error ? styles.inputError : null]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.colors.text.placeholder}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        keyboardType={keyboardType}
        maxLength={maxLength}
        editable={editable}
        multiline={multiline}
        secureTextEntry={secureTextEntry}
        {...(onSubmitEditing ? { returnKeyType: 'done' as const, onSubmitEditing } : {})}
        {...(secureTextEntry ? { textContentType: 'password' as const, autoComplete: 'current-password' as const } : {})}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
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
// ModalSelect — tap to open a RN <Modal> list of options (stage / timezone etc).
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
  /** Spoken name of the button when several selects share one visible label. */
  accessibilityLabel?: string;
  /** Show a search box above the list that filters options by label. */
  searchable?: boolean;
  /** Lets a screen scroll to this select and move focus to it. */
  fieldRef?: Ref<HostInstance>;
}

export function ModalSelect({
  label,
  value,
  options,
  onSelect,
  placeholder = 'Select…',
  hint,
  editable = true,
  accessibilityLabel,
  searchable = false,
  fieldRef,
}: ModalSelectProps) {
  const t = useTokens();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const visibleOptions = searchable ? filterOptions(options, query) : options;

  const selected = options.find((o) => o.value === value) ?? null;

  return (
    <View ref={fieldRef} style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <AppPressable
        style={[styles.input, styles.selectRow, !editable && styles.inputDisabled]}
        onPress={() => {
          if (!editable) return;
          setQuery('');
          setOpen(true);
        }}
        activeOpacity={0.7}
        disabled={!editable}
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel ?? label}: ${selected?.label ?? placeholder}`}
        accessibilityState={{ expanded: open }}
      >
        <Text style={selected ? styles.selectValue : styles.selectPlaceholder} numberOfLines={1}>
          {selected?.label ?? placeholder}
        </Text>
        <Ionicons name="chevron-down" size={t.iconSize.sm} color={t.colors.text.placeholder} />
      </AppPressable>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}

      <DialogShell visible={open} onClose={() => setOpen(false)} cardStyle={styles.sheet}>
        <Text style={styles.sheetTitle} accessibilityRole="header">
          {label}
        </Text>
        {searchable ? (
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder="Search"
            placeholderTextColor={t.colors.text.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={`Search ${label}`}
          />
        ) : null}
        <ScrollView style={styles.sheetList} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {visibleOptions.length === 0 ? <Text style={styles.hint}>No matches</Text> : null}
          {visibleOptions.map((opt) => {
            const isActive = opt.value === value;
            return (
              <AppPressable
                key={opt.value}
                style={styles.optionRow}
                onPress={() => {
                  onSelect(opt.value);
                  setOpen(false);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={opt.label}
                accessibilityState={{ selected: isActive }}
              >
                <Text style={[styles.optionLabel, isActive && styles.optionLabelActive]} numberOfLines={2}>
                  {opt.label}
                </Text>
                {isActive ? (
                  <Ionicons name="checkmark" size={t.iconSize.md} color={t.colors.accent.aqua} />
                ) : null}
              </AppPressable>
            );
          })}
        </ScrollView>
      </DialogShell>
    </View>
  );
}

// ---------------------------------------------------------------------------
// HexColorField — text input for a #RRGGBB value + a tappable swatch grid drawn
// from the app's stage/brand palette. NO native color picker.
// ---------------------------------------------------------------------------

/**
 * The stage-color preset palette. The web admin uses a free color input with no
 * fixed presets, so these presets are assembled from the app's own documented
 * token hues (brand aqua/coral, the priority + status functional colors, and
 * the accessible stage purple) plus a few evenly-spread spectrum stops so a
 * festival's stages can be told apart at a glance. A free hex entry remains
 * available via the TextInput for anything off-palette.
 */
export const STAGE_COLOR_PRESETS: readonly string[] = [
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
  const [focused, setFocused] = useState(false);

  const isValid = HEX_RE.test(value.trim());
  const previewColor = isValid ? value.trim() : t.colors.stage.fallback;
  const shownError = error ?? (value.trim() !== '' && !isValid ? HEX_ERROR : null);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.hexRow}>
        <View style={[styles.swatchPreview, { backgroundColor: previewColor }]} accessibilityLabel="Selected color preview" />
        <TextInput
          style={[styles.input, styles.hexInput, focused && styles.inputFocused, shownError && styles.inputError]}
          value={value}
          onChangeText={onChangeText}
          placeholder="#00e8d0"
          placeholderTextColor={t.colors.text.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={7}
          editable={editable}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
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
              accessibilityState={{ selected: isActive }}
            >
              {isActive ? (
                <Ionicons name="checkmark" size={t.iconSize.sm} color={inkOnFill(hex, t.colors.text.onLightAccent, t.colors.text.onDark)} />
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
// DateField / TimeField — validated text inputs (YYYY-MM-DD, HH:MM) on iOS and
// web, plus a Pick button on iOS that opens the spinner picker. Android opens the
// system picker (DateTimePickerAndroid). Both modules are already in the binary. Empty/"TBA" is a permitted fallback (returns '').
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
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.pickerRow}>
        <AppPressable
          style={[styles.input, styles.selectRow, styles.pickerBox, error && styles.inputError, !editable && styles.inputDisabled]}
          onPress={open}
          activeOpacity={0.7}
          disabled={!editable}
          accessibilityRole="button"
          accessibilityLabel={`${spoken}, ${isBlank ? 'not set' : value}`}
          accessibilityHint={`Opens the ${noun} picker`}
        >
          <Text style={isBlank ? styles.selectPlaceholder : styles.selectValue} numberOfLines={1}>
            {isBlank ? `Tap to pick a ${noun}` : value}
          </Text>
        </AppPressable>
        {!isBlank && editable ? (
          <AppPressable
            onPress={() => onChangeText('')}
            style={styles.clearButton}
            accessibilityRole="button"
            accessibilityLabel={`Clear ${spoken}`}
          >
            <Text style={styles.clearText}>Clear</Text>
          </AppPressable>
        ) : null}
      </View>
      {error ? <FieldError message={error} /> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

// iOS: the typed value stays (paste, hardware keyboard, VoiceOver) and a Pick button opens the native spinner.
function IosPickerField({
  kind,
  label,
  accessibilityLabel,
  value,
  onChangeText,
  hint,
  editable,
  error,
}: DateTimeFieldProps & { kind: PickerKind; error: string | null }) {
  const t = useTokens();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const [picking, setPicking] = useState(false);
  const pickerTheme = useUIStore((s) => s.theme) === 'daylight' ? 'light' : 'dark';
  const isDate = kind === 'date';
  const spoken = accessibilityLabel ?? label;

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.pickerRow}>
        <TextInput
          style={[styles.input, styles.pickerBox, focused && styles.inputFocused, error && styles.inputError]}
          value={value}
          onChangeText={onChangeText}
          placeholder={isDate ? 'YYYY-MM-DD' : 'HH:MM'}
          placeholderTextColor={t.colors.text.placeholder}
          autoCapitalize="characters"
          autoCorrect={false}
          keyboardType="numbers-and-punctuation"
          maxLength={isDate ? 10 : 5}
          editable={editable}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={`${spoken}, ${isDate ? 'format year month day' : 'format hours minutes 24 hour'}`}
          accessibilityHint={error ?? undefined}
        />
        {editable ? (
          <AppPressable
            onPress={() => setPicking((v) => !v)}
            style={styles.clearButton}
            accessibilityRole="button"
            accessibilityLabel={`${picking ? 'Close' : 'Pick'} ${isDate ? 'date' : 'time'} for ${spoken}`}
            accessibilityState={{ expanded: picking }}
          >
            <Text style={styles.clearText}>{picking ? 'Done' : 'Pick'}</Text>
          </AppPressable>
        ) : null}
      </View>
      {picking && editable ? (
        <DateTimePicker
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
      ) : null}
      {error ? <FieldError message={error} /> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function DateField({ label, accessibilityLabel, value, onChangeText, hint, editable = true }: DateTimeFieldProps) {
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
    color: t.colors.text.secondary,
  },
  input: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    backgroundColor: t.colors.bg.primary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    minHeight: 48,
  },
  inputMultiline: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  inputFocused: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  inputError: {
    borderColor: t.colors.accent.coral,
  },
  inputDisabled: {
    opacity: 0.5,
  },
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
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
  sheet: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '70%',
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.lg,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  sheetTitle: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
    paddingHorizontal: t.spacing[2],
    paddingBottom: t.spacing[2],
  },
  sheetList: {
    flexGrow: 0,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    minHeight: 48,
    borderRadius: t.radii.default,
  },
  optionLabel: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flex: 1,
  },
  optionLabelActive: {
    color: t.colors.accent.aqua,
  },
  // Android date/time picker ------------------------------------------------
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  pickerBox: {
    flex: 1,
  },
  clearButton: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[2],
  },
  clearText: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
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
    borderRadius: t.radii.sm,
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
