// On iOS the visible Stack screen decides the status bar icons, so the root layout feeds one value to both
// <StatusBar> and the Stack. The icons flip over a filled bar, which OfflineBanner reports, and are always
// light over the SOS bar.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { read } from './read-source';

const ui = vi.hoisted(() => ({
  offlineMode: false,
  theme: 'daylight',
  pendingSync: 0,
  failedSync: [] as { clientId: string }[],
  connected: true,
}));
const festival = vi.hoisted(() => ({ currentFestivalId: 'f', currentProfile: { id: 'p' } as { id: string } | null }));
const run = vi.hoisted(() => ({ socketDown: false, socketExpected: false, syncingLong: false, cleanups: [] as (() => void)[] }));

// The harness has no renderer, so the component is called once as a function and its effects run at once.
vi.mock('react', () => {
  const useEffect = (fn: () => void | (() => void)) => {
    const cleanup = fn();
    if (cleanup) run.cleanups.push(cleanup);
  };
  return {
    useEffect,
    useLayoutEffect: useEffect,
    useRef: (current: unknown) => ({ current }),
    useState: (v: unknown) => [v, () => {}],
  };
});
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {} },
  Alert: {},
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
  Platform: { OS: 'ios' },
  ScrollView: 'ScrollView',
  Text: 'Text',
  View: 'View',
  useWindowDimensions: () => ({ fontScale: 1 }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 47 }) }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@sentry/react-native', () => ({ captureException: () => {} }));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (select: (s: unknown) => unknown) => select({ userToken: 't' }),
  useFestivalDataStore: (select: (s: typeof festival) => unknown) => select(festival),
  useUIStore: (select: (s: typeof ui) => unknown) => select(ui),
}));
vi.mock('@festie/shared/services/offlineQueue', () => ({}));
vi.mock('@festie/shared/hooks/useSocketDownCue', () => ({
  useSocketDownCue: (expected: boolean) => {
    run.socketExpected = expected;
    return run.socketDown;
  },
  SOCKET_DOWN_COPY: 'Live updates paused',
}));
vi.mock('../hooks/useSyncingLong', () => ({ useSyncingLong: () => run.syncingLong }));
vi.mock('@festie/shared/utils', () => ({ failedBarText: () => '', offlineBarText: () => '', timeAgo: () => '' }));
vi.mock('../hooks/useTokens', async () => {
  const { colors } = await import('@festie/shared/tokens');
  return {
    makeStyles: () => () => ({}),
    typeStyle: () => ({}),
    useTokens: () => ({ colors, iconSize: {} }),
  };
});
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/SheetShell', () => ({ default: 'SheetShell' }));

const { default: OfflineBanner } = await import('../components/OfflineBanner');

const failed = [{ clientId: 'c1' }];

/** Renders the banner in a state and returns what it reports: [a bar shows, the bar is filled]. */
function report(state: Partial<typeof ui> & { socketDown?: boolean; syncingLong?: boolean }) {
  const { socketDown = false, syncingLong = false, ...store } = state;
  Object.assign(ui, store);
  run.socketDown = socketDown;
  run.syncingLong = syncingLong;
  const onActiveChange = vi.fn();
  const onFilledChange = vi.fn();
  // The element is a fragment of the bar and the failed-items sheet.
  const [bar] = OfflineBanner({ onActiveChange, onFilledChange }).props.children;
  return { bar, onFilledChange, reported: [onActiveChange.mock.lastCall?.[0], onFilledChange.mock.lastCall?.[0]] };
}

beforeEach(() => {
  Object.assign(ui, { offlineMode: false, pendingSync: 0, failedSync: [], connected: true });
  festival.currentProfile = { id: 'p' };
  run.cleanups = [];
});

describe('OfflineBanner reports whether its bar is filled', () => {
  it.each([
    ['nothing to show', {}, [false, false]],
    ['the offline row', { offlineMode: true }, [true, false]],
    ['the offline row with waiting changes', { offlineMode: true, pendingSync: 2 }, [true, false]],
    ['the socket-down row', { connected: false, socketDown: true }, [true, false]],
    ['the syncing row in its first 2 s', { pendingSync: 2 }, [true, false]],
    ['the syncing bar after 2 s', { pendingSync: 2, syncingLong: true }, [true, true]],
    ['the failed bar', { failedSync: failed }, [true, true]],
    ['the failed bar while offline', { failedSync: failed, offlineMode: true }, [true, true]],
  ])('%s', (_name, state, expected) => {
    expect(report(state).reported).toEqual(expected);
  });

  it('waits for live updates only with a profile in the festival, because the server refuses anyone else', () => {
    report({ connected: false });
    expect(run.socketExpected).toBe(true);
    festival.currentProfile = null;
    report({ connected: false });
    expect(run.socketExpected).toBe(false);
  });

  it('draws the neutral row in the first 2 s of a sync, with no Sync now', () => {
    const { bar } = report({ pendingSync: 2 });
    expect(bar.props).toMatchObject({
      accessibilityLabel: 'Syncing changes…',
      children: [{ props: { name: 'sync' } }, { props: { children: 'Syncing 2 changes…' } }],
    });
    expect(JSON.stringify(bar)).not.toContain('Sync now');
  });

  it('draws the bar with Sync now after 2 s', () => {
    const { bar } = report({ pendingSync: 2, syncingLong: true });
    expect(JSON.stringify(bar)).toContain('"accessibilityLabel":"Sync now"');
  });

  it('reports not filled on unmount', () => {
    const { onFilledChange } = report({ pendingSync: 1, syncingLong: true });
    expect(onFilledChange).toHaveBeenLastCalledWith(true);
    run.cleanups.forEach((cleanup) => cleanup());
    expect(onFilledChange).toHaveBeenLastCalledWith(false);
  });

  it('leaves the status bar to the root layout', () => {
    expect(read('components/OfflineBanner.tsx')).not.toContain('StatusBar');
  });
});

describe('root layout status bar', () => {
  const layout = read('app/_layout.tsx');

  it.each([
    ['stage', 'no bar', false, false, false, 'light'],
    ['stage', 'a filled bar', true, true, false, 'dark'],
    ['daylight', 'no bar', false, false, false, 'dark'],
    ['daylight', 'a filled bar', true, true, false, 'light'],
    ['daylight', 'the SOS bar on top', false, false, true, 'light'],
    ['daylight', 'the SOS bar under the neutral offline row', true, false, true, 'dark'],
    ['daylight', 'the SOS bar under a filled bar', true, true, true, 'light'],
    ['stage', 'the SOS bar on top', false, false, true, 'light'],
    ['stage', 'the SOS bar under a filled bar', true, true, true, 'dark'],
  ])('%s with %s (banner=%s, filled=%s, sos=%s) uses %s icons', (theme, _bar, bannerActive, barFilled, sosActive, icons) => {
    const expression = layout.match(/const statusBarStyle = (.+);/)![1];
    const style = new Function('theme', 'bannerActive', 'barFilled', 'sosActive', `return ${expression}`);
    expect(style(theme, bannerActive, barFilled, sosActive)).toBe(icons);
  });

  it('feeds the same value to the status bar and, on iOS only, to the Stack', () => {
    expect(layout).toContain('onFilledChange={setBarFilled}');
    expect(layout).toContain('<StatusBar style={statusBarStyle} />');
    const stack = layout.indexOf('<Stack\n');
    const options = layout.slice(stack, layout.indexOf('<Stack.Screen', stack));
    expect(options).toContain("...(Platform.OS === 'ios' && { statusBarStyle }),");
    expect(layout.match(/\bstatusBarStyle\b/g)).toHaveLength(3);
  });
});
