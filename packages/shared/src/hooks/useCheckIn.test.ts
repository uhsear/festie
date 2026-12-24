// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useCheckIn } from './useCheckIn';
import { startCheckin, finishCheckin, getCheckin } from '../services/checkin';
import { ApiClientError } from '../services/api';

vi.mock('../services/checkin', () => ({
  startCheckin: vi.fn(),
  finishCheckin: vi.fn(),
  getCheckin: vi.fn(),
}));

// In the future, so the hook does not drop it as already ended.
const timer = { dueAt: new Date(Date.now() + 30 * 60_000).toISOString(), minutes: 30 };

describe('useCheckIn', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('loads the active timer on mount', async () => {
    vi.mocked(getCheckin).mockResolvedValue(timer);
    const { result } = renderHook(() => useCheckIn('c1'));
    await waitFor(() => expect(result.current.checkin).toEqual(timer));
  });

  it('start updates checkin', async () => {
    vi.mocked(getCheckin).mockResolvedValue(null);
    vi.mocked(startCheckin).mockResolvedValue(timer);
    const { result } = renderHook(() => useCheckIn('c1'));
    await act(() => result.current.start(30));
    expect(startCheckin).toHaveBeenCalledWith('c1', { minutes: 30, position: undefined });
    expect(result.current.checkin).toEqual(timer);
    expect(result.current.busy).toBe(false);
  });

  it('a failed done keeps checkin and re-throws', async () => {
    vi.mocked(getCheckin).mockResolvedValue(timer);
    vi.mocked(finishCheckin).mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useCheckIn('c1'));
    await waitFor(() => expect(result.current.checkin).toEqual(timer));
    await act(async () => {
      await expect(result.current.done()).rejects.toThrow('offline');
    });
    expect(result.current.checkin).toEqual(timer);
  });

  it('done resolves to the server cleared flag', async () => {
    vi.mocked(getCheckin).mockResolvedValue(timer);
    vi.mocked(finishCheckin).mockResolvedValue({ cleared: false });
    const { result } = renderHook(() => useCheckIn('c1'));
    await waitFor(() => expect(result.current.checkin).toEqual(timer));
    let cleared: boolean | undefined;
    await act(async () => {
      cleared = await result.current.done();
    });
    expect(cleared).toBe(false);
    expect(result.current.checkin).toBeNull();
  });

  it('start resolves to the server timer', async () => {
    vi.mocked(getCheckin).mockResolvedValue(null);
    vi.mocked(startCheckin).mockResolvedValue(timer);
    const { result } = renderHook(() => useCheckIn('c1'));
    let res: unknown;
    await act(async () => {
      res = await result.current.start(30);
    });
    expect(res).toEqual(timer);
  });

  it('drops the timer once dueAt passes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      vi.setSystemTime(Date.parse(timer.dueAt) - 60_000);
      vi.mocked(getCheckin).mockResolvedValue(timer);
      const { result } = renderHook(() => useCheckIn('c1'));
      await act(async () => {});
      expect(result.current.checkin).toEqual(timer);
      await act(async () => {
        vi.advanceTimersByTime(59_000);
      });
      expect(result.current.checkin).toEqual(timer);
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
      expect(result.current.checkin).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores a response for an old crew', async () => {
    let resolveOld!: (v: typeof timer) => void;
    vi.mocked(getCheckin).mockImplementation((id: string) =>
      id === 'old' ? new Promise((r) => (resolveOld = r)) : Promise.resolve(null),
    );
    const { result, rerender } = renderHook(({ id }) => useCheckIn(id), { initialProps: { id: 'old' } });
    rerender({ id: 'new' });
    await act(async () => resolveOld(timer));
    expect(result.current.checkin).toBeNull();
  });

  describe('when the first read does not land', () => {
    const failed = (status: number) => new ApiClientError('read failed', status);
    const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    let warn: MockInstance<typeof console.warn>;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warn.mockRestore();
      vi.useRealTimers();
    });

    /** A read the test answers by hand. */
    function heldRead() {
      let resolve!: (v: typeof timer | null) => void;
      vi.mocked(getCheckin).mockImplementationOnce(() => new Promise((r) => (resolve = r)));
      return (v: typeof timer | null) => act(async () => resolve(v));
    }

    it('reads again after 5 s and shows the running timer', async () => {
      vi.mocked(getCheckin).mockRejectedValueOnce(failed(500)).mockResolvedValue(timer);
      const { result } = renderHook(() => useCheckIn('c1'));
      await advance(4_999);
      expect(result.current.checkin).toBeNull();
      await advance(1);
      expect(result.current.checkin).toEqual(timer);
      await advance(120_000);
      expect(getCheckin).toHaveBeenCalledTimes(2);
    });

    it('backs off to one read a minute and stops warning', async () => {
      vi.mocked(getCheckin).mockRejectedValue(failed(0));
      const { unmount } = renderHook(() => useCheckIn('c1'));
      await advance(0);
      for (const [i, ms] of [5_000, 15_000, 30_000, 60_000, 60_000, 60_000].entries()) {
        await advance(ms - 1);
        expect(getCheckin).toHaveBeenCalledTimes(i + 1);
        await advance(1);
        expect(getCheckin).toHaveBeenCalledTimes(i + 2);
      }
      expect(warn).toHaveBeenCalledTimes(1);
      unmount();
      await advance(120_000);
      expect(getCheckin).toHaveBeenCalledTimes(7);
    });

    it('stops on a 403', async () => {
      vi.mocked(getCheckin).mockRejectedValue(failed(403));
      renderHook(() => useCheckIn('c1'));
      await advance(120_000);
      expect(getCheckin).toHaveBeenCalledTimes(1);
    });

    it('stops reading the old crew after a crew change', async () => {
      vi.mocked(getCheckin).mockImplementation((id: string) =>
        id === 'old' ? Promise.reject(failed(500)) : Promise.resolve(null),
      );
      const { rerender } = renderHook(({ id }) => useCheckIn(id), { initialProps: { id: 'old' } });
      await advance(0);
      rerender({ id: 'new' });
      await advance(120_000);
      expect(vi.mocked(getCheckin).mock.calls).toEqual([['old'], ['new']]);
    });

    it('a retried read that answers late does not wipe a newer start', async () => {
      vi.mocked(getCheckin).mockRejectedValueOnce(failed(500));
      const answer = heldRead();
      vi.mocked(startCheckin).mockResolvedValue(timer);
      const { result } = renderHook(() => useCheckIn('c1'));
      await advance(5_000);
      await act(() => result.current.start(30));
      await answer(null);
      expect(result.current.checkin).toEqual(timer);
      await advance(120_000);
      expect(getCheckin).toHaveBeenCalledTimes(2);
      expect(result.current.checkin).toEqual(timer);
    });

    it('a first read that answers late does not bring back a finished timer', async () => {
      const answer = heldRead();
      vi.mocked(startCheckin).mockResolvedValue(timer);
      vi.mocked(finishCheckin).mockResolvedValue({ cleared: true });
      const { result } = renderHook(() => useCheckIn('c1'));
      await act(() => result.current.start(30));
      await act(() => result.current.done());
      await answer(timer);
      expect(result.current.checkin).toBeNull();
    });

    it('reads again when a start that outdated the read then fails', async () => {
      const answer = heldRead();
      vi.mocked(getCheckin).mockResolvedValue(timer);
      vi.mocked(startCheckin).mockRejectedValue(failed(0));
      const { result } = renderHook(() => useCheckIn('c1'));
      await act(async () => {
        await expect(result.current.start(30)).rejects.toThrow('read failed');
      });
      await answer(null);
      await advance(5_000);
      expect(result.current.checkin).toEqual(timer);
    });

    it('reads again when a done that outdated the read then fails', async () => {
      const answer = heldRead();
      vi.mocked(getCheckin).mockResolvedValue(null);
      vi.mocked(finishCheckin).mockRejectedValue(failed(0));
      const { result } = renderHook(() => useCheckIn('c1'));
      await act(async () => {
        await expect(result.current.done()).rejects.toThrow('read failed');
      });
      await answer(timer);
      await advance(5_000);
      expect(result.current.checkin).toBeNull();
    });

    it('a read that began during a start does not wipe the started timer', async () => {
      vi.mocked(getCheckin).mockRejectedValueOnce(failed(500));
      const answer = heldRead();
      let started!: (v: typeof timer) => void;
      vi.mocked(startCheckin).mockReturnValue(new Promise((r) => (started = r)));
      const { result } = renderHook(() => useCheckIn('c1'));
      act(() => void result.current.start(30));
      await advance(5_000);
      expect(getCheckin).toHaveBeenCalledTimes(2);
      await act(async () => started(timer));
      await answer(null);
      expect(result.current.checkin).toEqual(timer);
    });

    it('a read that began during a done does not bring back the finished timer', async () => {
      vi.mocked(getCheckin).mockRejectedValueOnce(failed(500));
      const answer = heldRead();
      let finished!: (v: { cleared: boolean }) => void;
      vi.mocked(finishCheckin).mockReturnValue(new Promise((r) => (finished = r)));
      const { result } = renderHook(() => useCheckIn('c1'));
      act(() => void result.current.done());
      await advance(5_000);
      expect(getCheckin).toHaveBeenCalledTimes(2);
      await act(async () => finished({ cleared: true }));
      await answer(timer);
      expect(result.current.checkin).toBeNull();
    });
  });
});
