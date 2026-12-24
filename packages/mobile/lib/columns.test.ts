import { describe, expect, it, vi } from 'vitest';
// The window hook is mocked to a plain function, so it is called here under a name without `use`.
import { chunkCells, columnsThatFit, useColumns as columnsForWindow } from './columns';

const win = vi.hoisted(() => ({ width: 0, fontScale: 1 }));
vi.mock('react-native', () => ({ useWindowDimensions: () => win }));
vi.mock('../hooks/useTokens', () => ({ MAX_FONT_SCALE: 1.4 }));

const columnsAt = (width: number, fontScale: number, min: number) => {
  Object.assign(win, { width, fontScale });
  return columnsForWindow(min);
};

describe('columnsThatFit', () => {
  it('counts whole columns with their gaps and never returns none', () => {
    expect(columnsThatFit(612, 300, 12, 1)).toBe(2);
    expect(columnsThatFit(611, 300, 12, 1)).toBe(1);
    expect(columnsThatFit(100, 300, 12, 1)).toBe(1);
  });
});

describe('useColumns', () => {
  const widths = [320, 360, 411, 599, 673, 800, 1280];

  it('gives pick cards one column below 600 dp and more on wide screens', () => {
    expect(widths.map((w) => columnsAt(w, 1, 300))).toEqual([1, 1, 1, 1, 2, 2, 4]);
    expect(widths.map((w) => columnsAt(w, 1.4, 300))).toEqual([1, 1, 1, 1, 1, 1, 2]);
  });

  it('caps the text scale at both ends', () => {
    expect(columnsAt(1280, 2, 300)).toBe(2);
    expect(columnsAt(599, 0.85, 280)).toBe(1);
  });
});

type Row = { key: string; kind: 'head' | 'set' };
const rows = (spec: string): Row[] => [...spec].map((c, i) => ({ key: `${i}`, kind: c === 'h' ? 'head' : 'set' }));
const isSet = (r: Row): r is Row & { kind: 'set' } => r.kind === 'set';
const shape = (out: ReturnType<typeof chunkCells<Row, Row & { kind: 'set' }>>) =>
  out.map((r) => ('items' in r ? r.items.map((c) => c.key).join('+') : r.key));

describe('chunkCells', () => {
  it('pairs neighbours, never across a header, and leaves an odd one alone', () => {
    const out = chunkCells(rows('hssshs'), 2, isSet);
    expect(shape(out)).toEqual(['0', '1+2', '3', '4', '5']);
    expect(out[1]!.key).toBe('1');
  });

  it('returns the input itself for one column', () => {
    const input = rows('hss');
    expect(chunkCells(input, 1, isSet)).toBe(input);
  });
});
