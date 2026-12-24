import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRevealShift } from './useRevealShift';

/** A block at `top`. A running slide moves its box, as in a browser. */
function setup(startOpen = false) {
  const place = { top: 200, slide: 0 };
  const cancel = vi.fn(() => {
    place.slide = 0;
  });
  const list = document.createElement('div');
  list.getBoundingClientRect = () => new DOMRect(0, place.top + place.slide, 390, 1000);
  const animate = vi.fn((_frames: Keyframe[], _timing: KeyframeAnimationOptions) => ({ cancel }) as unknown as Animation);
  list.animate = animate as unknown as Element['animate'];
  const view = renderHook(({ open }) => useRevealShift(open), { initialProps: { open: startOpen } });
  const toggle = (open: boolean, top: number) => {
    view.result.current([list, null]);
    place.top = top;
    view.rerender({ open });
  };
  const from = () => animate.mock.calls.map(([frames]) => frames[0]!.transform);
  return { place, cancel, animate, toggle, from, view };
}

afterEach(() => vi.restoreAllMocks());

describe('useRevealShift', () => {
  it('slides the content down from its old place on open and up on close, and leaves no transform behind', () => {
    const { toggle, from, animate } = setup();
    toggle(true, 500);
    toggle(false, 200);
    expect(from()).toEqual(['translateY(-300px)', 'translateY(300px)']);
    expect(animate.mock.calls[0]![0][1]).toEqual({ transform: 'none' });
    expect(animate.mock.calls[0]![1]).toEqual({ duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  });

  it('reverses from the place on screen when pressed during the slide', () => {
    const { place, cancel, toggle, from } = setup();
    toggle(true, 500);
    place.slide = -120;
    toggle(false, 200);
    expect(cancel).toHaveBeenCalledOnce();
    expect(from()[1]).toBe('translateY(180px)');
  });

  it('plays nothing when the content did not move, or when the fold changes without a press', () => {
    const { toggle, animate, view } = setup();
    toggle(true, 200);
    view.rerender({ open: false });
    expect(animate).not.toHaveBeenCalled();
  });

  it('moves the content at once under reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const { toggle, animate } = setup();
    toggle(true, 500);
    expect(animate).not.toHaveBeenCalled();
  });
});
