import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { ApiClientError } from '@festie/shared/services/api';
import type { ManageOrganization } from '@festie/shared/services/organizer';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import AdminFestivals from './AdminFestivals';

// Runs the real FestivalEditForm: its rows keep artist drafts in local state, which a mocked form cannot show.
let search: Record<string, string> = {};
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('./useAdminSearch', () => ({ useAdminSearch: () => [search, vi.fn()] }));
vi.mock('../../lib/toastContext', () => {
  const value = { toast: vi.fn(), toastError: vi.fn() };
  return { useToast: () => value };
});
vi.mock('../../hooks/useReauthPrompt', () => ({ useReauthPrompt: () => ({ askPassword: vi.fn(), reauthDialog: null }) }));
vi.mock('../../hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: () => ({ confirmLeave: (fn: () => void) => fn(), guardDialog: null }),
}));
vi.mock('./FestivalStatusPanel', () => ({ default: () => null }));
vi.mock('./FestivalMapEditor', () => ({
  default: ({ onSaved }: { onSaved?: () => void }) => <button onClick={onSaved}>map saved</button>,
}));
vi.mock('./LineupImport', () => ({
  default: ({ onSaved }: { onSaved?: () => void }) => <button onClick={onSaved}>import saved</button>,
}));

const mockGet = vi.fn();
const mockPut = vi.fn();
vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: { get: (...a: unknown[]) => mockGet(...a), put: (...a: unknown[]) => mockPut(...a), post: vi.fn(), delete: vi.fn() },
}));

const ORG: ManageOrganization = { id: 'org-a', name: 'Venue A', role: 'owner', status: 'active', verified: false };
const festival = (over: Record<string, unknown> = {}) => ({
  id: 'f1',
  name: 'Fest',
  location: 'Here',
  timeZone: 'UTC',
  updatedAt: '2026-10-01T00:00:00.000Z',
  stages: [{ id: 'st1', name: 'Main', color: '#ffffff' }],
  days: [
    {
      id: 'd1',
      label: 'Friday',
      date: '2027-01-01',
      sets: [{ id: 's1', artist: 'Old', artists: [{ name: 'Old', links: {} }], stageId: 'st1', startTime: '20:00', endTime: '21:00' }],
    },
  ],
  publishedAt: null,
  checklist: [],
  ...over,
});
const NEWER = festival({ name: 'Fest renamed', updatedAt: '2026-10-05T00:00:00.000Z' });

const ui = () => <AdminFestivals mode="organizer" organizations={[ORG]} />;
const render = () => renderWithQueryClient(ui(), createTestQueryClient());
const artistInput = () => screen.getByLabelText('Artist') as HTMLInputElement;
const nameInput = () => screen.getByDisplayValue(/^Fest/) as HTMLInputElement;

let saved: unknown;
const serve = (body: unknown) => {
  saved = body;
};
const resetMocks = () => {
  vi.clearAllMocks();
  window.localStorage.clear();
  search = { festival: 'f1', view: 'edit' };
  serve(festival());
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/manage/festivals') return [{ id: 'f1', name: 'Fest', location: 'Here', organizationId: 'org-a' }];
    if (saved instanceof Error) throw saved;
    return saved;
  });
};

// The views are lazy(); this resolves each one once for the whole file (see AdminFestivals.organizer.test.tsx).
beforeAll(async () => {
  resetMocks();
  const view = render();
  for (const [name, ready] of [
    ['edit', () => screen.getByLabelText('Artist')],
    ['map', () => screen.getByText('map saved')],
    ['import', () => screen.getByText('import saved')],
  ] as const) {
    search = { festival: 'f1', view: name };
    await waitFor(
      () => {
        view.rerender(ui());
        expect(ready()).toBeInTheDocument();
      },
      { timeout: 20_000 },
    );
  }
  view.unmount();
}, 60_000);

beforeEach(resetMocks);

describe('AdminFestivals with the real edit form', () => {
  it('shows the restored artist names, so typing in a row keeps them', async () => {
    mockPut.mockRejectedValueOnce(new ApiClientError('changed', 409, 'FESTIVAL_CHANGED'));
    render();
    await waitFor(() => expect(artistInput().value).toBe('Old'));
    fireEvent.change(artistInput(), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore my edits' }));
    await waitFor(() => expect(artistInput().value).toBe('Mine'));
    fireEvent.change(artistInput(), { target: { value: 'Mine!' } });
    mockPut.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[1]![1].days[0].sets[0].artists).toMatchObject([{ name: 'Mine!' }]);
  });

  it('marks and focuses the first missing field of a refused save, and clears each message once filled', async () => {
    // jsdom has no scrollIntoView.
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });
    render();
    await waitFor(() => expect(nameInput().value).toBe('Fest'));
    const name = nameInput();
    const location = screen.getByLabelText('Location');
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.change(location, { target: { value: '' } });
    expect(location).not.toHaveAttribute('aria-invalid');
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    await waitFor(() => expect(name).toHaveFocus());
    expect(scroll.mock.contexts.at(-1)).toBe(name);
    expect(scroll).toHaveBeenLastCalledWith({ block: 'center' });
    expect(mockPut).not.toHaveBeenCalled();
    expect(name).toHaveAccessibleDescription('Festival name is required.');
    expect(location).toHaveAccessibleDescription('Location is required.');
    expect(location).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(name, { target: { value: 'Fest 2' } });
    expect(screen.queryByText('Festival name is required.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    await waitFor(() => expect(location).toHaveFocus());
    expect(scroll.mock.contexts.at(-1)).toBe(location);
    fireEvent.change(location, { target: { value: 'There' } });
    expect(location).not.toHaveAttribute('aria-invalid');
  });

  // Browser Back changes only the URL: no Back button or tab handler runs.
  it.each(['map', 'import'])('seeds Details from the saved festival after a save in %s and browser Back', async (from) => {
    search = { festival: 'f1', view: from };
    const view = render();
    const save = await screen.findByText(`${from} saved`);
    await waitFor(() => expect(mockGet).toHaveBeenCalledWith('/manage/festivals/f1'));
    serve(NEWER);
    fireEvent.click(save);
    search = { festival: 'f1', view: 'edit' };
    view.rerender(ui());
    await waitFor(() => expect(nameInput().value).toBe('Fest renamed'));
    fireEvent.change(nameInput(), { target: { value: 'Fest 2027' } });
    mockPut.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalled());
    expect(mockPut.mock.calls[0]![1]).toMatchObject({ expectedUpdatedAt: NEWER.updatedAt });
  });

  it('keeps the map open when the refresh after its save fails, and never seeds Details from the old festival', async () => {
    search = { festival: 'f1', view: 'map' };
    const view = render();
    expect(await screen.findByRole('heading', { name: 'Fest' })).toBeInTheDocument();
    const loads = mockGet.mock.calls.length;
    serve(new ApiClientError('down', 503));
    fireEvent.click(screen.getByText('map saved'));
    await waitFor(() => expect(mockGet.mock.calls.length).toBeGreaterThan(loads));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('map saved')).toBeInTheDocument();
    search = { festival: 'f1', view: 'edit' };
    view.rerender(ui());
    expect(await screen.findByText("Couldn't load this festival")).toBeInTheDocument();
    serve(NEWER);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(nameInput().value).toBe('Fest renamed'));
  });
});
