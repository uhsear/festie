/**
 * The arrow that becomes the flag. The arrow is a plain arrow and never the logo: it is what turns. On arrival its head
 * closes into the shaft, the shaft becomes the pole, and the two strips of cloth roll out of the pole.
 * At 1 the outline is FESTIE_MARK_PATH, so the mark itself takes over without a step and only ever stands still or waves.
 *
 * Same 512 box as the mark. Plain strings, so a frame runs in a worklet. Import it by its own path
 * (`@festie/shared/brand/arrowFlag`); it is not in the barrel, so the start of the web app never loads it.
 */
import { FESTIE_MARK_PATH } from './festieMark';

type Pt = readonly [x: number, y: number];

/** Tip, wing and tail of the arrow in the 512 box, pointing up. */
const TIP = 28;
const WING_X = 186;
const WING_Y = 262;
const NECK_Y = 238;
const HALF = 56;
const TAIL = 484;
const NOTCH = 36;
const C = 256;

/** The arrow, pointing up. Draw it with a round stroke of ARROW_ROUND in the same colour: that gives its soft corners. */
export const ARROW_PATH = `M${C} ${TIP}L${C + WING_X} ${WING_Y}L${C + HALF} ${NECK_Y}L${C + HALF} ${TAIL}L${C} ${TAIL - NOTCH}L${C - HALF} ${TAIL}L${C - HALF} ${NECK_Y}L${C - WING_X} ${WING_Y}Z`;
export const ARROW_ROUND = 26;

/** Corner points of the mark, read from its own path: `from` starts a strip's upper edge at the pole, `to` ends its lower one. */
function markPoints(from: string, to: string): Pt[] {
  const cut = FESTIE_MARK_PATH.slice(FESTIE_MARK_PATH.indexOf(from), FESTIE_MARK_PATH.indexOf(to) + to.length);
  const out: Pt[] = [];
  let p: Pt | null = null;
  for (const [, , args] of `L${cut}`.matchAll(/([LC])([^LC]*)/g)) {
    const v = args!.trim().split(/[ ,]+/).map(Number);
    const end: Pt = [v[v.length - 2]!, v[v.length - 1]!];
    if (p && v.length === 6) {
      for (let i = 1; i < 6; i++) {
        const t = i / 6;
        const s = 1 - t;
        const at = (j: 0 | 1) => s ** 3 * p![j] + 3 * s * s * t * v[j]! + 3 * s * t * t * v[2 + j]! + t ** 3 * end[j];
        out.push([at(0), at(1)]);
      }
    }
    out.push(end);
    p = end;
  }
  return out;
}

/** How far into the pole a strip reaches, so the two stay one shape while they move. */
const ROOT = 46;
const rooted = (strip: Pt[]): Pt[] => {
  const a = strip[0]!;
  const z = strip[strip.length - 1]!;
  return [...strip, [z[0] - ROOT, z[1] + 6], [a[0] - ROOT, a[1]]];
};
const STRIPS = [rooted(markPoints('199.2 105', '180.9 199.9')), rooted(markPoints('181 244.9', '163.5 333.9'))];
const HEAD: Pt[] = [[C, TIP], [C + WING_X, WING_Y], [C + HALF, NECK_Y], [C - HALF, NECK_Y], [C - WING_X, WING_Y]];
/** The shaft, point for point against the pole of the mark, closed along its cloth side. */
const SHAFT: Pt[] = [[C - HALF * 0.6, NECK_Y - 60], [C + HALF * 0.6, NECK_Y - 60], [C + HALF, NECK_Y], [C + HALF, TAIL], [C + HALF * 0.9, TAIL - 4], [C, TAIL - NOTCH], [C - HALF * 0.9, TAIL - 4], [C - HALF, TAIL], [C - HALF, NECK_Y]];
const POLE: Pt[] = [[126.2, 53.2], [186.1, 53.2], [196, 64.5], [144.5, 460.5], [134.6, 469.2], [105, 469.2], [74.8, 469.2], [64.8, 457.9], [116.3, 61.9]];

/** The outline at `k`: 0 the arrow, 1 the mark. One string with four closed parts of one colour. */
export function foldFrame(k: number): string {
  'worklet';
  const smooth = (x: number) => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const lean = smooth(k);
  // The pole grows up to the tip at the pace at which the head closes, so there is never a bare spike.
  const shut = smooth(k / 0.5);
  const roll = Math.min(1, Math.max(0, (k - 0.4) / 0.6));
  const cloth = 1 - (1 - roll) * (1 - roll);
  // The middle of the pole at a height: straight for the arrow, leaning like the mark at the end.
  const axis = (y: number) => mix(C, 160 - (y - 53) * 0.132, lean);
  let d = '';
  const put = (i: number, x: number, y: number) => {
    d += (i === 0 ? 'M' : 'L') + Math.round(x * 10) / 10 + ' ' + Math.round(y * 10) / 10;
  };
  for (let i = 0; i < POLE.length; i++) put(i, mix(SHAFT[i]![0], POLE[i]![0], lean), mix(SHAFT[i]![1], POLE[i]![1], shut));
  d += 'Z';
  for (let i = 0; i < HEAD.length; i++) {
    const y = mix(HEAD[i]![1], Math.max(80, HEAD[i]![1]), shut);
    put(i, axis(y) + (HEAD[i]![0] - C) * (1 - shut), y);
  }
  d += 'Z';
  for (const strip of STRIPS) {
    for (let i = 0; i < strip.length; i++) {
      const [x, y] = strip[i]!;
      put(i, axis(y) + (x - (160 - (y - 53) * 0.132)) * cloth, y);
    }
    d += 'Z';
  }
  return d;
}
