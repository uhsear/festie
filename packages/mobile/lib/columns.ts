import { useWindowDimensions } from 'react-native';
import { spacing } from '@festie/shared/tokens';
import { MAX_FONT_SCALE } from '../hooks/useTokens';

/** How many columns of at least `min` dp (at text scale 1) fit in `width`, with `gap` between them. */
export function columnsThatFit(width: number, min: number, gap: number, scale: number): number {
  return Math.max(1, Math.floor((width + gap) / (min * scale + gap)));
}

/** Column count for a list or card that spans the window inside the usual side padding. */
export function useColumns(min: number, gap: number = spacing[3]): number {
  const { width, fontScale } = useWindowDimensions();
  // Small system text must not split a phone layout, so the scale never drops under 1.
  const scale = Math.max(1, Math.min(fontScale, MAX_FONT_SCALE));
  return columnsThatFit(width - 2 * spacing[4], min, gap, scale);
}

/** Width of each of two crew tab columns with `spacing[4]` between them, or null when only one fits. */
export function usePaneWidth(): number | null {
  const split = useColumns(300, spacing[4]) >= 2;
  const { width } = useWindowDimensions();
  return split ? (width - 3 * spacing[4]) / 2 : null;
}

/**
 * Joins runs of neighbouring cell rows into rows of up to `cols` cells. Other rows stay full width.
 * With one column it returns `rows` itself.
 */
export function chunkCells<T extends { key: string }, C extends T>(
  rows: T[],
  cols: number,
  isCell: (row: T) => row is C,
): (T | { kind: 'cells'; key: string; items: C[] })[] {
  if (cols <= 1) return rows;
  const out: (T | { kind: 'cells'; key: string; items: C[] })[] = [];
  let open: C[] | null = null;
  for (const row of rows) {
    if (!isCell(row)) {
      open = null;
      out.push(row);
    } else if (open && open.length < cols) {
      open.push(row);
    } else {
      open = [row];
      out.push({ kind: 'cells', key: row.key, items: open });
    }
  }
  return out;
}
