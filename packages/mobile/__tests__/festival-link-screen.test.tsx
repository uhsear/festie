/** What a person sees and hears when a festie.us/f/<slug> link finds no festival. React runs for real, on parts that draw nothing. */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, type ReactNode } from 'react';
import { useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import FestivalLinkScreen from '../app/f/[slug]';
import type { EmptyStateProps } from '../components/EmptyState';

const h = vi.hoisted(() => ({
  state: null as EmptyStateProps | null,
  loading: null as string | null,
  announce: vi.fn(),
  dismissTo: vi.fn(),
  openBrowser: vi.fn(),
}));

vi.mock('react-native', () => ({ AccessibilityInfo: { announceForAccessibility: h.announce }, Platform: { OS: 'ios' } }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: h.openBrowser }));
vi.mock('expo-router', () => {
  const router = { dismissTo: h.dismissTo };
  return { Stack: { Screen: () => null }, useLocalSearchParams: () => ({ slug: 'fest-x' }), useRouter: () => router };
});
// LoadErrorState is the real one, so a failed load arrives here with its picture and message.
vi.mock('../components/EmptyState', () => ({
  default: (props: EmptyStateProps) => {
    h.state = props;
    h.loading = null;
    return null;
  },
}));
vi.mock('../components/LoadingState', () => ({
  default: ({ label }: { label: string }) => {
    h.loading = label;
    h.state = null;
    return null;
  },
}));

const loadFestivals = vi.fn<() => Promise<void>>();
let root: { render: (node: ReactNode) => void; unmount: () => void };
const open = () => act(async () => root.render(<FestivalLinkScreen />));

beforeEach(() => {
  vi.clearAllMocks();
  loadFestivals.mockReset().mockResolvedValue(undefined);
  h.state = null;
  h.loading = null;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  useUIStore.setState({ offlineMode: false });
  useFestivalDataStore.setState({ festivals: [], archivedFestivals: [], loadFestivals, loadArchivedFestivals: async () => {} });
  // The parts make no element, so React needs no more of a page than this.
  const nothing = () => {};
  root = createRoot({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: { nodeType: 9, addEventListener: nothing }, addEventListener: nothing });
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('a festival link that opens no festival', () => {
  it('says that the load failed, and Try again loads the list again', async () => {
    loadFestivals.mockRejectedValueOnce(new Error('no signal'));
    await open();
    expect(h.state).toMatchObject({ title: "Couldn't load festivals", illustration: 'loadError', action: { label: 'Try again' } });
    expect(h.announce).not.toHaveBeenCalled();

    let answer = () => {};
    loadFestivals.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await act(async () => h.state!.action!.onPress());
    expect(h.loading).toBe('Opening festival');
    expect(loadFestivals).toHaveBeenCalledTimes(2);

    await act(async () => answer());
    expect(h.state).toMatchObject({ title: 'Festival not found' });
  });

  it('says that an unknown festival is not found, aloud too, and opens its page on the web', async () => {
    await open();
    const line = 'It may not be out yet, or the link may be wrong.';
    expect(h.state).toMatchObject({ title: 'Festival not found', message: line, action: { label: 'Open on web' } });
    expect(h.announce.mock.calls).toEqual([[`Festival not found. ${line}`]]);
    h.state!.action!.onPress();
    expect(h.openBrowser).toHaveBeenCalledWith(expect.stringMatching(/\/f\/fest-x$/));
  });

  it.each(['failed', 'missing'])('offers the lineup when the festival is %s', async (outcome) => {
    if (outcome === 'failed') loadFestivals.mockRejectedValueOnce(new Error('no signal'));
    await open();
    expect(h.state!.secondaryAction!.label).toBe('Browse the lineup');
    h.state!.secondaryAction!.onPress();
    expect(h.dismissTo).toHaveBeenCalledWith('/(tabs)');
  });
});
