// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import type { FestivalDay } from '../types';
import { refreshDayOf, useCrewFaces, useWrapUpBalance } from './useDayOf';

const flush = () => act(async () => {});

describe('useCrewFaces after the festival', () => {
  const nowMs = Date.parse('2026-06-10T12:00:00Z');
  const days = [{ id: 'd1', date: '2026-06-10' }] as FestivalDay[];
  const pastDays = [{ id: 'd1', date: '2026-06-01' }] as FestivalDay[];
  const names = (festivalDays: FestivalDay[]) => {
    const { result } = renderHook(() => useCrewFaces(nowMs, festivalDays, { coord: null, at: null }));
    return result.current.map((f) => f.name);
  };
  const peer = { crewId: 'c1', userId: 'sam', username: 'sam', lat: 1, lng: 1, serverAt: new Date(nowMs).toISOString() };

  beforeEach(() => {
    const members = ['me', 'sam', 'kai'].map((id) => ({ userId: id, username: id, name: id }));
    const crew = { id: 'c1', name: 'Crew', festivalId: 'f1', members };
    useAuthStore.setState({ user: { id: 'me' } } as never);
    useFestivalDataStore.setState({ currentFestivalId: 'f1', currentFestival: { id: 'f1' } as never, stages: [] });
    useCrewStore.setState({
      crews: [crew],
      activeCrew: crew,
      crewMembers: members,
      crewStatuses: [],
      meetingPoints: [],
      loadStatuses: vi.fn().mockResolvedValue(undefined),
      loadMeetingPoints: vi.fn().mockResolvedValue(undefined),
    } as never);
    useLiveLocationStore.setState({ peers: {}, lostContact: {}, activeSosList: [] } as never);
  });

  it('shows every crewmate during the festival', () => {
    expect(names(days)).toEqual(['kai', 'sam']);
  });

  it('shows nobody once the festival is over and nobody is live or in SOS', () => {
    expect(names(pastDays)).toEqual([]);
  });

  it('shows nobody on an archived festival whose days have not passed', () => {
    useFestivalDataStore.setState({ currentFestival: { id: 'f1', archivedAt: '2026-06-09T00:00:00Z' } as never });
    expect(names(days)).toEqual([]);
  });

  it('keeps the row while a crewmate shares a live location', () => {
    useLiveLocationStore.setState({ peers: { sam: peer } } as never);
    expect(names(pastDays)).toEqual(['sam', 'kai']);
  });

  it('keeps the row while a crewmate has an active SOS, on an archived festival too', () => {
    useFestivalDataStore.setState({ currentFestival: { id: 'f1', archivedAt: '2026-06-09T00:00:00Z' } as never });
    useLiveLocationStore.setState({
      activeSosList: [{ crewId: 'c1', userId: 'kai', username: 'kai', raisedAt: new Date(nowMs).toISOString() }],
    } as never);
    expect(names(pastDays)).toEqual(['kai', 'sam']);
  });
});

describe('useWrapUpBalance', () => {
  const loadExpenses = vi.fn();

  beforeEach(() => {
    loadExpenses.mockReset().mockResolvedValue(undefined);
    useCrewStore.setState({ expenseBalances: [{ userId: 'me', username: 'me', balance: -24 }], loadExpenses });
  });

  it('does not load expenses before the festival ends or without a crew', () => {
    renderHook(() => useWrapUpBalance('c1', false, 'me'));
    renderHook(() => useWrapUpBalance(undefined, true, 'me'));
    expect(loadExpenses).not.toHaveBeenCalled();
  });

  it('gives no balance until the crew balances load, even when the store holds an old one', async () => {
    let resolve!: () => void;
    loadExpenses.mockReturnValueOnce(new Promise<void>((r) => (resolve = r)));
    const { result } = renderHook(() => useWrapUpBalance('c1', true, 'me'));
    expect(loadExpenses).toHaveBeenCalledWith('c1');
    expect(result.current).toEqual({ balance: null, balanceLoad: 'loading' });
    resolve();
    await flush();
    expect(result.current).toEqual({ balance: -24, balanceLoad: 'ready' });
  });

  it('is settled at zero when the loaded balances have no row for the user', async () => {
    useCrewStore.setState({ expenseBalances: [] });
    const { result } = renderHook(() => useWrapUpBalance('c1', true, 'me'));
    await flush();
    expect(result.current).toEqual({ balance: 0, balanceLoad: 'ready' });
  });

  it('reports a failed load and gives no balance', async () => {
    loadExpenses.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useWrapUpBalance('c1', true, 'me'));
    await flush();
    expect(result.current).toEqual({ balance: null, balanceLoad: 'failed' });
  });

  it('goes back to loading on a crew switch and ignores a late result of the previous crew', async () => {
    const { result, rerender } = renderHook(({ crewId }) => useWrapUpBalance(crewId, true, 'me'), {
      initialProps: { crewId: 'c1' },
    });
    await flush();
    expect(result.current.balanceLoad).toBe('ready');

    let resolveSecond!: () => void;
    loadExpenses.mockReturnValueOnce(new Promise<void>((r) => (resolveSecond = r)));
    rerender({ crewId: 'c2' });
    expect(result.current).toEqual({ balance: null, balanceLoad: 'loading' });

    rerender({ crewId: 'c3' });
    await flush();
    expect(result.current.balanceLoad).toBe('ready');
    resolveSecond();
    await flush();
    expect(result.current).toEqual({ balance: -24, balanceLoad: 'ready' });
  });
});

describe('refreshDayOf', () => {
  const selectFestival = vi.fn();
  const loadStatuses = vi.fn();
  const loadMeetingPoints = vi.fn();
  const retryCrews = vi.fn();

  beforeEach(() => {
    for (const fn of [selectFestival, loadStatuses, loadMeetingPoints]) fn.mockReset().mockResolvedValue(undefined);
    retryCrews.mockReset();
    useFestivalDataStore.setState({ selectFestival });
    useCrewStore.setState({ loadStatuses, loadMeetingPoints });
  });

  it('reloads the festival first, then the crew statuses and meeting points', async () => {
    let resolve!: () => void;
    selectFestival.mockReturnValueOnce(new Promise<void>((r) => (resolve = r)));
    const done = refreshDayOf('f1', 'c1', 'ready', retryCrews);
    expect(selectFestival).toHaveBeenCalledWith('f1');
    expect(loadStatuses).not.toHaveBeenCalled();
    resolve();
    await done;
    expect(loadStatuses).toHaveBeenCalledWith('c1');
    expect(loadMeetingPoints).toHaveBeenCalledWith('c1');
    expect(retryCrews).not.toHaveBeenCalled();
  });

  it('never rejects, and still reloads the crew when the festival load fails', async () => {
    for (const fn of [selectFestival, loadStatuses, loadMeetingPoints]) fn.mockRejectedValue(new Error('offline'));
    await expect(refreshDayOf('f1', 'c1', 'ready', retryCrews)).resolves.toBeUndefined();
    expect(loadStatuses).toHaveBeenCalledWith('c1');
    expect(loadMeetingPoints).toHaveBeenCalledWith('c1');
  });

  it('retries the crew list only when it failed to load', async () => {
    await refreshDayOf('f1', undefined, 'ready', retryCrews);
    expect(retryCrews).not.toHaveBeenCalled();
    await refreshDayOf('f1', undefined, 'failed', retryCrews);
    expect(retryCrews).toHaveBeenCalledTimes(1);
    expect(loadStatuses).not.toHaveBeenCalled();
  });
});
