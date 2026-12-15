import { useEffect, useRef, useState } from 'react';
import { View, Text, ActivityIndicator, AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import AppPressable from './AppPressable';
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
const RESEND_COOLDOWN_S = 30;

export default function AccountEmailVerifySection() {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const user = useAuthStore((s) => s.user);
  const resendVerification = useAuthStore((s) => s.resendVerification);
  const offlineMode = useUIStore((s) => s.offlineMode);

  const [submitting, setSubmitting] = useState(false);
  // Throttle resends with a visible countdown so an impatient tap-tap-tap
  // doesn't spam the endpoint — and the user gets honest "sent" feedback.
  const [cooldown, setCooldown] = useState(0);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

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

  const startCooldown = () => {
    setCooldown(RESEND_COOLDOWN_S);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  };

  const handleResend = async () => {
    if (submitting || cooldown > 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await resendVerification();
      haptics.success();
      setSent(true);
      startCooldown();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, ACCOUNT_COPY.verifySendFailedShort));
    } finally {
      setSubmitting(false);
    }
  };

  const disabled = submitting || cooldown > 0 || offlineMode;
  const buttonLabel = submitting ? '' : cooldown > 0 ? `${cooldown}s` : sent ? ACCOUNT_COPY.verifyResendLink : ACCOUNT_COPY.verifySendLink;

  return (
    <View style={styles.card}>
      <View style={styles.accentBar} />
      <View style={styles.inner}>
        <View style={styles.row}>
          <View style={styles.rowIcon}>
            <Ionicons name="mail-unread-outline" size={t.iconSize.md} color={t.colors.accent.amber} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>{ACCOUNT_COPY.verifyCardTitle}</Text>
            <Text style={styles.rowHint} numberOfLines={3}>
              {user.email}
            </Text>
          </View>
          <AppPressable
            style={[styles.resend, disabled && styles.resendDisabled]}
            onPress={() => void handleResend()}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={sent ? ACCOUNT_COPY.verifyResendA11y : ACCOUNT_COPY.verifySendA11y}
            accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
            accessibilityValue={cooldown > 0 ? { text: ACCOUNT_COPY.verifyCooldownA11y(cooldown) } : undefined}
            accessibilityState={{ disabled }}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={t.colors.text.onLightAccent} />
            ) : (
              <Text style={styles.resendText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {buttonLabel}
              </Text>
            )}
          </AppPressable>
        </View>

        {sent && !error ? (
          <View style={styles.notice}>
            <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.status.verified} style={styles.noticeIcon} />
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
  card: {
    flexDirection: 'row',
    backgroundColor: t.colors.bg.secondary,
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
    backgroundColor: t.colors.accent.aqua,
    borderRadius: t.radii.pill,
    minHeight: 44,
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
  },
  resendDisabled: {
    opacity: 0.55,
  },
  resendText: {
    ...typeStyle('label'),
    color: t.colors.text.onLightAccent,
  },
}));
