import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, type TextInputInstance } from 'react-native';
import AppPressable from './AppPressable';
import LiveText from './LiveText';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@festie/shared/hooks';
import { mapErrorToUserMessage, setPassword, withReauth } from '@festie/shared/services';
import { ACCOUNT_COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { PASSWORD_CHANGED_MESSAGE, useAuthStore, useUIStore } from '@festie/shared/stores';
import { PASSWORD_RULES, passwordPolicyError, validateNewPassword } from '@festie/shared/utils';
import Button from './Button';
import PasswordStrengthMeter from './PasswordStrengthMeter';
import { useReauthPrompt } from './admin';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';

/**
 * Password-change form for the Account screen.
 *
 * Wired to the shared useAuth().changePassword → authStore.changePassword,
 * which POSTs /auth/change-password with { currentPassword, newPassword, confirmPassword }.
 * The shared method is fully platform-neutral, so this is just the UI: three
 * secure fields, the shared password policy (PASSWORD_RULES) checked before
 * submit, in-flight spinner, and inline errors.
 */
interface AccountPasswordSectionProps {
  /** null = still loading. The Account screen passes true when the load failed; the server still checks. */
  hasPassword: boolean | null;
  /** Reloads the shared sign-in methods after a password is set. */
  onChanged: () => void;
}

export default function AccountPasswordSection({ hasPassword, onChanged }: AccountPasswordSectionProps) {
  if (hasPassword === null) return null;
  return hasPassword ? <ChangePasswordForm /> : <SetPasswordForm onDone={onChanged} />;
}

type MatchState = 'none' | 'match' | 'mismatch';

// A mismatch shows only once the confirm field is as long as the new password, so typing does not flash an error.
function matchStateOf(next: string, confirm: string): MatchState {
  if (confirm.length === 0) return 'none';
  if (confirm === next) return 'match';
  return confirm.length >= next.length ? 'mismatch' : 'none';
}

/** The match pill and the one Show/Hide switch that reveals every password field in a form. */
function MatchRevealRow({ matchState, reveal, onToggle }: { matchState: MatchState; reveal: boolean; onToggle: () => void }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.metaRow}>
      {matchState === 'match' ? (
        <View style={styles.matchPill}>
          <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.status.verified} style={styles.matchIcon} />
          <LiveText kind="status" style={[styles.matchText, { color: t.colors.status.verified }]}>{ACCOUNT_COPY.passwordsMatch}</LiveText>
        </View>
      ) : matchState === 'mismatch' ? (
        <View style={styles.matchPill}>
          <Ionicons name="close-circle" size={t.iconSize.compact} color={t.colors.text.danger} style={styles.matchIcon} />
          <LiveText style={[styles.matchText, { color: t.colors.text.danger }]}>{ACCOUNT_COPY.passwordsMismatch}</LiveText>
        </View>
      ) : (
        <View />
      )}
      <AppPressable
        onPress={onToggle}
        activeOpacity={0.7}
        hitSlop={8}
        accessibilityRole="switch"
        accessibilityLabel={reveal ? ACCOUNT_COPY.hidePasswords : ACCOUNT_COPY.showPasswords}
        accessibilityState={{ checked: reveal }}
        style={styles.reveal}
      >
        <Ionicons name={reveal ? 'eye-off-outline' : 'eye-outline'} size={t.iconSize.sm} color={t.colors.text.secondary} style={styles.revealIcon} />
        <Text style={styles.revealText}>{reveal ? 'Hide' : 'Show'}</Text>
      </AppPressable>
    </View>
  );
}

/** A provider-only account has no password to change; this adds one (POST /auth/set-password). */
function SetPasswordForm({ onDone }: { onDone: () => void }) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const user = useAuthStore((s) => s.user);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { ask, reauthDialog } = useReauthPrompt();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const confirmRef = useRef<TextInputInstance>(null);

  const problems = validateNewPassword(next, confirm, { username: user?.username, email: user?.email });
  const canSubmit = !problems.password && !problems.confirmPassword;
  const matchState = matchStateOf(next, confirm);

  const submit = async () => {
    if (!canSubmit) {
      setError(problems.password ?? problems.confirmPassword ?? null);
      haptics.warning();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const done = await withReauth(() => setPassword({ newPassword: next, confirmPassword: confirm }), ask);
      if (done === null) return;
      haptics.success();
      useUIStore.getState().showToast(PROVIDER_COPY.passwordSetDone, { kind: 'success' });
      onDone();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, PROVIDER_COPY.setPasswordFailed));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.card}>
      <AppPressable
        style={styles.row}
        onPress={() => setOpen((o) => !o)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.rowIcon}>
          <Ionicons name="key-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{PROVIDER_COPY.setPassword}</Text>
          <Text style={styles.rowHint}>So you can also sign in with a password</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={t.iconSize.action} color={t.colors.text.placeholder} />
      </AppPressable>
      {open ? (
        <View style={styles.form}>
          <Text style={styles.inputLabel}>{ACCOUNT_COPY.newPasswordLabel}</Text>
          <TextInput
            style={styles.input}
            value={next}
            onChangeText={setNext}
            placeholder={ACCOUNT_COPY.newPasswordLabel}
            placeholderTextColor={t.colors.text.placeholder}
            secureTextEntry={!reveal}
            autoCapitalize="none"
            autoComplete="password-new"
            textContentType="newPassword"
            editable={!submitting}
            accessibilityLabel={ACCOUNT_COPY.newPasswordLabel}
            returnKeyType="next"
            onSubmitEditing={() => confirmRef.current?.focus()}
            blurOnSubmit={false}
          />
          <Text style={styles.rowHint}>{PASSWORD_RULES}</Text>
          <PasswordStrengthMeter password={next} username={user?.username} email={user?.email} />
          <Text style={styles.inputLabel}>{ACCOUNT_COPY.confirmPasswordLabel}</Text>
          <TextInput
            ref={confirmRef}
            style={[
              styles.input,
              matchState === 'mismatch' && styles.inputError,
              matchState === 'match' && styles.inputOk,
            ]}
            value={confirm}
            onChangeText={setConfirm}
            placeholder={ACCOUNT_COPY.confirmPasswordLabel}
            placeholderTextColor={t.colors.text.placeholder}
            secureTextEntry={!reveal}
            autoCapitalize="none"
            autoComplete="password-new"
            textContentType="newPassword"
            editable={!submitting}
            accessibilityLabel={ACCOUNT_COPY.confirmPasswordLabel}
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
          />
          <MatchRevealRow matchState={matchState} reveal={reveal} onToggle={() => setReveal((r) => !r)} />
          {error ? <LiveText style={styles.error}>{error}</LiveText> : null}
          <Button
            label={PROVIDER_COPY.setPassword}
            onPress={() => void submit()}
            loading={submitting}
            disabled={offlineMode}
            accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
          />
          {offlineMode ? <Text style={styles.rowHint}>{ACCOUNT_COPY.offlineHint}</Text> : null}
        </View>
      ) : null}
      {reauthDialog}
    </View>
  );
}

function ChangePasswordForm() {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const { changePassword } = useAuth();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const user = useAuthStore((s) => s.user);

  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Transient inline confirmation — a quiet "Saved" beats a modal Alert for a
  // non-destructive success the user can already see worked (matches the avatar
  // section pattern; Alerts are now reserved for destructive confirmations).
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One toggle reveals every field — fewer taps than a per-field eye and the
  // user is changing all three at once anyway.
  const [reveal, setReveal] = useState(false);

  // Refs to chain the three secure fields: current → new → confirm → submit.
  const nextRef = useRef<TextInputInstance>(null);
  const confirmRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    return () => {
      if (savedTimer.current) clearTimeout(savedTimer.current);
    };
  }, []);

  const reset = () => {
    setCurrent('');
    setNext('');
    setConfirm('');
    setError(null);
    setReveal(false);
    setSaved(false);
  };

  const toggle = () => {
    setOpen((prev) => {
      if (prev) reset();
      return !prev;
    });
  };

  const policyError =
    next.length >= 8 ? passwordPolicyError(next, { username: user?.username, email: user?.email }) : null;

  const validate = (): string | null => {
    if (!current) return ACCOUNT_COPY.currentPasswordRequired;
    if (next.length < 8) return ACCOUNT_COPY.newPasswordTooShort;
    if (policyError) return policyError;
    if (next !== confirm) return ACCOUNT_COPY.passwordsMismatch;
    if (next === current) return ACCOUNT_COPY.newPasswordSame;
    return null;
  };

  const submit = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      haptics.warning();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await changePassword({ currentPassword: current, newPassword: next, confirmPassword: confirm });
      haptics.success();
      reset();
      // Keep the card open just long enough to show the inline confirmation,
      // then collapse it so the field state is cleared for next time.
      setSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => {
        setSaved(false);
        setOpen(false);
      }, 3000);
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, ACCOUNT_COPY.changePasswordFailed));
    } finally {
      setSubmitting(false);
    }
  };

  const matchState = matchStateOf(next, confirm);

  return (
    <View style={styles.card}>
      <AppPressable
        style={styles.row}
        onPress={toggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.rowIcon}>
          <Ionicons name="key-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{ACCOUNT_COPY.changePasswordTitle}</Text>
          <Text style={styles.rowHint}>{ACCOUNT_COPY.changePasswordHint}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={t.iconSize.action} color={t.colors.text.placeholder} />
      </AppPressable>

      {open ? (
        <View style={styles.form}>
          <Text style={styles.inputLabel}>{ACCOUNT_COPY.currentPasswordLabel}</Text>
          <TextInput
            style={styles.input}
            value={current}
            onChangeText={setCurrent}
            placeholder={ACCOUNT_COPY.currentPasswordLabel}
            placeholderTextColor={t.colors.text.placeholder}
            secureTextEntry={!reveal}
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            editable={!submitting}
            accessibilityLabel={ACCOUNT_COPY.currentPasswordLabel}
            returnKeyType="next"
            onSubmitEditing={() => nextRef.current?.focus()}
            blurOnSubmit={false}
          />

          <Text style={styles.inputLabel}>{ACCOUNT_COPY.newPasswordLabel}</Text>
          <TextInput
            ref={nextRef}
            style={styles.input}
            value={next}
            onChangeText={setNext}
            placeholder={ACCOUNT_COPY.newPasswordLabel}
            placeholderTextColor={t.colors.text.placeholder}
            secureTextEntry={!reveal}
            autoCapitalize="none"
            autoComplete="password-new"
            textContentType="newPassword"
            editable={!submitting}
            accessibilityLabel={ACCOUNT_COPY.newPasswordLabel}
            returnKeyType="next"
            onSubmitEditing={() => confirmRef.current?.focus()}
            blurOnSubmit={false}
          />

          <Text style={styles.rowHint}>{PASSWORD_RULES}</Text>
          {policyError && policyError !== error ? <LiveText style={styles.error}>{policyError}</LiveText> : null}

          <PasswordStrengthMeter password={next} username={user?.username} email={user?.email} />

          <Text style={styles.inputLabel}>{ACCOUNT_COPY.confirmPasswordLabel}</Text>
          <TextInput
            ref={confirmRef}
            style={[
              styles.input,
              matchState === 'mismatch' && styles.inputError,
              matchState === 'match' && styles.inputOk,
            ]}
            value={confirm}
            onChangeText={setConfirm}
            placeholder={ACCOUNT_COPY.confirmPasswordLabel}
            placeholderTextColor={t.colors.text.placeholder}
            secureTextEntry={!reveal}
            autoCapitalize="none"
            autoComplete="password-new"
            textContentType="newPassword"
            editable={!submitting}
            accessibilityLabel={ACCOUNT_COPY.confirmPasswordLabel}
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
          />

          <MatchRevealRow matchState={matchState} reveal={reveal} onToggle={() => setReveal((r) => !r)} />

          {error ? <LiveText style={styles.error}>{error}</LiveText> : null}

          {saved ? (
            <View style={styles.savedRow}>
              <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.status.verified} style={styles.savedIcon} />
              <LiveText kind="status" style={styles.savedText}>{PASSWORD_CHANGED_MESSAGE}</LiveText>
            </View>
          ) : null}

          <Button
            label={ACCOUNT_COPY.updatePassword}
            onPress={() => void submit()}
            loading={submitting}
            disabled={offlineMode}
            accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
          />
          {offlineMode ? <Text style={styles.rowHint}>{ACCOUNT_COPY.offlineHint}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowIcon: {
    width: 24,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  form: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[4],
    gap: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
    paddingTop: t.spacing[3],
  },
  inputLabel: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  input: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    backgroundColor: t.colors.bg.primary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    minHeight: 48,
  },
  inputError: {
    borderColor: t.colors.accent.coral,
  },
  inputOk: {
    borderColor: t.colors.aquaAlpha[40],
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: -t.spacing[1],
  },
  matchPill: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  matchIcon: {
    marginRight: 4,
  },
  matchText: {
    ...typeStyle('caption'),
  },
  reveal: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: t.spacing[1],
  },
  revealIcon: {
    marginRight: 4,
  },
  revealText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: -t.spacing[1],
  },
  savedIcon: {
    marginRight: 4,
  },
  savedText: {
    ...typeStyle('caption'),
    color: t.colors.status.verified,
  },
}));
