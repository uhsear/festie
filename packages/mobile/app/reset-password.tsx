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
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuthStore } from '@festie/shared/stores';
import { isResetLinkExpired, mapErrorToUserMessage } from '@festie/shared/services';
import { AUTH_COPY } from '@festie/shared/constants';
import { validateNewPassword } from '@festie/shared/utils';
import AppPressable from '../components/AppPressable';
import AuthField from '../components/AuthField';
import BrandMark from '../components/BrandMark';
import BrandWordmark from '../components/BrandWordmark';
import Button from '../components/Button';
import PasswordStrengthMeter from '../components/PasswordStrengthMeter';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useAnnounce, useAnnounceIos } from '../hooks/useAnnounce';

/**
 * Reset-password screen reached via the deep link festie.us/reset-password?token=…
 * (Android App Link now; iOS Universal Link once APPLE_TEAM_ID is set). Calls the
 * shared authStore.resetPassword. If the app isn't installed, the web SPA route
 * /reset-password handles the link as a fallback.
 */

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary },
  inner: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: t.spacing[6] },
  icon: { alignSelf: 'center' as const, marginBottom: t.spacing[3] },
  title: {
    // Same heading style as the other auth screens; the brand block above carries the wordmark.
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
    textAlign: 'center',
    marginBottom: t.spacing[1],
  },
  subtitle: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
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
    marginTop: t.spacing[1],
    marginBottom: t.spacing[3],
  },
  // CTA layout only — fill/ink/disabled live in components/Button (F8).
  button: { marginTop: t.spacing[2] },
  linkButton: { marginTop: t.spacing[5], alignItems: 'center' as const, justifyContent: 'center' as const, minHeight: 44 },
  backLink: { alignItems: 'center' as const, justifyContent: 'center' as const, minHeight: 44 },
  linkText: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
}));

export default function ResetPasswordScreen() {
  const styles = useStyles();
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

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about errors directly. The done
  // screen has no live region, so its message is announced on both platforms.
  useAnnounceIos(error ?? fieldError?.message, attempt);
  useAnnounce(done ? AUTH_COPY.passwordChanged : null);
  // The form is swapped for the expired card, so the removed node cannot speak for it.
  useAnnounce(expired || !token ? AUTH_COPY.expiredTitle : null);
  // The field the validation error names, so it gets a danger border.
  const [invalidField, setInvalidField] = useState<'new' | 'confirm' | null>(null);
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
      setInvalidField(invalid.password ? 'new' : 'confirm');
      (invalid.password ? newRef : confirmRef).current?.focus();
      return;
    }
    Keyboard.dismiss();
    setError(null);
    setFieldError(null);
    setInvalidField(null);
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
        <ScrollView contentContainerStyle={styles.inner} showsVerticalScrollIndicator={false}>
          <BrandMark />
          <BrandWordmark />
          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
            {AUTH_COPY.passwordResetTitle}
          </Text>
          <Ionicons name="checkmark-circle" size={t.iconSize.hero} color={t.colors.accent.aqua} style={styles.icon} />
          <Text style={styles.subtitle}>{AUTH_COPY.passwordResetBody}</Text>
          <Button
            label={AUTH_COPY.signIn}
            onPress={() => router.replace('/(auth)/login')}
            style={styles.button}
          />
        </ScrollView>
      </View>
    );
  }

  if (expired || !token) {
    return (
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <ScrollView contentContainerStyle={styles.inner} showsVerticalScrollIndicator={false}>
          <BrandMark />
          <BrandWordmark />
          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
            {AUTH_COPY.expiredTitle}
          </Text>
          <Ionicons name="time-outline" size={t.iconSize.hero} color={t.colors.text.muted} style={styles.icon} />
          <Text style={styles.subtitle}>{AUTH_COPY.expiredBody}</Text>
          <Button
            label={AUTH_COPY.sendNewLink}
            onPress={() => router.replace('/(auth)/forgot-password')}
            style={styles.button}
          />
          <AppPressable
            style={styles.linkButton}
            onPress={() => router.replace('/(auth)/login')}
            accessibilityRole="link"
            accessibilityLabel={AUTH_COPY.backToSignIn}
          >
            <Text style={styles.linkText}>{AUTH_COPY.backToSignIn}</Text>
          </AppPressable>
        </ScrollView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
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
          {AUTH_COPY.newPasswordTitle}
        </Text>
        <Text style={styles.subtitle}>{AUTH_COPY.newPasswordIntro}</Text>

        {error ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            {error}
          </Text>
        ) : null}

        <AuthField
          inputRef={newRef}
          label={AUTH_COPY.newPasswordLabel}
          reveal
          invalid={invalidField === 'new'}
          error={fieldError?.field === 'new' ? fieldError.message : undefined}
          value={newPassword}
          onChangeText={(v) => {
            setNewPassword(v);
            if (fieldError?.field === 'new') setFieldError(null);
            if (invalidField === 'new') setInvalidField(null);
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
          label={AUTH_COPY.confirmNewPasswordLabel}
          reveal
          invalid={invalidField === 'confirm'}
          error={fieldError?.field === 'confirm' ? fieldError.message : undefined}
          value={confirmPassword}
          onChangeText={(v) => {
            setConfirmPassword(v);
            if (fieldError?.field === 'confirm') setFieldError(null);
            if (invalidField === 'confirm') setInvalidField(null);
          }}
          autoComplete="password-new"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={handleSubmit}
        />

        <Button label={AUTH_COPY.resetPasswordButton} onPress={handleSubmit} loading={busy}
          accessibilityState={{ disabled: busy, busy }}
          style={styles.button}
        />

        <AppPressable
          style={styles.linkButton}
          onPress={() => router.replace('/(auth)/forgot-password')}
          accessibilityRole="link"
          accessibilityLabel={`${AUTH_COPY.needNewLink} Request a new reset link`}
        >
          <Text style={styles.linkText}>{AUTH_COPY.needNewLink}</Text>
        </AppPressable>

        <AppPressable
          style={styles.backLink}
          onPress={() => router.replace('/(auth)/login')}
          accessibilityRole="link"
          accessibilityLabel={AUTH_COPY.backToSignIn}
        >
          <Text style={styles.linkText}>{AUTH_COPY.backToSignIn}</Text>
        </AppPressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
