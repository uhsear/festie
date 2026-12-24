/**
 * The one way the Festie mark may move. The pole stands still, the cloth moves up and down, and it moves more
 * the further it is from the pole. x never changes, so the flag is never stretched. Every movement starts from
 * the still mark. Plain numbers and strings, so a frame runs in a page, in Node and inside a Reanimated worklet.
 *
 * The wave is y + cos(phase) * amount * c + sin(phase) * amount * s for each point. compileFlag works out c and
 * s once, so one frame is two multiplications for each point.
 */

type Point = [x: number, y: number];

/** Sideways shift of the pole per unit of height, from the mark. */
const POLE_LEAN = 0.13;
/** The cloth side of the pole's foot in FESTIE_MARK_PATH. */
const FOOT: Point = [144.5, 460.5];
/** From the pole to the end of the lower strip. */
const REACH = 292;
const LIFT = 46;
const TURNS = 5.4;
/** Step for the slope of the wave at a curve's end point. */
const EPS = 0.02;

/** How far the wave carries a point: its cosine and its sine part. */
function sway([x, y]: Point): Point {
  const d = x - (FOOT[0] + (FOOT[1] - y) * POLE_LEAN);
  if (d <= 0) return [0, 0];
  const u = d / REACH;
  const a = (LIFT * u * u) / (u + 0.35);
  return [a * Math.sin(u * TURNS), -a * Math.cos(u * TURNS)];
}

/** The mark, ready to wave: for each point the text before its y, its y, and its two sway parts. */
export interface CompiledFlag {
  pre: string[];
  y: number[];
  c: number[];
  s: number[];
}

/** Prepares a path of absolute M, L, C and Z commands, such as FESTIE_MARK_PATH. Call it once per path. */
export function compileFlag(path: string): CompiledFlag {
  const flag: CompiledFlag = { pre: [], y: [], c: [], s: [] };
  const add = (letter: string, [x, y]: Point, [c, s]: Point) => {
    flag.pre.push(`${letter}${x} `);
    flag.y.push(y);
    flag.c.push(c);
    flag.s.push(s);
  };
  // A curve handle turns with the cloth at its own end point, so corners stay corners.
  const addHandle = (letter: string, end: Point, handle: Point) => {
    const a = sway(end);
    const b = sway([end[0] + (handle[0] - end[0]) * EPS, end[1] + (handle[1] - end[1]) * EPS]);
    add(letter, handle, [a[0] + (b[0] - a[0]) / EPS, a[1] + (b[1] - a[1]) / EPS]);
  };
  let from: Point = [0, 0];
  for (const [, letter, args] of path.matchAll(/([MLC])([^MLCZ]*)/g)) {
    const n = args!.trim().split(/[ ,]+/).map(Number);
    const end = n.slice(-2) as Point;
    if (letter === 'C') {
      addHandle('C', from, n.slice(0, 2) as Point);
      addHandle(' ', end, n.slice(2, 4) as Point);
    }
    add(letter === 'C' ? ' ' : letter!, end, sway(end));
    from = end;
  }
  return flag;
}

/** One frame as path data. Amount 0 gives the still mark back, character for character. */
export function flagFrame(flag: CompiledFlag, phase: number, amount: number): string {
  'worklet';
  const c = Math.cos(phase) * amount;
  const s = Math.sin(phase) * amount;
  let d = '';
  for (let i = 0; i < flag.y.length; i++) {
    d += flag.pre[i]! + Math.round((flag.y[i]! + flag.c[i]! * c + flag.s[i]! * s) * 10) / 10;
  }
  return d + 'Z';
}

/** Waiting: ms since it began to [phase, amount]. Still until 0, full after 600 ms, one wave in 1.43 s. */
export function breeze(ms: number): [phase: number, amount: number] {
  'worklet';
  const grown = Math.min(1, Math.max(0, ms / 600));
  return [ms * 0.0044, 0.5 * grown * grown * (3 - 2 * grown)];
}

/** Done: 0 to 1 to [phase, amount]. One gust, two waves long, that dies out on the still mark. */
export function gust(progress: number): [phase: number, amount: number] {
  'worklet';
  const swell = Math.sin(Math.PI * Math.pow(progress, 0.75));
  return [progress * 13, 0.7 * swell * swell];
}
