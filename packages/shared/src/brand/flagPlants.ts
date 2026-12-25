/**
 * The flag that plants itself: a ring runs over the ground, the pole stands up and the cloth unfolds from the pole. It ends
 * as the mark of the logo on its ground and then stands still. For five moments only: you arrived, you joined a crew,
 * the crew packed everything, a day was shared, all money is settled. A task that ends keeps the still `done` picture.
 *
 * Import it by its own path (`@festie/shared/brand/flagPlants`); it is not in the barrel, so the start of the web app
 * never loads it. The web turns each move into an animation of the browser, the phone reads `moveAt` in a worklet.
 */
import { duration, easing } from '../tokens/motion';
import { FESTIE_MARK_PATH } from './festieMark';

/** The mark from the first of these points to the second, as they stand in its own path. */
const cut = (from: string, to: string) =>
  FESTIE_MARK_PATH.slice(FESTIE_MARK_PATH.indexOf(from), FESTIE_MARK_PATH.indexOf(to) + to.length);

/** The pole, foot to top. Its cloth side is the straight line that the two strips leave from. */
export const POLE_PATH = `M${cut('126.2 53.2', '196 64.5')}L${cut('144.5 460.5', '116.3 61.9')}C117 57 121.2 53.2 126.2 53.2Z`;
/** The two strips. Each reaches into the pole, so no seam shows between them and no gap while they unfold. */
export const CLOTH_PATH = `M${cut('191.5 99.3', '177.8 204.2')}L150 204.2L150 99.3ZM${cut('173.3 239.3', '160.4 338.2')}L140 338.2L140 239.3Z`;

/** The circle on the ground around the foot of the pole, seen from the side, in units of the mark. */
export const FLAG_GROUND = { cx: 138, cy: 469.5, rx: 240, ry: 77, fillOpacity: 0.2 } as const;
/** 2 px at the default height. */
export const FLAG_RING_WIDTH = 9;

/** Holds the ring at its widest, with the flag and its ground in the middle. */
export const FLAG_PLANTS_VIEWBOX = '-256 45 888 558';
export const FLAG_PLANTS_ASPECT = 888 / 558;
/** Height in px, and the one for large text or a low window. */
export const FLAG_PLANTS_HEIGHT = 120;
export const FLAG_PLANTS_HEIGHT_SMALL = 72;

export interface FlagMove {
  /** ms from the start. */
  at: number;
  ms: number;
  /** The value at the start, at `peak` of the way if there is one, and at the end. */
  values: readonly [number, number] | readonly [number, number, number];
  peak?: number;
  /** The point that stands still, in units of the mark. */
  origin: readonly [x: number, y: number];
}

const total = duration.flag;
const middle = [FLAG_GROUND.cx, FLAG_GROUND.cy] as const;

export const FLAG_PLANTS = {
  /** scale. Its opacity goes from 1 to 0 in the same time. */
  ring: { at: 0, ms: total, values: [0.2, 1.6], origin: middle },
  /** scale */
  ground: { at: 0, ms: total, values: [0.2, 1], origin: middle },
  /** scaleY, at the foot */
  pole: { at: 40, ms: 220, values: [0, 1], origin: [105, 469.2] },
  /** scaleX, along the pole */
  cloth: { at: 160, ms: total - 160, values: [0, 1.03, 1], peak: 0.7, origin: [150, 220] },
} as const satisfies Record<string, FlagMove>;

/** The pole stands: the phone taps here. */
export const FLAG_STANDS_MS = FLAG_PLANTS.pole.at + FLAG_PLANTS.pole.ms;
export const FLAG_PLANTS_MS = total;
export const FLAG_PLANTS_EASING = easing.out;

/** How far a move is, `ms` after the start. `ease` is the curve of FLAG_PLANTS_EASING. */
export function moveAt(move: FlagMove, ms: number, ease: (t: number) => number): number {
  'worklet';
  const k = ease(Math.min(1, Math.max(0, (ms - move.at) / move.ms)));
  const [from, second, third] = move.values;
  if (third === undefined || move.peak === undefined) return from + (second - from) * k;
  return k < move.peak ? from + ((second - from) * k) / move.peak : second + ((third - second) * (k - move.peak)) / (1 - move.peak);
}
