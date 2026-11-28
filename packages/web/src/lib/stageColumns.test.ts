import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { stageColumnCounts, stageRowSpans } from './stageColumns';

describe('stageColumnCounts', () => {
  it('makes 4 stages a 2x2 block at lg and one row at xl, never 3+1', () => {
    expect(stageColumnCounts(4)).toEqual({ md: 2, lg: 2, xl: 4 });
  });

  it('gives one column per stage while they fit', () => {
    expect(stageColumnCounts(1)).toEqual({ md: 1, lg: 1, xl: 1 });
    expect(stageColumnCounts(2)).toEqual({ md: 2, lg: 2, xl: 2 });
    expect(stageColumnCounts(3)).toEqual({ md: 2, lg: 3, xl: 3 });
  });

  it('balances 5 and 6 stages at xl and caps wide lineups at 4 columns', () => {
    expect(stageColumnCounts(5).xl).toBe(3);
    expect(stageColumnCounts(6).xl).toBe(3);
    expect(stageColumnCounts(8).xl).toBe(4);
  });

  it('treats an empty list as one column', () => {
    expect(stageColumnCounts(0)).toEqual({ md: 1, lg: 1, xl: 1 });
  });
});

describe('stageRowSpans', () => {
  it('gives every section in one row of columns the heading plus the tallest section', () => {
    // 4 stages: 2 columns at md and lg (two rows of columns), 4 at xl (one row).
    expect(stageRowSpans([3, 2, 4, 1])).toEqual([
      { md: 4, lg: 4, xl: 5 },
      { md: 4, lg: 4, xl: 5 },
      { md: 5, lg: 5, xl: 5 },
      { md: 5, lg: 5, xl: 5 },
    ]);
  });

  it('counts only its own row of columns: 3 stages are 2+1 at md and one row at lg', () => {
    expect(stageRowSpans([1, 1, 9])).toEqual([
      { md: 2, lg: 10, xl: 10 },
      { md: 2, lg: 10, xl: 10 },
      { md: 10, lg: 10, xl: 10 },
    ]);
  });
});

describe('legacy .card-grid column rules', () => {
  it('stay out of pages.css: a bare .card-grid rule outranks the lg and xl utilities and re-flowed 1024px to three columns', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/pages.css'), 'utf8');
    expect(css).not.toMatch(/\.card-grid\s*\{[^}]*grid-template-columns/);
  });
});
