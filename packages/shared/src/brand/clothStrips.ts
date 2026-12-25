import { contrastRatio } from '../utils/lockscreenModel';
import { mixHex } from '../utils/lockscreenPoster';
import { hslToHex } from '../utils/festivalTint';
import { LEAN, WAVE } from './cloth';

/**
 * The flag that carries a day: one leaning pole that flies several strips, with the lean, the wave and the soft
 * corners of the Festie mark. All numbers are in u (1u = 1% of the picture width). `rx` gives the right edge of
 * the pole at a height.
 */
type PoleLine = (y: number) => number;
type Point = [x: number, y: number];

const STEPS = 12;
let edge: Point[] | undefined;
/** Points along one edge of the cloth, from left to right: x over its length, y over its wave height. Made on first use. */
function edgePoints(): Point[] {
  const bezier = (i: number, d: 0 | 1, t: number) => {
    const s = 1 - t;
    const [p0, p1, p2, p3] = [0, 1, 2, 3].map((k) => WAVE[i + k]![d]) as [number, number, number, number];
    return s * s * s * p0 + 3 * s * s * t * p1 + 3 * s * t * t * p2 + t * t * t * p3;
  };
  edge ??= [0, 3, 6].flatMap((i) =>
    Array.from({ length: STEPS + 1 }, (_, k): Point => [bezier(i, 0, k / STEPS), bezier(i, 1, k / STEPS)]),
  );
  return edge;
}

/** How far an edge that starts at `hx` dips (sign 1) or rises (sign -1) anywhere over x0..x1. */
export function reach(hx: number, w: number, a: number, x0: number, x1: number, sign: 1 | -1): number {
  let best = -Infinity;
  for (const [ex, ey] of edgePoints()) {
    const x = hx + ex * w;
    if (x < x0 - 4) continue;
    if (x > x1 + 4) break;
    if (sign * ey > best) best = sign * ey;
  }
  return best === -Infinity ? 0 : best * a;
}

const n = (v: number) => String(Math.round(v * 100) / 100);
const pt = ([x, y]: Point) => `${n(x)} ${n(y)}`;
const curve = (...points: Point[]) => `C${points.map(pt).join(' ')}`;
/** `d` along the way from p to q. */
const along = (p: Point, q: Point, d: number): Point => {
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  return [p[0] + ((q[0] - p[0]) * d) / length, p[1] + ((q[1] - p[1]) * d) / length];
};
const toward = (p: Point, q: Point): Point => [p[0] + (q[0] - p[0]) * 0.6, p[1] + (q[1] - p[1]) * 0.6];
/** A soft corner: from p to q, with both handles toward the corner point. */
const corner = (p: Point, at: Point, q: Point) => curve(toward(p, at), toward(q, at), q);

/** Radius of a free corner of the cloth. */
const CORNER = 1.1;

export interface Strip {
  top: number;
  bottom: number;
  /** Length of the cloth, and height of its wave. */
  w: number;
  a: number;
  /** Ends the cloth inside the page with soft corners. Else it flies out of the page. */
  cut?: boolean;
  /** Size of the soft inner corner at the pole, above and below the cloth. */
  k0?: number;
  k1?: number;
}

/** One strip of cloth on the pole. */
export function stripPath(rx: PoleLine, { top, bottom, w, a, cut, k0 = CORNER, k1 = CORNER }: Strip): string {
  const pole = (y: number): Point => [rx(y), y];
  const e = (i: number, y: number): Point => [rx(y) + WAVE[i]![0] * w, y + WAVE[i]![1] * a];
  const on = (y: number, k: number) => along(pole(y), e(1, y), k);
  const [endTop, endBottom] = [e(9, top), e(9, bottom)];
  const lastTop = cut ? along(endTop, e(8, top), CORNER) : endTop;
  const lastBottom = cut ? along(endBottom, e(8, bottom), CORNER) : endBottom;
  const [cutTop, cutBottom] = [along(endTop, endBottom, CORNER), along(endBottom, endTop, CORNER)];
  return [
    `M${pt(pole(top - k0))}`,
    corner(pole(top - k0), pole(top), on(top, k0)),
    curve(e(1, top), e(2, top), e(3, top)),
    curve(e(4, top), e(5, top), e(6, top)),
    curve(e(7, top), e(8, top), lastTop),
    cut
      ? `${corner(lastTop, endTop, cutTop)}L${pt(cutBottom)}${corner(cutBottom, endBottom, lastBottom)}`
      : `L${pt(endBottom)}`,
    curve(e(8, bottom), e(7, bottom), e(6, bottom)),
    curve(e(5, bottom), e(4, bottom), e(3, bottom)),
    curve(e(2, bottom), e(1, bottom), on(bottom, k1)),
    corner(on(bottom, k1), pole(bottom), pole(bottom + k1)),
    `L${n(rx(bottom + k1) - 1)} ${n(bottom + k1)}L${n(rx(top - k0) - 1)} ${n(top - k0)}Z`,
  ].join('');
}

export const polePath = (rx: PoleLine, pole: number, y0: number, y1: number) =>
  `M${n(rx(y0) - pole)} ${n(y0)}L${n(rx(y0))} ${n(y0)}L${n(rx(y1))} ${n(y1)}L${n(rx(y1) - pole)} ${n(y1)}Z`;

/** A small bar cut at the lean of the pole: the ground of a clash tag. */
export function tagPath(x0: number, x1: number, y0: number, y1: number): string {
  const lean = LEAN * (y1 - y0);
  const corners: Point[] = [[x0 + lean, y0], [x1, y0], [x1 - lean, y1], [x0, y1]];
  const sides = corners.map((c, i) => {
    const [from, to] = [along(c, corners[(i + 3) % 4]!, 0.45), along(c, corners[(i + 1) % 4]!, 0.45)];
    return `${i ? 'L' : 'M'}${pt(from)}${curve(c, c, to)}`;
  });
  return `${sides.join('')}Z`;
}

// ---- colour ---------------------------------------------------------------

/** The hue at the lightness where white text reaches `target`:1. */
function dyed(hue: number, target: number): string {
  for (let lightness = 60; lightness > 3; lightness -= 0.5) {
    const colour = hslToHex(hue, 85, lightness);
    if (contrastRatio('#ffffff', colour) >= target) return colour;
  }
  return '#0a0a0a';
}

/**
 * The strip behind the clock: white reads at 5.2:1 on it, and it stays calm in the dark. A dark gold is brown and a
 * dark lime is olive, so gold becomes burnt orange and lime becomes green.
 */
export function clockHead(hue: number): string {
  if (hue >= 66) return dyed(Math.max(hue, 112), 5.2);
  return dyed(hue >= 3 ? Math.min(Math.max(hue, 20), 24) : hue, 5.2);
}

/** Hues of the four folds. Each leans further toward night violet and none is red: red means danger in Festie. */
function duskHues(hue: number): number[] {
  // Yellow and gold turn to burnt orange and then plum: a dark yellow is brown or olive.
  if (hue >= 15 && hue < 66) return [12, 322, 308, 292];
  if (hue < 15 || hue >= 318) return [322, 312, 300, 286];
  // Lime starts as a clean green, for the same reason.
  const from = hue < 125 ? 140 : hue;
  return [0.06, 0.18, 0.32, 0.46].map((k) => from + (268 - from) * k);
}

/** Contrast with white of the first fold: at least FIRST, and APART times the strip above it. */
const FIRST = 6;
const APART = 1.42;
/** The step from fold to fold, and the contrast the last fold may reach. */
const STEP = 1.28;
const DEEPEST = 15.6;

/** Afternoon, evening, night and after midnight on a dark picture: each darker than the one above. */
export function foldColours(hue: number, head: string): string[] {
  const first = Math.max(FIRST, contrastRatio('#ffffff', head) * APART);
  const step = Math.min(STEP, (DEEPEST / first) ** (1 / 3));
  return duskHues(hue).map((h, i) => dyed(h, first * step ** i));
}
/** The same four folds on white: tints of the festival colour. */
export const paleFolds = (colour: string) => [0.9, 0.82, 0.74, 0.66].map((k) => mixHex(colour, '#ffffff', k));
