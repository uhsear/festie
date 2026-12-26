import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAuthStore } from '@festie/shared';
import { ApiClientError } from '@festie/shared/services/api';
import type { User } from '@festie/shared/types';
import type { ManageOrganization } from '@festie/shared/services/organizer';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import AdminFestivals from './AdminFestivals';

const toast = vi.fn();
const setSearch = vi.fn();
const askPassword = vi.fn();
let search: Record<string, string> = {};
const routes: string[] = [];

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('./useAdminSearch', () => ({
  useAdminSearch: (route: string) => {
    routes.push(route);
    return [search, setSearch];
  },
}));
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast, toastError: vi.fn() }),
}));
vi.mock('../../hooks/useReauthPrompt', () => ({
  useReauthPrompt: () => ({ askPassword, reauthDialog: null }),
}));
vi.mock('../../hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: () => ({ confirmLeave: (fn: () => void) => fn(), guardDialog: null }),
}));
vi.mock('./LineupImport', () => ({ default: ({ scope }: { scope: string }) => <p>import scope {scope}</p> }));
vi.mock('./FestivalMapEditor', () => ({ default: ({ scope }: { scope: string }) => <p>map scope {scope}</p> }));
vi.mock('./FestivalAnnouncements', () => ({ default: () => <p>announcements panel</p> }));
vi.mock('./AdminFestivalPreview', () => ({ default: ({ scope }: { scope: string }) => <p>preview scope {scope}</p> }));
vi.mock('./FestivalStatusPanel', () => ({
  default: ({ organizer }: { organizer?: { role: string; verified: boolean } }) => (
    <p data-testid="status-panel">{organizer ? `organizer ${organizer.role} verified=${organizer.verified}` : 'admin'}</p>
  ),
}));
vi.mock('./FestivalEditForm', () => ({
  default: ({
    onSave,
    setFormData,
    formData,
    mode,
    readOnly,
  }: {
    onSave: () => void;
    setFormData: (f: unknown) => void;
    formData: { name?: string; timeZone?: string };
    mode: string;
    readOnly: boolean;
  }) => (
    <div>
      <span data-testid="form-mode">
        {mode} readOnly={String(readOnly)} zone={formData.timeZone ?? 'none'} name={formData.name ?? ''}
      </span>
      <button onClick={() => setFormData({ ...formData, name: 'Typed name', location: 'Typed place', timeZone: 'UTC' })}>fill form</button>
      <button onClick={onSave}>save form</button>
    </div>
  ),
}));

const mockGet = vi.fn();
const mockPut = vi.fn();
const mockPost = vi.fn();
vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: {
    get: (...a: unknown[]) => mockGet(...a),
    put: (...a: unknown[]) => mockPut(...a),
    post: (...a: unknown[]) => mockPost(...a),
    delete: vi.fn(),
  },
}));

const org = (over: Partial<ManageOrganization> = {}): ManageOrganization => ({
  id: 'org-a',
  name: 'Venue A',
  role: 'owner',
  status: 'active',
  verified: false,
  ...over,
});

const FULL = {
  id: 'f1',
  name: 'Fest',
  location: 'Here',
  timeZone: 'UTC',
  organizationId: 'org-a',
  updatedAt: '2026-10-01T00:00:00.000Z',
  stages: [],
  days: [],
  publishedAt: null,
  checklist: [],
};

const render = (organizations: ManageOrganization[]) =>
  renderWithQueryClient(
    <AdminFestivals mode="organizer" organizations={organizations} />,
    createTestQueryClient({ queries: { gcTime: 0, retry: false } }),
  );

const resetMocks = () => {
  vi.clearAllMocks();
  window.localStorage.clear();
  routes.length = 0;
  search = { festival: 'f1', view: 'edit' };
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/manage/festivals') {
      return [
        { id: 'f1', name: 'Fest', location: 'Here', organizationId: 'org-a', slug: null, published: false, deleted: false, publishRequestedAt: null, publishReviewNote: null, updatedAt: FULL.updatedAt },
      ];
    }
    return FULL;
  });
};

// The editor is lazy(). One that first renders from an async update inside a test is not retried until the
// next update, so each poll below renders again; this resolves the editor once for the whole file.
beforeAll(async () => {
  resetMocks();
  const view = render([org()]);
  await waitFor(
    () => {
      view.rerender(<AdminFestivals mode="organizer" organizations={[org()]} />);
      expect(screen.getByRole('button', { name: 'save form' })).toBeInTheDocument();
    },
    { timeout: 10_000 },
  );
  view.unmount();
}, 30_000);

beforeEach(resetMocks);

describe('AdminFestivals in organizer mode', () => {
  it('reads and saves through /manage and keeps the admin-only panels out', async () => {
    mockPut.mockResolvedValue(undefined);
    render([org()]);
    await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
    // An organizer who saves nothing yet has nothing to save, so the form's own gate is not needed here:
    // the save path still runs because the mocked form calls onSave directly.
    await waitFor(() => expect(mockPut).toHaveBeenCalled());
    expect(mockGet).toHaveBeenCalledWith('/manage/festivals/f1');
    expect(mockGet).not.toHaveBeenCalledWith(expect.stringContaining('/admin/'));
    expect(mockPut.mock.calls[0]![0]).toBe('/manage/festivals/f1');
    // The server holds an organizer's alert, but only when the save asks to notify.
    expect(mockPut.mock.calls[0]![1]).toMatchObject({ notify: true, expectedUpdatedAt: FULL.updatedAt });
    expect(routes.every((r) => r === '/manage')).toBe(true);
    expect(screen.queryByText('announcements panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('form-mode')).toHaveTextContent('organizer readOnly=false');
    expect(screen.getByTestId('status-panel')).toHaveTextContent('organizer owner verified=false');
  });

  it('keeps the form and shows who saved first on a 409, then reloads on request', async () => {
    mockPut.mockRejectedValueOnce(
      new ApiClientError('changed', 409, 'FESTIVAL_CHANGED', undefined, undefined, {
        updatedBy: 'Sam at Venue A',
        updatedAt: '2026-10-02T15:30:00.000Z',
      }),
    );
    render([org({ role: 'editor' })]);
    await userEvent.click(await screen.findByRole('button', { name: 'fill form' }));
    await userEvent.click(screen.getByRole('button', { name: 'save form' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Sam at Venue A saved this festival');
    expect(alert).toHaveTextContent('Your changes are still in the form. Reload loads the saved festival');
    // The typed values are still in the form.
    expect(screen.getByTestId('form-mode')).toHaveTextContent('name=Typed name');
    const loads = mockGet.mock.calls.filter(([p]) => p === '/manage/festivals/f1').length;
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() =>
      expect(mockGet.mock.calls.filter(([p]) => p === '/manage/festivals/f1').length).toBeGreaterThan(loads),
    );
    // The edits were written to this device first, so the reload offers them back (plan-v3 5.9).
    expect(await screen.findByRole('alert')).toHaveTextContent('were kept on this device');
    await userEvent.click(screen.getByRole('button', { name: 'Restore my edits' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByTestId('form-mode')).toHaveTextContent('name=Typed name');
  });

  it('offers kept edits only to the account that made them', async () => {
    const signIn = (id: string) => useAuthStore.setState({ user: { id, username: id } as User });
    mockPut.mockRejectedValueOnce(new ApiClientError('changed', 409, 'FESTIVAL_CHANGED'));
    signIn('user-a');
    const first = render([org()]);
    await userEvent.click(await screen.findByRole('button', { name: 'fill form' }));
    await userEvent.click(screen.getByRole('button', { name: 'save form' }));
    await screen.findByRole('button', { name: 'Reload' });
    first.unmount();

    signIn('user-b');
    const second = render([org()]);
    await waitFor(() => expect(screen.getByTestId('form-mode')).toHaveTextContent('name=Fest'));
    expect(screen.queryByRole('button', { name: 'Restore my edits' })).not.toBeInTheDocument();
    second.unmount();

    signIn('user-a');
    render([org()]);
    expect(await screen.findByRole('button', { name: 'Restore my edits' })).toBeInTheDocument();
    useAuthStore.setState({ user: null });
  });

  it('tells an editor that an owner must confirm a removal, and keeps the edits', async () => {
    mockPut.mockRejectedValue(
      new ApiClientError('removes sets', 409, 'CONFIRM_REMOVALS', undefined, undefined, {
        removal: { days: 0, sets: 3, picks: 12, ratings: 0 },
      }),
    );
    render([org({ role: 'editor' })]);
    await userEvent.click(await screen.findByRole('button', { name: 'fill form' }));
    await userEvent.click(screen.getByRole('button', { name: 'save form' }));
    expect(await screen.findByText('Attendees already picked these sets. An owner of Venue A must confirm the removal.')).toBeInTheDocument();
    expect(screen.queryByText('Remove sets with picks?')).not.toBeInTheDocument();
    expect(screen.getByTestId('form-mode')).toHaveTextContent('name=Typed name');
  });

  it('opens the confirm dialog for an owner on CONFIRM_REMOVALS', async () => {
    mockPut.mockRejectedValueOnce(
      new ApiClientError('removes sets', 409, 'CONFIRM_REMOVALS', undefined, undefined, {
        removal: { days: 0, sets: 3, picks: 12, ratings: 0 },
      }),
    );
    mockPut.mockResolvedValueOnce(undefined);
    render([org()]);
    await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove and save' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[1]![0]).toBe('/manage/festivals/f1');
    expect(mockPut.mock.calls[1]![1]).toMatchObject({ confirmRemovals: true });
  });

  it('backs up the edits and offers a reload when someone else saved before Remove and save', async () => {
    mockPut.mockRejectedValueOnce(
      new ApiClientError('removes sets', 409, 'CONFIRM_REMOVALS', undefined, undefined, {
        removal: { days: 0, sets: 3, picks: 12, ratings: 0 },
      }),
    );
    mockPut.mockRejectedValueOnce(
      new ApiClientError('changed', 409, 'FESTIVAL_CHANGED', undefined, undefined, {
        updatedBy: 'Sam at Venue A',
        updatedAt: '2026-10-02T15:30:00.000Z',
      }),
    );
    // Verified: the confirmed removal must not ask for the head count again.
    render([org({ verified: true })]);
    await userEvent.click(await screen.findByRole('button', { name: 'fill form' }));
    await userEvent.click(screen.getByRole('button', { name: 'save form' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove and save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sam at Venue A saved this festival');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.queryByText('Remove sets with picks?')).not.toBeInTheDocument();
    expect(JSON.stringify({ ...window.localStorage })).toContain('Typed name');
    expect(mockPut).toHaveBeenCalledTimes(2);
    expect(mockPut.mock.calls[1]![1]).toMatchObject({ confirmRemovals: true });
    expect(mockPut.mock.calls[1]![1]).not.toHaveProperty('dryRun');
  });

  it('keeps the removal dialog open when the password prompt is cancelled', async () => {
    mockPut.mockRejectedValueOnce(
      new ApiClientError('removes sets', 409, 'CONFIRM_REMOVALS', undefined, undefined, {
        removal: { days: 0, sets: 3, picks: 12, ratings: 0 },
      }),
    );
    mockPut.mockRejectedValueOnce(new ApiClientError('password', 403, 'REAUTH_REQUIRED'));
    askPassword.mockResolvedValueOnce(null);
    render([org()]);
    await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove and save' }));
    await waitFor(() => expect(askPassword).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove and save' })).toBeEnabled());
    expect(toast).not.toHaveBeenCalled();
  });

  describe('a verified organization', () => {
    it('confirms the head count before a save that tells people, then saves with the alert', async () => {
      mockPut.mockResolvedValueOnce({ dryRun: true, scheduleNotice: { changes: 2, people: 3, notified: true }, runsLeft: 2 });
      mockPut.mockResolvedValueOnce({ scheduleNotice: { changes: 2, people: 3, notified: true } });
      render([org({ verified: true })]);
      await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
      expect(await screen.findByText(/This save tells 3 people that a set they picked moved or was removed/)).toBeInTheDocument();
      expect(mockPut).toHaveBeenCalledTimes(1);
      expect(mockPut.mock.calls[0]![1]).toMatchObject({ dryRun: true, notify: true });
      await userEvent.click(screen.getByRole('button', { name: 'Save and tell them' }));
      await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
      expect(mockPut.mock.calls[1]![1]).toMatchObject({ notify: true });
      expect(mockPut.mock.calls[1]![1]).not.toHaveProperty('dryRun');
    });

    it('still confirms when the dry run hides a count below 20 people', async () => {
      mockPut.mockResolvedValueOnce({ dryRun: true, scheduleNotice: { changes: 2, notified: true }, runsLeft: 2 });
      render([org({ verified: true })]);
      await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
      expect(await screen.findByText(/This save tells a small group of people that a set they picked moved or was removed/)).toBeInTheDocument();
      expect(mockPut).toHaveBeenCalledTimes(1);
    });

    it('saves at once when the dry run says nobody would be told', async () => {
      mockPut.mockResolvedValueOnce({ dryRun: true, scheduleNotice: { changes: 0, people: 0, notified: false } });
      mockPut.mockResolvedValueOnce(undefined);
      render([org({ verified: true, role: 'editor' })]);
      await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
      await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
      expect(screen.queryByText('Tell people about this change?')).not.toBeInTheDocument();
    });

    it('an unverified organization never asks for a dry run', async () => {
      mockPut.mockResolvedValue(undefined);
      render([org()]);
      await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
      await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(1));
      expect(mockPut.mock.calls[0]![1]).not.toHaveProperty('dryRun');
    });
  });

  describe('the announcement composer', () => {
    const live = () =>
      mockGet.mockImplementation(async (path: string) =>
        path === '/manage/festivals'
          ? [{ id: 'f1', name: 'Fest', location: 'Here', organizationId: 'org-a', slug: 'fest', published: true, deleted: false, publishRequestedAt: null, publishReviewNote: null, updatedAt: FULL.updatedAt }]
          : { ...FULL, publishedAt: '2026-10-01T00:00:00.000Z', slug: 'fest' },
      );

    it('shows for an owner of an active organization on a live festival, and for no one else', async () => {
      live();
      const owner = render([org()]);
      expect(await screen.findByText('announcements panel')).toBeInTheDocument();
      owner.unmount();
      live();
      const editor = render([org({ role: 'editor' })]);
      await screen.findByTestId('form-mode');
      expect(screen.queryByText('announcements panel')).not.toBeInTheDocument();
      editor.unmount();
      live();
      render([org({ status: 'pending' })]);
      await screen.findByTestId('form-mode');
      expect(screen.queryByText('announcements panel')).not.toBeInTheDocument();
    });
  });

  it('shows a viewer the details only, read-only', async () => {
    search = { festival: 'f1', view: 'import' };
    render([org({ role: 'viewer' })]);
    expect(await screen.findByTestId('form-mode')).toHaveTextContent('organizer readOnly=true');
    expect(screen.queryByText(/import scope/)).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Details' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Map' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Import lineup' })).not.toBeInTheDocument();
    expect(screen.getByText(/You can look at this festival but not change it/)).toBeInTheDocument();
  });

  it('passes the organizer scope to the map and import views for an editor', async () => {
    search = { festival: 'f1', view: 'map' };
    const first = render([org({ role: 'editor' })]);
    expect(await screen.findByText('map scope manage')).toBeInTheDocument();
    first.unmount();
    search = { festival: 'f1', view: 'import' };
    render([org({ role: 'editor' })]);
    expect(await screen.findByText('import scope manage')).toBeInTheDocument();
  });

  it('reads a suspended organization as read-only with the contact line', async () => {
    render([org({ status: 'suspended' })]);
    expect(await screen.findByTestId('form-mode')).toHaveTextContent('readOnly=true');
    expect(screen.getByRole('alert')).toHaveTextContent("Your organization's access is paused. Your live festivals stay visible to attendees.");
  });

  it('says the festival is not available when the server answers 404', async () => {
    mockGet.mockRejectedValue(new ApiClientError('Not found', 404, 'NOT_FOUND'));
    render([org()]);
    expect(
      await screen.findByText("You can't open this festival"),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Back to my festivals' }).length).toBeGreaterThan(0);
  });

  it('says that the festival was deleted, also when the list was read before the deletion', async () => {
    let listReads = 0;
    mockGet.mockImplementation(async (path: string) => {
      if (path !== '/manage/festivals') throw new ApiClientError('Not found', 404, 'NOT_FOUND');
      listReads += 1;
      return [{ id: 'f1', name: 'Fest', location: 'Here', organizationId: 'org-a', slug: null, published: false, deleted: listReads > 1, publishRequestedAt: null, publishReviewNote: null, updatedAt: FULL.updatedAt }];
    });
    render([org()]);
    expect(await screen.findByText('Fest was deleted')).toBeInTheDocument();
    expect(screen.getByText(/Festie can restore a deleted festival if you ask\. Write to support@festie\.us\./)).toBeInTheDocument();
    expect(screen.queryByText(/removed from its team/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Back to my festivals' }).length).toBeGreaterThan(0);
  });

  it('creates a draft in the chosen organization with the browser time zone', async () => {
    search = { view: 'edit' };
    mockPost.mockResolvedValue({ id: 'new1' });
    render([org(), org({ id: 'org-b', name: 'Promoter B' })]);
    expect(await screen.findByTestId('form-mode')).toHaveTextContent(/zone=\S+/);
    expect(screen.getByTestId('form-mode')).not.toHaveTextContent('zone=none');
    await userEvent.selectOptions(screen.getByLabelText('Organization'), 'org-b');
    await userEvent.click(screen.getByRole('button', { name: 'fill form' }));
    await userEvent.click(screen.getByRole('button', { name: 'save form' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(mockPost.mock.calls[0]![0]).toBe('/manage/festivals');
    expect(mockPost.mock.calls[0]![1]).toMatchObject({ name: 'Typed name', organizationId: 'org-b' });
    expect(toast).toHaveBeenCalledWith('Festival created as a draft. Only your team and Festie can see it.', 'success');
  });

  it('lists the festivals of the organizations from /manage/festivals', async () => {
    search = {};
    render([org()]);
    expect(await screen.findByRole('button', { name: 'Fest' })).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith('/manage/festivals');
    expect(mockGet).not.toHaveBeenCalledWith('/admin/festivals');
    await userEvent.click(screen.getByRole('button', { name: 'Fest' }));
    expect(setSearch).toHaveBeenCalledWith({ festival: 'f1' });
  });
});
