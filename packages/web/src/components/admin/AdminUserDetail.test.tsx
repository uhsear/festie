import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const navigate = vi.fn();
let searchParams: Record<string, string> = {};
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate, useSearch: () => searchParams }));

const fetchDetail = vi.fn();
vi.mock('@festie/shared/services/admin', () => ({
  fetchAdminUserDetail: (...a: unknown[]) => fetchDetail(...a),
}));

import { ApiClientError } from '@festie/shared/services/api';
import AdminUserDetail from './AdminUserDetail';

beforeEach(() => {
  vi.clearAllMocks();
  searchParams = {};
});

describe('AdminUserDetail', () => {
  it('Back keeps the search term the admin came from', async () => {
    searchParams = { q: 'sam' };
    fetchDetail.mockRejectedValue(new ApiClientError('User not found', 404));
    render(<AdminUserDetail userId="u9" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Back to users' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/admin', search: { tab: 'users', q: 'sam' } });
  });

  it('marks a refused attempt as failed instead of reading as a done action', async () => {
    fetchDetail.mockResolvedValue({
      user: { id: 'u2', username: 'bob', displayName: null, email: 'bob@example.com', emailVerified: true, createdAt: '2026-01-01T00:00:00Z', lastActiveAt: null, roles: [], publicSchedule: false },
      festivals: [],
      crews: [],
      activity: [
        { id: 'a1', action: 'festival.deleted', status: 'failure', actorUsername: 'bob', targetLabel: 'Fest', createdAt: '2026-01-02T00:00:00Z' },
        { id: 'a2', action: 'festival.created', status: 'success', actorUsername: 'bob', targetLabel: 'Fest', createdAt: '2026-01-02T00:00:00Z' },
      ],
    });
    render(<AdminUserDetail userId="u2" />);
    expect(await screen.findByText('Attempted: Festival deleted')).toBeInTheDocument();
    expect(screen.getAllByText('Failed')).toHaveLength(1);
    expect(screen.getByText('Festival created')).toBeInTheDocument();
  });

  it('renders pick counts, crew roles and the audit notice', async () => {
    fetchDetail.mockResolvedValue({
      user: {
        id: 'u1',
        username: 'alice',
        displayName: 'Alice A',
        email: 'alice@example.com',
        emailVerified: false,
        createdAt: '2026-01-01T00:00:00Z',
        lastActiveAt: null,
        roles: [],
        publicSchedule: false,
      },
      festivals: [
        { festivalId: 'f1', festivalName: 'EDC', profileName: 'Al', picks: 3, joinedAt: '2026-01-02T00:00:00Z' },
      ],
      crews: [
        {
          id: 'c1',
          name: 'Crew A',
          festivalId: 'f1',
          festivalName: 'EDC',
          role: 'owner',
          joinedAt: '2026-01-02T00:00:00Z',
          memberCount: 4,
        },
      ],
      activity: [],
    });
    render(<AdminUserDetail userId="u1" />);
    expect(await screen.findByText('@alice')).toBeInTheDocument();
    expect(screen.getByText(/3 picks/)).toBeInTheDocument();
    expect(screen.getByText(/Owner/)).toBeInTheDocument();
    expect(screen.getByText('Opening this page is recorded in the audit log.')).toBeInTheDocument();
    expect(screen.getByText('No active session')).toBeInTheDocument();
  });

  it('lets a long username break after an underscore without changing its text', async () => {
    fetchDetail.mockResolvedValue({
      user: { id: 'u3', username: 'sam_the_long', displayName: null, email: null, emailVerified: true, createdAt: '2026-01-01T00:00:00Z', lastActiveAt: null, roles: [], publicSchedule: false },
      festivals: [],
      crews: [],
      activity: [],
    });
    render(<AdminUserDetail userId="u3" />);
    const heading = await screen.findByRole('heading', { name: '@sam_the_long' });
    expect(heading.querySelectorAll('wbr')).toHaveLength(2);
    expect(heading.textContent).toBe('@sam_the_long');
  });

  it('a 404 renders the no-longer-exists message', async () => {
    fetchDetail.mockRejectedValue(new ApiClientError('User not found', 404));
    render(<AdminUserDetail userId="gone" />);
    expect(await screen.findByText('This user no longer exists.')).toBeInTheDocument();
  });
});
