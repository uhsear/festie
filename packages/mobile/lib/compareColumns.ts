/** Splits the width beside Compare's set column into whole member columns, so no column is cut at either end of the scroll. */
export function fitCompareColumns(available: number, minCell: number, count: number): { cellW: number; visible: number } {
  const visible = Math.max(1, Math.min(Math.floor(available / minCell), count));
  return { cellW: available / visible, visible };
}
