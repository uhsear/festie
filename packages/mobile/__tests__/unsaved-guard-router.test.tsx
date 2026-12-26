/**
 * The question before unsaved work is dropped, on the real parts of the installed expo-router: its stack reducer, its
 * navigation tree reducer, its removal events and its usePreventRemove. Only the drawing and the dialog are stand-ins.
 */
import Module, { createRequire } from 'node:module';
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, useLayoutEffect, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLeaveGuard, useUnsavedGuard } from '../components/admin/useUnsavedGuard';

interface Action { type: string; payload?: object; source?: string; target?: string }
interface Route { key: string; name: string }
interface Tree { key: string; index: number; routes: Route[] }
type Provider = (props: { children?: ReactNode; [prop: string]: unknown }) => ReactNode;
type RemovalEvent = (event: { data: { action: Action } }) => void;
interface Dialog { visible: boolean; onConfirm: () => void; onCancel: () => void }

const h = vi.hoisted(() => ({ user: null as object | null, dialog: null as unknown }));

const router = vi.hoisted(() => ({ load: (_file: string): unknown => null }));
vi.mock('expo-router', () => {
  // The reducer asks these two only for the platform and the manifest, and neither loads in node.
  const node = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
  const real = node._load;
  node._load = (request, ...rest) => (request === 'react-native' || request === 'expo-constants' ? {} : real(request, ...rest));
  const load = createRequire(import.meta.url);
  router.load = (file) => load(`expo-router/build/${file}`);
  return {
    ...(router.load('react-navigation/core/usePreventRemove') as object),
    ...(router.load('react-navigation/core/useNavigation') as object),
    ...(router.load('react-navigation/core/useIsFocused') as object),
  };
});
vi.mock('@festie/shared/stores', () => ({ useAuthStore: { getState: () => ({ user: h.user }) } }));
vi.mock('../components/admin/ConfirmDialog', () => ({
  default: (props: Dialog) => {
    h.dialog = props;
    return null;
  },
}));

const { RemovalPreventionProvider, PreventRemovalProvider, useRoutesWithRemovalPrevented } = router.load('global-state/removalPrevention') as {
  RemovalPreventionProvider: Provider; PreventRemovalProvider: Provider; useRoutesWithRemovalPrevented: () => ReadonlySet<string>;
};
const { useNavigationTreeReducer } = router.load('global-state/useNavigationTreeReducer') as {
  useNavigationTreeReducer: (options: object) => { state: Tree; report: object; consumeReportEvents: object; handleAction: (action: Action) => void };
};
const { useNavigationTreeReportEvents } = router.load('global-state/useNavigationTreeReportEvents') as {
  useNavigationTreeReportEvents: (report: object, consume: object, history: object) => void;
};
const { NavigationContext } = router.load('react-navigation/core/NavigationContext') as { NavigationContext: { Provider: Provider } };
const { IsFocusedContext } = router.load('react-navigation/core/useIsFocused') as { IsFocusedContext: { Provider: Provider } };
const { StackRouter } = router.load('react-navigation/routers/StackRouter') as {
  StackRouter: (options: object) => { getStateForAction: (state: object, action: object, options: object) => unknown };
};

const NAMES = ['(tabs)', 'admin/festival-edit', 'admin/festival-map', 'set/[setId]', '(auth)'];
const stack = StackRouter({});
const registry = new Map([['root', { reduce: (state: object, action: object) => stack.getStateForAction(state, action, { routeNames: NAMES, routeParamList: {}, routeGetIdList: {} }) }]]);

let tree: Tree;
let send: (action: Action) => void;
let dirty: boolean;
let listeners: { key: string; type: string; run: RemovalEvent }[];

function EditScreen() {
  return useUnsavedGuard(dirty).leaveDialog;
}
/** A screen with a Cancel button and an exit of its own, such as the festival editor. */
let guard: ReturnType<typeof useLeaveGuard>;
function OwnButtonsScreen() {
  const own = useLeaveGuard(dirty);
  useLayoutEffect(() => {
    guard = own;
  });
  return null;
}
const SCREENS: Record<string, () => ReactNode> = { 'admin/festival-edit': EditScreen, 'admin/festival-map': OwnButtonsScreen };
function Screen({ name }: { name: string }) {
  const Content = SCREENS[name];
  return Content ? <Content /> : null;
}
const navigationOf = (key: string) => ({
  addListener: (type: string, run: RemovalEvent) => {
    const entry = { key, type, run };
    listeners.push(entry);
    return () => void (listeners = listeners.filter((l) => l !== entry));
  },
  dispatch: (action: Action) => send(action),
});
const emit = (key: string, type: string, action: Action) =>
  listeners.filter((l) => l.key === key && l.type === type).forEach((l) => l.run({ data: { action } }));
const screens = new Map<string, ReturnType<typeof navigationOf>>();
const navigationFor = (key: string) => screens.get(key) ?? screens.set(key, navigationOf(key)).get(key)!;

function App({ initialState }: { initialState: object }) {
  const { state, report, consumeReportEvents, handleAction } = useNavigationTreeReducer({ initialState, registry, routesWithRemovalPrevented: useRoutesWithRemovalPrevented() });
  useNavigationTreeReportEvents(report, consumeReportEvents, { apply: () => {} });
  useLayoutEffect(() => {
    tree = state;
    send = handleAction;
  });
  return state.routes.map(({ key, name }, i) => (
    <PreventRemovalProvider key={key} routeKey={key} emitRemovalEvent={emit}>
      <IsFocusedContext.Provider value={i === state.index}>
        <NavigationContext.Provider value={navigationFor(key)}><Screen name={name} /></NavigationContext.Provider>
      </IsFocusedContext.Provider>
    </PreventRemovalProvider>
  ));
}

function emptyPage() {
  const nothing = () => {};
  const ownerDocument = { nodeType: 9, addEventListener: nothing };
  return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument, addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
}

let root: { render: (node: ReactNode) => void; unmount: () => void };
async function open(...above: string[]) {
  const routes = ['(tabs)', ...above].map((name) => ({ key: name, name }));
  const initialState = { key: 'root', type: 'stack', stale: false, routeKeySeq: 9, index: above.length, routeNames: NAMES, routes };
  await act(async () => root.render(<RemovalPreventionProvider><App initialState={initialState} /></RemovalPreventionProvider>));
}
const go = (action: Action) => act(async () => send(action));
const names = () => tree.routes.map((r) => r.name);
const dialog = () => h.dialog as Dialog;

const POP = { type: 'POP', payload: { count: 1 }, source: 'admin/festival-edit', target: 'root' };
const LEAVE: [string, Action][] = [
  ['the header Back, or an edge swipe that the system hands back', POP],
  ['the Android back button', { type: 'GO_BACK' }],
  ['a link to a tab', { type: 'POP_TO', payload: { name: '(tabs)' } }],
];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  h.user = { id: 'u1' };
  dirty = true;
  listeners = [];
  screens.clear();
  root = createRoot(emptyPage());
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('unsaved organizer work', () => {
  it.each(LEAVE)('is kept, and the question shows, on %s', async (_name, action) => {
    await open('admin/festival-edit');
    expect(dialog().visible).toBe(false);
    await go(action);
    expect(names()).toEqual(['(tabs)', 'admin/festival-edit']);
    expect(dialog().visible).toBe(true);
  });

  it.each(LEAVE)('goes after Discard, on %s', async (_name, action) => {
    await open('admin/festival-edit');
    await go(action);
    await act(async () => dialog().onConfirm());
    expect(names()).toEqual(['(tabs)']);
  });

  it('stays after Keep editing, and the next Back asks again', async () => {
    await open('admin/festival-edit');
    await go(POP);
    await act(async () => dialog().onCancel());
    expect(dialog().visible).toBe(false);
    expect(names()).toEqual(['(tabs)', 'admin/festival-edit']);
    await go(POP);
    expect(dialog().visible).toBe(true);
  });

  it('asks nothing when nothing is unsaved', async () => {
    dirty = false;
    await open('admin/festival-edit');
    await go(POP);
    expect(names()).toEqual(['(tabs)']);
  });

  it('asks nothing when a sheet above it closes, or when an SOS opens above it', async () => {
    await open('admin/festival-edit', 'set/[setId]');
    await go({ type: 'POP', payload: { count: 1 }, source: 'set/[setId]', target: 'root' });
    await go({ type: 'PUSH', payload: { name: '(tabs)' } });
    expect(names()).toEqual(['(tabs)', 'admin/festival-edit', '(tabs)']);
    expect(dialog().visible).toBe(false);
  });

  // The question is a native window. It would cover the page of the SOS.
  describe.each(LEAVE)('with an SOS above the question of %s', (_name, action) => {
    beforeEach(async () => {
      await open('admin/festival-edit');
      await go(action);
      expect(dialog().visible).toBe(true);
      await go({ type: 'PUSH', payload: { name: '(tabs)' } });
    });

    it('hides the question, and shows it again when the person returns', async () => {
      expect(names()).toEqual(['(tabs)', 'admin/festival-edit', '(tabs)']);
      expect(dialog().visible).toBe(false);
      await go({ type: 'GO_BACK' });
      expect(names()).toEqual(['(tabs)', 'admin/festival-edit']);
      expect(dialog().visible).toBe(true);
    });

    it('leaves the edit screen on Discard after the return', async () => {
      await go({ type: 'GO_BACK' });
      await act(async () => dialog().onConfirm());
      expect(names()).toEqual(['(tabs)']);
    });

    it('keeps the guard on with Keep editing after the return', async () => {
      await go({ type: 'GO_BACK' });
      await act(async () => dialog().onCancel());
      expect(dialog().visible).toBe(false);
      await go(action);
      expect(names()).toEqual(['(tabs)', 'admin/festival-edit']);
      expect(dialog().visible).toBe(true);
    });
  });

  it("runs the screen's own way back after its Cancel button asked", async () => {
    await open('admin/festival-map');
    await act(async () => guard.ask());
    expect(guard.asking).toBe(true);
    await act(async () => guard.discard(() => send({ type: 'GO_BACK' })));
    expect(names()).toEqual(['(tabs)']);
  });

  it('forgets a held Back after Keep editing, so a later Cancel goes its own way', async () => {
    await open('admin/festival-map');
    await go({ type: 'GO_BACK' });
    expect(guard.asking).toBe(true);
    await act(async () => guard.stay());
    const back = vi.fn();
    await act(async () => guard.discard(back));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('lets a finished exit through in the same step, with no question', async () => {
    await open('admin/festival-map');
    await act(async () => {
      guard.allowLeave();
      send({ type: 'GO_BACK' });
    });
    expect(names()).toEqual(['(tabs)']);
    expect(guard.asking).toBe(false);
  });

  it('does not hold a person who is signed out on the screen', async () => {
    await open('admin/festival-edit');
    h.user = null;
    await go({ type: 'REPLACE', payload: { name: '(auth)' } });
    expect(names()).toEqual(['(tabs)', '(auth)']);
  });
});
