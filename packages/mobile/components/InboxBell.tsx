import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useInboxStore, selectInboxUnread } from '@festie/shared/stores';
import { INBOX_COPY, inboxBadgeLabel } from '@festie/shared/constants';
import { makeStyles, useLargeText, useTokens } from '../hooks/useTokens';
import AppPressable from './AppPressable';
import CountBadge from './CountBadge';

/** Header bell: opens the inbox and shows the unread count. Renders nothing for guests. */
export default function InboxBell() {
  const t = useTokens();
  const styles = useStyles();
  const largeText = useLargeText();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const unread = useInboxStore(selectInboxUnread);
  if (!user) return null;
  const label = inboxBadgeLabel(unread);
  return (
    <AppPressable
      onPress={() => router.push('/inbox')}
      accessibilityRole="button"
      accessibilityLabel={unread > 0 ? INBOX_COPY.bellLabelUnread(unread) : INBOX_COPY.bellLabel}
      style={styles.hit}
      borderless
    >
      <View>
        <Ionicons name="notifications-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        {label ? (
          <CountBadge
            style={[styles.countBadge, largeText && styles.countBadgeLarge]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {label}
          </CountBadge>
        ) : null}
      </View>
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  hit: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadge: {
    position: 'absolute',
    top: -10,
    // From the left, so "9+" grows away from the bell. The ring in the ground colour parts the disc from the bell.
    left: 10,
    minWidth: 24,
    minHeight: 24,
    paddingHorizontal: 2,
    borderWidth: 2,
    borderColor: t.colors.bg.primary,
  },
  // The count grows as tall as the bell, so it sits beside the bell instead of over its right half.
  countBadgeLarge: {
    left: 18,
  },
}));
