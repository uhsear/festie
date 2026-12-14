import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useAuthStore } from '@festie/shared';

const navigate = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
}));
vi.mock('../components/admin/useAdminSearch', () => ({
  ADMIN_TABS: ['dashboard', 'festivals', 'users', 'crews', 'audit', 'analytics'],
  useAdminSearch: () => [{ tab: 'dashboard' }, vi.fn()],
}));
vi.mock('../components/admin/AdminLayout', () => ({
  default: ({ title, tabs, children }: { title: string; tabs: Array<{ id: string; label: string }>; children: React.ReactNode }) => (
    <div data-testid="admin-layout">
      <h1>{title}</h1>
      <ul aria-label="tabs">
        {tabs.map((tab) => (
          <li key={tab.id}>{tab.label}</li>
        ))}
      </ul>
      {children}
    </div>
  ),
}));
vi.mock('../components/admin/AdminCommandPalette', () => ({
  default: () => null,
  openAdminPalette: vi.fn(),
}));
let waitingRequests = 0;
let artistReviews = 0;
let openReports = { count: 0, more: false };
vi.mock('../components/admin/adminQueries', () => ({
  usePendingArtistReviewCount: () => ({ data: artistReviews }),
  useOpenReportCount: () => ({ data: openReports }),
  useReviewQueue: () => ({ data: { requests: Array.from({ length: waitingRequests }, (_, i) => ({ festivalId: `f${i}` })) } }),
}));
vi.mock('../components/admin/AdminDashboard', () => ({
  default: () => <div>dashboard content</div>,
}));

import AdminPanel from './admin';

const baseUser = { id: 'u1', username: 'tester', name: 'Tester', email: 't@example.test' };

describe('AdminPanel route gate', () => {
  beforeEach(() => {
    navigate.mockClear();
    useAuthStore.setState({ user: null });
    waitingRequests = 0;
    artistReviews = 0;
    openReports = { count: 0, more: false };
  });

  it('denies a signed-out visitor and renders no admin UI', () => {
    render(<AdminPanel />);
    expect(screen.getByRole('heading', { level: 1, name: "You don't have access to Admin" })).toBeInTheDocument();
    expect(screen.queryByTestId('admin-layout')).not.toBeInTheDocument();
  });

  it('denies a signed-in non-admin user', () => {
    useAuthStore.setState({ user: { ...baseUser, isAdmin: false } as never });
    render(<AdminPanel />);
    expect(screen.getByRole('heading', { level: 1, name: "You don't have access to Admin" })).toBeInTheDocument();
    expect(screen.queryByTestId('admin-layout')).not.toBeInTheDocument();
  });

  it('sends a denied user back to the schedule', () => {
    render(<AdminPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the schedule' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('renders the admin panel for an admin', async () => {
    useAuthStore.setState({ user: { ...baseUser, isAdmin: true } as never });
    render(<AdminPanel />);
    expect(screen.queryByText("You don't have access to Admin")).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Admin' })).toBeInTheDocument();
    expect(await screen.findByText('dashboard content')).toBeInTheDocument();
  });

  it('puts the count of festivals waiting for review on the Organizations tab', async () => {
    waitingRequests = 2;
    useAuthStore.setState({ user: { ...baseUser, isAdmin: true } as never });
    render(<AdminPanel />);
    expect(screen.getByText('Organizations (2)')).toBeInTheDocument();
    expect(await screen.findByText('dashboard content')).toBeInTheDocument();
  });

  it('puts pending counts on the Artist review and Reports tabs', async () => {
    artistReviews = 4;
    openReports = { count: 50, more: true };
    useAuthStore.setState({ user: { ...baseUser, isAdmin: true } as never });
    render(<AdminPanel />);
    expect(screen.getByText('Artist review (4)')).toBeInTheDocument();
    expect(screen.getByText('Reports (50+)')).toBeInTheDocument();
    expect(await screen.findByText('dashboard content')).toBeInTheDocument();
  });

  it('lists an Artists tab and no Artist backfill tab', async () => {
    useAuthStore.setState({ user: { ...baseUser, isAdmin: true } as never });
    render(<AdminPanel />);
    expect(screen.getByText('Artists')).toBeInTheDocument();
    expect(screen.queryByText('Artist backfill')).not.toBeInTheDocument();
    expect(await screen.findByText('dashboard content')).toBeInTheDocument();
  });

  it('shows the Organizations tab unless the server reports the organizer platform off', async () => {
    useAuthStore.setState({ user: { ...baseUser, isAdmin: true } as never });
    const { unmount } = render(<AdminPanel />);
    expect(screen.getByText('Organizations')).toBeInTheDocument();
    unmount();
    useAuthStore.setState({ user: { ...baseUser, isAdmin: true, organizerPlatform: true } as never });
    const second = render(<AdminPanel />);
    expect(screen.getByText('Organizations')).toBeInTheDocument();
    second.unmount();
    useAuthStore.setState({ user: { ...baseUser, isAdmin: true, organizerPlatform: false } as never });
    render(<AdminPanel />);
    expect(screen.queryByText('Organizations')).not.toBeInTheDocument();
    expect(screen.getByText('Audit log')).toBeInTheDocument();
    expect(await screen.findByText('dashboard content')).toBeInTheDocument();
  });
});
