import { useState, useRef, useCallback } from 'react';
import {
  Text,
  View,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  type TextInputInstance,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { mapErrorToUserMessage } from '@festie/shared/services';
import {
  firstInvalidField,
  localIsoDate,
  registerErrorField,
  usernameError,
  validateRegister,
  type RegisterErrors,
  type RegisterField,
} from '@festie/shared/utils';
import { AUTH_COPY } from '@festie/shared/constants';
import AuthField from '../../components/AuthField';
import AuthNotice from '../../components/AuthNotice';
import AuthTabs from '../../components/AuthTabs';
import DobTermsFields, { type DobTermsHandle } from '../../components/DobTermsFields';
import Button from '../../components/Button';
import BrandWordmark from '../../components/BrandWordmark';
import DisplayWords from '../../components/DisplayWords';
import GuestLegalFooter from '../../components/GuestLegalFooter';
import InviteCard from '../../components/InviteCard';
import ProviderButtons from '../../components/ProviderButtons';
import PasswordStrengthMeter from '../../components/PasswordStrengthMeter';
import { getPendingInvite } from '../../lib/pendingInvite';
import { setReturnTo } from '../../lib/returnTo';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useAuthStyles } from '../../hooks/useAuthStyles';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { useWordsInView } from '../../hooks/useWordsInView';

// Screen order; the first invalid field in this order takes focus.
const FIELD_ORDER: RegisterField[] = ['username', 'email', 'password', 'dateOfBirth', 'tosAccepted'];

export default function RegisterScreen() {
  const styles = useAuthStyles();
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
  const passwordRef = useRef<TextInputInstance>(null);
  const dobTermsRef = useRef<DobTermsHandle>(null);
  const { scrollRef, wordsRef, show } = useWordsInView();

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
    // DOB and the Terms checkbox are not text inputs.
    dobTermsRef.current?.focus(field === 'dateOfBirth' ? 'dob' : 'tos');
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
      dateOfBirth: dob ? localIsoDate(dob) : '',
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
        dateOfBirth: localIsoDate(dob!),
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
        onLayout={show}
        contentContainerStyle={[
          styles.inner,
          { paddingTop: insets.top + t.spacing[6], paddingBottom: insets.bottom + t.spacing[6] },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <BrandWordmark />
        <Text
          style={styles.screenLine}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityRole="header"
          accessibilityLabel={AUTH_COPY.createYourAccount}
        >
          <DisplayWords text={AUTH_COPY.tagline} fontSize={styles.screenLine.fontSize} />
        </Text>

        <View style={styles.body}>
          <InviteCard code={getPendingInvite()} />
          <AuthTabs active="register" />
        </View>
        <ProviderButtons mode="signin" />

        <View style={styles.gap} />
        <AuthField
          inputRef={usernameRef}
          wordsRef={wordsRef}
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
          wordsRef={wordsRef}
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
          wordsRef={wordsRef}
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
          scrollRef={scrollRef}
        />

        <View style={styles.gap} />
        {error ? <AuthNotice text={error} wordsRef={wordsRef} /> : null}

        <Button
          label={AUTH_COPY.createAccount}
          onPress={handleRegister}
          loading={isLoading}
          accessibilityState={{ disabled: isLoading, busy: isLoading }}
          size="lg"
          fullWidth
        />
        <Button
          label={AUTH_COPY.browseAsGuest}
          onPress={() => router.replace('/(tabs)')}
          variant="quiet"
          size="lg"
          fullWidth
          style={styles.gap}
        />
        <GuestLegalFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
