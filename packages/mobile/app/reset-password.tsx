import { useState, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuthStore } from '@festie/shared/stores';
import { isResetLinkExpired, mapErrorToUserMessage } from '@festie/shared/services';
import { AUTH_COPY } from '@festie/shared/constants';
import { validateNewPassword } from '@festie/shared/utils';
import AuthDone from '../components/AuthDone';
import AuthField from '../components/AuthField';
import AuthNotice from '../components/AuthNotice';
import BrandWordmark from '../components/BrandWordmark';
import DisplayWords from '../components/DisplayWords';
import Button from '../components/Button';
import PasswordStrengthMeter from '../components/PasswordStrengthMeter';
import { useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useAuthStyles } from '../hooks/useAuthStyles';
import { useAnnounce, useAnnounceIos } from '../hooks/useAnnounce';
import { useWordsInView } from '../hooks/useWordsInView';

/**
 * Reset-password screen reached via the deep link festie.us/reset-password?token=…
 * (Android App Link now; iOS Universal Link once APPLE_TEAM_ID is set). Calls the
 * shared authStore.resetPassword. If the app isn't installed, the web SPA route
 * /reset-password handles the link as a fallback.
 */

export default function ResetPasswordScreen() {
  const styles = useAuthStyles();
  const t = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const resetPassword = useAuthStore((s) => s.resetPassword);
  const [busy, setBusy] = useState(false);
  // Server failures show in a banner; validation messages sit under the field they name.
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field: 'new' | 'confirm'; message: string } | null>(null);
  // Changes on every submit so VoiceOver repeats a message that did not change.
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const confirmRef = useRef<TextInputInstance>(null);
  const newRef = useRef<TextInputInstance>(null);
  const { scrollRef, wordsRef, show } = useWordsInView();

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about errors directly. The done
  // screen has no live region, so its message is announced on both platforms.
  useAnnounceIos(error ?? fieldError?.message, attempt);
  useAnnounce(done ? AUTH_COPY.passwordChanged : null);
  // Without a token nobody knows that the link is old, so the title does not say it.
  const deadTitle = expired ? AUTH_COPY.expiredTitle : AUTH_COPY.brokenLinkTitle;
  // The form is swapped for the message, so the removed node cannot speak for it.
  useAnnounce(expired || !token ? deadTitle : null);
  // A ref, not state: the Go key can fire twice before the busy state re-renders.
  const inFlight = useRef(false);

  const handleSubmit = async () => {
    if (inFlight.current) return;
    setAttempt((n) => n + 1);
    if (!token) {
      Keyboard.dismiss();
      setExpired(true);
      return;
    }
    const invalid = validateNewPassword(newPassword, confirmPassword);
    const first = invalid.password ?? invalid.confirmPassword;
    if (first) {
      setError(null);
      setFieldError({ field: invalid.password ? 'new' : 'confirm', message: first });
      (invalid.password ? newRef : confirmRef).current?.focus();
      return;
    }
    Keyboard.dismiss();
    setError(null);
    setFieldError(null);
    inFlight.current = true;
    setBusy(true);
    try {
      await resetPassword({ token, newPassword, confirmPassword });
      setDone(true);
    } catch (e) {
      if (isResetLinkExpired(e)) setExpired(true);
      else setError(mapErrorToUserMessage(e, AUTH_COPY.resetFailed));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (done) {
    return (
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <ScrollView contentContainerStyle={[styles.inner, styles.innerDone]} showsVerticalScrollIndicator={false}>
          <AuthDone picture="done" title={AUTH_COPY.passwordResetTitle} line={AUTH_COPY.passwordResetBody}>
            <Button label={AUTH_COPY.signIn} size="lg" onPress={() => router.replace('/(auth)/login')} />
          </AuthDone>
        </ScrollView>
      </View>
    );
  }

  if (expired || !token) {
    return (
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <ScrollView contentContainerStyle={[styles.inner, styles.innerDone]} showsVerticalScrollIndicator={false}>
          <AuthDone picture="notFound" title={deadTitle} line={AUTH_COPY.expiredBody}>
            <Button label={AUTH_COPY.sendNewLink} size="lg" onPress={() => router.replace('/(auth)/forgot-password')} />
            <Button label={AUTH_COPY.backToSignIn} size="lg" variant="quiet" onPress={() => router.replace('/(auth)/login')} />
          </AuthDone>
        </ScrollView>
      </View>
    );
  }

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
        <Text style={styles.screenLine} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
          <DisplayWords text={AUTH_COPY.newPasswordTitle} fontSize={styles.screenLine.fontSize} />
        </Text>
        <Text style={styles.line} maxFontSizeMultiplier={MAX_FONT_SCALE}>{AUTH_COPY.newPasswordIntro}</Text>

        <View style={styles.body} />
        <AuthField
          inputRef={newRef}
          wordsRef={wordsRef}
          label={AUTH_COPY.newPasswordLabel}
          reveal
          error={fieldError?.field === 'new' ? fieldError.message : undefined}
          value={newPassword}
          onChangeText={(v) => {
            setNewPassword(v);
            if (fieldError?.field === 'new') setFieldError(null);
          }}
          autoComplete="password-new"
          textContentType="newPassword"
          returnKeyType="next"
          onSubmitEditing={() => confirmRef.current?.focus()}
          blurOnSubmit={false}
        />
        <PasswordStrengthMeter password={newPassword} />
        <Text style={styles.hint}>{AUTH_COPY.passwordHint}</Text>

        <AuthField
          inputRef={confirmRef}
          wordsRef={wordsRef}
          label={AUTH_COPY.confirmNewPasswordLabel}
          reveal
          error={fieldError?.field === 'confirm' ? fieldError.message : undefined}
          value={confirmPassword}
          onChangeText={(v) => {
            setConfirmPassword(v);
            if (fieldError?.field === 'confirm') setFieldError(null);
          }}
          autoComplete="password-new"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={handleSubmit}
        />

        {error ? <AuthNotice text={error} wordsRef={wordsRef} /> : null}

        <Button
          label={AUTH_COPY.resetPasswordButton}
          onPress={handleSubmit}
          loading={busy}
          accessibilityState={{ disabled: busy, busy }}
          size="lg"
          fullWidth
        />
        <Button
          label={AUTH_COPY.backToSignIn}
          onPress={() => router.replace('/(auth)/login')}
          variant="quiet"
          size="lg"
          fullWidth
          style={styles.gap}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
