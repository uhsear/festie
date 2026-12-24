import { useEffect } from 'react';
import { View, Text, AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useResendVerification, useVerificationSent } from '@festie/shared/hooks';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { accountSectionStyles } from './account/styles';
import Button from './Button';
import LiveText from './LiveText';

/**
 * Email-verification status + resend action for the Account screen.
 *
 * Renders only when the signed-in user has an email on file that is not yet
 * verified. Email is OPTIONAL at signup, so this is a soft status indicator —
 * there is no lockout. Adding or changing the email lives in AccountEmailSection. Wired to the shared authStore.resendVerification action,
 * which POSTs /auth/resend-verification (authenticated). Mirrors web's
 * UserMenuAccountSection resend button.
 */
export default function AccountEmailVerifySection() {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const largeText = useLargeText();
  const user = useAuthStore((s) => s.user);
  const offlineMode = useUIStore((s) => s.offlineMode);

  const { busy: submitting, error, resend } = useResendVerification(ACCOUNT_COPY.verifySendFailedShort, (ok) =>
    ok ? haptics.success() : haptics.warning(),
  );
  // Throttle resends with a visible countdown so an impatient tap-tap-tap
  // doesn't spam the endpoint — and the user gets honest "sent" feedback.
  const { sent, cooldown } = useVerificationSent();

  // Verifying on another device changes the server, not this store. Re-read the
  // session whenever the app returns to the foreground while the card is showing.
  const needsVerify = !!user?.email && !user.emailVerified;
  useEffect(() => {
    if (!needsVerify) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void useAuthStore.getState().checkSession();
    });
    return () => sub.remove();
  }, [needsVerify]);

  // Soft indicator only — hidden entirely for email-less or already-verified users.
  if (!user?.email || user.emailVerified) return null;

  const handleResend = () => {
    if (submitting || cooldown > 0) return;
    void resend();
  };

  const disabled = submitting || cooldown > 0 || offlineMode;
  const buttonLabel = cooldown > 0 ? `${cooldown}s` : sent ? ACCOUNT_COPY.verifyResendLink : ACCOUNT_COPY.verifySendLink;

  return (
    <View style={styles.card}>
      <View style={styles.accentBar} />
      <View style={styles.inner}>
        <View style={[styles.row, largeText && styles.rowWrap]}>
          <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Ionicons name="mail-unread-outline" size={t.iconSize.md} color={t.colors.accent.amber} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>{ACCOUNT_COPY.verifyCardTitle}</Text>
            <Text style={styles.rowHint} numberOfLines={3}>
              {user.email}
            </Text>
          </View>
          <Button
            label={buttonLabel}
            size="sm"
            style={[styles.resend, largeText && styles.resendBelow]}
            onPress={handleResend}
            loading={submitting}
            disabled={disabled}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityLabel={sent ? ACCOUNT_COPY.verifyResendA11y : ACCOUNT_COPY.verifySendA11y}
            accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
            accessibilityValue={cooldown > 0 ? { text: ACCOUNT_COPY.verifyCooldownA11y(cooldown) } : undefined}
          />
        </View>

        {sent && !error ? (
          <View style={styles.notice}>
            <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.status.verified} style={styles.noticeIcon} accessible={false} importantForAccessibility="no" />
            <LiveText kind="status" style={styles.noticeText}>{ACCOUNT_COPY.verifyCardSent}</LiveText>
          </View>
        ) : (
          <Text style={styles.subHint}>{ACCOUNT_COPY.verifyCardHint}</Text>
        )}

        {error ? (
          <LiveText style={styles.error}>{error}</LiveText>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  ...accountSectionStyles(t),
  card: {
    flexDirection: 'row',
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.amberAlpha[20],
    overflow: 'hidden',
  },
  // Left accent rail marks this as an actionable nudge without shouting.
  accentBar: {
    width: 3,
    backgroundColor: t.colors.accent.amber,
  },
  inner: {
    flex: 1,
    paddingBottom: t.spacing[3],
  },
  subHint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    paddingHorizontal: t.spacing[4],
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: t.spacing[4],
  },
  noticeIcon: {
    marginRight: t.spacing[1],
  },
  noticeText: {
    ...typeStyle('caption'),
    color: t.colors.status.verified,
    flexShrink: 1,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[1],
  },
  resend: {
    minWidth: 72,
  },
  rowWrap: {
    flexWrap: 'wrap',
  },
  // On its own line, so a long address keeps the width of the card.
  resendBelow: {
    flexBasis: '100%',
  },
}));
