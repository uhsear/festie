import { useCallback, useEffect, useRef } from 'react';

/**
 * Drives scroll-linked UI (the timeline beam) from a single scroll listener on a scrollable container.
 *
 * Sets a `--scroll-progress` custom property (0→1) so pure-CSS consumers (the
 * timeline beam height) can read it without React re-renders. It is written to
 * the element behind `varsRef` (the consumer itself) when one is attached, else to the container. A
 * custom property is inherited, so writing it on a container with a large subtree
 * re-styles every descendant on each scroll frame.
 *
 * Browsers that support CSS `animation-timeline: scroll()` (Baseline 2026) get
 * the beam fill natively via the stylesheet; this hook's `--scroll-progress`
 * update is the universal fallback, guarded behind `@supports not (...)` in CSS
 * so it never double-drives on modern engines.
 */
export function useScrollProgress<T extends HTMLElement, V extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null);
  const varsRef = useRef<V | null>(null);
  const rafRef = useRef<number | null>(null);

  const handleScroll = useCallback(() => {
    const el = ref.current;
    if (!el || rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const node = ref.current;
      if (!node) return;
      const max = node.scrollHeight - node.clientHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, node.scrollTop / max)) : 0;
      const varsTarget = varsRef.current ?? node;
      varsTarget.style.setProperty('--scroll-progress', String(progress));
      // Keep gutter-pinned children (the R11 beam) glued to the left gutter as
      // the timeline scrolls horizontally — the time labels are `sticky left-0`,
      // so the beam must track scrollLeft to stay aligned with them.
      varsTarget.style.setProperty('--scroll-left', `${node.scrollLeft}px`);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return { ref, varsRef, handleScroll };
}
