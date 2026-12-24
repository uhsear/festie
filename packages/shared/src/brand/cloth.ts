/**
 * The flag of the Festie mark, opened out to hold a title: one cloth on one pole, in one colour. The lean,
 * the single wave and the soft corners are the ones of FESTIE_MARK_PATH. Like the mark it uses absolute
 * M, L, C and Z only, so web, mobile and server drawing code all take the same string.
 */

<<<<<<< origin/main
=======
import { colorsDaylight } from '../tokens/colorsDaylight';
import { posterBand } from '../utils/festivalTint';
import { inkOn } from '../utils/lockscreenModel';

>>>>>>> land/g-one-icon-set
type Point = [x: number, y: number];

/** Sideways shift of the pole per unit of height, from the mark. */
const LEAN = 0.13;
/** The top edge of the mark's upper strip as three cubics: x over its length, y over its wave height. */
const WAVE: Point[] = [
  [0, 0], [0.11, -0.41], [0.179, -0.494], [0.288, -0.494], [0.445, -0.494],
  [0.523, 0.506], [0.681, 0.506], [0.779, 0.506], [0.847, 0.312], [1, -0.2],
];

export interface ClothSpec {
  /** Top left corner of the pole. */
  x: number;
  y: number;
  /** Width and height of the pole. */
  pole: number;
  foot: number;
  /** Distance from the top of the pole to the cloth. */
  drop: number;
  /** Length of the cloth. Pass the right edge of the picture to let the cloth fly out of it. */
  w: number;
  /** Height of the cloth, and of its wave. */
  t: number;
  a: number;
}

/** Pole and cloth as one closed path. */
export function clothPath({ x, y, pole, foot, drop, w, t, a }: ClothSpec): string {
  const r = pole * 0.17;
  const n = (v: number) => String(Math.round(v * 10) / 10);
  const pt = ([px, py]: Point) => `${n(px)} ${n(py)}`;
  const line = (p: Point) => `L${pt(p)}`;
  const curve = (...points: Point[]) => `C${points.map(pt).join(' ')}`;
  // A point on the left or right side of the leaning pole, dy below its top.
  const left = (dy: number, dx = 0): Point => [x - dy * LEAN + dx, y + dy];
  const right = (dy: number, dx = 0): Point => left(dy, pole + dx);
  const edge = (i: number, dy: number): Point => {
    const [hx, hy] = right(drop + dy);
    return [hx + WAVE[i]![0] * w, hy + WAVE[i]![1] * a];
  };
  // The soft inner corners of the mark: k along the pole and k along the cloth, handles toward the corner.
  const k = r * 0.8;
  const run = Math.hypot(WAVE[1]![0] * w, WAVE[1]![1] * a);
  const onCloth = (dy: number): Point => {
    const [hx, hy] = right(dy);
    return [hx + (k * WAVE[1]![0] * w) / run, hy + (k * WAVE[1]![1] * a) / run];
  };
  const toward = (p: Point, q: Point): Point => [p[0] + (q[0] - p[0]) * 0.6, p[1] + (q[1] - p[1]) * 0.6];
  const corner = (from: Point, at: Point, to: Point) => curve(toward(from, at), toward(to, at), to);
  const top = drop;
  const bottom = drop + t;
  return [
    `M${pt([x + r, y])}`,
    line([x + pole - r, y]),
    curve([x + pole - r * 0.4, y], [x + pole, y + r * 0.4], right(r)),
    line(right(top - k)),
    corner(right(top - k), right(top), onCloth(top)),
    curve(edge(1, 0), edge(2, 0), edge(3, 0)),
    curve(edge(4, 0), edge(5, 0), edge(6, 0)),
    curve(edge(7, 0), edge(8, 0), edge(9, 0)),
    line(edge(9, t)),
    curve(edge(8, t), edge(7, t), edge(6, t)),
    curve(edge(5, t), edge(4, t), edge(3, t)),
    curve(edge(2, t), edge(1, t), onCloth(bottom)),
    corner(onCloth(bottom), right(bottom), right(bottom + k)),
    // The foot is rounded like the mark's foot, so a pole may end inside the picture.
    line(right(foot - r)),
    curve(right(foot - r * 0.4), right(foot, -r * 0.4), right(foot, -r)),
    line(left(foot, r)),
    curve(left(foot, r * 0.4), left(foot - r * 0.4), left(foot - r)),
    line(left(r)),
    curve(left(r * 0.4), [x + r * 0.4, y], [x + r, y]),
    'Z',
  ].join('');
}
<<<<<<< origin/main
=======

/** The printed festival QR poster (A4 at 150 dpi), so web and mobile draw the same picture. */
export function qrPosterLayout(name: string, link: string) {
  const width = 1240;
  const color = posterBand(name).colour;
  const cloth = { x: 176, y: -20, pole: 80, foot: 630, drop: 90, w: width * 1.02, t: 410, a: 60 };
  const short = name.length <= 18;
  const address = link.replace(/^https?:\/\//, '');
  return {
    width,
    height: 1754,
    paper: '#ffffff',
    ink: colorsDaylight.text.primary,
    left: 204,
    cloth: { path: clothPath(cloth), height: cloth.y + cloth.foot, color, ink: inkOn(color) },
    title: { top: 82, width: 976, height: 400, size: short ? 98 : 76, dateSize: short ? 60 : 52 },
    heading: { top: 560, size: 72, line: 76 },
    // The paper around the code is its quiet zone: at least 4 modules on every side.
    code: { top: 752, size: 690 },
    footer: { right: 72, bottom: 58, nameHeight: 96 },
    address,
    addressSize: address.length > 34 ? 32 : 38,
  };
}
>>>>>>> land/g-one-icon-set
