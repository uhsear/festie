import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import userEvent from '@testing-library/user-event';
import { ApiClientError } from '@festie/shared/services/api';
import AdminFestivals from './AdminFestivals';

const toast = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
// URL state behind a real React state, so a pushed search re-renders like the router would.
const setAdminSearch = vi.fn();
let initialSearch: Record<string, string> = {};
vi.mock('./useAdminSearch', async () => {
  const { useState } = await import('react');
  return {
    useAdminSearch: () => {
      const [search, setSearch] = useState(initialSearch);
      return [
        search,
        (...args: [Record<string, string>, unknown?]) => {
          setAdminSearch(...args);
          setSearch(args[0]);
        },
      ];
    },
  };
});
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast, toastError: vi.fn() }),
}));
vi.mock('./LineupImport', () => ({ default: () => null }));
vi.mock('./FestivalMapEditor', () => ({
  default: ({ festivalId }: { festivalId: string }) => <p>map editor for {festivalId}</p>,
}));
vi.mock('./FestivalStatusPanel', () => ({ default: () => null }));
vi.mock('../../hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: () => ({ confirmLeave: (fn: () => void) => fn(), guardDialog: null }),
}));
vi.mock('./FestivalEditForm', () => ({
  default: ({
    onSave,
    onDiscard,
    formData,
    setFormData,
    notifyPickers,
    onNotifyPickersChange,
    engagementError,
    changes,
  }: {
    changes: { total: number };
    onSave: () => void;
    onDiscard: () => void;
    notifyPickers: boolean;
    onNotifyPickersChange: (v: boolean) => void;
    formData: { name?: string; days?: { id: string; label: string }[]; lineup?: unknown[] };
    setFormData: (f: unknown) => void;
    engagementError?: boolean;
  }) => (
    <div>
      {engagementError && <p>Couldn't load pick counts.</p>}
      <span data-testid="change-total">{changes.total}</span>
      <button onClick={() => setFormData({ ...formData, seriesId: 'fest-series' })}>link series</button>
      <button onClick={onSave}>save form</button>
      <button onClick={onDiscard}>discard form</button>
      <input
        type="checkbox"
        aria-label="Tell people whose picks changed"
        checked={notifyPickers}
        onChange={(e) => onNotifyPickersChange(e.target.checked)}
      />
      {/* Seeded once at mount, like SetEditor's artist-name drafts. */}
      <input aria-label="local draft" defaultValue={formData.name} />
      <button onClick={() => setFormData({ name: 'New Fest', location: 'There', timeZone: 'UTC' })}>fill form</button>
      {(formData.days ?? []).map((d) => (
        <span key={d.id} data-testid="day">
          {d.id}:{d.label}
        </span>
      ))}
      <button
        onClick={() =>
          setFormData({
            ...formData,
            days: (formData.days ?? []).map((d) => (d.id === 'day-0' ? { ...d, label: 'Changed' } : d)),
          })
        }
      >
        edit day 1
      </button>
      <button
        onClick={() =>
          setFormData({ ...formData, lineup: [...(formData.lineup ?? []), { id: 'lu-2', artists: [{ name: 'Mira' }] }] })
        }
      >
        add lineup entry
      </button>
    </div>
  ),
}));
vi.mock('./FestivalArtists', () => ({
  default: ({ festivalName, onClose }: { festivalName: string; onClose: () => void }) => (
    <button onClick={onClose}>artists panel for {festivalName}</button>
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

const render = (ui: React.ReactElement) =>
  renderWithQueryClient(ui, createTestQueryClient({ queries: { gcTime: 0 } }));

const FULL = {
  id: 'f1',
  name: 'Fest',
  location: 'Here',
  timeZone: 'UTC',
  updatedAt: '2026-10-01T00:00:00.000Z',
  stages: [],
  days: [],
};

const fetchAdminFestivals = vi.fn();
const fetchAdminFestival = vi.fn();
const fetchArchivedFestivals = vi.fn();
const fetchDeleteImpact = vi.fn();
const restoreFestival = vi.fn();
vi.mock('@festie/shared/services/festivalAdmin', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchAdminFestivals: () => fetchAdminFestivals(),
  fetchAdminFestival: (...a: unknown[]) => fetchAdminFestival(...a),
  fetchArchivedFestivals: (...a: unknown[]) => fetchArchivedFestivals(...a),
  fetchDeleteImpact: (...a: unknown[]) => fetchDeleteImpact(...a),
  restoreFestival: (...a: unknown[]) => restoreFestival(...a),
}));

// The editor is lazy(). One that first renders from an async update inside a test is not retried until the
// next update, so each poll below renders again; this resolves the editor once for the whole file.
beforeAll(async () => {
  fetchAdminFestivals.mockResolvedValue([]);
  fetchAdminFestival.mockResolvedValue(FULL);
  fetchArchivedFestivals.mockResolvedValue([]);
  mockGet.mockResolvedValue({});
  initialSearch = { festival: 'f1' };
  const view = render(<AdminFestivals />);
  await waitFor(
    () => {
      view.rerender(<AdminFestivals />);
      expect(screen.getByRole('button', { name: 'save form' })).toBeInTheDocument();
    },
    { timeout: 10_000 },
  );
  view.unmount();
}, 30_000);

beforeEach(() => {
  vi.clearAllMocks();
  initialSearch = {};
  fetchAdminFestivals.mockResolvedValue([{ ...FULL, published: true, stageCount: 0, dayCount: 0 }]);
  mockGet.mockResolvedValue({});
  fetchAdminFestival.mockResolvedValue(FULL);
  fetchArchivedFestivals.mockResolvedValue([]);
  fetchDeleteImpact.mockResolvedValue({ profiles: 2, crews: 1, picks: 3 });
});

describe('AdminFestivals', () => {
  it('opens the removal dialog on CONFIRM_REMOVALS and re-sends with confirmRemovals', async () => {
    mockPut.mockRejectedValueOnce(
      new ApiClientError('This save removes sets', 409, 'CONFIRM_REMOVALS', undefined, undefined, {
        removal: { days: 1, sets: 24, picks: 113, ratings: 0 },
      }),
    );
    mockPut.mockResolvedValueOnce(undefined);

    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    await userEvent.click(await screen.findByRole('button', { name: 'save form' }));

    expect(await screen.findByText('Remove sets with picks?')).toBeInTheDocument();
    expect(screen.getByText(/removes 1 day, 24 sets and 113 picks/)).toBeInTheDocument();
    expect(mockPut.mock.calls[0]![1]).toMatchObject({ expectedUpdatedAt: FULL.updatedAt });

    await userEvent.click(screen.getByRole('button', { name: 'Remove and save' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[1]![1]).toMatchObject({ confirmRemovals: true, expectedUpdatedAt: FULL.updatedAt });
  });

  it('resends the lineup only when it changed', async () => {
    const stored = [{ id: 'lu-1', artists: [{ name: 'Kai' }], status: 'announced' }];
    fetchAdminFestival.mockResolvedValue({ ...FULL, lineup: stored });
    mockPut.mockResolvedValue({ ...FULL });
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    // An unchanged lineup is left out, so a large list cannot 413 the save.
    await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalled());
    expect('lineup' in mockPut.mock.calls[0]![1]).toBe(false);

    await userEvent.click(await screen.findByRole('button', { name: 'add lineup entry' }));
    await userEvent.click(screen.getByRole('button', { name: 'save form' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[1]![1].lineup).toHaveLength(2);
  });

  it('leaves the loaded venue point out of the save and keeps stage points', async () => {
    const stages = [{ id: 's1', name: 'Main', color: '#fff', latitude: 28.1, longitude: -81.1 }];
    fetchAdminFestival.mockResolvedValue({ ...FULL, latitude: 28.5, longitude: -81.3, stages });
    mockPut.mockResolvedValueOnce({ ...FULL });

    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    await userEvent.click(await screen.findByRole('button', { name: 'save form' }));

    await waitFor(() => expect(mockPut).toHaveBeenCalled());
    const body = mockPut.mock.calls[0]![1];
    expect(body).not.toHaveProperty('latitude');
    expect(body).not.toHaveProperty('longitude');
    expect(body.stages).toEqual(stages);
  });

  it('sends notify: false when the box is unchecked', async () => {
    mockPut.mockResolvedValueOnce({ ...FULL });
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    const box = await screen.findByRole('checkbox', { name: 'Tell people whose picks changed' });
    expect(box).toBeChecked();
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'save form' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalled());
    expect(mockPut.mock.calls[0]![1]).toMatchObject({ notify: false });
  });

  it('toasts the schedule notice, else the saved-changes line', async () => {
    mockPut.mockResolvedValueOnce({ ...FULL, scheduleNotice: { changes: 2, people: 0, notified: false } });
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Saved. No one had picked, set a reminder on or marked what changed, so no alerts were sent.',
        'success',
      ),
    );
    mockPut.mockResolvedValueOnce({ ...FULL });
    await userEvent.click(await screen.findByRole('button', { name: 'save form' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Saved 0 changes.', 'success'));
  });

  it('opens the editor on the new id after create', async () => {
    mockPost.mockResolvedValueOnce({ id: 'new1' });
    fetchAdminFestival.mockResolvedValue({ ...FULL, id: 'new1' });
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'New festival' }));
    await userEvent.click(await screen.findByRole('button', { name: 'fill form' }));
    await userEvent.click(screen.getByRole('button', { name: 'save form' }));
    await waitFor(() => expect(fetchAdminFestival).toHaveBeenCalledWith('new1', 'admin'));
    expect(await screen.findByRole('button', { name: 'save form' })).toBeInTheDocument();
  });

  it('lists deleted festivals and restores one', async () => {
    fetchArchivedFestivals.mockResolvedValue([
      { id: 'a1', name: 'Old Fest', location: 'There', deletedAt: '2026-10-01T00:00:00.000Z', publishedAt: null },
    ]);
    restoreFestival.mockResolvedValue({ id: 'a1', published: false });
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Deleted' }));
    expect(await screen.findByText('Old Fest')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore Old Fest' }));
    // Asks first: nothing is restored until the owner confirms.
    expect(await screen.findByText('Are you sure?')).toBeInTheDocument();
    expect(screen.getByText(/Old Fest comes back as a draft or published/)).toBeInTheDocument();
    expect(restoreFestival).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(restoreFestival).toHaveBeenCalledWith('a1'));
  });

  it('does not restore when the restore confirm is cancelled', async () => {
    fetchArchivedFestivals.mockResolvedValue([
      { id: 'a1', name: 'Old Fest', location: 'There', deletedAt: '2026-10-01T00:00:00.000Z', publishedAt: null },
    ]);
    restoreFestival.mockClear();
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Deleted' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Restore Old Fest' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(restoreFestival).not.toHaveBeenCalled();
  });

  it('shows the delete impact in the dialog', async () => {
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Fest' }));
    expect(await screen.findByText('Delete Fest?')).toBeInTheDocument();
    expect(screen.getByText(/2 people joined this festival and 1 crew uses it/)).toBeInTheDocument();
  });

  it('gives loaded days distinct ids so one edit leaves the others alone', async () => {
    fetchAdminFestival.mockResolvedValue({
      ...FULL,
      days: [
        { label: 'Fri', date: '2026-07-03', sets: [] },
        { label: 'Sat', date: '2026-07-04', sets: [] },
      ],
    });
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    await userEvent.click(await screen.findByRole('button', { name: 'edit day 1' }));
    const days = await screen.findAllByTestId('day');
    expect(days.map((d) => d.textContent)).toEqual(['day-0:Changed', 'day-1:Sat']);
  });

  it('counts a series-only edit as a change so Save stays enabled', async () => {
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    expect(await screen.findByTestId('change-total')).toHaveTextContent('0');
    await userEvent.click(screen.getByRole('button', { name: 'link series' }));
    expect(screen.getByTestId('change-total')).toHaveTextContent('1');
  });

  it('remounts the form on Discard so local drafts show the saved values again', async () => {
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    const input = await screen.findByLabelText('local draft');
    await userEvent.type(input, ' Edited');
    expect(input).toHaveValue('Fest Edited');
    await userEvent.click(screen.getByRole('button', { name: 'discard form' }));
    expect(screen.getByLabelText('local draft')).toHaveValue('Fest');
  });
});

describe('AdminFestivals Artists button', () => {
  it('opens the artists panel for the row and returns to the list', async () => {
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Artists for Fest' }));
    await userEvent.click(await screen.findByText('artists panel for Fest'));
    expect(await screen.findByRole('button', { name: 'Edit Fest' })).toBeInTheDocument();
  });

  it('shows the pick-count error when engagement fails', async () => {
    mockGet.mockImplementation(async (url: string) => {
      if (url.endsWith('/set-engagement')) throw new Error('boom');
      return {};
    });
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fest' }));
    expect(await screen.findByText("Couldn't load pick counts.")).toBeInTheDocument();
  });
});

describe('AdminFestivals URL state', () => {
  it('renders the map editor for festival and view=map', async () => {
    initialSearch = { tab: 'festivals', festival: 'f1', view: 'map' };
    render(<AdminFestivals />);
    expect(await screen.findByText('map editor for f1')).toBeInTheDocument();
  });

  it('shows a load error with Retry instead of the empty list', async () => {
    fetchAdminFestivals.mockRejectedValueOnce(new Error('boom'));
    render(<AdminFestivals />);
    expect(await screen.findByText("Couldn't load festivals")).toBeInTheDocument();
    expect(screen.queryByText('No festivals found')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Edit Fest' })).toBeInTheDocument();
    expect(fetchAdminFestivals).toHaveBeenCalledTimes(2);
  });

  it('names every row button and pushes the view into the URL', async () => {
    render(<AdminFestivals />);
    await screen.findByRole('button', { name: 'Edit Fest' });
    for (const name of ['Edit map for Fest', 'Delete Fest', 'Import lineup for Fest']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole('button', { name: 'Edit map for Fest' }));
    expect(setAdminSearch).toHaveBeenCalledWith({ tab: 'festivals', festival: 'f1', view: 'map' });
  });

  it('New festival pushes view=edit', async () => {
    render(<AdminFestivals />);
    await userEvent.click(await screen.findByRole('button', { name: 'New festival' }));
    expect(setAdminSearch).toHaveBeenCalledWith({ tab: 'festivals', view: 'edit' });
  });

  it('says so when the festival does not exist', async () => {
    initialSearch = { tab: 'festivals', festival: 'gone', view: 'edit' };
    fetchAdminFestival.mockRejectedValue(new ApiClientError('Festival not found', 404, 'NOT_FOUND'));
    render(<AdminFestivals />);
    expect(await screen.findByText("This festival doesn't exist or was deleted.")).toBeInTheDocument();
  });
});
