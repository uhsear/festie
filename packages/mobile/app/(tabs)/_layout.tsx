import { NativeTabs, type MaterialIcon, type SFSymbolIcon } from 'expo-router/native-tabs';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { useSegments } from 'expo-router';
import { useUIStore, useAuthStore, useCrewStore } from '@festie/shared/stores';
import { APP_SECTIONS, crewTabBadge, type AppSectionKey } from '@festie/shared/utils';
import { GUEST_PROMPT_COPY } from '@festie/shared/constants';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { useInboxRefresh } from '../../hooks/useInboxRefresh';
import { useTokens } from '../../hooks/useTokens';
import { inkOnFill } from '../../lib/inkOnFill';

/**
 * Native bottom tabs (expo-router/native-tabs, SDK 55+). Replaces the
 * hand-rolled JS <Tabs> bar: gets the iOS 26 liquid-glass / Android Material 3
 * tab bar, native haptics, and AUTOMATIC bottom safe-area insets — so the
 * per-screen `tabBarBottomInset` math and the Schedule `overflow:'hidden'`
 * tab-bar-bleed workaround are no longer load-bearing.
 *
 * `tintColor` keeps the brand accent rule (aqua = primary/selection) and follows
 * the active theme (daylight aqua is the darkened #00594f). Tab labels and
 * order come from the shared APP_SECTIONS (Lineup/Picks/Crew/Map/More), so
 * web and mobile name the sections the same. Five is the iOS limit before the
 * system "More" overflow: do not add a sixth. Web falls back to the JS
 * <Tabs> in _layout.web.tsx (NativeTabs is native-only; eas update still bundles
 * web for the mobile package).
 */
// calendar has no plain `.fill` cut in SF Symbols, so the circle pair gives the
// same outline→fill selected feedback as the other tabs instead of an unchanged
// glyph on select.
const TAB_ROUTES: Record<AppSectionKey, { name: string; sf: SFSymbolIcon['sf']; md: MaterialIcon['md'] }> = {
  lineup: { name: 'index', sf: { default: 'calendar.circle', selected: 'calendar.circle.fill' }, md: 'event' },
  myPlan: {
    name: 'picks',
    sf: { default: 'list.bullet.rectangle', selected: 'list.bullet.rectangle.fill' },
    md: 'checklist',
  },
  crew: { name: 'crew', sf: { default: 'person.2', selected: 'person.2.fill' }, md: 'group' },
  map: { name: 'map', sf: { default: 'map', selected: 'map.fill' }, md: 'map' },
  more: {
    name: 'account',
    sf: { default: 'person.crop.circle', selected: 'person.crop.circle.fill' },
    md: 'person',
  },
};

// Root routes presented as form sheets over the tabs (see app/_layout.tsx).
const FORM_SHEET_ROUTES = ['set', 'meeting-point-new'] as const;

export default function TabLayout() {
  const { colors } = useTokens();
  const daylight = useUIStore((s) => s.theme) === 'daylight';
  const user = useAuthStore((s) => s.user);
  // Stage keeps the system-styled bar. Daylight pins a light bar with muted /
  // aqua icons and labels, so a dark OS appearance cannot give the dark #00594f
  // tint a dark bar.
  const daylightBar = daylight
    ? {
        backgroundColor: colors.bg.secondary,
        iconColor: { default: colors.text.muted, selected: colors.accent.aqua },
        labelStyle: { default: { color: colors.text.muted }, selected: { color: colors.accent.aqua } },
      }
    : null;
  // Android's own badge is a pale pink; the in-app count badges are aqua. iOS keeps its system red.
  const androidBadge =
    Platform.OS === 'android'
      ? {
          badgeBackgroundColor: colors.accent.aqua,
          badgeTextColor: inkOnFill(colors.accent.aqua, colors.text.onAccent, colors.text.onLightAccent),
        }
      : null;
  // Connect Socket.IO when the user is on the main tabs (authenticated). Events
  // flow into the shared Zustand stores automatically. Must stay mounted here.
  useRealtimeSync();
  useInboxRefresh();

  const offlineMode = useUIStore((s) => s.offlineMode);
  const crewBadgeSeen = useUIStore((s) => s.crewBadgeSeen);
  const activeCrewId = useCrewStore((s) => s.activeCrew?.id);
  const polls = useCrewStore((s) => s.polls);
  const expenseBalances = useCrewStore((s) => s.expenseBalances);
  const loadPolls = useCrewStore((s) => s.loadPolls);
  const loadExpenses = useCrewStore((s) => s.loadExpenses);
  const userId = user?.id;
  // Both loaders write the shared crew `error` field; skipping offline avoids the common failure.
  useEffect(() => {
    if (!userId || !activeCrewId || offlineMode) return;
    loadPolls(activeCrewId).catch((e) => console.warn('crew badge: load failed', e));
    loadExpenses(activeCrewId).catch((e) => console.warn('crew badge: load failed', e));
  }, [userId, activeCrewId, offlineMode, loadPolls, loadExpenses]);
  const badge = crewTabBadge({
    polls,
    myBalance: expenseBalances.find((b) => b.userId === userId)?.balance,
    userId,
    seen: crewBadgeSeen[activeCrewId ?? ''],
  });

  // All five tabs stay visible for guests: the More tab is the sign-in entry
  // (it routes a guest to /login), Map shows stages and amenities, and Picks/Crew advertise the features +
  // gate via AuthGate (crew shows an in-place "Sign in required" state). Hiding
  // them for guests removed the only discoverable sign-in path, so they stay.

  // Android draws the form sheets (set, meeting-point-new) in the same window as the tabs, so TalkBack
  // would still reach the screen behind it. iOS uses accessibilityViewIsModal.
  const sheetOpen = (FORM_SHEET_ROUTES as readonly string[]).includes(useSegments()[0] ?? '');

  return (
    <View style={{ flex: 1 }} importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}>
      <NativeTabs
        tintColor={colors.accent.aqua}
        // Android's Material pill otherwise stays system grey: a light pill on the daylight bar,
        // and on the stage bar the aqua icon measured 2.03:1 against it.
        indicatorColor={colors.aquaAlpha[15]}
        minimizeBehavior="onScrollDown"
        labelVisibilityMode="labeled"
        {...androidBadge}
        {...daylightBar}
      >
        {APP_SECTIONS.map(({ key, label }) => {
          const route = TAB_ROUTES[key];
          // The navigation theme's default content background is near-white: it flashed before a screen painted (guest More tab).
          return (
            <NativeTabs.Trigger key={key} name={route.name} contentStyle={{ backgroundColor: colors.bg.primary }}>
              <NativeTabs.Trigger.Icon sf={route.sf} md={route.md} />
              <NativeTabs.Trigger.Label>
                {key === 'more' && !user ? GUEST_PROMPT_COPY.signIn : label}
              </NativeTabs.Trigger.Label>
              {key === 'crew' && (
                <NativeTabs.Trigger.Badge hidden={badge.label === null}>
                  {/* With no text iOS shows a dot, but Android a blank blob over the icon: one thing is new, so say 1. */}
                  {badge.label || (Platform.OS === 'android' ? '1' : undefined)}
                </NativeTabs.Trigger.Badge>
              )}
            </NativeTabs.Trigger>
          );
        })}
      </NativeTabs>
    </View>
  );
}
