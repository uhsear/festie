import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator, Alert, RefreshControl, Linking, Platform, KeyboardAvoidingView, AccessibilityInfo, findNodeHandle, type HostInstance, type ScrollViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Updates from 'expo-updates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useMobilePush, unregisterPushOnSignOut } from '../../hooks/useMobilePush';
import { useAuth } from '@festie/shared/hooks';
import { buildSupportMailto } from '@festie/shared/utils';
import {
  ACCOUNT_COPY,
  ACCOUNT_SECTIONS,
  COPY,
  INTRO_REPLAY_COPY,
  GUEST_LEGAL_COPY,
  SUPPORT_EMAIL,
  THEME_MODE_OPTIONS,
} from '@festie/shared/constants';
import type { AccountSectionId } from '@festie/shared/constants';
import { listIdentities } from '@festie/shared/services';
import type { IdentitySummary } from '@festie/shared/types';
import { themeModeOf, useAuthStore, useNotificationPrefsStore, useUIStore } from '@festie/shared/stores';
import ScreenHeader from '../../components/ScreenHeader';
import { openPage } from '../../components/GuestLegalFooter';
import { CONCEPT_IONICON } from '../../lib/conceptIcons';
import AppPressable from '../../components/AppPressable';
import SectionLabel from '../../components/SectionLabel';
import AccountIdentityCard from '../../components/AccountIdentityCard';
import AppSwitch from '../../components/AppSwitch';
import { LowPowerToggle } from '../../components/LowPowerControls';
import AccountDisplayNameSection from '../../components/AccountDisplayNameSection';
import AccountPaymentHandlesSection from '../../components/AccountPaymentHandlesSection';
import AccountPrivacySection from '../../components/AccountPrivacySection';
import AccountPublicScheduleSection from '../../components/AccountPublicScheduleSection';
import AccountPasswordSection from '../../components/AccountPasswordSection';
import AccountSignInMethodsSection from '../../components/AccountSignInMethodsSection';
import AccountEmailVerifySection from '../../components/AccountEmailVerifySection';
import AccountEmailSection from '../../components/AccountEmailSection';
import AccountDevicesSection from '../../components/AccountDevicesSection';
import AccountNotificationsSection from '../../components/AccountNotificationsSection';
import AccountNotificationPrefsSection from '../../components/AccountNotificationPrefsSection';
import AccountHistorySection from '../../components/AccountHistorySection';
import AccountDataSection from '../../components/AccountDataSection';
import AccountDangerSection from '../../components/AccountDangerSection';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import { useHaptics } from '../../hooks/useHaptics';
import DeferUntilFocused from '../../components/DeferUntilFocused';

const JUMP_TO_LABEL = 'Jump to';

/**
 * Account screen — mirrors packages/web/src/routes/account.tsx.
 *
 * Renders ACCOUNT_SECTIONS in order (the same list web renders), so the two
 * pages cannot drift. Above the list sits the identity card, which owns the one
 * avatar (tap to change, Remove photo when set).
 *
 * Display-name change and account deletion are wired to platform-neutral shared
 * actions (authStore.updateDisplayName / authStore.deleteAccount) via dedicated
 * sections. The username is the permanent @handle and is not user-editable.
 *
 * Data export (GDPR) is wired via AccountDataSection (GET /account/export →
 * expo-file-system + expo-sharing).
 *
 * Push notifications are wired via AccountNotificationsSection (FCM token →
 * POST /notifications/token). Requires a real build — Expo Go can't obtain an
 * FCM device token.
 *
 * Security holds the email (add or change), the verify nudge, the password
 * form and the signed-in devices list.
 *
 * Help and legal replays the first-run intro in a modal, opens a support mail
 * draft with the app version, update id and device, and links Terms, Privacy
 * and the third-party notices. The footer shows the version and OTA update id.
 */
function AccountScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const push = useMobilePush();
  const haptics = useHaptics();
  // Bottom inset keeps the Danger Zone clear of the iPhone home indicator.
  const insets = useSafeAreaInsets();

  // Admin entry is gated on the derived isAdmin flag (role-based).
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const user = useAuthStore((s) => s.user);
  // Logout is exposed via the shared useAuth hook per the contract.
  const { logout } = useAuth();

  // Theme choice: persisted device preference. `theme` is what is painted;
  // themeModeOf adds the "Match system" state on top of it.
  const theme = useUIStore((s) => s.theme);
  const followSystemTheme = useUIStore((s) => s.followSystemTheme);
  const themeMode = themeModeOf({ theme, followSystemTheme });
  const setThemeMode = useUIStore((s) => s.setThemeMode);
  const hapticsEnabled = useUIStore((s) => s.hapticsEnabled);
  const setHapticsEnabled = useUIStore((s) => s.setHapticsEnabled);
  // Binaries built before userInterfaceStyle became 'automatic' force dark, so the OS scheme
  // cannot be read there. Hide "Match system" on those until they are rebuilt.
  const canMatchSystem = Constants.expoConfig?.userInterfaceStyle === 'automatic';
  const offlineMode = useUIStore((s) => s.offlineMode);

  const [loggingOut, setLoggingOut] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Section tops inside the scroll content (filled by onLayout) so the jump row can scroll to them.
  const sectionTops = useRef<Record<string, number>>({});
  const sectionHeads = useRef<Record<string, HostInstance | null>>({});
  const scrollToSection = useCallback((id: string) => {
    scrollRef.current?.scrollTo({ y: sectionTops.current[id] ?? 0 });
    // Scrolling alone leaves the screen reader on the jump chip; move it to the heading.
    const node = sectionHeads.current[id];
    const handle = node ? findNodeHandle(node) : null;
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  }, []);
  const jumpTo = (id: string) => {
    haptics.tap();
    scrollToSection(id);
  };
  // Other screens link here with ?section=<id> ("Turn on in More"). Scroll once the section has a measured top, then drop the param.
  const { section: sectionParam } = useLocalSearchParams<{ section?: string }>();
  const pendingSection = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!sectionParam) return;
      if (sectionTops.current[sectionParam] !== undefined) scrollToSection(sectionParam);
      else pendingSection.current = sectionParam;
      router.setParams({ section: undefined });
    }, [sectionParam, scrollToSection, router]),
  );
  // Pull-to-refresh: a bump signal re-pulls the History card, and we reload
  // notification prefs in parallel so a swipe refreshes everything live.
  const [refreshing, setRefreshing] = useState(false);
  const [historyReload, setHistoryReload] = useState(0);

  // One copy of the sign-in methods for every section that reads hasPassword, so setting a
  // password or linking a provider updates them all.
  const [identities, setIdentities] = useState<IdentitySummary | null>(null);
  const [identitiesLoaded, setIdentitiesLoaded] = useState(false);
  const [identitiesFailed, setIdentitiesFailed] = useState(false);
  const refreshIdentities = useCallback(
    () =>
      listIdentities()
        .then((next) => {
          setIdentities(next);
          setIdentitiesFailed(false);
        }, () => {
          // Sign-in methods and Danger zone show a retry; the other sections keep the password flows, which the server checks.
          setIdentitiesFailed(true);
        })
        .finally(() => setIdentitiesLoaded(true)),
    [],
  );
  const identitiesStatus = !identitiesLoaded ? 'loading' : identitiesFailed ? 'error' : 'ready';
  useEffect(() => {
    void refreshIdentities();
  }, [refreshIdentities]);

  const appVersion = Constants.expoConfig?.version ?? null;
  const versionText = appVersion
    ? Updates.updateId && !Updates.isEmbeddedLaunch
      ? `v${appVersion} · update ${Updates.updateId.slice(0, 8)}`
      : `v${appVersion}`
    : null;

  const contactSupport = () => {
    haptics.tap();
    const device = [Device.manufacturer, Device.modelName, Platform.OS, Device.osVersion].filter(Boolean).join(' ');
    const url = buildSupportMailto({
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      version: versionText ?? 'unknown',
      device,
      username: user?.username,
    });
    Linking.openURL(url).catch(() => {
      Alert.alert(ACCOUNT_COPY.contactSupport, ACCOUNT_COPY.contactSupportNoMail(SUPPORT_EMAIL));
    });
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    haptics.tap();
    setHistoryReload((n) => n + 1);
    try {
      // checkSession refreshes user.emailVerified, which only changes on /auth/me.
      await Promise.all([
        useAuthStore.getState().checkSession(),
        user ? useNotificationPrefsStore.getState().loadPrefs() : Promise.resolve(),
        refreshIdentities(),
      ]);
    } catch {
      // best-effort refresh — the History card surfaces its own error/retry.
    } finally {
      setRefreshing(false);
    }
  }, [haptics, user, refreshIdentities]);

  const confirmLogout = () => {
    haptics.warning();
    Alert.alert(COPY.auth.signOut, COPY.auth.signOutConfirm, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: COPY.auth.signOut,
        style: 'destructive',
        onPress: () => void handleLogout(),
      },
    ], { cancelable: true });
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await unregisterPushOnSignOut();
      await logout();
      router.replace('/(auth)/login');
    } catch {
      // logout clears local state even if the network call fails; still route out.
      router.replace('/(auth)/login');
    } finally {
      setLoggingOut(false);
    }
  };

  const go = (path: '/wrap' | '/privacy' | '/admin' | '/manage') => {
    haptics.tap();
    router.push(path);
  };

  const body: Record<AccountSectionId, React.ReactNode> = {
    account: (
      <>
        <AccountDisplayNameSection />
        <AccountEmailSection hasPassword={identities?.hasPassword ?? true} />
        <AccountEmailVerifySection />
        <AccountPasswordSection
          hasPassword={identitiesLoaded ? (identities?.hasPassword ?? true) : null}
          onChanged={refreshIdentities}
        />
        <AccountSignInMethodsSection
          identities={identities}
          loadFailed={identitiesStatus === 'error' && !identities}
          onRetry={() => void refreshIdentities()}
          onChanged={refreshIdentities}
        />
        <AccountDevicesSection refreshSignal={historyReload} />
        <AccountPaymentHandlesSection />
      </>
    ),
    notifications: (
      <>
        <AccountNotificationsSection push={push} />
        <AccountNotificationPrefsSection pushOn={push.registered} />
      </>
    ),
    privacy: (
      <>
        <AccountPrivacySection refreshSignal={historyReload} />
        <AccountPublicScheduleSection refreshSignal={historyReload} />
      </>
    ),
    offline: (
      <>
        <LowPowerToggle />
        <AccountDataSection />
      </>
    ),
    appearance: (
      <View style={styles.card}>
        <Text style={styles.groupHeading} accessibilityRole="header">{ACCOUNT_COPY.themeTitle}</Text>
        <View accessibilityRole="radiogroup">
        {THEME_MODE_OPTIONS.filter((o) => o.value !== 'system' || canMatchSystem).map((o) => {
          // Without "Match system" the stored mode can still be 'system'; check the painted theme.
          const checked = (!canMatchSystem && themeMode === 'system' ? theme : themeMode) === o.value;
          return (
            <AppPressable
              key={o.value}
              style={styles.row}
              onPress={() => {
                haptics.select();
                setThemeMode(o.value);
              }}
              activeOpacity={0.7}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              accessibilityLabel={o.label}
              accessibilityHint={o.hint}
              testID={o.value === 'daylight' ? 'daylight-switch' : `theme-${o.value}`}
            >
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{o.label}</Text>
                <Text style={styles.rowHint}>
                  {o.hint}
                </Text>
              </View>
              {checked ? <Ionicons name="checkmark" size={t.iconSize.md} color={t.colors.accent.aqua} /> : null}
            </AppPressable>
          );
        })}
        </View>
        <View style={styles.row}>
          <View style={styles.rowIcon}>
            <Ionicons
              name={hapticsEnabled ? 'phone-portrait' : 'phone-portrait-outline'}
              size={t.iconSize.md}
              color={hapticsEnabled ? t.colors.accent.aqua : t.colors.text.secondary}
            />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>{ACCOUNT_COPY.vibrationTitle}</Text>
            <Text style={styles.rowHint}>
              {ACCOUNT_COPY.vibrationHint}
            </Text>
          </View>
          <AppSwitch
            value={hapticsEnabled}
            onValueChange={(v) => {
              setHapticsEnabled(v);
              haptics.select();
            }}
            accessibilityLabel={ACCOUNT_COPY.vibrationTitle}
            accessibilityHint={ACCOUNT_COPY.vibrationHint}
            accessibilityState={{ checked: hapticsEnabled }}
            testID="haptics-switch"
          />
        </View>
        <Text style={[styles.rowHint, styles.motionNote]}>{ACCOUNT_COPY.motionNote}</Text>
      </View>
    ),
    festivals: (
      <>
        <View style={styles.card}>
          <LinkRow
            icon={CONCEPT_IONICON.wrap}
            title={COPY.wrap.name}
            hint={COPY.wrap.hint}
            onPress={() => go('/wrap')}
          />
          {user?.organizations?.length && user.organizerPlatform !== false ? (
            <LinkRow
              icon="business-outline"
              title={ACCOUNT_COPY.manageTitle}
              hint={ACCOUNT_COPY.manageHint}
              onPress={() => go('/manage')}
            />
          ) : null}
        </View>
        {/* History — cross-festival year-over-year (M3) */}
        <AccountHistorySection refreshSignal={historyReload} />
      </>
    ),
    help: (
      <View style={styles.card}>
        <LinkRow
          icon="play-circle-outline"
          title={INTRO_REPLAY_COPY.title}
          hint={INTRO_REPLAY_COPY.hint}
          onPress={() => {
            haptics.tap();
            useUIStore.getState().setIntroReplay(true);
          }}
        />
        <LinkRow
          divider
          icon="mail-outline"
          title={ACCOUNT_COPY.contactSupport}
          hint={SUPPORT_EMAIL}
          external
          onPress={contactSupport}
        />
        <LinkRow
          divider
          icon="document-text-outline"
          title={ACCOUNT_COPY.terms}
          external
          onPress={() => {
            haptics.tap();
            void openPage(GUEST_LEGAL_COPY.termsPath);
          }}
        />
        <LinkRow
          divider
          icon="shield-checkmark-outline"
          title={ACCOUNT_COPY.privacyTitle}
          hint={ACCOUNT_COPY.privacyHint}
          onPress={() => go('/privacy')}
        />
        <LinkRow
          divider
          icon="document-text-outline"
          title={ACCOUNT_COPY.thirdPartyNotices}
          hint={ACCOUNT_COPY.thirdPartyNoticesHint}
          external
          onPress={() => {
            haptics.tap();
            void WebBrowser.openBrowserAsync('https://festie.us/third-party-notices.txt');
          }}
        />
      </View>
    ),
    // Admin — only visible to administrators (dashboard and admin tools)
    admin: (
      <View style={styles.card}>
        <LinkRow
          icon="speedometer-outline"
          iconTint={t.colors.accent.aqua}
          title={ACCOUNT_COPY.adminTitle}
          hint={ACCOUNT_COPY.adminHint}
          onPress={() => go('/admin')}
        />
      </View>
    ),
    signOut: (
      <View style={styles.card}>
        <AppPressable
          style={styles.row}
          onPress={confirmLogout}
          disabled={loggingOut}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={COPY.auth.signOut}
          accessibilityHint={ACCOUNT_COPY.signOutAccountHint}
          accessibilityState={{ disabled: loggingOut, busy: loggingOut }}
        >
          <View style={styles.rowIcon}>
            <Ionicons name="log-out-outline" size={t.iconSize.md} color={t.colors.text.danger} />
          </View>
          <View style={styles.rowBody}>
            <Text style={[styles.rowTitle, styles.dangerText]}>{COPY.auth.signOut}</Text>
          </View>
          {loggingOut ? (
            <ActivityIndicator size="small" color={t.colors.text.danger} accessibilityRole="progressbar" accessibilityLabel={ACCOUNT_COPY.signingOut} />
          ) : (
            <Ionicons name="chevron-forward" size={t.iconSize.action} color={t.colors.text.placeholder} />
          )}
        </AppPressable>
      </View>
    ),
    danger: (
      <AccountDangerSection
        hasPassword={identities?.hasPassword ?? true}
        identitiesStatus={identitiesStatus}
        onRetryIdentities={() => void refreshIdentities()}
        onOpened={() => scrollRef.current?.scrollToEnd()}
        onDeleted={() => {
          void unregisterPushOnSignOut();
          router.replace('/(auth)/login');
        }}
      />
    ),
  };

  // A signed-out visitor is redirected to sign-in by AuthGate; draw nothing so the settings rows never flash.
  if (!user) return null;

  const visibleSections = ACCOUNT_SECTIONS.filter((s) => !('adminOnly' in s) || isAdmin);

  return (
    // iOS: automaticallyAdjustKeyboardInsets on the ScrollView lifts the focused field (it is iOS-only).
    // Android is edge-to-edge, so the window does not resize; behavior='height' is meant to shrink the
    // list above the keyboard (as the sign-in screens do). Not yet verified on-device under NativeTabs.
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'android' ? 'height' : undefined} testID="account-screen">
      <ScreenHeader title={ACCOUNT_COPY.title} subtitle={ACCOUNT_COPY.subtitle} icon="person-circle-outline" />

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

        {offlineMode ? (
          <View style={styles.offlineNote} accessible accessibilityRole="status" accessibilityLiveRegion="polite">
            <Ionicons name="cloud-offline-outline" size={t.iconSize.compact} color={t.colors.accent.amber} />
            <Text style={styles.offlineNoteText}>{ACCOUNT_COPY.offlineNote}</Text>
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          accessibilityLabel={JUMP_TO_LABEL}
          contentContainerStyle={styles.jumpRow}
        >
          {visibleSections
            .filter((s) => s.label)
            .map((s) => (
              <AppPressable
                key={s.id}
                style={styles.jumpChip}
                onPress={() => jumpTo(s.id)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={s.label}
                accessibilityHint={`${JUMP_TO_LABEL} ${s.label}`}
                testID={`account-jump-${s.id}`}
              >
                <Text style={styles.jumpChipText}>{s.label}</Text>
              </AppPressable>
            ))}
        </ScrollView>

        {visibleSections.map((s) => (
          <View
            key={s.id}
            style={styles.sectionGroup}
            onLayout={(e) => {
              sectionTops.current[s.id] = e.nativeEvent.layout.y;
              if (pendingSection.current === s.id) {
                pendingSection.current = null;
                scrollToSection(s.id);
              }
            }}
          >
            {s.label ? (
              <View
                ref={(node) => {
                  sectionHeads.current[s.id] = node;
                }}
                accessible
                accessibilityRole="header"
              >
                <SectionLabel>{s.label}</SectionLabel>
              </View>
            ) : null}
            {body[s.id]}
          </View>
        ))}

        {/* App version footer — a quiet build stamp for support/debugging. */}
        {versionText ? (
          <Text style={styles.version} accessibilityLabel={ACCOUNT_COPY.versionLine('app', versionText)}>
            {ACCOUNT_COPY.versionLine('app', versionText)}
          </Text>
        ) : null}
      </ScrollView>

      {/* Replays the intro only; the stored first-run flag stays as it is. */}
    </KeyboardAvoidingView>
  );
}

/**
 * A single navigational row inside a card (Festival Wrap, Privacy, Admin).
 * Centralizes the icon + title + hint + chevron + light haptic so the three
 * link rows stay pixel-identical instead of drifting copy-paste.
 */
function LinkRow({
  icon,
  iconTint,
  title,
  hint,
  external,
  divider,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconTint?: string;
  title: string;
  hint?: string;
  /** Row leaves the app (mail, browser): open glyph and link role. */
  external?: boolean;
  /** Hairline above the row, for stacked rows in one card. */
  divider?: boolean;
  onPress: () => void;
}) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable
      style={[styles.row, divider && styles.rowDivider]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole={external ? 'link' : 'button'}
    >
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={t.iconSize.md} color={iconTint ?? t.colors.text.secondary} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>{title}</Text>
        {hint ? (
          <Text style={styles.rowHint}>
            {hint}
          </Text>
        ) : null}
      </View>
      <Ionicons name={external ? 'open-outline' : 'chevron-forward'} size={t.iconSize.action} color={t.colors.text.placeholder} />
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  groupHeading: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
  },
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
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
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
  dangerText: {
    color: t.colors.text.danger,
  },
  motionNote: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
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
  sectionGroup: {
    gap: t.spacing[4],
  },
  jumpRow: {
    gap: t.spacing[2],
    paddingRight: t.spacing[4],
  },
  jumpChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  jumpChipText: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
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
