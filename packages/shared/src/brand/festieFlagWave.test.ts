import { describe, expect, it } from 'vitest';
import { breeze, compileFlag, flagFrame, gust } from './festieFlagWave';
import { FESTIE_MARK_PATH } from './festieMark';

const flag = compileFlag(FESTIE_MARK_PATH);
const pointsOf = (d: string) => [...d.matchAll(/([\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
const endsOf = (d: string) =>
  [...d.matchAll(/[MLC]([^MLCZ]*)/g)].map((m) => m[1]!.trim().split(' ').map(Number).slice(-2) as [number, number]);
/** Distance right of the cloth side of the pole. */
const fromPole = (x: number, y: number) => x - (144.5 + (460.5 - y) * 0.13);

const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);
const moving = [...steps(36).map((p) => breeze(p * 2028)), ...steps(36).map(gust)].map((at) => flagFrame(flag, ...at));

describe('the waving flag', () => {
  it.each([
    ['no wind', [1.23, 0]],
    ['the breeze before it starts', breeze(-300)],
    ['the first moment of the breeze', breeze(0)],
    ['the first moment of the gust', gust(0)],
    ['the last moment of the gust', gust(1)],
  ] as const)('%s is the mark itself, character for character', (_name, [phase, amount]) => {
    expect(flagFrame(flag, phase, amount)).toBe(FESTIE_MARK_PATH);
  });

  it('really moves in both movements', () => {
    expect(flagFrame(flag, ...breeze(600))).not.toBe(FESTIE_MARK_PATH);
    expect(flagFrame(flag, ...gust(0.5))).not.toBe(FESTIE_MARK_PATH);
  });

  it('follows the wave the owner approved, at every end point', () => {
    const approved = (x: number, y: number, t: number, amount: number) => {
      const u = Math.max(0, fromPole(x, y)) / 292;
      return y + ((amount * 46 * u * u) / (u + 0.35)) * Math.sin(u * 5.4 - t);
    };
    for (const [t, amount] of [[2.1, 0.7], [5, 0.5], [9, 1]] as const) {
      const moved = endsOf(flagFrame(flag, t, amount));
      endsOf(FESTIE_MARK_PATH).forEach(([x, y], i) => {
        // A frame rounds to one decimal.
        expect(Math.abs(moved[i]![1] - approved(x, y, t, amount))).toBeLessThanOrEqual(0.051);
      });
    }
  });

  it('never stretches the flag, never moves the pole and stays in the art box', () => {
    const still = pointsOf(FESTIE_MARK_PATH);
    const stillEnds = endsOf(FESTIE_MARK_PATH);
    for (const frame of moving) {
      const points = pointsOf(frame);
      expect(points.map(([x]) => x)).toEqual(still.map(([x]) => x));
      for (const [, y] of points) expect(y > 0 && y < 512).toBe(true);
      endsOf(frame).forEach(([, y], i) => {
        const [x0, y0] = stillEnds[i]!;
        if (fromPole(x0, y0) <= 0) expect(y).toBe(y0);
      });
    }
  });
});
