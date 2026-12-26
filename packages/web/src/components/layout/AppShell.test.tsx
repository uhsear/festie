import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useId, useSyncExternalStore } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import { useFestivalModeStore } from '@festie/shared';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import type { Festival, FestivalSet } from '@festie/shared/types';

// Mock all external dependencies to keep this a unit test on AppShell's
// rendering logic. The AppShell is a thin orchestrator — we verify basic
// structural rendering and conditional UI elements.

const mockNavigate = vi.fn();
let mockPathname = '/cards';
vi.mock('@tanstack/react-router', () => ({
  useLocation: vi.fn(() => ({ pathname: mockPathname })),
  useNavigate: vi.fn(() => mockNavigate),
  useRouter: vi.fn(() => ({ history: { push: vi.fn() } })),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
  Outlet: () => <div data-testid="outlet">Route content</div>,
}));

let mockUser: { id: string; username: string } | null = null;
const auth = vi.hoisted(() => ({ tell: (_: { user: unknown }) => {} }));
vi.mock('@festie/shared', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuthStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector({ user: mockUser, checkSession: vi.fn(async () => {}) }),
    { subscribe: (listener: typeof auth.tell) => void (auth.tell = listener) },
  ),
}));

let mockDetailSet: { id: string; startTime?: string } | null = null;
const mockSetDetailSet = vi.fn((set: { id: string } | null) => {
  mockDetailSet = set;
});
const mockSetDetailAutoSpotify = vi.fn();
let mockOffline = false;
const uiListeners = new Set<() => void>();
const subscribeUi = (listener: () => void) => {
  uiListeners.add(listener);
  return () => uiListeners.delete(listener);
};
/** Changes the open set the way the real store does: only the components that read it render again. */
const publishDetailSet = (set: typeof mockDetailSet) =>
  act(async () => {
    mockDetailSet = set;
    uiListeners.forEach((listener) => listener());
  });
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      useSyncExternalStore(subscribeUi, () =>
        selector({
          detailSet: mockDetailSet,
          offlineMode: mockOffline,
          setDetailSet: mockSetDetailSet,
          detailAutoSpotify: false,
          setDetailAutoSpotify: mockSetDetailAutoSpotify,
        }),
      ),
    { subscribe: vi.fn() },
  ),
}));

vi.mock('@festie/shared/hooks', () => ({
  useOffline: vi.fn(),
  useActiveSos: () => [],
  useFestival: () => ({ getStageName: () => undefined }),
}));

// The header is not memoised, so it renders exactly when the shell does.
const shell = vi.hoisted(() => ({ renders: 0 }));
vi.mock('./Header', () => ({
  default: function HeaderMock() {
    shell.renders += 1;
    return <div data-testid="header">Header</div>;
  },
}));
vi.mock('./BottomNav', () => ({ default: () => <div data-testid="bottom-nav">BottomNav</div> }));
vi.mock('./SubHeader', () => ({
  default: ({ dayOnly, festivalOnly }: { dayOnly: boolean; festivalOnly: boolean }) => (
    <div data-testid="sub-header" data-day-only={String(dayOnly)} data-festival-only={String(festivalOnly)}>
      SubHeader
    </div>
  ),
}));
vi.mock('./PageTransition', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="page-transition">{children}</div>,
}));
const detailPanel = vi.hoisted(() => ({
  fail: false,
  loads: 0,
  openerRef: undefined as { current: HTMLElement | null } | undefined,
  onCatch: undefined as (() => void) | undefined,
  seen: [] as { mount: string; open: boolean; set: string }[],
}));
// The chunk the shell loads is the host, with the panel inside it.
vi.mock('../features/SetSheetHost', (importOriginal) => {
  detailPanel.loads += 1;
  if (detailPanel.fail) throw new Error('chunk failed');
  return importOriginal();
});
vi.mock('../features/DetailPanel', () => {
  return {
    // Closed, the real panel renders nothing once its exit animation ends. `mount` changes when the panel remounts.
    default: function DetailPanelMock({ set, open, onCatch, openerRef }: { set: { id: string; startTime?: string }; open: boolean; onCatch?: () => void; openerRef?: { current: HTMLElement | null } }) {
      detailPanel.openerRef = openerRef;
      detailPanel.onCatch = onCatch;
      const mount = useId();
      detailPanel.seen.push({ mount, open, set: set.id });
      return open ? <div data-testid="detail-panel" data-set={set.id}>{set.startTime}</div> : null;
    },
  };
});
const banner = vi.hoisted(() => ({ queue: undefined as unknown }));
vi.mock('../features/OfflineBanner', async () => {
  const { useContext } = await import('react');
  const { OfflineQueueContext } = await import('../../hooks/useOfflineQueueBridge');
  return {
    default: function OfflineBannerMock() {
      banner.queue = useContext(OfflineQueueContext);
      return <div data-testid="offline-banner" />;
    },
  };
});
vi.mock('../features/UpdatePrompt', () => ({ default: () => <div data-testid="update-prompt" /> }));
const verifyEmail = vi.hoisted(() => ({ loads: 0 }));
vi.mock('../features/VerifyEmailBanner', () => {
  verifyEmail.loads += 1;
  return { default: () => <div data-testid="verify-email" /> };
});
let mockIosShouldShow = false;
vi.mock('../features/IOSInstallDrawer', () => ({ default: ({ open }: { open: boolean }) => <div data-testid="ios-install" data-open={String(open)} /> }));
const iosInstall = vi.hoisted(() => ({ loads: 0 }));
vi.mock('../../hooks/useIOSInstall', () => {
  iosInstall.loads += 1;
  return { useIOSInstall: () => ({ shouldShow: mockIosShouldShow, dismiss: vi.fn() }) };
});
const artistSheet = vi.hoisted(() => ({ loads: 0 }));
vi.mock('../features/ArtistSheetHost', () => {
  artistSheet.loads += 1;
  return { default: () => <div data-testid="artist-sheet" /> };
});
vi.mock('../features/FestivalDayBanner', () => ({ default: () => null }));
vi.mock('../features/ArchivedBanner', () => ({ default: () => null }));
vi.mock('../features/SosBanner', () => ({ default: () => <div data-testid="sos-banner" /> }));
vi.mock('./SosDock', () => ({ default: () => <div data-testid="sos-dock" /> }));
vi.mock('../features/Onboarding', () => ({ default: () => <div data-testid="onboarding" /> }));
vi.mock('../crew/LiveLocationSharing', () => ({ default: () => <div data-testid="live-location" /> }));
vi.mock('../../hooks/useRealtimeSync', () => ({ useRealtimeSync: vi.fn() }));
const push = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('../../hooks/usePushNotifications', () => ({ usePushNotifications: push.refresh }));
vi.mock('../../hooks/useScrollReset', () => ({ useScrollReset: vi.fn() }));
vi.mock('../../hooks/useOfflineQueueBridge', async () => {
  const { createContext } = await import('react');
  return { useOfflineQueueBridge: vi.fn(), OfflineQueueContext: createContext(null) };
});
// Must return the real hook's shape: AppShell destructures it to render the
// ?joinCrew= consent sheet, so a bare vi.fn() (undefined) would throw.
let mockJoinLoader: { pendingJoinCode: string | null; clearPendingJoin: () => void } = {
  pendingJoinCode: null,
  clearPendingJoin: () => {},
};
vi.mock('../crew/JoinCrewSheet', () => ({
  default: ({ code }: { code: string | null }) => (code ? <div data-testid="join-sheet">{code}</div> : null),
}));
vi.mock('../../hooks/useFestivalLoader', () => ({
  useFestivalLoader: vi.fn(() => mockJoinLoader),
}));
vi.mock('../../hooks/useFestivalMode', () => ({ useFestivalMode: vi.fn(() => ({ showDayBanner: false })) }));
vi.mock('../../router', () => ({ prefetchMainRoutes: vi.fn() }));
const mockUseThemeSync = vi.fn();
vi.mock('../../lib/theme', () => ({ useThemeSync: () => mockUseThemeSync() }));
const mockToast = vi.hoisted(() => vi.fn());
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));

import AppShell from './AppShell';
import { prefetchMainRoutes } from '../../router';
import { useFestivalLoader } from '../../hooks/useFestivalLoader';
import { useOfflineQueueBridge } from '../../hooks/useOfflineQueueBridge';

describe('AppShell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = null;
    mockDetailSet = null;
    mockIosShouldShow = false;
    localStorage.clear();
    useArtistSheetStore.setState({ isOpen: false, target: null });
    mockPathname = '/cards';
    mockJoinLoader = {
      pendingJoinCode: null,
      clearPendingJoin: vi.fn(),
    };
  });

  // Keep this first: the chunk is cached for the rest of the file once any test has opened an artist.
  it('starts the artist sheet chunk on the first press of an artist name, not before', async () => {
    render(<AppShell />);
    await act(async () => {});
    expect(artistSheet.loads).toBe(0);
    const name = document.createElement('button');
    name.className = 'artist-name-btn';
    document.body.append(name);
    fireEvent.pointerDown(name);
    await waitFor(() => expect(artistSheet.loads).toBe(1));
    name.remove();
  });

  // Keep this before any test that opens a set: the chunk is cached once a load succeeds.
  it('opens the set sheet on the next tap after its chunk failed to load', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    detailPanel.fail = true;
    mockDetailSet = { id: 's1' };
    const { rerender } = render(<AppShell />);
    await waitFor(() => expect(logged).toHaveBeenCalled());
    expect(detailPanel.loads).toBe(1);
    rerender(<AppShell />);
    expect(screen.queryByTestId('detail-panel')).not.toBeInTheDocument();

    detailPanel.fail = false;
    mockDetailSet = { id: 's2' };
    rerender(<AppShell />);
    expect(await screen.findByTestId('detail-panel')).toHaveAttribute('data-set', 's2');
    // A failed "open Spotify" tap must not carry over to the next set.
    expect(mockSetDetailAutoSpotify).toHaveBeenCalledWith(false);
    logged.mockRestore();
  });

  it.each(['/map', '/caught', '/rate', '/crew-plan', '/wrap', '/picks'])(
    'carries the festival picker, and nothing else, on %s',
    (path) => {
      mockPathname = path;
      render(<AppShell />);
      expect(screen.getByTestId('sub-header')).toHaveAttribute('data-festival-only', 'true');
    },
  );

  it.each([
    ['/cards', 'false'],
    ['/grid', 'false'],
    ['/festival-mode', 'false'],
    ['/compare', 'true'],
  ])('renders the sub-header on %s with dayOnly=%s', (path, dayOnly) => {
    mockPathname = path;
    render(<AppShell />);
    expect(screen.getByTestId('sub-header')).toHaveAttribute('data-day-only', dayOnly);
    expect(screen.getByTestId('sub-header')).toHaveAttribute('data-festival-only', 'false');
  });

  it.each(['/crew', '/account', '/inbox', '/admin'])('mounts no sub-header on %s', (path) => {
    mockPathname = path;
    render(<AppShell />);
    expect(screen.queryByTestId('sub-header')).not.toBeInTheDocument();
  });

  // The sheet mounts only after a tap, so a static import would put its whole tree in the entry chunk.
  it('loads the set sheet on demand instead of importing it into the entry chunk', async () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/layout/AppShell.tsx'), 'utf8');
    expect(source).not.toContain("import DetailPanel from '../features/DetailPanel'");
    expect(source).not.toMatch(/import SetSheetHost from/);
    expect(source).toContain("import('../features/SetSheetHost')");
    render(<AppShell />);
    expect(screen.queryByTestId('detail-panel')).not.toBeInTheDocument();
    mockDetailSet = { id: 's1' };
    render(<AppShell />);
    expect(await screen.findByTestId('detail-panel')).toBeInTheDocument();
  });

  // React.lazy would hold a cached chunk back ~300 ms (Suspense fallback throttle) on the first tap.
  it('shows the set sheet without the Suspense throttle once its chunk is cached', async () => {
    await import('../features/SetSheetHost');
    mockDetailSet = { id: 's1' };
    render(<AppShell />);
    await waitFor(() => expect(screen.getByTestId('detail-panel')).toBeInTheDocument(), { timeout: 200, interval: 10 });
  });

  it('hands the set sheet one opener ref that survives a switch to another set', async () => {
    mockDetailSet = { id: 's1' };
    const { rerender } = render(<AppShell />);
    await screen.findByTestId('detail-panel');
    const first = detailPanel.openerRef;
    expect(first).toEqual({ current: null });
    mockDetailSet = { id: 's2' };
    rerender(<AppShell />);
    expect(screen.getByTestId('detail-panel')).toHaveAttribute('data-set', 's2');
    expect(detailPanel.openerRef).toBe(first);
  });

  describe('the set sheet across close, switch and reopen', () => {
    const last = () => detailPanel.seen.at(-1)!;
    const start = async () => {
      mockDetailSet = { id: 's1' };
      const { rerender } = render(<AppShell />);
      await screen.findByTestId('detail-panel');
      const first = last().mount;
      return { first, show: (id: string | null) => { mockDetailSet = id ? { id } : null; rerender(<AppShell />); } };
    };

    it('keeps the panel and its last set while it leaves, so the exit can play', async () => {
      const { first, show } = await start();
      show(null);
      expect(last()).toEqual({ mount: first, open: false, set: 's1' });
    });

    it('switches sets inside the same panel, so the sheet does not move', async () => {
      const { first, show } = await start();
      show('s2');
      expect(last()).toEqual({ mount: first, open: true, set: 's2' });
    });

    it('keeps the panel when a finger catches it during the exit, so the drag goes on', async () => {
      const { first, show } = await start();
      const opener = (detailPanel.openerRef!.current = document.createElement('button'));
      show(null);
      act(() => detailPanel.onCatch!());
      expect(last()).toEqual({ mount: first, open: true, set: 's1' });
      expect(detailPanel.openerRef!.current).toBe(opener);
    });

    // Radix moves focus only when the panel mounts.
    it.each(['s1', 's2'])('opens %s during the exit as a new panel with no opener left from the old one', async (id) => {
      const { first, show } = await start();
      detailPanel.openerRef!.current = document.createElement('button');
      show(null);
      expect(detailPanel.openerRef!.current).not.toBeNull();
      show(id);
      expect(last()).toMatchObject({ open: true, set: id });
      expect(last().mount).not.toBe(first);
      expect(detailPanel.openerRef!.current).toBeNull();
    });
  });

  describe('an open set sheet and the live lineup', () => {
    const lineup = (festivalId: string, ...sets: { id: string; startTime?: string }[]) =>
      act(() =>
        useFestivalDataStore.setState({ currentFestival: { id: festivalId } as Festival, sets: sets as FestivalSet[] }),
      );
    beforeEach(() => useFestivalDataStore.setState({ currentFestival: null, sets: [] }));

    it('shows a time the organizer changed', async () => {
      lineup('f1', { id: 's1', startTime: '20:00' });
      mockDetailSet = { id: 's1', startTime: '20:00' };
      render(<AppShell />);
      expect(await screen.findByTestId('detail-panel')).toHaveTextContent('20:00');
      lineup('f1', { id: 's1', startTime: '21:30' });
      expect(screen.getByTestId('detail-panel')).toHaveTextContent('21:30');
    });

    it('closes and says so once when the organizer removes the set', async () => {
      lineup('f1', { id: 's1' }, { id: 's2' });
      mockDetailSet = { id: 's1' };
      const { rerender } = render(<AppShell />);
      await screen.findByTestId('detail-panel');
      lineup('f1', { id: 's2' });
      rerender(<AppShell />);
      expect(screen.queryByTestId('detail-panel')).not.toBeInTheDocument();
      expect(mockSetDetailAutoSpotify).toHaveBeenCalledWith(false);
      expect(mockToast.mock.calls).toEqual([[SET_SHEET_COPY.setLink.gone.message, 'info']]);
    });

    it('stays open when the lineup empties or another festival loads', async () => {
      lineup('f1', { id: 's1' });
      mockDetailSet = { id: 's1' };
      render(<AppShell />);
      await screen.findByTestId('detail-panel');
      lineup('f1');
      lineup('f2', { id: 's9' });
      expect(screen.getByTestId('detail-panel')).toHaveAttribute('data-set', 's1');
      expect(mockSetDetailSet).not.toHaveBeenCalled();
      expect(mockToast).not.toHaveBeenCalled();
    });

    it('keeps a set the loaded lineup never held, such as one from an API reply', async () => {
      lineup('f1', { id: 's2' });
      mockDetailSet = { id: 's1', startTime: '20:00' };
      render(<AppShell />);
      expect(await screen.findByTestId('detail-panel')).toHaveTextContent('20:00');
      lineup('f1', { id: 's2' }, { id: 's3' });
      expect(screen.getByTestId('detail-panel')).toHaveTextContent('20:00');
      expect(mockSetDetailSet).not.toHaveBeenCalled();
    });
  });

  it("gives the sync bar the offline queue on sign-in pages, so Sync now and Try again work", () => {
    mockPathname = '/verify-email';
    const bridge = {} as ReturnType<typeof useOfflineQueueBridge>;
    vi.mocked(useOfflineQueueBridge).mockReturnValue(bridge);
    render(<AppShell />);
    expect(banner.queue).toBe(bridge);
    vi.mocked(useOfflineQueueBridge).mockReset();
  });

  it('syncs the theme on sign-in pages, which render no Header', () => {
    mockPathname = '/login';
    render(<AppShell />);
    expect(screen.queryByTestId('header')).not.toBeInTheDocument();
    expect(mockUseThemeSync).toHaveBeenCalled();
  });

  it('shows the first-visit walkthrough on the lineup only, never over deep links', async () => {
    const { unmount } = render(<AppShell />);
    expect(await screen.findByTestId('onboarding')).toBeInTheDocument();
    unmount();
    for (const path of ['/set/s1', '/join', '/u/ada']) {
      mockPathname = path;
      const r = render(<AppShell />);
      expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument();
      r.unmount();
    }
  });

  it('renders the app shell structure with header, main content, and bottom nav', () => {
    render(<AppShell />);
    expect(screen.getByTestId('header')).toBeInTheDocument();
    expect(screen.getByTestId('bottom-nav')).toBeInTheDocument();
    expect(screen.getByTestId('outlet')).toBeInTheDocument();
  });

  it('mirrors low-power mode onto <html data-low-power>', () => {
    render(<AppShell />);
    expect(document.documentElement).not.toHaveAttribute('data-low-power');
    act(() => useFestivalModeStore.setState({ lowPowerMode: true }));
    expect(document.documentElement).toHaveAttribute('data-low-power');
    act(() => useFestivalModeStore.setState({ lowPowerMode: false }));
    expect(document.documentElement).not.toHaveAttribute('data-low-power');
  });

  it('renders the skip-to-content link for accessibility', () => {
    render(<AppShell />);
    const skipLink = screen.getByText('Skip to main content');
    expect(skipLink).toBeInTheDocument();
    expect(skipLink).toHaveAttribute('href', '#main-content');
    // Default navigation would add #main-content to the URL and a dead Back step.
    expect(fireEvent.click(skipLink)).toBe(false);
    expect(document.getElementById('main-content')).toHaveFocus();
  });

  it('renders a polite route announcer region', () => {
    render(<AppShell />);
    expect(screen.getAllByRole('status').some((el) => el.getAttribute('aria-live') === 'polite')).toBe(true);
  });

  it('renders the main content area with correct id', () => {
    render(<AppShell />);
    expect(document.getElementById('main-content')).toBeInTheDocument();
  });

  it.each(['/', '/login'])('makes #main-content a focus sink on %s so route changes can land in it', (path) => {
    mockPathname = path;
    render(<AppShell />);
    const main = document.getElementById('main-content');
    expect(main?.tagName).toBe('MAIN');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(main).toHaveAttribute('data-focus-sink');
    main?.focus();
    expect(document.activeElement).toBe(main);
  });

  // The guest banner was removed: guests get the full nav (parity with mobile)
  // and in-place GuestTeasers on /picks + /crew, so no banner renders for anyone.
  it('renders no guest banner regardless of auth state', () => {
    mockUser = null;
    render(<AppShell />);
    expect(screen.queryByText('Browsing as guest.')).not.toBeInTheDocument();
  });

  it('shows the legal footer to guests and hides it once signed in', () => {
    mockUser = null;
    const { unmount } = render(<AppShell />);
    expect(screen.getByRole('link', { name: /^Privacy/ })).toHaveAttribute('href', '/privacy.html');
    unmount();
    mockUser = { id: 'u1', username: 'asir' };
    render(<AppShell />);
    expect(screen.queryByRole('link', { name: /^Privacy/ })).not.toBeInTheDocument();
  });

  it('renders the guest footer inside the page wrapper so it follows long content', () => {
    render(<AppShell />);
    expect(screen.getByTestId('page-transition')).toContainElement(screen.getByRole('contentinfo', { name: 'Legal and help' }));
  });

  it('skips the guest footer on the grid, timeline and map, which fill the shell', () => {
    for (const path of ['/grid', '/timeline', '/map']) {
      mockPathname = path;
      const r = render(<AppShell />);
      expect(screen.queryByRole('contentinfo', { name: 'Legal and help' })).not.toBeInTheDocument();
      r.unmount();
    }
  });

  it('prefetches the main tabs for a signed-in user only', () => {
    mockUser = null;
    const guest = render(<AppShell />);
    expect(prefetchMainRoutes).not.toHaveBeenCalled();
    guest.unmount();
    mockUser = { id: 'u1', username: 'asir' };
    render(<AppShell />);
    expect(prefetchMainRoutes).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending prefetch when the shell unmounts', () => {
    const cancel = vi.fn();
    vi.mocked(prefetchMainRoutes).mockReturnValueOnce(cancel);
    mockUser = { id: 'u1', username: 'asir' };
    render(<AppShell />).unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('defers the festival fetches on sign-in pages only', () => {
    mockPathname = '/login';
    const login = render(<AppShell />);
    expect(useFestivalLoader).toHaveBeenLastCalledWith({ deferFestivals: true });
    login.unmount();
    mockPathname = '/cards';
    render(<AppShell />);
    expect(useFestivalLoader).toHaveBeenLastCalledWith({ deferFestivals: false });
  });

  // The sign-in pages render their own footer inside their route boundary (see router.test.ts).
  it('leaves the sign-in page footer to the page, so it never sits beside the fallback', () => {
    mockPathname = '/login';
    render(<AppShell />);
    expect(screen.queryByRole('contentinfo', { name: 'Legal and help' })).not.toBeInTheDocument();
  });

  it('renders auth screen layout for /login route', () => {
    mockPathname = '/login';
    render(<AppShell />);
    // On auth routes, the app shell chrome (header, bottom nav) should not render
    expect(screen.queryByTestId('header')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bottom-nav')).not.toBeInTheDocument();
  });

  it('shows the offline and update chrome on auth routes', () => {
    mockPathname = '/login';
    render(<AppShell />);
    expect(screen.getByTestId('offline-banner')).toBeInTheDocument();
    expect(screen.getByTestId('update-prompt')).toBeInTheDocument();
  });

  it('renders auth screen layout for /register route', () => {
    mockPathname = '/register';
    render(<AppShell />);
    expect(screen.queryByTestId('header')).not.toBeInTheDocument();
  });

  // ?joinCrew= consent sheet. The hook stages the code instead of enrolling the
  // visitor; without this UI the invite link silently does nothing.
  it('shows no join-crew sheet when no invite code is staged', () => {
    render(<AppShell />);
    expect(screen.queryByTestId('join-sheet')).not.toBeInTheDocument();
  });

  it('renders the join-crew sheet when a ?joinCrew= code is staged', async () => {
    mockJoinLoader.pendingJoinCode = 'abc123';
    render(<AppShell />);
    expect(await screen.findByTestId('join-sheet')).toHaveTextContent('abc123');
  });

  it('renders the join-crew sheet on auth routes too (post-registration staging)', async () => {
    mockPathname = '/register';
    mockJoinLoader.pendingJoinCode = 'abc123';
    render(<AppShell />);
    expect(await screen.findByTestId('join-sheet')).toBeInTheDocument();
  });

  // These overlays mount only when something asks for them, so a static import would put their trees in the entry chunk.
  it('keeps the on-demand overlays out of the entry chunk', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/layout/AppShell.tsx'), 'utf8');
    for (const name of ['IOSInstallDrawer', 'IOSInstallHost', 'PushRefresh', 'Onboarding', 'JoinCrewSheet', 'ArtistSheetHost']) {
      expect(source).not.toMatch(new RegExp(`import ${name} from`));
      expect(source).toContain(`import('`);
    }
  });

  it('loads the confirm-email notice only for a person whose email is not confirmed, and shows it only together with a page', async () => {
    const user = { id: 'u1', username: 'asir', email: 'a@b.co' };
    mockUser = user;
    auth.tell({ user: { ...user, emailVerified: true } });
    const { rerender, unmount } = render(<AppShell />);
    await act(async () => {});
    expect(verifyEmail.loads).toBe(0);

    auth.tell({ user: { ...user, emailVerified: false } });
    await vi.waitFor(() => expect(verifyEmail.loads).toBe(1));
    await act(async () => {});
    rerender(<AppShell />);
    expect(screen.queryByTestId('verify-email')).toBeNull();
    mockPathname = '/crew';
    rerender(<AppShell />);
    expect(screen.getByTestId('verify-email').parentElement).toHaveClass('notices');

    unmount();
    render(<AppShell />);
    expect(screen.getByTestId('verify-email')).toBeInTheDocument();
  });

  // Someone who needs help must never wait for a file, so nothing on the way to the SOS button may load late.
  it('keeps the SOS dock, its button and the SOS banner in the first script', () => {
    const read = (file: string) => readFileSync(resolve(process.cwd(), 'src/components', file), 'utf8');
    const shellSource = read('layout/AppShell.tsx');
    expect(shellSource).toMatch(/^import SosDock from '\.\/SosDock';$/m);
    expect(shellSource).toMatch(/^import SosBanner from '\.\.\/features\/SosBanner';$/m);
    expect(read('layout/SosDock.tsx')).toMatch(/^import SosRaiseButton from '\.\.\/crew\/SosRaiseButton';$/m);
    for (const file of ['layout/SosDock.tsx', 'features/SosBanner.tsx', 'crew/SosRaiseButton.tsx']) {
      expect(read(file)).not.toMatch(/\bimport\(|createLazyMount|\blazy\(/);
    }
  });

  it('does not load the walkthrough for a returning visitor, and shows it to a first visit', async () => {
    localStorage.setItem('festie_onboarding_completed', 'true');
    const returning = render(<AppShell />);
    await act(async () => {});
    expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument();
    returning.unmount();
    localStorage.clear();
    render(<AppShell />);
    expect(await screen.findByTestId('onboarding')).toBeInTheDocument();
  });

  it('skips the walkthrough for a first visit that arrives through an invite link, and never loads it', async () => {
    window.history.replaceState({}, '', '/?joinCrew=ABCD1234');
    try {
      const view = render(<AppShell />);
      await act(async () => {});
      expect(localStorage.getItem('festie_onboarding_completed')).toBe('true');
      view.unmount();
      // The link is gone by the time the guest reaches /cards after sign-up: the flag keeps the walkthrough away.
      window.history.replaceState({}, '', '/');
      render(<AppShell />);
      await act(async () => {});
      expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument();
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });

  it('mounts the iOS install sheet only once it is due, and loads its code on an iPhone or iPad only', async () => {
    mockIosShouldShow = true;
    const elsewhere = render(<AppShell />);
    await act(async () => {});
    expect(iosInstall.loads).toBe(0);
    elsewhere.unmount();
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    (document as { ontouchend?: null }).ontouchend = null;
    try {
      mockIosShouldShow = false;
      const idle = render(<AppShell />);
      await waitFor(() => expect(iosInstall.loads).toBe(1));
      await act(async () => {});
      expect(screen.queryByTestId('ios-install')).not.toBeInTheDocument();
      idle.unmount();
      mockIosShouldShow = true;
      render(<AppShell />);
      expect(await screen.findByTestId('ios-install')).toHaveAttribute('data-open', 'true');
    } finally {
      agent.mockRestore();
      delete (document as { ontouchend?: null }).ontouchend;
    }
  });

  it.each(['/cards', '/login/discord'])('refreshes the alerts on %s once they are allowed, and loads no push code before', async (path) => {
    mockPathname = path;
    const allow = (permission: string) => vi.stubGlobal('Notification', { permission });
    try {
      allow('granted');
      const guest = render(<AppShell />);
      guest.unmount();
      mockUser = { id: 'u1', username: 'asir' };
      allow('default');
      const notAsked = render(<AppShell />);
      await act(async () => {});
      expect(push.refresh).not.toHaveBeenCalled();
      notAsked.unmount();
      allow('granted');
      render(<AppShell />);
      await waitFor(() => expect(push.refresh).toHaveBeenCalledWith({ deferKeyUntilGranted: true }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('mounts the artist sheet host when an artist is opened, and keeps it for the exit animation', async () => {
    const { rerender } = render(<AppShell />);
    await act(async () => {});
    expect(screen.queryByTestId('artist-sheet')).not.toBeInTheDocument();
    act(() => useArtistSheetStore.setState({ isOpen: true }));
    expect(await screen.findByTestId('artist-sheet')).toBeInTheDocument();
    act(() => useArtistSheetStore.setState({ isOpen: false }));
    rerender(<AppShell />);
    expect(screen.getByTestId('artist-sheet')).toBeInTheDocument();
  });

  it('opens and closes both sheets without rendering the shell chrome again', async () => {
    render(<AppShell />);
    await act(async () => {});
    shell.renders = 0;
    await publishDetailSet({ id: 's1' });
    expect(await screen.findByTestId('detail-panel')).toHaveAttribute('data-set', 's1');
    await publishDetailSet(null);
    expect(screen.queryByTestId('detail-panel')).not.toBeInTheDocument();
    detailPanel.seen = [];
    act(() => useArtistSheetStore.setState({ isOpen: true }));
    expect(await screen.findByTestId('artist-sheet')).toBeInTheDocument();
    act(() => useArtistSheetStore.setState({ isOpen: false }));
    expect(shell.renders).toBe(0);
    // The two sheets do not render each other either.
    expect(detailPanel.seen).toEqual([]);
  });

  // The owner decided SOS sends at once, so a signed-in user has the banner, dock and live-share host on the first render.
  it('puts SOS and live location in the first render for a signed-in user', () => {
    mockUser = { id: 'u1', username: 'asir' };
    render(<AppShell />);
    expect(screen.getByTestId('sos-banner')).toBeInTheDocument();
    expect(screen.getByTestId('sos-dock')).toBeInTheDocument();
    expect(screen.getByTestId('live-location')).toBeInTheDocument();
  });

  it('leaves SOS and live location out for a guest, who has no crew', () => {
    render(<AppShell />);
    expect(screen.queryByTestId('sos-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sos-dock')).not.toBeInTheDocument();
    expect(screen.queryByTestId('live-location')).not.toBeInTheDocument();
  });

  it('keeps the offline row and the SOS above the page area, so they never scroll away', () => {
    mockUser = { id: 'u1', username: 'asir' };
    render(<AppShell />);
    const [offline, sos, notices, page] = [
      screen.getByTestId('offline-banner'),
      screen.getByTestId('sos-banner'),
      document.querySelector('.notices')!,
      document.getElementById('main-content')!,
    ];
    expect(page).not.toContainElement(sos);
    expect(page).not.toContainElement(offline);
    for (const [first, second] of [[offline, sos], [sos, notices], [notices, page]] as const) {
      expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  describe('two notices at most', () => {
    /** Which of the notices the shell hides. An empty string is a closed one: an empty live region. */
    const hidden = (notices: string[], outside = '') => {
      const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
      const rule = css.match(/\n(\.notices [^{}]*)\{\s*display: none;\s*\}/)![1]!;
      const container = document.createElement('div');
      container.innerHTML = `<div ${outside}></div><div class="notices">${notices.map((n) => `<div>${n}</div>`).join('')}</div>`;
      return notices.filter((_, i) => container.querySelector('.notices')!.children[i]!.matches(rule));
    };

    it('shows the first two and hides the rest', () => {
      expect(hidden(['news', 'email', 'day', 'ended'])).toEqual(['day', 'ended']);
    });

    it.each([
      [['', 'email', '', 'ended'], []],
      [['', 'email', 'day', 'ended'], ['ended']],
    ])('does not count a closed notice: %j', (notices, gone) => {
      expect(hidden(notices)).toEqual(gone);
    });

    it.each(['data-failed', 'data-update'])('leaves one place beside %s', (outside) => {
      expect(hidden(['news', '', 'day', 'ended'], outside)).toEqual(['day', 'ended']);
    });

    it.each(['offline-banner', 'update-prompt'])('has %s as an earlier sibling, which that rule needs', (outside) => {
      render(<AppShell />);
      expect(document.querySelector(`[data-testid="${outside}"] ~ .notices`)).toBeInTheDocument();
    });

    it('keeps one notice when failed changes and a new version both show', () => {
      expect(hidden(['news', 'day'], 'data-failed data-update')).toEqual(['day']);
    });
  });

  it('opens the artist sheet on the next tap after its chunk failed to load', async () => {
    // Earlier tests cached the chunk, so this one loads its own copy of the shell and of the sheet's store.
    vi.resetModules();
    let fail = true;
    vi.doMock('../features/ArtistSheetHost', () => {
      if (fail) throw new Error('chunk failed');
      return { default: () => <div data-testid="artist-sheet" /> };
    });
    const { default: FreshShell } = await import('./AppShell');
    const { useArtistSheetStore: store } = await import('@festie/shared/stores/artistSheetStore');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<FreshShell />);
    act(() => store.getState().open({ name: 'HAYLA' } as never));
    await waitFor(() => expect(logged).toHaveBeenCalledWith('A lazy component failed to load:', expect.anything()));
    expect(screen.queryByTestId('artist-sheet')).not.toBeInTheDocument();

    fail = false;
    act(() => store.getState().open({ name: 'HAYLA' } as never));
    expect(await screen.findByTestId('artist-sheet')).toBeInTheDocument();
    logged.mockRestore();
  });
});

describe('RouteFallback', () => {
  it('is not aria-busy, so its loading and slow messages are announced', async () => {
    const { RouteFallback } = await import('./AppShell');
    render(<RouteFallback />);
    expect(screen.getByRole('status')).not.toHaveAttribute('aria-busy');
  });

  it('says the load is slow with a Reload button after 8 seconds', async () => {
    vi.useFakeTimers();
    try {
      const { RouteFallback } = await import('./AppShell');
      render(<RouteFallback />);
      expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(8000);
      });
      expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
      expect(screen.getByText(/Still loading/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says to reconnect while offline', async () => {
    mockOffline = true;
    try {
      const { RouteFallback } = await import('./AppShell');
      render(<RouteFallback />);
      expect(screen.getByText(/You're offline\. Reconnect to open this page\./)).toBeInTheDocument();
    } finally {
      mockOffline = false;
    }
  });
});
