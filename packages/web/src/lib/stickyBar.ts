/**
 * For the docked bar itself. The page keeps the bar height free below a focused control (scroll-padding in AppShell); the
 * bar's own controls sit in that strip, so without this a Tab to Save would scroll the page.
 */
export const STICKY_BAR_CONTROLS = '[&_*]:scroll-mb-[calc(-6px-var(--sticky-bar-h,0px))]';

/**
 * Ref for a bar docked at the bottom of the page. It publishes the bar height as `--sticky-bar-h`, so toasts sit above
 * the bar and a focused control scrolls clear of it. A bar that does not dock (position static) publishes 0.
 */
export function stickyBarRef(el: HTMLElement | null) {
  if (!el) return;
  const root = document.documentElement.style;
  const observer = new ResizeObserver(() => {
    root.setProperty('--sticky-bar-h', getComputedStyle(el).position === 'static' ? '0px' : `${el.offsetHeight}px`);
  });
  observer.observe(el);
  return () => {
    observer.disconnect();
    root.removeProperty('--sticky-bar-h');
  };
}
