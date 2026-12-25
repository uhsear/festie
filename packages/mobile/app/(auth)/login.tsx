import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Text,
  View,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  type TextInputInstance,
} from 'react-native';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useUIStore, ACCOUNT_REACTIVATED_MESSAGE } from '@festie/shared/stores';
import { AUTH_COPY } from '@festie/shared/constants';
import AuthField from '../../components/AuthField';
import AuthNotice from '../../components/AuthNotice';
import AuthTabs from '../../components/AuthTabs';
import Button from '../../components/Button';
import AppPressable from '../../components/AppPressable';
import BrandWordmark from '../../components/BrandWordmark';
import DisplayWords from '../../components/DisplayWords';
import InviteCard from '../../components/InviteCard';
import GuestLegalFooter from '../../components/GuestLegalFooter';
import ProviderButtons from '../../components/ProviderButtons';
import { getPendingInvite } from '../../lib/pendingInvite';
import { setReturnTo } from '../../lib/returnTo';
import { makeStyles, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useAuthStyles } from '../../hooks/useAuthStyles';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { useWordsInView } from '../../hooks/useWordsInView';

const useStyles = makeStyles(() => ({
  forgotButton: { alignSelf: 'flex-start' as const, minHeight: 44, justifyContent: 'center' as const },
}));

export default function LoginScreen() {
  const styles = useAuthStyles();
  const own = useStyles();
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
  const reduceMotion = useReduceMotion();

  const { scrollRef, wordsRef, show, goHome } = useWordsInView();

  // The keyboard scrolls the focused field into view. Once it closes the offset stays, and the
  // form (taller by the error line) can leave the logo under the status bar, so return to the top.
  // While a mistake shows, only if its words are in view there too.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      if (error || fieldError) goHome();
      else scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion });
    });
    return () => sub.remove();
  }, [error, fieldError, goHome, reduceMotion, scrollRef]);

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
      {/* Scroll the form so the top fields stay reachable on small phones and when the keyboard is up.
          Insets ride on the content so nothing hides under the status bar / home indicator. */}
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
        {/* Only the name fades in (medium duration, no delay); BrandWordmark gates it on Reduce Motion. */}
        <BrandWordmark reveal />
        <Text
          style={styles.screenLine}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityRole="header"
          accessibilityLabel={AUTH_COPY.signInTitle}
        >
          <DisplayWords text={AUTH_COPY.tagline} fontSize={styles.screenLine.fontSize} />
        </Text>

        <View style={styles.body}>
          <InviteCard code={getPendingInvite()} />
          <AuthTabs active="login" />
        </View>
        <ProviderButtons mode="signin" />

        <View style={styles.gap} />
        <AuthField
          testID="login-username-input"
          inputRef={usernameRef}
          wordsRef={wordsRef}
          label={AUTH_COPY.loginIdentifierLabel}
          invalid={invalidField === 'username'}
          error={fieldError?.field === 'username' ? fieldError.message : undefined}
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
          wordsRef={wordsRef}
          label={AUTH_COPY.passwordLabel}
          reveal
          // The focus comes here after a refusal and can cut the announcement, so the field says the words too.
          accessibilityHint={invalidField === 'password' ? (error ?? undefined) : undefined}
          invalid={invalidField === 'password'}
          error={fieldError?.field === 'password' ? fieldError.message : undefined}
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

        {error ? <AuthNotice text={error} wordsRef={wordsRef} /> : null}
        <Button
          label={AUTH_COPY.signIn}
          testID="login-submit-button"
          onPress={handleLogin}
          loading={isLoading}
          accessibilityState={{ disabled: isLoading, busy: isLoading }}
          size="lg"
          fullWidth
        />

        <Link href="/(auth)/forgot-password" asChild>
          <AppPressable style={own.forgotButton} accessibilityRole="link" accessibilityLabel={AUTH_COPY.forgotPasswordLink}>
            <Text style={styles.linkText}>{AUTH_COPY.forgotPasswordLink}</Text>
          </AppPressable>
        </Link>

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
