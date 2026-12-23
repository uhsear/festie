import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useUIStore, ACCOUNT_REACTIVATED_MESSAGE } from '@festie/shared/stores';
import { AUTH_COPY, COPY } from '@festie/shared/constants';
import AuthField from '../../components/AuthField';
import Button from '../../components/Button';
import AppPressable from '../../components/AppPressable';
import BrandMark from '../../components/BrandMark';
import BrandWordmark from '../../components/BrandWordmark';
import InviteCard from '../../components/InviteCard';
import GuestLegalFooter from '../../components/GuestLegalFooter';
import ProviderButtons from '../../components/ProviderButtons';
import { getPendingInvite } from '../../lib/pendingInvite';
import { setReturnTo } from '../../lib/returnTo';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useAnnounceIos } from '../../hooks/useAnnounce';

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
  guestButton: {
    marginTop: t.spacing[5],
    alignItems: 'center' as const,
    minHeight: 44,
    justifyContent: 'center' as const,
  },
  // Sign-in CTA layout only — fill/ink/disabled live in components/Button (F8).
  button: {
    marginTop: t.spacing[2],
  },
  forgotButton: {
    marginTop: t.spacing[4],
    alignItems: 'center' as const,
    minHeight: 44,
    justifyContent: 'center' as const,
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

export default function LoginScreen() {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const login = useAuthStore((s) => s.login);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const setError = useAuthStore((s) => s.setError);
  // Validation messages sit under the field they name; the store error is for server failures.
  const [fieldError, setFieldError] = useState<{ field: 'username' | 'password'; message: string } | null>(null);
  // Changes on every submit so VoiceOver repeats a message that did not change.
  const [attempt, setAttempt] = useState(0);

  // Drop an error left over from another auth screen (the store is shared).
  useFocusEffect(
    useCallback(() => {
      setError(null);
    }, [setError]),
  );

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about an error directly.
  useAnnounceIos(error ?? fieldError?.message, attempt);

  const usernameRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reduceMotion = useReduceMotion();

  // The keyboard scrolls the focused field into view. Once it closes the offset stays, and the
  // form (taller by the error line) can leave the logo under the status bar, so return to the top.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () =>
      scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion }),
    );
    return () => sub.remove();
  }, [reduceMotion]);

  // The empty field the error names, so it gets a danger border and an invalid state.
  const [invalidField, setInvalidField] = useState<'username' | 'password' | null>(null);

  const handleLogin = async () => {
    // The Go key calls this directly, so a second press must not send a second request.
    if (isLoading) return;
    setAttempt((n) => n + 1);
    if (!username.trim() || !password.trim()) {
      // Name the first empty field and focus it, as the web form does.
      const identifierMissing = !username.trim();
      setInvalidField(identifierMissing ? 'username' : 'password');
      setError(null);
      setFieldError({
        field: identifierMissing ? 'username' : 'password',
        message: identifierMissing ? AUTH_COPY.loginIdentifierRequired : AUTH_COPY.loginPasswordRequired,
      });
      (identifierMissing ? usernameRef : passwordRef).current?.focus();
      return;
    }
    Keyboard.dismiss();
    setError(null);
    setFieldError(null);
    setInvalidField(null);
    try {
      const result = await login({ username: username.trim(), password });
      if (result.reactivated) useUIStore.getState().showToast(ACCOUNT_REACTIVATED_MESSAGE, { kind: 'success' });
      // A guest who arrived through an invite link finishes that join first.
      const invite = getPendingInvite();
      if (invite) {
        setReturnTo(null);
        router.replace(`/join/${invite}`);
      }
    } catch {
      // The store holds the message; mark the password field and focus it, as web does.
      setInvalidField('password');
      passwordRef.current?.focus();
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {/* Scroll the form so the top fields stay reachable on small phones and
          when the keyboard is up; flexGrow:1 keeps it vertically centered when
          there's room. Insets ride on the content so nothing hides under the
          status bar / home indicator. */}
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
          {AUTH_COPY.signInTitle}
        </Text>

        <InviteCard code={getPendingInvite()} />

        {error ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            {error}
          </Text>
        ) : null}

        <AuthField
          testID="login-username-input"
          inputRef={usernameRef}
          label={AUTH_COPY.loginIdentifierLabel}
          invalid={invalidField === 'username'}
          error={fieldError?.field === 'username' ? fieldError.message : undefined}
          accessibilityHint={invalidField === 'username' ? (error ?? undefined) : undefined}
          value={username}
          onChangeText={(v) => {
            setUsername(v);
            if (invalidField === 'username') setInvalidField(null);
            if (fieldError?.field === 'username') setFieldError(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          blurOnSubmit={false}
        />

        <AuthField
          testID="login-password-input"
          toggleTestID="login-toggle-password"
          inputRef={passwordRef}
          label={AUTH_COPY.passwordLabel}
          reveal
          invalid={invalidField === 'password'}
          error={fieldError?.field === 'password' ? fieldError.message : undefined}
          accessibilityHint={invalidField === 'password' ? (error ?? undefined) : undefined}
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            if (invalidField === 'password') setInvalidField(null);
            if (fieldError?.field === 'password') setFieldError(null);
          }}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={handleLogin}
        />

        <Button
          label={AUTH_COPY.signIn}
          onPress={handleLogin}
          loading={isLoading}
          accessibilityState={{ disabled: isLoading, busy: isLoading }}
          style={styles.button}
        />

        <ProviderButtons mode="signin" />

        <Link href="/(auth)/forgot-password" asChild>
          <AppPressable style={styles.forgotButton} accessibilityRole="link" accessibilityLabel={AUTH_COPY.forgotPasswordLink}>
            <Text style={styles.linkTextAccent}>{AUTH_COPY.forgotPasswordLink}</Text>
          </AppPressable>
        </Link>

        <Link href="/(auth)/register" asChild>
          <AppPressable
            style={styles.linkButton}
            accessibilityRole="link"
            accessibilityLabel={`${AUTH_COPY.noAccountPrompt} ${COPY.auth.createAccount}`}
          >
            <Text style={styles.linkText}>
              {AUTH_COPY.noAccountPrompt} <Text style={styles.linkTextAccent}>{COPY.auth.createAccount}</Text>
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
