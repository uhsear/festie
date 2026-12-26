import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ACCOUNT_COPY, ACCOUNT_SECTIONS } from '@festie/shared/constants';
import * as checkin from '@festie/shared/services/checkin';

// Mock the router — account.tsx redirects to /login via useNavigate when no user.
const mockNavigate = vi.fn().mockResolvedValue(undefined);
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useLocation: ({ select }: { select: (l: { hash: string }) => unknown }) => select({ hash: window.location.hash.slice(1) }),
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

// account.tsx imports the auth store from the deep path, not the barrel.
const storeState: Record<string, unknown> = {};
vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(storeState)),
}));

// Stub the section sub-components and Avatar so the page is isolated; we only
// assert that each section renders, not its internals (covered by their own tests).
vi.mock('../components/account/ProfileSection', () => ({
  default: () => <div data-testid="profile-section" />,
}));
vi.mock('../components/account/PasswordSection', () => ({
  default: () => <div data-testid="password-section" />,
}));
vi.mock('../components/account/SignInMethodsSection', () => ({
  default: () => <div data-testid="sign-in-methods" />,
}));
const { mockUnregisterPush } = vi.hoisted(() => ({ mockUnregisterPush: vi.fn() }));
vi.mock('../hooks/usePushNotifications', () => ({ unregisterPushOnSignOut: mockUnregisterPush }));
vi.mock('../components/account/NotificationSection', () => ({
  default: () => <div data-testid="notification-section" />,
}));
vi.mock('../components/account/DangerZone', () => ({
  default: () => <div data-testid="danger-zone" />,
}));
vi.mock('../components/account/PaymentHandlesSection', () => ({
  default: () => <div data-testid="payment-handles-section" />,
}));
vi.mock('../components/account/PrivacySection', () => ({
  default: () => <div data-testid="privacy-section" />,
}));
vi.mock('../components/account/PublicScheduleSection', () => ({
  default: () => <div data-testid="public-schedule-section" />,
}));
vi.mock('../components/account/DevicesSection', () => ({
  default: () => <div data-testid="devices-section" />,
}));
vi.mock('../components/account/HelpSection', () => ({
  default: () => <div data-testid="help-section" />,
}));
vi.mock('../components/account/HistorySection', () => ({
  default: () => <div data-testid="history-section" />,
}));
vi.mock('../components/account/AccountIdentityCard', () => ({
  default: () => <div data-testid="identity-card" />,
}));
vi.mock('../components/account/EmailSection', () => ({
  default: () => <div data-testid="email-section" />,
}));
vi.mock('../components/account/ThemeSection', () => ({
  default: () => <div data-testid="theme-section" />,
}));
vi.mock('../components/account/HapticsSection', () => ({
  default: () => <div data-testid="haptics-section" />,
}));
vi.mock('../components/account/DataExportSection', () => ({
  default: () => <div data-testid="data-export-section" />,
}));
vi.mock('../components/features/LowPowerToggle', () => ({
  default: () => <div data-testid="low-power-toggle" />,
}));

vi.mock('../components/features/OfflineReadinessCard', () => ({
  default: ({ festivalId, festivalName }: { festivalId: string; festivalName?: string }) => (
    <div data-testid="offline-card">{`${festivalId} ${festivalName}`}</div>
  ),
}));

// Pass-through error boundary so a render throw isn't swallowed in tests.
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import type { Festival } from '@festie/shared/types';
import AccountPage from './account';

const mockLogout = vi.fn().mockResolvedValue(undefined);

// Sections below the first screen mount when they come near the viewport. This stub reports every observed element as
// near at once (`auto`), or holds them until a test calls `reveal`.
const observed: Array<{ callback: IntersectionObserverCallback; target: Element; options?: IntersectionObserverInit }> = [];
let autoIntersect = true;
class FakeIntersectionObserver {
  constructor(
    private callback: IntersectionObserverCallback,
    private options?: IntersectionObserverInit,
  ) {}
  observe(target: Element) {
    if (autoIntersect) this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as never);
    else observed.push({ callback: this.callback, target, options: this.options });
  }
  unobserve() {}
  disconnect() {}
}
const realIntersectionObserver = window.IntersectionObserver;
const setIntersectionObserver = (value: unknown) => {
  (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = value;
};
function reveal(target: Element) {
  const hit = observed.find((o) => o.target === target);
  act(() => hit!.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as never));
}

function setStoreState(overrides: Record<string, unknown> = {}) {
  Object.keys(storeState).forEach((k) => delete storeState[k]);
  Object.assign(storeState, {
    user: {
      id: 'u1',
      name: 'Test User',
      username: 'testuser',
      email: 'test@festie.us',
    },
    isAdmin: false,
    logout: mockLogout,
    ...overrides,
  });
}

describe('AccountPage', () => {
  beforeEach(() => {
    setIntersectionObserver(FakeIntersectionObserver);
    autoIntersect = true;
    observed.length = 0;
    vi.clearAllMocks();
    useUIStore.setState({ offlineMode: false });
    setStoreState();
  });
  afterEach(() => {
    setIntersectionObserver(realIntersectionObserver);
  });

  it('renders the identity card and the page title', () => {
    render(<AccountPage />);
    expect(screen.getByTestId('identity-card')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: ACCOUNT_COPY.title })).toBeInTheDocument();
  });

  it('scrolls the Danger zone into view for the /account#danger link on the public delete-account page', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    window.location.hash = '#danger';
    try {
      render(<AccountPage />);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.instances[0]).toBe(screen.getByTestId('danger-zone').parentElement);
    } finally {
      window.location.hash = '';
    }
  });

  it('keeps re-pinning #danger after mount, because the route scroll reset and late layout shifts undo a single scroll', () => {
    vi.useFakeTimers();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    window.location.hash = '#danger';
    try {
      render(<AccountPage />);
      scrollIntoView.mockClear();
      vi.advanceTimersByTime(500);
      expect(scrollIntoView.mock.calls.length).toBeGreaterThan(1);
      window.dispatchEvent(new Event('wheel'));
      scrollIntoView.mockClear();
      vi.advanceTimersByTime(500);
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      window.location.hash = '';
    }
  });

  it('moves focus to the Danger zone and stops re-pinning when focus moves (assistive tech)', () => {
    vi.useFakeTimers();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    window.location.hash = '#danger';
    try {
      render(<AccountPage />);
      expect(screen.getByTestId('danger-zone').parentElement).toHaveFocus();
      window.dispatchEvent(new Event('focusin'));
      scrollIntoView.mockClear();
      vi.advanceTimersByTime(500);
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      window.location.hash = '';
    }
  });

  it('derives the rail from ACCOUNT_SECTIONS, each linking to a section on the page', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<AccountPage />);
    const rail = screen.getByRole('navigation', { name: 'Account sections' });
    const links = Array.from(rail.querySelectorAll('a'));
    const labels = ACCOUNT_SECTIONS.filter((x) => x.label && !('adminOnly' in x)).map((x) => x.label);
    expect(links.map((l) => l.textContent)).toEqual(labels);
    for (const l of links) expect(document.getElementById(l.getAttribute('href')!.slice(1))).not.toBeNull();
    await userEvent.click(within(rail).getByRole('link', { name: 'Privacy and sharing' }));
    expect(document.getElementById('privacy')).toHaveFocus();
    for (const id of ['privacy', 'profile', 'sign-in']) expect(document.getElementById(id)).toHaveAttribute('data-focus-sink');
  });

  it('offers a Jump to control below the desktop breakpoint', () => {
    render(<AccountPage />);
    const jump = screen.getByRole('navigation', { name: 'Jump to a section', hidden: true });
    expect(jump.closest('details')).toHaveTextContent(ACCOUNT_COPY.railJump);
  });

  it('marks the rail from the scrolling area, not the window: first section at the top, last at the bottom', () => {
    autoIntersect = false;
    const scroller = document.body.appendChild(document.createElement('main'));
    scroller.style.overflowY = 'auto';
    Object.defineProperties(scroller, {
      scrollHeight: { value: 2000 },
      clientHeight: { value: 800 },
      scrollTop: { value: 0, writable: true },
    });
    render(<AccountPage />, { container: scroller.appendChild(document.createElement('div')) });
    const rail = screen.getByRole('navigation', { name: 'Account sections' });
    const current = () => rail.querySelector('[aria-current]')?.textContent;
    const labels = Array.from(rail.querySelectorAll('a'), (a) => a.textContent);
    expect(observed.find((o) => o.target.id === 'account')?.options?.root).toBe(scroller);
    // Below the top edge, which the section above still touches, and above the 16px where a jump lands.
    expect(observed.find((o) => o.target.id === 'account')?.options?.rootMargin).toBe('-8px 0px -60% 0px');
    fireEvent.scroll(scroller);
    expect(current()).toBe(labels[0]);
    scroller.scrollTop = 1200;
    fireEvent.scroll(scroller);
    expect(current()).toBe(labels.at(-1));
    scroller.remove();
  });

  it('keeps the section you jumped to marked when the page ends too soon to bring it to the top, until you scroll', () => {
    autoIntersect = false;
    const scroller = document.body.appendChild(document.createElement('main'));
    scroller.style.overflowY = 'auto';
    // At the page bottom, where the last section is marked without a jump.
    Object.defineProperties(scroller, { scrollHeight: { value: 2000 }, clientHeight: { value: 800 }, scrollTop: { value: 1200 } });
    render(<AccountPage />, { container: scroller.appendChild(document.createElement('div')) });
    const rail = screen.getByRole('navigation', { name: 'Account sections' });
    const current = () => rail.querySelector('[aria-current]')?.textContent;
    const help = within(rail).getByRole('link', { name: 'Help and legal' });
    fireEvent.pointerDown(help);
    fireEvent.click(help);
    fireEvent.scroll(scroller);
    expect(current()).toBe('Help and legal');
    fireEvent.wheel(scroller);
    fireEvent.scroll(scroller);
    expect(current()).toBe('Danger zone');
    scroller.remove();
  });

  it.each([
    ['#help', 'Help and legal'],
    ['#admin', 'Admin'],
  ])('marks the section that the address names (%s) until the user scrolls', (hash, label) => {
    autoIntersect = false;
    setStoreState({ isAdmin: true });
    const scroller = document.body.appendChild(document.createElement('main'));
    scroller.style.overflowY = 'auto';
    // At the page bottom, where the last section is marked without a jump.
    Object.defineProperties(scroller, { scrollHeight: { value: 2000 }, clientHeight: { value: 800 }, scrollTop: { value: 1200 } });
    window.location.hash = hash;
    try {
      render(<AccountPage />, { container: scroller.appendChild(document.createElement('div')) });
      const rail = screen.getByRole('navigation', { name: 'Account sections' });
      const current = () => rail.querySelector('[aria-current]')?.textContent;
      // The pin has moved focus to the section by now; that is not user input.
      expect(document.activeElement).toBe(document.getElementById(hash.slice(1)));
      fireEvent.scroll(scroller);
      expect(current()).toBe(label);
      // With the pointer on the section itself: only its focus move is not the user's.
      fireEvent.wheel(document.getElementById(hash.slice(1))!);
      fireEvent.scroll(scroller);
      expect(current()).toBe('Danger zone');
    } finally {
      window.location.hash = '';
      scroller.remove();
    }
  });

  it('marks the new section when only the address changes, and keeps it for an unknown name until a scroll', () => {
    autoIntersect = false;
    const current = () => screen.getByRole('navigation', { name: 'Account sections' }).querySelector('[aria-current]')?.textContent;
    window.location.hash = '#help';
    try {
      const { rerender } = render(<AccountPage />);
      expect(current()).toBe('Help and legal');
      window.location.hash = '#danger';
      rerender(<AccountPage />);
      expect(current()).toBe('Danger zone');
      window.location.hash = '#nonsense';
      rerender(<AccountPage />);
      expect(current()).toBe('Danger zone');
      fireEvent.scroll(window);
      expect(current()).toBe('Account');
    } finally {
      window.location.hash = '';
    }
  });

  it('holds a rail jump in place while sections above it load, until the user scrolls', () => {
    vi.useFakeTimers();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      render(<AccountPage />);
      const rail = screen.getByRole('navigation', { name: 'Account sections' });
      fireEvent.click(within(rail).getByRole('link', { name: 'Help and legal' }));
      scrollIntoView.mockClear();
      vi.advanceTimersByTime(500);
      expect(scrollIntoView.mock.calls.length).toBeGreaterThan(1);
      expect(scrollIntoView.mock.instances[0]).toBe(document.getElementById('help'));
      window.dispatchEvent(new Event('wheel'));
      scrollIntoView.mockClear();
      vi.advanceTimersByTime(500);
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the Jump to menu after a section is chosen', () => {
    render(<AccountPage />);
    const nav = screen.getByRole('navigation', { name: 'Jump to a section', hidden: true });
    const details = nav.closest('details')!;
    details.setAttribute('open', '');
    fireEvent.click(nav.querySelector('a')!);
    expect(details).not.toHaveAttribute('open');
  });

  it('scrolls to any section id in the hash, such as the inbox link to #notifications', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    window.location.hash = '#notifications';
    try {
      render(<AccountPage />);
      expect(scrollIntoView.mock.instances[0]).toBe(document.getElementById('notifications'));
      expect(document.getElementById('notifications')).toHaveFocus();
    } finally {
      window.location.hash = '';
    }
  });

  it('moves to the new section when only the hash changes, as from the menu on this page', () => {
    vi.useFakeTimers();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      const { rerender } = render(<AccountPage />);
      expect(scrollIntoView).not.toHaveBeenCalled();
      window.location.hash = '#help';
      rerender(<AccountPage />);
      expect(document.getElementById('help')).toHaveFocus();
      vi.advanceTimersByTime(500);
      expect(scrollIntoView.mock.calls.length).toBeGreaterThan(1);
      expect(new Set(scrollIntoView.mock.instances)).toEqual(new Set([document.getElementById('help')]));
    } finally {
      vi.useRealTimers();
      window.location.hash = '';
    }
  });

  it('renders the page for a malformed hash instead of throwing a URIError', () => {
    window.location.hash = '#%E0%A4%A';
    try {
      expect(() => render(<AccountPage />)).not.toThrow();
    } finally {
      window.location.hash = '';
    }
  });

  it('does not scroll without the #danger hash', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<AccountPage />);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('redirects to /login when there is no user', () => {
    setStoreState({ user: null });
    const { container } = render(<AccountPage />);
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/account' } });
    // Inner component returns null while the redirect is in-flight.
    expect(container.firstChild).toBeNull();
  });

  it('renders all section sub-components when logged in', () => {
    render(<AccountPage />);
    expect(screen.getByTestId('profile-section')).toBeInTheDocument();
    expect(screen.getByTestId('password-section')).toBeInTheDocument();
    expect(screen.getByTestId('notification-section')).toBeInTheDocument();
    expect(screen.getByTestId('danger-zone')).toBeInTheDocument();
    expect(screen.getByTestId('devices-section')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Help and legal' })).toBeInTheDocument();
    expect(screen.getByTestId('help-section')).toBeInTheDocument();
  });

  const labels = ACCOUNT_SECTIONS.filter((sec) => sec.label !== '');

  it('renders the section headings in ACCOUNT_SECTIONS order, without Admin for a normal user', () => {
    render(<AccountPage />);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(labels.filter((sec) => !('adminOnly' in sec)).map((sec) => sec.label));
  });

  it('shows Admin after Help and legal for an admin', () => {
    setStoreState({ isAdmin: true });
    render(<AccountPage />);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(labels.map((sec) => sec.label));
    expect(screen.getAllByRole('link', { name: /Admin/ }).some((l) => l.getAttribute('href') === '/admin')).toBe(true);
  });

  it('confirms before signing out, then logs out and goes to /login', async () => {
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(mockLogout).not.toHaveBeenCalled();
    // Radix hides the page behind the open dialog, so only the confirm button matches.
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1));
    // The token DELETE needs the session that logout ends.
    expect(mockUnregisterPush).toHaveBeenCalledBefore(mockLogout);
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login' });
  });

  it('shows Sign out as busy from the tap until the question shows', async () => {
    let found!: (timers: checkin.RunningCheckins) => void;
    const look = vi.spyOn(checkin, 'runningCheckins').mockImplementation(() => new Promise((resolve) => (found = resolve)));
    const user = userEvent.setup();
    render(<AccountPage />);
    const row = screen.getByRole('button', { name: 'Sign out' });
    await user.click(row);
    expect(row).toHaveAttribute('aria-busy', 'true');
    expect(row).toHaveAccessibleName('Sign out, loading');
    await act(async () => found({ crewIds: [], timer: false }));
    expect(await screen.findByRole('dialog', { name: 'Sign out' })).toBeInTheDocument();
    expect(row).not.toHaveAttribute('aria-busy');
    look.mockRestore();
  });

  it('renders the privacy section before the public schedule section', () => {
    render(<AccountPage />);
    const privacy = screen.getByTestId('privacy-section');
    const pub = screen.getByTestId('public-schedule-section');
    expect(privacy.compareDocumentPosition(pub) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('links organization members to /manage and shows nobody else the card', () => {
    render(<AccountPage />);
    expect(screen.queryByRole('link', { name: /Manage your festivals/ })).not.toBeInTheDocument();
    setStoreState({ user: { id: 'u1', name: 'Test User', username: 'testuser', email: 'test@festie.us', organizations: [{ id: 'o1', name: 'Venue', role: 'owner', status: 'active', verified: false }] } });
    render(<AccountPage />);
    expect(screen.getByRole('link', { name: /Manage your festivals/ })).toHaveAttribute('href', '/manage');
  });

  it('links Festival Wrap to /wrap', () => {
    render(<AccountPage />);
    expect(screen.getByRole('link', { name: /Festival Wrap/ })).toHaveAttribute('href', '/wrap');
  });

  it('offers the named offline download first under Offline and data, and nothing without a festival', () => {
    useFestivalStore.setState({ currentFestival: null });
    const { unmount } = render(<AccountPage />);
    expect(screen.queryByTestId('offline-card')).toBeNull();
    unmount();
    useFestivalStore.setState({ currentFestival: { id: 'f1', name: 'Demo Fest' } as Festival });
    render(<AccountPage />);
    const card = within(document.getElementById('offline')!).getByTestId('offline-card');
    expect(card).toHaveTextContent('f1 Demo Fest');
    expect(card.compareDocumentPosition(screen.getByTestId('low-power-toggle'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    useFestivalStore.setState({ currentFestival: null });
  });

  it('shows the offline note only while offline', () => {
    const { rerender } = render(<AccountPage />);
    expect(screen.queryByText("You're offline. Settings need a connection.")).toBeNull();
    useUIStore.setState({ offlineMode: true });
    rerender(<AccountPage />);
    expect(screen.getByRole('status')).toHaveTextContent(ACCOUNT_COPY.offlineNote);
  });

  describe('lazy sections', () => {
    const lazyIds = ['notification-section', 'privacy-section', 'danger-zone', 'help-section', 'history-section', 'theme-section'];
    const holders = () => Array.from(document.querySelectorAll('[aria-hidden="true"][style*="min-height"]'));

    it('mounts the first screen at once and holds the sections below it until they are near', () => {
      autoIntersect = false;
      render(<AccountPage />);
      for (const id of ['identity-card', 'profile-section', 'email-section', 'payment-handles-section']) {
        expect(screen.getByTestId(id)).toBeInTheDocument();
      }
      for (const id of ['password-section', 'devices-section', ...lazyIds]) expect(screen.queryByTestId(id)).toBeNull();
      // Section ids, headings and the rail do not wait.
      for (const sec of ACCOUNT_SECTIONS.filter((x) => !('adminOnly' in x))) {
        expect(document.getElementById(sec.id)).not.toBeNull();
      }
      expect(screen.getByRole('heading', { name: 'Help and legal' })).toBeInTheDocument();

      const privacy = document.getElementById('privacy')!.querySelector('[aria-hidden="true"][style*="min-height"]')!;
      reveal(privacy);
      expect(screen.getByTestId('privacy-section')).toBeInTheDocument();
      expect(screen.queryByTestId('danger-zone')).toBeNull();
    });

    it('mounts the deep-link target first and nothing else below the first screen', () => {
      autoIntersect = false;
      Element.prototype.scrollIntoView = vi.fn();
      window.location.hash = '#danger';
      try {
        render(<AccountPage />);
        expect(screen.getByTestId('danger-zone')).toBeInTheDocument();
        expect(screen.queryByTestId('notification-section')).toBeNull();
        expect(screen.queryByTestId('privacy-section')).toBeNull();
      } finally {
        window.location.hash = '';
      }
    });

    it('mounts the sign-in group for #sign-in', () => {
      autoIntersect = false;
      Element.prototype.scrollIntoView = vi.fn();
      window.location.hash = '#sign-in';
      try {
        render(<AccountPage />);
        expect(screen.getByTestId('password-section')).toBeInTheDocument();
        expect(screen.queryByTestId('danger-zone')).toBeNull();
      } finally {
        window.location.hash = '';
      }
    });

    it('mounts every section before a rail jump scrolls, so no section above the target mounts during the scroll', async () => {
      autoIntersect = false;
      const scrollIntoView = vi.fn(() => {
        for (const id of lazyIds) expect(screen.getByTestId(id)).toBeInTheDocument();
      });
      Element.prototype.scrollIntoView = scrollIntoView;
      render(<AccountPage />);
      expect(holders().length).toBeGreaterThan(0);
      const rail = screen.getByRole('navigation', { name: 'Account sections' });
      await userEvent.click(within(rail).getByRole('link', { name: 'Danger zone' }));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(holders()).toHaveLength(0);
    });

    it('observes against the scrolling ancestor, because a viewport root ignores the margin once an ancestor clips the section', () => {
      autoIntersect = false;
      const scroller = document.body.appendChild(document.createElement('main'));
      scroller.style.overflowY = 'auto';
      render(<AccountPage />, { container: scroller.appendChild(document.createElement('div')) });
      const holder = scroller.querySelector('#danger [aria-hidden="true"][style*="min-height"]')!;
      expect(observed.find((o) => o.target === holder)?.options?.root).toBe(scroller);
      scroller.remove();
    });

    it('mounts everything at once when IntersectionObserver is missing', () => {
      setIntersectionObserver(undefined);
      render(<AccountPage />);
      for (const id of lazyIds) expect(screen.getByTestId(id)).toBeInTheDocument();
    });
  });

  it('keeps the title, identity card and section list in one column, with the offline note atop the settings', () => {
    useUIStore.setState({ offlineMode: true });
    render(<AccountPage />);
    const left = screen.getByRole('navigation', { name: 'Account sections' }).parentElement!;
    expect(left).toContainElement(screen.getByRole('heading', { level: 1 }));
    expect(left).toContainElement(screen.getByTestId('identity-card'));
    const settings = left.nextElementSibling!;
    expect(settings.firstElementChild).toBe(screen.getByRole('status'));
    expect(settings).toHaveClass('lg:[&_form]:max-w-[480px]');
    // The rail can stick only while its column stretches to the height of the settings.
    expect(left.parentElement).not.toHaveClass('lg:items-start');
  });
});
