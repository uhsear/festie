import { useState, useCallback, useEffect } from 'react';

/**
 * Detects whether a horizontally-scrollable container can scroll in each
 * direction, returning `canScrollLeft` / `canScrollRight` booleans that
 * drive CSS fade-indicator classes. Re-checks on scroll, resize, and
 * content mutation so the indicators stay in sync as the viewport or
 * child count changes.
 *
 * `ref` is a callback ref: the listeners attach when the scroller mounts,
 * even when it first renders after a skeleton.
 */
export function useScrollFade<T extends HTMLElement = HTMLDivElement>() {
  const [el, ref] = useState<T | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const check = useCallback(() => {
    if (!el) return;
    // 2 px threshold absorbs sub-pixel rounding on HiDPI screens.
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, [el]);

  useEffect(() => {
    if (!el) return;

    // Initial check (rAF so layout is settled after mount/lazy-load).
    const rafId = requestAnimationFrame(check);

    el.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);

    // Watch for changed children and labels (e.g. stage chips added after fetch, or a chip that starts to say "Downloading").
    let observer: MutationObserver | undefined;
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(check);
      observer.observe(el, { childList: true, characterData: true, subtree: true });
    }
    // A reflow of the row (wrap, folding panel) changes clientWidth without a window resize.
    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(check);
      resizeObserver.observe(el);
      // A full-width scroller keeps its size when its chips widen (late web font, new label), so watch the content too.
      if (el.firstElementChild) resizeObserver.observe(el.firstElementChild);
    }
    void document.fonts?.ready.then(check);

    return () => {
      cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
      observer?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [el, check]);

  return { ref, el, canScrollLeft, canScrollRight, check };
}
