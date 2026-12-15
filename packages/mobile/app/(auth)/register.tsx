import { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  Modal,
  Pressable,
  type HostInstance,
  type ScrollViewInstance,
  type TextInputInstance,
  AccessibilityInfo,
  findNodeHandle,
} from 'react-native';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { mapErrorToUserMessage } from '@festie/shared/services';
import {
  firstInvalidField,
  registerErrorField,
  usernameError,
  validateRegister,
  type RegisterErrors,
  type RegisterField,
} from '@festie/shared/utils';
import { AUTH_COPY, GUEST_LEGAL_COPY } from '@festie/shared/constants';
import AppPressable from '../../components/AppPressable';
import AuthField from '../../components/AuthField';
import Button from '../../components/Button';
import BrandMark from '../../components/BrandMark';
import BrandWordmark from '../../components/BrandWordmark';
import GuestLegalFooter, { openPage } from '../../components/GuestLegalFooter';
import InviteCard from '../../components/InviteCard';
import ProviderButtons from '../../components/ProviderButtons';
import PasswordStrengthMeter from '../../components/PasswordStrengthMeter';
import { getPendingInvite } from '../../lib/pendingInvite';
import { setReturnTo } from '../../lib/returnTo';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useAnnounceIos } from '../../hooks/useAnnounce';

// Screen order; the first invalid field in this order takes focus.
const FIELD_ORDER: RegisterField[] = ['username', 'email', 'password', 'dateOfBirth', 'tosAccepted'];

const useStyles = makeStyles((t) => ({
  container: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  inner: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[6],
  },
  subtitle: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    textAlign: 'center',
    marginBottom: t.spacing[2],
  },
  screenLine: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
    textAlign: 'center',
    marginBottom: t.spacing[8],
  },
  error: {
    ...typeStyle('label'),
    color: t.colors.text.danger,
    textAlign: 'center',
    marginBottom: t.spacing[4],
  },
  label: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
    marginBottom: t.spacing[1],
  },
  fieldError: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    marginTop: -t.spacing[2],
    marginBottom: t.spacing[2],
  },
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    marginTop: -t.spacing[1],
    marginBottom: t.spacing[3],
  },
  tosRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  tosError: {
    marginTop: t.spacing[2],
  },
  tosCheckbox: {
    minWidth: Platform.OS === 'android' ? 48 : 44,
    minHeight: Platform.OS === 'android' ? 48 : 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  tosText: {
    flex: 1,
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  guestButton: {
    marginTop: t.spacing[5],
    alignItems: 'center' as const,
    minHeight: 44,
    justifyContent: 'center' as const,
  },
  // Create-account CTA layout only — fill/ink/disabled live in components/Button (F8).
  button: {
    marginTop: t.spacing[2],
  },
  linkButton: {
    marginTop: t.spacing[5],
    alignItems: 'center' as const,
    minHeight: 44,
    justifyContent: 'center' as const,
  },
  linkText: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  linkTextAccent: {
    // Re-spread at 600 so the SemiBold cut loads (bare fontWeight fake-bolds
    // on Android over the weighted base family).
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
  // DOB pressable — shares the same visual treatment as TextInput fields so the
  // form reads as one cohesive set of inputs.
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
  dobPressableError: {
    borderColor: t.colors.text.danger,
  },
  dobPressablePressed: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  dobText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  dobPlaceholder: {
    ...typeStyle('body'),
    color: t.colors.text.placeholder,
  },
  // iOS modal overlay + picker card
  iosModalOverlay: {
    flex: 1,
    backgroundColor: t.colors.shade[9],
    justifyContent: 'flex-end' as const,
  },
  iosPickerCard: {
    backgroundColor: t.colors.bg.input,
    borderTopLeftRadius: t.radii.default,
    borderTopRightRadius: t.radii.default,
    // paddingBottom is applied inline (styles.iosPickerCard + runtime insets.bottom)
    // so the spinner isn't clipped behind the iPhone home indicator.
  },
  iosPickerHeader: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'center' as const,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[4],
    paddingBottom: t.spacing[2],
  },
  iosPickerLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  iosPickerDone: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
  iosPickerDonePending: { color: t.colors.text.muted },
  legalRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, columnGap: t.spacing[6], paddingLeft: t.spacing[2] },
  legalLink: { minHeight: 44, justifyContent: 'center' as const },
  iosPickerDoneButton: { minHeight: 44, minWidth: 44, alignItems: 'flex-end' as const, justifyContent: 'center' as const },
}));

export default function RegisterScreen() {
  const styles = useStyles();
  const t = useTokens();
  const pickerTheme = useUIStore((s) => s.theme) === 'daylight' ? 'light' : 'dark';
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [password, setPassword] = useState('');
  const [tosAccepted, setTosAccepted] = useState(false);
  // null = not yet chosen; Date = the user's selection
  const [dob, setDob] = useState<Date | null>(null);
  const [showIosPicker, setShowIosPicker] = useState(false);
  // Changes on every submit so VoiceOver repeats a message that did not change.
  const [attempt, setAttempt] = useState(0);
  const reduceMotion = useReduceMotion();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const register = useAuthStore((s) => s.register);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const setError = useAuthStore((s) => s.setError);

  // Drop an error left over from another auth screen (the store is shared).
  useFocusEffect(
    useCallback(() => {
      setError(null);
    }, [setError]),
  );

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about an error directly.
  useAnnounceIos(error ?? errors.username ?? errors.email ?? errors.password ?? errors.dateOfBirth ?? errors.tosAccepted, attempt);

  const usernameRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const dobRef = useRef<HostInstance>(null);
  const tosRef = useRef<HostInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Content-space y of the DOB and Terms rows, so an error can scroll its control into view.
  const rowY = useRef({ dob: 0, tos: 0 });

  /** Format a Date to the 'YYYY-MM-DD' string the backend expects. */
  const toIso = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  /** Display label shown in the pressable field once a date is selected. */
  const dobLabel = dob
    ? dob.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
    : null;

  const today = new Date();
  // Where the picker opens. Never saved unless the user moves it, so it cannot pass the 18+ check by itself.
  const pickerStart = new Date(today.getFullYear() - 25, today.getMonth(), today.getDate());

  // Clears one field's error as soon as the user edits it.
  const clearError = (field: RegisterField) => setErrors((prev) => ({ ...prev, [field]: undefined }));

  const toggleTos = () => {
    setTosAccepted((v) => !v);
    clearError('tosAccepted');
  };

  const focusField = (field: RegisterField) => {
    const inputs = { username: usernameRef, email: emailRef, password: passwordRef };
    if (field in inputs) {
      inputs[field as keyof typeof inputs].current?.focus();
      return;
    }
    // DOB and the Terms checkbox are not text inputs: scroll to them and move the screen reader there.
    const row = field === 'dateOfBirth' ? 'dob' : 'tos';
    scrollRef.current?.scrollTo({ y: Math.max(0, rowY.current[row] - t.spacing[6]), animated: !reduceMotion });
    const node = findNodeHandle((field === 'dateOfBirth' ? dobRef : tosRef).current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  };

  const openAndroidPicker = () => {
    DateTimePickerAndroid.open({
      value: dob ?? pickerStart,
      mode: 'date',
      maximumDate: today,
      // A dismissed dialog also reports a date; only a confirmed one counts.
      onChange: (evt, selected) => {
        if (evt.type === 'set' && selected) {
          setDob(selected);
          clearError('dateOfBirth');
        }
      },
    });
  };

  // The password field's Next key lands here, so drop the keyboard before the picker opens over it.
  const openDobPicker = () => {
    Keyboard.dismiss();
    if (Platform.OS === 'android') openAndroidPicker();
    else setShowIosPicker(true);
  };

  // Closing (Done, the backdrop or back) saves nothing itself: the spinner's onChange saves a date
  // the user chose, so a tap that only dismisses the sheet cannot fill in a passing birth date.
  const closeIosPicker = () => setShowIosPicker(false);

  const handleRegister = async () => {
    if (isLoading) return;
    setAttempt((n) => n + 1);
    const found = validateRegister({
      username,
      email,
      password,
      dateOfBirth: dob ? toIso(dob) : '',
      tosAccepted,
    });
    setErrors(found);
    const first = firstInvalidField(found, FIELD_ORDER);
    if (first) {
      focusField(first);
      return;
    }
    Keyboard.dismiss();
    setError(null);
    try {
      const { emailVerificationSent } = await register({
        username: username.trim(),
        email: email.trim(),
        password,
        // Kept for one release so a server rollback that still requires it cannot break sign-up.
        confirmPassword: password,
        tosAccepted,
        dateOfBirth: toIso(dob!),
      });
      useUIStore.getState().showToast(
        emailVerificationSent
          ? `${AUTH_COPY.accountCreated}. ${AUTH_COPY.checkEmailToConfirm(email.trim())}`
          : AUTH_COPY.accountCreated,
        { kind: 'success', durationMs: emailVerificationSent ? 6000 : undefined },
      );
      // A guest who arrived through an invite link finishes that join first.
      const invite = getPendingInvite();
      if (invite) {
        setReturnTo(null);
        router.replace(`/join/${invite}`);
      }
    } catch (err) {
      // Show a field-specific server error under its field; the rest stays in the store error.
      const msg = mapErrorToUserMessage(err, AUTH_COPY.createFailed);
      const field = registerErrorField(msg);
      if (field) {
        setErrors((prev) => ({ ...prev, [field]: msg }));
        setError(null);
        focusField(field);
      }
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
        {/* Only the wordmark fades in (medium duration, no delay); BrandWordmark gates it on Reduce Motion. */}
        <BrandMark />
        <BrandWordmark reveal />
        <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {AUTH_COPY.tagline}
        </Text>
        <Text style={styles.screenLine} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
          {AUTH_COPY.createYourAccount}
        </Text>

        <InviteCard code={getPendingInvite()} />

        <AuthField
          inputRef={usernameRef}
          label={AUTH_COPY.usernameLabel}
          error={errors.username}
          maxLength={30}
          value={username}
          onChangeText={(v) => {
            setUsername(v);
            clearError('username');
          }}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          textContentType="username"
          returnKeyType="next"
          onBlur={() => {
            if (username.trim()) {
              const rule = usernameError(username);
              if (rule) setErrors((prev) => ({ ...prev, username: rule }));
            }
          }}
          onSubmitEditing={() => emailRef.current?.focus()}
          blurOnSubmit={false}
        />
        <Text style={styles.hint}>{AUTH_COPY.usernameHint}</Text>

        <AuthField
          inputRef={emailRef}
          label={AUTH_COPY.emailLabel}
          accessibilityLabel={AUTH_COPY.emailRequiredLabel}
          error={errors.email}
          maxLength={254}
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            clearError('email');
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          blurOnSubmit={false}
        />
        <Text style={styles.hint}>{AUTH_COPY.emailHint}</Text>

        <AuthField
          inputRef={passwordRef}
          label={AUTH_COPY.passwordLabel}
          reveal
          error={errors.password}
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            clearError('password');
          }}
          autoComplete="password-new"
          textContentType="newPassword"
          returnKeyType="next"
          onSubmitEditing={openDobPicker}
          blurOnSubmit={false}
        />
        <PasswordStrengthMeter password={password} username={username} email={email} />
        <Text style={styles.hint}>{AUTH_COPY.passwordHint}</Text>

        {/* DOB — Android opens the system date picker imperatively; iOS renders
            a spinner inside a bottom-sheet modal to avoid the inline-picker
            height collapse issue on Expo SDK 56. */}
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
          accessibilityHint={
            errors.dateOfBirth ? `${errors.dateOfBirth}. Opens a date picker.` : `Opens a date picker. ${AUTH_COPY.dobHint}.`
          }
        >
          <Text style={dobLabel ? styles.dobText : styles.dobPlaceholder}>
            {dobLabel ?? AUTH_COPY.dobLabel}
          </Text>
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
            accessibilityHint={
              errors.tosAccepted ??
              'Toggles acceptance. The Terms of Service and Privacy Policy links are available separately.'
            }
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

        {error ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            {error}
          </Text>
        ) : null}

        <Button
          label={AUTH_COPY.createAccount}
          onPress={handleRegister}
          loading={isLoading}
          accessibilityState={{ disabled: isLoading, busy: isLoading }}
          style={styles.button}
        />

        <ProviderButtons mode="signin" register />

        <Link href="/(auth)/login" asChild>
          <AppPressable
            style={styles.linkButton}
            accessibilityRole="link"
            accessibilityLabel={`${AUTH_COPY.haveAccountPrompt} ${AUTH_COPY.signIn}`}
          >
            <Text style={styles.linkText}>
              {AUTH_COPY.haveAccountPrompt} <Text style={styles.linkTextAccent}>{AUTH_COPY.signIn}</Text>
            </Text>
          </AppPressable>
        </Link>

        <AppPressable
          style={styles.guestButton}
          onPress={() => router.replace('/(tabs)')}
          accessibilityRole="button"
          accessibilityLabel={AUTH_COPY.browseAsGuest}
        >
          <Text style={styles.linkText}>{AUTH_COPY.browseAsGuest}</Text>
        </AppPressable>
        <GuestLegalFooter />
      </ScrollView>

      {/* iOS bottom-sheet date picker — only rendered on iOS */}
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
                value={dob ?? pickerStart}
                mode="date"
                display="spinner"
                maximumDate={today}
                onChange={(_evt, selected) => {
                  if (selected) {
                    setDob(selected);
                    clearError('dateOfBirth');
                  }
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
