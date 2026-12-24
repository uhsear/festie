import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import DangerZone from './DangerZone';

// --- Mocks ---

const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
}));

const mockDeleteAccount = vi.fn();
const mockLoadCrews = vi.fn().mockResolvedValue(undefined);
let mockCrews: unknown[] = [];
vi.mock('@festie/shared/stores/crewStore', () => ({
  useCrewStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ crews: mockCrews, loadCrews: mockLoadCrews }),
}));
vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ deleteAccount: mockDeleteAccount, user: { id: 'me' } }),
  ACCOUNT_DELETION_EXPLAINER: 'explainer',
  accountDeletionNotice: (d: string | null) =>
    `Your account will be deleted on ${d}. Sign in before then to keep it.`,
}));

const mockToast = vi.fn();
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock('@festie/shared/services/api', () => ({
  mapErrorToUserMessage: (err: unknown, fallback: string) =>
    (err as { code?: string }).code ? (err as Error).message : fallback,
}));

const mockDownload = vi.fn();
vi.mock('../../lib/downloadExport', () => ({
  downloadExport: () => mockDownload(),
}));
vi.mock('@festie/shared/services/account', () => ({
  exportErrorMessage: () => 'export failed',
}));

let mockHasPassword: boolean | undefined;
let mockIdentitiesError = false;
const mockRefetchIdentities = vi.fn();
vi.mock('../../hooks/useIdentities', () => ({
  useIdentities: () => ({
    data: mockHasPassword === undefined ? undefined : { hasPassword: mockHasPassword, identities: [] },
    isError: mockIdentitiesError,
    refetch: mockRefetchIdentities,
  }),
}));
const mockAsk = vi.fn();
vi.mock('../../hooks/useReauthPrompt', () => ({
  useReauthPrompt: () => ({ ask: mockAsk, reauthDialog: null }),
}));
vi.mock('@festie/shared/services/admin', () => ({
  withReauth: async (run: () => Promise<unknown>, ask: () => Promise<unknown>) => {
    try {
      return await run();
    } catch (err) {
      if ((err as { code?: string }).code !== 'REAUTH_REQUIRED') throw err;
    }
    if ((await ask()) === null) return null;
    return run();
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockHasPassword = true;
  mockIdentitiesError = false;
  mockCrews = [];
  mockLoadCrews.mockResolvedValue(undefined);
});

describe('DangerZone', () => {
  // --- Delete account section ---

  it('offers Download my data first without submitting the form', async () => {
    const user = userEvent.setup();
    mockDownload.mockResolvedValue(undefined);
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    await user.click(screen.getByRole('button', { name: 'Download my data first' }));
    await waitFor(() => expect(mockDownload).toHaveBeenCalledTimes(1));
    expect(mockToast).toHaveBeenCalledWith('Your data is downloaded.', 'success');
    expect(mockDeleteAccount).not.toHaveBeenCalled();
  });

  it('renders the Delete account section', () => {
    render(<DangerZone />);
    expect(screen.getByText('Delete account')).toBeInTheDocument();
    expect(screen.getByText('Delete my account')).toBeInTheDocument();
  });

  it('does not show password field initially', () => {
    render(<DangerZone />);
    expect(screen.queryByLabelText(ACCOUNT_COPY.deletePasswordLabel)).not.toBeInTheDocument();
  });

  it('shows confirmation form after clicking Delete my account', async () => {
    const user = userEvent.setup();
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));

    expect(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel)).toBeInTheDocument();
    expect(screen.getByText('Confirm delete')).toBeInTheDocument();
    expect(screen.getByText('Cancel')).toBeInTheDocument();
    expect(screen.getByText(ACCOUNT_COPY.deletedAfter30Days)).toBeInTheDocument();
  });

  it('shows the deletion explainer once, before and after the form opens', async () => {
    const user = userEvent.setup();
    render(<DangerZone />);
    expect(screen.getAllByText('explainer')).toHaveLength(1);
    await user.click(screen.getByText('Delete my account'));
    expect(screen.getAllByText('explainer')).toHaveLength(1);
    expect(screen.queryByText(ACCOUNT_COPY.deleteConfirmBody)).not.toBeInTheDocument();
  });

  it('disables Confirm delete when password is empty', async () => {
    const user = userEvent.setup();
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));

    expect(screen.getByText('Confirm delete').closest('button')).toBeDisabled();
  });

  it('enables Confirm delete after typing a password', async () => {
    const user = userEvent.setup();
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    await user.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'mypass123');

    expect(screen.getByText('Confirm delete').closest('button')).not.toBeDisabled();
  });

  it('shows no password field for a provider-only account and re-auths before deleting', async () => {
    const user = userEvent.setup();
    mockHasPassword = false;
    mockAsk.mockResolvedValue({ provider: 'google', idToken: 'x'.repeat(30) });
    mockDeleteAccount
      .mockRejectedValueOnce(Object.assign(new Error('Confirm it is you'), { code: 'REAUTH_REQUIRED' }))
      .mockResolvedValueOnce({ deletionDate: '30 November 2026' });

    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    expect(screen.queryByLabelText(ACCOUNT_COPY.deletePasswordLabel)).not.toBeInTheDocument();
    expect(screen.getByText('Confirm delete').closest('button')).not.toBeDisabled();
    await user.click(screen.getByText('Confirm delete'));

    await waitFor(() => expect(mockDeleteAccount).toHaveBeenCalledTimes(2));
    expect(mockDeleteAccount).toHaveBeenNthCalledWith(1, undefined, []);
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login' });
  });

  it('hides confirmation and clears password on Cancel', async () => {
    const user = userEvent.setup();
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    await user.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'secret');
    await user.click(screen.getByText('Cancel'));

    // Back to initial state
    expect(screen.queryByLabelText(ACCOUNT_COPY.deletePasswordLabel)).not.toBeInTheDocument();
    expect(screen.getByText('Delete my account')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete my account' })).toHaveFocus());
  });

  it('deletes through the store, shows the deletion notice, and navigates', async () => {
    const user = userEvent.setup();
    mockDeleteAccount.mockResolvedValue({ deletionDate: '30 November 2026' });

    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    await user.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'mypassword');
    await user.click(screen.getByText('Confirm delete'));

    await waitFor(() => {
      expect(mockDeleteAccount).toHaveBeenCalledWith('mypassword', []);
    });
    expect(mockToast).toHaveBeenCalledWith(
      expect.stringContaining('Sign in before then to keep it.'),
      'info',
      10000,
    );
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login' });
  });

  it('shows a wrong password inline under the field, not as a toast', async () => {
    const user = userEvent.setup();
    mockDeleteAccount.mockRejectedValue(
      Object.assign(new Error('That password is not correct.'), {
        name: 'ApiClientError',
        status: 403,
        code: 'PASSWORD_INCORRECT',
      }),
    );

    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    await user.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'mypassword');
    await user.click(screen.getByText('Confirm delete'));

    const field = screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel);
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(document.getElementById(field.getAttribute('aria-describedby')!.split(' ')[0]!)).toHaveTextContent(
      'That password is not correct.',
    );
    expect(mockToast).not.toHaveBeenCalledWith(expect.anything(), 'error');
  });

  it('clears the inline delete error when the password changes', async () => {
    const user = userEvent.setup();
    mockDeleteAccount.mockRejectedValue(new Error('fail'));

    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    await user.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'mypassword');
    await user.click(screen.getByText('Confirm delete'));
    expect(await screen.findByText("Couldn't delete account. Try again.")).toBeInTheDocument();

    await user.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'x');
    expect(screen.queryByText("Couldn't delete account. Try again.")).not.toBeInTheDocument();
  });

  it('does not call handleDelete if password field is empty on submit', async () => {
    const user = userEvent.setup();
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));

    // Submit form without typing a password (button is disabled, but test the guard)
    const form = screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel).closest('form')!;
    form.dispatchEvent(new Event('submit', { bubbles: true }));

    expect(mockDeleteAccount).not.toHaveBeenCalled();
  });

  // --- Crew hand-over ---

  const ownedCrew = (members: Array<{ userId: string; name?: string; username: string; joinedAt?: string }>) => ({
    id: 'c1',
    name: 'Night Owls',
    role: 'owner',
    members: [{ userId: 'me', username: 'me' }, ...members],
  });

  it('lists owned crews with the first joiner preselected and submits the choice', async () => {
    const user = userEvent.setup();
    mockCrews = [
      ownedCrew([
        { userId: 'u2', name: 'Bea', username: 'bea', joinedAt: '2026-01-02T00:00:00Z' },
        { userId: 'u3', name: 'Cal', username: 'cal', joinedAt: '2026-01-01T00:00:00Z' },
      ]),
    ];
    mockDeleteAccount.mockResolvedValue({ deletionDate: 'x' });

    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));

    expect(screen.getByText('Crews you own')).toBeInTheDocument();
    const select = screen.getByLabelText('New owner for Night Owls') as HTMLSelectElement;
    expect(select.value).toBe('u3');

    await user.selectOptions(select, 'u2');
    await user.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'pw');
    await user.click(screen.getByText('Confirm delete'));

    await waitFor(() => {
      expect(mockDeleteAccount).toHaveBeenCalledWith('pw', [{ crewId: 'c1', newOwnerId: 'u2' }]);
    });
  });

  it('forgets the owner choice after Cancel', async () => {
    const user = userEvent.setup();
    mockCrews = [
      ownedCrew([
        { userId: 'u2', name: 'Bea', username: 'bea', joinedAt: '2026-01-02T00:00:00Z' },
        { userId: 'u3', name: 'Cal', username: 'cal', joinedAt: '2026-01-01T00:00:00Z' },
      ]),
    ];
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    await user.selectOptions(screen.getByLabelText('New owner for Night Owls'), 'u2');
    await user.click(screen.getByText('Cancel'));
    await user.click(screen.getByText('Delete my account'));

    expect(screen.getByLabelText('New owner for Night Owls')).toHaveValue('u3');
  });

  it('drops an old crew-list failure when the form reopens with crews loaded elsewhere', async () => {
    const user = userEvent.setup();
    mockLoadCrews.mockRejectedValueOnce(new Error('offline'));
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    expect(await screen.findByText(ACCOUNT_COPY.crewsLoadFailed)).toBeInTheDocument();
    await user.click(screen.getByText('Cancel'));

    mockCrews = [ownedCrew([{ userId: 'u2', username: 'bea' }])];
    await user.click(screen.getByText('Delete my account'));
    await user.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'pw');

    expect(screen.queryByText(ACCOUNT_COPY.crewsLoadFailed)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: ACCOUNT_COPY.deleteConfirm })).toBeEnabled();
  });

  it('says solo crews are deleted with the account', async () => {
    const user = userEvent.setup();
    mockCrews = [ownedCrew([])];
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));

    expect(screen.getByText(/only member of 1 crew/)).toBeInTheDocument();
    expect(screen.queryByText('Crews you own')).not.toBeInTheDocument();
  });

  it('shows no owned-crews block for a user who owns no crew', async () => {
    const user = userEvent.setup();
    mockCrews = [{ ...ownedCrew([{ userId: 'u2', username: 'bea' }]), role: 'member', owner: 'u2' }];
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));

    expect(screen.queryByText('Crews you own')).not.toBeInTheDocument();
    expect(screen.queryByText(/only member of/)).not.toBeInTheDocument();
  });

  it('loads crews when the store has none', async () => {
    const user = userEvent.setup();
    render(<DangerZone />);
    await user.click(screen.getByText('Delete my account'));
    expect(mockLoadCrews).toHaveBeenCalledTimes(1);
  });

  it('holds the password field while the sign-in methods load', async () => {
    mockHasPassword = undefined;
    render(<DangerZone />);
    await userEvent.click(screen.getByText('Delete my account'));
    expect(screen.queryByLabelText(ACCOUNT_COPY.deletePasswordLabel)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: ACCOUNT_COPY.deleteConfirm })).toBeDisabled();
  });

  it('shows a retry when the sign-in methods fail to load', async () => {
    mockHasPassword = undefined;
    mockIdentitiesError = true;
    render(<DangerZone />);
    await userEvent.click(screen.getByText('Delete my account'));
    expect(screen.getByRole('alert')).toHaveTextContent(ACCOUNT_COPY.identitiesLoadFailed);
    await userEvent.click(screen.getByRole('button', { name: ACCOUNT_COPY.tryAgain }));
    expect(mockRefetchIdentities).toHaveBeenCalledTimes(1);
  });

  it('blocks delete and offers a retry when the crew list fails to load', async () => {
    mockLoadCrews.mockRejectedValueOnce(new Error('offline'));
    render(<DangerZone />);
    await userEvent.click(screen.getByText('Delete my account'));
    expect(await screen.findByText(ACCOUNT_COPY.crewsLoadFailed)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'mypass123');
    expect(screen.getByRole('button', { name: ACCOUNT_COPY.deleteConfirm })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: ACCOUNT_COPY.tryAgain }));
    await waitFor(() => expect(screen.queryByText(ACCOUNT_COPY.crewsLoadFailed)).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: ACCOUNT_COPY.deleteConfirm })).toBeEnabled();
  });

  it('holds delete while the crew list is still loading', async () => {
    let finish!: () => void;
    mockLoadCrews.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    render(<DangerZone />);
    await userEvent.click(screen.getByText('Delete my account'));
    await userEvent.type(screen.getByLabelText(ACCOUNT_COPY.deletePasswordLabel), 'mypass123');
    expect(screen.getByRole('status')).toHaveTextContent('Checking your crews');
    expect(screen.getByRole('button', { name: ACCOUNT_COPY.deleteConfirm })).toBeDisabled();
    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: ACCOUNT_COPY.deleteConfirm })).toBeEnabled());
  });
});
