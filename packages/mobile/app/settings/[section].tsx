import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, Text, ScrollView, Alert, RefreshControl, Linking, Platform, KeyboardAvoidingView, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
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
import { themeModeOf, useAuthStore, useFestivalDataStore, useNotificationPrefsStore, useUIStore } from '@festie/shared/stores';
import { openPage } from '../../components/GuestLegalFooter';
import { SCHEDULE_HREF } from '../../lib/dayOfRoutes';
import { CONCEPT_IONICON } from '../../lib/conceptIcons';
import { APP_VERSION_TEXT } from '../../lib/appVersion';
import AppPressable from '../../components/AppPressable';
import AppSwitch from '../../components/AppSwitch';
import TabsRedirect from '../../components/TabsRedirect';
import LinkRow from '../../components/settings/LinkRow';
import { LowPowerToggle } from '../../components/LowPowerControls';
import AccountDisplayNameSection from '../../components/AccountDisplayNameSection';
import AccountPaymentHandlesSection from '../../components/AccountPaymentHandlesSection';
import AccountPrivacySection from '../../components/AccountPrivacySection';
import AccountPublicScheduleSection from '../../components/AccountPublicScheduleSection';
import AccountPasswordSection from '../../components/AccountPasswordSection';
import AccountSignInMethodsSection from '../../components/AccountSignInMethodsSection';
import AccountEmailSection from '../../components/AccountEmailSection';
import AccountDevicesSection from '../../components/AccountDevicesSection';
import AccountNotificationsSection, { RowIcon } from '../../components/AccountNotificationsSection';
import AccountNotificationPrefsSection from '../../components/AccountNotificationPrefsSection';
import AccountHistorySection from '../../components/AccountHistorySection';
import AccountDataSection from '../../components/AccountDataSection';
import OfflineReadinessCard from '../../components/OfflineReadinessCard';
import SectionLabel from '../../components/SectionLabel';
import Button from '../../components/Button';
import { accountSectionStyles } from '../../components/account/styles';
import { makeStyles, useLargeText, useTokens } from '../../hooks/useTokens';
import { useHaptics } from '../../hooks/useHaptics';
import { useIdentities } from '../../hooks/useIdentities';
import { useMobilePush } from '../../hooks/useMobilePush';
import { useOfflineDownload } from '../../hooks/useOfflineDownload';

interface PageProps {
  /** Bumped by pull to refresh, so each section reads its own data again. */
  historyReload: number;
  /** Scrolls the page to a y offset in its content. */
  scrollTo: (y: number) => void;
}

type AccountRow = 'name' | 'email' | 'password' | 'payments';

function AccountPage({ historyReload, scrollTo }: PageProps) {
  const t = useTokens();
  const styles = useStyles();
  const { identities, identitiesStatus, refreshIdentities } = useIdentities();
  useEffect(() => {
    if (historyReload > 0) void refreshIdentities();
  }, [historyReload, refreshIdentities]);

  // An opened form scrolls so that its own row is at the top and the whole form is under it.
  const cardTop = useRef(0);
  const rowTop = useRef<Partial<Record<AccountRow, number>>>({});
  const onRowLayout = (row: AccountRow, e: LayoutChangeEvent) => {
    rowTop.current[row] = e.nativeEvent.layout.y;
  };
  const showRow = (row: AccountRow) => scrollTo(cardTop.current + (rowTop.current[row] ?? 0) - t.spacing[2]);

  return (
    <>
      <View
        style={styles.card}
        onLayout={(e) => {
          cardTop.current = e.nativeEvent.layout.y;
        }}
      >
        <View onLayout={(e) => onRowLayout('name', e)}>
          <AccountDisplayNameSection onFormShown={() => showRow('name')} />
        </View>
        <View onLayout={(e) => onRowLayout('email', e)}>
          <AccountEmailSection divider hasPassword={identities?.hasPassword ?? true} onFormShown={() => showRow('email')} />
        </View>
        <View onLayout={(e) => onRowLayout('password', e)}>
          <AccountPasswordSection
            divider
            hasPassword={identitiesStatus === 'loading' ? null : (identities?.hasPassword ?? true)}
            onChanged={refreshIdentities}
            onFormShown={() => showRow('password')}
          />
        </View>
        <View onLayout={(e) => onRowLayout('payments', e)}>
          <AccountPaymentHandlesSection divider onFormShown={() => showRow('payments')} />
        </View>
      </View>
      <AccountSignInMethodsSection
        identities={identities}
        loadFailed={identitiesStatus === 'error' && !identities}
        onRetry={() => void refreshIdentities()}
        onChanged={refreshIdentities}
      />
      <AccountDevicesSection refreshSignal={historyReload} />
    </>
  );
}

function NotificationsPage() {
  const push = useMobilePush();
  return (
    <>
      <AccountNotificationsSection push={push} />
      <AccountNotificationPrefsSection pushOn={push.registered} />
    </>
  );
}

function PrivacyPage({ historyReload }: PageProps) {
  return (
    <>
      <AccountPrivacySection refreshSignal={historyReload} />
      <AccountPublicScheduleSection refreshSignal={historyReload} />
    </>
  );
}

function OfflinePage() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const festival = useFestivalDataStore((s) => s.currentFestival);
  // The card draws nothing for a past festival, so the page then says what to do instead.
  const { summary } = useOfflineDownload(festival?.id ?? '');
  return (
    <>
      {festival && !summary.hidden ? (
        <View>
          <SectionLabel>{festival.name}</SectionLabel>
          <OfflineReadinessCard festivalId={festival.id} hideDeleteMap style={{ backgroundColor: t.colors.bg.card }} />
        </View>
      ) : (
        <View style={[styles.card, styles.noFestival]}>
          <Text style={styles.rowTitle}>Pick an upcoming festival to save it for no signal.</Text>
          <Button label="Browse the lineup" variant="secondary" size="sm" onPress={() => router.navigate(SCHEDULE_HREF)} />
        </View>
      )}
      <LowPowerToggle />
      <AccountDataSection />
    </>
  );
}

function AppearancePage() {
  const t = useTokens();
  const styles = useStyles();
  const large = useLargeText();
  const haptics = useHaptics();
  // Theme choice: persisted device preference. `theme` is what is painted;
  // themeModeOf adds the "Same as device" state on top of it.
  const theme = useUIStore((s) => s.theme);
  const followSystemTheme = useUIStore((s) => s.followSystemTheme);
  const themeMode = themeModeOf({ theme, followSystemTheme });
  const setThemeMode = useUIStore((s) => s.setThemeMode);
  const hapticsEnabled = useUIStore((s) => s.hapticsEnabled);
  const setHapticsEnabled = useUIStore((s) => s.setHapticsEnabled);
  // Binaries built before userInterfaceStyle became 'automatic' force dark, so the OS scheme
  // cannot be read there. Hide "Same as device" on those until they are rebuilt.
  const canMatchSystem = Constants.expoConfig?.userInterfaceStyle === 'automatic';

  return (
    <>
      <View>
        <SectionLabel>{ACCOUNT_COPY.themeTitle}</SectionLabel>
        <View style={styles.card} accessibilityRole="radiogroup">
        {THEME_MODE_OPTIONS.filter((o) => o.value !== 'system' || canMatchSystem).map((o, i) => {
          // Without "Same as device" the stored mode can still be 'system'; check the painted theme.
          const checked = (!canMatchSystem && themeMode === 'system' ? theme : themeMode) === o.value;
          return (
            <AppPressable
              key={o.value}
              style={[styles.row, i > 0 && styles.rowDivider]}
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
              <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Ionicons
                  name={checked ? 'radio-button-on' : 'radio-button-off'}
                  size={t.iconSize.md}
                  color={checked ? t.colors.accent.aqua : t.colors.text.secondary}
                />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{o.label}</Text>
                {o.hint ? <Text style={styles.rowHint}>{o.hint}</Text> : null}
              </View>
            </AppPressable>
          );
        })}
        </View>
      </View>
      <View style={styles.card}>
        <View style={[styles.row, large && styles.rowStacked]}>
          <RowIcon name="phone-portrait-outline" color={hapticsEnabled ? t.colors.accent.aqua : t.colors.text.secondary} />
          <View style={[styles.rowBody, large && styles.rowBodyStacked]}>
            <Text style={styles.rowTitle}>{ACCOUNT_COPY.vibrationTitle}</Text>
            <Text style={styles.rowHint}>
              {ACCOUNT_COPY.vibrationHint}
            </Text>
          </View>
          <AppSwitch
            style={large && styles.switchStacked}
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
      </View>
    </>
  );
}

function FestivalsPage({ historyReload }: PageProps) {
  const styles = useStyles();
  const router = useRouter();
  const haptics = useHaptics();
  const user = useAuthStore((s) => s.user);
  const go = (path: '/wrap' | '/manage') => {
    haptics.tap();
    router.push(path);
  };

  return (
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
  );
}

function HelpPage() {
  const styles = useStyles();
  const router = useRouter();
  const haptics = useHaptics();
  const username = useAuthStore((s) => s.user?.username);

  const contactSupport = () => {
    haptics.tap();
    const device = [Device.manufacturer, Device.modelName, Platform.OS, Device.osVersion].filter(Boolean).join(' ');
    const url = buildSupportMailto({
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      version: APP_VERSION_TEXT ?? 'unknown',
      device,
      username,
    });
    Linking.openURL(url).catch(() => {
      Alert.alert(ACCOUNT_COPY.contactSupport, ACCOUNT_COPY.contactSupportNoMail(SUPPORT_EMAIL));
    });
  };

  return (
    <>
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
      </View>
      <View style={styles.card}>
        <LinkRow
          icon="document-text-outline"
          title={ACCOUNT_COPY.terms}
          external
          onPress={() => void openPage(GUEST_LEGAL_COPY.termsPath)}
        />
        <LinkRow
          divider
          icon="shield-checkmark-outline"
          title={ACCOUNT_COPY.privacyTitle}
          onPress={() => router.push('/privacy')}
        />
        <LinkRow
          divider
          icon="code-slash-outline"
          title={ACCOUNT_COPY.thirdPartyNotices}
          external
          onPress={() => void openPage('/third-party-notices.txt')}
        />
      </View>
    </>
  );
}

const PAGES: Partial<Record<AccountSectionId, (props: PageProps) => ReactNode>> = {
  account: (props) => <AccountPage {...props} />,
  notifications: () => <NotificationsPage />,
  privacy: (props) => <PrivacyPage {...props} />,
  offline: () => <OfflinePage />,
  appearance: () => <AppearancePage />,
  festivals: (props) => <FestivalsPage {...props} />,
  help: () => <HelpPage />,
};

function PageBody({ id, ...props }: PageProps & { id: AccountSectionId }) {
  return PAGES[id]?.(props);
}

/** One group of settings, opened from its row on the More tab. Admin, Sign out and Delete account have no page here. */
export default function SettingsPage() {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const user = useAuthStore((s) => s.user);
  const { section: id } = useLocalSearchParams<{ section: string }>();
  const [refreshing, setRefreshing] = useState(false);
  const [historyReload, setHistoryReload] = useState(0);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const onRefresh = async () => {
    setRefreshing(true);
    haptics.tap();
    setHistoryReload((n) => n + 1);
    try {
      // checkSession refreshes user.emailVerified, which only changes on /auth/me.
      await Promise.all([useAuthStore.getState().checkSession(), useNotificationPrefsStore.getState().loadPrefs()]);
    } catch {
      // best-effort refresh — each section surfaces its own error/retry.
    } finally {
      setRefreshing(false);
    }
  };

  // A signed-out visitor is redirected to sign-in by AuthGate; draw nothing so the settings never flash.
  if (!user) return null;

  const section = ACCOUNT_SECTIONS.find((s) => s.id === id);
  if (!section || !PAGES[section.id]) return <TabsRedirect href="/(tabs)/account" />;

  return (
    // iOS: automaticallyAdjustKeyboardInsets on the ScrollView lifts the focused field (it is iOS-only).
    // Android is edge-to-edge, so the window does not resize; behavior='height' shrinks the list above the
    // keyboard. The view starts below the native header, so the offset adds that height back.
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'android' ? 'height' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      <Stack.Screen options={{ headerShown: true, title: section.label }} />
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
        <PageBody id={section.id} historyReload={historyReload} scrollTo={(y) => scrollRef.current?.scrollTo({ y })} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((t) => ({
  ...accountSectionStyles(t),
  noFestival: {
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  container: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  scroll: {
    // Centered, capped content width so cards don't span edge-to-edge on tablets / large screens.
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[4],
    gap: t.spacing[4],
  },
  card: {
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
}));
