import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_SECTION_ICON, FESTIE_ICON_TAB_STROKE } from '@festie/shared/brand';
import { spacing } from '@festie/shared/tokens';
import { APP_SECTIONS, type AppSectionKey } from '@festie/shared/utils';
import { useAuthStore } from '@festie/shared/stores';
import { GUEST_PROMPT_COPY } from '@festie/shared/constants';
import FestieIcon from '../../components/FestieIcon';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { typeStyle, useTokens } from '../../hooks/useTokens';

/**
 * Web fallback for the tab bar — NativeTabs (_layout.tsx) is native-only, but
 * `eas update` still bundles the mobile package for web, so web needs the JS
 * <Tabs>. Festie's shipped web app is the separate @festie/web SPA; this exists
 * purely to keep the mobile web bundle building.
 */
const TAB_ROUTES: Record<AppSectionKey, string> = {
  lineup: 'index',
  myPlan: 'picks',
  crew: 'crew',
  map: 'map',
  more: 'account',
};

export default function TabLayoutWeb() {
  useRealtimeSync();
  const user = useAuthStore((s) => s.user);
  const { colors } = useTokens();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // The same bar as BottomNav in @festie/web: 64 high above the home indicator, signs of 22, words 10/600.
        tabBarStyle: {
          backgroundColor: colors.bg.primary,
          borderTopColor: colors.border.default,
          borderTopWidth: 1,
          paddingTop: spacing[1],
          paddingBottom: insets.bottom + spacing[1],
          height: 64 + insets.bottom,
        },
        tabBarActiveTintColor: colors.accent.aqua,
        tabBarInactiveTintColor: colors.text.secondary,
        tabBarLabelStyle: typeStyle('micro'),
      }}
    >
      {APP_SECTIONS.map(({ key, label }) => (
        <Tabs.Screen
          key={key}
          name={TAB_ROUTES[key]}
          options={{
            title: key === 'more' && !user ? GUEST_PROMPT_COPY.signIn : label,
            tabBarIcon: ({ color, focused }) => (
              <FestieIcon name={APP_SECTION_ICON[key]} size={22} color={color} solid={focused} strokeWidth={FESTIE_ICON_TAB_STROKE} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
