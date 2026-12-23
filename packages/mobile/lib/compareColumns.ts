/** From this window width the Timeline and the Grid show as many whole stage columns as fit. */
export const MULTI_COLUMN_W = 600;
/** The narrowest stage column that keeps an artist name readable at normal text size. */
const STAGE_COLUMN_MIN_W = 140;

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
