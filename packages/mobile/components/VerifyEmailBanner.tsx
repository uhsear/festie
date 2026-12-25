import { useEffect, useLayoutEffect } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useResendVerification, useVerificationSent } from '@festie/shared/hooks';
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

/**
 * Persistent, dismissible nudge for a signed-in user whose email is not confirmed yet. Blocks nothing.
 * It stands down on the More tab, whose card asks the same.
 */
export default function VerifyEmailBanner({ padTop, onActiveChange }: VerifyEmailBannerProps) {
  const t = useTokens();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((st) => st.user);
  const dismissed = useUIStore((st) => st.verifyBannerDismissed);
  const dismiss = useUIStore((st) => st.dismissVerifyBanner);
  const { busy, sent: sentHere, error, resend } = useResendVerification();
  const { sent, cooldown } = useVerificationSent();

  const onMore = usePathname() === '/account';
  const active = shouldShowVerifyEmailBanner(user, dismissed) && !onMore;
  // A layout effect, so the header below takes or gives back the top inset in the same frame.
  useLayoutEffect(() => {
    onActiveChange?.(active);
    return () => onActiveChange?.(false);
  }, [active, onActiveChange]);

  const message = error || (sentHere && user?.email ? ACCOUNT_COPY.verifyBannerSent(user.email) : '');
  // accessibilityLiveRegion is Android-only, so iOS needs an explicit announcement. Only for a send made here:
  // the More card announces its own.
  useEffect(() => {
    if (Platform.OS === 'ios' && message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  if (!active || !user?.email) return null;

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
          // Pressable copies `disabled` into the accessibility state, so the cooldown reads as disabled too.
          disabled={busy || cooldown > 0}
          accessibilityRole="button"
          accessibilityLabel={busy ? ACCOUNT_COPY.verifySending : error ? ACCOUNT_COPY.tryAgain : sent ? ACCOUNT_COPY.verifyResendA11y : ACCOUNT_COPY.verifySendA11y}
          accessibilityState={{ disabled: busy, busy }}
          accessibilityValue={cooldown > 0 ? { text: ACCOUNT_COPY.verifyCooldownA11y(cooldown) } : undefined}
        >
          <Text style={[s.actionText, (busy || cooldown > 0) && { color: t.colors.text.disabled }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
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
  // With less than 200 for the message, the buttons drop to a row under it.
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
    ...typeStyle('label', 400),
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
