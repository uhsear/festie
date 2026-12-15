import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useFestivalDataStore } from './festivalDataStore';
import { api } from '../services/api';
import { ApiClientError } from '../services/apiError';
import { noticeFestivalArchived } from '../services/festivalArchive';
import type { Festival } from '../types/domain';

vi.mock('../services/api', () => {
  const get = vi.fn();
  return { api: { get, getEnvelope: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } };
});

const fest = (over: Partial<Festival> = {}): Festival => ({
  id: 'fest-1',
  name: 'Old Fest',
  startDate: '2026-01-01',
  endDate: '2026-01-03',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...over,
});

beforeEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.put).mockReset();
  useFestivalDataStore.setState({
    archivedFestivals: [],
    archivedLoaded: false,
    archivedError: null,
    currentFestival: null,
    currentFestivalId: null,
    currentProfile: null,
  });
});

describe('archived festivals in the festival store', () => {
  it('loads the past list from /festivals/past', async () => {
    vi.mocked(api.get).mockResolvedValueOnce([fest({ archivedAt: '2026-03-01T00:00:00Z' })]);
    await useFestivalDataStore.getState().loadArchivedFestivals();
    expect(api.get).toHaveBeenCalledWith('/festivals/past');
    const state = useFestivalDataStore.getState();
    expect(state.archivedFestivals.map((f) => f.id)).toEqual(['fest-1']);
    expect(state.archivedLoaded).toBe(true);
    expect(state.archivedLoading).toBe(false);
  });

  it('flags archivedLoading while the request runs', async () => {
    let release: (v: unknown[]) => void = () => {};
    vi.mocked(api.get).mockReturnValueOnce(new Promise((r) => { release = r as typeof release; }));
    const pending = useFestivalDataStore.getState().loadArchivedFestivals();
    expect(useFestivalDataStore.getState().archivedLoading).toBe(true);
    release([]);
    await pending;
    expect(useFestivalDataStore.getState().archivedLoading).toBe(false);
  });

  it('an old server without /festivals/past reads as an empty archive', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new ApiClientError('Not found', 404, 'NOT_FOUND'));
    await useFestivalDataStore.getState().loadArchivedFestivals();
    const state = useFestivalDataStore.getState();
    expect(state.archivedFestivals).toEqual([]);
    expect(state.archivedLoaded).toBe(true);
    expect(state.archivedError).toBeNull();
  });

  it('a failed load keeps an error for the picker and rethrows', async () => {
    vi.mocked(api.get).mockRejectedValue(new ApiClientError('Bad request', 400));
    await expect(useFestivalDataStore.getState().loadArchivedFestivals()).rejects.toBeInstanceOf(ApiClientError);
    expect(useFestivalDataStore.getState().archivedError).toBeTruthy();
    expect(useFestivalDataStore.getState().archivedLoaded).toBe(false);
    expect(useFestivalDataStore.getState().archivedLoading).toBe(false);
  });

  it('a pick on the archived festival on screen fails before any request', async () => {
    useFestivalDataStore.setState({ currentFestival: fest({ archivedAt: '2026-03-01T00:00:00Z' }) });
    await expect(
      useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-a', priority: 'must' }),
    ).rejects.toMatchObject({ status: 409, code: 'FESTIVAL_ARCHIVED', message: 'This festival is archived and read-only.' });
    expect(api.put).not.toHaveBeenCalled();
  });

  it('a 409 FESTIVAL_ARCHIVED from the server flips the festival on screen to read-only', () => {
    useFestivalDataStore.setState({ currentFestival: fest() });
    noticeFestivalArchived('fest-1');
    expect(useFestivalDataStore.getState().currentFestival?.archivedAt).toBeTruthy();
  });

  it('a 409 FESTIVAL_ARCHIVED for another festival leaves the festival on screen writable', () => {
    useFestivalDataStore.setState({ currentFestival: fest() });
    noticeFestivalArchived('fest-2');
    noticeFestivalArchived();
    expect(useFestivalDataStore.getState().currentFestival?.archivedAt).toBeFalsy();
  });
});
