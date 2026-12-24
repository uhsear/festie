import { useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  Text,
  View,
  type HostInstance,
  type ScrollViewInstance,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useUIStore } from '@festie/shared/stores';
import { AUTH_COPY, GUEST_LEGAL_COPY } from '@festie/shared/constants';
import AppPressable from './AppPressable';
import { openPage } from './GuestLegalFooter';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';

const useStyles = makeStyles((t) => ({
  label: { ...typeStyle('label', 600), color: t.colors.text.primary, marginBottom: t.spacing[1] },
  fieldError: { ...typeStyle('caption'), color: t.colors.text.danger, marginTop: -t.spacing[2], marginBottom: t.spacing[2] },
  hint: { ...typeStyle('caption'), color: t.colors.text.muted, marginTop: -t.spacing[1], marginBottom: t.spacing[3] },
  dobPressable: {
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    marginBottom: t.spacing[3],
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
  },
  dobPressablePressed: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.ring.aqua },
  dobPressableError: { borderColor: t.colors.text.danger },
  dobText: { ...typeStyle('body'), color: t.colors.text.primary },
  dobPlaceholder: { ...typeStyle('body'), color: t.colors.text.placeholder },
  tosRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: t.spacing[2], marginTop: t.spacing[1] },
  tosCheckbox: {
    minWidth: t.minTarget,
    minHeight: t.minTarget,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  tosText: { flex: 1, ...typeStyle('label'), color: t.colors.text.secondary },
  linkTextAccent: { ...typeStyle('label', 600), color: t.colors.accent.aqua },
  tosError: { marginTop: t.spacing[2] },
  iosModalOverlay: { flex: 1, backgroundColor: t.colors.scrim, justifyContent: 'flex-end' as const },
  iosPickerCard: {
    backgroundColor: t.colors.bg.input,
    borderTopLeftRadius: t.radii.default,
    borderTopRightRadius: t.radii.default,
  },
  iosPickerHeader: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'center' as const,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[4],
    paddingBottom: t.spacing[2],
  },
  iosPickerLabel: { ...typeStyle('label', 600), color: t.colors.text.primary },
  iosPickerDone: { ...typeStyle('label', 600), color: t.colors.accent.aqua },
  iosPickerDonePending: { color: t.colors.text.muted },
  legalRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, columnGap: t.spacing[6], paddingLeft: t.spacing[2] },
  legalLink: { minHeight: 44, justifyContent: 'center' as const },
  iosPickerDoneButton: { minHeight: 44, minWidth: 44, alignItems: 'flex-end' as const, justifyContent: 'center' as const },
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
        <Ionicons name="calendar-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
      </Pressable>
      {dobError ? (
        <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {dobError}
        </Text>
      ) : null}
      <Text style={styles.hint}>{AUTH_COPY.dobHint}</Text>

      <View
        style={styles.tosRow}
        onLayout={(e) => {
          rowY.current.tos = e.nativeEvent.layout.y;
        }}
      >
        <Pressable
          ref={tosRef}
          onPress={onToggleTos}
          android_ripple={{ color: t.colors.overlay[4], borderless: true }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: tosAccepted }}
          accessibilityLabel={AUTH_COPY.tosCheckboxLabel}
          accessibilityHint={
            tosError ?? 'Toggles acceptance. The Terms of Service and Privacy Policy links are available separately.'
          }
          style={styles.tosCheckbox}
        >
          <Ionicons
            name={tosAccepted ? 'checkbox' : 'square-outline'}
            size={t.iconSize.md}
            color={tosAccepted ? t.colors.accent.aqua : t.colors.text.secondary}
          />
        </Pressable>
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
          <Text style={styles.linkTextAccent}>{AUTH_COPY.tosTerms}</Text>
        </AppPressable>
        <AppPressable
          style={styles.legalLink}
          onPress={() => void openPage(GUEST_LEGAL_COPY.privacyPath)}
          accessibilityRole="link"
          accessibilityLabel={AUTH_COPY.privacyLinkLabel}
        >
          <Text style={styles.linkTextAccent}>{AUTH_COPY.tosPrivacy}</Text>
        </AppPressable>
      </View>
      {tosError ? (
        <Text style={[styles.fieldError, styles.tosError]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {tosError}
        </Text>
      ) : null}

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
              <View style={styles.iosPickerHeader}>
                <Text style={styles.iosPickerLabel} accessibilityRole="header">{AUTH_COPY.dobLabel}</Text>
                {/* Done stays off until the spinner moves: the opening date is a hint, not a choice. */}
                <AppPressable
                  style={styles.iosPickerDoneButton}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={closeIosPicker}
                  disabled={!dob}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !dob }}
                >
                  <Text style={[styles.iosPickerDone, !dob && styles.iosPickerDonePending]}>
                    {dob ? AUTH_COPY.done : AUTH_COPY.pickDate}
                  </Text>
                </AppPressable>
              </View>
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
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </>
  );
}
