import React from 'react';
import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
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
