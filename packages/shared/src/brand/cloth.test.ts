import { describe, expect, it } from 'vitest';
<<<<<<< origin/main
import { clothPath } from './cloth';
=======
import { clothPath, qrPosterLayout } from './cloth';
>>>>>>> land/g-one-icon-set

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
<<<<<<< origin/main
=======

describe('qrPosterLayout', () => {
  const link = 'https://festie.us/f/x';

  it('sets a smaller title from 19 characters', () => {
    expect(qrPosterLayout('n'.repeat(18), link).title).toMatchObject({ size: 98, dateSize: 60 });
    expect(qrPosterLayout('n'.repeat(19), link).title).toMatchObject({ size: 76, dateSize: 52 });
  });

  it('prints the address without its protocol, smaller from 35 characters', () => {
    expect(qrPosterLayout('n', link).address).toBe('festie.us/f/x');
    expect(qrPosterLayout('n', `https://${'a'.repeat(34)}`).addressSize).toBe(38);
    expect(qrPosterLayout('n', `http://${'a'.repeat(35)}`).addressSize).toBe(32);
  });

  it('leaves 4 modules of white around the code', () => {
    const p = qrPosterLayout('n', link);
    // 29 modules is a short festival link; longer links have smaller modules.
    const quiet = 4 * (p.code.size / 29);
    const bottom = p.code.top + p.code.size;
    expect(p.code.top - (p.heading.top + p.heading.line)).toBeGreaterThanOrEqual(quiet);
    expect(p.code.top - p.cloth.height).toBeGreaterThanOrEqual(quiet);
    expect(p.left).toBeGreaterThanOrEqual(quiet);
    expect(p.width - p.left - p.code.size).toBeGreaterThanOrEqual(quiet);
    expect(p.height - p.footer.bottom - p.footer.nameHeight - bottom).toBeGreaterThanOrEqual(quiet);
  });
});
>>>>>>> land/g-one-icon-set
