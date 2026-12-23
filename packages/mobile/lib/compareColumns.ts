/** Splits the width beside Compare's set column into whole member columns, so no column is cut at either end of the scroll. */
export function fitCompareColumns(available: number, minCell: number, count: number): { cellW: number; visible: number } {
  const visible = Math.max(1, Math.min(Math.floor(available / minCell), count));
  return { cellW: available / visible, visible };
}

/** From this width Compare has two panes: the top cards side by side and, when every member still fits, a wider set column. */
export const TWO_PANE_W = 600;

/** The wide set column must never push a member column off screen. */
export function isWideCompare(width: number, available: number, count: number, minCell: number, wideHeaderW: number): boolean {
  return width >= TWO_PANE_W && available - count * minCell >= wideHeaderW;
}

/** Keeps the measured height of each row taller than the minimum. Returns `prev` itself when nothing changes, so the grid does not re-render. */
export function nextRowHeights(
  prev: Record<string, number>,
  setId: string,
  height: number,
  minHeight: number,
): Record<string, number> {
  // Android rounds a minimum-height row to whole pixels, so less than 1 dp over is not a taller row.
  const tall = height - minHeight >= 1 ? height : undefined;
  if (prev[setId] === tall) return prev;
  const next = { ...prev };
  if (tall === undefined) delete next[setId];
  else next[setId] = tall;
  return next;
}
