/** From this window width the Timeline and the Grid show as many whole stage columns as fit. */
export const MULTI_COLUMN_W = 600;
/** The narrowest stage column that keeps an artist name readable at normal text size. */
const STAGE_COLUMN_MIN_W = 140;

/** The narrowest Compare pick cell. It stops at 100 dp so two people still fit on a 411 dp screen at large text. */
export function compareMinCellW(scaledCellW: number): number {
  return Math.min(Math.round(scaledCellW), 100);
}

/** Splits the width beside Compare's set column into whole member columns, so no column is cut at either end of the scroll. */
export function fitCompareColumns(available: number, minCell: number, count: number): { cellW: number; visible: number } {
  const visible = Math.max(1, Math.min(Math.floor(available / minCell), count));
  return { cellW: available / visible, visible };
}

/** Splits the width beside the hour gutter into whole stage columns with `gap` between them. `textScale` is the capped font scale. */
export function fitStageColumns(available: number, textScale: number, count: number, gap = 0): { columnW: number; visible: number } {
  const { cellW, visible } = fitCompareColumns(available + gap, STAGE_COLUMN_MIN_W * Math.max(textScale, 1) + gap, count);
  return { columnW: Math.floor(cellW) - gap, visible };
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
