import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useFestivalArchivedById } from '../useFestivalArchivedById';
import { useFestivalDataStore } from '../../stores/festivalDataStore';
import { api } from '../../services/api';
import type { Festival } from '../../types/domain';

const get = vi.spyOn(api, 'get');
const live = { id: 'live', name: 'Live' } as Festival;
const past = { id: 'past', name: 'Past', archivedAt: '2026-11-01T00:00:00Z' } as Festival;

describe('useFestivalArchivedById', () => {
  beforeEach(() => {
    get.mockReset();
    useFestivalDataStore.setState({
      currentFestival: null,
      festivals: [],
      archivedFestivals: [],
      archivedLoaded: false,
      archivedLoading: false,
      archivedError: null,
    });
  });

  it.each([
    [past, true],
    [live, false],
  ])('answers for the current festival $id without a load', (festival, archived) => {
    useFestivalDataStore.setState({ currentFestival: festival });
    expect(renderHook(() => useFestivalArchivedById(festival.id)).result.current).toBe(archived);
    expect(get).not.toHaveBeenCalled();
  });

  it('answers for another active festival without a load', () => {
    useFestivalDataStore.setState({ currentFestival: past, festivals: [live] });
    expect(renderHook(() => useFestivalArchivedById('live')).result.current).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });

  it('is undefined until the past list loads, then finds the archived festival', async () => {
    useFestivalDataStore.setState({ currentFestival: live });
    get.mockResolvedValue([past]);
    const { result } = renderHook(() => useFestivalArchivedById('past'));
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('is false for an id that no list holds', async () => {
    get.mockResolvedValue([past]);
    const { result } = renderHook(() => useFestivalArchivedById('nope'));
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('is false after a failed load and does not load again', async () => {
    const loadArchivedFestivals = vi.fn(async () => {
      useFestivalDataStore.setState({ archivedError: 'down', archivedLoading: false });
      throw new Error('down');
    });
    const original = useFestivalDataStore.getState().loadArchivedFestivals;
    useFestivalDataStore.setState({ loadArchivedFestivals });
    const { result } = renderHook(() => useFestivalArchivedById('past'));
    await waitFor(() => expect(result.current).toBe(false));
    expect(loadArchivedFestivals).toHaveBeenCalledTimes(1);
    useFestivalDataStore.setState({ loadArchivedFestivals: original });
  });

  it('loads once for two mounted users', async () => {
    get.mockResolvedValue([past]);
    const { result } = renderHook(() => [useFestivalArchivedById('past'), useFestivalArchivedById('past')]);
    await waitFor(() => expect(result.current).toEqual([true, true]));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('stays undefined and loads nothing without an id', () => {
    expect(renderHook(() => useFestivalArchivedById(undefined)).result.current).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });
});
