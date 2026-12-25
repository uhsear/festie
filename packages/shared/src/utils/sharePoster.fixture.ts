import { festieIconParts, festieNameArt } from '../brand';
import { colors } from '../tokens';
import type { WrapPlannedSet, WrapRatedSet, WrapResponse } from '../types/wrap';
import { POSTER_FACES, baselineEm, spaced } from './posterType';
import { qrPosterLayout } from './qrPoster';
import { crewWrapPoster, wrapCardPoster, type SharePoster } from './sharePoster';
import { buildWrapCards } from './wrap';

/**
 * The parts that PosterFrame must draw for one model, in pixels. The web test and the phone test each compare their own
 * component with `expectedParts`, so both apps draw the same picture without importing each other.
 */
export interface DrawnParts {
  size: number[];
  ground: unknown;
  /** Colour and path of each strip. */
  cloth: unknown[][];
  /** Left, top, size, colour and paths. */
  icons: unknown[][];
  /** Text, side, x on that side, top, size, line height, font and weight, colour. */
  texts: unknown[][];
  /** Left, top, height, and colour and path of each part. */
  logo: unknown[];
}

// CSS keeps six decimals, so both sides take that step before they round.
export const num = (v: unknown) => Math.round(Number(parseFloat(String(v)).toFixed(6)) * 100) / 100;
const FONT = { clash: 'Clash Display', grotesk: 'Space Grotesk' };

export function expectedParts(model: SharePoster): DrawnParts {
  const u = model.width / 100;
  const at = (...units: number[]) => units.map((v) => num(v * u));
  return {
    size: [model.width, model.height],
    ground: model.ground,
    cloth: model.paths.map((p) => [p.fill, p.d]),
    icons: model.icons.map((i) => [...at(i.x, i.y, i.s), i.color, festieIconParts(i.icon).map((p) => p.d)]),
    texts: model.texts.map((t) => [
      spaced(t.t, t.face),
      t.align ?? 'left',
      ...at(t.align === 'right' ? 100 - t.x : t.x, t.base - baselineEm(t.face) * t.s, t.s),
      `${FONT[POSTER_FACES[t.face].family]} ${POSTER_FACES[t.face].weight}`,
      t.fill,
    ]),
    logo: [...at(model.logo.x, model.logo.y, model.logo.height), festieNameArt(colors).parts.map((p) => ['#0a0a0a', p.d])],
  };
}

let id = 0;
/** One picked set: `{ priority: 'must', rating: 5 }` and the like go last. */
export const plannedSet = (artist: string, dayIndex: number | null, startTime: string | null, endTime: string | null, over: Partial<WrapPlannedSet> = {}): WrapPlannedSet => ({
  setId: `set-${id++}`, artist, stageId: 'neon', stageName: 'Neon Garden', dayIndex, startTime, endTime, priority: 'want-to-see', rating: null, note: null, crewAlso: null, caught: null, ...over,
});
export const ratedSet = (artist: string, rating: number, over: Partial<WrapRatedSet> = {}): WrapRatedSet => ({
  setId: `set-${id++}`, artist, stageId: 'neon', stageName: 'Neon Garden', dayIndex: 0, startTime: '20:00', endTime: '21:00', rating, note: null, ...over,
});
export const wrapResponse = (over: Partial<WrapResponse> = {}): WrapResponse => ({
  stats: { totalRated: 0, avgRating: null, stagesVisited: 0, daysAttended: 0, totalHours: 0 },
  topSets: [],
  allRatings: [],
  festival: { id: 'f', name: 'Moonlit Orchard Fest 2027', timeZone: null, days: [{ date: '2027-01-23', label: null }, { date: '2027-01-24', label: null }] },
  planned: [],
  crew: null,
  ...over,
});

const must = { priority: 'must', crewAlso: 2 } as const;
const planned = [
  plannedSet('Nala', 0, '14:15', '15:15', must),
  plannedSet('Alison Wonderland', 0, '18:15', '19:30', must),
  plannedSet('Wooli', 0, '19:15', '20:30'),
  plannedSet('HoneyLuv', 1, '18:15', '19:15', must),
];
const top = [ratedSet('Nala', 5, { note: 'Best night' }), ratedSet('HoneyLuv', 4, { dayIndex: 1 }), ratedSet('Mau P', 4)];

/** Every kind of share picture. */
export function pictureCases(): [name: string, model: SharePoster][] {
  const cards = buildWrapCards(wrapResponse({ planned, topSets: top, allRatings: top, crew: { id: 'c', name: 'Night Owls', memberCount: 4, photoAlbumUrl: null } }));
  const crew = {
    crewId: 'c', festivalId: 'f', memberCount: 4, members: [], topOverlap: null, overlapMatrix: [], perMember: [],
    setsSeenTogether: [{ setId: 'a', artist: 'Nala', count: 4 }], totalSplit: 327.35, biggestSpender: { userId: 'r', name: 'riley', amount: 240 },
  };
  return [
    ...cards.map((card): [string, SharePoster] => [card.kind, wrapCardPoster({ card, festivalName: 'Moonlit Orchard Fest 2027', byline: '@riley · Jan 23–24, 2027', handle: '@riley' })]),
    ['crew wrap', crewWrapPoster({ crewName: 'Night Owls', festivalName: 'Tomorrowland', wrap: crew, showMoney: true })],
    ['QR poster', qrPosterLayout('Moonlit Orchard Fest 2027', 'https://festie.us/f/moonlit-orchard-fest-2027', 'Jan 23–24')],
  ];
}
