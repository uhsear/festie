import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAuthStore } from '@festie/shared';
import { ApiClientError } from '@festie/shared/services/api';
import { createTestQueryClient, renderWithQueryClient } from '../test-utils';
import ManagePage from './manage';

const toast = vi.fn();
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast, toastError: vi.fn() }) }));
vi.mock('../hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: () => ({ confirmLeave: (fn: () => void) => fn(), guardDialog: null }),
}));
vi.mock('../components/admin/useAdminSearch', () => ({ useAdminSearch: () => [{}, vi.fn()] }));
vi.mock('../components/admin/AdminFestivals', () => ({
  default: ({ mode, organizations }: { mode: string; organizations: Array<{ name: string; role: string }> }) => (
    <p>
      festivals {mode}: {organizations.map((o) => `${o.name} ${o.role}`).join(', ')}
    </p>
  ),
}));

const mockGet = vi.fn();
vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: { get: (...a: unknown[]) => mockGet(...a), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

// /manage/me answers `me`; the festival list (started beside it) answers `festivals`.
const answer = (me: unknown, festivals: unknown[] = []) =>
  mockGet.mockImplementation((path: string) => Promise.resolve(path === '/manage/festivals' ? festivals : me));
const meCalls = () => mockGet.mock.calls.filter(([path]) => path === '/manage/me').length;
const listCalls = () => mockGet.mock.calls.filter(([path]) => path === '/manage/festivals').length;

const resendVerification = vi.fn();
const render = () => renderWithQueryClient(<ManagePage />, createTestQueryClient({ queries: { gcTime: 0, retry: false } }));

beforeEach(() => {
  vi.clearAllMocks();
  resendVerification.mockResolvedValue(undefined);
  useAuthStore.setState({ resendVerification } as never);
});

describe('/manage', () => {
  it('claims and lists the member organizations through GET /manage/me', async () => {
    answer(
      { emailConfirmed: true, organizations: [{ id: 'o1', name: 'Venue A', role: 'owner', status: 'active', verified: false }] },
      [{ id: 'f1', organizationId: 'o1' }],
    );
    render();
    expect(await screen.findByText('festivals organizer: Venue A owner')).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith('/manage/me');
    expect(screen.queryByText(/Confirm your email/)).not.toBeInTheDocument();
  });

  it('says organizer tools are paused instead of an error when the platform flag is off', async () => {
    useAuthStore.setState({ user: { id: 'u1', organizerPlatform: false } } as never);
    mockGet.mockRejectedValue(new ApiClientError('Not found', 404));
    render();
    expect(await screen.findByText('Organizer tools are paused right now')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    useAuthStore.setState({ user: null } as never);
  });

  it('does not add a second main landmark; the app shell owns it', async () => {
    answer({ emailConfirmed: true, organizations: [] });
    render();
    await screen.findByText('You are not part of an organization on Festie yet');
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
  });

  it('tells a person with no organization which email to use', async () => {
    answer({ emailConfirmed: true, organizations: [] });
    render();
    expect(await screen.findByText('You are not part of an organization on Festie yet')).toBeInTheDocument();
    expect(screen.getByText('If a venue added you, sign in with the email address they used.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Contact us' })).toBeInTheDocument();
    expect(screen.queryByText(/festivals organizer/)).not.toBeInTheDocument();
  });

  it('asks to confirm the email and resends it', async () => {
    answer({ emailConfirmed: false, organizations: [] });
    render();
    expect(await screen.findByText("Confirm your email to see and edit your organization's festivals.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Resend email' }));
    await waitFor(() => expect(resendVerification).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /^Resend email/ })).toHaveFocus();
    expect(toast).toHaveBeenCalledWith(expect.any(String), 'success');
    expect(screen.queryByText('You are not part of an organization on Festie yet')).not.toBeInTheDocument();
  });

  it('returns to the Festivals tab when the organization changes to one without Activity', async () => {
    mockGet.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/manage/me'
          ? {
              emailConfirmed: true,
              organizations: [
                { id: 'o1', name: 'Venue A', role: 'owner', status: 'active', verified: false },
                { id: 'o2', name: 'Venue B', role: 'editor', status: 'active', verified: false },
              ],
            }
          : [],
      ),
    );
    render();
    await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }));
    expect(screen.getByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.selectOptions(screen.getByLabelText('Organization'), 'o2');
    expect(screen.getByRole('tab', { name: 'Festivals' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: 'Activity' })).not.toBeInTheDocument();
  });

  it('is a tablist with a labelled panel and roving arrow keys', async () => {
    mockGet.mockImplementation((path: string) =>
      Promise.resolve(path === '/manage/me' ? { emailConfirmed: true, organizations: [{ id: 'o1', name: 'Venue A', role: 'owner', status: 'active', verified: false }] } : path.includes('/manage/organizations') && !path.includes('/audit') ? { role: 'owner', status: 'active', id: 'o1', name: 'Venue A', displayName: null, contactEmail: null, website: null, kind: 'venue', verified: false, members: [], pending: [], artists: [], items: [], upload: { usedBytes: 0, capBytes: 1048576 } } : []),
    );
    render();
    const festivals = await screen.findByRole('tab', { name: 'Festivals' });
    expect(screen.getByRole('tablist', { name: 'Manage section' })).toBeInTheDocument();
    expect(festivals).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Team' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', festivals.id);
    expect(festivals).toHaveAttribute('aria-controls', screen.getByRole('tabpanel').id);
    festivals.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Team' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Team' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Festivals' })).toHaveAttribute('aria-selected', 'true');
  });

  it('falls back to Festivals when a refetch demotes the member while Activity is open', async () => {
    const me = (role: string) => ({ emailConfirmed: true, organizations: [{ id: 'o1', name: 'Venue A', role, status: 'active', verified: false }] });
    mockGet.mockImplementation((path: string) => Promise.resolve(path === '/manage/me' ? me('owner') : []));
    const client = createTestQueryClient({ queries: { gcTime: 0, retry: false } });
    renderWithQueryClient(<ManagePage />, client);
    await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }));
    mockGet.mockImplementation((path: string) => Promise.resolve(path === '/manage/me' ? me('editor') : []));
    await act(() => client.invalidateQueries({ queryKey: ['manage', 'me'] }));
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Activity' })).not.toBeInTheDocument());
    expect(screen.getByRole('tab', { name: 'Festivals' })).toHaveAttribute('aria-selected', 'true');
  });

  it('requests the festival list without waiting for /manage/me', async () => {
    mockGet.mockImplementation((path: string) => (path === '/manage/me' ? new Promise(() => {}) : Promise.resolve([])));
    render();
    await waitFor(() => expect(listCalls()).toBe(1));
    expect(meCalls()).toBe(1);
    expect(screen.getByText('Loading your organizations…')).toBeInTheDocument();
  });

  it('loads the list once more after /manage/me when an organization has no festival in it, since the claim may have raced it', async () => {
    answer({ emailConfirmed: true, organizations: [{ id: 'o1', name: 'Venue A', role: 'owner', status: 'active', verified: false }] });
    render();
    await screen.findByText('festivals organizer: Venue A owner');
    await waitFor(() => expect(listCalls()).toBe(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(listCalls()).toBe(2);
  });

  it('keeps the first list when every organization already has a festival in it', async () => {
    answer(
      { emailConfirmed: true, organizations: [{ id: 'o1', name: 'Venue A', role: 'owner', status: 'active', verified: false }] },
      [{ id: 'f1', organizationId: 'o1' }],
    );
    render();
    await screen.findByText('festivals organizer: Venue A owner');
    await new Promise((r) => setTimeout(r, 50));
    expect(listCalls()).toBe(1);
  });

  it('does not request the festival list while organizer tools are paused', async () => {
    useAuthStore.setState({ user: { id: 'u1', organizerPlatform: false } } as never);
    mockGet.mockRejectedValue(new ApiClientError('Not found', 404));
    render();
    await screen.findByText('Organizer tools are paused right now');
    expect(listCalls()).toBe(0);
    useAuthStore.setState({ user: null } as never);
  });

  it('offers Retry when the organizations cannot load', async () => {
    let first = true;
    mockGet.mockImplementation((path: string) => {
      if (path === '/manage/festivals') return Promise.resolve([]);
      if (first) {
        first = false;
        return Promise.reject(new ApiClientError('Server error', 500, 'INTERNAL_ERROR'));
      }
      return Promise.resolve({ emailConfirmed: true, organizations: [] });
    });
    render();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText("Couldn't load your organizations")).toBeInTheDocument();
    await userEvent.click(retry);
    expect(await screen.findByText('You are not part of an organization on Festie yet')).toBeInTheDocument();
  });

  it('keeps the open screen and its typed text when a later load of the organizations fails', async () => {
    const me = { emailConfirmed: true, organizations: [{ id: 'o1', name: 'Venue A', role: 'owner', status: 'active', verified: false }] };
    const respond = (path: string) => (path === '/manage/me' ? me : path.startsWith('/manage/artists') ? { suggestions: [], artists: [] } : []);
    mockGet.mockImplementation(async (path: string) => respond(path));
    const client = createTestQueryClient({ queries: { gcTime: 0, retry: false } });
    renderWithQueryClient(<ManagePage />, client);
    await userEvent.click(await screen.findByRole('tab', { name: 'Artists' }));
    const name = () => within(screen.getByRole('form', { name: 'Create an artist' })).getByLabelText(/^Name/);
    await userEvent.type(name(), 'New One');
    mockGet.mockImplementation(async (path: string) => {
      if (path === '/manage/me') throw new ApiClientError('Unavailable', 503);
      return respond(path);
    });
    // The artist screen reloads this key after each save.
    await act(() => client.invalidateQueries({ queryKey: ['manage'] }));
    await waitFor(() => expect(client.getQueryState(['manage', 'me'])?.status).toBe('error'));
    expect(name()).toHaveValue('New One');
    expect(screen.queryByText("Couldn't load your organizations")).not.toBeInTheDocument();
  });

  const pageBox = () => screen.getByRole('heading', { level: 1 }).parentElement!;

  it('widens the page for an organization, and keeps the Team, Artists and Activity panels narrow', async () => {
    const me = { emailConfirmed: true, organizations: [{ id: 'o1', name: 'Venue A', role: 'owner', status: 'active', verified: false }] };
    const detail = { role: 'owner', status: 'active', id: 'o1', name: 'Venue A', displayName: null, contactEmail: null, website: null, kind: 'venue', verified: false, members: [], pending: [], artists: [], items: [], upload: { usedBytes: 0, capBytes: 1048576 } };
    mockGet.mockImplementation((path: string) =>
      Promise.resolve(path === '/manage/me' ? me : path.includes('/manage/organizations') && !path.includes('/audit') ? detail : []),
    );
    render();
    await screen.findByText('festivals organizer: Venue A owner');
    expect(pageBox()).toHaveClass('lg:max-w-6xl');
    expect(screen.getByRole('tabpanel')).not.toHaveClass('max-w-[46rem]');
    for (const name of ['Team', 'Artists', 'Activity']) {
      await userEvent.click(screen.getByRole('tab', { name }));
      expect(screen.getByRole('tabpanel')).toHaveClass('max-w-[46rem]');
    }
  });

  it('stays narrow without an organization', async () => {
    answer({ emailConfirmed: true, organizations: [] });
    render();
    await screen.findByText('You are not part of an organization on Festie yet');
    expect(pageBox()).toHaveClass('max-w-3xl');
    expect(pageBox()).not.toHaveClass('lg:max-w-6xl');
  });
});
