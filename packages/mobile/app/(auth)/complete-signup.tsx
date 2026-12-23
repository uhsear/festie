import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  type HostInstance,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { isApiClientError, mapErrorToUserMessage } from '@festie/shared/services';
import { REGISTER_COPY, isAtLeast18, registerErrorField, usernameError } from '@festie/shared/utils';
import { AUTH_COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import type { ProviderSignupPayload } from '@festie/shared/types';
import AppPressable from '../../components/AppPressable';
import AuthField from '../../components/AuthField';
import DobTermsFields, { type DobTermsHandle } from '../../components/DobTermsFields';
import TextField from '../../components/TextField';
import Button from '../../components/Button';
import BrandMark from '../../components/BrandMark';
import BrandWordmark from '../../components/BrandWordmark';
import InviteCard from '../../components/InviteCard';
import GuestLegalFooter from '../../components/GuestLegalFooter';
import { isDiscordSignup, takePendingSignup } from '../../components/ProviderButtons';
import { requestDiscordConsent } from '../../lib/discordConsent';
import { getPendingInvite } from '../../lib/pendingInvite';
import { setReturnTo } from '../../lib/returnTo';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useAnnounceIos } from '../../hooks/useAnnounce';

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary },
  inner: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: t.spacing[6] },
  title: { ...typeStyle('title'), color: t.colors.text.primary, textAlign: 'center', marginBottom: t.spacing[1] },
  body: { ...typeStyle('body'), color: t.colors.text.secondary, textAlign: 'center', marginBottom: t.spacing[6] },
  error: { ...typeStyle('label'), color: t.colors.text.danger, textAlign: 'center', marginBottom: t.spacing[4] },
  label: { ...typeStyle('label', 600), color: t.colors.text.primary, marginBottom: t.spacing[1] },
  inputReadOnly: { backgroundColor: t.colors.bg.secondary, color: t.colors.text.muted },
  hint: { ...typeStyle('caption'), color: t.colors.text.muted, marginTop: -t.spacing[1], marginBottom: t.spacing[3] },
  linkTextAccent: { ...typeStyle('label', 600), color: t.colors.accent.aqua },
  formError: { marginTop: t.spacing[4], marginBottom: 0 },
  button: { marginTop: t.spacing[4] },
  cancelButton: { marginTop: t.spacing[3], alignItems: 'center' as const, justifyContent: 'center' as const, minHeight: 44 },
}));

type Errors = { username?: string; dateOfBirth?: string; tosAccepted?: string };

const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function CompleteSignupScreen() {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { k } = useLocalSearchParams<{ k?: string }>();
  const completeProviderSignup = useAuthStore((s) => s.completeProviderSignup);
  // takePendingSignup deletes the entry, so keep the first read in state across re-renders.
  const [payload] = useState<ProviderSignupPayload | undefined>(() => takePendingSignup(k));
  const [username, setUsername] = useState(payload?.suggestedUsername ?? '');
  const [dob, setDob] = useState<Date | null>(null);
  const [tosAccepted, setTosAccepted] = useState(false);
  // A provider-suggested username that breaks the rules is reported on arrival, not after Finish.
  const [errors, setErrors] = useState<Errors>(() => {
    const rule = payload?.suggestedUsername ? usernameError(payload.suggestedUsername) : null;
    return rule ? { username: rule } : {};
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Changes on every submit so VoiceOver repeats a message that did not change.
  const [attempt, setAttempt] = useState(0);
  const usernameRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reduceMotion = useReduceMotion();
  const dobTermsRef = useRef<DobTermsHandle>(null);
  const dobRef = useRef<HostInstance>(null);
  const tosRef = useRef<HostInstance>(null);
  // Content-space y of the DOB and Terms rows, so an error can scroll its control into view.
  const rowY = useRef({ dob: 0, tos: 0 });
  // Read once: the invite that led here shows on the screen that completes the join.
  const [inviteCode] = useState(getPendingInvite);

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about the first error directly.
  useAnnounceIos(formError ?? errors.username ?? errors.dateOfBirth ?? errors.tosAccepted, attempt);

  const backToLogin = (message: string) => {
    router.replace('/(auth)/login');
    useUIStore.getState().showToast(message, { kind: 'error' });
  };

  // The payload lives in memory only; after an app restart there is nothing to finish.
  useEffect(() => {
    if (!payload) backToLogin(PROVIDER_COPY.signupExpired);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount; backToLogin only calls router and Alert
  }, []);
  if (!payload) return null;

  const pickDob = (d: Date) => {
    setDob(d);
    setErrors((e) => ({ ...e, dateOfBirth: undefined }));
  };

  const toggleTos = () => {
    setTosAccepted((v) => !v);
    setErrors((e) => ({ ...e, tosAccepted: undefined }));
  };

  // DOB and the Terms checkbox are not text inputs: scroll to them and move the screen reader there.
  const focusControl = (field: 'dob' | 'tos') => {
    scrollRef.current?.scrollTo({ y: Math.max(0, rowY.current[field] - t.spacing[6]), animated: !reduceMotion });
    const node = findNodeHandle((field === 'dob' ? dobRef : tosRef).current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  };

  const submit = async () => {
    if (busy) return;
    setAttempt((n) => n + 1);
    const found: Errors = {};
    const name = username.trim();
    const nameRule = name ? usernameError(name) : REGISTER_COPY.usernameRequired;
    if (nameRule) found.username = nameRule;
    if (!dob) found.dateOfBirth = REGISTER_COPY.dobRequired;
    else if (!isAtLeast18(toIso(dob))) found.dateOfBirth = REGISTER_COPY.under18;
    if (!tosAccepted) found.tosAccepted = REGISTER_COPY.tosRequired;
    setErrors(found);
    if (!dob || Object.keys(found).length > 0) {
      if (found.username) usernameRef.current?.focus();
      else focusControl(found.dateOfBirth ? 'dob' : 'tos');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const { emailVerificationSent } = await completeProviderSignup({
        signupToken: payload.signupToken,
        username: name,
        dateOfBirth: toIso(dob),
        tosAccepted: true,
      });
      const sent = emailVerificationSent && payload.email;
      useUIStore.getState().showToast(
        sent ? `${AUTH_COPY.accountCreated}. ${AUTH_COPY.checkEmailToConfirm(payload.email!)}` : AUTH_COPY.accountCreated,
        { kind: 'success', durationMs: sent ? 6000 : undefined },
      );
      // A Discord signup asks right away whether people in party favors may compare this user's picks.
      if (isDiscordSignup(payload)) requestDiscordConsent();
      // A guest who arrived through an invite link finishes that join first.
      const invite = getPendingInvite();
      if (invite) {
        setReturnTo(null);
        router.replace(`/join/${invite}`);
      }
    } catch (err) {
      if (isApiClientError(err) && err.code === 'SIGNUP_EXPIRED') {
        backToLogin(PROVIDER_COPY.signupExpired);
        return;
      }
      const msg = mapErrorToUserMessage(err, AUTH_COPY.createFailed);
      if (registerErrorField(msg) === 'username') {
        setErrors((e) => ({ ...e, username: msg }));
        usernameRef.current?.focus();
      }
      else setFormError(msg);
    } finally {
      setBusy(false);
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
        <BrandMark />
        <BrandWordmark />
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
          {PROVIDER_COPY.finishTitle}
        </Text>
        <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {PROVIDER_COPY.finishBody}
        </Text>

        <InviteCard code={inviteCode} />

        <Text style={styles.label} accessible={false} importantForAccessibility="no">
          {AUTH_COPY.emailLabel}
        </Text>
        <TextField
          style={styles.inputReadOnly}
          // Discord sends no email when it is unverified or absent; "Hidden by Apple" would be wrong there.
          value={payload.email ?? (isDiscordSignup(payload) ? '' : PROVIDER_COPY.privateRelay)}
          editable={false}
          accessibilityLabel={AUTH_COPY.emailLabel}
          accessibilityState={{ disabled: true }}
        />
        {payload.email ? (
          <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {DISCORD_MOBILE_COPY.finishEmailNotice}
          </Text>
        ) : isDiscordSignup(payload) ? (
          <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {DISCORD_MOBILE_COPY.finishNoEmail}
          </Text>
        ) : null}

        <AuthField
          inputRef={usernameRef}
          label={AUTH_COPY.usernameLabel}
          error={errors.username}
          maxLength={30}
          value={username}
          onChangeText={(v) => {
            setUsername(v);
            setErrors((e) => ({ ...e, username: undefined }));
          }}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          textContentType="username"
          returnKeyType="next"
          onBlur={() => {
            const rule = username.trim() ? usernameError(username) : null;
            if (rule) setErrors((e) => ({ ...e, username: rule }));
          }}
          onSubmitEditing={() => dobTermsRef.current?.openDobPicker()}
        />
        <Text style={styles.hint}>{AUTH_COPY.usernameHint}</Text>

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

        {formError ? (
          <Text style={[styles.error, styles.formError]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            {formError}
          </Text>
        ) : null}

        <Button
          label={PROVIDER_COPY.finishButton}
          onPress={submit}
          loading={busy}
          accessibilityState={{ disabled: busy, busy }}
          style={styles.button}
        />

        <AppPressable
          style={styles.cancelButton}
          onPress={() => router.replace('/(auth)/login')}
          accessibilityRole="link"
          accessibilityLabel={AUTH_COPY.cancel}
        >
          <Text style={styles.linkTextAccent}>{AUTH_COPY.cancel}</Text>
        </AppPressable>
        <GuestLegalFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
