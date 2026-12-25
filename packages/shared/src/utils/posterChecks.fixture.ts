import { FESTIE_NAME_VIEWBOX } from '../brand/festieMark';
import type { PosterModel, PosterText } from './dayPoster';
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

/** Faults a person would see in a picture, by its own numbers: text too small, off the page, colliding, or a window too tall. */
export function posterFaults(model: PosterModel, smallest: number): string[] {
  const faults: string[] = [];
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
  const all: Box[] = [
    ...texts.filter((t) => !carried(t, /clash/i)),
    ...icons.filter((i) => !carried(i, /^icon clash$/)),
    ...bars,
    { name: 'logo', left: x, right: x + width, top: y, bottom: y + height },
  ];
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1)) {
      if (a.left < b.right - 0.1 && b.left < a.right - 0.1 && a.top < b.bottom - 0.1 && b.top < a.bottom - 0.1) faults.push(`collide: ${a.name} / ${b.name}`);
    }
  });
  for (const w of model.windows) if (w.h > 52.5) faults.push(`window ${w.h}u tall`);
  const [, , w, h] = FESTIE_NAME_VIEWBOX.split(' ').map(Number) as [number, number, number, number];
  if (Math.abs(width / height - w / h) > 1e-6) faults.push('the logo is stretched');
  return faults;
}
