import { useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  Text,
  useWindowDimensions,
  View,
  type HostInstance,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useUIStore } from '@festie/shared/stores';
import { AUTH_COPY, GUEST_LEGAL_COPY } from '@festie/shared/constants';
import AppPressable from './AppPressable';
import Button from './Button';
import Checkbox from './Checkbox';
import DisplayWords from './DisplayWords';
import Sign from './Sign';
import { FieldError } from './TextField';
import { openPage } from './GuestLegalFooter';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';

// Box of 24 and the gap of a Checkbox.
const WORDS_LEFT = 36;
// Line height of the terms sentence at 100 % text.
const TERMS_LINE = 21;

const useStyles = makeStyles((t) => ({
  label: { ...typeStyle('label', 600, { brandFace: true }), color: t.colors.text.primary, marginBottom: t.spacing[2] },
  hint: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary, marginBottom: t.spacing[3] },
  // The look of TextField with the arrow of a select.
  dobPressable: {
    minHeight: 48,
    backgroundColor: t.colors.bg.card,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: 11,
    marginBottom: t.spacing[2],
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
  },
  dobPressablePressed: { borderColor: t.colors.accent.aqua },
  dobPressableError: { borderColor: t.colors.text.danger },
  dobText: { ...typeStyle('body'), color: t.colors.text.primary },
  dobPlaceholder: { ...typeStyle('body'), color: t.colors.text.placeholder },
  tosRow: { flexDirection: 'row' as const, alignItems: 'flex-start' as const, marginTop: t.spacing[1] },
  // The box stands on the left edge of the fields. Its target reaches under the first letters, which toggle it too.
  tosCheckbox: { minWidth: t.minTarget, minHeight: t.minTarget },
  // The padding puts the first line on the middle of the box, as in Checkbox. At large text the box moves down with the line.
  tosText: { flex: 1, marginLeft: WORDS_LEFT - t.minTarget, paddingTop: (t.minTarget - TERMS_LINE) / 2, ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary },
  legalLinkText: { ...typeStyle('label', 400), color: t.colors.text.secondary, textDecorationLine: 'underline' as const },
  iosModalOverlay: { flex: 1, backgroundColor: t.colors.scrim, justifyContent: 'flex-end' as const },
  iosPickerCard: {
    backgroundColor: t.colors.bg.card,
    borderTopLeftRadius: t.radii.lg,
    borderTopRightRadius: t.radii.lg,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[4],
  },
  iosPickerLabel: { ...typeStyle('display-sm'), color: t.colors.text.primary },
  legalRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, columnGap: t.spacing[6], paddingLeft: WORDS_LEFT },
  legalLink: { minHeight: 44, justifyContent: 'center' as const },
  iosPickerDoneButton: { marginTop: t.spacing[3] },
}));

export type DobTermsHandle = {
  openDobPicker: () => void;
  /** Scrolls to the control and moves the screen reader there, for a validation error. */
  focus: (row: 'dob' | 'tos') => void;
};

type Props = {
  ref?: Ref<DobTermsHandle>;
  /** null = not yet chosen. The parent owns the value, validation and submit. */
  dob: Date | null;
  onDobChange: (d: Date) => void;
  dobError?: string;
  tosAccepted: boolean;
  onToggleTos: () => void;
  tosError?: string;
  /** The screen's ScrollView. These rows are its direct content, so their layout y is its scroll offset. */
  scrollRef: RefObject<ScrollViewInstance | null>;
};

/** Date-of-birth picker and Terms checkbox shared by register and complete-signup. */
export default function DobTermsFields({
  ref,
  dob,
  onDobChange,
  dobError,
  tosAccepted,
  onToggleTos,
  tosError,
  scrollRef,
}: Props) {
  const styles = useStyles();
  const t = useTokens();
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const dobRef = useRef<HostInstance>(null);
  const tosRef = useRef<HostInstance>(null);
  // Content-space y of the DOB and Terms rows, so an error can scroll its control into view.
  const rowY = useRef({ dob: 0, tos: 0 });
  const insets = useSafeAreaInsets();
  const pickerTheme = useUIStore((s) => s.theme) === 'daylight' ? 'light' : 'dark';
  const [showIosPicker, setShowIosPicker] = useState(false);

  const today = new Date();
  // Where the picker opens. Never saved unless the user moves it, so it cannot pass the 18+ check by itself.
  const pickerStart = new Date(today.getFullYear() - 25, today.getMonth(), today.getDate());
  const dobLabel = dob?.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) ?? null;

  // Closing (Done, the backdrop or back) saves nothing itself: the spinner's onChange saves a date
  // the user chose, so a tap that only dismisses the sheet cannot fill in a passing birth date.
  const closeIosPicker = () => setShowIosPicker(false);

  const openAndroidPicker = () =>
    DateTimePickerAndroid.open({
      value: dob ?? pickerStart,
      mode: 'date',
      maximumDate: today,
      // A dismissed dialog also reports a date; only a confirmed one counts.
      onChange: (evt, selected) => {
        if (evt.type === 'set' && selected) onDobChange(selected);
      },
    });

  // A Next key on the field above lands here, so drop the keyboard before the picker opens over it.
  const openDobPicker = () => {
    Keyboard.dismiss();
    if (Platform.OS === 'android') openAndroidPicker();
    else setShowIosPicker(true);
  };
  const focus = (row: 'dob' | 'tos') => {
    scrollRef.current?.scrollTo({ y: Math.max(0, rowY.current[row] - t.spacing[6]), animated: !reduceMotion });
    const node = findNodeHandle((row === 'dob' ? dobRef : tosRef).current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  };
  useImperativeHandle(ref, () => ({ openDobPicker, focus }));

  return (
    <>
      {/* DOB: Android opens the system date picker imperatively; iOS renders a spinner inside a
          bottom-sheet modal to avoid the inline-picker height collapse issue on Expo SDK 56. */}
      <Text style={styles.label} accessible={false} importantForAccessibility="no">
        {AUTH_COPY.dobLabel}
      </Text>
      <Pressable
        ref={dobRef}
        onLayout={(e) => {
          rowY.current.dob = e.nativeEvent.layout.y;
        }}
        onPress={openDobPicker}
        android_ripple={{ color: t.colors.overlay[4] }}
        style={({ pressed }) => [
          styles.dobPressable,
          pressed && styles.dobPressablePressed,
          dobError ? styles.dobPressableError : undefined,
        ]}
        accessibilityRole="button"
        accessibilityLabel={dobLabel ? AUTH_COPY.dobValueLabel(dobLabel) : AUTH_COPY.dobRequiredLabel}
        accessibilityHint={dobError ? `${dobError}. Opens a date picker.` : `Opens a date picker. ${AUTH_COPY.dobHint}.`}
      >
        <Text style={dobLabel ? styles.dobText : styles.dobPlaceholder}>{dobLabel ?? AUTH_COPY.dobLabel}</Text>
        <Sign name="chevron-down" size={t.iconSize.md} color={t.colors.text.secondary} />
      </Pressable>
      {dobError ? <FieldError>{dobError}</FieldError> : null}
      <Text style={styles.hint}>{AUTH_COPY.dobHint}</Text>

      <View
        style={styles.tosRow}
        onLayout={(e) => {
          rowY.current.tos = e.nativeEvent.layout.y;
        }}
      >
        <Checkbox
          ref={tosRef}
          checked={tosAccepted}
          invalid={!!tosError}
          onPress={onToggleTos}
          accessibilityLabel={AUTH_COPY.tosCheckboxLabel}
          accessibilityHint={
            tosError ?? 'Toggles acceptance. The Terms of Service and Privacy Policy links are available separately.'
          }
          style={[styles.tosCheckbox, fontScale > 1 && { marginTop: (TERMS_LINE * (fontScale - 1)) / 2 }]}
        />
        <Text style={styles.tosText} onPress={onToggleTos}>
          {AUTH_COPY.tosAgreePrefix} {AUTH_COPY.tosTerms} {AUTH_COPY.tosAnd} {AUTH_COPY.tosPrivacy}
        </Text>
      </View>
      <View style={styles.legalRow}>
        <AppPressable
          style={styles.legalLink}
          onPress={() => void openPage(GUEST_LEGAL_COPY.termsPath)}
          accessibilityRole="link"
          accessibilityLabel={AUTH_COPY.termsLinkLabel}
        >
          <Text style={styles.legalLinkText}>{AUTH_COPY.tosTerms}</Text>
        </AppPressable>
        <AppPressable
          style={styles.legalLink}
          onPress={() => void openPage(GUEST_LEGAL_COPY.privacyPath)}
          accessibilityRole="link"
          accessibilityLabel={AUTH_COPY.privacyLinkLabel}
        >
          <Text style={styles.legalLinkText}>{AUTH_COPY.tosPrivacy}</Text>
        </AppPressable>
      </View>
      {tosError ? <FieldError>{tosError}</FieldError> : null}

      {Platform.OS === 'ios' && (
        <Modal visible={showIosPicker} transparent animationType="slide" onRequestClose={closeIosPicker}>
          {/* accessible={false}: an accessible Pressable would group Done and the spinner into one VoiceOver element. */}
          <Pressable style={styles.iosModalOverlay} onPress={closeIosPicker} accessible={false}>
            <Pressable
              accessible={false}
              accessibilityViewIsModal
              style={[styles.iosPickerCard, { paddingBottom: t.spacing[6] + insets.bottom }]}
              // Prevent overlay tap-through closing when tapping the card itself.
              onPress={(e) => e.stopPropagation()}
            >
              <Text style={styles.iosPickerLabel} accessibilityRole="header">
                <DisplayWords text={AUTH_COPY.dobLabel} fontSize={t.typeRoles['display-sm'].size} />
              </Text>
              <DateTimePicker
                style={{ alignSelf: 'center' }}
                value={dob ?? pickerStart}
                mode="date"
                display="spinner"
                maximumDate={today}
                onChange={(_evt, selected) => {
                  if (selected) onDobChange(selected);
                }}
                themeVariant={pickerTheme}
                textColor={t.colors.text.primary}
              />
              {/* Done stays off until the spinner moves: the opening date is a hint, not a choice. */}
              <Button
                label={dob ? AUTH_COPY.done : AUTH_COPY.pickDate}
                size="lg"
                style={styles.iosPickerDoneButton}
                onPress={closeIosPicker}
                disabled={!dob}
              />
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </>
  );
}
