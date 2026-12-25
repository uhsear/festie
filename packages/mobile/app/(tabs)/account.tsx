import { useCallback, useRef, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator, RefreshControl, Platform, KeyboardAvoidingView, type ScrollViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter, useScrollToTop } from 'expo-router';
import { unregisterPushOnSignOut } from '../../hooks/useMobilePush';
import { askSignOut } from '../../lib/askSignOut';
import { endShareBeforeSignOut } from '../../lib/backgroundShare';
import { ACCOUNT_COPY, ACCOUNT_SECTIONS, COPY } from '@festie/shared/constants';
import type { AccountSectionId } from '@festie/shared/constants';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import ScreenHeader from '../../components/ScreenHeader';
import AppPressable from '../../components/AppPressable';
import LinkRow from '../../components/settings/LinkRow';
import AccountIdentityCard from '../../components/AccountIdentityCard';
import AccountEmailVerifySection from '../../components/AccountEmailVerifySection';
import AccountDangerSection from '../../components/AccountDangerSection';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import { useHaptics } from '../../hooks/useHaptics';
import { useIdentities } from '../../hooks/useIdentities';
import { APP_VERSION_TEXT } from '../../lib/appVersion';
import DeferUntilFocused from '../../components/DeferUntilFocused';
import { accountSectionStyles } from '../../components/account/styles';

/** The sections that get a row here. The identity card opens Account; Sign out and Delete account stay on this screen. */
const ROW_ICON: Partial<Record<AccountSectionId, keyof typeof Ionicons.glyphMap>> = {
  notifications: 'notifications-outline',
  privacy: 'shield-checkmark-outline',
  offline: 'cloud-offline-outline',
  appearance: 'contrast-outline',
  festivals: 'musical-notes-outline',
  help: 'help-circle-outline',
  admin: 'speedometer-outline',
};

const pathOf = (id: AccountSectionId) => (id === 'admin' ? '/admin' : (`/settings/${id}` as const));

/**
 * The More tab: the identity card (opens Account), one row per other settings page, Sign out and Delete account.
 *
 * The rows follow ACCOUNT_SECTIONS, the list that web renders as one page, so the two apps
 * cannot drift. Each row opens app/settings/[section].tsx, except Admin, which opens /admin.
 */
function AccountScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const haptics = useHaptics();
  // Bottom inset keeps the version line clear of the iPhone home indicator.
  const insets = useSafeAreaInsets();

  // Admin entry is gated on the derived isAdmin flag (role-based).
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const offlineMode = useUIStore((s) => s.offlineMode);

  const [loggingOut, setLoggingOut] = useState(false);
  const [asking, setAsking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { identities, identitiesStatus, refreshIdentities } = useIdentities();

  const scrollRef = useRef<ScrollViewInstance>(null);
  // The header comes before the list, so iOS does not find the list itself on a second tap of the tab.
  useScrollToTop(scrollRef);

  // Other screens link here with ?section=<id> ("Turn off in More"). Open it once, then drop the param.
  const { section: pendingSection } = useLocalSearchParams<{ section?: string }>();
  useFocusEffect(
    useCallback(() => {
      if (!pendingSection) return;
      router.setParams({ section: undefined });
      const section = ACCOUNT_SECTIONS.find((s) => s.id === pendingSection);
      if (!section) return;
      if (section.id === 'account' || ROW_ICON[section.id]) router.push(pathOf(section.id));
      else scrollRef.current?.scrollToEnd();
    }, [pendingSection, router]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    haptics.tap();
    try {
      // checkSession refreshes user.emailVerified, which only changes on /auth/me.
      await Promise.all([useAuthStore.getState().checkSession(), refreshIdentities()]);
    } catch {
      // best-effort refresh — Delete account surfaces its own error/retry.
    } finally {
      setRefreshing(false);
    }
  }, [haptics, refreshIdentities]);

  const confirmLogout = () => {
    haptics.warning();
    // The row waits with its spinner while the question looks for a check-in timer, so a second tap opens no second one.
    setAsking(true);
    void askSignOut(() => void handleLogout()).finally(() => setAsking(false));
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await endShareBeforeSignOut();
      // The stop request can find the session already ran out; push cleanup would then drop a token the server still holds.
      if (useAuthStore.getState().userToken) await unregisterPushOnSignOut();
      await logout();
      router.replace('/(auth)/login');
    } catch {
      // logout clears local state even if the network call fails; still route out.
      router.replace('/(auth)/login');
    } finally {
      setLoggingOut(false);
    }
  };

  // A signed-out visitor is redirected to sign-in by AuthGate; draw nothing so the settings rows never flash.
  if (!user) return null;

  const rows = ACCOUNT_SECTIONS.filter((s) => ROW_ICON[s.id] && (!('adminOnly' in s) || isAdmin));

  return (
    // iOS: automaticallyAdjustKeyboardInsets on the ScrollView lifts the focused field (it is iOS-only).
    // Android is edge-to-edge, so the window does not resize; behavior='height' is meant to shrink the
    // list above the keyboard (as the sign-in screens do). Not yet verified on-device under NativeTabs.
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'android' ? 'height' : undefined} testID="account-screen">
      <ScreenHeader title={ACCOUNT_COPY.title} />

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(t.spacing[6], insets.bottom + t.spacing[2]) }]}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={t.colors.accent.aqua}
            colors={[t.colors.accent.aqua]}
            progressBackgroundColor={t.colors.bg.secondary}
          />
        }
      >
        <AccountIdentityCard />
        <AccountEmailVerifySection />

        {offlineMode ? (
          <View style={styles.offlineNote} accessible accessibilityLiveRegion="polite">
            <Ionicons name="cloud-offline-outline" size={t.iconSize.compact} color={t.colors.accent.amber} accessible={false} importantForAccessibility="no" />
            <Text style={styles.offlineNoteText}>{ACCOUNT_COPY.offlineNote}</Text>
          </View>
        ) : null}

        <View style={styles.card}>
          {rows.map((s, i) => (
            <LinkRow
              key={s.id}
              divider={i > 0}
              icon={ROW_ICON[s.id]!}
              title={s.label}
              onPress={() => {
                haptics.tap();
                router.push(pathOf(s.id));
              }}
              testID={`account-row-${s.id}`}
            />
          ))}
        </View>

        <View style={styles.signOutCard}>
          <AccountDangerSection
            hasPassword={identities?.hasPassword ?? true}
            identitiesStatus={identitiesStatus}
            onRetryIdentities={() => void refreshIdentities()}
            onOpened={() => scrollRef.current?.scrollToEnd()}
            onDeleted={() => {
              void unregisterPushOnSignOut();
              router.replace('/(auth)/login');
            }}
          >
            <AppPressable
              style={styles.row}
              onPress={confirmLogout}
              disabled={loggingOut || asking}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={COPY.auth.signOut}
              accessibilityHint={ACCOUNT_COPY.signOutAccountHint}
              accessibilityState={{ disabled: loggingOut || asking, busy: loggingOut || asking }}
            >
              <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Ionicons name="log-out-outline" size={t.iconSize.md} color={t.colors.text.danger} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.signOutText}>{COPY.auth.signOut}</Text>
              </View>
              {loggingOut || asking ? (
                <ActivityIndicator size="small" color={t.colors.text.danger} accessibilityRole="progressbar" accessibilityLabel={loggingOut ? ACCOUNT_COPY.signingOut : undefined} />
              ) : null}
            </AppPressable>
          </AccountDangerSection>
        </View>

        {/* App version footer — a quiet build stamp for support/debugging. */}
        {APP_VERSION_TEXT ? (
          <Text style={styles.version} accessibilityLabel={ACCOUNT_COPY.versionLine('app', APP_VERSION_TEXT)}>
            {ACCOUNT_COPY.versionLine('app', APP_VERSION_TEXT)}
          </Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((t) => ({
  ...accountSectionStyles(t),
  container: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  scroll: {
    // Centered, capped content width so cards don't span edge-to-edge on
    // tablets / large screens. On phones (< 600pt) this is a no-op and the
    // content simply fills the available width.
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[6],
    gap: t.spacing[4],
  },
  card: {
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  // Extra space marks a new group, so Sign out does not read as one of the pages above.
  signOutCard: {
    marginTop: t.spacing[4],
  },
  rowBody: {
    flex: 1,
  },
  signOutText: {
    ...typeStyle('body'),
    color: t.colors.text.danger,
  },
  // Neutral status row: amber on the icon only (DESIGN.md offline pattern).
  offlineNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
  },
  offlineNoteText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    flex: 1,
  },
  version: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textAlign: 'center',
    marginTop: t.spacing[2],
  },
}));

export default function AccountTab() {
  // A guest has nothing to refresh here, so only a signed-in user warms the tab up.
  const signedIn = useAuthStore((s) => !!s.user);
  return (
    <DeferUntilFocused warmUp={signedIn}>
      <AccountScreen />
    </DeferUntilFocused>
  );
}
