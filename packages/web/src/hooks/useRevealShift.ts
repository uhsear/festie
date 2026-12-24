import { useCallback, useLayoutEffect, useRef } from 'react';
import { duration, easing } from '@festie/shared/tokens';

/**
 * Slides the content below a fold to its new place when the fold opens or closes, instead of a jump.
 *
 * Call the returned function with that content in the press itself, before the state change. A press during the slide
 * starts from the place on screen, so it reverses. Content that holds a `position: fixed` element must not be passed:
 * the transform would move that element too.
 */
export function useRevealShift(open: boolean) {
  const tops = useRef(new Map<Element, number>());
  const running = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    for (const [el, top] of tops.current) {
      // The reduced-motion block in animations.css does not reach the Web Animations API.
      if (!el.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) continue;
      const dy = top - el.getBoundingClientRect().top;
      if (dy === 0) continue;
      const timing = { duration: duration.med, easing: easing.out.css };
      running.current.push(el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], timing));
    }
    tops.current.clear();
  }, [open]);

  return useCallback((content: Array<Element | null | undefined>) => {
    for (const el of content) if (el) tops.current.set(el, el.getBoundingClientRect().top);
    // After the read, so a slide that still runs counts as the start of the next one.
    running.current.forEach((slide) => slide.cancel());
    running.current = [];
  }, []);
}
