import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ACCOUNT_COPY, ACCOUNT_SECTIONS } from '@festie/shared/constants';

// Mock the router — account.tsx redirects to /login via useNavigate when no user.
const mockNavigate = vi.fn().mockResolvedValue(undefined);
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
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

// Pass-through error boundary so a render throw isn't swallowed in tests.
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { useUIStore } from '@festie/shared/stores/uiStore';
import AccountPage from './account';

const mockLogout = vi.fn().mockResolvedValue(undefined);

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
    vi.clearAllMocks();
    useUIStore.setState({ offlineMode: false });
    setStoreState();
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
  });

  it('offers a Jump to control below the desktop breakpoint', () => {
    render(<AccountPage />);
    const jump = screen.getByRole('navigation', { name: 'Jump to a section', hidden: true });
    expect(jump.closest('details')).toHaveTextContent(ACCOUNT_COPY.railJump);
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
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login' });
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

  it('shows the offline note only while offline', () => {
    const { rerender } = render(<AccountPage />);
    expect(screen.queryByText("You're offline. Settings need a connection.")).toBeNull();
    useUIStore.setState({ offlineMode: true });
    rerender(<AccountPage />);
    expect(screen.getByRole('status')).toHaveTextContent(ACCOUNT_COPY.offlineNote);
  });
});
