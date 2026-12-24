import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCrewPickAdd } from '../useCrewPickAdd';
import { useFestivalStore } from '../../stores/festivalStore';
import { api } from '../../services/api';
import { makeFestivalSet } from '../../test-fixtures/festivalSet';
import { UNDO_WINDOW_MS } from '../../utils/crewWrites';
import type { Festival, FestivalDay } from '../../types/domain';

vi.mock('../../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));

vi.mock('../../stores/resetStores', () => ({ resetAllStores: vi.fn() }));

const alpha = makeFestivalSet({ id: 'a', festivalId: 'f1', artist: 'Alpha', dayIndex: 0, startTime: '14:00', endTime: '15:00' });
const beta = makeFestivalSet({ id: 'b', festivalId: 'f1', artist: 'Beta', dayIndex: 0, startTime: '14:30', endTime: '15:30' });

const picks = () => useFestivalStore.getState().currentProfile!.picks;

function setup(failMessage?: string) {
  let lastUndo = () => {};
  const notify = {
    error: vi.fn(),
    undo: vi.fn((_message: string, onUndo: () => void, _durationMs: number) => {
      lastUndo = onUndo;
    }),
  };
  const { result } = renderHook(() => useCrewPickAdd(notify, failMessage));
  const undo = () => act(async () => { lastUndo(); await new Promise((r) => setTimeout(r, 0)); });
  return { notify, add: result.current, undo };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.put).mockResolvedValue(undefined);
  useFestivalStore.setState({
    currentFestivalId: 'f1',
    currentFestival: { id: 'f1', name: 'Fest' } as Festival,
    sets: [alpha, beta],
    days: [{ id: 'd0', festivalId: 'f1', date: '2999-06-15' } as FestivalDay],
    stages: [],
    currentProfile: { id: 'p1', userId: 'u1', festivalId: 'f1', picks: { a: 'must' }, notes: {}, updatedAt: '2026-01-01T00:00:00Z' },
  });
});

describe('useCrewPickAdd', () => {
  it('saves the pick and names the picks it clashes with, read at call time', async () => {
    const { notify, add } = setup();
    let added: boolean | undefined;
    await act(async () => { added = await add(beta, 'want-to-see'); });
    expect(added).toBe(true);
    expect(notify.undo).toHaveBeenCalledWith('Added Beta. Clashes with Alpha.', expect.any(Function), UNDO_WINDOW_MS);
    expect(picks()).toEqual({ a: 'must', b: 'want-to-see' });

    useFestivalStore.setState({ currentProfile: { ...useFestivalStore.getState().currentProfile!, picks: {} } });
    await act(async () => { await add(beta, 'must'); });
    expect(notify.undo).toHaveBeenLastCalledWith('Added Beta.', expect.any(Function), UNDO_WINDOW_MS);
  });

  it('Undo removes the pick again', async () => {
    const { notify, add, undo } = setup();
    const onUndo = vi.fn(() => expect(picks()).toHaveProperty('b'));
    const onFailed = vi.fn();
    await act(async () => { await add(beta, 'must', { onUndo, onFailed }); });
    expect(onUndo).not.toHaveBeenCalled();
    await undo();
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(picks()).toEqual({ a: 'must' });
    expect(onFailed).not.toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('reports a failed save and resolves to false', async () => {
    const err = new Error('nope');
    vi.mocked(api.put).mockRejectedValue(err);
    const { notify, add } = setup();
    const onFailed = vi.fn();
    let added: boolean | undefined;
    await act(async () => { added = await add(beta, 'must', { onFailed }); });
    expect(added).toBe(false);
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(notify.error).toHaveBeenCalledWith(err, "Couldn't add the pick. Try again.");
    expect(picks()).toEqual({ a: 'must' });
  });

  it('reports a failed undo, also when the caller has its own save message', async () => {
    const err = new Error('nope');
    const { notify, add, undo } = setup('Not saved.');
    const onFailed = vi.fn();
    await act(async () => { await add(beta, 'must', { onFailed }); });
    vi.mocked(api.put).mockRejectedValue(err);
    await undo();
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(notify.error).toHaveBeenCalledWith(err, "Couldn't undo. Try again.");
    expect(picks()).toEqual({ a: 'must', b: 'must' });

    await act(async () => { await add(beta, 'maybe'); });
    expect(notify.error).toHaveBeenLastCalledWith(err, 'Not saved.');
  });

  it('does nothing without a festival', async () => {
    useFestivalStore.setState({ currentFestival: null });
    const { notify, add } = setup();
    await expect(add(beta, 'must')).resolves.toBe(false);
    expect(notify.undo).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });
});
