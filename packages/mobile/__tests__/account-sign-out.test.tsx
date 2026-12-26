// The Sign out row of the More tab asks first. The question holds the warning about a running check-in timer.
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

type Row = { onPress: () => void; accessibilityLabel?: string };
const h = vi.hoisted(() => {
  const host = ({ children }: { children?: ReactNode }) => children ?? null;
  return {
    host,
    draws: (): { default: typeof host } => ({ default: host }),
    rows: [] as unknown[],
    ask: vi.fn(),
    logout: vi.fn(async () => {}),
    replace: vi.fn(),
    unregister: vi.fn(async () => {}),
  };
});
vi.mock('react-native', () => ({
  View: h.host,
  Text: h.host,
  ScrollView: h.host,
  KeyboardAvoidingView: h.host,
  ActivityIndicator: () => null,
  RefreshControl: () => null,
  Platform: { OS: 'ios' },
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('expo-router', () => ({
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ replace: h.replace }),
  useScrollToTop: () => {},
}));
vi.mock('@festie/shared/stores', () => {
  const auth = { user: { id: 'me' }, userToken: 'token', isAdmin: false, logout: h.logout };
  return {
    useAuthStore: Object.assign((pick: (s: typeof auth) => unknown) => pick(auth), { getState: () => auth }),
    useUIStore: (pick: (s: { offlineMode: boolean }) => unknown) => pick({ offlineMode: false }),
  };
});
vi.mock('../hooks/useMobilePush', () => ({ unregisterPushOnSignOut: h.unregister }));
vi.mock('../lib/askSignOut', () => ({ askSignOut: h.ask }));
vi.mock('../lib/backgroundShare', () => ({ endShareBeforeSignOut: async () => {} }));
vi.mock('../lib/appVersion', () => ({ APP_VERSION_TEXT: '' }));
vi.mock('../hooks/useTokens', async () => {
  const { colors } = await import('@festie/shared/tokens');
  return { makeStyles: () => () => ({}), typeStyle: () => ({}), useTokens: () => ({ colors, spacing: {}, iconSize: {}, radii: {} }) };
});
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ warning: () => {}, tap: () => {} }) }));
vi.mock('../hooks/useIdentities', () => ({ useIdentities: () => ({ identities: null, identitiesStatus: 'ready' }) }));
vi.mock('../components/AppPressable', () => ({
  default: (props: { children?: ReactNode }) => {
    h.rows.push(props);
    return props.children ?? null;
  },
}));
vi.mock('../components/AccountDangerSection', h.draws);
vi.mock('../components/DeferUntilFocused', h.draws);
vi.mock('../components/ScreenHeader', h.draws);
vi.mock('../components/AccountIdentityCard', h.draws);
vi.mock('../components/AccountEmailVerifySection', h.draws);
vi.mock('../components/settings/LinkRow', h.draws);
vi.mock('../components/account/styles', () => ({ accountSectionStyles: () => ({}) }));

const { default: AccountTab } = await import('../app/(tabs)/account');

beforeEach(() => {
  h.rows.length = 0;
  vi.clearAllMocks();
});

it('asks before it signs out, and signs out only on the answer', async () => {
  renderToStaticMarkup(<AccountTab />);
  const row = (h.rows as Row[]).find((r) => r.accessibilityLabel === 'Sign out')!;
  row.onPress();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(h.ask).toHaveBeenCalledExactlyOnceWith(expect.any(Function), expect.any(Function));
  expect(h.unregister).not.toHaveBeenCalled();
  expect(h.logout).not.toHaveBeenCalled();
  expect(h.replace).not.toHaveBeenCalled();

  (h.ask.mock.calls[0]![0] as () => void)();
  await vi.waitFor(() => expect(h.replace).toHaveBeenCalledWith('/(auth)/login'));
  expect(h.logout).toHaveBeenCalledOnce();
});
