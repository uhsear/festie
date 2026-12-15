import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSocketDownCue, SOCKET_DOWN_CUE_MS } from './useSocketDownCue';

describe('useSocketDownCue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays false for a short drop, then turns true after the debounce', () => {
    const { result } = renderHook(() => useSocketDownCue(true));
    act(() => void vi.advanceTimersByTime(SOCKET_DOWN_CUE_MS - 1));
    expect(result.current).toBe(false);
    act(() => void vi.advanceTimersByTime(2));
    expect(result.current).toBe(true);
  });

  it('clears at once when the socket is no longer expected to be down', () => {
    const { result, rerender } = renderHook(({ e }) => useSocketDownCue(e), { initialProps: { e: true } });
    act(() => void vi.advanceTimersByTime(SOCKET_DOWN_CUE_MS + 1));
    expect(result.current).toBe(true);
    rerender({ e: false });
    expect(result.current).toBe(false);
  });
});
