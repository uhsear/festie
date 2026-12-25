// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useExit } from './useExit';

const media = vi.hoisted(() => ({ reduced: false }));
vi.mock('./useMediaQuery', () => ({ useMediaQuery: () => media.reduced }));

const setup = () => renderHook(({ open }) => useExit(open), { initialProps: { open: true } });

describe('useExit', () => {
  afterEach(() => {
    media.reduced = false;
    vi.useRealTimers();
  });

  it('stays mounted for the exit and remounts nothing when reopened during it', () => {
    vi.useFakeTimers();
    const { result, rerender } = setup();
    rerender({ open: false });
    expect(result.current).toEqual({ mounted: true, state: 'closed' });
    act(() => vi.advanceTimersByTime(60));
    rerender({ open: true });
    act(() => vi.advanceTimersByTime(500));
    expect(result.current).toEqual({ mounted: true, state: 'open' });
    rerender({ open: false });
    act(() => vi.advanceTimersByTime(159));
    expect(result.current.mounted).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.mounted).toBe(false);
  });

  it('unmounts at once with reduced motion', () => {
    media.reduced = true;
    const { result, rerender } = setup();
    rerender({ open: false });
    expect(result.current.mounted).toBe(false);
  });
});
