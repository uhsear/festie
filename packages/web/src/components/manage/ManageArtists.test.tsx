import React from 'react';
import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ManageOrganization } from '@festie/shared/services/organizer';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import { ApiClientError } from '@festie/shared/services/api';
import ManageArtists from './ManageArtists';

const toast = vi.fn();
const toastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();
vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  api: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a), patch: (...a: unknown[]) => mockPatch(...a) },
}));

const org = (over: Partial<ManageOrganization> = {}): ManageOrganization => ({ id: 'org-a', name: 'Venue A', role: 'editor', status: 'active', verified: false, ...over });
const artist = { id: 'a1', name: 'Avello', label: '', links: { spotify: 'https://open.spotify.com/artist/x' }, photo: null, genres: [], spotifyId: null, updatedAt: '2026-12-01T00:00:00.000Z', alsoOn: 0, sameName: false, linkCount: 1 };

const render = (o: ManageOrganization) =>
  renderWithQueryClient(<ManageArtists organization={o} />, createTestQueryClient({ queries: { gcTime: 0, retry: false } }));

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockImplementation(async (path: string) =>
    path.startsWith('/manage/artists/suggestions')
      ? { suggestions: [{ id: 's1', artistId: 'a1', artistName: 'Avello', status: 'rejected', changes: { addLink: 'https://x.example' }, note: 'Wrong page', createdAt: '2026-12-01T12:00:00.000Z', decidedAt: '2026-12-02T00:00:00.000Z' }] }
      : { artists: [artist] },
  );
});

describe('ManageArtists', () => {
  it('lists artists and the status and note of each suggestion', async () => {
    render(org());
    expect(await screen.findByRole('heading', { name: 'Changes you sent to Festie' })).toBeInTheDocument();
    expect(await screen.findByText('Declined')).toBeInTheDocument();
    expect(screen.getByText(/\(sent Dec 1\)/)).toBeInTheDocument();
    expect(screen.getByText('Festie says: Wrong page')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Edit Avello' })).toBeEnabled();
  });

  it('sends an edit with the loaded updatedAt and shows the suggestion message', async () => {
    mockPatch.mockResolvedValue({ status: 'suggested', suggestionId: 's2', message: 'Sent for review.' });
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockPatch).toHaveBeenCalledWith('/manage/artists/a1', {
        expectedUpdatedAt: artist.updatedAt,
        changes: { addLink: 'https://x.example' },
        organizationId: 'org-a',
      }),
    );
    expect(toast).toHaveBeenCalledWith('Sent for review.', 'success');
  });

  it('closes the edit form after a stale-update conflict so a retry reopens it from the refreshed row', async () => {
    mockPatch.mockRejectedValue(Object.assign(new Error('conflict'), { code: 'ARTIST_CHANGED', status: 409 }));
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByLabelText('Add a link')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Edit Avello' })).toHaveFocus();
  });

  it('keeps the draft open after another save failure and focuses the name on open', async () => {
    mockPatch.mockRejectedValue(new Error('offline'));
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    expect(within(screen.getByRole('form', { name: /^Edit/ })).getByLabelText(/^Name/)).toHaveFocus();
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByLabelText('Add a link')).toHaveValue('https://x.example');
  });

  it('shows loading text while the search is pending', async () => {
    mockGet.mockImplementation(() => new Promise(() => {}));
    render(org());
    expect(await screen.findByText('Searching…')).toBeInTheDocument();
    expect(screen.getByText('Loading your suggestions…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Search/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('creates an artist for the organization', async () => {
    mockPost.mockResolvedValue({ artist: { ...artist, id: 'a2', name: 'New One' } });
    render(org({ role: 'owner' }));
    await userEvent.type(within(screen.getByRole('form', { name: 'Create an artist' })).getByLabelText(/^Name/), 'New One');
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/manage/artists', { name: 'New One', organizationId: 'org-a' }));
  });

  it('spins only the button whose action runs and blocks the other two until it ends', async () => {
    let finishSave!: (value: unknown) => void;
    let finishCreate!: (value: unknown) => void;
    let finishMatch!: (value: unknown) => void;
    // Once each: clearAllMocks keeps implementations, so a plain mockReturnValue would leak into the next test.
    mockPatch.mockReturnValueOnce(new Promise((resolve) => { finishSave = resolve; }));
    mockPost
      .mockReturnValueOnce(new Promise((resolve) => { finishMatch = resolve; }))
      .mockReturnValueOnce(new Promise((resolve) => { finishCreate = resolve; }));
    render(org());
    await userEvent.type(await screen.findByLabelText('Artist names, one per line'), 'Fresh');
    await userEvent.type(within(screen.getByRole('form', { name: 'Create an artist' })).getByLabelText(/^Name/), 'New One');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    const button = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}(, loading)?$`) });
    const expectOnlyRunning = (running: string) => {
      for (const name of ['Save', 'Match', 'Create']) {
        if (name === running) {
          expect(button(name)).toHaveAttribute('aria-busy', 'true');
          expect(button(name)).toBeEnabled(); // a native disabled would drop keyboard focus
        } else {
          expect(button(name)).not.toHaveAttribute('aria-busy');
          expect(button(name)).toBeDisabled();
        }
      }
    };

    await userEvent.click(button('Match'));
    expectOnlyRunning('Match');
    finishMatch({ results: [] });
    await waitFor(() => expect(button('Create')).toBeEnabled());

    await userEvent.click(button('Create'));
    expectOnlyRunning('Create');
    finishCreate({ artist: { ...artist, id: 'a2', name: 'New One' } });
    await waitFor(() => expect(button('Save')).toBeEnabled());

    await userEvent.type(within(screen.getByRole('form', { name: 'Create an artist' })).getByLabelText(/^Name/), 'Next');
    await userEvent.click(button('Save'));
    expectOnlyRunning('Save');
    await userEvent.type(within(screen.getByRole('form', { name: 'Create an artist' })).getByLabelText(/^Name/), '{enter}');
    expect(mockPost).toHaveBeenCalledTimes(2); // the match and one create: Enter sends nothing while the save runs
    finishSave({ status: 'saved', festivalsUpdated: 1 });
    await waitFor(() => expect(button('Create')).toBeEnabled());
  });

  it.each([
    ['a viewer', org({ role: 'viewer' }), /Only an owner or editor/],
    ['a suspended organization', org({ status: 'suspended' }), /access is paused/],
  ])('keeps %s read only with the reason shown', async (_n, o, reason) => {
    render(o);
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Edit Avello' })).toBeDisabled();
    expect(within(screen.getByRole('form', { name: 'Create an artist' })).getByLabelText(/^Name/)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  it('asks before discarding a changed edit form, and closes an untouched one at once', async () => {
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Add a link')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Avello' }));
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard changes?')).toBeInTheDocument();    expect(screen.getByLabelText('Add a link')).toHaveValue('https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByLabelText('Add a link')).not.toBeInTheDocument());
  });

  it('sends nothing when Cancel is pressed on a changed edit', async () => {
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard changes?')).toBeInTheDocument();
    expect(mockPatch).not.toHaveBeenCalled();
  });

  it('keeps the draft on the fresh row after a stale-update conflict that carries the current artist', async () => {
    mockPatch.mockRejectedValue(new ApiClientError('conflict', 409, 'ARTIST_CHANGED', null, false, { artist: { ...artist, updatedAt: '2026-12-05T00:00:00.000Z' } }));
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('Someone changed this artist'), 'warning'));
    expect(screen.getByLabelText('Add a link')).toHaveValue('https://x.example');
    mockPatch.mockResolvedValue({ status: 'saved', festivalsUpdated: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockPatch).toHaveBeenLastCalledWith('/manage/artists/a1', expect.objectContaining({ expectedUpdatedAt: '2026-12-05T00:00:00.000Z' })));
  });

  it('edits the same artist again with the version of the last save when the list cannot refresh without signal', async () => {
    onTestFinished(() => onlineManager.setOnline(true));
    const savedAt = '2026-12-05T00:00:00.000Z';
    mockPatch.mockImplementation(async () => {
      onlineManager.setOnline(false);
      return { status: 'saved', artist: { ...artist, label: 'NL', updatedAt: savedAt }, festivalsUpdated: 1 };
    });
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    await userEvent.type(screen.getByLabelText('Note that tells same-name artists apart'), 'NL');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello (NL)' }));
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(2));
    expect(mockPatch.mock.calls[1]![1]).toMatchObject({ expectedUpdatedAt: savedAt, changes: { addLink: 'https://x.example' } });
  });

  it('leaves a field the other person changed out of the retry when this draft never touched it', async () => {
    mockPatch.mockRejectedValue(new ApiClientError('conflict', 409, 'ARTIST_CHANGED', null, false, { artist: { ...artist, label: 'NL', updatedAt: '2026-12-05T00:00:00.000Z' } }));
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    const name = within(screen.getByRole('form', { name: /^Edit/ })).getByLabelText(/^Name/);
    await userEvent.clear(name);
    await userEvent.type(name, 'AVELLO');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByLabelText('Note that tells same-name artists apart')).toHaveValue('NL'));
    expect(name).toHaveValue('AVELLO');
    mockPatch.mockResolvedValue({ status: 'saved', festivalsUpdated: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockPatch).toHaveBeenLastCalledWith('/manage/artists/a1', {
        expectedUpdatedAt: '2026-12-05T00:00:00.000Z',
        changes: { name: 'AVELLO' },
        organizationId: 'org-a',
      }),
    );
  });

  describe('text typed while a save runs', () => {
    const V2 = '2026-12-05T00:00:00.000Z';
    const V3 = '2026-12-06T00:00:00.000Z';
    const editForm = () => within(screen.getByRole('form', { name: /^Edit/ }));
    const name = () => editForm().getByLabelText(/^Name/);
    const note = () => editForm().getByLabelText('Note that tells same-name artists apart');
    const link = () => editForm().getByLabelText('Add a link');
    const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
    const save = () => userEvent.click(screen.getByRole('button', { name: /^Save/ }));
    const openRow = async () => {
      render(org());
      await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    };
    const changedByOther = (over: Record<string, unknown>) =>
      new ApiClientError('conflict', 409, 'ARTIST_CHANGED', null, false, { artist: { ...artist, ...over, updatedAt: V2 } });

    it('stays, and the next save sends only that with the new version', async () => {
      await openRow();
      type(name(), 'AVELLO');
      type(link(), 'https://x.example');
      mockPatch.mockImplementationOnce(async () => {
        type(name(), 'AVELLO Live');
        type(note(), 'NL');
        note().focus();
        return { status: 'saved', artist: { ...artist, name: 'AVELLO', updatedAt: V2 }, festivalsUpdated: 1 };
      });
      await save();
      await waitFor(() => expect(toast).toHaveBeenCalledWith('Saved. 1 festival updated. What you typed after that is still here. Save again to send it.', 'success'));
      expect(name()).toHaveValue('AVELLO Live');
      expect(note()).toHaveValue('NL');
      expect(note()).toHaveFocus();
      expect(link()).toHaveValue('');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-busy'));
      mockPatch.mockResolvedValueOnce({ status: 'saved', artist: { ...artist, name: 'AVELLO Live', label: 'NL', updatedAt: V3 }, festivalsUpdated: 1 });
      await save();
      await waitFor(() => expect(mockPatch).toHaveBeenLastCalledWith('/manage/artists/a1', { expectedUpdatedAt: V2, changes: { name: 'AVELLO Live', label: 'NL' }, organizationId: 'org-a' }));
      await waitFor(() => expect(screen.queryByRole('form', { name: /^Edit/ })).not.toBeInTheDocument());
    });

    it('stays when the save became a suggestion, and the text that was sent does not go twice', async () => {
      await openRow();
      type(link(), 'https://x.example');
      mockPatch.mockImplementationOnce(async () => {
        type(note(), 'NL');
        return { status: 'suggested', suggestionId: 's2', message: 'Sent for review.' };
      });
      await save();
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Sent for review\. What you typed after that/), 'success'));
      expect(link()).toHaveValue('');
      expect(note()).toHaveValue('NL');
    });

    it('stays in view when the saved name no longer matches the search', async () => {
      await openRow();
      type(name(), 'Other');
      mockPatch.mockImplementationOnce(async () => {
        type(note(), 'NL');
        mockGet.mockImplementation(async (path: string) => (path.startsWith('/manage/artists/suggestions') ? { suggestions: [] } : { artists: [] }));
        return { status: 'saved', artist: { ...artist, name: 'Other', updatedAt: V2 }, festivalsUpdated: 1 };
      });
      await save();
      expect(await screen.findByText('No artist matches. Create it below.')).toBeInTheDocument();
      expect(note()).toHaveValue('NL');
    });

    it('asks once, with their value, when somebody else changed the same field', async () => {
      await openRow();
      type(link(), 'https://x.example');
      mockPatch.mockImplementationOnce(async () => {
        type(name(), 'AVELLO');
        throw changedByOther({ name: 'Avello NL' });
      });
      await save();
      await waitFor(() => expect(toast).toHaveBeenCalledWith('Someone changed the name to "Avello NL". Your text is still here. Save again to use yours instead.', 'warning'));
      expect(name()).toHaveValue('AVELLO');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-busy'));
      mockPatch.mockResolvedValueOnce({ status: 'saved', artist: { ...artist, name: 'AVELLO', updatedAt: V3 }, festivalsUpdated: 1 });
      await save();
      await waitFor(() => expect(mockPatch).toHaveBeenLastCalledWith('/manage/artists/a1', { expectedUpdatedAt: V2, changes: { name: 'AVELLO', addLink: 'https://x.example' }, organizationId: 'org-a' }));
      expect(mockPatch).toHaveBeenCalledTimes(2);
    });

    it('does not open a form again that was discarded, and leaves the form opened after it alone', async () => {
      mockGet.mockImplementation(async (path: string) =>
        path.startsWith('/manage/artists/suggestions') ? { suggestions: [] } : { artists: [artist, { ...artist, id: 'a2', name: 'Cyclops' }] },
      );
      await openRow();
      type(link(), 'https://x.example');
      let refuse: (error: unknown) => void = () => {};
      mockPatch.mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = reject)));
      await save();
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
      expect(screen.queryByRole('form', { name: /^Edit/ })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Edit Cyclops' }));
      type(note(), 'UK');
      refuse(changedByOther({ label: 'NL' }));
      await waitFor(() => expect(toastError).toHaveBeenCalled());
      expect(screen.getByRole('form', { name: 'Edit Cyclops' })).toBeInTheDocument();
      expect(name()).toHaveValue('Cyclops');
      expect(note()).toHaveValue('UK');
    });

    it('leaves the form opened after a discarded one alone when the first save succeeds', async () => {
      mockGet.mockImplementation(async (path: string) =>
        path.startsWith('/manage/artists/suggestions') ? { suggestions: [] } : { artists: [artist, { ...artist, id: 'a2', name: 'Cyclops' }] },
      );
      await openRow();
      type(name(), 'AVELLO');
      let answer: (value: unknown) => void = () => {};
      mockPatch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      await save();
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
      await userEvent.click(screen.getByRole('button', { name: 'Edit Cyclops' }));
      type(note(), 'UK');
      answer({ status: 'saved', artist: { ...artist, name: 'AVELLO', updatedAt: V2 }, festivalsUpdated: 1 });
      await waitFor(() => expect(toast).toHaveBeenCalledWith('Saved. 1 festival updated.', 'success'));
      // The buttons come back when the save has ended.
      await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Avello' })).toBeEnabled());
      expect(screen.getByRole('form', { name: 'Edit Cyclops' })).toBeInTheDocument();
      expect(name()).toHaveValue('Cyclops');
      expect(note()).toHaveValue('UK');
      // The text belongs to the second artist: its save goes there, and only with what was typed.
      mockPatch.mockResolvedValueOnce({ status: 'saved', artist: { ...artist, id: 'a2', name: 'Cyclops', label: 'UK', updatedAt: V3 }, festivalsUpdated: 0 });
      await save();
      await waitFor(() =>
        expect(mockPatch).toHaveBeenLastCalledWith('/manage/artists/a2', { expectedUpdatedAt: artist.updatedAt, changes: { label: 'UK' }, organizationId: 'org-a' }),
      );
    });

    it('closes the discard question when the save it was asked over succeeds', async () => {
      await openRow();
      type(name(), 'AVELLO');
      let answer: (value: unknown) => void = () => {};
      mockPatch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      await save();
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(await screen.findByText('Discard changes?')).toBeInTheDocument();
      answer({ status: 'saved', artist: { ...artist, name: 'AVELLO', updatedAt: V2 }, festivalsUpdated: 1 });
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Discard' })).not.toBeInTheDocument());
    });

    it('stays when it is only a link', async () => {
      await openRow();
      type(name(), 'AVELLO');
      mockPatch.mockImplementationOnce(async () => {
        type(link(), 'https://x.example');
        return { status: 'saved', artist: { ...artist, name: 'AVELLO', updatedAt: V2 }, festivalsUpdated: 1 };
      });
      await save();
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('What you typed after that is still here.'), 'success'));
      expect(link()).toHaveValue('https://x.example');
    });

    it('is safe from Edit on another artist, which is off until the answer arrives', async () => {
      mockGet.mockImplementation(async (path: string) =>
        path.startsWith('/manage/artists/suggestions') ? { suggestions: [] } : { artists: [artist, { ...artist, id: 'a2', name: 'Cyclops' }] },
      );
      await openRow();
      type(name(), 'AVELLO');
      let answer: (value: unknown) => void = () => {};
      mockPatch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      await save();
      expect(screen.getByRole('button', { name: 'Edit Cyclops' })).toBeDisabled();
      answer({ status: 'saved', artist: { ...artist, name: 'AVELLO', updatedAt: V2 }, festivalsUpdated: 1 });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Cyclops' })).toBeEnabled());
    });

    it('stays in the create form, also in a field that was sent', async () => {
      render(org());
      const createForm = within(screen.getByRole('form', { name: 'Create an artist' }));
      const field = (label: string | RegExp) => createForm.getByLabelText(label);
      type(field(/^Name/), 'New One');
      type(field(/^Note/), 'UK');
      type(field(/^Link/), 'https://x.example');
      mockPost.mockImplementationOnce(async () => {
        type(field(/^Name/), 'Next One');
        type(field(/^Link/), 'https://y.example');
        return { artist: { ...artist, id: 'a2', name: 'New One' } };
      });
      await userEvent.click(screen.getByRole('button', { name: 'Create' }));
      await waitFor(() => expect(field(/^Note/)).toHaveValue(''));
      expect(field(/^Name/)).toHaveValue('Next One');
      expect(field(/^Link/)).toHaveValue('https://y.example');
    });

    it('stays in the create form', async () => {
      render(org());
      const createName = () => within(screen.getByRole('form', { name: 'Create an artist' })).getByLabelText(/^Name/);
      const createNote = () => screen.getByLabelText('Note, only if another artist has this name');
      type(createName(), 'New One');
      mockPost.mockImplementationOnce(async () => {
        type(createNote(), 'UK');
        return { artist: { ...artist, id: 'a2', name: 'New One' } };
      });
      await userEvent.click(screen.getByRole('button', { name: 'Create' }));
      await waitFor(() => expect(createName()).toHaveValue(''));
      expect(createNote()).toHaveValue('UK');
    });
  });

  it('asks before Edit on another artist drops typed text', async () => {
    mockGet.mockImplementation(async (path: string) =>
      path.startsWith('/manage/artists/suggestions') ? { suggestions: [] } : { artists: [artist, { ...artist, id: 'a2', name: 'Cyclops' }] },
    );
    render(org());
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Avello' }));
    await userEvent.type(screen.getByLabelText('Add a link'), 'https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Edit Cyclops' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Add a link')).toHaveValue('https://x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Edit Cyclops' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(within(await screen.findByRole('form', { name: 'Edit Cyclops' })).getByLabelText(/^Name/)).toHaveFocus();
    expect(screen.getByLabelText('Add a link')).toHaveValue('');
  });

  it('shows the label on its own line so same-name artists differ', async () => {
    mockGet.mockImplementation(async (path: string) => (path.startsWith('/manage/artists/suggestions') ? { suggestions: [] } : { artists: [{ ...artist, label: 'NL' }] }));
    render(org());
    expect(await screen.findByText('NL')).toBeInTheDocument();
  });

  it('fills the create name, focuses it, and gives a pick row a search button', async () => {
    mockPost.mockResolvedValue({
      results: [
        { name: 'Fresh', outcome: 'new', candidates: [] },
        { name: 'Avello', outcome: 'pick', candidates: [artist, { ...artist, id: 'a9', label: 'NL' }] },
      ],
    });
    render(org());
    await userEvent.type(await screen.findByLabelText('Artist names, one per line'), 'Fresh{enter}Avello');
    await userEvent.click(screen.getByRole('button', { name: 'Match' }));
    expect(await screen.findByText('2 matched, 1 new')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create Fresh' }));
    const nameInput = within(screen.getByRole('form', { name: 'Create an artist' })).getByLabelText(/^Name/);
    expect(nameInput).toHaveValue('Fresh');
    expect(nameInput).toHaveFocus();
    expect(toast).toHaveBeenCalledWith('Name filled in below.', 'info');
    await userEvent.click(screen.getByRole('button', { name: 'Search Avello' }));
    expect(screen.getByLabelText('Search artists')).toHaveValue('Avello');
  });

  it('scrolls the match results into view', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    mockPost.mockResolvedValue({ results: [{ name: 'Fresh', outcome: 'new', candidates: [] }] });
    render(org());
    await userEvent.type(await screen.findByLabelText('Artist names, one per line'), 'Fresh');
    await userEvent.click(screen.getByRole('button', { name: 'Match' }));
    await screen.findByText('1 matched, 1 new');
    expect(scroll).toHaveBeenCalled();
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
});
