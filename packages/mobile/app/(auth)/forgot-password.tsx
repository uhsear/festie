import { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  Linking,
  Alert,
  type TextInputInstance,
} from 'react-native';
import { Link, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore } from '@festie/shared/stores';
import { ACCOUNT_COPY, AUTH_COPY } from '@festie/shared/constants';
import { isValidEmail } from '@festie/shared/utils';
import AuthField from '../../components/AuthField';
import Button from '../../components/Button';
import BrandMark from '../../components/BrandMark';
import BrandWordmark from '../../components/BrandWordmark';
import GuestLegalFooter from '../../components/GuestLegalFooter';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useAnnounceIos } from '../../hooks/useAnnounce';

/**
 * Forgot-password screen — mobile mirror of the web /forgot-password page.
 * Collects an email and calls the shared authStore.forgotPassword, then shows
 * a "check your email" confirmation. The reset link itself is completed via the
 * emailed link (the app's reset-password screen, or the web SPA route); this screen only requests it.
 */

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
    marginBottom: t.spacing[3],
  },
  helper: {
    ...typeStyle('label'),
    color: t.colors.text.muted,
    marginBottom: t.spacing[4],
  },
  successBox: {
    alignItems: 'center' as const,
    gap: t.spacing[3],
    padding: t.spacing[5],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  successTitle: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  successBody: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  successHint: {
    ...typeStyle('label'),
    color: t.colors.text.muted,
    textAlign: 'center',
  },
  secondaryButton: {
    alignSelf: 'stretch' as const,
    marginTop: t.spacing[2],
  },
  linkButton: {
    marginTop: t.spacing[5],
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    minHeight: 44,
  },
  supportHint: {
    ...typeStyle('label'),
    color: t.colors.text.muted,
    textAlign: 'center',
    marginTop: t.spacing[5],
  },
  supportButton: { alignItems: 'center' as const, justifyContent: 'center' as const, minHeight: 44 },
  supportHintTail: { ...typeStyle('label'), color: t.colors.text.muted, textAlign: 'center' },
  supportLink: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
  linkTextAccent: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
}));

export default function ForgotPasswordScreen() {
  const styles = useStyles();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const forgotPassword = useAuthStore((s) => s.forgotPassword);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const setError = useAuthStore((s) => s.setError);
  const emailRef = useRef<TextInputInstance>(null);
  // The address the link went to; later edits to the field must not re-announce.
  const [sentTo, setSentTo] = useState('');

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about errors and the sent state directly.
  useAnnounceIos(emailError || error);
  useAnnounceIos(submitted ? `${AUTH_COPY.checkYourEmail}. ${AUTH_COPY.forgotSent(sentTo)}` : null);

  // Drop an error left over from another auth screen (the store is shared).
  useFocusEffect(
    useCallback(() => {
      setError(null);
    }, [setError]),
  );

  const handleSubmit = async () => {
    // The Go key calls this directly, so a second press must not send a second request.
    if (isLoading) return;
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
        <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>{AUTH_COPY.tagline}</Text>
        <Text style={styles.screenLine} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
          {AUTH_COPY.resetTitle}
        </Text>

        {!submitted ? (
          <>
            {error ? (
              <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                {error}
              </Text>
            ) : null}

            <AuthField
              inputRef={emailRef}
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
            <Text style={styles.helper}>{AUTH_COPY.forgotUsernameHint}</Text>

            <Button
              label={AUTH_COPY.sendResetLink}
              onPress={handleSubmit}
              loading={isLoading}
              accessibilityState={{ disabled: isLoading, busy: isLoading }}
            />
          </>
        ) : (
          <View style={styles.successBox} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={t.iconSize.xl} color={t.colors.accent.aqua} />
            <Text style={styles.successTitle}>{AUTH_COPY.checkYourEmail}</Text>
            <Text style={styles.successBody}>{AUTH_COPY.forgotSent(sentTo)}</Text>
            <Text style={styles.successHint}>{AUTH_COPY.forgotSentHint}</Text>
            <Button
              variant="secondary"
              label={AUTH_COPY.useDifferentEmail}
              style={styles.secondaryButton}
              onPress={() => {
                setSubmitted(false);
                // The button unmounts with the success box, so hand focus back to the email field.
                requestAnimationFrame(() => emailRef.current?.focus());
              }}
            />
          </View>
        )}

        <Text style={styles.supportHint}>{AUTH_COPY.noEmailHint.split(AUTH_COPY.supportEmail)[0]}</Text>
        <TouchableOpacity
          style={styles.supportButton}
          accessibilityRole="link"
          accessibilityLabel={`${AUTH_COPY.supportEmail}, email support`}
          onPress={() =>
            // No mail account set up: show the address instead of a dead tap (same fallback as Account).
            Linking.openURL(`mailto:${AUTH_COPY.supportEmail}`).catch(() =>
              Alert.alert(ACCOUNT_COPY.contactSupport, ACCOUNT_COPY.contactSupportNoMail(AUTH_COPY.supportEmail)),
            )
          }
        >
          <Text style={styles.supportLink}>{AUTH_COPY.supportEmail}</Text>
        </TouchableOpacity>
        <Text style={styles.supportHintTail}>{(AUTH_COPY.noEmailHint.split(AUTH_COPY.supportEmail)[1] ?? '').trim()}</Text>

        <Link href="/(auth)/login" asChild>
          <TouchableOpacity
            style={styles.linkButton}
            accessibilityRole="link"
            accessibilityLabel={AUTH_COPY.backToSignIn}
          >
            <Text style={styles.linkTextAccent}>{AUTH_COPY.backToSignIn}</Text>
          </TouchableOpacity>
        </Link>
        <GuestLegalFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
