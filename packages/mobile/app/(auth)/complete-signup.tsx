import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type HostInstance,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { isApiClientError, mapErrorToUserMessage } from '@festie/shared/services';
import { REGISTER_COPY, isAtLeast18, registerErrorField, usernameError } from '@festie/shared/utils';
import { AUTH_COPY, GUEST_LEGAL_COPY, PROVIDER_COPY } from '@festie/shared/constants';
import type { ProviderSignupPayload } from '@festie/shared/types';
import AppPressable from '../../components/AppPressable';
import AuthField from '../../components/AuthField';
import Button from '../../components/Button';
import BrandMark from '../../components/BrandMark';
import BrandWordmark from '../../components/BrandWordmark';
import InviteCard from '../../components/InviteCard';
import GuestLegalFooter, { openPage } from '../../components/GuestLegalFooter';
import { takePendingSignup } from '../../components/ProviderButtons';
import { getPendingInvite } from '../../lib/pendingInvite';
import { setReturnTo } from '../../lib/returnTo';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useAnnounceIos } from '../../hooks/useAnnounce';

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary },
  inner: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: t.spacing[6] },
  title: { ...typeStyle('title'), color: t.colors.text.primary, textAlign: 'center', marginBottom: t.spacing[1] },
  body: { ...typeStyle('body'), color: t.colors.text.secondary, textAlign: 'center', marginBottom: t.spacing[6] },
  error: { ...typeStyle('label'), color: t.colors.text.danger, textAlign: 'center', marginBottom: t.spacing[4] },
  label: { ...typeStyle('label', 600), color: t.colors.text.primary, marginBottom: t.spacing[1] },
  fieldError: { ...typeStyle('caption'), color: t.colors.text.danger, marginTop: -t.spacing[2], marginBottom: t.spacing[2] },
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
  inputReadOnly: { backgroundColor: t.colors.bg.secondary, color: t.colors.text.muted },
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
    minWidth: Platform.OS === 'android' ? 48 : 44,
    minHeight: Platform.OS === 'android' ? 48 : 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  tosText: { flex: 1, ...typeStyle('label'), color: t.colors.text.secondary },
  linkTextAccent: { ...typeStyle('label', 600), color: t.colors.accent.aqua },
  tosError: { marginTop: t.spacing[2] },
  formError: { marginTop: t.spacing[4], marginBottom: 0 },
  button: { marginTop: t.spacing[4] },
  iosModalOverlay: { flex: 1, backgroundColor: t.colors.shade[9], justifyContent: 'flex-end' as const },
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
  cancelButton: { marginTop: t.spacing[3], alignItems: 'center' as const, justifyContent: 'center' as const, minHeight: 44 },
}));

type Errors = { username?: string; dateOfBirth?: string; tosAccepted?: string };

const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function CompleteSignupScreen() {
  const styles = useStyles();
  const t = useTokens();
  const pickerTheme = useUIStore((s) => s.theme) === 'daylight' ? 'light' : 'dark';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { k } = useLocalSearchParams<{ k?: string }>();
  const completeProviderSignup = useAuthStore((s) => s.completeProviderSignup);
  // takePendingSignup deletes the entry, so keep the first read in state across re-renders.
  const [payload] = useState<ProviderSignupPayload | undefined>(() => takePendingSignup(k));
  const [username, setUsername] = useState(payload?.suggestedUsername ?? '');
  const [dob, setDob] = useState<Date | null>(null);
  const [tosAccepted, setTosAccepted] = useState(false);
  const [showIosPicker, setShowIosPicker] = useState(false);
  // A provider-suggested username that breaks the rules is reported on arrival, not after Finish.
  const [errors, setErrors] = useState<Errors>(() => {
    const rule = payload?.suggestedUsername ? usernameError(payload.suggestedUsername) : null;
    return rule ? { username: rule } : {};
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Changes on every submit so VoiceOver repeats a message that did not change.
  const [attempt, setAttempt] = useState(0);
  const usernameRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reduceMotion = useReduceMotion();
  const dobRef = useRef<HostInstance>(null);
  const tosRef = useRef<HostInstance>(null);
  // Content-space y of the DOB and Terms rows, so an error can scroll its control into view.
  const rowY = useRef({ dob: 0, tos: 0 });
  // Read once: the invite that led here shows on the screen that completes the join.
  const [inviteCode] = useState(getPendingInvite);

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about the first error directly.
  useAnnounceIos(formError ?? errors.username ?? errors.dateOfBirth ?? errors.tosAccepted, attempt);

  const backToLogin = (message: string) => {
    router.replace('/(auth)/login');
    useUIStore.getState().showToast(message, { kind: 'error' });
  };

  // The payload lives in memory only; after an app restart there is nothing to finish.
  useEffect(() => {
    if (!payload) backToLogin(PROVIDER_COPY.signupExpired);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount; backToLogin only calls router and Alert
  }, []);
  if (!payload) return null;

  const today = new Date();
  // Where the picker opens. Never saved unless the user moves it, so it cannot pass the 18+ check by itself.
  const pickerStart = new Date(today.getFullYear() - 25, today.getMonth(), today.getDate());
  const dobLabel = dob?.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) ?? null;

  const pickDob = (d: Date) => {
    setDob(d);
    setErrors((e) => ({ ...e, dateOfBirth: undefined }));
  };

  // Closing (Done, the backdrop or back) saves nothing itself: the spinner's onChange saves a date
  // the user chose, so a tap that only dismisses the sheet cannot fill in a passing birth date.
  const closeIosPicker = () => setShowIosPicker(false);

  const toggleTos = () => {
    setTosAccepted((v) => !v);
    setErrors((e) => ({ ...e, tosAccepted: undefined }));
  };

  const openDobPicker = () => {
    Keyboard.dismiss();
    if (Platform.OS === 'android') openAndroidPicker();
    else setShowIosPicker(true);
  };

  // DOB and the Terms checkbox are not text inputs: scroll to them and move the screen reader there.
  const focusControl = (field: 'dob' | 'tos') => {
    scrollRef.current?.scrollTo({ y: Math.max(0, rowY.current[field] - t.spacing[6]), animated: !reduceMotion });
    const node = findNodeHandle((field === 'dob' ? dobRef : tosRef).current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  };

  const openAndroidPicker = () =>
    DateTimePickerAndroid.open({
      value: dob ?? pickerStart,
      mode: 'date',
      maximumDate: today,
      // A dismissed dialog also reports a date; only a confirmed one counts.
      onChange: (evt, selected) => {
        if (evt.type === 'set' && selected) pickDob(selected);
      },
    });

  const submit = async () => {
    if (busy) return;
    setAttempt((n) => n + 1);
    const found: Errors = {};
    const name = username.trim();
    const nameRule = name ? usernameError(name) : REGISTER_COPY.usernameRequired;
    if (nameRule) found.username = nameRule;
    if (!dob) found.dateOfBirth = REGISTER_COPY.dobRequired;
    else if (!isAtLeast18(toIso(dob))) found.dateOfBirth = REGISTER_COPY.under18;
    if (!tosAccepted) found.tosAccepted = REGISTER_COPY.tosRequired;
    setErrors(found);
    if (!dob || Object.keys(found).length > 0) {
      if (found.username) usernameRef.current?.focus();
      else focusControl(found.dateOfBirth ? 'dob' : 'tos');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const { emailVerificationSent } = await completeProviderSignup({
        signupToken: payload.signupToken,
        username: name,
        dateOfBirth: toIso(dob),
        tosAccepted: true,
      });
      const sent = emailVerificationSent && payload.email;
      useUIStore.getState().showToast(
        sent ? `${AUTH_COPY.accountCreated}. ${AUTH_COPY.checkEmailToConfirm(payload.email!)}` : AUTH_COPY.accountCreated,
        { kind: 'success', durationMs: sent ? 6000 : undefined },
      );
      // A guest who arrived through an invite link finishes that join first.
      const invite = getPendingInvite();
      if (invite) {
        setReturnTo(null);
        router.replace(`/join/${invite}`);
      }
    } catch (err) {
      if (isApiClientError(err) && err.code === 'SIGNUP_EXPIRED') {
        backToLogin(PROVIDER_COPY.signupExpired);
        return;
      }
      const msg = mapErrorToUserMessage(err, AUTH_COPY.createFailed);
      if (registerErrorField(msg) === 'username') {
        setErrors((e) => ({ ...e, username: msg }));
        usernameRef.current?.focus();
      }
      else setFormError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.inner,
          { paddingTop: insets.top + t.spacing[6], paddingBottom: insets.bottom + t.spacing[6] },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <BrandMark />
        <BrandWordmark />
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
          {PROVIDER_COPY.finishTitle}
        </Text>
        <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {PROVIDER_COPY.finishBody}
        </Text>

        <InviteCard code={inviteCode} />

        <Text style={styles.label} accessible={false} importantForAccessibility="no">
          {AUTH_COPY.emailLabel}
        </Text>
        <TextInput
          style={[styles.input, styles.inputReadOnly]}
          value={payload.email ?? PROVIDER_COPY.privateRelay}
          editable={false}
          accessibilityLabel={AUTH_COPY.emailLabel}
          accessibilityState={{ disabled: true }}
        />

        <AuthField
          inputRef={usernameRef}
          label={AUTH_COPY.usernameLabel}
          error={errors.username}
          maxLength={30}
          value={username}
          onChangeText={(v) => {
            setUsername(v);
            setErrors((e) => ({ ...e, username: undefined }));
          }}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          textContentType="username"
          returnKeyType="next"
          onBlur={() => {
            const rule = username.trim() ? usernameError(username) : null;
            if (rule) setErrors((e) => ({ ...e, username: rule }));
          }}
          onSubmitEditing={openDobPicker}
        />
        <Text style={styles.hint}>{AUTH_COPY.usernameHint}</Text>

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
            errors.dateOfBirth ? styles.dobPressableError : undefined,
          ]}
          accessibilityRole="button"
          accessibilityLabel={dobLabel ? AUTH_COPY.dobValueLabel(dobLabel) : AUTH_COPY.dobRequiredLabel}
          accessibilityHint={errors.dateOfBirth ?? 'Opens a date picker. You must be 18 or older.'}
        >
          <Text style={dobLabel ? styles.dobText : styles.dobPlaceholder}>{dobLabel ?? AUTH_COPY.dobLabel}</Text>
          <Ionicons name="calendar-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        </Pressable>
        {errors.dateOfBirth ? (
          <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            {errors.dateOfBirth}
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
            onPress={toggleTos}
            android_ripple={{ color: t.colors.overlay[4], borderless: true }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: tosAccepted }}
            accessibilityLabel={AUTH_COPY.tosCheckboxLabel}
            accessibilityHint={errors.tosAccepted}
            style={styles.tosCheckbox}
          >
            <Ionicons
              name={tosAccepted ? 'checkbox' : 'square-outline'}
              size={t.iconSize.md}
              color={tosAccepted ? t.colors.accent.aqua : t.colors.text.secondary}
            />
          </Pressable>
          <Text style={styles.tosText} onPress={toggleTos}>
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
        {errors.tosAccepted ? (
          <Text style={[styles.fieldError, styles.tosError]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            {errors.tosAccepted}
          </Text>
        ) : null}

        {formError ? (
          <Text style={[styles.error, styles.formError]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            {formError}
          </Text>
        ) : null}

        <Button
          label={PROVIDER_COPY.finishButton}
          onPress={submit}
          loading={busy}
          accessibilityState={{ disabled: busy, busy }}
          style={styles.button}
        />

        <AppPressable
          style={styles.cancelButton}
          onPress={() => router.replace('/(auth)/login')}
          accessibilityRole="link"
          accessibilityLabel={AUTH_COPY.cancel}
        >
          <Text style={styles.linkTextAccent}>{AUTH_COPY.cancel}</Text>
        </AppPressable>
        <GuestLegalFooter />
      </ScrollView>

      {Platform.OS === 'ios' && (
        <Modal
          visible={showIosPicker}
          transparent
          animationType="slide"
          onRequestClose={() => setShowIosPicker(false)}
        >
          {/* accessible={false}: an accessible Pressable would group Done and the spinner into one VoiceOver element. */}
          <Pressable style={styles.iosModalOverlay} onPress={closeIosPicker} accessible={false}>
            <Pressable
              accessible={false}
              accessibilityViewIsModal
              style={[styles.iosPickerCard, { paddingBottom: t.spacing[6] + insets.bottom }]}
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
                value={dob ?? pickerStart}
                mode="date"
                display="spinner"
                maximumDate={today}
                onChange={(_evt, selected) => {
                  if (selected) pickDob(selected);
                }}
                themeVariant={pickerTheme}
                textColor={t.colors.text.primary}
              />
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </KeyboardAvoidingView>
  );
}
