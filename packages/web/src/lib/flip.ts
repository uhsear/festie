import { duration, easing } from '@festie/shared/tokens';

/** A shorter way than this is a layout nudge, not a journey, so the control pops in place. */
const MIN_TRAVEL_PX = 8;

/**
 * The pop of a pick control. With `from`, the rect of the button the finger pressed, the control also slides
 * home from there. Travel is `translate` and the pop is `scale`, so neither overwrites the other.
 */
export function popPick(el: HTMLElement | null, from?: DOMRect | null): void {
  // The reduced-motion block in animations.css does not reach the Web Animations API.
  if (!el?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // Starts from the scale on screen, so a press or a pop that is still running carries on without a jump.
  const scaleNow = getComputedStyle(el).scale;
  let x = 0;
  let y = 0;
  if (from && from.bottom > 0 && from.top < window.innerHeight) {
    const to = el.getBoundingClientRect();
    x = from.left + from.width / 2 - (to.left + to.width / 2);
    y = from.top + from.height / 2 - (to.top + to.height / 2);
  }
  const travels = Math.hypot(x, y) >= MIN_TRAVEL_PX;
  const timing = { duration: duration.med };
  if (travels) el.animate({ translate: [`${x}px ${y}px`, '0px 0px'], easing: easing.out.css }, timing);
  // A full bounce during a long slide reads as a wobble.
  el.animate({ scale: [scaleNow, travels ? '1.06' : '1.12', '1'], easing: easing.out.css }, timing);
}
