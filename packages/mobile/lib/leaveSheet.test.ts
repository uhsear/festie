import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getModalRouteKeys } from 'expo-router/build/react-navigation/native-stack/utils/getModalRoutesKeys';
import { resolveNavigationDestination } from 'expo-router/build/global-state/resolveNavigationDestination';
import { StackRouter } from 'expo-router/build/react-navigation/routers/StackRouter';
import { TabRouter } from 'expo-router/build/react-navigation/routers/TabRouter';
import { read } from '../__tests__/read-source';
import { redirectSystemPath } from '../app/+native-intent';
import type { Href } from 'expo-router';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { bindNavigation, forgetNext, leaveLink, leaveSheet, openSos, SHEET_ROUTES, transitionFinished } from './leaveSheet';
import { routeNotification } from './routeNotification';

const selectCrew = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@festie/shared/stores', () => ({
  useCrewStore: { getState: () => ({ activeCrew: null, selectCrew }) },
  useFestivalStore: { getState: () => ({ currentFestivalId: null, currentFestival: null, selectFestival: () => Promise.resolve() }) },
  useLiveLocationStore: { getState: () => ({ loadActiveSos: vi.fn() }) },
}));

interface Route { key: string; name: string; params?: object; state?: State }
interface State { key: string; type: string; stale: false; index: number; routeNames: string[]; routes: Route[] }
type Reducer = { getStateForAction: (state: State, action: object, screens: object) => { state: State; affectedRouteKey?: string } | string };

const TABS = ['index', 'picks', 'map', 'crew'];
const SCREENS = ['(tabs)', 'grid', 'compass', 'set/[setId]', 'admin/festival-edit', 'manage/profile', 'settings/[section]', 'join/[code]'];
const node = (route: string, children: object[] = []) => ({ route, children, dynamic: null, contextKey: route });
const ROUTE_TREE = node('', SCREENS.map((s) => node(s, s === '(tabs)' ? TABS.map((name) => node(name)) : [])));

let root: State;
let log: string[];

/** The app's stack of screens, moved by the real reducers of expo-router. */
const navigators: Record<string, { router: Reducer; names: string[] }> = {
  root: { router: StackRouter({}) as unknown as Reducer, names: SCREENS },
  tabs: { router: TabRouter({}) as unknown as Reducer, names: TABS },
};
const reduce = (state: State, action: object) => {
  const { router, names } = navigators[state.type === 'tab' ? 'tabs' : 'root']!;
  return router.getStateForAction(state, action, { routeNames: names, routeParamList: {}, routeGetIdList: {} });
};
const registry = { get: (key: string) => find(key) && { reduce }, has: (key: string) => find(key) !== undefined };
const find = (key: string): State | undefined => (key === 'root' ? root : root.routes.map((r) => r.state).find((s) => s?.key === key));

function go(type: string, name: string, tab?: string) {
  const targetState = { routes: [{ name, ...(tab && { state: { routes: [{ name: tab }] } }) }] };
  const action = resolveNavigationDestination({
    targetState, navigationState: root, routeNode: ROUTE_TREE, registry, action: { type, payload: {} },
  } as never) as unknown as { target: string };
  const result = reduce(find(action.target)!, action);
  if (typeof result === 'string') throw new Error(`Not handled: ${type} ${name}`);
  if (action.target === 'root') root = result.state;
  else root = { ...root, routes: root.routes.map((r) => (r.state?.key === action.target ? { ...r, state: result.state } : r)) };
  log.push(`${type} ${name}${tab ? `/${tab}` : ''}`);
}

/** What React has drawn. It can be older than `root` for a moment. */
let drawn: State | null;
const navigation = {
  isReady: () => true,
  getRootState: () => ({ key: 'app', index: 0, routes: [{ key: '__root-1', name: '__root', state: drawn ?? root }] }),
  dispatch: (action: object) => {
    const result = reduce(root, action);
    if (typeof result !== 'string') root = result.state;
    log.push('close');
  },
};
const router = {
  push: (href: Href) => goTo('PUSH', href),
  dismissTo: (href: Href) => goTo('POP_TO', href),
  replace: (href: Href) => goTo('REPLACE', href),
};
function goTo(type: string, href: Href) {
  const [, screen, tab] = (typeof href === 'string' ? href : href.pathname).split('/');
  go(type, screen!, tab);
}
const screens = () => root.routes.map((r) => r.name);
const tabShown = () => {
  const tabs = root.routes[0]!.state!;
  return tabs.routes[tabs.index]!.name;
};
function open(...above: string[]) {
  const tabs: State = { key: 'tabs', type: 'tab', stale: false, index: 0, routeNames: TABS, routes: TABS.map((name) => ({ key: `tab-${name}`, name })) };
  Object.assign(tabs, { history: [{ type: 'route', key: 'tab-index' }] });
  root = { key: 'root', type: 'stack', stale: false, index: above.length, routeNames: SCREENS, routes: [{ key: '(tabs)-1', name: '(tabs)', state: tabs }, ...above.map((name) => ({ key: `${name}-1`, name }))] };
  log = [];
  drawn = null;
}
const showOnMap = () => leaveSheet(() => go('POP_TO', '(tabs)', 'map'));
const openCompass = () => leaveSheet(() => go('PUSH', 'compass'));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  bindNavigation(navigation);
  open('set/[setId]');
});
afterEach(() => {
  forgetNext();
  vi.useRealTimers();
});

describe('leaving an open sheet for another screen', () => {
  it('is needed: the router puts a tab link above the sheet, as a second copy of the tabs', () => {
    go('NAVIGATE', '(tabs)', 'map');
    expect(screens()).toEqual(['(tabs)', 'set/[setId]', '(tabs)']);
  });

  it('closes the sheet first, and opens the tab only when the sheet is gone', () => {
    showOnMap();
    expect(log).toEqual(['close']);
    expect(tabShown()).toBe('index');
    transitionFinished();
    expect(log).toEqual(['close', 'POP_TO (tabs)/map']);
    expect(screens()).toEqual(['(tabs)']);
    expect(tabShown()).toBe('map');
  });

  it('opens the tab once for a double tap', () => {
    showOnMap();
    showOnMap();
    transitionFinished();
    transitionFinished();
    vi.runAllTimers();
    expect(log).toEqual(['close', 'POP_TO (tabs)/map']);
  });

  it('goes back to the one copy of the tabs when the set was opened from the grid', () => {
    open('grid', 'set/[setId]');
    showOnMap();
    transitionFinished();
    expect(screens()).toEqual(['(tabs)']);
    expect(tabShown()).toBe('map');
  });

  it('puts a pushed screen in the place of the sheet, not above it', () => {
    leaveSheet(() => go('PUSH', 'compass'));
    transitionFinished();
    expect(screens()).toEqual(['(tabs)', 'compass']);
  });

  it('opens the screen of the last tap', () => {
    showOnMap();
    openCompass();
    transitionFinished();
    expect(log).toEqual(['close', 'PUSH compass']);
  });

  it('gives each close its full time: the timer of an earlier one is gone', () => {
    showOnMap();
    vi.advanceTimersByTime(300);
    transitionFinished();
    open('set/[setId]');
    openCompass();
    vi.advanceTimersByTime(699);
    expect(log).toEqual(['close']);
    vi.advanceTimersByTime(1);
    expect(log).toEqual(['close', 'PUSH compass']);
  });

  it('keeps the screen under a sheet that a swipe has just closed', () => {
    open('grid', 'set/[setId]');
    drawn = root;
    // The stack reports a swipe by the key of the sheet.
    root = (reduce(root, { type: 'POP', payload: { count: 1 }, source: 'set/[setId]-1', target: 'root' }) as { state: State }).state;
    openCompass();
    transitionFinished();
    expect(screens()).toEqual(['(tabs)', 'grid', 'compass']);
  });

  it('opens nothing after a sign-out', () => {
    showOnMap();
    forgetNext();
    transitionFinished();
    vi.runAllTimers();
    expect(log).toEqual(['close']);
  });

  it('goes on when the system never reports the end, and only once', () => {
    showOnMap();
    vi.advanceTimersByTime(699);
    expect(log).toEqual(['close']);
    vi.advanceTimersByTime(1);
    expect(log).toEqual(['close', 'POP_TO (tabs)/map']);
    transitionFinished();
    expect(log).toEqual(['close', 'POP_TO (tabs)/map']);
  });

  it('does not wait on a screen that is no sheet, or on a sheet that a cold link opened as a full screen', () => {
    open('grid');
    leaveSheet(() => go('PUSH', 'compass'));
    expect(log).toEqual(['PUSH compass']);
    root = { ...root, index: 0, routes: [{ key: 'set-1', name: 'set/[setId]' }] };
    log = [];
    leaveSheet(() => go('PUSH', 'compass'));
    expect(log).toEqual(['PUSH compass']);
  });
});

describe('an SOS', () => {
  const tapSos = () => routeNotification(router, { type: 'crew_sos', crewId: 'c1' });
  const expectCrewAlone = () => {
    expect(screens()).toEqual(['(tabs)']);
    expect(tabShown()).toBe('crew');
  };

  it.each([[['set/[setId]']], [['grid', 'set/[setId]']]])('opens at 0 ms above %j: one copy of the tabs, no sheet, the crew page on top', (above) => {
    open(...above);
    const start = Date.now();
    tapSos();
    expect(Date.now() - start).toBe(0);
    expect(selectCrew).toHaveBeenCalledWith('c1');
    expect(log).toEqual(['close', 'POP_TO (tabs)/crew']);
    expectCrewAlone();
  });

  it('opens the guide in the place of the sheet from the banner', () => {
    open('grid', 'set/[setId]');
    openSos(router, { pathname: '/compass', params: { to: 'sos:u1' } });
    expect(screens()).toEqual(['(tabs)', 'grid', 'compass']);
  });

  it('wins over a screen that waits, and opens once', () => {
    showOnMap();
    vi.advanceTimersByTime(200);
    tapSos();
    expectCrewAlone();
    transitionFinished();
    vi.runAllTimers();
    expect(log).toEqual(['close', 'POP_TO (tabs)/crew']);
  });

  it('is not replaced by a tap that comes while the sheet slides away, also when an earlier slide ends', () => {
    tapSos();
    const sos = [...log];
    openCompass();
    vi.advanceTimersByTime(20);
    transitionFinished();
    routeNotification(router, { deepLink: 'https://festie.us/picks' });
    vi.advanceTimersByTime(679);
    showOnMap();
    expect(log).toEqual(sos);
    expectCrewAlone();
    vi.advanceTimersByTime(1);
    expect(log).toEqual(sos);
    openCompass();
    expect(screens()).toEqual(['(tabs)', 'compass']);
  });

  it('gives way to a newer SOS at once', () => {
    tapSos();
    openSos(router, '/compass');
    expect(screens()).toEqual(['(tabs)', 'compass']);
  });

  it('goes back to the one copy of the tabs from the grid, also with no sheet open', () => {
    open('grid');
    tapSos();
    expect(log).toEqual(['POP_TO (tabs)/crew']);
    expectCrewAlone();
    openCompass();
    expect(screens()).toEqual(['(tabs)', 'compass']);
  });

  it.each([['admin/festival-edit'], ['manage/profile'], ['settings/[section]']])('keeps %s under it, with or without a sheet above, and a second tap adds nothing', (edit) => {
    for (const above of [[edit], [edit, 'set/[setId]']]) {
      forgetNext();
      open(...above);
      const start = Date.now();
      tapSos();
      expect(Date.now() - start).toBe(0);
      expect(screens()).toEqual(['(tabs)', edit, '(tabs)']);
      tapSos();
      expect(screens()).toEqual(['(tabs)', edit, '(tabs)']);
    }
  });

  it('goes back to the copy of the tabs above the edit screen, and adds no third one', () => {
    open('admin/festival-edit');
    tapSos();
    go('PUSH', 'grid');
    tapSos();
    expect(screens()).toEqual(['(tabs)', 'admin/festival-edit', '(tabs)']);
  });

  it('opens above the only screen when no tabs are open', () => {
    root = { ...root, index: 0, routes: [{ key: 'compass-1', name: 'compass' }] };
    tapSos();
    expect(screens()).toEqual(['compass', '(tabs)']);
  });
});

describe('an open artist sheet', () => {
  const openArtist = () => useArtistSheetStore.getState().open({ title: 'Kestrel', artists: [] });
  const isOpen = () => useArtistSheetStore.getState().isOpen;
  afterEach(() => useArtistSheetStore.getState().close());

  it.each([
    ['an SOS', [], () => openSos(router, '/compass')],
    ['an SOS above a set', ['set/[setId]'], () => openSos(router, '/compass')],
    ['another screen', ['set/[setId]'], showOnMap],
    ['another notification', ['grid'], () => routeNotification(router, { deepLink: 'https://festie.us/picks' })],
  ])('closes at once for %s', (_name, above, leave) => {
    open(...above);
    openArtist();
    leave();
    expect(isOpen()).toBe(false);
  });

  it('stays when a tap has no screen to open', () => {
    openArtist();
    routeNotification(router, {});
    expect(isOpen()).toBe(true);
  });
});

describe('a link screen that leads to a tab', () => {
  it('goes back to the open tabs', () => {
    open('grid', 'join/[code]');
    leaveLink(router, '/(tabs)/crew');
    expect(screens()).toEqual(['(tabs)']);
    expect(tabShown()).toBe('crew');
  });

  // Going back would ask about the edit on a screen that the link covers, so nothing would happen.
  it.each([['admin/festival-edit'], ['settings/[section]']])('opens the tabs in its own place above %s', (edit) => {
    open(edit, 'join/[code]');
    leaveLink(router, '/(tabs)/crew');
    expect(screens()).toEqual(['(tabs)', edit, '(tabs)']);
  });

  it('goes back to the open tabs from a settings link that names no page', () => {
    open('settings/[section]');
    leaveLink(router, '/(tabs)/crew');
    expect(screens()).toEqual(['(tabs)']);
  });
});

describe('another notification', () => {
  it('waits until the sheet is closed', () => {
    routeNotification(router, { deepLink: 'https://festie.us/picks' });
    expect(log).toEqual(['close']);
    transitionFinished();
    expect(log).toEqual(['close', 'POP_TO (tabs)/picks']);
    expect(screens()).toEqual(['(tabs)']);
  });

  it.each([['picks', 'picks'], ['map', 'map'], ['crew', 'crew'], ['?festival=f1', 'index']])('opens the tab of festie.us/%s from the grid without a second copy of the tabs', (path, tab) => {
    open('grid');
    routeNotification(router, { deepLink: `https://festie.us/${path}`, festivalId: 'f1' });
    expect(screens()).toEqual(['(tabs)']);
    expect(tabShown()).toBe(tab);
  });

  it.each([['admin/festival-edit'], ['settings/[section]']])('keeps %s under the tab it opens', (edit) => {
    open(edit);
    routeNotification(router, { deepLink: 'https://festie.us/picks' });
    expect(screens()).toEqual(['(tabs)', edit, '(tabs)']);
  });

  it('leaves the sheet open when it has no screen to open', () => {
    routeNotification(router, {});
    expect(log).toEqual([]);
  });
});

describe('a link that opens the running app', () => {
  it('waits until the sheet is closed', async () => {
    const opened = vi.fn();
    void Promise.resolve(redirectSystemPath({ path: 'https://festie.us/compare', initial: false })).then(opened);
    await Promise.resolve();
    expect(log).toEqual(['close']);
    expect(opened).not.toHaveBeenCalled();
    transitionFinished();
    await vi.waitFor(() => expect(opened).toHaveBeenCalledWith('/crew-compare'));
  });

  it('answers the cold start at once, because the router reads that answer without waiting', () => {
    expect(redirectSystemPath({ path: '/wrap', initial: true })).toBe('/wrap');
  });
});

describe('the screens around it', () => {
  const layout = read('app/_layout.tsx');

  it('knows every form sheet of the root layout, and the layout reports to it', () => {
    const sheets = [...layout.matchAll(/<Stack\.Screen\s+name="([^"]+)"\s+options=\{\{(?:(?!<Stack\.Screen)[\s\S])*?presentation: '(?!card)/g)].map((m) => m[1]!.split('/')[0]);
    expect(sheets).toEqual(SHEET_ROUTES);
    expect(layout).toContain('useEffect(() => bindNavigation(navigation), [navigation]);');
    expect(layout).toContain('unstable_nativeProps={{ onFinishTransitioning: transitionFinished }}');
    // Not inside leaveSheet: an SOS must not wait.
    expect(layout.match(/^ {6}routeNotification\(router/gm)).toHaveLength(2);
    expect(layout).not.toContain('leaveSheet(');
  });

  it('forgets the waiting screen when the user is signed out, also by the server', () => {
    expect(layout).toMatch(/useEffect\(\(\) => \{\s*if \(!user\) forgetNext\(\);\s*\}, \[user\]\);/);
  });

  // iOS mounts a modal again each time its header comes or goes. The Grid turns its own header on, so as a modal it mounted without end.
  it('never lets a screen above a sheet become a modal', () => {
    const own = /screenOptions=\{[^]*?presentation: '(\w+)'[^]*?gestureEnabled: true/.exec(layout)?.[1];
    const routes = ['(tabs)', 'set', 'grid'].map((name) => ({ key: name, name }));
    const options = (grid: object) => ({ '(tabs)': { options: {} }, set: { options: { presentation: 'formSheet' } }, grid: { options: grid } });
    expect(getModalRouteKeys(routes, options({}) as never)).toEqual(['set', 'grid']);
    expect(getModalRouteKeys(routes, options({ presentation: own }) as never)).toEqual(['set']);
  });

  it.each(['app/set/[setId].tsx', 'app/meeting-point-new.tsx', 'components/guide/GuideToSet.tsx', 'components/ArchivedBanner.tsx'])('opens no screen from %s while the sheet is open', (file) => {
    const calls = [...read(file).matchAll(/(leaveSheet\(\(\) => )?router\.(?:push|navigate|dismissTo)\(/g)];
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((m) => !m[1]).map((m) => m[0])).toEqual([]);
  });
});
