const DRAG_SLOP = 6;
const CLOSE_DISTANCE = 80;
/** Points per millisecond, the unit of PanResponder's `vy`. */
const CLOSE_VELOCITY = 0.5;

/** True when a move on the sheet's top band is a pull down, not a tap or a sideways swipe. */
export function isSheetDrag(dx: number, dy: number): boolean {
  return dy > DRAG_SLOP && dy > Math.abs(dx);
}

/** True when letting go of a dragged sheet closes it: far enough, or a fast flick down. */
export function releaseClosesSheet(dy: number, vy: number): boolean {
  return dy > CLOSE_DISTANCE || (dy > 0 && vy > CLOSE_VELOCITY);
}

/** Where a dragged sheet sits: under the finger below its open place, and a fifth of the pull above it. */
export function sheetDragOffset(offset: number): number {
  return offset < 0 ? offset * 0.2 : offset;
}

/** The safe-area inset under a sheet, never more than the window's own (the home indicator). */
export function sheetBottomInset(measured: number, windowInset: number | undefined): number {
  return Math.min(measured, windowInset ?? measured);
}
