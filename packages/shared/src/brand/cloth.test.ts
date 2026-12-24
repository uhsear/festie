import { describe, expect, it } from 'vitest';
import { clothPath } from './cloth';

const spec = { x: 132, y: -20, pole: 60, foot: 490, drop: 180, w: 1101.6, t: 262, a: 50 };
const pointsOf = (d: string) =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);

describe('clothPath', () => {
  it('is one closed path of absolute M, L, C and Z, like the mark', () => {
    const d = clothPath(spec);
    expect(d).toMatch(/^M[^MZ]+Z$/);
    expect(d.replace(/[MLCZ\d. -]/g, '')).toBe('');
  });

  it('runs from the top of the pole to its foot, and flies the full length of the cloth', () => {
    const points = pointsOf(clothPath(spec));
    const ys = points.map(([, y]) => y);
    expect(Math.min(...ys)).toBe(spec.y);
    expect(Math.max(...ys)).toBe(spec.y + spec.foot);
    // The hoist leans 0.13 per unit of height, so the free end sits a little left of pole + length.
    const right = Math.max(...points.map(([x]) => x));
    expect(right).toBeCloseTo(spec.x + spec.pole - spec.drop * 0.13 + spec.w, 0);
  });

  it('keeps the cloth inside its drop and thickness, plus half a wave on each side', () => {
    const cloth = pointsOf(clothPath(spec)).filter(([x]) => x > spec.x + spec.pole + 20);
    const top = spec.y + spec.drop;
    for (const [, y] of cloth) {
      expect(y).toBeGreaterThanOrEqual(top - spec.a / 2);
      expect(y).toBeLessThanOrEqual(top + spec.t + spec.a / 2 + 1);
    }
  });
});
