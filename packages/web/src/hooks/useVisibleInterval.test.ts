// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { startVisibleInterval, useVisibleInterval } from './useVisibleInterval';

const setVisibility = (state: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('startVisibleInterval', () => {
  it('ticks on the interval while visible', () => {
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 1000);
    vi.advanceTimersByTime(3000);
    expect(tick).toHaveBeenCalledTimes(3);
    stop();
  });

  it('clears its timer while hidden and ticks once on return to visible', () => {
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 1000);
    setVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(tick).not.toHaveBeenCalled();

    setVisibility('visible');
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(tick).toHaveBeenCalledTimes(3);
    stop();
  });

  it('starts no timer when mounted hidden', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const stop = startVisibleInterval(vi.fn(), 1000);
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });

  it('removes its timer and listener when stopped', () => {
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 1000);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    setVisibility('visible');
    expect(tick).not.toHaveBeenCalled();
  });
});

describe('useVisibleInterval', () => {
  it('calls the latest callback and stays off when disabled', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ cb, enabled }) => useVisibleInterval(cb, 1000, enabled), {
      initialProps: { cb: first, enabled: true },
    });
    rerender({ cb: second, enabled: true });
    act(() => void vi.advanceTimersByTime(1000));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    rerender({ cb: second, enabled: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
