import { useEffect, useLayoutEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { shouldShowVerifyEmailBanner } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppPressable from './AppPressable';

interface VerifyEmailBannerProps {
  /** Pad for the status bar. False when a bar above already does. */
  padTop: boolean;
  /** Reports whether the banner is showing, so the chrome applies the top inset once. */
  onActiveChange?: (active: boolean) => void;
}

/** Persistent, dismissible nudge for a signed-in user whose email is not confirmed yet. Blocks nothing. */
export default function VerifyEmailBanner({ padTop, onActiveChange }: VerifyEmailBannerProps) {
  const t = useTokens();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((st) => st.user);
  const resendVerification = useAuthStore((st) => st.resendVerification);
  const dismissed = useUIStore((st) => st.verifyBannerDismissed);
  const dismiss = useUIStore((st) => st.dismissVerifyBanner);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const active = shouldShowVerifyEmailBanner(user, dismissed);
  // A layout effect, so the header below takes or gives back the top inset in the same frame.
  useLayoutEffect(() => {
    onActiveChange?.(active);
    return () => onActiveChange?.(false);
  }, [active, onActiveChange]);

  const message = error || (sent && user?.email ? ACCOUNT_COPY.verifyBannerSent(user.email) : '');
  // accessibilityLiveRegion is Android-only, so iOS needs an explicit announcement.
  useEffect(() => {
    if (Platform.OS === 'ios' && message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  if (!active || !user?.email) return null;

  const resend = async () => {
    setBusy(true);
    setError('');
    try {
      await resendVerification();
      setSent(true);
    } catch (err) {
      setError(mapErrorToUserMessage(err, ACCOUNT_COPY.emailSendFailed));
    } finally {
      setBusy(false);
    }
  };

  // Idle is the short title on one row; the sent and error messages are long and need the room.
  const idle = !error && !sent;
  const pad = idle ? 0 : t.spacing[2];

  return (
    <View style={[s.banner, { paddingTop: (padTop ? insets.top : 0) + pad, paddingBottom: pad }]}>
      <View style={[s.message, idle && s.messageIdle]}>
        <Ionicons
          name={error ? 'alert-circle-outline' : 'mail-unread-outline'}
          size={iconSize.md}
          color={error ? t.colors.text.danger : t.colors.accent.amber}
        />
        <Text
          style={[idle ? s.textIdle : s.text, error ? { color: t.colors.text.danger } : null]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityLiveRegion="polite"
          accessibilityLabel={idle ? ACCOUNT_COPY.verifyBannerBody(user.email) : undefined}
        >
          {error || (idle ? ACCOUNT_COPY.verifyBannerTitle : ACCOUNT_COPY.verifyBannerSent(user.email))}
        </Text>
      </View>
      <View style={s.actions}>
        <AppPressable
          style={s.action}
          onPress={() => void resend()}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={error ? ACCOUNT_COPY.tryAgain : sent ? ACCOUNT_COPY.verifyResendA11y : ACCOUNT_COPY.verifySendA11y}
          accessibilityState={{ disabled: busy, busy }}
        >
          <Text style={[s.actionText, busy && { color: t.colors.text.disabled }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {busy ? ACCOUNT_COPY.verifySending : error ? ACCOUNT_COPY.tryAgain : sent ? ACCOUNT_COPY.verifyResendLink : ACCOUNT_COPY.verifySendLink}
          </Text>
        </AppPressable>
        <AppPressable
          style={s.action}
          onPress={dismiss}
          accessibilityRole="button"
          accessibilityLabel={ACCOUNT_COPY.verifyBannerDismiss}
        >
          <Ionicons name="close" size={iconSize.md} color={t.colors.text.primary} />
        </AppPressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    minHeight: 48,
    backgroundColor: t.colors.bg.secondary,
    borderBottomWidth: 2,
    borderColor: t.colors.accent.amber,
  },
  // 200 wide holds the message in three lines. With less room, the buttons drop to a row under it.
  message: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 200,
    // The basis alone does not wrap the row: the text shrank to a thin column instead.
    minWidth: 200,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  // The short title shares the row with the buttons and wraps beside them at large text.
  messageIdle: { flexBasis: 0, minWidth: 0 },
  actions: {
    flexDirection: 'row',
    marginLeft: 'auto',
    gap: t.spacing[2],
  },
  text: {
    flex: 1,
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  textIdle: {
    flex: 1,
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  action: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
}));
