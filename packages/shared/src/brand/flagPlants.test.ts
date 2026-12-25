import { describe, expect, it } from 'vitest';
import {
  CLOTH_PATH,
  FLAG_GROUND,
  FLAG_PLANTS,
  FLAG_PLANTS_ASPECT,
  FLAG_PLANTS_MS,
  FLAG_PLANTS_VIEWBOX,
  FLAG_RING_WIDTH,
  FLAG_STANDS_MS,
  POLE_PATH,
  moveAt,
} from './flagPlants';
import * as barrel from './index';
import { FESTIE_MARK_PATH } from './festieMark';

type Pt = [x: number, y: number];

/** Every closed part of a path as short straight lines. */
function outlines(path: string): Pt[][] {
  return path
    .split('Z')
    .filter(Boolean)
    .map((part) => {
      const points: Pt[] = [];
      for (const [, letter, args] of part.matchAll(/([MLC])([^MLC]*)/g)) {
        const n = args!.trim().split(/[ ,]+/).map(Number);
        if (letter !== 'C') points.push([n[0]!, n[1]!]);
        else {
          const [x, y] = points.at(-1)!;
          for (let i = 1; i <= 24; i++) {
            const [t, s] = [i / 24, 1 - i / 24];
            const at = (a: number, b: number, c: number, d: number) => s ** 3 * a + 3 * s * s * t * b + 3 * s * t * t * c + t ** 3 * d;
            points.push([at(x, n[0]!, n[2]!, n[4]!), at(y, n[1]!, n[3]!, n[5]!)]);
          }
        }
      }
      return points;
    });
}

const inside = (points: Pt[], [x, y]: Pt) => {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
};
const covered = (parts: Pt[][], p: Pt) => parts.some((part) => inside(part, p));

/** Points of a 3 unit grid that one drawing covers and the other does not. */
function difference(a: Pt[][], b: Pt[][]): Pt[] {
  const out: Pt[] = [];
  for (let x = 50.5; x < 500; x += 3) for (let y = 45.5; y < 480; y += 3) if (covered(a, [x, y]) !== covered(b, [x, y])) out.push([x, y]);
  return out;
}

const mark = outlines(FESTIE_MARK_PATH);
const pole = outlines(POLE_PATH);
const cloth = outlines(CLOTH_PATH);
const linear = (t: number) => t;
const [left, top, width, height] = FLAG_PLANTS_VIEWBOX.split(' ').map(Number) as [number, number, number, number];

describe('the flag that plants itself', () => {
  it('is the mark of the logo in a pole and two strips', () => {
    expect(pole).toHaveLength(1);
    expect(cloth).toHaveLength(2);
    // Half a unit of rounding may flip single points on the edge of the pole.
    expect(difference([...pole, ...cloth], mark).length).toBeLessThan(6);
    expect(difference(pole, mark).length).toBeGreaterThan(1000);
  });

  it('starts from nothing and ends at the still flag after 500 ms', () => {
    const values = (ms: number) => Object.fromEntries(Object.entries(FLAG_PLANTS).map(([key, move]) => [key, moveAt(move, ms, linear)]));
    expect(FLAG_PLANTS_MS).toBe(500);
    expect(values(0)).toEqual({ ring: 0.2, ground: 0.2, pole: 0, cloth: 0 });
    for (const ms of [500, 900]) expect(values(ms)).toEqual({ ring: 1.6, ground: 1, pole: 1, cloth: 1 });
    for (const move of Object.values(FLAG_PLANTS)) expect(move.at + move.ms).toBeLessThanOrEqual(500);
  });

  it('raises the pole before the tap at 260 ms, and lets the cloth pass its size a little on the way', () => {
    expect(FLAG_STANDS_MS).toBe(260);
    expect(moveAt(FLAG_PLANTS.pole, FLAG_STANDS_MS, linear)).toBe(1);
    const cloths = Array.from({ length: 51 }, (_, i) => moveAt(FLAG_PLANTS.cloth, i * 10, linear));
    expect(Math.max(...cloths)).toBeCloseTo(1.03, 2);
    expect(cloths.filter((v) => v < 0)).toEqual([]);
  });

  it('keeps the root of each strip inside the pole while the cloth unfolds, so no gap opens', () => {
    const [ox] = FLAG_PLANTS.cloth.origin;
    for (const strip of cloth) {
      const x = Math.min(...strip.map(([px]) => px));
      const ys = strip.filter(([px]) => px === x).map(([, y]) => y);
      expect(ys).toHaveLength(2);
      // 2 units in from the corners, off the edge lines of the strip.
      for (const y of [Math.min(...ys) + 2, Math.max(...ys) - 2]) {
        for (const scale of [0.1, 0.5, 1, 1.03]) expect(covered(pole, [ox + (x - ox) * scale, y])).toBe(true);
      }
    }
  });

  it('cuts no edge: the flag, its ground and the widest ring fit the box', () => {
    const reach = FLAG_PLANTS.ring.values[1];
    const ring = (r: number) => (r + FLAG_RING_WIDTH / 2) * reach;
    const xs = [FLAG_GROUND.cx - ring(FLAG_GROUND.rx), FLAG_GROUND.cx + ring(FLAG_GROUND.rx), ...mark.flat().map(([x]) => x)];
    const ys = [FLAG_GROUND.cy + ring(FLAG_GROUND.ry), ...mark.flat().map(([, y]) => y)];
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(left);
    expect(Math.max(...xs)).toBeLessThanOrEqual(left + width);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(top);
    expect(Math.max(...ys)).toBeLessThanOrEqual(top + height);
    expect(FLAG_PLANTS_ASPECT).toBeCloseTo(width / height, 5);
  });

  it('stays out of the barrel, so the first page of the web never loads it', () => {
    expect(Object.keys(barrel)).not.toContain('FLAG_PLANTS');
  });
});
