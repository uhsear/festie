import { useRef, useState } from 'react';
import { View, Text, type TextInputInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { isValidEmail } from '@festie/shared/utils';
import { mapErrorToUserMessage, withReauth } from '@festie/shared/services';
import Button from './Button';
import { useReauthPrompt } from './admin';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useFormShown } from '../hooks/useFormShown';
import { useHaptics } from '../hooks/useHaptics';
import { accountSectionStyles } from './account/styles';
import AppPressable from './AppPressable';
import TextField from './TextField';
import LiveText from './LiveText';

interface AccountEmailSectionProps {
  hasPassword: boolean;
  /** Hairline above the row, for stacked rows in one card. */
  divider?: boolean;
  /** Called once each time the form opens, so the page can scroll it into view. */
  onFormShown?: () => void;
}

/**
 * Add or change the account email from the Account screen.
 *
 * Calls authStore.requestEmailChange (POST /account/email). The server mails a
 * link to the new address; the login email changes only when that link opens,
 * so the user object here stays the same after a successful send.
 *
 * A provider-only account (hasPassword false) has no password field: the request runs
 * through withReauth, so the user confirms with Google or Apple instead.
 */
export default function AccountEmailSection({ hasPassword, divider, onFormShown }: AccountEmailSectionProps) {
  const t = useTokens();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const styles = useStyles();
  const haptics = useHaptics();
  const user = useAuthStore((s) => s.user);
  const { ask, reauthDialog } = useReauthPrompt();

  const [open, setOpen] = useState(false);
  const onFormLayout = useFormShown(open, onFormShown);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneText, setDoneText] = useState<string | null>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  const current = user?.email ?? null;

  const toggle = () => {
    if (!open) setDoneText(null);
    setEmail('');
    setPassword('');
    setError(null);
    setOpen(!open);
  };

  const validate = (): string | null => {
    const clean = email.trim();
    if (!isValidEmail(clean)) return ACCOUNT_COPY.emailInvalid;
    // While a change is pending, sending the current address cancels it.
    if (current && !user?.pendingEmail && clean.toLowerCase() === current.toLowerCase()) return ACCOUNT_COPY.emailSame;
    if (hasPassword && !password) return ACCOUNT_COPY.emailPasswordRequired;
    return null;
  };

  const submit = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      haptics.warning();
      return;
    }
    const clean = email.trim();
    setSubmitting(true);
    setError(null);
    try {
      const send = () => useAuthStore.getState().requestEmailChange(clean, hasPassword ? password : undefined);
      const done = hasPassword ? await send() : await withReauth(send, ask);
      if (done === null) return;
      haptics.success();
      setEmail('');
      setPassword('');
      setOpen(false);
      // validate() lets the current address through only while a change is pending, and then it cancels that change.
      setDoneText(clean.toLowerCase() === current?.toLowerCase() ? ACCOUNT_COPY.emailCancelled : ACCOUNT_COPY.emailSent(clean));
      await useAuthStore.getState().checkSession();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, ACCOUNT_COPY.emailSendFailed));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={divider && styles.divider}>
      <AppPressable
        style={styles.row}
        onPress={toggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${ACCOUNT_COPY.emailLabel}: ${current ?? ACCOUNT_COPY.emailNotSet}. ${
          current ? ACCOUNT_COPY.emailChange : ACCOUNT_COPY.emailAdd
        }`}
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="mail-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{ACCOUNT_COPY.emailLabel}</Text>
          <Text style={styles.rowHint} numberOfLines={1} ellipsizeMode="middle">
            {current ?? ACCOUNT_COPY.emailNotSet}
          </Text>
        </View>
        {current ? null : <Text style={styles.action}>{ACCOUNT_COPY.emailAdd}</Text>}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={t.iconSize.action} color={t.colors.text.placeholder} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      </AppPressable>

      {!current && !open ? <Text style={styles.prompt}>{ACCOUNT_COPY.emailAddPrompt}</Text> : null}

      {doneText && !open ? (
        <View style={styles.notice}>
          <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.status.verified} style={styles.noticeIcon} accessible={false} importantForAccessibility="no" />
          <LiveText kind="status" style={styles.noticeText}>{doneText}</LiveText>
        </View>
      ) : null}

      {user?.pendingEmail && !doneText && !open ? (
        <View style={styles.notice}>
          <Text style={styles.rowHint}>
            {ACCOUNT_COPY.emailPending(user.pendingEmail)}
            {current ? ` ${ACCOUNT_COPY.emailPendingCancel}` : ''}
          </Text>
        </View>
      ) : null}

      {open ? (
        <View style={styles.form} onLayout={onFormLayout}>
          <View>
            <TextField
              label={ACCOUNT_COPY.emailNewLabel}
              style={styles.emailInput}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              editable={!submitting}
              returnKeyType={hasPassword ? 'next' : 'go'}
              onSubmitEditing={() => (hasPassword ? passwordRef.current?.focus() : void submit())}
              blurOnSubmit={!hasPassword}
            />
          </View>
          {hasPassword ? (
            <View>
              <TextField
                label={ACCOUNT_COPY.emailCurrentPasswordLabel}
                inputRef={passwordRef}
                rowStyle={styles.emailInput}
                value={password}
                onChangeText={setPassword}
                reveal
                autoCapitalize="none"
                autoComplete="current-password"
                textContentType="password"
                editable={!submitting}
                returnKeyType="go"
                onSubmitEditing={() => void submit()}
              />
            </View>
          ) : null}
          <Text style={styles.rowHint}>{ACCOUNT_COPY.emailExplainer}</Text>

          {error ? <LiveText style={styles.error}>{error}</LiveText> : null}

          <Button
            label={ACCOUNT_COPY.emailSendLink}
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

const useStyles = makeStyles((t) => ({
  ...accountSectionStyles(t),
  divider: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
  action: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  prompt: {
    ...typeStyle('caption'),
    color: t.colors.accent.amber,
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
  noticeIcon: {
    marginRight: t.spacing[1],
  },
  noticeText: {
    ...typeStyle('caption'),
    color: t.colors.status.verified,
    flexShrink: 1,
  },
  emailInput: {
    marginBottom: 0,
    minHeight: 48,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
}));
