import { LEAN } from '../brand/cloth';
import { foldColours, polePath, stripPath, type Strip } from '../brand/clothStrips';
import { festieNameArt } from '../brand/festieMark';
import { RATING_LABEL } from '../constants/config';
import { colors } from '../tokens/colors';
import type { CrewWrapData } from '../types/crewWrap';
import type { WrapCard, WrapFold } from '../types/wrap';
import { crewPosterContent } from './crewWrapPoster';
import { posterBand } from './festivalTint';
import { inkOn } from './lockscreenModel';
import { em, widthOf, wrap, wrapName, type PosterFace } from './posterType';

/**
 * The Wrap cards and the Crew Wrap as one flag, in the frame of the exported schedule. Pure. qrPoster.ts has the QR poster.
 * Every number is in u (1u = 1% of the width) and text is placed by its baseline, so web and mobile draw the same
 * picture with one small loop (PosterFrame).
 */
export interface ShareText {
  t: string;
  /** The left edge, or the right edge with `align`. */
  x: number;
  base: number;
  s: number;
  face: PosterFace;
  fill: string;
  align?: 'right';
}

/** Everything PosterFrame draws, in this order: ground, windows with all paths, icons, texts, logo. */
export interface SharePoster {
  width: number;
  height: number;
  ground: string;
  paths: { fill: string; d: string }[];
  /** The phone draws the cloth through these windows, because Android fails on one tall Svg. */
  windows: { y: number; h: number }[];
  /** The Must star, a Festie icon. */
  icons: { icon: 'must'; x: number; y: number; s: number; color: string }[];
  texts: ShareText[];
  /** The one-line name in one ink. */
  logo: { x: number; y: number; width: number; height: number };
}

/** A card also has the sign of each rating. The apps draw it, because each has its own set of signs. */
export interface WrapPoster extends SharePoster {
  ratings: { rating: number; x: number; y: number; s: number; color: string }[];
}

// ---- text ---------------------------------------------------------------

type Break = (text: string, size: number, face: PosterFace, width: number) => string[];
/** A name with several artists breaks before "b2b" or "vs". */
const byAct: Break = (text, size, face, width) => wrapName(text, size, face, width, 'b2b');

const DOT = ' · ';
/** Facts break between two facts, so no line starts or ends with a dot. */
const byFact: Break = (text, size, face, width) =>
  text.split(DOT).reduce<string[]>((lines, fact) => {
    const joined = lines.length > 0 ? `${lines.at(-1)}${DOT}${fact}` : fact;
    return lines.length > 0 && widthOf(joined, size, face) <= width ? [...lines.slice(0, -1), joined] : [...lines, fact];
  }, []);

/** `text` with as many letters as fit, then "…" and `tail`. */
function cut(text: string, size: number, face: PosterFace, width: number, tail = ''): string {
  if (widthOf(text + tail, size, face) <= width) return text + tail;
  const letters = Array.from(text);
  while (letters.length > 0 && widthOf(`${letters.join('')}…${tail}`, size, face) > width) letters.pop();
  return `${letters.join('').trimEnd()}…${tail}`;
}

/** A word that is wider than the line, such as a link, breaks inside. */
function split(line: string, size: number, face: PosterFace, width: number): string[] {
  const parts = [''];
  for (const letter of Array.from(line)) {
    const next = parts.at(-1)! + letter;
    if (next === letter || widthOf(next, size, face) <= width) parts[parts.length - 1] = next;
    else parts.push(letter);
  }
  return parts;
}

interface Fitted {
  s: number;
  lines: string[];
}
const STEPS = 60;
/** One line may shrink this far before the text takes one more line. */
const SHRINK = 0.72;

/** The largest size from `max` down that holds the text in `lines` lines of `width`. At `min` the rest becomes "…". */
export function fitText(text: string, face: PosterFace, width: number, max: number, min: number, lines = 1, breaks: Break = byAct): Fitted {
  for (let n = 1; n <= lines; n++) {
    const least = n === lines ? min : Math.max(min, max * SHRINK);
    // The text less one em for each break is wider than these lines at a larger size, so a long note skips those steps.
    const most = (n * width) / Math.max(em(text, face) - n, 0.01);
    for (let i = 0; i <= (max > least ? STEPS : 0); i++) {
      const s = max - ((max - least) * i) / STEPS;
      if (s > most) continue;
      const out = breaks(text, s, face, width);
      if (out.length <= n && out.every((l) => widthOf(l, s, face) <= width)) return { s, lines: out };
    }
  }
  // Too long for its lines: now a name breaks between any two words, so that more of it is seen.
  const all = (breaks === byAct ? wrap : breaks)(text, min, face, width).flatMap((l) =>
    widthOf(l, min, face) <= width ? [l] : split(l, min, face, width),
  );
  if (all.length <= lines) return { s: min, lines: all };
  // Three lines are always more than the last line holds, so `cut` need not take a long note apart letter by letter.
  return { s: min, lines: [...all.slice(0, lines - 1), cut(all.slice(lines - 1, lines + 2).join(' '), min, face, width)] };
}

// ---- the frame ----------------------------------------------------------

export const LEFT = 13.5;
export const RIGHT = 94;
export const ROOM = RIGHT - LEFT;
export const POLE = 5.4;
const WINDOW = 52;
/** A strip this long flies out of the picture. */
const CLOTH_W = 108;
const NAME = festieNameArt(colors);
const WHITE = '#ffffff';

export const windowsOf = (height: number) =>
  Array.from({ length: Math.ceil(height / WINDOW) }, (_, i) => ({ y: i * WINDOW, h: Math.min(WINDOW, height - i * WINDOW) }));

/** The aqua foot strip with FESTIE in one ink. `mid` is the middle of the strip. */
export function foot(rx: (y: number) => number, hem: Pick<Strip, 'top' | 'bottom' | 'a' | 'w'>, width: number) {
  const mid = (hem.top + hem.bottom) / 2;
  const height = width / NAME.aspect;
  return {
    mid,
    path: { fill: colors.accent.aqua, d: stripPath(rx, { ...hem, cut: true }) },
    // The drawing has empty space at its left, so the F stands on the margin.
    logo: { x: LEFT - 0.062 * width, y: mid - height / 2, width, height },
  };
}

// ---- Wrap cards ---------------------------------------------------------

const WIDTH = 1080;
const HEIGHT = 1920;
const H = (HEIGHT / WIDTH) * 100;
/** The folds end here, above the foot. */
const END = H - 22.8;
const GAP = 1.2;
const LINE = 1.06;
const ROW = 11.8;
/**
 * How much the folds say: names on two lines, names on one line, or only the title and its count. With less height than
 * this for the big answer, a card takes the next one.
 */
const BIG_ROOM = [0, 11, 16] as const;
type Detail = 0 | 1 | 2;
/** Letters under the baseline. Another script counts as one that has them. */
const DESCENDS = /[gjpqyQ,;()]|[^ -~]/;
/** How far a large "g" or "y" reaches into the gap above the label. */
const tailOf = ({ s, lines }: Fitted) => (DESCENDS.test(lines.at(-1)!) ? Math.max(0, s * 0.24 - 3.6) : 0);

/** What a card says, before it is placed. It leads with a `count`, a `name` or a `quote`. */
interface CardWords {
  festivalName: string;
  dates: string;
  owner: string;
  count?: string;
  name?: string;
  quote?: string;
  label?: string;
  facts?: string;
  /** Under a quote: who played, and where. */
  by?: { name: string; place?: string };
  folds: WrapFold[];
}

const ENDS: PosterFace = 'detail';
const RATING_SIGN = 4.8;
const MUST_SIGN = 6.4;

type FoldRow = WrapFold['rows'][number];
const endOf = (row: FoldRow) => row.end ?? (row.rating ? (RATING_LABEL[row.rating] ?? `${row.rating}/5`) : '');
const endSize = 3.8;

/** The name of each row, and the height of its fold. */
function foldBoxes(folds: WrapFold[], detail: Detail) {
  return folds.map((fold) => {
    const rows = (detail > 0 || !fold.title ? fold.rows : []).map((row) => {
      const end = endOf(row);
      const taken = (end ? widthOf(end, endSize, ENDS) + 3 : 0) + (row.rating ? RATING_SIGN + 1.6 : 0) + (row.must ? MUST_SIGN : 0);
      const name = fitText(row.name, 'title', ROOM - taken, 5.6, 4, Math.max(1, detail));
      return { row, end, name, height: ROW + (name.lines.length - 1) * name.s * LINE };
    });
    const height = (fold.title ? 11 : 5) + rows.reduce((sum, r) => sum + r.height, 0) + (rows.length > 0 ? 4 : 3.5);
    return { fold, rows, height };
  });
}

/** Festival and dates under the owner: on one line, or the dates on a line of their own, so they are never cut. */
function festivalLines(name: string, dates: string): Fitted {
  const one = fitText([name, dates].filter(Boolean).join(DOT), 'detail', ROOM, 3.6, 3.15);
  if (!one.lines[0]!.endsWith('…')) return one;
  const two = fitText(name, 'detail', ROOM, 3.6, 3.15, 2);
  return { s: two.s, lines: dates ? [...two.lines, dates] : two.lines };
}

function placeCard(words: CardWords, detail: Detail = 2): WrapPoster {
  const { hue, colour } = posterBand(words.festivalName);
  const ink = inkOn(colour);
  // The right edge of the pole. It leans, so the cloth starts further left on the way down.
  const rx = (y: number) => LEFT - 2.6 + LEAN * (71 - y);
  const boxes = foldBoxes(words.folds, detail);
  const from = END - boxes.reduce((sum, b) => sum + b.height + GAP, 0);

  const texts: ShareText[] = [];
  const icons: SharePoster['icons'] = [];
  const ratings: WrapPoster['ratings'] = [];
  const put = (t: string, x: number, base: number, s: number, face: PosterFace, fill: string, align?: 'right') =>
    texts.push({ t, x, base, s, face, fill, ...(align && { align }) });
  const lines = (f: Fitted, base: number, step: number, face: PosterFace, fill: string, x = LEFT) =>
    f.lines.forEach((l, i) => put(l, x, base + i * step, f.s, face, fill));

  // Head: owner, festival, then the big answer in the middle of the room that is left.
  put(words.owner, LEFT, 25.6, Math.min(4.4, ROOM / em(words.owner, 'detail')), 'detail', ink);
  const festival = festivalLines(words.festivalName, words.dates);
  lines(festival, 30.8, 4.4, 'detail', ink);
  const top = 33 + (festival.lines.length - 1) * 4.4;

  const by = words.by && { name: fitText(words.by.name, 'title', ROOM, 6, 4, 2), place: fitText(words.by.place ?? '', 'detail', ROOM, 3.6, 3.15) };
  const byStep = by ? by.name.s * LINE : 0;
  const floor = from - (by ? 18 + (by.name.lines.length - 1) * byStep : 5.5);
  const label = words.label ? fitText(words.label, 'title', ROOM, 7.6, 4, 2) : null;
  const facts = words.facts ? fitText(words.facts, 'detail', ROOM, 3.6, 3.15, 2, byFact) : null;
  const labelStep = label ? label.s * LINE : 0;
  const labelHeight = label ? label.s * 0.7 + 4.6 + (label.lines.length - 1) * labelStep : 0;
  let under = labelHeight + (facts ? 6 + (facts.lines.length - 1) * 4.4 : 0);
  const room = floor - top - 5 - under;
  if (room < BIG_ROOM[detail]) return placeCard(words, (detail - 1) as Detail);

  const big = bigAnswer(words, room);
  const tail = label && words.name ? tailOf(big) : 0;
  under += tail;
  const step = big.s * (words.quote ? 1.12 : 1.02);
  const height = big.s * 0.7 + (big.lines.length - 1) * step;
  const first = top + (floor - top - height - under) / 2 + big.s * 0.7;
  const last = first + (big.lines.length - 1) * step;
  // A large digit has empty space at its left.
  lines(big, first, step, 'title', ink, words.count ? LEFT - big.s * 0.02 : LEFT);
  if (label) lines(label, last + tail + 4.6 + label.s * 0.7, labelStep, 'title', ink);
  if (facts) lines(facts, last + tail + labelHeight + 6, 4.4, 'detail', ink);
  if (by) {
    lines(by.name, from - 11 - (by.name.lines.length - 1) * byStep, byStep, 'title', ink);
    if (words.by!.place) lines(by.place, from - 5.6, 0, 'detail', ink);
  }

  // Folds: one strip each, darker on the way down.
  const strip = (fill: string, y0: number, y1: number, soft: Pick<Strip, 'k0' | 'k1'>) =>
    ({ fill, d: stripPath(rx, { top: y0, bottom: y1, a: 7, w: CLOTH_W, ...soft }) });
  const paths = [strip(colour, 11.5, from, { k1: 0.6 })];
  const tones = foldColours(hue, colour);
  let y = from + GAP;
  boxes.forEach(({ fold, rows, height: tall }, i) => {
    paths.push(strip(tones[i]!, y, y + tall, { k0: 0.6, k1: i === boxes.length - 1 ? 1.1 : 0.6 }));
    let v = y + 6.4;
    if (fold.title) {
      const note = fold.note ?? '';
      const title = fitText(fold.title, 'title', ROOM - (note ? widthOf(note, 4, ENDS) + 3 : 0), 5.2, 3.6);
      lines(title, v + 0.6, 0, 'title', WHITE);
      if (note) put(note, RIGHT, v + 1.6, 4, ENDS, WHITE, 'right');
      v += 7;
    } else v -= 1;
    for (const { row, end, name, height: rowHeight } of rows) {
      const x = LEFT + (row.must ? MUST_SIGN : 0);
      const base = v + (row.line ? 3.4 : 5.2);
      if (row.must) icons.push({ icon: 'must', x: LEFT, y: base - 4, s: 4.6, color: WHITE });
      lines(name, base, name.s * LINE, 'title', WHITE, x);
      const endX = RIGHT - widthOf(end, endSize, ENDS);
      const nameEnd = base + (name.lines.length - 1) * name.s * LINE;
      if (row.line) lines(fitText(row.line, 'detail', endX - (end ? 3 : 0) - (row.rating ? RATING_SIGN + 1.6 : 0) - x, 3.4, 3.15), nameEnd + 4.4, 0, 'detail', WHITE, x);
      if (end) put(end, RIGHT, v + 4.8, endSize, ENDS, WHITE, 'right');
      if (row.rating) ratings.push({ rating: row.rating, x: endX - RATING_SIGN - 1.6, y: v + 1, s: RATING_SIGN, color: WHITE });
      v += rowHeight;
    }
    y += tall + GAP;
  });

  const hem = foot(rx, { top: H - 20.6, bottom: H - 8, a: 1.9, w: 58 }, 40);
  paths.push({ fill: colour, d: polePath(rx, POLE, -2, H - 4) }, hem.path);
  put('Make yours at', RIGHT, hem.mid - 1.3, 3.4, 'soft', WHITE, 'right');
  put('festie.us', RIGHT, hem.mid + 4, 5.6, 'detail', WHITE, 'right');
  return { width: WIDTH, height: HEIGHT, ground: colors.bg.primary, paths, windows: windowsOf(H), icons, ratings, texts, logo: hem.logo };
}

/** The one large thing: a number on one line, a name on up to four, or a note on as many lines as fit. */
function bigAnswer({ count, name, quote }: CardWords, room: number): Fitted {
  if (count) return { s: Math.min(50, ROOM / em(count, 'title'), room / 0.72), lines: [count] };
  if (!quote) {
    for (let max = 28; max >= 6; max -= 0.5) {
      const fit = fitText(name ?? '', 'title', ROOM, max, 6, 4);
      if (fit.s * (0.7 + (fit.lines.length - 1) * 1.02) + tailOf(fit) <= room) return fit;
    }
    return fitText(name ?? '', 'title', ROOM, 6, 6, Math.max(1, Math.floor((room - 4.2) / 6.12) + 1));
  }
  const note = `“${quote}”`;
  const few = fitText(note, 'title', ROOM, 13, 13 * SHRINK, 7, wrap);
  if (!few.lines.at(-1)!.endsWith('…') && few.s * (0.7 + (few.lines.length - 1) * 1.12) <= room) return few;
  for (let s = 13 * SHRINK; ; s -= 0.2) {
    const lines = Math.max(1, Math.floor((room - s * 0.7) / (s * 1.12)) + 1);
    const out = wrap(note, s, 'title', ROOM);
    if (out.length <= lines && out.every((l) => widthOf(l, s, 'title') <= ROOM)) return { s, lines: out };
    if (s <= 4.4) return fitText(note, 'title', ROOM, s, s, lines, wrap);
  }
}

/** One code point per accented letter, so the width table and the font see the same letter. */
export const clean = (text: string | null | undefined) => (text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const cleanFolds = (folds: WrapFold[]): WrapFold[] =>
  folds.map((f) => ({ ...f, ...(f.title && { title: clean(f.title) }), rows: f.rows.map((r) => ({ ...r, name: clean(r.name), ...(r.line && { line: clean(r.line) }) })) }));
const placed = (words: CardWords) => placeCard({ ...words, festivalName: clean(words.festivalName), folds: cleanFolds(words.folds) });
/** The dates of a byline "@name · dates". */
const datesOf = (byline: string | null | undefined, handle?: string | null) => (byline ?? '').slice(handle?.length ?? 0).replace(/^ · /, '');

interface WrapCardPosterArgs {
  card: WrapCard;
  festivalName: string;
  byline?: string | null;
  /** The "@name" that opens `byline`. */
  handle?: string | null;
}

/** The small counts under the big one, without a zero and without the big one again. The folds already show the days. */
function factsOf({ stats = [], dominant, folds = [] }: WrapCard): string {
  return stats
    .filter((s) => s.value !== '0' && !dominant?.label.endsWith(s.label.toLowerCase()) && !(folds.length > 0 && /^Days?$/.test(s.label)))
    .map((s) => `${s.value} ${s.label.toLowerCase()}`)
    .join(' · ');
}

/** One card of the Festival Wrap. */
export function wrapCardPoster({ card, festivalName, byline, handle }: WrapCardPosterArgs): WrapPoster {
  const { dominant, lead, quote, owner } = card;
  // The handle is cut and the words after it are not.
  const whose = owner
    ? cut(clean([handle, owner].filter(Boolean).join(' · ')), 3.15, 'detail', ROOM)
    : handle ? cut(handle, 3.15, 'detail', ROOM, '’s festival') : 'My festival';
  return placed({
    festivalName,
    dates: datesOf(byline, handle),
    owner: whose,
    folds: card.folds ?? [],
    ...(quote
      ? { quote: clean(quote.text), by: { name: clean(card.headline), place: clean(card.place) } }
      : lead || !dominant
        ? { name: clean(lead?.name ?? card.headline), label: lead?.label }
        : { count: dominant.value, label: dominant.label, facts: factsOf(card) }),
  });
}

interface CrewWrapPosterArgs {
  crewName: string;
  festivalName: string;
  wrap: CrewWrapData;
  /** Adds what the crew spent and who paid the most. */
  showMoney: boolean;
  byline?: string | null;
}

/** The Crew Wrap. */
export function crewWrapPoster({ crewName, festivalName, wrap: data, showMoney, byline }: CrewWrapPosterArgs): WrapPoster {
  const { dominant, split: money, spender, rows } = crewPosterContent(data, { showMoney });
  return placed({
    festivalName,
    dates: datesOf(byline),
    owner: cut(clean(crewName), 3.15, 'detail', ROOM),
    count: dominant.value,
    label: dominant.label,
    // A long name is cut and the words after it are not.
    facts: [money, spender && cut(clean(spender), 3.15, 'detail', ROOM, ' paid the most')].filter(Boolean).join(DOT),
    folds: rows.length > 0 ? [{ rows }] : [],
  });
}
