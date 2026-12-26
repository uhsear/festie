import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, ApiClientError } from '@festie/shared/services/api';

const toast = vi.fn();
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast, toastError: vi.fn() }),
}));

const navigate = vi.fn();
let searchParams: Record<string, string> = {};
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useSearch: () => searchParams,
}));

vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: (sel: (s: { user: { id: string } }) => unknown) => sel({ user: { id: 'u3' } }),
}));

vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

const loadMore = vi.fn();
const setSearch = vi.fn();
let listState: Record<string, unknown>;
vi.mock('@festie/shared/hooks', () => ({
  useAdminUserList: () => listState,
}));

import AdminUsers from './AdminUsers';

const row = (over: Record<string, unknown>) => ({
  id: 'u1',
  username: 'ghost',
  email: null,
  emailVerified: false,
  roles: [] as string[],
  createdAt: '2026-01-01T00:00:00Z',
  profileCount: 0,
  totalPicks: 0,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  searchParams = {};
  listState = {
    users: [
      row({}),
      row({ id: 'u2', username: 'bob', email: 'bob@example.com', emailVerified: true }),
      row({ id: 'u3', username: 'me', email: 'me@example.com', roles: ['admin'] }),
    ],
    total: 120,
    hasMore: true,
    loading: false,
    loadingMore: false,
    error: null,
    search: '',
    setSearch,
    loadMore,
    refresh: vi.fn(),
    patchUser: vi.fn(),
    removeUser: vi.fn(),
  };
});

describe('AdminUsers', () => {
  it('shows a failed Load more with a Retry that loads again', async () => {
    listState = { ...listState, error: "Couldn't load users. Try again." };
    render(<AdminUsers />);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load users. Try again.");
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it('renders a null-email user as "No email" with no Show button', async () => {
    render(<AdminUsers />);
    expect(await screen.findByText('No email')).toBeInTheDocument();
    expect(screen.queryByLabelText('Show full email for ghost')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Show full email for bob')).toBeInTheDocument();
  });

  it('shows the true total and the Verified state from emailVerified', () => {
    render(<AdminUsers />);
    expect(screen.getByText('Users (120)')).toBeInTheDocument();
    expect(screen.getByText('Users (120)')).toHaveAttribute('data-focus-sink');
    expect(screen.getByText('Showing 3 of 120')).toBeInTheDocument();
    expect(screen.getAllByText('Not verified').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Verified', { selector: 'span' })).toHaveLength(1);
  });

  it('the own row has a You badge and no Delete or role button', () => {
    render(<AdminUsers />);
    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Delete / })).toHaveLength(2);
    expect(screen.getByLabelText('Select me')).toBeDisabled();
  });

  it('Grant opens a confirm dialog that names the user', async () => {
    render(<AdminUsers />);
    await userEvent.click(screen.getAllByRole('button', { name: /Grant admin/ })[1]!);
    expect(await screen.findByText('Grant admin to @bob?')).toBeInTheDocument();
  });

  it('row actions name the user and the search box is a search input', () => {
    render(<AdminUsers />);
    expect(screen.getByRole('button', { name: 'Copy reset link for bob' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete bob' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('searchbox', { name: /Search users/ })).toBeInTheDocument();
  });

  it('Load more calls the hook loadMore, and the first new row takes the focus', async () => {
    const { rerender } = render(<AdminUsers />);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(loadMore).toHaveBeenCalled();
    const users = listState.users as { id: string }[];
    listState = { ...listState, users: [...users, { ...users[0]!, id: 'new-1' }], hasMore: false };
    rerender(<AdminUsers />);
    expect(screen.getAllByRole('row').at(-1)).toHaveFocus();
  });

  it('shows Searching and dims the list while a search loads over existing rows', () => {
    listState = { ...listState, loading: true };
    render(<AdminUsers />);
    expect(screen.getByRole('status')).toHaveTextContent('Searching');
    expect(screen.getByRole('table').closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true');
  });

  it('hides the previous term\'s rows while a different term loads', () => {
    const { rerender } = render(<AdminUsers />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    listState = { ...listState, loading: true, search: 'zz' };
    rerender(<AdminUsers />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Searching');
  });

  it('shows Searching, not "No users match", while a search over zero rows loads', () => {
    listState = { ...listState, users: [], total: 0, loading: true, search: 'zz' };
    render(<AdminUsers />);
    expect(screen.getByRole('status')).toHaveTextContent('Searching…');
    expect(screen.queryByText('No users found')).not.toBeInTheDocument();
  });

  it('lets a long revealed email break instead of overflowing the row', () => {
    render(<AdminUsers />);
    expect(screen.getByTestId('user-email-u2')).toHaveClass('min-w-0', 'break-all');
  });

  it('keeps a masked email on one line on a wide table, and lets a revealed one break', async () => {
    render(<AdminUsers />);
    const email = screen.getByTestId('user-email-u2');
    expect(email).toHaveClass('xl:whitespace-nowrap');
    await userEvent.click(screen.getByLabelText('Show full email for bob'));
    expect(email).toHaveTextContent('bob@example.com');
    expect(email).not.toHaveClass('xl:whitespace-nowrap');
  });

  it('opening a user from a search carries the search term', async () => {
    searchParams = { q: 'bo' };
    render(<AdminUsers />);
    await userEvent.click(screen.getByRole('button', { name: 'bob' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/admin', search: { tab: 'users', user: 'u2', q: 'bo' } });
  });

  it('q from the URL filters the list', () => {
    searchParams = { q: 'sam' };
    render(<AdminUsers />);
    expect(setSearch).toHaveBeenCalledWith('sam');
    expect(screen.getByLabelText('Search users by username or email')).toHaveValue('sam');
  });

  describe('reset link needs a recent password', () => {
    const reauthRequired = () => new ApiClientError('Confirm your password to continue.', 403, 'REAUTH_REQUIRED');
    const link = { resetUrl: 'https://festie.test/reset/abc', username: 'bob', expiresAt: '2026-11-02T12:00:00Z' };
    const writeText = vi.fn();

    beforeEach(() => {
      writeText.mockReset().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    });

    const openResetConfirm = async () => {
      render(<AdminUsers />);
      await userEvent.click(screen.getAllByRole('button', { name: /^Copy reset link for / })[1]!);
      await userEvent.click(await screen.findByRole('button', { name: 'Create link' }));
    };

    it('prompts on REAUTH_REQUIRED, then copies the link', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(reauthRequired()).mockResolvedValueOnce({}).mockResolvedValueOnce(link);
      await openResetConfirm();
      await userEvent.type(await screen.findByPlaceholderText('Password'), 'hunter2');
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(link.resetUrl));
      expect(api.post).toHaveBeenCalledWith('/auth/reauth', { password: 'hunter2' });
    });

    it('a double click on Create link sends one request', async () => {
      vi.mocked(api.post).mockReset().mockReturnValue(new Promise(() => {}));
      render(<AdminUsers />);
      await userEvent.click(screen.getAllByRole('button', { name: /^Copy reset link for / })[1]!);
      const create = await screen.findByRole('button', { name: 'Create link' });
      fireEvent.click(create);
      fireEvent.click(create);
      expect(api.post).toHaveBeenCalledTimes(1);
    });

    it('cancel on the prompt makes no second request and shows no toast', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(reauthRequired());
      await openResetConfirm();
      await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
      expect(api.post).toHaveBeenCalledTimes(1);
      expect(writeText).not.toHaveBeenCalled();
      expect(toast).not.toHaveBeenCalled();
    });
  });

  it('selecting a user shows the selection bar', async () => {
    render(<AdminUsers />);
    await userEvent.click(screen.getByLabelText('Select bob'));
    expect(screen.getByRole('region', { name: 'Selection' })).toHaveTextContent('1 selected');
  });

  it('load error shows the alert and a Retry that calls refresh', async () => {
    const refresh = vi.fn();
    listState = { ...listState, users: [], total: 0, error: 'Network down', refresh };
    render(<AdminUsers />);
    expect(screen.getByRole('alert')).toHaveTextContent('Network down');
    expect(screen.getByRole('heading', { name: 'Users' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
