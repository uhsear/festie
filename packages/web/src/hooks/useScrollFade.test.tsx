import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { renderHook, act, render, screen, fireEvent } from '@testing-library/react';
import { useScrollFade } from './useScrollFade';

function mkEl(scrollLeft: number, clientWidth: number, scrollWidth: number): HTMLDivElement {
  const el = document.createElement('div');
  Object.defineProperty(el, 'scrollLeft', { configurable: true, value: scrollLeft });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth });
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scrollWidth });
  return el;
}

describe('useScrollFade', () => {
  let _rafCallback: FrameRequestCallback | null = null;

  beforeEach(() => {
    _rafCallback = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      _rafCallback = cb;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    vi.spyOn(window, 'addEventListener').mockImplementation(() => {});
    vi.spyOn(window, 'removeEventListener').mockImplementation(() => {});
  });

  it('returns a ref, scroll state booleans, and check function', () => {
    const { result } = renderHook(() => useScrollFade());
    expect(result.current.ref).toBeDefined();
    expect(typeof result.current.canScrollLeft).toBe('boolean');
    expect(typeof result.current.canScrollRight).toBe('boolean');
    expect(typeof result.current.check).toBe('function');
  });

  it('initializes with canScrollLeft=false and canScrollRight=false', () => {
    const { result } = renderHook(() => useScrollFade());
    expect(result.current.canScrollLeft).toBe(false);
    expect(result.current.canScrollRight).toBe(false);
  });

  it('detects right scroll availability when content overflows', () => {
    const { result } = renderHook(() => useScrollFade<HTMLDivElement>());

    // Simulate a DOM element with overflow
    const mockEl = mkEl(0, 200, 500);
    act(() => result.current.ref(mockEl));

    act(() => {
      result.current.check();
    });

    expect(result.current.canScrollLeft).toBe(false);
    expect(result.current.canScrollRight).toBe(true);
  });

  it('detects left scroll availability when scrolled right', () => {
    const { result } = renderHook(() => useScrollFade<HTMLDivElement>());

    const mockEl = mkEl(100, 200, 500);

    act(() => result.current.ref(mockEl));

    act(() => {
      result.current.check();
    });

    expect(result.current.canScrollLeft).toBe(true);
    expect(result.current.canScrollRight).toBe(true);
  });

  it('reports no scrolling when content fits within container', () => {
    const { result } = renderHook(() => useScrollFade<HTMLDivElement>());

    const mockEl = mkEl(0, 500, 500);

    act(() => result.current.ref(mockEl));

    act(() => {
      result.current.check();
    });

    expect(result.current.canScrollLeft).toBe(false);
    expect(result.current.canScrollRight).toBe(false);
  });

  it('uses 2px threshold to absorb sub-pixel rounding', () => {
    const { result } = renderHook(() => useScrollFade<HTMLDivElement>());

    // scrollLeft of 1 should NOT trigger canScrollLeft (below 2px threshold)
    const mockEl = mkEl(1, 200, 203);

    act(() => result.current.ref(mockEl));

    act(() => {
      result.current.check();
    });

    expect(result.current.canScrollLeft).toBe(false);
    expect(result.current.canScrollRight).toBe(false);
  });

  it('detects scroll when past the 2px threshold', () => {
    const { result } = renderHook(() => useScrollFade<HTMLDivElement>());

    const mockEl = mkEl(5, 200, 500);

    act(() => result.current.ref(mockEl));

    act(() => {
      result.current.check();
    });

    expect(result.current.canScrollLeft).toBe(true);
    expect(result.current.canScrollRight).toBe(true);
  });

  it('is safe to call check when ref is null', () => {
    const { result } = renderHook(() => useScrollFade());
    // Should not throw
    act(() => {
      result.current.check();
    });
    expect(result.current.canScrollLeft).toBe(false);
    expect(result.current.canScrollRight).toBe(false);
  });

  it('attaches to a scroller that mounts after a skeleton, so a cold load still gets the fade', () => {
    function Rail() {
      const [ready, setReady] = useState(false);
      const { ref, canScrollRight } = useScrollFade<HTMLDivElement>();
      return ready ? (
        <div ref={ref} data-testid="track" data-right={String(canScrollRight)} />
      ) : (
        <button type="button" onClick={() => setReady(true)}>load</button>
      );
    }
    const spy = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    render(<Rail />);
    fireEvent.click(screen.getByText('load'));
    const track = screen.getByTestId('track');
    expect(spy.mock.calls.some(([type], i) => type === 'scroll' && spy.mock.contexts[i] === track)).toBe(true);
    spy.mockRestore();
  });
});
