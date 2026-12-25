import { describe, it, expect, vi, afterEach, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';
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
let guardOn = false;
/** What the person answers to "Discard changes?". */
let leaveAnswer = true;
vi.mock('../../hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: (dirty: boolean) => {
    guardOn = dirty;
    return { confirmLeave: (fn: () => void) => leaveAnswer && fn(), guardDialog: null };
  },
}));
vi.mock('./FestivalStatusPanel', () => ({
  default: ({ onPublished }: { onPublished: () => void }) => <button onClick={onPublished}>status changed</button>,
}));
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

  it('restores only the edits, so a stage a teammate renamed and one they added stay', async () => {
    mockPut.mockRejectedValueOnce(new ApiClientError('changed', 409, 'FESTIVAL_CHANGED'));
    render();
    await waitFor(() => expect(artistInput().value).toBe('Old'));
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'There' } });
    serve(festival({ updatedAt: NEWER.updatedAt, stages: [{ id: 'st1', name: 'Forest 2', color: '#ffffff' }, { id: 'st2', name: 'New', color: '#000000' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore my edits' }));
    await waitFor(() => expect(screen.getByLabelText('Location')).toHaveValue('There'));
    mockPut.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[1]![1]).toMatchObject({
      location: 'There',
      expectedUpdatedAt: NEWER.updatedAt,
      stages: [{ name: 'Forest 2' }, { name: 'New' }],
    });
  });

  it.each([
    ['a value both sides changed', true],
    ['a backup from an older app, which has no base', false],
  ])('asks before a restore overwrites %s', async (_, withBase) => {
    const backup = { savedAt: '2026-10-04T00:00:00.000Z', form: festival({ location: 'There' }), ...(withBase && { base: festival() }) };
    window.localStorage.setItem('festie:manage-edits::f1', JSON.stringify(backup));
    serve(festival({ location: 'Elsewhere', updatedAt: NEWER.updatedAt }));
    render();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore my edits' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Your edits would replace these saved changesLocation: theirs "Elsewhere", yours "There".');
    expect(screen.getByLabelText('Location')).toHaveValue('Elsewhere');
    fireEvent.click(screen.getByRole('button', { name: 'Replace with my edits' }));
    await waitFor(() => expect(screen.getByLabelText('Location')).toHaveValue('There'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('brings the message of a refused save into view and focuses it', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });
    mockPut.mockRejectedValueOnce(new ApiClientError('changed', 409, 'FESTIVAL_CHANGED'));
    render();
    await waitFor(() => expect(artistInput().value).toBe('Old'));
    fireEvent.change(artistInput(), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(scroll.mock.contexts.at(-1)).toBe(alert);
  });

  it('keeps the form mounted through a save, shows the names the server cleaned and keeps focus in the bar', async () => {
    render();
    await waitFor(() => expect(artistInput().value).toBe('Old'));
    const row = artistInput();
    const location = screen.getByLabelText('Location');
    fireEvent.change(row, { target: { value: 'kai ' } });
    const updated = festival({ updatedAt: NEWER.updatedAt }) as ReturnType<typeof festival>;
    updated.days[0]!.sets[0] = { ...updated.days[0]!.sets[0]!, artist: 'Kai', artists: [{ name: 'Kai', links: {} }] };
    mockPut.mockImplementationOnce(async () => {
      serve(updated);
      // Typed while the save runs.
      fireEvent.change(location, { target: { value: 'There' } });
    });
    const save = screen.getByRole('button', { name: 'Save 1 change' });
    save.focus();
    fireEvent.click(save);
    // A browser drops focus when the focused button turns disabled; jsdom does not.
    await waitFor(() => expect(save).toBeDisabled());
    save.blur();
    await waitFor(() => expect(artistInput().value).toBe('Kai'));
    expect(artistInput()).toBe(row);
    expect(location).toBeInTheDocument();
    expect(location).toHaveValue('There');
    await waitFor(() => expect(screen.getByText('1 unsaved change')).toHaveFocus());
    mockPut.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[1]![1]).toMatchObject({ location: 'There', expectedUpdatedAt: NEWER.updatedAt });
  });

  describe('a new announced name edited while its save runs', () => {
    const nameRow = (name: string) => screen.queryByLabelText(`Artists for ${name}`) as HTMLInputElement;
    // Pastes Zed, starts the save, runs `edit` before the server answers, then waits for the refreshed form.
    const editDuringSave = async (edit: () => void) => {
      serve(festival({ lineup: [] }));
      render();
      fireEvent.click(await screen.findByRole('button', { name: 'Paste names' }));
      fireEvent.change(screen.getByLabelText('Names'), { target: { value: 'Zed' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      await waitFor(() => expect(nameRow('Zed')).toBeInTheDocument());
      mockPut.mockImplementationOnce(async (_path: string, body: { lineup: { id?: string }[] }) => {
        await new Promise((r) => setTimeout(r, 0));
        edit();
        // The server keeps an id it gets and makes one when there is none.
        serve(festival({ updatedAt: NEWER.updatedAt, lineup: body.lineup.map((e) => ({ id: 'made-by-server', ...e })) }));
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
      const next = await screen.findByRole('button', { name: 'Save 1 change' });
      await waitFor(() => expect(next).toBeEnabled());
      mockPut.mockResolvedValueOnce(undefined);
      fireEvent.click(next);
      await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
      return mockPut.mock.calls.map((c) => (c[1] as { lineup: { id: string; artists: { name: string }[] }[] }).lineup);
    };

    it('stays removed', async () => {
      const [, second] = await editDuringSave(() => fireEvent.click(screen.getByRole('button', { name: 'Remove Zed' })));
      expect(second).toEqual([]);
    });

    it('stays one entry when it is renamed, and keeps text that is not committed yet', async () => {
      const [first, second] = await editDuringSave(() => {
        const input = nameRow('Zed');
        fireEvent.change(input, { target: { value: 'Zedd' } });
        fireEvent.blur(input);
        fireEvent.change(screen.getByLabelText('Poster name for Zedd'), { target: { value: 'ZEDD' } });
      });
      expect(second!.map((e) => [e.id, e.artists[0]!.name])).toEqual([[first![0]!.id, 'Zedd']]);
      expect(screen.getByLabelText('Poster name for Zedd')).toHaveValue('ZEDD');
    });
  });

  it('asks at the next save when a teammate changed the field that was typed in while the save ran', async () => {
    render();
    await waitFor(() => expect(artistInput().value).toBe('Old'));
    const location = screen.getByLabelText('Location');
    fireEvent.change(artistInput(), { target: { value: 'Kai' } });
    const theirs = festival({ location: 'Their place', updatedAt: NEWER.updatedAt }) as ReturnType<typeof festival>;
    theirs.days[0]!.sets[0] = { ...theirs.days[0]!.sets[0]!, artist: 'Kai', artists: [{ name: 'Kai', links: {} }] };
    mockPut.mockImplementationOnce(async () => {
      serve(theirs);
      fireEvent.change(location, { target: { value: 'My place' } });
    });
    const loads = mockGet.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(mockGet.mock.calls.length).toBeGreaterThan(loads));
    // Only the typed field counts as unsaved.
    const save = await screen.findByRole('button', { name: 'Save 1 change' });
    await waitFor(() => expect(save).toBeEnabled());
    expect(location).toHaveValue('My place');

    // The server refuses the save when it does not name the version it holds.
    mockPut.mockImplementationOnce(async (_path: string, body: { expectedUpdatedAt?: string }) => {
      if (body.expectedUpdatedAt !== theirs.updatedAt) throw new ApiClientError('changed', 409, 'FESTIVAL_CHANGED');
    });
    fireEvent.click(save);
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore my edits' }));
    expect(await screen.findByText(/Their place.*My place/)).toBeInTheDocument();
    expect(screen.getByLabelText('Location')).toHaveValue('Their place');
  });

  it.each([
    ['only this save moved the version', NEWER.updatedAt],
    // The server refuses only a version older than the last form edit, so the version of this save stays good.
    ['a venue lookup moved the version after this save', '2026-10-05T00:00:09.000Z'],
  ])('saves a name that was typed on while its own save gave it an artist id: %s', async (_, reloadedAt) => {
    render();
    await waitFor(() => expect(artistInput().value).toBe('Old'));
    fireEvent.change(artistInput(), { target: { value: 'New Act' } });
    const mine = festival({ updatedAt: reloadedAt });
    mine.days[0]!.sets[0] = { ...mine.days[0]!.sets[0]!, artist: 'New Act', artists: [{ id: 'art-1', name: 'New Act', links: {} } as never] };
    mockPut.mockImplementationOnce(async () => {
      serve(mine);
      fireEvent.change(artistInput(), { target: { value: 'New Act Live' } });
      return { updatedAt: NEWER.updatedAt };
    });
    const loads = mockGet.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(mockGet.mock.calls.length).toBeGreaterThan(loads));
    const save = await screen.findByRole('button', { name: 'Save 1 change' });
    await waitFor(() => expect(save).toBeEnabled());
    expect(artistInput()).toHaveValue('New Act Live');

    mockPut.mockResolvedValueOnce(undefined);
    fireEvent.click(save);
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[1]![1]).toMatchObject({
      expectedUpdatedAt: NEWER.updatedAt,
      days: [{ sets: [{ artists: [{ name: 'New Act Live' }] }] }],
    });
  });

  it('does not count a good save as unsaved when the refresh after it fails', async () => {
    render();
    await waitFor(() => expect(artistInput().value).toBe('Old'));
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'There' } });
    expect(guardOn).toBe(true);
    mockPut.mockImplementationOnce(async () => serve(new ApiClientError('down', 503)));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    expect(await screen.findByText("Couldn't load this festival")).toBeInTheDocument();
    expect(guardOn).toBe(false);
    serve(festival({ location: 'There', updatedAt: NEWER.updatedAt }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByLabelText('Location')).toHaveValue('There'));
    expect(screen.getByText('All changes saved')).toBeInTheDocument();
  });

  it('keeps what was typed between a refused save and Reload', async () => {
    mockPut.mockRejectedValueOnce(new ApiClientError('changed', 409, 'FESTIVAL_CHANGED'));
    render();
    await waitFor(() => expect(artistInput().value).toBe('Old'));
    fireEvent.change(artistInput(), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    const reload = await screen.findByRole('button', { name: 'Reload' });
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'There' } });
    fireEvent.click(reload);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore my edits' }));
    await waitFor(() => expect(screen.getByLabelText('Location')).toHaveValue('There'));
    expect(artistInput().value).toBe('Mine');
  });

  it('offers an admin Reload after a 409, and the typed edits after the reload', async () => {
    mockGet.mockImplementation(async (path: string) => {
      if (path === '/admin/festivals/f1') return saved;
      if (path === '/admin/festivals') return [];
      // The admin-only panels beside the form say that they could not load.
      throw new ApiClientError('down', 503);
    });
    // The server sends an admin no name with the 409.
    mockPut.mockRejectedValueOnce(new ApiClientError('This festival changed since you opened it.', 409, 'FESTIVAL_CHANGED'));
    renderWithQueryClient(<AdminFestivals />, createTestQueryClient());
    fireEvent.change(await screen.findByLabelText('Location'), { target: { value: 'There' } });
    serve(NEWER);
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    const reload = await screen.findByRole('button', { name: 'Reload' });
    expect(reload.closest('[role="alert"]')).toHaveTextContent(
      `Someone saved this festival. Your changes are still in the form. ${MANAGE_EDIT_COPY.staleHint}`,
    );
    expect(screen.getByRole('button', { name: 'Show their version' })).toBeInTheDocument();
    expect(screen.getByLabelText('Location')).toHaveValue('There');
    fireEvent.click(reload);
    const restore = await screen.findByRole('button', { name: 'Restore my edits' });
    expect(screen.getByLabelText('Location')).toHaveValue('Here');
    expect(restore.closest('[role="alert"]')).toHaveTextContent(MANAGE_EDIT_COPY.restoreHint);
    fireEvent.click(restore);
    await waitFor(() => expect(screen.getByLabelText('Location')).toHaveValue('There'));
    mockPut.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[1]![1]).toMatchObject({ name: 'Fest renamed', location: 'There', expectedUpdatedAt: NEWER.updatedAt });
  });

  describe('while the kept edits are still on offer', () => {
    const KEPT = 'festie:manage-edits::f1';
    const typeAgain = async () => {
      window.localStorage.setItem(KEPT, JSON.stringify({ savedAt: NEWER.updatedAt, form: festival({ location: 'There', name: 'Fest mine' }), base: festival() }));
      serve(festival({ updatedAt: NEWER.updatedAt }));
      render();
      await screen.findByRole('button', { name: 'Restore my edits' });
      fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'There' } });
      return window.localStorage.getItem(KEPT);
    };

    it('does not save, and brings the offer into view, until the person chooses', async () => {
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      onTestFinished(() => {
        delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      });
      const kept = await typeAgain();
      fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
      const alert = screen.getByRole('alert');
      await waitFor(() => expect(alert).toHaveFocus());
      expect(scroll.mock.contexts.at(-1)).toBe(alert);
      expect(alert).toHaveTextContent('Choose one before you save.');
      expect(mockPut).not.toHaveBeenCalled();
      expect(window.localStorage.getItem(KEPT)).toBe(kept);

      fireEvent.click(screen.getByRole('button', { name: 'Restore my edits' }));
      await waitFor(() => expect(nameInput().value).toBe('Fest mine'));
      fireEvent.click(screen.getByRole('button', { name: 'Save 2 changes' }));
      await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(1));
      expect(mockPut.mock.calls[0]![1]).toMatchObject({ name: 'Fest mine', location: 'There', expectedUpdatedAt: NEWER.updatedAt });
    });

    it('saves only what was typed since, after Discard them', async () => {
      await typeAgain();
      fireEvent.click(screen.getByRole('button', { name: 'Discard them' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
      await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(1));
      expect(mockPut.mock.calls[0]![1]).toMatchObject({ name: 'Fest', location: 'There' });
    });

    it('keeps them when Discard in the save bar drops what was typed since', async () => {
      const kept = await typeAgain();
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
      await waitFor(() => expect(screen.getByLabelText('Location')).toHaveValue('Here'));
      expect(window.localStorage.getItem(KEPT)).toBe(kept);
      fireEvent.click(screen.getByRole('button', { name: 'Restore my edits' }));
      await waitFor(() => expect(nameInput().value).toBe('Fest mine'));
    });

    it('asks again, with the new list, when a field typed since would be replaced too', async () => {
      await typeAgain();
      const location = screen.getByLabelText('Location');
      fireEvent.change(location, { target: { value: 'Typed' } });
      fireEvent.click(screen.getByRole('button', { name: 'Restore my edits' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Location: theirs "Typed", yours "There".');
      // A new value in a field that is already on the list.
      fireEvent.change(location, { target: { value: 'Typed later' } });
      fireEvent.click(screen.getByRole('button', { name: 'Replace with my edits' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Location: theirs "Typed later", yours "There".');
      expect(location).toHaveValue('Typed later');
      // A field that was not on the list.
      fireEvent.change(nameInput(), { target: { value: 'Fest typed' } });
      fireEvent.click(screen.getByRole('button', { name: 'Replace with my edits' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Name: theirs "Fest typed", yours "Fest mine".');
      expect(nameInput()).toHaveValue('Fest typed');
      // A field that the kept edits do not hold stays, so it is no reason to ask again.
      fireEvent.change(artistInput(), { target: { value: 'Kai' } });
      fireEvent.click(screen.getByRole('button', { name: 'Replace with my edits' }));
      await waitFor(() => expect(nameInput()).toHaveValue('Fest mine'));
      expect(screen.getByLabelText('Location')).toHaveValue('There');
      expect(artistInput()).toHaveValue('Kai');
      expect(window.localStorage.getItem(KEPT)).toBeNull();
    });
  });

  it('keeps what was typed while a publish, a submit or a withdraw ran, and saves it with the new version', async () => {
    render();
    const location = await screen.findByLabelText('Location');
    let release = () => {};
    mockGet.mockImplementation(async (path: string) => {
      if (path === '/manage/festivals') return [{ id: 'f1', name: 'Fest', location: 'Here', organizationId: 'org-a' }];
      await new Promise<void>((resolve) => (release = resolve));
      return saved;
    });
    serve(festival({ name: 'Fest renamed', publishRequestedAt: NEWER.updatedAt, updatedAt: NEWER.updatedAt }));
    // Typed while the request runs, and while the festival loads after it.
    fireEvent.change(location, { target: { value: 'There' } });
    fireEvent.click(screen.getByText('status changed'));
    fireEvent.change(artistInput(), { target: { value: 'Kai' } });
    await waitFor(() => {
      release();
      expect(nameInput().value).toBe('Fest renamed');
    });
    expect(screen.getByLabelText('Location')).toHaveValue('There');
    expect(artistInput()).toHaveValue('Kai');
    expect(guardOn).toBe(true);
    mockPut.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(1));
    expect(mockPut.mock.calls[0]![1]).toMatchObject({
      name: 'Fest renamed',
      location: 'There',
      expectedUpdatedAt: NEWER.updatedAt,
      days: [{ sets: [{ artists: [{ name: 'Kai' }] }] }],
    });
  });

  it('asks before Reload drops edits that this browser could not keep', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage is full');
    });
    leaveAnswer = false;
    onTestFinished(() => {
      setItem.mockRestore();
      leaveAnswer = true;
    });
    mockPut.mockRejectedValueOnce(new ApiClientError('changed', 409, 'FESTIVAL_CHANGED'));
    render();
    fireEvent.change(await screen.findByLabelText('Location'), { target: { value: 'There' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByLabelText('Location')).toHaveValue('There');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  describe('when the signal is gone after a save', () => {
    afterEach(() => onlineManager.setOnline(true));

    it('keeps the saved form with the version of the save, and takes the server copy once the signal is back', async () => {
      render();
      const location = await screen.findByLabelText('Location');
      fireEvent.change(location, { target: { value: 'There' } });
      mockPut.mockImplementationOnce(async () => {
        serve(festival({ location: 'There', updatedAt: NEWER.updatedAt }));
        onlineManager.setOnline(false);
        return { updatedAt: NEWER.updatedAt };
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
      expect(await screen.findByText('All changes saved')).toBeInTheDocument();
      expect(location).toHaveValue('There');

      fireEvent.change(artistInput(), { target: { value: 'Kai' } });
      mockPut.mockRejectedValueOnce(new ApiClientError('down', 503));
      fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
      await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
      expect(mockPut.mock.calls[1]![1]).toMatchObject({ location: 'There', expectedUpdatedAt: NEWER.updatedAt });

      serve(festival({ location: 'There', name: 'Fest by a teammate', updatedAt: '2026-10-06T00:00:00.000Z' }));
      onlineManager.setOnline(true);
      await waitFor(() => expect(nameInput().value).toBe('Fest by a teammate'));
      expect(artistInput().value).toBe('Kai');
      expect(screen.getByText('1 unsaved change')).toBeInTheDocument();
    });

    it('says that Reload waits for the signal, then offers the kept edits', async () => {
      mockPut.mockRejectedValueOnce(new ApiClientError('changed', 409, 'FESTIVAL_CHANGED'));
      render();
      fireEvent.change(await screen.findByLabelText('Location'), { target: { value: 'There' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
      const reload = await screen.findByRole('button', { name: 'Reload' });
      onlineManager.setOnline(false);
      fireEvent.click(reload);
      expect(await screen.findByText("You're offline. This festival loads once you're back online.")).toBeInTheDocument();
      onlineManager.setOnline(true);
      expect(await screen.findByRole('button', { name: 'Restore my edits' })).toBeInTheDocument();
    });

    it('never seeds Details from the festival as it was before a map save', async () => {
      search = { festival: 'f1', view: 'map' };
      const view = render();
      expect(await screen.findByRole('heading', { name: 'Fest' })).toBeInTheDocument();
      onlineManager.setOnline(false);
      serve(NEWER);
      fireEvent.click(screen.getByText('map saved'));
      search = { festival: 'f1', view: 'edit' };
      view.rerender(ui());
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByLabelText('Location')).toBeNull();
      onlineManager.setOnline(true);
      await waitFor(() => expect(nameInput().value).toBe('Fest renamed'));
    });
  });

  it('takes the values the server cleaned when the loaded version is the one this save wrote', async () => {
    render();
    const location = await screen.findByLabelText('Location');
    fireEvent.change(location, { target: { value: 'there' } });
    fireEvent.change(artistInput(), { target: { value: 'New Act' } });
    const cleaned = festival({ location: 'There', updatedAt: NEWER.updatedAt });
    cleaned.days[0]!.sets[0] = { ...cleaned.days[0]!.sets[0]!, artist: 'New Act', artists: [{ id: 'art-1', name: 'New Act', links: {} } as never] };
    mockPut.mockImplementationOnce(async () => {
      serve(cleaned);
      fireEvent.change(artistInput(), { target: { value: 'New Act Live' } });
      return { updatedAt: NEWER.updatedAt };
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    await waitFor(() => expect(location).toHaveValue('There'));
    expect(artistInput()).toHaveValue('New Act Live');
    expect(screen.getByText('1 unsaved change')).toBeInTheDocument();
  });

  it('offers a kept draft also when its time is the time of the saved version', async () => {
    const backup = { savedAt: festival().updatedAt, form: festival({ location: 'There' }), base: festival() };
    window.localStorage.setItem('festie:manage-edits::f1', JSON.stringify(backup));
    render();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore my edits' }));
    await waitFor(() => expect(screen.getByLabelText('Location')).toHaveValue('There'));
    expect(screen.getByText('1 unsaved change')).toBeInTheDocument();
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
