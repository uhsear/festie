/** Where a day's grid sits: its first minute, and the page offset that shows the top of the grid. */
export interface DayGrid {
  minMin: number;
  gridOffset: number;
}

/**
 * The page offset that shows on `to` the clock time that `y` showed on `from`, because each day's grid
 * starts at its own first set. Above the grid there is no hour to keep, so `y` stays.
 */
export function offsetAtSameHour(y: number, from: DayGrid, to: DayGrid, pxPerMin: number): number {
  if (y <= from.gridOffset) return y;
  return to.gridOffset + Math.max(0, y - from.gridOffset + (from.minMin - to.minMin) * pxPerMin);
}
