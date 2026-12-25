import { FESTIE_NAME_VIEWBOX } from '../brand/festieMark';
import type { PosterModel, PosterText } from './dayPoster';
import { contrastRatio } from './lockscreenModel';
import { POSTER_FACES, widthOf } from './posterType';

interface Box {
  name: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function textBox(t: PosterText): Box {
  const width = widthOf(t.t, t.s, t.face);
  const left = t.align === 'right' ? t.x - width : t.align === 'center' ? t.x - width / 2 : t.x;
  return { name: t.t, left, right: left + width, top: t.base - POSTER_FACES[t.face].cap * t.s, bottom: t.base + t.s * 0.2 };
}

/** The solid bars behind clash words. Only `tagPath` draws a shape of exactly four curves: the pole has none, a strip has more. */
export function tagBars(model: PosterModel): Box[] {
  return model.paths
    .filter((p) => p.d.match(/C/g)?.length === 4)
    .map((p) => {
      const points = [...p.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
      const [xs, ys] = [points.map(([px]) => px), points.map(([, py]) => py)];
      return { name: 'clash bar', left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    });
}

type Point = readonly [x: number, y: number];

/** A path of absolute M, L, C and Z as a polygon. */
function outline(d: string): Point[] {
  const points: Point[] = [];
  for (const [, command, list] of d.matchAll(/([MLC])([^MLCZ]*)/g)) {
    const at = [...list!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m): Point => [Number(m[1]), Number(m[2])]);
    if (command !== 'C') points.push(...at);
    else {
      const [p0, p1, p2, p3] = [points.at(-1)!, at[0]!, at[1]!, at[2]!];
      for (let i = 1; i <= 12; i++) {
        const [t, s] = [i / 12, 1 - i / 12];
        const mix = (k: 0 | 1) => s ** 3 * p0[k] + 3 * s * s * t * p1[k] + 3 * s * t * t * p2[k] + t ** 3 * p3[k];
        points.push([mix(0), mix(1)]);
      }
    }
  }
  return points;
}
const inside = (points: Point[], [x, y]: Point) =>
  points.reduce((hit, [x0, y0], i) => {
    const [x1, y1] = points[(i + 1) % points.length]!;
    return y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * (x1 - x0) ? !hit : hit;
  }, false);

/** Tells the colour that lies under a text or an icon at a place: the last shape drawn there, else the sheet or the ground. */
export function colourUnder(model: PosterModel): (at: Point) => string {
  const shapes = model.paths.map((p) => ({ fill: p.fill, points: outline(p.d) })).reverse();
  const { sheet, ground } = model;
  return (at) => shapes.find((s) => inside(s.points, at))?.fill ?? (sheet && at[1] >= sheet.y ? sheet.color : ground);
}

/**
 * Faults a person would see in a picture, by its own numbers: text too small, off the page, colliding, unreadable on
 * the colour under it, or a window too tall.
 */
export function posterFaults(model: PosterModel, smallest: number): string[] {
  const faults: string[] = [];
  const under = colourUnder(model);
  model.texts.forEach((t) => {
    const { left, right, top } = textBox(t);
    const places = [left, (left + right) / 2, right].flatMap((x): Point[] => [[x, top], [x, t.base]]);
    if (places.some((at) => contrastRatio(t.fill, under(at)) < 4.5)) faults.push(`unreadable: ${t.t}`);
  });
  for (const i of model.icons) {
    if (contrastRatio(i.color, under([i.x + i.s / 2, i.y + i.s / 2])) < 4.5) faults.push(`unreadable: icon ${i.icon}`);
  }
  const bars = tagBars(model);
  // A bar stands for the icon and the words that it carries.
  const carried = (b: Box, word: RegExp) =>
    word.test(b.name) && bars.some((bar) => bar.left <= b.left && b.right <= bar.right && bar.top <= b.top && b.bottom <= bar.bottom);
  const texts = model.texts.map(textBox);
  for (const t of model.texts) if (t.s < smallest - 1e-6) faults.push(`too small: ${t.t} ${t.s}`);
  // The text of every format ends at 94u or 94.5u.
  for (const t of [...texts, ...bars]) if (t.left < 0 || t.right > 95) faults.push(`off the page: ${t.name}`);
  const icons = model.icons.map((i) => ({ name: `icon ${i.icon}`, left: i.x, right: i.x + i.s, top: i.y + i.s * 0.1, bottom: i.y + i.s * 0.9 }));
  const { x, y, width, height } = model.logo;
  const JOIN = 'join of two rows';
  const all: Box[] = [
    ...texts.filter((t) => !carried(t, /clash/i)),
    ...icons.filter((i) => !carried(i, /^icon clash$/)),
    ...bars,
    ...model.bars.map((b) => ({ name: JOIN, left: b.x, right: b.x + b.w, top: b.y, bottom: b.y + b.h })),
    { name: 'logo', left: x, right: x + width, top: y, bottom: y + height },
  ];
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1)) {
      // Three sets that overlap in a row have two joins, which meet at the middle set.
      if (a.name === JOIN && b.name === JOIN) continue;
      if (a.left < b.right - 0.1 && b.left < a.right - 0.1 && a.top < b.bottom - 0.1 && b.top < a.bottom - 0.1) faults.push(`collide: ${a.name} / ${b.name}`);
    }
  });
  for (const w of model.windows) if (w.h > 52.5) faults.push(`window ${w.h}u tall`);
  const [, , w, h] = FESTIE_NAME_VIEWBOX.split(' ').map(Number) as [number, number, number, number];
  if (Math.abs(width / height - w / h) > 1e-6) faults.push('the logo is stretched');
  return faults;
}
