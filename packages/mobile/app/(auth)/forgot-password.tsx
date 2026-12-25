import { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  Linking,
  Alert,
  type TextInputInstance,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore } from '@festie/shared/stores';
import { ACCOUNT_COPY, AUTH_COPY } from '@festie/shared/constants';
import { isValidEmail } from '@festie/shared/utils';
import AppPressable from '../../components/AppPressable';
import AuthDone from '../../components/AuthDone';
import AuthField from '../../components/AuthField';
import AuthNotice from '../../components/AuthNotice';
import Button from '../../components/Button';
import BrandWordmark from '../../components/BrandWordmark';
import DisplayWords from '../../components/DisplayWords';
import GuestLegalFooter from '../../components/GuestLegalFooter';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useAuthStyles } from '../../hooks/useAuthStyles';
import { useAnnounce, useAnnounceIos } from '../../hooks/useAnnounce';
import { useWordsInView } from '../../hooks/useWordsInView';

/**
 * Forgot-password screen — mobile mirror of the web /forgot-password page.
 * Collects an email and calls the shared authStore.forgotPassword, then shows
 * a "check your email" confirmation. The reset link itself is completed via the
 * emailed link (the app's reset-password screen, or the web SPA route); this screen only requests it.
 */

const useStyles = makeStyles((t) => ({
  support: { marginTop: t.spacing[4], flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.spacing[1] },
  supportHint: { ...typeStyle('label', 400), color: t.colors.text.secondary },
  supportButton: { justifyContent: 'center' as const, minHeight: 44 },
}));

export default function ForgotPasswordScreen() {
  const styles = useAuthStyles();
  const own = useStyles();
  const router = useRouter();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  // Changes on every submit so VoiceOver repeats a message that did not change.
  const [attempt, setAttempt] = useState(0);

  const forgotPassword = useAuthStore((s) => s.forgotPassword);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const setError = useAuthStore((s) => s.setError);
  const emailRef = useRef<TextInputInstance>(null);
  const { scrollRef, wordsRef, show } = useWordsInView();
  // The address the link went to; later edits to the field must not re-announce.
  const [sentTo, setSentTo] = useState('');

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about errors directly. The sent
  // screen has no live region, so its message is announced on both platforms.
  useAnnounceIos(emailError || error, attempt);
  useAnnounce(submitted ? `${AUTH_COPY.checkYourEmail}. ${AUTH_COPY.forgotSent(sentTo)}` : null);

  // Drop an error left over from another auth screen (the store is shared).
  useFocusEffect(
    useCallback(() => {
      setError(null);
    }, [setError]),
  );

  const handleSubmit = async () => {
    // The Go key calls this directly, so a second press must not send a second request.
    if (isLoading) return;
    setAttempt((n) => n + 1);
    const trimmed = email.trim();
    if (!trimmed || !isValidEmail(trimmed)) {
      setEmailError(trimmed ? AUTH_COPY.forgotEmailInvalid : AUTH_COPY.forgotEmailRequired);
      emailRef.current?.focus();
      return;
    }
    Keyboard.dismiss();
    setEmailError('');
    setError(null);
    try {
      await forgotPassword({ email: trimmed });
      setSentTo(trimmed);
      setSubmitted(true);
    } catch {
      // Error is set in the store and surfaced below.
    }
  };

  if (submitted) {
    return (
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <ScrollView contentContainerStyle={[styles.inner, styles.innerDone]} showsVerticalScrollIndicator={false}>
          <AuthDone picture="done" title={AUTH_COPY.checkYourEmail} line={`${AUTH_COPY.forgotSent(sentTo)} ${AUTH_COPY.forgotSentHint}`}>
            <Button label={AUTH_COPY.backToSignIn} size="lg" onPress={() => router.replace('/(auth)/login')} />
            <Button
              variant="quiet"
              size="lg"
              label={AUTH_COPY.useDifferentEmail}
              onPress={() => {
                setSubmitted(false);
                // The button unmounts with this screen, so hand focus back to the email field.
                requestAnimationFrame(() => emailRef.current?.focus());
              }}
            />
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
          <DisplayWords text={AUTH_COPY.resetTitle} fontSize={styles.screenLine.fontSize} />
        </Text>
        <Text style={styles.line} maxFontSizeMultiplier={MAX_FONT_SCALE}>{AUTH_COPY.forgotUsernameHint}</Text>

        <View style={styles.body} />
        <AuthField
          inputRef={emailRef}
          wordsRef={wordsRef}
          label={AUTH_COPY.emailLabel}
          placeholder="you@example.com"
          accessibilityLabel="Email address"
          error={emailError || undefined}
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            if (emailError) setEmailError('');
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="go"
          onSubmitEditing={handleSubmit}
        />

        {error ? <AuthNotice text={error} wordsRef={wordsRef} /> : null}

        <Button
          label={AUTH_COPY.sendResetLink}
          onPress={handleSubmit}
          loading={isLoading}
          accessibilityState={{ disabled: isLoading, busy: isLoading }}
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

        <View style={own.support}>
          <Text style={own.supportHint}>{AUTH_COPY.noEmailHint}</Text>
          <AppPressable
            style={own.supportButton}
            accessibilityRole="link"
            accessibilityLabel={`${AUTH_COPY.supportEmail}, email support`}
            onPress={() =>
              // No mail account set up: show the address instead of a dead tap (same fallback as Account).
              Linking.openURL(`mailto:${AUTH_COPY.supportEmail}`).catch(() =>
                Alert.alert(ACCOUNT_COPY.contactSupport, ACCOUNT_COPY.contactSupportNoMail(AUTH_COPY.supportEmail)),
              )
            }
          >
            <Text style={styles.linkText}>{AUTH_COPY.supportEmail}</Text>
          </AppPressable>
        </View>
        <GuestLegalFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
