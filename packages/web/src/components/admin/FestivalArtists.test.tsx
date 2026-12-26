import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const toastError = vi.fn();
const listFestivalArtists = vi.fn();
const searchArtists = vi.fn();
const listDuplicateArtists = vi.fn();
const updateArtist = vi.fn();
const verifyArtist = vi.fn();
const findSpotifyCandidates = vi.fn();
const refreshSpotifyDetails = vi.fn();
const refreshStaleSpotifyDetails = vi.fn();
const getArtistUse = vi.fn();
const mergeArtists = vi.fn();
/** What the router asks before it leaves the page. */
let routerAsks = () => false;

vi.mock('@tanstack/react-router', () => ({
  useBlocker: (opts: { shouldBlockFn: () => boolean }) => {
    routerAsks = opts.shouldBlockFn;
    return { status: 'idle' };
  },
}));
vi.mock('@festie/shared/services', async (orig) => ({
  ...(await orig<typeof import('@festie/shared/services')>()),
  listFestivalArtists: (...a: unknown[]) => listFestivalArtists(...a),
  searchArtists: (...a: unknown[]) => searchArtists(...a),
  listDuplicateArtists: (...a: unknown[]) => listDuplicateArtists(...a),
  updateArtist: (...a: unknown[]) => updateArtist(...a),
  verifyArtist: (...a: unknown[]) => verifyArtist(...a),
  findSpotifyCandidates: (...a: unknown[]) => findSpotifyCandidates(...a),
  refreshSpotifyDetails: (...a: unknown[]) => refreshSpotifyDetails(...a),
  refreshStaleSpotifyDetails: (...a: unknown[]) => refreshStaleSpotifyDetails(...a),
  getArtistUse: (...a: unknown[]) => getArtistUse(...a),
  mergeArtists: (...a: unknown[]) => mergeArtists(...a),
}));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError }) }));
vi.mock('../../hooks/useReauthPrompt', () => ({ useReauthPrompt: () => ({ askPassword: vi.fn(), reauthDialog: null }) }));

import { ApiClientError } from '@festie/shared/services/api';
import FestivalArtists from './FestivalArtists';

const artist = (over: Record<string, unknown> = {}) => ({
  id: 'art-1',
  name: 'Avello',
  label: '',
  links: {},
  photo: null,
  genres: [],
  spotifyId: null,
  updatedAt: '2026-06-01T00:00:00.000Z',
  alsoOn: 0,
  sameName: false,
  linkCount: 0,
  ...over,
});

const rows = () => [
  artist(),
  artist({ id: 'art-2', name: 'Cyclops', links: { spotify: 'https://open.spotify.com/artist/x' }, linkCount: 1, alsoOn: 2 }),
];

async function open() {
  render(<FestivalArtists festivalId="f1" festivalName="Fest" onClose={() => {}} />);
  await screen.findByText('Avello');
}

describe('FestivalArtists', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listFestivalArtists.mockResolvedValue(rows());
    searchArtists.mockResolvedValue([]);
    listDuplicateArtists.mockResolvedValue([]);
  });

  it('lists this festival\'s artists with link platforms and where else they play', async () => {
    await open();
    expect(listFestivalArtists).toHaveBeenCalledWith('f1');
    expect(screen.getByRole('heading', { name: 'Artists: Fest' })).not.toHaveClass('sr-only');
    expect(screen.getByText('1 of 2 artists have a link.')).toBeTruthy();
    expect(screen.getAllByText('No links')).toHaveLength(2);
    expect(screen.getByText(/Spotify · Also on 2 festivals/)).toBeTruthy();
  });

  it('shows 50 artists first and the rest after Show more', async () => {
    listFestivalArtists.mockResolvedValue(Array.from({ length: 120 }, (_, i) => artist({ id: `a-${i}`, name: `Act ${i}` })));
    render(<FestivalArtists festivalId="f1" festivalName="Fest" onClose={() => {}} />);
    await screen.findByText('Act 0');
    expect(screen.queryByText('Act 50')).toBeNull();
    expect(screen.getByText(/Showing 50 of 120/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getByText('Act 99')).toBeTruthy();
    expect(screen.queryByText('Act 100')).toBeNull();
    expect(screen.getByText('Act 50').closest('li')).toHaveFocus();
  });

  it('says the festival has no artist records, without pointing at the retired backfill, and groups filters apart from actions', async () => {
    listFestivalArtists.mockResolvedValue([]);
    render(<FestivalArtists festivalId="f1" festivalName="Fest" onClose={() => {}} />);
    expect(await screen.findByText(/no artist records yet/)).toBeTruthy();
    expect(screen.queryByText(/backfill/i)).toBeNull();
    expect(screen.queryByText(/have a link/)).toBeNull();
    const filters = screen.getByRole('group', { name: 'Show' });
    expect(filters.contains(screen.getByRole('button', { name: 'On this festival' }))).toBe(true);
    expect(filters.contains(screen.getByRole('button', { name: 'Find Spotify links' }))).toBe(false);
  });

  it('without a festival opens on All artists, searches by the starting name and hides the festival-only controls', async () => {
    searchArtists.mockResolvedValue(rows());
    render(<FestivalArtists initialQuery="Avel" />);
    await screen.findByText('Avello');
    expect(searchArtists).toHaveBeenCalledWith('Avel');
    expect(listFestivalArtists).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Search artists')).toHaveValue('Avel');
    expect(screen.getByRole('heading', { name: 'Artists' })).toHaveClass('sr-only');
    expect(screen.queryByRole('button', { name: 'On this festival' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Find Spotify links' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Fill photos/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh old Spotify data' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Possible duplicates' })).toBeTruthy();
  });

  it('badges an unverified artist, filters to them and verifies one in place', async () => {
    listFestivalArtists.mockResolvedValue([artist({ verified: false }), artist({ id: 'art-2', name: 'Cyclops', verified: true })]);
    verifyArtist.mockResolvedValue(artist({ verified: true }));
    await open();
    expect(screen.getAllByText('Unverified', { selector: 'span' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Unverified' }));
    expect(screen.queryByText('Cyclops')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Unverified' }));
    fireEvent.click(screen.getByRole('button', { name: /^Avello.*, edit$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Verify Avello' }));
    await waitFor(() => expect(verifyArtist).toHaveBeenCalledWith('art-1'));
    expect(await screen.findByText('Verified')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Verify Avello' })).toBeNull();
  });

  it('expands a row in place and saves that row on its own', async () => {
    updateArtist.mockResolvedValue({ artist: artist({ links: { soundcloud: 'https://soundcloud.com/avello' }, updatedAt: '2026-06-02T00:00:00.000Z' }), festivalsUpdated: 1 });
    await open();
    expect(screen.queryByLabelText('Add link for Avello')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Avello.*, edit$/ }));
    fireEvent.change(screen.getByLabelText('Add link for Avello'), { target: { value: 'https://soundcloud.com/avello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Avello' }));
    await waitFor(() =>
      expect(updateArtist).toHaveBeenCalledWith('art-1', '2026-06-01T00:00:00.000Z', { addLink: 'https://soundcloud.com/avello' }),
    );
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(updateArtist).toHaveBeenCalledTimes(1);
  });

  it('asks "Change everywhere?" once, only for an artist on other festivals', async () => {
    updateArtist.mockResolvedValue({ artist: artist({ id: 'art-2', name: 'Cyclops', alsoOn: 2, links: {}, linkCount: 0 }), festivalsUpdated: 3 });
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Cyclops.*, edit$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Spotify link for Cyclops' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Cyclops' }));
    expect(await screen.findByText('Cyclops is also on 2 festivals, including past ones. Change it everywhere?')).toBeTruthy();
    expect(updateArtist).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Change everywhere'));
    await waitFor(() => expect(updateArtist).toHaveBeenCalledWith('art-2', '2026-06-01T00:00:00.000Z', { removeLinks: ['spotify'] }));

    // The second save of the same row does not ask again.
    updateArtist.mockResolvedValueOnce({ artist: artist({ id: 'art-2', name: 'Cyclops', alsoOn: 2 }), festivalsUpdated: 3 });
    fireEvent.change(await screen.findByLabelText('Add link for Cyclops'), { target: { value: 'https://x.com/cyclops' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Cyclops' }));
    await waitFor(() => expect(updateArtist).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/Change it everywhere/)).toBeNull();
  });

  it('a conflict keeps the row open, shows the new version and the message', async () => {
    updateArtist.mockRejectedValue(
      new ApiClientError('changed', 409, 'ARTIST_CHANGED', undefined, false, {
        artist: artist({ name: 'Avello', label: 'NL', updatedAt: '2026-06-03T00:00:00.000Z' }),
      }),
    );
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Avello.*, edit$/ }));
    fireEvent.change(screen.getByLabelText('Add link for Avello'), { target: { value: 'https://x.com/avello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Avello' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Someone changed this artist. Your edits are still here. Save again to apply them.',
    );
    expect(screen.getByLabelText('Add link for Avello')).toBeTruthy();
    expect(screen.getByText('(NL)')).toBeTruthy();
  });

  it('a conflict keeps what was typed, and the next save sends only that with the new version', async () => {
    updateArtist.mockRejectedValueOnce(
      new ApiClientError('changed', 409, 'ARTIST_CHANGED', undefined, false, {
        artist: artist({ name: 'Avello', label: 'NL', updatedAt: '2026-06-03T00:00:00.000Z' }),
      }),
    );
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Avello.*, edit$/ }));
    fireEvent.change(screen.getByLabelText('Name for Avello'), { target: { value: 'AVELLO' } });
    fireEvent.change(screen.getByLabelText('Add link for Avello'), { target: { value: 'https://x.com/avello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Avello' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Name for Avello')).toHaveValue('AVELLO');
    expect(screen.getByLabelText('Add link for Avello')).toHaveValue('https://x.com/avello');
    updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'AVELLO', label: 'NL' }), festivalsUpdated: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Save Avello' }));
    await waitFor(() =>
      expect(updateArtist).toHaveBeenLastCalledWith('art-1', '2026-06-03T00:00:00.000Z', { name: 'AVELLO', addLink: 'https://x.com/avello' }),
    );
  });

  describe('text typed in a row', () => {
    const V2 = '2026-06-02T00:00:00.000Z';
    const V3 = '2026-06-03T00:00:00.000Z';
    const name = () => screen.getByLabelText(/^Name for/);
    const link = () => screen.getByLabelText(/^Add link for/);
    const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
    const saveRow = () => fireEvent.click(screen.getByRole('button', { name: /^Save / }));
    const openRow = async () => {
      await open();
      fireEvent.click(screen.getByRole('button', { name: /^Avello.*, edit$/ }));
    };
    const reload = async (list: unknown[]) => {
      listFestivalArtists.mockResolvedValueOnce(list);
      refreshSpotifyDetails.mockResolvedValueOnce({ updated: 0, skipped: 0, unavailable: 0, results: [] });
      const loads = listFestivalArtists.mock.calls.length;
      fireEvent.click(screen.getByRole('button', { name: 'Fill photos from Spotify' }));
      await waitFor(() => expect(listFestivalArtists.mock.calls.length).toBe(loads + 1));
      await waitFor(() => expect(screen.queryByText('Loading artists…')).toBeNull());
    };

    it('stays when it lands while a save of the row runs, and the next save sends it with the new version', async () => {
      await openRow();
      type(name(), 'AVELLO');
      type(link(), 'https://x.com/avello');
      updateArtist.mockImplementationOnce(async () => {
        type(name(), 'AVELLO Live');
        return { artist: artist({ name: 'AVELLO', updatedAt: V2 }), festivalsUpdated: 1 };
      });
      saveRow();
      expect(await screen.findByText('Saved')).toBeTruthy();
      expect(name()).toHaveValue('AVELLO Live');
      expect(link()).toHaveValue('');
      updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'AVELLO Live', updatedAt: V3 }), festivalsUpdated: 1 });
      saveRow();
      await waitFor(() => expect(updateArtist).toHaveBeenLastCalledWith('art-1', V2, { name: 'AVELLO Live' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save AVELLO Live' })).toBeDisabled());
    });

    it('stays when a refresh brings a newer version, and no old value goes back', async () => {
      await openRow();
      type(link(), 'https://x.com/avello');
      await reload([artist({ name: 'Avello NL', updatedAt: V2 })]);
      expect(name()).toHaveValue('Avello NL');
      expect(link()).toHaveValue('https://x.com/avello');
      updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'Avello NL', updatedAt: V3 }), festivalsUpdated: 1 });
      saveRow();
      await waitFor(() => expect(updateArtist).toHaveBeenCalledWith('art-1', V2, { addLink: 'https://x.com/avello' }));
    });

    it('asks once, with their value, when a refresh brought another name than the typed one', async () => {
      await openRow();
      type(name(), 'AVELLO');
      await reload([artist({ name: 'Avello NL', updatedAt: V2 })]);
      type(link(), 'https://x.com/avello');
      saveRow();
      expect((await screen.findByRole('alert')).textContent).toBe('Someone changed the name to "Avello NL". Your text is still here. Save again to use yours instead.');
      expect(updateArtist).not.toHaveBeenCalled();
      expect(name()).toHaveValue('AVELLO');
      updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'AVELLO', updatedAt: V3 }), festivalsUpdated: 1 });
      saveRow();
      await waitFor(() => expect(updateArtist).toHaveBeenCalledWith('art-1', V2, { name: 'AVELLO', addLink: 'https://x.com/avello' }));
    });

    it('asks once when the server refuses the save because of the same field', async () => {
      await openRow();
      type(name(), 'AVELLO');
      updateArtist.mockRejectedValueOnce(
        new ApiClientError('changed', 409, 'ARTIST_CHANGED', undefined, false, { artist: artist({ name: 'Avello NL', updatedAt: V2 }) }),
      );
      saveRow();
      expect((await screen.findByRole('alert')).textContent).toMatch(/^Someone changed the name to "Avello NL"\./);
      updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'AVELLO', updatedAt: V3 }), festivalsUpdated: 1 });
      saveRow();
      await waitFor(() => expect(updateArtist).toHaveBeenLastCalledWith('art-1', V2, { name: 'AVELLO' }));
    });

    it('a list that was asked for before a save never puts the old version back', async () => {
      await openRow();
      updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'AVELLO', updatedAt: V2 }), festivalsUpdated: 1 });
      type(name(), 'AVELLO');
      saveRow();
      await screen.findByText('Saved');
      await reload(rows());
      expect(name()).toHaveValue('AVELLO');
      type(link(), 'https://x.com/avello');
      saveRow();
      await waitFor(() => expect(updateArtist).toHaveBeenLastCalledWith('art-1', V2, { addLink: 'https://x.com/avello' }));
    });

    it('stays when the row is verified', async () => {
      listFestivalArtists.mockResolvedValue([artist({ verified: false })]);
      verifyArtist.mockResolvedValue(artist({ verified: true, updatedAt: V2 }));
      await openRow();
      type(link(), 'https://x.com/avello');
      fireEvent.click(screen.getByRole('button', { name: 'Verify Avello' }));
      expect(await screen.findByText('Verified')).toBeTruthy();
      expect(link()).toHaveValue('https://x.com/avello');
      saveRow();
      await waitFor(() => expect(updateArtist).toHaveBeenCalledWith('art-1', V2, { addLink: 'https://x.com/avello' }));
    });

    it('a refresh that shows the save before its reply does not bring the old name back', async () => {
      await openRow();
      let answer: (value: unknown) => void = () => {};
      updateArtist.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      type(name(), 'AVELLO');
      saveRow();
      await reload([artist({ name: 'AVELLO', updatedAt: V2 })]);
      type(link(), 'https://x.com/avello');
      answer({ artist: artist({ name: 'AVELLO', updatedAt: V2 }), festivalsUpdated: 1 });
      await screen.findByText('Saved');
      expect(name()).toHaveValue('AVELLO');
      updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'AVELLO', updatedAt: V3 }), festivalsUpdated: 1 });
      saveRow();
      await waitFor(() => expect(updateArtist).toHaveBeenLastCalledWith('art-1', V2, { addLink: 'https://x.com/avello' }));
    });

    it('asks before Back and before another page drop it, also when its row is closed', async () => {
      const onClose = vi.fn();
      render(<FestivalArtists festivalId="f1" festivalName="Fest" onClose={onClose} />);
      fireEvent.click(await screen.findByRole('button', { name: /^Avello.*, edit$/ }));
      expect(routerAsks()).toBe(false);
      type(link(), 'https://x.com/avello');
      fireEvent.click(screen.getByRole('button', { name: /^Avello.*, collapse$/ }));
      expect(routerAsks()).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(await screen.findByText('Discard changes?')).toBeTruthy();
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('Back leaves at once when nothing is typed', async () => {
      const onClose = vi.fn();
      render(<FestivalArtists festivalId="f1" festivalName="Fest" onClose={onClose} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('goes with an artist that is merged away, so leaving does not ask about it', async () => {
      const other = artist({ id: 'art-7', name: 'Avello', label: 'NL' });
      searchArtists.mockResolvedValue([other]);
      // The other artist has more appearances, so it survives and the open row goes.
      getArtistUse.mockImplementation(async (id: string) => ({ festivals: [], counts: { sets: id === 'art-7' ? 2 : 1, lineupEntries: 0 } }));
      mergeArtists.mockResolvedValue({ artist: other, loserId: 'art-1', counts: { festivals: 0, sets: 1, lineupEntries: 0 } });
      await openRow();
      type(link(), 'https://x.com/avello');
      expect(routerAsks()).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Merge Avello into another artist' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Merge with Avello (NL)' }));
      listFestivalArtists.mockResolvedValue([other]);
      fireEvent.click(await screen.findByRole('button', { name: 'Merge' }));
      expect(await screen.findByText('(NL)')).toBeTruthy();
      expect(routerAsks()).toBe(false);
    });
  });

  it('shows the server message when a save is refused', async () => {
    updateArtist.mockRejectedValue(new ApiClientError('This is a Spotify track link. Open the artist page and copy that link.', 400, 'INVALID_INPUT'));
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Avello.*, edit$/ }));
    fireEvent.change(screen.getByLabelText('Add link for Avello'), { target: { value: 'https://open.spotify.com/track/1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Avello' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Spotify track link');
  });

  it('the No links filter hides artists that have a link', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'No links' }));
    expect(screen.queryByText('Cyclops')).toBeNull();
  });

  it('Find missing links is gone, and Find Spotify links opens the picker without linking anything', async () => {
    findSpotifyCandidates.mockResolvedValue({ artists: [], notSearched: 0, searchFailed: 0 });
    await open();
    expect(screen.queryByText('Find missing links')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Find Spotify links' }));
    await waitFor(() => expect(findSpotifyCandidates).toHaveBeenCalledWith('f1', []));
    expect(await screen.findByRole('region', { name: 'Find Spotify links' })).toBeTruthy();
    expect(updateArtist).not.toHaveBeenCalled();
  });

  it('Fill photos from Spotify calls the refresh for this festival, shows the counts and reloads the list', async () => {
    refreshSpotifyDetails.mockResolvedValue({ updated: 3, skipped: 1, unavailable: 2, results: [] });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Fill photos from Spotify' }));
    await waitFor(() => expect(refreshSpotifyDetails).toHaveBeenCalledWith('f1'));
    expect((await screen.findByRole('status')).textContent).toBe('Filled 3, nothing to fill for 1, Spotify had no data for 2.');
    await waitFor(() => expect(listFestivalArtists).toHaveBeenCalledTimes(2));
  });

  it('Refresh old Spotify data calls the stale refresh, shows the counts and reloads the list', async () => {
    refreshStaleSpotifyDetails.mockResolvedValue({ checked: 5, updated: 3, unchanged: 1, unavailable: 1, failed: 0, rateLimited: false });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh old Spotify data' }));
    await waitFor(() => expect(refreshStaleSpotifyDetails).toHaveBeenCalledTimes(1));
    expect((await screen.findByRole('status')).textContent).toBe('Checked 5: updated 3, unchanged 1, Spotify lookup failed for 1.');
    await waitFor(() => expect(listFestivalArtists).toHaveBeenCalledTimes(2));
  });

  it('renames an artist through the Name field and shows a refused name on the row', async () => {
    updateArtist.mockRejectedValueOnce(new ApiClientError('Avello Two already exists. Pick that artist, or use a different note.', 409, 'ARTIST_EXISTS'));
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Avello.*, edit$/ }));
    fireEvent.change(screen.getByLabelText('Name for Avello'), { target: { value: 'Avello Two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Avello' }));
    await waitFor(() => expect(updateArtist).toHaveBeenCalledWith('art-1', '2026-06-01T00:00:00.000Z', { name: 'Avello Two' }));
    expect((await screen.findByRole('alert')).textContent).toContain('already exists');

    updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'Avello Two', updatedAt: '2026-06-02T00:00:00.000Z' }), festivalsUpdated: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Save Avello' }));
    expect(await screen.findByText('Avello Two')).toBeTruthy();
  });

  it('the All artists search keeps its input mounted and focused, waits for the typing to stop, and drops a late reply', async () => {
    let releaseFirst: (rows: unknown[]) => void = () => {};
    searchArtists.mockImplementationOnce(() => new Promise((resolve) => (releaseFirst = resolve)));
    searchArtists.mockResolvedValue([artist({ id: 'art-9', name: 'Newest Match' })]);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'All artists' }));
    const input = await screen.findByLabelText('Search artists');
    await userEvent.type(input, 'ne');
    expect(screen.getByLabelText('Search artists')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect((input as HTMLInputElement).value).toBe('ne');
    expect(await screen.findByText('Newest Match')).toBeTruthy();
    expect(searchArtists).toHaveBeenCalledWith('ne');
    expect(searchArtists).not.toHaveBeenCalledWith('n');

    releaseFirst([artist({ id: 'art-8', name: 'Stale Match' })]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText('Stale Match')).toBeNull();
    expect(screen.getByText('Newest Match')).toBeTruthy();
  });

  it('Possible duplicates loads the duplicate pairs from any festival', async () => {
    listDuplicateArtists.mockResolvedValue([artist({ id: 'art-5', name: 'Twin Act', label: 'UK', sameName: true }), artist({ id: 'art-6', name: 'Twin Act', label: 'US', sameName: true })]);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Possible duplicates' }));
    expect(await screen.findByText('(UK)')).toBeTruthy();
    expect(screen.getByText('(US)')).toBeTruthy();
    expect(listDuplicateArtists).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Cyclops')).toBeNull();
  });

  it('Merge into on a possible duplicate offers the listed partner without a search match', async () => {
    listDuplicateArtists.mockResolvedValue([
      artist({ id: 'art-5', name: 'Quartz Harbour', duplicateOf: ['art-6'] }),
      artist({ id: 'art-6', name: 'Quartz Harbor', duplicateOf: ['art-5'] }),
    ]);
    searchArtists.mockResolvedValue([]);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Possible duplicates' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Quartz Harbour.*, edit$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge Quartz Harbour into another artist' }));
    expect(await screen.findByRole('button', { name: 'Merge with Quartz Harbor' })).toBeTruthy();
  });

  it('Merge into opens the merge panel on that row and searches by the artist name', async () => {
    searchArtists.mockResolvedValue([artist({ id: 'art-7', name: 'Avello', label: 'NL' })]);
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Avello.*, edit$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge Avello into another artist' }));
    expect(await screen.findByRole('group', { name: 'Merge Avello' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Merge with Avello (NL)' })).toBeTruthy();
    expect(searchArtists).toHaveBeenCalledWith('Avello');
  });
});
