import { describe, expect, it } from 'vitest';
import { ARROW_PATH, foldFrame } from './arrowFlag';
import { FESTIE_MARK_PATH } from './festieMark';

const nums = (d: string) => d.match(/-?\d+(\.\d+)?/g)!.map(Number);
const box = (d: string) => {
  const n = nums(d);
  const x = n.filter((_, i) => i % 2 === 0);
  const y = n.filter((_, i) => i % 2 === 1);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
};
const close = (a: number[], b: number[], tol: number) => a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThan(tol));

describe('foldFrame', () => {
  it('starts as the arrow and ends as the mark', () => {
    close(box(foldFrame(0)), box(ARROW_PATH), 2);
    close(box(foldFrame(1)), box(FESTIE_MARK_PATH), 8);
  });
  it('never jumps and never makes a point that is not a number', () => {
    let last = nums(foldFrame(0));
    for (let k = 0; k <= 1.0001; k += 0.02) {
      const now = nums(foldFrame(Math.min(1, k)));
      expect(now.length).toBe(last.length);
      now.forEach((v, i) => {
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v - last[i]!)).toBeLessThan(26);
      });
      last = now;
    }
  });
  it('stays the arrow before 0 and the flag after 1, so a spring may swing past its end', () => {
    expect(foldFrame(-0.2)).toBe(foldFrame(0));
    expect(foldFrame(1.2)).toBe(foldFrame(1));
  });
});
