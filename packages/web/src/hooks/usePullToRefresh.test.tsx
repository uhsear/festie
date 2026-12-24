import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { usePullToRefresh } from './usePullToRefresh';

const select = vi.fn();
vi.mock('./useHaptics', () => ({ useHaptics: () => ({ select }) }));
let reducedMotion = false;
vi.mock('./useMediaQuery', () => ({ useMediaQuery: () => reducedMotion }));

// jsdom has no Web Animations. finishAnimations() plays the running ones to their end.
type FakeAnimation = { cancel: () => void; onfinish: (() => void) | null; frames: Keyframe[] };
let animations: FakeAnimation[] = [];
const finishAnimations = () => act(() => animations.splice(0).forEach((a) => a.onfinish?.()));

function setup(load: () => Promise<unknown> = () => Promise.resolve()) {
  const onRefresh = vi.fn(load);
  const result = { current: null as unknown as ReturnType<typeof usePullToRefresh> };
  let renders = 0;
  function Harness() {
    result.current = usePullToRefresh({ threshold: 80, onRefresh });
    renders++;
    const { bind, indicatorRef, pullProgress, isRefreshing } = result.current;
    return (
      <>
        {(pullProgress > 0 || isRefreshing) && <div ref={indicatorRef} data-testid="indicator" />}
        <div {...bind} data-testid="outer">
          <div data-testid="inner" />
        </div>
      </>
    );
  }
  render(<Harness />);
  const outer = screen.getByTestId('outer');
  const inner = screen.getByTestId('inner');

  const start = (x = 100, y = 100) => fireEvent.touchStart(inner, { touches: [{ clientX: x, clientY: y }] });
  /** Returns false when the hook kept the touch from the browser. */
  const move = (x: number, y: number) => fireEvent.touchMove(inner, { touches: [{ clientX: x, clientY: y }] });
  const end = () => act(async () => void fireEvent.touchEnd(inner, { touches: [] }));
  const cancel = () => fireEvent.touchCancel(inner, { touches: [] });
  const pull = () => screen.queryByTestId('indicator')?.style.getPropertyValue('--pull');

  return { result, onRefresh, outer, inner, start, move, end, cancel, pull, renders: () => renders };
}

function scrolled(el: Element, top: number) {
  Object.defineProperty(el, 'scrollTop', { value: top, configurable: true });
}

describe('usePullToRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    select.mockClear();
    reducedMotion = false;
    animations = [];
    HTMLElement.prototype.animate = function (frames: Keyframe[]) {
      const animation: FakeAnimation = {
        frames,
        onfinish: null,
        cancel: () => void (animations = animations.filter((a) => a !== animation)),
      };
      animations.push(animation);
      return animation as unknown as Animation;
    } as typeof HTMLElement.prototype.animate;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  });

  it('refreshes after a normal pull past the threshold', async () => {
    const { result, onRefresh, outer, start, move, end, pull } = setup();
    start();
    move(100, 110);
    move(100, 150);
    expect(pull()).toBe('0.5');
    expect(outer.style.top).toBe('40px');
    move(102, 200);
    await end();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(result.current.isRefreshing).toBe(true);
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('follows the finger from the axis lock without a render per move, and resists past the threshold', () => {
    const { outer, start, move, renders } = setup();
    start();
    const before = renders();
    expect(move(100, 104)).toBe(true);
    expect(move(100, 112)).toBe(false);
    expect(outer.style.top).toBe('');
    for (let y = 113; y <= 192; y++) {
      move(100, y);
      expect(outer.style.top).toBe(`${y - 112}px`);
    }
    move(100, 292);
    expect(outer.style.top).toBe('115px');
    expect(renders() - before).toBe(1);
  });

  it('handles a rejected onRefresh and ends the refresh when it settles', async () => {
    let fail = (_: Error) => {};
    const { result, onRefresh, outer, start, move, end } = setup(() => new Promise((_, reject) => (fail = reject)));
    start();
    move(100, 110);
    move(100, 210);
    await end();
    finishAnimations();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(result.current.isRefreshing).toBe(true);
    expect(outer.style.top).toBe('56px');

    await act(async () => fail(new Error('offline')));
    expect(outer.style.top).toBe('');
    finishAnimations();
    expect(result.current.isRefreshing).toBe(false);
  });

  it('shows a fast refresh for 400ms and gives up on a hung one after 10s', async () => {
    const fast = setup();
    fast.start();
    fast.move(100, 110);
    fast.move(100, 210);
    await fast.end();
    await act(() => vi.advanceTimersByTimeAsync(399));
    expect(fast.outer.style.top).toBe('56px');
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fast.outer.style.top).toBe('');
    finishAnimations();
    expect(fast.result.current.isRefreshing).toBe(false);

    document.body.replaceChildren();
    const hung = setup(() => new Promise(() => {}));
    hung.start();
    hung.move(100, 110);
    hung.move(100, 210);
    await hung.end();
    await act(() => vi.advanceTimersByTimeAsync(9999));
    expect(hung.outer.style.top).toBe('56px');
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(hung.outer.style.top).toBe('');
  });

  it('does not refresh when released below the threshold', async () => {
    const { result, onRefresh, start, move, end } = setup();
    start();
    move(100, 110);
    move(100, 140);
    await end();
    finishAnimations();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(result.current.pullProgress).toBe(0);
  });

  it('disarms when the finger pushes back up, and ticks once per pull', async () => {
    const { onRefresh, start, move, end } = setup();
    start();
    move(100, 110);
    move(100, 200);
    move(100, 150);
    move(100, 200);
    move(100, 150);
    await end();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('continues from where the content is when a touch lands while it closes', async () => {
    const { result, outer, start, move, end } = setup();
    start();
    move(100, 110);
    move(100, 170);
    await end();
    expect(animations[0]!.frames).toEqual([{ top: '60px' }, { top: '0px' }]);
    // The animation is halfway: the computed style shows it, the inline style already holds the end.
    outer.style.top = '30px';
    start();
    expect(animations).toHaveLength(0);
    expect(outer.style.top).toBe('30px');
    move(100, 110);
    move(100, 115);
    expect(outer.style.top).toBe('35px');
    await end();
    finishAnimations();
    expect(outer.style.top).toBe('');
    expect(result.current.pullProgress).toBe(0);
  });

  it('closes after a tap that only stopped the content', async () => {
    const { result, outer, start, move, end } = setup();
    start();
    move(100, 110);
    move(100, 170);
    await end();
    outer.style.top = '30px';
    start();
    await end();
    finishAnimations();
    expect(outer.style.top).toBe('');
    expect(result.current.pullProgress).toBe(0);
  });

  it('does not refresh twice when pulled again during a refresh', async () => {
    const { onRefresh, outer, start, move, end } = setup(() => new Promise(() => {}));
    start();
    move(100, 110);
    move(100, 210);
    await end();
    finishAnimations();
    start();
    move(100, 110);
    move(100, 200);
    await end();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(outer.style.top).toBe('56px');
  });

  it('stops the spinner and only closes when the load ends under a pulling finger', async () => {
    let finish = () => {};
    const { result, onRefresh, outer, start, move, end } = setup(() => new Promise<void>((resolve) => (finish = resolve)));
    start();
    move(100, 110);
    move(100, 210);
    await end();
    finishAnimations();
    await act(() => vi.advanceTimersByTimeAsync(400));
    start();
    move(100, 110);
    move(100, 134);
    expect(outer.style.top).toBe('80px');
    await act(async () => finish());
    expect(result.current.isRefreshing).toBe(false);
    expect(outer.style.top).toBe('80px');
    move(100, 135);
    await end();
    finishAnimations();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledTimes(1);
    expect(outer.style.top).toBe('');
    expect(result.current.pullProgress).toBe(0);
  });

  it('leaves a two-finger pinch to the browser', async () => {
    const { result, onRefresh, inner, start, end } = setup();
    const pinch = (y: number) => ({ touches: [{ clientX: 100, clientY: y }, { clientX: 200, clientY: 300 }] });
    // Both fingers land together, then the second lands outside the wrapper, which sends no touchstart here.
    for (const land of [() => fireEvent.touchStart(inner, pinch(100)), () => start()]) {
      land();
      expect(fireEvent.touchMove(inner, pinch(110))).toBe(true);
      expect(fireEvent.touchMove(inner, pinch(210))).toBe(true);
      expect(result.current.pullProgress).toBe(0);
      await end();
    }
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('does not restart a pull when a second finger lands', () => {
    const { outer, inner, start, move } = setup();
    start();
    move(100, 110);
    move(100, 150);
    fireEvent.touchStart(inner, { touches: [{ clientX: 100, clientY: 150 }, { clientX: 200, clientY: 300 }] });
    move(100, 151);
    expect(outer.style.top).toBe('41px');
  });

  it('leaves a drag on a zoomed page to the browser', async () => {
    vi.stubGlobal('visualViewport', { scale: 2 });
    const { result, onRefresh, start, move, end } = setup();
    start();
    expect(move(100, 110)).toBe(true);
    expect(move(100, 210)).toBe(true);
    expect(result.current.pullProgress).toBe(0);
    await end();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('keeps the content still with reduced motion', async () => {
    reducedMotion = true;
    const { onRefresh, outer, start, move, end, pull } = setup();
    start();
    move(100, 110);
    move(100, 150);
    expect(pull()).toBe('0.5');
    move(100, 200);
    await end();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(outer.style.top).toBe('');
    expect(animations[0]!.frames).toEqual([{ top: '0px' }, { top: '0px' }]);
  });

  it('does not arm when an inner scroller on the touch path is scrolled', async () => {
    const { result, onRefresh, inner, start, move, end } = setup();
    scrolled(inner, 30);
    start();
    move(100, 110);
    move(100, 210);
    expect(result.current.pullProgress).toBe(0);
    await end();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('does not arm when the wrapper itself is scrolled', async () => {
    const { result, onRefresh, outer, start, move, end } = setup();
    scrolled(outer, 10);
    start();
    move(100, 110);
    move(100, 210);
    expect(result.current.pullProgress).toBe(0);
    await end();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('does not arm when a parent of the wrapper is scrolled', async () => {
    const { result, onRefresh, outer, start, move, end } = setup();
    scrolled(outer.parentElement!, 597);
    start();
    move(100, 110);
    move(100, 210);
    expect(result.current.pullProgress).toBe(0);
    await end();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('aborts the gesture when the first 8px of movement are horizontal', async () => {
    const { result, onRefresh, start, move, end } = setup();
    start();
    expect(move(120, 105)).toBe(true);
    expect(move(120, 200)).toBe(true);
    expect(result.current.pullProgress).toBe(0);
    await end();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('ignores movement under 8px so a tap-jitter does not lock an axis', async () => {
    const { result, onRefresh, start, move, end } = setup();
    start();
    move(104, 102);
    expect(result.current.pullProgress).toBe(0);
    move(104, 110);
    move(104, 190);
    await end();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('resets on touchcancel without refreshing', async () => {
    const { result, onRefresh, start, move, end, cancel, pull } = setup();
    start();
    move(100, 110);
    move(100, 150);
    expect(pull()).toBe('0.5');
    cancel();
    finishAnimations();
    expect(result.current.pullProgress).toBe(0);
    await end();
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
