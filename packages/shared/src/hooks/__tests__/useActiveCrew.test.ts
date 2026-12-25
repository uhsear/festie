import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useActiveCrew, useFestivalCrew, useMapCrew, resetCrewRevalidation } from '../useActiveCrew';
import { api } from '../../services/api';
import { useCrewStore } from '../../stores/crewStore';
import { useAuthStore } from '../../stores/authStore';
import { useFestivalDataStore } from '../../stores/festivalDataStore';
import { useFestivalUIStore } from '../../stores/festivalUIStore';
import { useUIStore } from '../../stores/uiStore';
import { RECONNECT_RETRY_MS } from '../useCrewSections';
import type { Crew } from '../../types';

vi.mock('../../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));

vi.mock('../../stores/resetStores', () => ({ resetAllStores: vi.fn() }));

const crew = (id: string, festivalId?: string) =>
  ({ id, name: id, owner: 'u1', festivalId, members: [] }) as unknown as Crew;

let selectCrew: ReturnType<typeof vi.fn>;
let loadCrews: ReturnType<typeof vi.fn>;
let selectFestival: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetCrewRevalidation();
  selectCrew = vi.fn().mockResolvedValue(undefined);
  loadCrews = vi.fn().mockResolvedValue(undefined);
  selectFestival = vi.fn().mockResolvedValue(undefined);
  useAuthStore.setState({ user: { id: 'u1' } as never });
  useCrewStore.setState({
    crews: [],
    activeCrew: null,
    crewMembers: [],
    crewLoading: false,
    error: null,
    selectCrew,
    loadCrews,
  } as never);
  useFestivalDataStore.setState({
    currentFestival: { id: 'f1', name: 'One' } as never,
    festivals: [
      { id: 'f1', name: 'One' },
      { id: 'f2', name: 'Two' },
    ] as never,
    selectFestival,
  } as never);
  useFestivalUIStore.setState({ selectedDay: 2 });
});

describe('useActiveCrew', () => {
  it('selects the default crew once when two mounts see the list in the same pass', () => {
    selectCrew.mockImplementation(() => {
      useCrewStore.setState({ crewLoading: true });
      return new Promise(() => {});
    });
    renderHook(() => [useActiveCrew(), useActiveCrew()]);
    act(() => useCrewStore.setState({ crews: [crew('c1')] }));
    expect(selectCrew).toHaveBeenCalledTimes(1);
  });

  it('reports its own failure in user words, not the store error, and flags a cached crew as stale', async () => {
    useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1'), error: 'Invalid invite code' });
    selectCrew.mockRejectedValue(Object.assign(new Error('x'), { name: 'ApiClientError', status: 0, isNetworkError: true }));
    const { result } = renderHook(() => useActiveCrew());
    await waitFor(() => expect(result.current.stale).toBe(true));
    expect(result.current.error).toBe("You're offline. Check your connection and try again.");
    expect(result.current.status).toBe('ready');
  });

  it('reloads a crew that failed offline once the connection returns, and stops after one more failure', async () => {
    vi.useFakeTimers();
    try {
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1') });
      selectCrew.mockRejectedValue(new TypeError('Failed to fetch'));
      const { result } = renderHook(() => useActiveCrew());
      await act(() => vi.advanceTimersByTimeAsync(RECONNECT_RETRY_MS * 3));
      expect(result.current.stale).toBe(true);
      expect(selectCrew).toHaveBeenCalledTimes(1);

      act(() => useUIStore.setState({ offlineMode: false }));
      await act(() => vi.advanceTimersByTimeAsync(RECONNECT_RETRY_MS * 3));
      expect(selectCrew).toHaveBeenCalledTimes(2);
      expect(result.current.stale).toBe(true);

      act(() => useUIStore.setState({ offlineMode: true }));
      selectCrew.mockResolvedValue(undefined);
      act(() => useUIStore.setState({ offlineMode: false }));
      await act(() => vi.advanceTimersByTimeAsync(RECONNECT_RETRY_MS));
      expect(result.current.stale).toBe(false);
    } finally {
      vi.useRealTimers();
      useUIStore.setState({ offlineMode: false });
    }
  });

  it('hides a raw exception message behind the generic words', async () => {
    useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1') });
    selectCrew.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useActiveCrew());
    await waitFor(() => expect(result.current.error).toBe('Something went wrong. Try again.'));
  });

  it('has no error and is not stale before anything fails', () => {
    useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1'), error: 'Invalid invite code' });
    const { result } = renderHook(() => useActiveCrew());
    expect(result.current.error).toBeNull();
    expect(result.current.stale).toBe(false);
  });

  it('selects crews[0] when none is active', async () => {
    useCrewStore.setState({ crews: [crew('c1'), crew('c2')] });
    const { result } = renderHook(() => useActiveCrew());
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c1'));
    expect(result.current.status).toBe('loading');
  });

  it('selects the crew of the selected festival instead of crews[0]', async () => {
    useCrewStore.setState({ crews: [crew('c1', 'f2'), crew('c2', 'f1')] });
    renderHook(() => useActiveCrew());
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c2'));
    expect(selectCrew).toHaveBeenCalledTimes(1);
  });

  it('falls back to crews[0] when no crew fits the selected festival', async () => {
    useCrewStore.setState({ crews: [crew('c1', 'f2'), crew('c2', 'f3')] });
    renderHook(() => useActiveCrew());
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c1'));
  });

  it('revalidates a persisted active crew once after a cold load', async () => {
    useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1') });
    const { rerender } = renderHook(() => useActiveCrew());
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c1'));
    rerender();
    expect(selectCrew).toHaveBeenCalledTimes(1);
  });

  it('does not refetch an active crew on a remount within the TTL, and does after it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1') });
      const first = renderHook(() => useActiveCrew());
      expect(selectCrew).toHaveBeenCalledTimes(1);
      first.unmount();
      vi.setSystemTime(Date.now() + 59_000);
      const second = renderHook(() => useActiveCrew());
      expect(selectCrew).toHaveBeenCalledTimes(1);
      second.unmount();
      vi.setSystemTime(Date.now() + 2_000);
      renderHook(() => useActiveCrew());
      expect(selectCrew).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tracks the TTL per crew', async () => {
    useCrewStore.setState({ crews: [crew('c1'), crew('c2')], activeCrew: crew('c1') });
    renderHook(() => useActiveCrew());
    expect(selectCrew).toHaveBeenCalledWith('c1');
    act(() => useCrewStore.setState({ activeCrew: crew('c2') }));
    expect(selectCrew).toHaveBeenCalledWith('c2');
    expect(selectCrew).toHaveBeenCalledTimes(2);
  });

  it('retries on the next mount after a failed revalidation', async () => {
    useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1') });
    selectCrew.mockRejectedValueOnce(new Error('boom'));
    const first = renderHook(() => useActiveCrew());
    await waitFor(() => expect(first.result.current.error).not.toBeNull());
    first.unmount();
    renderHook(() => useActiveCrew());
    expect(selectCrew).toHaveBeenCalledTimes(2);
  });

  it('does not refetch the crew it just auto-selected once that crew is active', async () => {
    useCrewStore.setState({ crews: [crew('c1')] });
    renderHook(() => useActiveCrew());
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c1'));
    act(() => useCrewStore.setState({ activeCrew: crew('c1') }));
    expect(selectCrew).toHaveBeenCalledTimes(1);
  });

  it('skips the revalidation when another caller of selectCrew just fetched this session, not when the copy is persisted', () => {
    useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1'), _cachedCrewId: 'c1', _cachedAt: Date.now() } as never);
    renderHook(() => useActiveCrew()).unmount();
    expect(selectCrew).not.toHaveBeenCalled();
    useCrewStore.setState({ _cachedAt: 1 } as never);
    renderHook(() => useActiveCrew());
    expect(selectCrew).toHaveBeenCalledTimes(1);
  });

  it('retry() always refetches, inside the TTL too', async () => {
    useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1') });
    const { result } = renderHook(() => useActiveCrew());
    expect(selectCrew).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    expect(selectCrew).toHaveBeenCalledTimes(2);
  });

  it('revalidates a persisted active crew once a load running at mount finishes', async () => {
    // The crew list load starts before this screen mounts, so crewLoading is true on the first run.
    useCrewStore.setState({ crews: [crew('c1')], activeCrew: crew('c1'), crewLoading: true });
    const { rerender } = renderHook(() => useActiveCrew());
    await Promise.resolve();
    expect(selectCrew).not.toHaveBeenCalled();
    act(() => useCrewStore.setState({ crewLoading: false }));
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c1'));
    rerender();
    expect(selectCrew).toHaveBeenCalledTimes(1);
  });

  it('does not override a pending select of another crew with crews[0]', async () => {
    useCrewStore.setState({ crews: [crew('c1'), crew('c2')], crewLoading: true });
    renderHook(() => useActiveCrew());
    await Promise.resolve();
    expect(selectCrew).not.toHaveBeenCalled();
  });

  it('opens the crew the user picks while the crew on screen is still refetching', async () => {
    const pending = new Map<string, (crew: Crew) => void>();
    vi.mocked(api.get).mockImplementation(((url: string) =>
      url.endsWith('/days') ? Promise.resolve({ days: [] }) : new Promise((resolve) => pending.set(url, resolve))) as never);
    useCrewStore.setState({
      crews: [crew('c1', 'f1'), crew('c2', 'f1')],
      activeCrew: crew('c1', 'f1'),
      _cachedAt: null,
      selectCrew: useCrewStore.getInitialState().selectCrew,
    });
    renderHook(() => useActiveCrew());
    expect([...pending.keys()]).toEqual(['/crews/c1']);
    act(() => void useCrewStore.getState().selectCrew('c2'));
    await act(async () => pending.get('/crews/c1')!(crew('c1', 'f1')));
    await act(async () => pending.get('/crews/c2')!(crew('c2', 'f1')));
    expect(useCrewStore.getState().activeCrew?.id).toBe('c2');
    const selects = vi.mocked(api.get).mock.calls.map(([url]) => url).filter((url) => !url.endsWith('/days'));
    expect(selects).toEqual(['/crews/c1', '/crews/c2']);
  });

  it('selects crews[0] once a load running at mount finishes with no crew open', async () => {
    useCrewStore.setState({ crews: [crew('c1'), crew('c2')], crewLoading: true });
    renderHook(() => useActiveCrew());
    expect(selectCrew).not.toHaveBeenCalled();
    act(() => useCrewStore.setState({ crewLoading: false }));
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c1'));
  });

  it('does not retry the first crew forever when its select fails', async () => {
    selectCrew.mockImplementation(async () => {
      useCrewStore.setState({ crewLoading: true });
      await new Promise((r) => setTimeout(r, 5));
      useCrewStore.setState({ crewLoading: false, activeCrew: null });
    });
    useCrewStore.setState({ crews: [crew('c1')] });
    renderHook(() => useActiveCrew());
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c1'));
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(selectCrew).toHaveBeenCalledTimes(1);
  });

  it('loads crews once when there are none', async () => {
    const { result, rerender } = renderHook(() => useActiveCrew());
    await waitFor(() => expect(loadCrews).toHaveBeenCalledTimes(1));
    rerender();
    expect(loadCrews).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('none');
  });

  it('reports error after a failed select and does not call it again; retry calls it', async () => {
    selectCrew.mockRejectedValue(new Error('boom'));
    useCrewStore.setState({ crews: [crew('c1')] });
    const { result, rerender } = renderHook(() => useActiveCrew());
    await waitFor(() => expect(result.current.status).toBe('error'));
    rerender();
    expect(selectCrew).toHaveBeenCalledTimes(1);
    expect(selectCrew).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    expect(selectCrew).toHaveBeenCalledTimes(2);
  });

  it('keeps "none" when a join or create fails with no crews', async () => {
    const { result } = renderHook(() => useActiveCrew());
    await waitFor(() => expect(loadCrews).toHaveBeenCalledTimes(1));
    act(() => useCrewStore.setState({ error: 'Invalid invite code' }));
    expect(result.current.status).toBe('none');
  });
});

describe('useMapCrew', () => {
  it('returns the active crew when it belongs to the selected festival', () => {
    useCrewStore.setState({ crews: [crew('c1', 'f1')], activeCrew: crew('c1', 'f1') });
    const { result } = renderHook(() => useMapCrew());
    expect(result.current.crew?.id).toBe('c1');
    expect(result.current.otherFestivalName).toBeNull();
  });

  it('selects the crew of the selected festival when another crew is active, and shows no layers until it is', async () => {
    useCrewStore.setState({ crews: [crew('c1', 'f2'), crew('c2', 'f1')], activeCrew: crew('c1', 'f2') });
    const { result, rerender } = renderHook(() => useMapCrew());
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c2'));
    expect(result.current.crew).toBeNull();
    rerender();
    expect(selectCrew.mock.calls.filter(([id]) => id === 'c2')).toHaveLength(1);
  });

  it('names the other festival when no crew fits the selected one', () => {
    useCrewStore.setState({ crews: [crew('c1', 'f2')], activeCrew: crew('c1', 'f2') });
    const { result } = renderHook(() => useMapCrew());
    expect(result.current.crew).toBeNull();
    expect(result.current.otherFestivalName).toBe('Two');
  });
});

describe('useFestivalCrew', () => {
  it('is ready with the crew of the selected festival', () => {
    useCrewStore.setState({ crews: [crew('c1', 'f1')], activeCrew: crew('c1', 'f1') });
    const { result } = renderHook(() => useFestivalCrew());
    expect(result.current.status).toBe('ready');
    expect(result.current.crew?.id).toBe('c1');
  });

  it('loads, never ready, while it opens the crew of the selected festival', async () => {
    useCrewStore.setState({ crews: [crew('c1', 'f2'), crew('c2', 'f1')], activeCrew: crew('c1', 'f2') });
    const { result } = renderHook(() => useFestivalCrew());
    expect(result.current.status).toBe('loading');
    expect(result.current.crew).toBeNull();
    await waitFor(() => expect(selectCrew).toHaveBeenCalledWith('c2'));
  });

  it('reports none and keeps the selected festival when only another festival has a crew', () => {
    useCrewStore.setState({ crews: [crew('c1', 'f2')], activeCrew: crew('c1', 'f2') });
    const { result } = renderHook(() => useFestivalCrew());
    expect(result.current.status).toBe('none');
    expect(result.current.crew).toBeNull();
    expect(result.current.otherFestivalName).toBe('Two');
    expect(selectFestival).not.toHaveBeenCalled();
  });
});
