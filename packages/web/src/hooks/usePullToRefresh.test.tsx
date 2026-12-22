import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePullToRefresh } from './usePullToRefresh';

const success = vi.fn();
vi.mock('./useHaptics', () => ({ useHaptics: () => ({ success }) }));

function setup() {
  const onRefresh = vi.fn().mockResolvedValue(undefined);
  const { result } = renderHook(() => usePullToRefresh({ threshold: 80, onRefresh }));

  const outer = document.createElement('div');
  const inner = document.createElement('div');
  outer.appendChild(inner);

  const touch = (target: Element, x: number, y: number) =>
    ({ target, currentTarget: outer, touches: [{ clientX: x, clientY: y }] }) as unknown as React.TouchEvent;
  const start = (target: Element = inner, x = 100, y = 100) =>
    act(() => result.current.bind.onTouchStart(touch(target, x, y)));
  const move = (x: number, y: number) =>
    act(() => result.current.bind.onTouchMove(touch(inner, x, y)));
  const end = () => act(() => result.current.bind.onTouchEnd(touch(inner, 0, 0)));
  const cancel = () => act(() => result.current.bind.onTouchCancel(touch(inner, 0, 0)));

  return { result, onRefresh, outer, inner, start, move, end, cancel };
}

function scrolled(el: Element, top: number) {
  Object.defineProperty(el, 'scrollTop', { value: top, configurable: true });
}

describe('usePullToRefresh', () => {
  beforeEach(() => success.mockClear());

  it('refreshes after a normal pull past the threshold', () => {
    const { result, onRefresh, start, move, end } = setup();
    start();
    move(100, 140);
    expect(result.current.pullProgress).toBe(0.5);
    move(102, 190);
    end();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(result.current.isRefreshing).toBe(true);
    expect(success).toHaveBeenCalledTimes(1);
  });

  it('handles a rejected onRefresh and keeps the refresh feedback', () => {
    const { result, onRefresh, start, move, end } = setup();
    const rejected = Promise.reject(new Error('offline'));
    const handled = vi.spyOn(rejected, 'catch');
    onRefresh.mockReturnValue(rejected);
    start();
    move(100, 200);
    end();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(handled).toHaveBeenCalledTimes(1);
    expect(result.current.isRefreshing).toBe(true);
  });

  it('does not refresh when released below the threshold', () => {
    const { result, onRefresh, start, move, end } = setup();
    start();
    move(100, 130);
    end();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(result.current.pullProgress).toBe(0);
  });

  it('does not arm when an inner scroller on the touch path is scrolled', () => {
    const { result, onRefresh, inner, start, move, end } = setup();
    scrolled(inner, 30);
    start();
    move(100, 200);
    end();
    expect(result.current.pullProgress).toBe(0);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('does not arm when the wrapper itself is scrolled', () => {
    const { result, onRefresh, outer, start, move, end } = setup();
    scrolled(outer, 10);
    start();
    move(100, 200);
    end();
    expect(result.current.pullProgress).toBe(0);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('aborts the gesture when the first 8px of movement are horizontal', () => {
    const { result, onRefresh, start, move, end } = setup();
    start();
    move(120, 105);
    move(120, 200);
    end();
    expect(result.current.pullProgress).toBe(0);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('ignores movement under 8px so a tap-jitter does not lock an axis', () => {
    const { result, onRefresh, start, move, end } = setup();
    start();
    move(104, 102);
    expect(result.current.pullProgress).toBe(0);
    move(104, 190);
    end();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('resets on touchcancel without refreshing', () => {
    const { result, onRefresh, start, move, end, cancel } = setup();
    start();
    move(100, 140);
    expect(result.current.pullProgress).toBe(0.5);
    cancel();
    expect(result.current.pullProgress).toBe(0);
    end();
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
