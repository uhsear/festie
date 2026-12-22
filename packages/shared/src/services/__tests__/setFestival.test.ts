import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../ratings', () => ({ locateSet: vi.fn() }));

import { locateSet } from '../ratings';
import { ensureSetFestivalLoaded } from '../setFestival';
import { useFestivalDataStore } from '../../stores/festivalDataStore';

const locate = vi.mocked(locateSet);
const select = vi.fn();

const loaded = { currentFestivalId: 'f1', currentFestival: { id: 'f1' }, days: [{ id: 'd1' }], isLoading: false };
const setStore = (over: object = {}) => useFestivalDataStore.setState({ ...loaded, ...over } as never);

beforeEach(() => {
  locate.mockReset().mockResolvedValue({ festivalId: 'f1' });
  select.mockReset().mockResolvedValue(undefined);
  setStore();
});

describe('ensureSetFestivalLoaded', () => {
  it('does not select a festival that is already loaded', async () => {
    await ensureSetFestivalLoaded('s1', select);
    expect(locate).toHaveBeenCalledWith('s1');
    expect(select).not.toHaveBeenCalled();
  });

  it.each([
    ['only the id is set', { currentFestival: null }],
    ['its days are empty', { days: [] }],
    ['it is still loading', { isLoading: true }],
    ['another festival is open', { currentFestivalId: 'f2', currentFestival: { id: 'f2' } }],
  ])('selects the festival when %s', async (_name, over) => {
    setStore(over);
    await ensureSetFestivalLoaded('s1', select);
    expect(select.mock.calls).toEqual([['f1']]);
  });

  it('judges the store after the lookup, not before it', async () => {
    setStore({ days: [], isLoading: true });
    locate.mockImplementation(async () => {
      setStore();
      return { festivalId: 'f1' };
    });
    await ensureSetFestivalLoaded('s1', select);
    expect(select).not.toHaveBeenCalled();
  });

  it('passes on a failed lookup without selecting, and a failed select', async () => {
    const gone = { status: 404 };
    locate.mockRejectedValueOnce(gone);
    await expect(ensureSetFestivalLoaded('s1', select)).rejects.toBe(gone);
    expect(select).not.toHaveBeenCalled();

    const offline = new Error('offline');
    setStore({ days: [] });
    select.mockRejectedValueOnce(offline);
    await expect(ensureSetFestivalLoaded('s1', select)).rejects.toBe(offline);
  });
});
