import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminCrews from './AdminCrews';

vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }),
}));

vi.mock('../../hooks/useReauthPrompt', () => ({
  useReauthPrompt: () => ({ askPassword: vi.fn(), reauthDialog: null }),
}));
vi.mock('./useAdminSearch', () => ({ useAdminSearch: () => [{}, vi.fn()] }));
vi.mock('./UserPickerDialog', () => ({ default: () => null }));

const mockFetchCrews = vi.fn();
const mockRemove = vi.fn();
const mockWithReauth = vi.fn();
const mockDelete = vi.fn();
vi.mock('@festie/shared/services/admin', () => ({
  fetchAdminCrews: () => mockFetchCrews(),
  addCrewMember: vi.fn(),
  removeCrewMember: (...a: unknown[]) => mockRemove(...a),
  withReauth: (fn: () => unknown) => mockWithReauth(fn),
}));

const mockGet = vi.fn();
vi.mock('@festie/shared/services/api', () => ({
  api: { get: (...a: unknown[]) => mockGet(...a), delete: (...a: unknown[]) => mockDelete(...a) },
  mapErrorToUserMessage: (_e: unknown, fallback: string) => fallback,
}));

const crew = {
  id: 'c1',
  name: 'Sunset Squad',
  festivalId: 'f-raw-id',
  createdBy: 'u-raw-id',
  inviteCode: 'K7XQ2M',
  maxMembers: 10,
  homeBaseLocation: null,
  homeBaseTime: null,
  createdAt: '2026-10-01T00:00:00Z',
  festivalName: 'EDC Orlando',
  creatorUsername: 'alice',
  memberCount: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockFetchCrews.mockResolvedValue([crew]);
  mockRemove.mockResolvedValue({});
  mockWithReauth.mockImplementation((fn: () => unknown) => fn());
  mockDelete.mockResolvedValue(undefined);
  mockGet.mockResolvedValue([
    { userId: 'u1', username: 'alice', role: 'owner' },
    { userId: 'u2', username: 'bob', role: 'member' },
  ]);
});

describe('AdminCrews', () => {
  it('shows the creator username, not the raw id', async () => {
    render(<AdminCrews />);
    expect(await screen.findByText(/Created by @alice/)).toBeInTheDocument();
    expect(screen.queryByText(/u-raw-id/)).not.toBeInTheDocument();
    expect(screen.queryByText(/f-raw-id/)).not.toBeInTheDocument();
  });

  it('finds a crew by invite code in lower case', async () => {
    render(<AdminCrews />);
    await screen.findByText('Sunset Squad');
    await userEvent.type(screen.getByLabelText(/Search by crew name/), 'k7xq2m');
    expect(screen.getByText('Sunset Squad')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/Search by crew name/));
    await userEvent.type(screen.getByLabelText(/Search by crew name/), 'nomatch');
    expect(screen.queryByText('Sunset Squad')).not.toBeInTheDocument();
  });

  it('says there are no crews yet, without a search hint, when none exist', async () => {
    mockFetchCrews.mockResolvedValue([]);
    render(<AdminCrews />);
    expect(await screen.findByText('No crews yet')).toBeInTheDocument();
    expect(screen.queryByText(/Try adjusting/)).not.toBeInTheDocument();
  });

  it('shows the first 50 crews and a Show more button', async () => {
    mockFetchCrews.mockResolvedValue(Array.from({ length: 60 }, (_, i) => ({ ...crew, id: `c${i}`, name: `Crew ${i}` })));
    render(<AdminCrews />);
    await screen.findByText('Crew 0');
    expect(screen.queryByText('Crew 55')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getByText('Crew 55')).toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent(/^Crew 50/);
  });

  it('gives the owner no Remove and removes a member after confirm', async () => {
    render(<AdminCrews />);
    await userEvent.click(await screen.findByRole('button', { name: 'View Sunset Squad' }));
    expect(await screen.findByText('Owner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy invite code for Sunset Squad' })).toBeInTheDocument();
    const removes = screen.getAllByRole('button', { name: /^Remove / });
    expect(removes).toHaveLength(1);
    expect(removes[0]).toHaveAccessibleName('Remove bob from Sunset Squad');
    await userEvent.click(removes[0]!);
    expect(await screen.findByText('Remove @bob from Sunset Squad?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(mockRemove).toHaveBeenCalledWith('c1', 'u2');
  });

  it('load fails, shows the error, Retry reloads', async () => {
    mockFetchCrews.mockRejectedValueOnce(new Error('down'));
    render(<AdminCrews />);
    expect(await screen.findByText("Couldn't load crews")).toBeInTheDocument();
    expect(screen.queryByText('No crews found')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sunset Squad')).toBeInTheDocument();
    expect(mockFetchCrews).toHaveBeenCalledTimes(2);
  });

  it('a failed members load says so and Retry loads them', async () => {
    mockGet.mockRejectedValueOnce(new Error('down'));
    render(<AdminCrews />);
    await userEvent.click(await screen.findByRole('button', { name: 'View Sunset Squad' }));
    expect(await screen.findByText("Couldn't load members.")).toBeInTheDocument();
    expect(screen.queryByText('No members.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('bob')).toBeInTheDocument();
  });

  it('deletes a crew through the password prompt', async () => {
    render(<AdminCrews />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Sunset Squad' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(mockWithReauth).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledWith('/admin/crews/c1');
  });
});
