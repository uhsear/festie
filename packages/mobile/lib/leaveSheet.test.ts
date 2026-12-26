import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getModalRouteKeys } from 'expo-router/build/react-navigation/native-stack/utils/getModalRoutesKeys';
import { resolveNavigationDestination } from 'expo-router/build/global-state/resolveNavigationDestination';
import { StackRouter } from 'expo-router/build/react-navigation/routers/StackRouter';
import { TabRouter } from 'expo-router/build/react-navigation/routers/TabRouter';
import { read } from '../__tests__/read-source';
import { redirectSystemPath } from '../app/+native-intent';
import { CLOSE_MAX_MS, leaveSheet, noteRoute, SHEET_ROUTES, transitionFinished } from './leaveSheet';

interface Route { key: string; name: string; params?: object; state?: State }
interface State { key: string; type: string; stale: false; index: number; routeNames: string[]; routes: Route[] }
type Reducer = { getStateForAction: (state: State, action: object, screens: object) => { state: State; affectedRouteKey?: string } | string };

const TABS = ['index', 'picks', 'map'];
const SCREENS = ['(tabs)', 'grid', 'compass', 'set/[setId]'];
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

const router = {
  canDismiss: () => root.index > 0,
  dismiss: () => {
    root = (reduce(root, { type: 'POP', payload: { count: 1 } }) as { state: State }).state;
    log.push('close');
    noteRoute(root.routes[root.index]!.name.split('/')[0], router);
  },
};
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
  noteRoute(root.routes[root.index]!.name.split('/')[0], router);
}
const showOnMap = () => leaveSheet(() => go('POP_TO', '(tabs)', 'map'));

beforeEach(() => {
  vi.useFakeTimers();
  open('set/[setId]');
});
afterEach(() => {
  transitionFinished();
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

  it('goes on when the system never reports the end, and only once', () => {
    showOnMap();
    vi.advanceTimersByTime(CLOSE_MAX_MS - 1);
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
    noteRoute('set', router);
    leaveSheet(() => go('PUSH', 'compass'));
    expect(log).toEqual(['PUSH compass']);
  });
});

describe('a link that opens the running app', () => {
  it('waits until the sheet is closed', async () => {
    const opened = vi.fn();
    void Promise.resolve(redirectSystemPath({ path: '/wrap', initial: false })).then(opened);
    await Promise.resolve();
    expect(log).toEqual(['close']);
    expect(opened).not.toHaveBeenCalled();
    transitionFinished();
    await vi.waitFor(() => expect(opened).toHaveBeenCalledWith('/wrap'));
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
    expect(layout).toContain('useEffect(() => noteRoute(segments[0], router), [segments, router]);');
    expect(layout).toContain('unstable_nativeProps={{ onFinishTransitioning: transitionFinished }}');
    expect(layout.match(/\brouteNotification\(router/g)).toHaveLength(2);
    expect(layout.match(/leaveSheet\(\(\) => routeNotification\(router/g)).toHaveLength(2);
  });

  // iOS mounts a modal again each time its header comes or goes. The Grid turns its own header on, so as a modal it mounted without end.
  it('never lets a screen above a sheet become a modal', () => {
    const own = /screenOptions=\{[^]*?presentation: '(\w+)'[^]*?gestureEnabled: true/.exec(layout)?.[1];
    const routes = ['(tabs)', 'set', 'grid'].map((name) => ({ key: name, name }));
    const options = (grid: object) => ({ '(tabs)': { options: {} }, set: { options: { presentation: 'formSheet' } }, grid: { options: grid } });
    expect(getModalRouteKeys(routes, options({}) as never)).toEqual(['set', 'grid']);
    expect(getModalRouteKeys(routes, options({ presentation: own }) as never)).toEqual(['set']);
  });

  it.each(['app/set/[setId].tsx', 'app/meeting-point-new.tsx', 'components/guide/GuideToSet.tsx'])('opens no screen from %s while the sheet is open', (file) => {
    const calls = [...read(file).matchAll(/(leaveSheet\(\(\) => )?router\.(?:push|navigate|dismissTo)\(/g)];
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((m) => !m[1]).map((m) => m[0])).toEqual([]);
  });
});
