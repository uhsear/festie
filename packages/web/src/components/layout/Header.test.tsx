import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Mock TanStack Router
const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useLocation: vi.fn(() => ({ pathname: '/cards' })),
  useNavigate: vi.fn(() => mockNavigate),
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

// Mock auth store
const mockAuthStore = vi.fn();
let mockConnected = true;
let mockOffline = false;
let mockInFestival = true;
const mockFestival = { scheduleView: null as string | null, sets: [], days: [], currentFestival: null };
vi.mock('@festie/shared', () => ({
  useFestivalStore: (selector: (s: typeof mockFestival & { currentFestivalId: string | null; currentProfile: unknown }) => unknown) =>
    selector({ ...mockFestival, currentFestivalId: mockInFestival ? 'f1' : null, currentProfile: mockInFestival ? {} : null }),
  useAuthStore: (selector: (s: { user: unknown }) => unknown) => selector({ user: mockAuthStore() }),
  useUIStore: (selector: (s: { offlineMode: boolean; connected: boolean }) => unknown) =>
    selector({ offlineMode: mockOffline, connected: mockConnected }),
}));

vi.mock('@festie/shared/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/utils')>()),
}));

// Mock UserMenu to avoid complex child rendering
vi.mock('./UserMenu', () => ({
  default: ({ user }: { user: { username: string } }) => <div data-testid="user-menu">{user.username}</div>,
}));

// Mock FestivalModeToggle
vi.mock('../features/FestivalModeToggle', () => ({
  default: () => <div data-testid="festival-mode-toggle" />,
}));

const mockBadge = vi.hoisted(() => ({ value: { count: 0, dot: false, label: null as string | null } }));
vi.mock('../../hooks/useCrewAttention', () => ({ useCrewAttention: () => mockBadge.value }));
vi.mock('../../lib/installAnalytics', () => ({ postInstallEvent: vi.fn() }));

import Header from './Header';
import { postInstallEvent } from '../../lib/installAnalytics';
import { useThemeSync } from '../../lib/theme';

// AppShell owns theme sync; mount both so the toggle's effect on <html> is observable.
function HeaderWithThemeSync() {
  useThemeSync();
  return <Header />;
}
import { useInboxStore } from '@festie/shared/stores/inboxStore';
import { useUIStore as useRealUIStore } from '@festie/shared/stores/uiStore';
import { useLocation } from '@tanstack/react-router';

const PAUSED = 'Live updates paused, reconnecting…';

describe('Header', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthStore.mockReturnValue(null);
    mockConnected = true;
    mockOffline = false;
    mockInFestival = true;
    mockFestival.scheduleView = null;
    mockBadge.value = { count: 0, dot: false, label: null };
    useInboxStore.setState({ items: [], seenAt: null });
    document.documentElement.removeAttribute('data-theme');
  });

  function unreadItems(n: number) {
    return Array.from({ length: n }, (_, i) => ({
      id: `n${i}`,
      type: 'x',
      title: 't',
      body: 'b',
      createdAt: '2026-11-02T00:00:00.000Z',
      data: {},
    }));
  }

  it('lights the pressed tab at once, then opens its page', async () => {
    mockAuthStore.mockReturnValue({ id: 'u1', username: 'alice' });
    render(<Header />);
    const picks = screen.getByRole('link', { name: 'Picks' });
    act(() => picks.click());
    expect(picks).toHaveClass('text-accent-aqua');
    expect(picks).not.toHaveAttribute('aria-current');
    expect(mockNavigate).not.toHaveBeenCalled();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/picks' }));
  });

  it('scrolls the page to its top when its own tab is pressed again', () => {
    window.history.replaceState(null, '', '/picks');
    document.body.insertAdjacentHTML('beforeend', '<div data-page><main id="main-content"></main></div>');
    const scroller = document.querySelector('[data-page]')!;
    scroller.scrollTop = 700;
    scroller.scrollTo = vi.fn() as never;
    mockAuthStore.mockReturnValue({ id: 'u1', username: 'alice' });
    render(<Header />);
    act(() => screen.getByRole('link', { name: 'Picks' }).click());
    expect(scroller.scrollTo).toHaveBeenCalledOnce();
    scroller.remove();
    window.history.replaceState(null, '', '/');
  });

  it('shows the inbox bell only when signed in', () => {
    render(<Header />);
    expect(screen.queryByRole('link', { name: /^Inbox/ })).not.toBeInTheDocument();
  });

  it('gives a guest the sun, and a member the switch in the account menu instead', () => {
    const { unmount } = render(<Header />);
    expect(screen.getByLabelText('Light mode')).toBeInTheDocument();
    unmount();
    mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
    render(<Header />);
    expect(screen.queryByLabelText('Light mode')).not.toBeInTheDocument();
    expect(screen.getByTestId('user-menu')).toBeInTheDocument();
  });

  it('gives the bell a pressed state', () => {
    mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
    render(<Header />);
    expect(screen.getByRole('link', { name: /^Inbox/ })).toHaveClass('press-scale');
  });

  it('labels the bell with the unread count', () => {
    mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
    useInboxStore.setState({ items: unreadItems(3), seenAt: '2026-11-01T00:00:00.000Z' });
    render(<Header />);
    const bell = screen.getByRole('link', { name: 'Inbox, 3 unread' });
    expect(bell).toHaveAttribute('href', '/inbox');
    expect(bell).toHaveTextContent('3');
  });

  it('draws the bell count as a 20px solid disc at 12px, not a 10px tint', () => {
    mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
    useInboxStore.setState({ items: unreadItems(3), seenAt: '2026-11-01T00:00:00.000Z' });
    render(<Header />);
    const badge = screen.getByText('3');
    expect(badge.className).toContain('h-5');
    expect(badge.className).toContain('min-w-5');
    expect(badge.className).toContain('font-size-12');
    expect(badge.className).toContain('bg-accent-aqua');
    expect(badge.className).not.toContain('bg-accent-aqua/20');
  });

  it('caps the bell count at 9+', () => {
    mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
    useInboxStore.setState({ items: unreadItems(12), seenAt: '2026-11-01T00:00:00.000Z' });
    render(<Header />);
    expect(screen.getByRole('link', { name: 'Inbox, 12 unread' })).toHaveTextContent('9+');
  });

  it('renders the FESTIE logo', () => {
    render(<Header />);
    expect(screen.getByLabelText('FESTIE home')).toBeInTheDocument();
    expect(screen.getByText('FESTIE')).toBeInTheDocument();
  });

  it('shows no connection cue of its own while offline, because the offline banner owns that state', () => {
    mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
    render(<Header />);
    expect(screen.queryByText(PAUSED)).not.toBeInTheDocument();
  });

  it('hides the connection indicator for guests', () => {
    render(<Header />);
    expect(screen.queryByText(PAUSED)).not.toBeInTheDocument();
  });

  describe('socket-down cue', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
      mockConnected = false;
    });
    afterEach(() => vi.useRealTimers());

    it('stays silent for a short drop, then shows the paused label in a live region', () => {
      const { container } = render(<Header />);
      act(() => void vi.advanceTimersByTime(4000));
      expect(screen.queryByText(PAUSED)).not.toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(1500));
      expect(within(screen.getByRole('status')).getByText(PAUSED)).toBeInTheDocument();
      expect(screen.queryByText('Offline')).not.toBeInTheDocument();
      expect(container.querySelector('[aria-hidden="true"].bg-accent-amber')).not.toBeNull();
    });

    it('keeps a visible short label at phone widths so colour is not the only cue', () => {
      render(<Header />);
      act(() => void vi.advanceTimersByTime(5500));
      const short = screen.getByText('Live paused');
      expect(short).toHaveAttribute('aria-hidden', 'true');
      expect(short).toHaveClass('min-[481px]:hidden');
      expect(screen.getByText(PAUSED)).toHaveClass('max-[480px]:sr-only');
    });

    it('uses the short label from lg to 1365px too, where the tabs and SOS share the row', () => {
      render(<Header />);
      act(() => void vi.advanceTimersByTime(5500));
      expect(screen.getByText('Live paused')).toHaveClass('lg:max-[1365px]:inline');
      expect(screen.getByText(PAUSED)).toHaveClass('lg:max-[1365px]:sr-only');
    });

    it('stays silent while offline, signed out, or outside a festival', () => {
      mockOffline = true;
      const { unmount } = render(<Header />);
      act(() => void vi.advanceTimersByTime(6000));
      expect(screen.queryByText(PAUSED)).not.toBeInTheDocument();
      unmount();
      mockOffline = false;
      mockInFestival = false;
      const second = render(<Header />);
      act(() => void vi.advanceTimersByTime(6000));
      expect(screen.queryByText(PAUSED)).not.toBeInTheDocument();
      second.unmount();
      mockInFestival = true;
      mockAuthStore.mockReturnValue(null);
      render(<Header />);
      act(() => void vi.advanceTimersByTime(6000));
      expect(screen.queryByText(PAUSED)).not.toBeInTheDocument();
    });
  });

  it('floats the Crew count over the tab padding, so Map and More do not shift when it appears', () => {
    const { rerender } = render(<Header />);
    const crewLink = () => screen.getByRole('link', { name: /^Crew/ });
    const withoutBadge = crewLink().className;
    mockBadge.value = { count: 2, dot: false, label: '2' };
    rerender(<Header />);
    const badge = crewLink().querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(badge).toHaveTextContent('2');
    expect(badge).toHaveClass('absolute');
    expect(crewLink()).toHaveClass('relative');
    expect(crewLink().className).toBe(withoutBadge);
  });

  it('draws the Crew count solid, so the tab word does not show through', () => {
    mockBadge.value = { count: 2, dot: false, label: '2' };
    render(<Header />);
    const badge = screen.getByText('2');
    expect(badge).toHaveClass('bg-accent-aqua', 'ring-2');
    expect(badge).not.toHaveClass('bg-accent-aqua/20');
  });

  it('keeps the visible text (label, then count) inside the Crew tab name', () => {
    mockBadge.value = { count: 12, dot: false, label: '9+' };
    render(<Header />);
    expect(screen.getByRole('link', { name: 'Crew, 9+ new' }).textContent).toBe('Crew 9+');
  });

  it('renders main navigation landmark', () => {
    render(<Header />);
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument();
  });

  describe('desktop tabs for guest users', () => {
    it('shows Lineup, Picks, Crew and Map but no More button', () => {
      mockAuthStore.mockReturnValue(null);
      render(<Header />);
      for (const name of ['Lineup', 'Picks', 'Crew', 'Map']) {
        expect(screen.getByRole('link', { name })).toBeInTheDocument();
      }
      expect(screen.queryByRole('link', { name: 'More' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Timeline' })).not.toBeInTheDocument();
    });
  });

  describe('desktop tabs for logged-in users', () => {
    it('shows the five sections in shared order', () => {
      mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
      render(<Header />);
      const nav = screen.getByRole('navigation', { name: 'Main navigation' });
      expect(within(nav).getAllByRole('link').map((b) => b.textContent)).toEqual([
        'Lineup',
        'Picks',
        'Crew',
        'Map',
        'More',
      ]);
    });

    it('has no Wrap tab', () => {
      mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
      render(<Header />);
      expect(screen.queryByRole('link', { name: 'Wrap' })).not.toBeInTheDocument();
    });
  });

  it('sends the Lineup tab to the remembered view', () => {
    mockFestival.scheduleView = 'grid';
    // Grid needs a timed set: with none, Lineup goes to Cards.
    mockFestival.sets = [{ id: 's', startTime: '20:00', endTime: '21:00' }] as never;
    render(<Header />);
    expect(screen.getByRole('link', { name: 'Lineup' })).toHaveAttribute('href', '/grid');
  });

  describe('active tab detection', () => {
    it('marks Lineup as active on /cards', () => {
      vi.mocked(useLocation).mockReturnValue({ pathname: '/cards' } as ReturnType<typeof useLocation>);
      render(<Header />);
      expect(screen.getByRole('link', { name: 'Lineup' })).toHaveAttribute('aria-current', 'page');
    });

    it('marks Lineup as active on /', () => {
      vi.mocked(useLocation).mockReturnValue({ pathname: '/' } as ReturnType<typeof useLocation>);
      render(<Header />);
      expect(screen.getByRole('link', { name: 'Lineup' })).toHaveAttribute('aria-current', 'page');
    });

    it('keeps Lineup active on the timeline and grid views', () => {
      vi.mocked(useLocation).mockReturnValue({ pathname: '/timeline' } as ReturnType<typeof useLocation>);
      render(<Header />);
      expect(screen.getByRole('link', { name: 'Lineup' })).toHaveAttribute('aria-current', 'page');
    });

    it('keeps Crew active on /crew-plan', () => {
      vi.mocked(useLocation).mockReturnValue({ pathname: '/crew-plan' } as ReturnType<typeof useLocation>);
      render(<Header />);
      expect(screen.getByRole('link', { name: 'Crew' })).toHaveAttribute('aria-current', 'page');
    });
  });

  describe('tab navigation', () => {
    it('renders tabs as real links', () => {
      mockAuthStore.mockReturnValue({ id: '1', username: 'test' });
      render(<Header />);
      expect(screen.getByRole('link', { name: 'Picks' })).toHaveAttribute('href', '/picks');
    });
  });

  describe('theme preference', () => {
    beforeEach(() => {
      act(() => useRealUIStore.getState().setTheme('stage'));
      document.head.insertAdjacentHTML('beforeend', '<meta name="theme-color" content="#0a0a0a" />');
    });

    it('renders the Daylight toggle, unpressed by default', () => {
      render(<Header />);
      expect(screen.getByLabelText('Light mode')).toHaveAttribute('aria-pressed', 'false');
    });

    it('stage theme leaves data-theme unset and keeps the dark chrome colour', () => {
      document.documentElement.setAttribute('data-theme', 'daylight');
      render(<HeaderWithThemeSync />);
      expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
      expect(document.documentElement.style.colorScheme).toBe('dark');
      expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#0a0a0a');
    });

    it('tapping the toggle switches to daylight and back', async () => {
      const user = userEvent.setup();
      render(<HeaderWithThemeSync />);
      await user.click(screen.getByLabelText('Light mode'));
      expect(document.documentElement.dataset.theme).toBe('daylight');
      expect(document.documentElement.style.colorScheme).toBe('light');
      expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#f4f4f7');
      expect(screen.getByLabelText('Light mode')).toHaveAttribute('aria-pressed', 'true');
      await user.click(screen.getByLabelText('Light mode'));
      expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    });
  });

  describe('user menu', () => {
    it('renders UserMenu when user is logged in', () => {
      mockAuthStore.mockReturnValue({ id: '1', username: 'alice' });
      render(<Header />);
      expect(screen.getByTestId('user-menu')).toBeInTheDocument();
      expect(screen.getByText('alice')).toBeInTheDocument();
    });

    it('does not render UserMenu when user is not logged in', () => {
      mockAuthStore.mockReturnValue(null);
      render(<Header />);
      expect(screen.queryByTestId('user-menu')).not.toBeInTheDocument();
    });
  });

  it('hides the Install app button until a prompt is captured', () => {
    render(<Header />);
    // No beforeinstallprompt has fired (Firefox/Safari/jsdom): button no-ops, so
    // it must not render.
    expect(screen.queryByTestId('install-app-btn')).not.toBeInTheDocument();
  });

  it('reveals the Install app button after beforeinstallprompt fires', () => {
    render(<Header />);
    const evt = new Event('beforeinstallprompt');
    Object.assign(evt, { prompt: vi.fn(), userChoice: Promise.resolve({ outcome: 'accepted' }) });
    act(() => {
      window.dispatchEvent(evt);
    });
    expect(screen.getByTestId('install-app-btn')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Install app for Festie' })).toHaveTextContent('Install app');
  });

  describe('Install app click', () => {
    function capturePrompt(prompt: () => Promise<void>, outcome: 'accepted' | 'dismissed') {
      const evt = new Event('beforeinstallprompt');
      Object.assign(evt, { prompt, userChoice: Promise.resolve({ outcome }) });
      act(() => {
        window.dispatchEvent(evt);
      });
    }

    beforeEach(() => {
      window.__festieInstallPrompt = null;
    });

    it.each(['accepted', 'dismissed'] as const)('reports an %s prompt and hides the button', async (outcome) => {
      render(<Header />);
      capturePrompt(vi.fn().mockResolvedValue(undefined), outcome);
      vi.mocked(postInstallEvent).mockClear();
      await userEvent.click(screen.getByTestId('install-app-btn'));
      await waitFor(() => expect(screen.queryByTestId('install-app-btn')).not.toBeInTheDocument());
      expect(vi.mocked(postInstallEvent).mock.calls).toEqual([[outcome]]);
    });

    it('reports nothing when the prompt fails', async () => {
      render(<Header />);
      capturePrompt(vi.fn().mockRejectedValue(new Error('already used')), 'accepted');
      vi.mocked(postInstallEvent).mockClear();
      await userEvent.click(screen.getByTestId('install-app-btn'));
      await waitFor(() => expect(screen.queryByTestId('install-app-btn')).not.toBeInTheDocument());
      expect(postInstallEvent).not.toHaveBeenCalled();
    });

    it('hides a leftover button when the Help row already used the prompt', async () => {
      render(<Header />);
      capturePrompt(vi.fn().mockResolvedValue(undefined), 'accepted');
      vi.mocked(postInstallEvent).mockClear();
      window.__festieInstallPrompt = null;
      await userEvent.click(screen.getByTestId('install-app-btn'));
      await waitFor(() => expect(screen.queryByTestId('install-app-btn')).not.toBeInTheDocument());
      expect(postInstallEvent).not.toHaveBeenCalled();
    });
  });

  describe('guest sign-in entry', () => {
    it('renders a Sign in link to /login for guests', () => {
      mockAuthStore.mockReturnValue(null);
      render(<Header />);
      const link = screen.getByRole('link', { name: 'Sign in' });
      expect(link).toHaveAttribute('href', '/login');
    });

    it('does not render the Sign in link when logged in', () => {
      mockAuthStore.mockReturnValue({ id: '1', username: 'alice' });
      render(<Header />);
      expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    });
  });

  it('has no Support Me link in the header (it lives in Account help)', () => {
    render(<Header />);
    expect(screen.queryByText(/Support Me/)).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="paypal"]')).toBeNull();
  });

  it('keeps a constant header height: no shrink class after scrolling', () => {
    const main = document.createElement('div');
    main.id = 'main-content';
    document.body.appendChild(main);
    render(<Header />);
    main.scrollTop = 400;
    main.dispatchEvent(new Event('scroll'));
    expect(document.querySelector('header')).not.toHaveClass('shrunk');
    main.remove();
  });

  it('renders FestivalModeToggle', () => {
    render(<Header />);
    expect(screen.getByTestId('festival-mode-toggle')).toBeInTheDocument();
  });
});
