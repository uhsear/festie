import { LEAN } from '../brand/cloth';
import { polePath, stripPath } from '../brand/clothStrips';
import { ORGANIZER_COPY } from '../constants/organizerCopy';
import { colorsDaylight } from '../tokens/colorsDaylight';
import type { PosterModel, PosterText } from './dayPoster';
import { posterBand } from './festivalTint';
import { inkOn } from './lockscreenModel';
import { em, type PosterFace } from './posterType';
import { LEFT, POLE, RIGHT, ROOM, clean, fitText, foot, windowsOf, NO_SCHEDULE } from './sharePoster';

/**
 * The festival QR poster, A4 at 150 dpi, on white paper. The apps draw the code into `code`, in `ink`.
 * Four white modules stay free on every side of the code. The shortest link gives 25 modules, so a module is 2.6u and
 * the white is 10.4u: that decides the place of the pole, the head strip, the code and the address.
 */
export function qrPosterLayout(name: string, link: string, dates?: string | null) {
  const [width, height] = [1240, 1754];
  const h = (height / width) * 100;
  const colour = posterBand(name).colour;
  const [onCloth, ink] = [inkOn(colour), colorsDaylight.text.primary];
  const rx = (y: number) => 7.8 - LEAN * y;
  const hem = foot(rx, { top: h - 13.2, bottom: h - 3.2, a: 1.2, w: 63.4 }, 36);
  const large = fitText(clean(name), 'title', ROOM, 8, 5.4, 2);
  const title = large.lines.at(-1)!.endsWith('…') ? fitText(clean(name), 'title', ROOM, 5.4, 4.4, 3) : large;
  // The title ends in one place, so the dates never reach the line under them.
  const step = title.s * 1.05;
  const first = Math.min(17.5, 21.8 - (title.lines.length - 1) * step);
  const address = link.replace(/^https?:\/\//, '');
  const text = (t: string, base: number, s: number, face: PosterFace, fill: string): PosterText => ({ t, x: LEFT, base, s, face, fill });
  const poster: PosterModel = {
    ...NO_SCHEDULE,
    width,
    height,
    ground: '#ffffff',
    paths: [
      { fill: colour, d: stripPath(rx, { top: 4, bottom: 35.1, a: 3, w: 114 }) },
      { fill: colour, d: polePath(rx, POLE, -2, h) },
      hem.path,
    ],
    windows: windowsOf(h),
    icons: [],
    texts: [
      ...title.lines.map((l, i) => text(l, first + i * step, title.s, 'title', onCloth)),
      ...(dates ? [text(dates, first + (title.lines.length - 1) * step + 5.2, 3.8, 'detail', onCloth)] : []),
      text(ORGANIZER_COPY.posterHeading, 32.4, 5, 'title', onCloth),
      // The address is always whole.
      text(address, 125.2, Math.min(3.7, ROOM / em(address, 'detail')), 'detail', ink),
      { t: 'festie.us', x: RIGHT, base: hem.mid + 2, s: 5.6, face: 'detail', fill: ink, align: 'right' },
    ],
    logo: hem.logo,
  };
  return { ...poster, ink, code: { x: LEFT, y: 47.1, size: 65 } };
}
