import { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  AccessibilityInfo,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useUIStore, ACCOUNT_REACTIVATED_MESSAGE } from '@festie/shared/stores';
import { AUTH_COPY, COPY } from '@festie/shared/constants';
import Button from '../../components/Button';
import BrandMark from '../../components/BrandMark';
import BrandWordmark from '../../components/BrandWordmark';
import InviteCard from '../../components/InviteCard';
import GuestLegalFooter from '../../components/GuestLegalFooter';
import ProviderButtons from '../../components/ProviderButtons';
import { getPendingInvite } from '../../lib/pendingInvite';
import { setReturnTo } from '../../lib/returnTo';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';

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
  inputError: {
    borderColor: t.colors.text.danger,
  },
  inputFocused: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  passwordRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    marginBottom: t.spacing[3],
    paddingRight: t.spacing[2],
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  eyeButton: {
    paddingVertical: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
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
  const [showPw, setShowPw] = useState(false);
  const login = useAuthStore((s) => s.login);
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
  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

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

  // iOS lacks Android's input ripple, so give TextInputs an explicit focus
  // affordance: accent border + subtle aqua ring (paired per token note).
  const [focusedField, setFocusedField] = useState<'username' | 'password' | null>(null);
  // The empty field the error names, so it gets a danger border and an invalid state.
  const [invalidField, setInvalidField] = useState<'username' | 'password' | null>(null);

  const handleLogin = async () => {
    Keyboard.dismiss();
    if (!username.trim() || !password.trim()) {
      // Name the first empty field and focus it, as the web form does.
      const identifierMissing = !username.trim();
      setInvalidField(identifierMissing ? 'username' : 'password');
      setError(identifierMissing ? AUTH_COPY.loginIdentifierRequired : AUTH_COPY.loginPasswordRequired);
      (identifierMissing ? usernameRef : passwordRef).current?.focus();
      return;
    }
    setError(null);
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
      // Error is set in the store.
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

        {/* Visible only: the input carries the same accessibilityLabel, so VoiceOver sees one "Username or email" (Maestro targets the testID). */}
        <Text style={styles.label} accessible={false} importantForAccessibility="no">
          {AUTH_COPY.loginIdentifierLabel}
        </Text>
        <TextInput
          testID="login-username-input"
          ref={usernameRef}
          style={[
            styles.input,
            invalidField === 'username' && styles.inputError,
            focusedField === 'username' && styles.inputFocused,
          ]}
          accessibilityHint={invalidField === 'username' ? (error ?? undefined) : undefined}
          placeholder={AUTH_COPY.loginIdentifierLabel}
          placeholderTextColor={t.colors.text.placeholder}
          accessibilityLabel={AUTH_COPY.loginIdentifierLabel}
          value={username}
          onChangeText={(v) => {
            setUsername(v);
            if (invalidField === 'username') setInvalidField(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          returnKeyType="next"
          onFocus={() => setFocusedField('username')}
          onBlur={() => setFocusedField((f) => (f === 'username' ? null : f))}
          onSubmitEditing={() => passwordRef.current?.focus()}
          blurOnSubmit={false}
        />

        <Text style={styles.label} accessible={false} importantForAccessibility="no">
          {AUTH_COPY.passwordLabel}
        </Text>
        <View style={[
            styles.passwordRow,
            invalidField === 'password' && styles.inputError,
            focusedField === 'password' && styles.inputFocused,
          ]}>
          <TextInput
            testID="login-password-input"
            ref={passwordRef}
            style={styles.passwordInput}
            placeholder={AUTH_COPY.passwordLabel}
            placeholderTextColor={t.colors.text.placeholder}
            accessibilityLabel={AUTH_COPY.passwordLabel}
            accessibilityHint={invalidField === 'password' ? (error ?? undefined) : undefined}
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              if (invalidField === 'password') setInvalidField(null);
            }}
            secureTextEntry={!showPw}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onFocus={() => setFocusedField('password')}
            onBlur={() => setFocusedField((f) => (f === 'password' ? null : f))}
            onSubmitEditing={handleLogin}
          />
          <TouchableOpacity
            testID="login-toggle-password"
            onPress={() => setShowPw((v) => !v)}
            style={styles.eyeButton}
            accessibilityRole="button"
            accessibilityLabel={showPw ? 'Hide password' : 'Show password'}
          >
            <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={t.iconSize.md} color={t.colors.text.secondary} />
          </TouchableOpacity>
        </View>

        <Button
          label="Sign in"
          onPress={handleLogin}
          loading={isLoading}
          accessibilityState={{ disabled: isLoading, busy: isLoading }}
          style={styles.button}
        />

        <ProviderButtons mode="signin" />

        <Link href="/(auth)/forgot-password" asChild>
          <TouchableOpacity style={styles.forgotButton} accessibilityRole="link" accessibilityLabel={AUTH_COPY.forgotPasswordLink}>
            <Text style={styles.linkText}>{AUTH_COPY.forgotPasswordLink}</Text>
          </TouchableOpacity>
        </Link>

        <Link href="/(auth)/register" asChild>
          <TouchableOpacity
            style={styles.linkButton}
            accessibilityRole="link"
            accessibilityLabel={`Don't have an account? ${COPY.auth.createAccount}`}
          >
            <Text style={styles.linkText}>
              Don't have an account? <Text style={styles.linkTextAccent}>{COPY.auth.createAccount}</Text>
            </Text>
          </TouchableOpacity>
        </Link>

        <TouchableOpacity
          style={styles.guestButton}
          onPress={() => router.replace('/(tabs)')}
          accessibilityRole="button"
          accessibilityLabel={AUTH_COPY.browseAsGuest}
        >
          <Text style={styles.linkText}>{AUTH_COPY.browseAsGuest}</Text>
        </TouchableOpacity>
        <GuestLegalFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
