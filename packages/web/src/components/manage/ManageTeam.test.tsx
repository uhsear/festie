import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAuthStore } from '@festie/shared/stores/authStore';
import type { ManageOrganization, ManageOrganizationDetail } from '@festie/shared/services/organizer';
import type { User } from '@festie/shared/types';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import ManageTeam from './ManageTeam';

const toast = vi.fn();
const toastError = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, hash, children }: { to: string; hash: string; children: React.ReactNode }) => <a href={`${to}#${hash}`}>{children}</a>,
}));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));
vi.mock('../../hooks/useReauthPrompt', () => ({ useReauthPrompt: () => ({ askPassword: vi.fn(), reauthDialog: null }) }));

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPut = vi.fn();
const mockDelete = vi.fn();
vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: {
    get: (...a: unknown[]) => mockGet(...a),
    post: (...a: unknown[]) => mockPost(...a),
    put: (...a: unknown[]) => mockPut(...a),
    delete: (...a: unknown[]) => mockDelete(...a),
  },
}));

const organization: ManageOrganization = { id: 'org-a', name: 'Venue A', role: 'owner', status: 'active', verified: false };

const detail = (over: Partial<ManageOrganizationDetail> = {}): ManageOrganizationDetail => ({
  id: 'org-a',
  name: 'Venue A',
  displayName: null,
  contactEmail: null,
  website: null,
  kind: 'venue',
  status: 'active',
  verified: false,
  role: 'owner',
  members: [
    { userId: 'u1', name: 'Alex', email: 'alex@venue.example', role: 'owner', active: true, addedBy: 'Festie support', createdAt: '2026-11-01T00:00:00.000Z' },
    { userId: 'u2', name: 'Sam', email: 'sam@venue.example', role: 'editor', active: true, addedBy: 'Alex', createdAt: '2026-11-02T00:00:00.000Z' },
  ],
  pending: [{ email: 'new@venue.example', role: 'viewer', addedBy: 'Alex', createdAt: '2026-11-03T00:00:00.000Z', expiresAt: '2027-02-01T00:00:00.000Z', expired: false }],
  upload: { usedBytes: 12 * 1024 * 1024, capBytes: 200 * 1024 * 1024 },
  ...over,
});

const render = (org: ManageOrganization = organization) =>
  renderWithQueryClient(<ManageTeam organization={org} />, createTestQueryClient({ queries: { gcTime: 0, retry: false } }));

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ user: null });
  mockGet.mockResolvedValue(detail());
});

describe('ManageTeam', () => {
  it('lets an owner see invitations and manage editors, but never the owner row', async () => {
    render();
    expect(await screen.findByText('Sam')).toBeInTheDocument();
    expect(screen.getByText('new@venue.example')).toBeInTheDocument();
    expect(screen.getByLabelText('Role of Sam')).toBeInTheDocument();
    expect(screen.queryByLabelText('Role of Alex')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Alex' })).not.toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Add a member' })).toBeInTheDocument();
    expect(screen.getByText('12 MB of 200 MB used for site-plan images.')).toBeInTheDocument();
    // An owner adds editors and viewers only.
    const roles = within(screen.getByRole('form', { name: 'Add a member' })).getAllByRole('option').map((o) => o.textContent);
    expect(roles).toEqual(['Editor', 'Viewer']);
  });

  it('tells the owner an invitation expired and that adding the person again sends a new one', async () => {
    mockGet.mockResolvedValue(
      detail({
        pending: [
          { email: 'old@venue.example', role: 'viewer', addedBy: 'Alex', createdAt: '2026-06-01T00:00:00.000Z', expiresAt: '2026-08-30T00:00:00.000Z', expired: true },
          { email: 'new@venue.example', role: 'viewer', addedBy: 'Alex', createdAt: '2026-11-03T00:00:00.000Z', expiresAt: '2027-02-01T00:00:00.000Z', expired: false },
        ],
      }),
    );
    render();
    const old = (await screen.findByText('old@venue.example')).closest('li')!;
    expect(within(old).getByText(/Expired: they can no longer join with this invitation/)).toBeInTheDocument();
    expect(within(old).queryByText(/Joins when they sign in/)).not.toBeInTheDocument();
    const fresh = screen.getByText('new@venue.example').closest('li')!;
    expect(within(fresh).getByText(/Joins when they sign in with this email and confirm it/)).toBeInTheDocument();
    expect(within(fresh).queryByText(/Expired/)).not.toBeInTheDocument();
    expect(screen.getByText('Waiting to join (2)')).toBeInTheDocument();
  });

  it('says beside the Select that a failed role change left the role as it was', async () => {
    mockPut.mockRejectedValue(new Error('boom'));
    render();
    await userEvent.selectOptions(await screen.findByLabelText('Role of Sam'), 'viewer');
    expect(await screen.findByText('Role not changed. It is still Editor.')).toBeInTheDocument();
    expect(toastError).toHaveBeenCalled();
  });

  it('adds a member through the members route', async () => {
    mockPost.mockResolvedValue({ kind: 'pending', role: 'editor', emailed: true });
    render();
    await userEvent.type(await screen.findByPlaceholderText('name@venue.example'), 'New@Venue.example');
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/manage/organizations/org-a/members', { email: 'new@venue.example', role: 'editor' }));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Added.'), 'success');
    const field = screen.getByPlaceholderText('name@venue.example');
    expect(field).toHaveValue('');
    expect(field).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText('Enter an email address like name@example.com.')).not.toBeInTheDocument();
  });

  it('marks only the own row and asks a member without a display name to add one', async () => {
    const member = { active: true, addedBy: 'Festie support', createdAt: '2026-11-01T00:00:00.000Z' };
    mockGet.mockResolvedValue(
      detail({
        role: 'viewer',
        pending: [],
        members: [
          { ...member, userId: 'u1', name: null, role: 'owner' },
          { ...member, userId: 'u2', name: null, role: 'viewer' },
        ],
      }),
    );
    useAuthStore.setState({ user: { id: 'u2', username: 'sam' } as User });
    render({ ...organization, role: 'viewer' });
    const [other, own] = (await screen.findAllByText('A teammate')).map((el) => el.closest('li')!);
    expect(within(own!).getByText('You')).toBeInTheDocument();
    expect(within(other!).queryByText('You')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add it in Account' })).toHaveAttribute('href', '/account#profile');

    // A name saved in Account hides the line and names the own row at once, before the team reloads.
    act(() => {
      useAuthStore.setState({ user: { id: 'u2', username: 'sam', name: 'Sam' } as User });
    });
    expect(screen.queryByRole('link', { name: 'Add it in Account' })).not.toBeInTheDocument();
    expect(within(own!).getByText('You')).toBeInTheDocument();
    expect(within(own!).getByText('Sam')).toBeInTheDocument();
    expect(within(other!).getByText('A teammate')).toBeInTheDocument();
  });

  it('does not ask a Festie admin outside the team for a display name', async () => {
    mockGet.mockResolvedValue(detail({ role: 'admin' }));
    useAuthStore.setState({ user: { id: 'staff', username: 'staff' } as User });
    render();
    expect(await screen.findByText('Sam')).toBeInTheDocument();
    expect(screen.queryByText('You')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add it in Account' })).not.toBeInTheDocument();
  });

  it('says so when the invitation email could not be sent', async () => {
    mockPost.mockResolvedValue({ kind: 'pending', role: 'editor', emailed: false });
    render();
    await userEvent.type(await screen.findByPlaceholderText('name@venue.example'), 'new@venue.example');
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Added, but the email could not be sent. Tell them to sign in with this address.', 'warning'),
    );
  });

  it('removes a member only after the owner confirms', async () => {
    mockDelete.mockResolvedValue({ userId: 'u2', role: 'editor' });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Sam' }));
    expect(mockDelete).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('/manage/organizations/org-a/members/u2'));
  });

  it('leaves the owner list out when no owner has a display name', async () => {
    mockGet.mockResolvedValue(
      detail({
        role: 'editor',
        pending: [],
        members: [{ userId: 'u1', name: null, role: 'owner', active: true, addedBy: 'Festie support', createdAt: '2026-11-01T00:00:00.000Z' }],
      }),
    );
    render({ ...organization, role: 'editor' });
    expect(await screen.findByText(/Only an owner of Venue A can change the team.$/)).toBeInTheDocument();
  });

  it('gives a Festie admin the owner controls and says so', async () => {
    mockGet.mockResolvedValue(detail({ role: 'admin' }));
    render();
    expect(await screen.findByText(/You are a Festie admin\./)).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Add a member' })).toBeInTheDocument();
    expect(screen.queryByText(/Only an owner of Venue A can change the team/)).not.toBeInTheDocument();
  });

  it('shows an editor the team without addresses, controls or the add form', async () => {
    mockGet.mockResolvedValue(
      detail({
        role: 'editor',
        pending: [],
        members: [{ userId: 'u1', name: 'Alex', role: 'owner', active: true, addedBy: 'Festie support', createdAt: '2026-11-01T00:00:00.000Z' }],
      }),
    );
    render({ ...organization, role: 'editor' });
    expect(await screen.findByText('Alex')).toBeInTheDocument();
    expect(screen.getByText(/Only an owner of Venue A can change the team: Alex/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add a member' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Waiting to join/)).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Organization profile' })).not.toBeInTheDocument();
    expect(screen.queryByText('alex@venue.example')).not.toBeInTheDocument();
  });

  it('hides the add form while the organization is pending and says why', async () => {
    mockGet.mockResolvedValue(detail({ status: 'pending' }));
    render({ ...organization, status: 'pending' });
    expect(await screen.findByText('Adding people unlocks when Festie approves your organization.')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add a member' })).not.toBeInTheDocument();
  });

  it('reads a suspended organization as paused, with no profile form', async () => {
    mockGet.mockResolvedValue(detail({ status: 'suspended' }));
    render({ ...organization, status: 'suspended' });
    expect(await screen.findByRole('alert')).toHaveTextContent("Your organization's access is paused");
    expect(screen.queryByRole('form', { name: 'Organization profile' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add a member' })).not.toBeInTheDocument();
  });

  it('saves the profile with null for an emptied field', async () => {
    mockPut.mockResolvedValue(detail());
    mockGet.mockResolvedValue(detail({ displayName: 'Venue A Live' }));
    render();
    const display = await screen.findByLabelText(/Display name/);
    await userEvent.clear(display);
    await userEvent.click(screen.getByRole('button', { name: 'Save organization' }));
    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith('/manage/organizations/org-a', { name: 'Venue A', displayName: null, contactEmail: null, website: null }),
    );
  });

  it('locks the name of a verified organization for its owner', async () => {
    mockGet.mockResolvedValue(detail({ verified: true }));
    render();
    const form = await screen.findByRole('form', { name: 'Organization profile' });
    expect(within(form).getByLabelText(/^Name/)).toBeDisabled();
    expect(within(form).getByText('Verified organizations can only be renamed by Festie support.')).toBeInTheDocument();
    expect(within(form).getByLabelText(/^Display name/)).toBeEnabled();
  });

  it('leaves a locked name out of the save, so a rename by support meanwhile does not block it', async () => {
    mockGet.mockResolvedValue(detail({ verified: true }));
    mockPut.mockResolvedValue(detail({ verified: true }));
    render();
    const form = await screen.findByRole('form', { name: 'Organization profile' });
    await userEvent.type(within(form).getByLabelText(/^Contact email/), 'booking@venue.example');
    await userEvent.click(within(form).getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(mockPut).toHaveBeenCalled());
    const body = mockPut.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('name');
    expect(body.contactEmail).toBe('booking@venue.example');
  });

  it('reports unsaved text to the page and clears it on unmount', async () => {
    mockGet.mockResolvedValue(detail());
    const onDirtyChange = vi.fn();
    const { unmount } = renderWithQueryClient(<ManageTeam organization={organization} onDirtyChange={onDirtyChange} />, createTestQueryClient());
    const email = await screen.findByLabelText(/^Email/);
    await userEvent.type(email, 'x');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    unmount();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('names a bad email on the add form instead of a native bubble', async () => {
    mockGet.mockResolvedValue(detail());
    render();
    await userEvent.type(await screen.findByLabelText(/^Email/), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));
    expect(await screen.findByText('Enter an email address like name@example.com.')).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('offers Retry when the team cannot load', async () => {
    mockGet.mockRejectedValueOnce(new Error('network'));
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sam')).toBeInTheDocument();
  });
});
