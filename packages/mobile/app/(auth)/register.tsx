import { useState, useRef, useCallback } from 'react';
import {
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  type HostInstance,
  type ScrollViewInstance,
  type TextInputInstance,
  AccessibilityInfo,
  findNodeHandle,
} from 'react-native';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
import { AUTH_COPY } from '@festie/shared/constants';
import AppPressable from '../../components/AppPressable';
import AuthField from '../../components/AuthField';
import DobTermsFields, { type DobTermsHandle } from '../../components/DobTermsFields';
import Button from '../../components/Button';
import BrandMark from '../../components/BrandMark';
import BrandWordmark from '../../components/BrandWordmark';
import GuestLegalFooter from '../../components/GuestLegalFooter';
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
    ...typeStyle('title'),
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
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    marginTop: -t.spacing[1],
    marginBottom: t.spacing[3],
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
}));

export default function RegisterScreen() {
  const styles = useStyles();
  const t = useTokens();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [password, setPassword] = useState('');
  const [tosAccepted, setTosAccepted] = useState(false);
  // null = not yet chosen; Date = the user's selection
  const [dob, setDob] = useState<Date | null>(null);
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
  const dobTermsRef = useRef<DobTermsHandle>(null);
  // Content-space y of the DOB and Terms rows, so an error can scroll its control into view.
  const rowY = useRef({ dob: 0, tos: 0 });

  /** Format a Date to the 'YYYY-MM-DD' string the backend expects. */
  const toIso = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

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

  const pickDob = (d: Date) => {
    setDob(d);
    clearError('dateOfBirth');
  };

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
          onSubmitEditing={() => dobTermsRef.current?.openDobPicker()}
          blurOnSubmit={false}
        />
        <PasswordStrengthMeter password={password} username={username} email={email} />
        <Text style={styles.hint}>{AUTH_COPY.passwordHint}</Text>

        <DobTermsFields
          ref={dobTermsRef}
          dob={dob}
          onDobChange={pickDob}
          dobError={errors.dateOfBirth}
          tosAccepted={tosAccepted}
          onToggleTos={toggleTos}
          tosError={errors.tosAccepted}
          dobRef={dobRef}
          tosRef={tosRef}
          onRowLayout={(row, y) => {
            rowY.current[row] = y;
          }}
        />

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
          <Text style={styles.linkTextAccent}>{AUTH_COPY.browseAsGuest}</Text>
        </AppPressable>
        <GuestLegalFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
