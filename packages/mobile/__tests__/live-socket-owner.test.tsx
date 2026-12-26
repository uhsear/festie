/**
 * Who owns the live socket. A tap on a notification can put a second copy of the tabs above the first, and Back closes
 * it again. The app must keep the one socket it had, or crew and SOS events and location sharing stop without a word.
 */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, useLayoutEffect, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TabLayout from '../app/(tabs)/_layout.web';
import LiveSocket from '../components/LiveSocket';
import { useLiveSocket } from '../lib/liveSocket';
import { read } from './read-source';

const h = vi.hoisted(() => {
  const store = (state: object) => Object.assign((select: (s: object) => unknown) => select(state), { getState: () => state });
  const Nothing = () => null;
  const auth = { user: { id: 'u1' }, userToken: 'tok' as string | null };
  return { store, Nothing, auth, open: 0, made: 0, stopSharing: vi.fn() };
});

vi.mock('react-native', () => ({
  Alert: {},
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('expo-router', () => ({
  Tabs: Object.assign(() => null, { Screen: h.Nothing }),
  useRouter: () => ({}),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('../lib/apiOrigin', () => ({ API_ORIGIN: 'https://api.test' }));
vi.mock('../components/FestieIcon', () => ({ default: h.Nothing }));
vi.mock('../hooks/useTokens', () => {
  const anything: object = new Proxy({}, { get: () => anything });
  return { typeStyle: () => ({}), useTokens: () => anything };
});
vi.mock('@festie/shared', () => ({ createStoreSink: () => ({}) }));
vi.mock('@festie/shared/services', () => ({
  createAuthErrorHandler: () => () => {},
  createSocket: () => {
    h.made += 1;
    h.open += 1;
    return { connected: true, active: true, emit: () => {}, connect: () => {}, disconnect: () => void (h.open -= 1) };
  },
}));
vi.mock('@festie/shared/hooks', () => ({
  useCrewRealtime: () => {},
  useRealtimeStoreSync: () => ({ backfill: null }),
  useRevocationRealtime: () => {},
}));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: h.store(h.auth),
  useCrewStore: h.store({ activeCrew: null }),
  useFestivalDataStore: h.store({ currentFestivalId: 'f1' }),
  useLiveLocationStore: h.store({ sharingCrewId: 'c1', setActiveCrew: () => {}, stopSharing: h.stopSharing }),
}));

let live: unknown;
function Probe() {
  const socket = useLiveSocket();
  useLayoutEffect(() => {
    live = socket;
  });
  return null;
}
function emptyPage() {
  const nothing = () => {};
  return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: { nodeType: 9, addEventListener: nothing }, addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
}
let root: { render: (node: ReactNode) => void; unmount: () => void };

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  h.open = 0;
  h.made = 0;
  h.stopSharing.mockClear();
  root = createRoot(emptyPage());
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('the live socket', () => {
  const show = (copies: number) =>
    act(async () => root.render(<><LiveSocket /><Probe />{Array.from({ length: copies }, (_, i) => <TabLayout key={i} />)}</>));

  it('stays the same one while a second copy of the tabs opens and closes', async () => {
    await show(1);
    const first = live;
    expect(first).toBeTruthy();
    await show(2);
    expect(h.open).toBe(1);
    await show(1);
    expect(live).toBe(first);
    expect(h).toMatchObject({ made: 1, open: 1 });
    expect(h.stopSharing).not.toHaveBeenCalled();
  });
});

// The native tabs load PNG files, which cannot run here, so this reads them.
describe('the layouts', () => {
  it('open the live socket once, at the root and not only after the splash, and never in the tabs', () => {
    expect(read('app/_layout.tsx').match(/^ *<LiveSocket \/>$/gm)).toHaveLength(1);
    for (const file of ['app/(tabs)/_layout.tsx', 'app/(tabs)/_layout.web.tsx']) {
      expect(read(file)).not.toMatch(/useRealtimeSync|LiveSocket/);
    }
  });
});
