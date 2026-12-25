import { FESTIE_ICON_VIEWBOX, festieIconParts, festieNameArt } from '../brand';
import { colors, colorsDaylight } from '../tokens';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { onePoster, type PosterModel } from './dayPoster';
import { EDC_SETS, EDC_STAGES } from './lockscreen.fixture';
import type { LockscreenInput } from './lockscreen';
import { buildLockscreenPictures } from './lockscreenModel';
import { POSTER_FACES, baselineEm, spaced } from './posterType';
import { buildScheduleImageModel } from './scheduleImage';

/**
 * The boxes that a poster component must draw for one model, in pixels. The web test and the mobile test each compare
 * their own component with `expectedPicture`, so both apps draw the same picture without importing each other.
 */
export interface Picture {
  size: number[];
  ground: unknown;
  sheet: unknown[] | null;
  /** Colour and path of each strip. */
  cloth: unknown[][];
  /** Left, top, width, height, corner radius, colour. */
  bars: unknown[][];
  /** Left, top, width, height, view box, and path, fill, stroke width and stroke of each part. */
  icons: unknown[][];
  /** Text, anchor side, anchor x, top, size, line height, font and weight, colour, tabular figures. */
  texts: unknown[][];
  /** Left, top, width, height, view box, and colour and path of each part. */
  logo: unknown[];
  /** The kinds of parts from back to front. */
  order: string[];
}

/** A number, or the number of "12.5px", to a thousandth of a pixel. The small part keeps 0.0005, worked out in two ways, on one side. */
export const num = (v: unknown) => Math.round(parseFloat(String(v)) * 1000 + 1e-6) / 1000;
/** Each kind once per run: the test compares which kind covers which. */
export const kinds = (order: string[]) => order.filter((k, i) => k !== order[i - 1]);

const FONT = { clash: 'Clash Display', grotesk: 'Space Grotesk' };

export function expectedPicture(model: PosterModel): Picture {
  const u = model.width / 100;
  const at = (...units: number[]) => units.map((v) => num(v * u));
  const { logo, sheet } = model;
  const name = festieNameArt(logo.ink === 'daylight' ? colorsDaylight : colors);
  return {
    size: [model.width, model.height],
    ground: model.ground,
    sheet: sheet && [...at(sheet.y), sheet.color],
    cloth: model.paths.map((p) => [p.fill, p.d]),
    bars: model.bars.map((b) => [...at(b.x, b.y, b.w, b.h, b.w), b.color]),
    icons: model.icons.map((i) => [
      ...at(i.x, i.y, i.s, i.s),
      FESTIE_ICON_VIEWBOX,
      festieIconParts(i.icon).map((part) => [part.d, part.fill ?? (i.solid ? i.color : 'none'), part.strokeWidth ?? 2.4, i.color]),
    ]),
    texts: model.texts.map((t) => [
      spaced(t.t, t.face),
      t.align ?? 'left',
      ...at(t.x, t.base - baselineEm(t.face) * t.s, t.s, t.s * 1.3),
      `${FONT[POSTER_FACES[t.face].family]} ${POSTER_FACES[t.face].weight}`,
      t.fill,
      t.face === 'time',
    ]),
    logo: [
      ...at(logo.x, logo.y, logo.width, logo.height),
      name.viewBox,
      name.parts.map((part) => [logo.ink === 'one' ? '#0a0a0a' : part.fill, part.d]),
    ],
    order: [...(sheet ? ['sheet'] : []), 'cloth', ...(model.bars.length ? ['bars'] : []), ...(model.icons.length ? ['icons'] : []), 'texts', 'logo'],
  };
}

const stages = EDC_STAGES.map(([id, name, color]) => ({ id, name, color, festivalId: 'f', createdAt: '', updatedAt: '' })) as Stage[];
const sets = EDC_SETS.map(([id, artist, stageId, startTime, endTime, dayIndex]) => ({
  id, festivalId: 'f', stageId, startTime, endTime, artist, dayIndex, createdAt: '', updatedAt: '',
})) as FestivalSet[];
const days = ['Friday', 'Saturday', 'Sunday'].map((label, i) => ({ id: `d${i}`, festivalId: 'f', date: `2026-11-0${6 + i}`, label, dayIndex: i })) as FestivalDay[];
const CYCLE: Priority[] = ['must', 'want-to-see', 'maybe'];
const friday = sets.filter((s) => s.dayIndex === 0);
const picksOf = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [friday[Math.floor((i * friday.length) / n)]!.id, CYCLE[i % 3]!]));
const base = { festival: { name: 'EDC Orlando 2026', b2bSeparator: 'B2B' }, sets, stages, days, dayIndex: 0 };
const lock = (over: Partial<LockscreenInput>) =>
  buildLockscreenPictures({ ...base, picks: {}, mode: 'picks', theme: 'dark', width: 1179, height: 2556, savedAt: new Date(2026, 10, 3, 14, 41), ...over }).pages.map((p) => p.poster);
const image = (format: 'story' | 'print', n: number) => onePoster(buildScheduleImageModel({ ...base, picks: picksOf(n), format, owner: 'Maya' }).poster);

/** Every kind of picture: each format, one and several images, dark and light, few and many sets. */
export const PICTURE_CASES: [name: string, models: () => PosterModel[]][] = [
  ['lock screen, 1 pick', () => lock({ picks: picksOf(1) })],
  ['lock screen, 9 picks, light', () => lock({ picks: picksOf(9), theme: 'light' })],
  ['lock screen, 12 picks, widgets', () => lock({ picks: picksOf(12), clock: 'widgets' })],
  ['lock screen, head of a full day', () => lock({ mode: 'full', picks: picksOf(3) })],
  ['Story, 9 picks', () => [image('story', 9)]],
  ['Story, 30 picks', () => [image('story', 30)]],
  ['print, 24 picks', () => [image('print', 24)]],
];
