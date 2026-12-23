import { describe, expect, it } from 'vitest';
import { fitStageColumns } from './compareColumns';

// The hour gutter is 48 dp, and 56 dp at large text.
const gutter = (scale: number) => (scale >= 1.3 ? 56 : 48);

describe('stage columns from 600 dp', () => {
  it.each([
    // window width, text scale, stages -> column width, whole columns
    [673, 1, 4, 144, 4],
    [800, 1, 4, 176, 4],
    [1280, 1, 4, 296, 4],
    [673, 1.4, 4, 292, 2],
    [800, 1.4, 4, 234, 3],
    [1280, 1.4, 4, 294, 4],
    [800, 1, 8, 176, 4],
    [1280, 1, 8, 144, 8],
  ])('Timeline at %i dp, text %f, %i stages', (width, scale, count, columnW, visible) => {
    const available = width - 24 - gutter(scale);
    expect(fitStageColumns(available, scale, count, 8)).toEqual({ columnW, visible });
    // Whole columns only: they and their gaps never pass the right edge.
    expect(visible * (columnW + 8) - 8).toBeLessThanOrEqual(available);
  });

  it.each([
    [673, 1, 4, 156, 4],
    [800, 1, 4, 188, 4],
    [1280, 1, 4, 308, 4],
    [673, 1.4, 4, 205, 3],
    [800, 1.4, 4, 248, 3],
    [1280, 1.4, 4, 306, 4],
    [673, 1, 8, 156, 4],
    [800, 1, 8, 150, 5],
    [1280, 1, 8, 154, 8],
  ])('Grid at %i dp, text %f, %i stages', (width, scale, count, columnW, visible) => {
    expect(fitStageColumns(width - gutter(scale), scale, count)).toEqual({ columnW, visible });
  });

  it('gives small text the normal column, and a day without stages one column', () => {
    expect(fitStageColumns(625, 0.85, 8)).toEqual(fitStageColumns(625, 1, 8));
    expect(fitStageColumns(625, 1, 0)).toEqual({ columnW: 625, visible: 1 });
  });
});
