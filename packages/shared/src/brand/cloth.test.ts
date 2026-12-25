import { describe, expect, it } from 'vitest';
import { widthOf } from '../utils/posterType';
import { qrPosterLayout } from '../utils/qrPoster';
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

describe('qrPosterLayout', () => {
  const link = 'https://festie.us/f/x';
  const long = 'The Annual Moonlit Orchard Music & Arts Festival of Central Florida 2027';

  it('makes a long title smaller, on up to three lines, above the dates and the call', () => {
    const title = (name: string) => qrPosterLayout(name, link, 'Jan 23–24').texts.slice(0, -3);
    expect(title('EDC').map((t) => t.s)).toEqual([8, 3.8]);
    expect(title('Moonlit Orchard Fest 2027')).toHaveLength(3);
    const lines = title(long);
    expect(lines.slice(0, -1).map((t) => t.t).join(' ')).toBe(long);
    expect(lines).toHaveLength(4);
    for (const name of ['EDC', 'Moonlit Orchard Fest 2027', long, 'n'.repeat(200)]) {
      const texts = qrPosterLayout(name, link, 'Jan 23–24').texts;
      const call = texts.findIndex((t) => t.t === 'Scan for the lineup');
      texts.slice(0, call).forEach((t, i) => expect(texts[i + 1]!.base - texts[i + 1]!.s * 0.7).toBeGreaterThan(t.base));
      for (const t of texts) expect(widthOf(t.t, t.s, t.face), t.t).toBeLessThanOrEqual(80.6);
    }
  });

  it('prints the whole address without its protocol, smaller when it is long', () => {
    const address = (url: string) => qrPosterLayout('n', url).texts.at(-2)!;
    expect(address(link)).toMatchObject({ t: 'festie.us/f/x', s: 3.7 });
    expect(address(`http://${'a'.repeat(80)}`).t).toBe('a'.repeat(80));
    expect(address(`http://${'a'.repeat(80)}`).s).toBeLessThan(3.7);
  });

  it('makes the code at least 65 % of the width', () => {
    expect(qrPosterLayout('n', link).code.size).toBeGreaterThanOrEqual(65);
  });

  it('leaves 4 modules of white around the code, for the largest modules a festival link has', () => {
    const p = qrPosterLayout(long, link, 'Jan 23–24');
    // 25 modules is the shortest festival link; longer links have smaller modules.
    const quiet = 4 * (p.code.size / 25);
    const [left, top] = [p.code.x - quiet, p.code.y - quiet];
    const [right, bottom] = [p.code.x + p.code.size + quiet, p.code.y + p.code.size + quiet];
    expect(right).toBeLessThanOrEqual(100);
    // Cloth, pole and foot, by the points of their outlines.
    for (const { d } of p.paths) {
      const inside = pointsOf(d).filter(([x, y]) => x > left && x < right && y > top && y < bottom);
      expect(inside).toEqual([]);
    }
    // The pole is a straight bar: its right edge at the height of the white area.
    const pole = pointsOf(p.paths[1]!.d);
    const [[, y0], [x1], [x2, y2]] = [pole[0]!, pole[1]!, pole[2]!];
    expect(x1 + ((x2 - x1) * (top - y0)) / (y2 - y0)).toBeLessThanOrEqual(left);
    for (const t of p.texts) {
      if (t.base < p.code.y) expect(t.base).toBeLessThanOrEqual(top);
      else expect(t.base - 0.71 * t.s).toBeGreaterThanOrEqual(bottom);
    }
  });
});
