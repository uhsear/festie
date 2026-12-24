import { cellLayout, cellTitleLines, microLineHeight } from './gridCellText';

describe('cellLayout', () => {
  it.each([
    // A 33 minute set at the lowest zoom is 44 pt tall.
    [44, 1, true, true],
    [44, 1.118, true, true],
    [44, 1.4, true, false],
    [46, 1, false, true],
    [50, 1.4, true, false],
    [58, 1.4, true, true],
    [59, 1.4, false, true],
  ])('a %i pt cell at text scale %f: compact %s, time %s', (height, scale, compact, showTime) => {
    expect(cellLayout(height, scale)).toEqual({ compact, showTime });
    // A compact cell holds one name line, with its time or alone.
    if (compact) expect(cellTitleLines(height, scale, showTime)).toBe(1);
  });
});

describe('cellTitleLines', () => {
  it('gives a tall cell at large text the three lines "Ninth Floor Collective" needs', () => {
    expect(cellTitleLines(142, 1.3, true)).toBe(3);
  });
  it('keeps two lines in a mid cell at normal text', () => {
    expect(cellTitleLines(60, 1, true)).toBe(2);
  });
  it('counts the cell border so the last line is never clipped', () => {
    expect(cellTitleLines(59, 1, true)).toBe(2);
    expect(cellTitleLines(58, 1, true)).toBe(1);
  });
  it('never drops below one line and never exceeds three', () => {
    expect(cellTitleLines(44, 1.4, false)).toBe(1);
    expect(cellTitleLines(600, 1, true)).toBe(3);
  });
});

describe('microLineHeight', () => {
  it('scales with the font scale', () => {
    expect(microLineHeight(1.3)).toBeCloseTo(16.9);
  });
});
