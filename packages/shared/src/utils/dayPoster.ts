import { festieNameArt } from '../brand/festieMark';
import { clockHead, foldColours, paleFolds, polePath, reach, stripPath, tagPath, type Strip } from '../brand/clothStrips';
import { LEAN } from '../brand/cloth';
import { PRIORITY_LABEL } from '../constants/config';
import { colors } from '../tokens/colors';
import { colorsDaylight } from '../tokens/colorsDaylight';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { detectConflicts } from './conflicts';
import { posterBand } from './festivalTint';
import { artistDisplayName, formatTimeParts } from './format';
import { balancedRanges, inkOn } from './lockscreenModel';
import { em, POSTER_FACES, widestAct, widestWord, widthOf, wrap, wrapName, type PosterFace } from './posterType';
import { byStartTime, fmtDurationMinutes, formatDayChip } from './scheduleFormat';
import { festivalStartMinutes } from './setStatus';

/**
 * One flag carries one day: lock screen, Story and print page. Pure. The first strip has the festival's colour
 * and holds the day; the strips below are the parts of the day, each darker. Every number is in u (1u = 1% of
 * the width) and text is placed by its baseline, so web and mobile draw the same picture with one small loop.
 */
export type PosterFormat = 'lockscreen' | 'story' | 'print';
export type PosterPick = 'must' | 'want' | 'maybe';

interface PosterRow {
  id: string;
  /** Festival-day minutes: 00:30 is 1470. */
  start: number;
  time: string;
  period: string;
  /** "9:30", or '' without an end time. */
  endTime: string;
  name: string;
  stage: string;
  pick: PosterPick;
  /** Crew mode: "with JR, SK +2" or "just you". */
  crew?: string;
}

/** What one picture says. Make it with `dayPosterInput`. */
export interface PosterInput {
  format: PosterFormat;
  width: number;
  height: number;
  festival: string;
  separator?: string;
  /** "Saturday", "Nov 6", and the calendar day after it: "Sun, Nov 7". */
  day: string;
  date: string;
  nextDay: string;
  /** "Maya’s picks" or "My picks". Story and print only: a lock screen never names its owner. */
  owner: string;
  /** Lock screen: "Must-sees" or "Picks + crew"; '' for plain picks. */
  label?: string;
  rows: PosterRow[];
  /** Pairs of row ids that overlap, from detectConflicts. */
  clashes: { a: string; b: string; minutes: number }[];
  /** "+2 picks have no set time yet", '' when there is nothing to say. */
  note?: string;
  /** Lock screen: "Saved Nov 6, 12:40 PM". */
  saved?: string;
  /** Lock screen: where the header may start, as a share of the height (LOCKSCREEN_ZONES). */
  top?: number;
  /** Lock screen only: a Story is always dark, and a print page always white. */
  theme?: 'dark' | 'light';
  /** Lock screen, full day and stages: draw the head and the name only. The grid starts at `gridTop`. */
  grid?: boolean;
  /** Above a grid that has little height (big clock): a lower head, closer to the grid. */
  lowHead?: boolean;
  /** Every row of the day when `rows` is one page of it, so a clash with a set on the other picture is still told. */
  dayRows?: PosterRow[];
}

/** One line of text. `x` is its left edge, right edge or centre, as `align` says; `base` is its baseline. */
export interface PosterText {
  t: string;
  x: number;
  base: number;
  s: number;
  face: PosterFace;
  fill: string;
  align?: 'right' | 'center';
}

export interface PosterIcon {
  icon: PosterPick | 'clash';
  x: number;
  y: number;
  s: number;
  color: string;
  /** Filled, else outlined. */
  solid: boolean;
}

/** Everything to draw, in this order: ground, sheet, windows with all paths, bars, icons, texts, logo. */
export interface PosterModel {
  width: number;
  height: number;
  ground: string;
  /** Light lock screen: white below `y`, so the clock keeps its dark ground. */
  sheet: { y: number; color: string } | null;
  paths: { fill: string; d: string }[];
  /** The cloth is drawn through these windows, because Android fails on one tall Svg. */
  windows: { y: number; h: number }[];
  bars: { x: number; y: number; w: number; h: number; color: string }[];
  icons: PosterIcon[];
  texts: PosterText[];
  /** Fills of the name: the Stage palette, the Daylight palette, or '#0a0a0a' for both parts ('one'). */
  logo: { x: number; y: number; width: number; height: number; ink: 'stage' | 'daylight' | 'one' };
  /** True when the rows do not fit at a readable size: split the day, or drop rows. */
  over: boolean;
  /** First free u under the head strip. */
  gridTop: number;
  /** Ids of the sets on this picture. */
  setIds: string[];
}

// ---- numbers ------------------------------------------------------------

/** Festival-day minutes at which the afternoon, evening, night and after-midnight folds end. */
const FOLD_ENDS = [17 * 60, 21 * 60, 24 * 60, Infinity];
const AFTER_MIDNIGHT = 3;
const WINDOW_U = 52;
/** A strip this long flies out of the page. */
const CLOTH_W = 108;

interface Spec {
  left: number;
  right: number;
  pole: number;
  /** Smallest text; smallest name on a picture with one line and with two lines per set. */
  floor: number;
  oneMin: number;
  twoMin: number;
  /** Largest name by row kind. */
  max: Record<Kind, number>;
  /** Wave height, tight to loose. */
  wave: [number, number];
  gap: number;
  /** Top edge of the flag. */
  top: number;
}
const SPEC: Record<PosterFormat, Spec> = {
  lockscreen: {
    left: 8.5, right: 5.5, pole: 6.2, floor: 3.15, oneMin: 4.2, twoMin: 4.9,
    max: { hero: 15, two: 8, one: 6 }, wave: [2.2, 6], gap: 1, top: 15,
  },
  story: {
    left: 13.5, right: 6, pole: 5.4, floor: 3.15, oneMin: 3.4, twoMin: 4.1,
    max: { hero: 18, two: 8.4, one: 5.4 }, wave: [2.6, 7], gap: 1.2, top: 11.5,
  },
  print: {
    left: 13, right: 6, pole: 4.6, floor: 2.3, oneMin: 2.35, twoMin: 3.1,
    max: { hero: 14, two: 6, one: 3.6 }, wave: [1.4, 5], gap: 0.9, top: 5,
  },
};
/**
 * A print page draws this many sets whatever their names are: its rows get smaller type (2u is 12 pt on A4) before a
 * set is left out.
 */
const PRINT_SETS = 24;
const SMALL_PRINT = [2, 1.6];
/** Left edge of the head text above a grid. */
const GRID_LEFT = 7.4;
/** Space between the top edge of the flag and the head text, for a head that starts near the top of the page. */
const HEAD_CLEAR = 9;

// ---- one set ------------------------------------------------------------

/** How a set is drawn: each part on its own line (1 or 2 picks), on two lines, or on one line. */
type Kind = 'hero' | 'two' | 'one';

type Item =
  | { k: 'text'; t: string; x: number; y: number; s: number; face: PosterFace }
  | { k: 'icon'; icon: PosterPick; x: number; y: number; s: number }
  | { k: 'tag'; t: string; x: number; y: number; s: number; solid: boolean };
type Box = [left: number, right: number, top: number, bottom: number];

const tagWidth = (t: string, s: number, solid: boolean) => s * (solid ? 2 : 1.05) + widthOf(t, s, 'strong');
/** `y` of a text and of a tag is its baseline. */
function boxOf(it: Item): Box {
  if (it.k === 'icon') return [it.x, it.x + it.s, it.y, it.y + it.s];
  if (it.k === 'tag') {
    const right = it.x + tagWidth(it.t, it.s, it.solid);
    return it.solid ? [it.x, right, it.y - it.s * 1.04, it.y + it.s * 0.34] : [it.x, right, it.y - it.s * 0.75, it.y + it.s * 0.22];
  }
  return [it.x, it.x + widthOf(it.t, it.s, it.face), it.y - POSTER_FACES[it.face].cap * it.s, it.y + it.s * 0.22];
}

/** With more clashes than this, the tags lose their bar: a page of bars shouts over the names. */
const SOLID_TAGS = 4;

/** Sizes that all rows share: width of the time column, time, AM/PM, details, and width of the stage column. */
interface Cols {
  time: number;
  T: number;
  P: number;
  D: number;
  stage: number;
}
/** One set, laid out from the top of its capitals. `full` is the share of its wanted size the name got. */
interface Laid {
  items: Item[];
  bottom: number;
  lines: number;
  nameLines: number;
  mid: number;
  full: number;
}
interface Ctx {
  spec: Spec;
  right: number;
  separator: string;
  tags: Map<string, string>;
  solidTags: boolean;
  nextDay: string;
  note: string;
  laid: Map<string, Laid>;
  cols: Map<string, Cols | null>;
}

/** The fit tries many sizes, and most sets look the same in many tries: keep them, or a phone needs seconds. */
function kept<T>(map: Map<string, T>, key: string, make: () => T): T {
  if (!map.has(key)) map.set(key, make());
  return map.get(key)!;
}

/** The size that needs the fewest lines, giving back at most a fifth of the wanted size. */
function fitName(r: PosterRow, kind: Kind, want: number, room: number, ctx: Ctx): { size: number; lines: string[] } {
  const { spec, separator } = ctx;
  const floors: Record<Kind, number> = {
    hero: spec.floor,
    two: spec.twoMin * 0.86,
    one: Math.max(spec.floor, spec.oneMin * (spec.floor < 3 ? 1 : 0.9)),
  };
  const floor = floors[kind];
  const oneAct = room / widestAct(r.name, r.pick, separator);
  const oneWord = room / widestWord(r.name, r.pick);
  // One huge set may take two lines ("Above & / Beyond"). In a list, and for a B2B, a line never breaks inside one artist.
  const huge = kind === 'hero' && widestAct(r.name, r.pick, separator) === em(r.name, r.pick);
  const whole = (huge || oneAct < floor ? oneWord : oneAct) * 0.999;
  let size = want;
  let lines: string[] = [];
  const last = Math.min(whole, Math.max(floor, want * 0.8)) - 1e-6;
  // In a list a name gives back more before it takes a third line, down to the smallest text size.
  for (let s = Math.min(want, whole); s >= last || (kind !== 'hero' && lines.length > 2 && s >= spec.floor); s -= want * 0.025) {
    const tried = wrapName(r.name, s, r.pick, room, separator);
    if (!lines.length || tried.length < lines.length) {
      size = s;
      lines = tried;
    }
  }
  return { size, lines };
}

function layRow(r: PosterRow, kind: Kind, N: number, M: number, c: Cols, ctx: Ctx): Laid {
  const { spec, right } = ctx;
  const items: Item[] = [];
  const nx = kind === 'hero' ? spec.left : spec.left + c.time;
  const room = right - nx;
  const want = kind !== 'hero' && r.pick === 'must' ? M : N;
  const { size, lines } = fitName(r, kind, want, room, ctx);
  const text = (t: string, x: number, y: number, s: number, face: PosterFace) => items.push({ k: 'text', t, x, y, s, face });

  const first = kind === 'hero' ? 0.703 * c.T + N * 0.26 + 0.672 * size : Math.max(0.672 * size, 0.703 * c.T);
  const timeBase = kind === 'hero' ? 0.703 * c.T : first;
  text(r.time, spec.left, timeBase, c.T, 'time');
  if (r.period) text(r.period, spec.left + widthOf(r.time, c.T, 'time') + c.T * 0.13, timeBase, c.P, 'detail');
  lines.forEach((t, i) => text(t, nx, first + i * size * 1.04, size, r.pick));

  // What follows the name: stage, the pick as icon (and word), who else goes, the clash. Each part stays whole.
  const D = c.D;
  const icon = D * 1.08;
  const gap = D * 0.85;
  const tag = ctx.tags.get(r.id);
  let y = first + (lines.length - 1) * size * 1.04;
  let x = nx + widthOf(lines.at(-1)!, size, r.pick);
  let used = lines.length;
  const down = () => {
    const underName = size * (kind === 'hero' ? 0.3 : 0.2) + D * (tag && ctx.solidTags ? 1.2 : 0.98);
    const underPart = size * 0.2 + D * (tag && ctx.solidTags ? 1.2 : 0.98);
    if (kind !== 'one' && used === lines.length) y += underName;
    else y += Math.max(D * 1.42, used === lines.length ? underPart : 0);
    x = nx;
    used += 1;
  };
  const place = (w: number, draw: (x: number) => void) => {
    if (x > nx && x + gap + w > right) down();
    const at = x > nx ? x + gap : x;
    draw(at);
    x = at + w;
  };
  const drawPick = (at: number) => items.push({ k: 'icon', icon: r.pick, x: at, y: y - 0.35 * D - icon / 2, s: icon });
  const placeText = (t: string, face: PosterFace) => place(widthOf(t, D, face), (at) => text(t, at, y, D, face));
  /** The stage, with the pick icon before it when `lead` leaves room for one. */
  const placeStage = (lead: number, face: PosterFace) => {
    const parts = widthOf(r.stage, D, face) + lead > room ? wrap(r.stage, D, face, room - lead) : [r.stage];
    parts.forEach((t, i) => {
      const before = i ? 0 : lead;
      place(widthOf(t, D, face) + before, (at) => {
        if (before) drawPick(at);
        text(t, at + before, y, D, face);
      });
    });
  };
  const placePickWord = () => {
    const word = pickWord(r.pick);
    place(icon * 1.22 + widthOf(word, D, 'detail'), (at) => {
      drawPick(at);
      text(word, at + icon * 1.22, y, D, 'detail');
    });
  };

  if (kind === 'one') {
    if (r.stage) placeStage(icon * 1.25, 'detail');
    else place(icon, drawPick);
  } else if (kind === 'hero') {
    down();
    if (r.stage) {
      placeStage(0, 'strong');
      down();
    }
    placePickWord();
    if (r.endTime) placeText(`until ${r.endTime}`, 'detail');
  } else {
    down();
    const second = y;
    if (r.stage) {
      placeStage(0, 'detail');
      if (c.stage && y === second) x = Math.max(x, nx + c.stage);
    }
    placePickWord();
    if (r.endTime) text(`to ${r.endTime}`, spec.left, lines.length > 1 ? first + c.T * 0.2 + D * 0.98 : second, D, 'detail');
  }
  if (r.crew) placeText(r.crew, 'soft');
  if (tag) {
    const solid = ctx.solidTags;
    const left = right - x - gap;
    const brief = tag.replace(/^.* clash/, 'Clash');
    // On a one-line set the minutes give way before the tag takes a line of its own. They also give way when the tag
    // is wider than its own line, and then the other set's time still tells how long the two overlap.
    const short = kind === 'one' && brief === 'Clash' && tagWidth(tag, D, solid) > left && tagWidth(brief, D, solid) <= left;
    const t = short || tagWidth(tag, D, solid) > room ? brief : tag;
    const w = tagWidth(t, D, solid);
    place(w, (at) => {
      // A bar is taller than its text, so on a line of its own it stands a little lower.
      if (at === nx && solid) y += D * 0.24;
      // Beside a wide time column even the short words can be too wide: then the tag starts under the time.
      items.push({ k: 'tag', t, x: w > room ? spec.left : at, y, s: D, solid });
    });
  }
  const bottom = Math.max(...items.map((it) => boxOf(it)[3] + (it.k === 'tag' && it.solid ? 0.35 : 0)));
  return { items, bottom, lines: used, nameLines: lines.length, mid: first - 0.35 * c.T, full: size / want };
}

const PICK_PRIORITY: Record<PosterPick, Priority> = { must: 'must', want: 'want-to-see', maybe: 'maybe' };
const pickWord = (pick: PosterPick) => PRIORITY_LABEL[PICK_PRIORITY[pick]];

// ---- all sets -----------------------------------------------------------

/** One part of the day: a strip of cloth with its sets. */
interface Fold {
  part: number;
  top: number;
  bottom: number;
}
interface Flow {
  kind: Kind;
  N: number;
  M: number;
  a: number;
  folds: Fold[];
  items: { it: Item; part: number }[];
  /** Middle of each row's time, for the clash bars. */
  mids: number[];
  from: number;
  end: number;
  /** Lines beyond the usual number of the kind, and the mean share of the wanted size, over all rows. */
  extra: number;
  full: number;
  /** Names of three lines or more. */
  tall: number;
}
interface Space {
  a: number;
  clear: number;
  rowGap: number;
}
interface Page {
  rows: PosterRow[];
  ctx: Ctx;
  /** Where the rows start and end, and where 1 or 2 sets end. */
  from: number;
  to: number;
  heroTo: number;
  /** Right edge of the pole at a height. */
  rx: (y: number) => number;
}

const partOf = (r: PosterRow) => FOLD_ENDS.findIndex((end) => r.start < end);

function columnsOf(rows: PosterRow[], kind: Kind, N: number, ctx: Ctx): Cols | null {
  return kept(ctx.cols, `${kind} ${N}`, () => columns(rows, kind, N, ctx));
}
/** Null when the names would get too little width. */
function columns(rows: PosterRow[], kind: Kind, N: number, { spec, right }: Ctx): Cols | null {
  if (kind === 'hero') {
    const T = N * 1.02;
    return { time: 0, T, P: Math.max(spec.floor, T * 0.42), D: Math.max(spec.floor, Math.min(N * 0.44, spec.floor * 1.7)), stage: 0 };
  }
  const T = N * 1.06;
  const P = Math.max(spec.floor, N * 0.54);
  let D = Math.max(spec.floor, Math.min(N * 0.68, spec.floor * 1.35));
  const clock = (r: PosterRow) => widthOf(r.time, T, 'time') + (r.period ? T * 0.13 + widthOf(r.period, P, 'detail') : 0);
  const time = Math.max(...rows.map(clock)) + N * 0.5;
  const room = right - spec.left - time;
  if (room < 30) return null;
  let stage = 0;
  if (kind === 'two') {
    const under = Math.max(0.1, ...rows.map((r) => (r.endTime ? em(`to ${r.endTime}`, 'detail') : 0)));
    D = Math.max(spec.floor, Math.min(D, (time - N * 0.3) / under));
    // Stage and rating share one line when a slightly smaller size allows it.
    const line = Math.max(...rows.map((r) => (r.stage ? em(r.stage, 'detail') + 0.85 : 0) + 1.35 + em(pickWord(r.pick), 'detail')));
    if (room / line >= spec.floor) D = Math.min(D, room / line);
    const widest = Math.max(...rows.map((r) => widthOf(r.stage, D, 'detail')));
    if (widest + D * 4.4 < room * 0.8) stage = widest;
  }
  return { time, T, P, D, stage };
}

/** Lays all rows out at one size, strip after strip. Null when they pass `limit`. */
function flow(page: Page, kind: Kind, N: number, M: number, { a, clear, rowGap }: Space, limit = Infinity): Flow | null {
  const { rows, ctx, rx } = page;
  const { spec } = ctx;
  const c = columnsOf(rows, kind, N, ctx);
  if (!c) return null;
  const from = page.from + a * 0.5;
  const out: Flow = { kind, N, M, a, folds: [], items: [], mids: [], from, end: from, extra: 0, full: 0, tall: 0 };
  const usual = { hero: 0, two: 2, one: 1 }[kind];
  const parts = [...new Set(rows.map(partOf))];
  for (const [p, part] of parts.entries()) {
    const top = out.end + spec.gap;
    if (top > limit) return null;
    const mine = rows
      .filter((r) => partOf(r) === part)
      .map((r) => kept(ctx.laid, `${r.id} ${kind} ${N} ${r.pick === 'must' ? M : ''}`, () => layRow(r, kind, N, M, c, ctx)));
    /** The highest place where these boxes stay clear of the wave above them. */
    const under = (boxes: Box[]) => Math.max(...boxes.map(([x0, x1, y0]) => top + reach(rx(top), CLOTH_W, a, x0, x1, 1) + clear - y0));
    let at = under(mine[0]!.items.map(boxOf));
    if (part === AFTER_MIDNIGHT) {
      const s = kind === 'hero' ? c.D : Math.max(spec.floor, c.D * 0.96);
      const label: Item = { k: 'text', t: dotted('After midnight', ctx.nextDay), x: spec.left, y: 0, s, face: 'strong' };
      const base = under([boxOf(label)]);
      out.items.push({ it: { ...label, y: base }, part });
      at = Math.max(at, base + s * 0.3 + Math.max(N * 0.3, 1));
    }
    mine.forEach((r, i) => {
      for (const it of r.items) out.items.push({ it: { ...it, y: it.y + at }, part });
      out.mids.push(at + r.mid);
      out.full += r.full / rows.length;
      out.extra += r.lines - usual;
      if (r.nameLines > 2) out.tall += 1;
      if (i < mine.length - 1) at += r.bottom + rowGap;
    });
    let tail = mine.at(-1)!.items.map((it) => boxOf({ ...it, y: it.y + at }));
    if (ctx.note && p === parts.length - 1) {
      const y = at + mine.at(-1)!.bottom + rowGap + spec.floor * 0.7;
      // Hidden picks and picks without a time together can be wider than the page: then each gets its own line.
      const lines = widthOf(ctx.note, spec.floor, 'soft') <= ctx.right - spec.left ? [ctx.note] : ctx.note.split(' · ');
      const notes = lines.map((t, i): Item => ({ k: 'text', t, x: spec.left, y: y + i * spec.floor * 1.3, s: spec.floor, face: 'soft' }));
      for (const it of notes) out.items.push({ it, part });
      tail = notes.map(boxOf);
    }
    const lowest = Math.max(...tail.map((b) => b[3]));
    const bottom = Math.max(...tail.map(([x0, x1, , y1]) => y1 + reach(rx(lowest), CLOTH_W, a, x0, x1, -1) + clear));
    if (bottom > limit) return null;
    out.folds.push({ part, top, bottom });
    out.end = bottom;
  }
  return out;
}

/**
 * All Must names share one size, so size tells the rating and not the length of a name. A name that would hold
 * the others back below 1.04 shrinks alone, and then the others stay within 1.25.
 */
function mustSize({ rows, ctx }: Page, kind: Kind, N: number, ratio: number): number {
  const time = columnsOf(rows, kind, N, ctx)?.time ?? 0;
  const fits = rows
    .filter((r) => r.pick === 'must')
    .map((r) => (ctx.right - ctx.spec.left - time) / widestAct(r.name, 'must', ctx.separator));
  const held = fits.filter((v) => v >= N * 1.04);
  return Math.min(N * (held.length < fits.length ? Math.min(ratio, 1.25) : ratio), ...held);
}

const TIGHT_GAP: Record<Kind, number> = { hero: 0.8, two: 0.6, one: 0.32 };
const MUST_RATIOS = [1.5, 1.35, 1.2, 1.1, 1];

/** The best type for one kind of row, on the tightest spacing; null when even the smallest does not fit. */
function largest(page: Page, kind: Kind, to: number): { flow: Flow; space: Space } | null {
  const { rows, from, ctx } = page;
  const { spec } = ctx;
  const min = { hero: spec.max.hero * 0.5, two: spec.twoMin, one: spec.oneMin }[kind];
  /** One size on the tightest spacing. */
  const attempt = (N: number, M: number) => {
    const space = { a: spec.wave[0], clear: Math.max(0.7, N * 0.16), rowGap: N * TIGHT_GAP[kind] };
    const tried = flow(page, kind, N, M, space, to);
    return tried && { flow: tried, space };
  };
  // A full day is asked again with one set less until it fits, so a page with too many sets must fail at once.
  if (!attempt(min, mustSize(page, kind, min, 1))) return null;
  const steps = Math.ceil((spec.max[kind] - min) / 0.1 - 1e-6);
  const mixed = rows.some((r) => r.pick === 'must') && rows.some((r) => r.pick !== 'must');
  let best: { score: number; flow: Flow; space: Space } | null = null;
  for (const ratio of mixed && kind !== 'hero' ? MUST_RATIOS : [1]) {
    for (let i = 0; i <= steps; i++) {
      const N = Math.max(min, spec.max[kind] - i * 0.1);
      // Even with every set on one line, this size is too tall.
      if (kind !== 'hero' && from + rows.length * N * (kind === 'one' ? 1 : 1.25) > to + N) continue;
      const M = mixed ? mustSize(page, kind, N, ratio) : N;
      const tried = attempt(N, M);
      if (!tried) continue;
      // A little smaller beats a name in one more line, and beats names that had to shrink; a larger Must counts,
      // but less than size for all.
      // A name of three lines in a list is worth up to a fifth of the size of all.
      const tall = kind === 'hero' ? 1 : 0.8 ** tried.flow.tall;
      const score = N * (M / N) ** 0.45 * (1 - 0.03 * tried.flow.extra) * tried.flow.full ** 1.5 * tall;
      if (!best || score > best.score) best = { score, ...tried };
      if (best.score > N * ratio ** 0.45) break;
    }
  }
  return best;
}

/** The largest type that fits the page, with the space that is left in the gaps between the sets and in the wave. */
function solve(page: Page): Flow | null {
  const { wave } = page.ctx.spec;
  const { heroTo, to } = page;
  const few = [['hero', heroTo], ['two', heroTo], ['one', heroTo]] as const;
  // One or two sets go below `heroTo` only when no kind of row fits above it.
  for (const [kind, limit] of [...(page.rows.length <= 2 ? few : []), ['two', to], ['one', to]] as const) {
    const best = largest(page, kind, limit);
    if (!best) continue;
    const { space } = best;
    let result = best.flow;
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 12; i++) {
      const k = i ? (lo + hi) / 2 : 1;
      const loose = {
        a: space.a + (wave[1] - space.a) * k,
        clear: space.clear * (1 + k * (kind === 'hero' ? 4 : 1.5)),
        rowGap: space.rowGap * (1 + k * 2.6),
      };
      const tried = flow(page, kind, result.N, result.M, loose, limit);
      if (tried) {
        result = tried;
        lo = k;
        if (k === 1) break;
      } else hi = k;
    }
    return result;
  }
  return null;
}

/** The clash words of each set that starts while an earlier pick still plays, and the rows joined to the row above. */
function clashTags(page: PosterRow[], clashes: PosterInput['clashes'], rows: PosterRow[]) {
  const at = new Map(rows.map((r, i) => [r.id, i]));
  const tags = new Map<string, string>();
  const links: number[] = [];
  rows.forEach((r, i) => {
    const earlier = clashes.flatMap((c) => {
      const j = at.get(c.a === r.id ? c.b : c.b === r.id ? c.a : '');
      return j !== undefined && j < i ? [{ j, minutes: c.minutes }] : [];
    });
    if (!earlier.length) return;
    const worst = earlier.reduce((a, b) => (b.minutes > a.minutes || (b.minutes === a.minutes && b.j > a.j) ? b : a));
    const other = rows[worst.j]!;
    const shown = page.indexOf(r);
    const partner = worst.j === i - 1 && shown > 0 ? '' : ` with ${[other.time, other.period].filter(Boolean).join(' ')}`;
    tags.set(r.id, `${fmtDurationMinutes(worst.minutes)} clash${partner}`);
    if (shown > 0 && earlier.some((e) => e.j === i - 1)) links.push(shown);
  });
  return { tags, links };
}

// ---- the picture --------------------------------------------------------

const dotted = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');
/** Letters that reach below the line push the next line down a little. */
const DESCENDER = /[gjpqy]/;
/** A day label too long for this size wraps. */
const DAY_MIN = 4;
/** A lock screen may make the day label this small to keep other words beside it: a line under it takes height from the sets. */
const GRID_DAY_MIN = 4.8;
const NO_OWNER = 'My picks';

type Put = (t: string, x: number, base: number, s: number, face: PosterFace, align?: PosterText['align']) => void;

/** The title: whose plan, the day, the festival and the date. Returns the last baseline. */
function drawHead(input: PosterInput, spec: Spec, page: { n: number; of: number } | undefined, put: Put): number {
  const right = 100 - spec.right;
  const room = right - spec.left;
  /** Text as large as the room allows, from `max` down to `min`; then it wraps. Returns the last baseline. */
  const block = (t: string, base: number, max: number, min: number, face: PosterFace, line = 1.2, x = spec.left) => {
    const s = Math.max(min, Math.min(max, room / em(t, face)));
    const lines = widthOf(t, s, face) <= room + 1e-6 ? [t] : wrap(t, s, face, room);
    lines.forEach((l, i) => put(l, x, base + i * s * line, s, face));
    return base + (lines.length - 1) * s * line;
  };
  const daySize = (max: number) => Math.max(DAY_MIN, Math.min(max, room / em(input.day, 'title')));
  const festival = dotted(input.festival, input.date);

  if (input.format === 'lockscreen') {
    const top = ((input.height / input.width) * 100) * (input.top ?? 0.38);
    const few = !input.grid && input.rows.length <= 3;
    const tail = dotted(page && page.of > 1 ? `${page.n} of ${page.of}` : '', input.label);
    const sub = dotted(festival, tail);
    const S = few ? 4 : input.lowHead ? 3.15 : 3.4;
    const beside = (room - widthOf(sub, 3.3, 'strong') - 3) / em(input.day, 'title');
    const isBeside = !few && beside >= (input.grid ? GRID_DAY_MIN : 6);
    if (input.lowHead && !isBeside) {
      // Two small lines beside the day take less height than a line under it.
      const lines = [input.festival, dotted(input.date, tail)];
      const size = 3.15;
      const day = Math.min(7, (room - Math.max(...lines.map((t) => widthOf(t, size, 'strong'))) - 3) / em(input.day, 'title'));
      if (day >= GRID_DAY_MIN) {
        const first = top + size * 0.703;
        const last = first + size * 1.16;
        lines.forEach((t, i) => put(t, right, i ? last : first, size, 'strong', 'right'));
        put(input.day, spec.left - day * 0.03, last - (DESCENDER.test(input.day) ? day * 0.16 : 0), day, 'title');
        return last;
      }
    }
    // A line that is too long gives its end to the line of the day, and the day label gets smaller to make room for it.
    // In a low head a day label with a line under it is always small: the names in the grid need the height.
    const besideTail = (room - widthOf(tail, 3.3, 'strong') - 3) / em(input.day, 'title');
    const isTailUp = !isBeside && !!tail && widthOf(sub, 3.15, 'strong') > room && besideTail >= GRID_DAY_MIN;
    const underDay = Math.min(daySize(few ? 11 : 7.4), input.lowHead ? GRID_DAY_MIN : isTailUp ? besideTail : Infinity);
    const s = isBeside ? Math.min(input.lowHead ? 7 : 8, beside) : underDay;
    const y = block(input.day, top + s * 0.68, s, s, 'title', 1.05, spec.left - s * 0.03);
    if (isBeside) {
      put(sub, right, y, 3.3, 'strong', 'right');
      return y + (DESCENDER.test(input.day) ? s * 0.16 : 0);
    }
    if (isTailUp) put(tail, right, y, 3.3, 'strong', 'right');
    return block(isTailUp ? festival : sub, y + S * (input.lowHead ? 1.25 : 1.45), S, 3.15, 'strong');
  }

  const story = input.format === 'story';
  const own = story ? 4.2 : 3;
  const S = story ? 4 : 3;
  // A name can wrap between its words. A single word that is too wide even at the smallest size would leave the page.
  const owner = widestWord(input.owner, 'strong') * spec.floor <= room ? input.owner : NO_OWNER;
  let y = block(owner, (story ? 23.4 : 9.3) + own * 0.72, own, spec.floor, 'strong');
  const s = daySize(story ? 13.4 : input.rows.length > 14 ? 7 : 9);
  y = block(input.day, y + s * 0.68 + (story ? 2.6 : 1.9), s, s, 'title', 1.05, spec.left - s * 0.035);
  y += s * (DESCENDER.test(input.day) ? 0.2 : 0.06) + S * 1.12;
  if (!input.date || widthOf(festival, S * 0.86, 'strong') <= room) return block(festival, y, S, input.date ? S * 0.86 : spec.floor, 'strong');
  y = block(input.festival, y, S, spec.floor, 'strong') + S * 1.25;
  put(input.date, spec.left, y, S, 'strong');
  return y;
}

/** Place of the Festie name, and on Story and print the short aqua strip that carries it. */
function placeName(format: PosterFormat, H: number, spec: Spec, light: boolean, key: boolean) {
  const at = (width: number, x: number, middle: number, ink: PosterModel['logo']['ink']) => {
    const height = width / festieNameArt(colors).aspect;
    return { x, y: middle - height / 2, width, height, ink };
  };
  // On a lock screen the name stands between the torch and camera buttons.
  if (format === 'lockscreen') return { logo: at(35, 32.5, H * 0.918, light ? 'daylight' : 'stage'), hem: null };
  const hem: Strip =
    format === 'story'
      ? { top: H - 20.6, bottom: H - 8, a: 1.9, w: key ? 51.5 : 58, cut: true }
      : { top: H - 14.2, bottom: H - 4.6, a: 1.4, w: 50, cut: true };
  const width = format === 'print' ? 31 : key ? 35 : 40;
  return { logo: at(width, spec.left - 0.062 * width, (hem.top + hem.bottom) / 2, 'one'), hem };
}

/** Right of the name on Story and print: the key when the rows show icons only, and where to make a plan. */
function drawInvite(format: PosterFormat, middle: number, key: PosterPick[], ink: string, floor: number, right: number, put: Put): PosterIcon[] {
  const story = format === 'story';
  if (!key.length) {
    put('Make yours at', right, middle - (story ? 1.3 : 0.9), story ? 3.4 : 2.5, 'detail', 'right');
    put('festie.us', right, middle + (story ? 4 : 2.8), story ? 5.6 : 4, 'strong', 'right');
    return [];
  }
  const base = middle - floor * 0.55;
  let x = right;
  const icons = [...key].reverse().map((pick): PosterIcon => {
    x -= widthOf(pickWord(pick), floor, 'detail');
    put(pickWord(pick), x, base, floor, 'detail');
    x -= floor * 1.3;
    const icon = { icon: pick, x, y: base - floor * 0.89, s: floor * 1.08, color: ink, solid: pick === 'must' };
    x -= floor * 0.7;
    return icon;
  });
  put('Make yours at festie.us', right, middle + floor * 1.2, floor * (story ? 1 : 1.1), 'strong', 'right');
  return icons;
}

/** Windows end on whole pixels, so two neighbours leave no seam. */
function windowsOver(bottom: number, px: number): PosterModel['windows'] {
  const pieces = Math.ceil(bottom / WINDOW_U);
  const cuts = Array.from({ length: pieces + 1 }, (_, i) => Math.round((bottom * px * i) / pieces) / px);
  return cuts.slice(1).map((c, i) => ({ y: cuts[i]!, h: c - cuts[i]! }));
}

/**
 * One picture. `over` says that the rows do not fit; `lockscreenPosters` and `onePoster` then split or drop them.
 * `smallest` replaces the smallest text size of the rows.
 */
export function posterModel(input: PosterInput, page?: { n: number; of: number }, smallest?: number): PosterModel {
  const { format, width, height, rows, grid } = input;
  const H = (height / width) * 100;
  const lock = format === 'lockscreen';
  const light = format === 'print' || (lock && input.theme === 'light');
  // Without a clock to hold, the head strip flies out of the top of the page.
  const flagTop = lock ? Math.min(SPEC.lockscreen.top, H * (input.top ?? 0.38) - HEAD_CLEAR) : SPEC[format].top;
  const spec: Spec = { ...SPEC[format], top: flagTop, ...(grid && { left: GRID_LEFT }) };
  const right = 100 - spec.right;
  const { hue, colour } = posterBand(input.festival);
  const head = lock ? clockHead(hue) : colour;
  const folds = light ? paleFolds(colour) : foldColours(hue, head);
  const ink = light ? colorsDaylight.text.primary : '#ffffff';
  const texts: PosterText[] = [];
  const writer = (fill: string): Put => (t, x, base, s, face, align) => texts.push({ t, x, base, s, face, fill, ...(align && { align }) });

  const from = drawHead(input, spec, page, writer(inkOn(head))) + 1.5;
  const rx = (y: number) => spec.left - 2.6 + LEAN * (from + 2 - y);
  const to = lock ? H * 0.884 : H - (format === 'story' ? 22.8 : 16.2);
  const { tags, links } = clashTags(rows, input.clashes, input.dayRows ?? rows);
  const rowSpec: Spec = smallest ? { ...spec, floor: smallest, oneMin: smallest } : spec;
  const ctx: Ctx = {
    spec: rowSpec, right, tags,
    separator: input.separator || 'b2b',
    solidTags: tags.size <= SOLID_TAGS,
    nextDay: input.nextDay,
    note: input.note ?? '',
    laid: new Map(),
    cols: new Map(),
  };
  // One or two sets on a lock screen stay above the first notification.
  const sheetOf: Page = { rows, ctx, from, to, heroTo: lock ? H * 0.785 : to, rx };
  const { lowHead } = input;
  const emptyFrom = from + (lowHead ? 0 : 1.5);
  const empty: Flow = { kind: 'one', N: 0, M: 0, a: lowHead ? spec.wave[0] : 3, folds: [], items: [], mids: [], from: emptyFrom, end: emptyFrom, extra: 0, full: 1, tall: 0 };
  const solved = rows.length && !grid ? solve(sheetOf) : empty;
  // A day that does not fit is still drawn (at the smallest size), so an export never fails.
  const f = solved ?? flow(sheetOf, 'one', rowSpec.oneMin, rowSpec.oneMin, { a: spec.wave[0], clear: 0.75, rowGap: 1 }) ?? empty;
  const end = grid ? to : Math.max(f.end, to - f.a * 0.5);
  if (f.folds.length) f.folds.at(-1)!.bottom = end;

  const half = spec.gap / 2;
  const headStrip: Strip = { top: spec.top, bottom: f.from, a: f.a, w: CLOTH_W, ...(f.folds.length > 0 && { k1: half }) };
  const paths = [
    { fill: head, d: stripPath(rx, headStrip) },
    ...f.folds.map(({ part, top, bottom }, i) => ({
      fill: folds[part]!,
      d: stripPath(rx, { top, bottom, a: f.a, w: CLOTH_W, k0: half, ...(i < f.folds.length - 1 && { k1: half }) }),
    })),
  ];
  // The white sheet of a light lock screen starts on the wave of the head strip, not on a straight line.
  if (lock && light) paths.unshift({ fill: '#ffffff', d: stripPath(rx, { top: f.from, bottom: f.from + f.a * 1.4, a: f.a, w: CLOTH_W, k0: 0.5 }) });
  const key = f.kind === 'one' && !lock ? (['must', 'want', 'maybe'] as const).filter((p) => rows.some((r) => r.pick === p)) : [];
  const { logo, hem } = placeName(format, H, spec, light, key.length > 0);
  const poleEnd = hem ? hem.bottom + 4 : end + 1.5;
  paths.push({ fill: head, d: polePath(rx, spec.pole, Math.min(-2, spec.top), poleEnd) });
  if (hem) paths.push({ fill: colors.accent.aqua, d: stripPath(rx, hem) });

  const icons: PosterIcon[] = [];
  for (const { it, part } of f.items) {
    if (it.k === 'text') writer(ink)(it.t, it.x, it.y, it.s, it.face);
    else if (it.k === 'icon') icons.push({ icon: it.icon, x: it.x, y: it.y, s: it.s, color: ink, solid: it.icon === 'must' });
    else {
      const color = !it.solid ? ink : light ? '#ffffff' : folds[part]!;
      if (it.solid) paths.push({ fill: ink, d: tagPath(...boxOf(it)) });
      icons.push({ icon: 'clash', x: it.x + (it.solid ? it.s * 0.5 : 0), y: it.y - it.s * 0.8, s: it.s * 0.9, color, solid: false });
      writer(color)(it.t, it.x + it.s * (it.solid ? 1.55 : 1.05), it.y, it.s, 'strong');
    }
  }
  if (hem) icons.push(...drawInvite(format, (hem.top + hem.bottom) / 2, [...key], ink, spec.floor, right, writer(ink)));
  else if (input.saved) writer(ink)(input.saved, 50, H * 0.9535 + 1, 3.15, 'soft', 'center');

  const T = f.kind === 'hero' ? f.N : f.N * 1.06;
  return {
    width,
    height,
    ground: format === 'print' ? '#ffffff' : colors.bg.primary,
    sheet: lock && light ? { y: f.from + f.a * 0.6, color: '#ffffff' } : null,
    paths,
    windows: windowsOver(Math.min(H, Math.max(end + f.a, hem ? hem.bottom + 2 : 0, poleEnd)), width / 100),
    bars: links.map((i) => ({
      x: spec.left - 2.1,
      y: f.mids[i - 1]! - T * 0.12,
      w: 0.8,
      h: f.mids[i]! - f.mids[i - 1]! + T * 0.24 - 0.8,
      color: ink,
    })),
    icons,
    texts,
    logo,
    over: !solved,
    gridTop: f.from + f.a * 0.506 + (lowHead ? 0.5 : 0.8),
    setIds: rows.map((r) => r.id),
  };
}

/** The pictures of one lock-screen day: as few as show every name at a readable size. */
export function lockscreenPosters(input: PosterInput): PosterModel[] {
  const { rows } = input;
  for (let of = 1; of <= rows.length; of++) {
    const pages = balancedRanges(rows.length, of).map(([a, b], i) =>
      posterModel({ ...input, rows: rows.slice(a, b), note: i === of - 1 ? input.note : '', dayRows: rows }, { n: i + 1, of }),
    );
    if (of === rows.length || pages.every((p) => !p.over)) return pages;
  }
  return [];
}

/** Story and print are one picture. If the picks do not fit, the lowest rated go first, then the latest, and the note counts them. */
export function onePoster(input: PosterInput): PosterModel {
  const rank = { must: 0, want: 1, maybe: 2 };
  const keep = [...input.rows].sort((a, b) => rank[a.pick] - rank[b.pick] || a.start - b.start);
  for (let n = keep.length; ; n--) {
    const ids = new Set(keep.slice(0, n).map((r) => r.id));
    const hidden = keep.length - n;
    const shown = {
      ...input,
      rows: input.rows.filter((r) => ids.has(r.id)),
      note: dotted(hidden ? `+${hidden} more ${hidden === 1 ? 'pick' : 'picks'} in Festie` : '', input.note),
    };
    const sizes = [undefined, ...(input.format === 'print' && n <= PRINT_SETS ? SMALL_PRINT : [])];
    for (const smallest of sizes) {
      const model = posterModel(shown, undefined, smallest);
      if (!model.over || (n <= 1 && smallest === sizes.at(-1))) return model;
    }
  }
}

// ---- from app data ------------------------------------------------------

/** "Sun, Nov 7": the calendar day after a festival day, '' when the day has no date. */
export function dayAfter(date: string | null | undefined): string {
  const next = new Date(`${date?.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(next.getTime())) return '';
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

interface DayPosterArgs
  extends Pick<PosterInput, 'format' | 'width' | 'height' | 'label' | 'saved' | 'top' | 'theme' | 'grid'> {
  festival: { name: string; b2bSeparator?: string };
  stages: Stage[];
  day: Pick<FestivalDay, 'date' | 'label'> | undefined;
  dayIndex: number;
  /** Picked sets of this day that have a start time. Empty for a grid. */
  sets: FestivalSet[];
  picks: Record<string, Priority> | undefined;
  /** Display name of the owner; without one the picture says "My picks". */
  owner?: string | null;
  /** Picks of this day without a set time. */
  untimed?: number;
  crewText?: (setId: string) => string | undefined;
}

/** The input of one day's picture, from the app's own data. */
export function dayPosterInput(args: DayPosterArgs): PosterInput {
  const { festival, stages, day, dayIndex, sets, picks, owner, untimed = 0, crewText, ...rest } = args;
  const stageName = new Map(stages.map((s) => [s.id, s.name]));
  const chip = day ? formatDayChip(day) : null;
  const rows = [...sets].sort(byStartTime).map((set): PosterRow => {
    const crew = crewText?.(set.id);
    const priority = picks?.[set.id] ?? 'maybe';
    return {
      id: set.id,
      start: festivalStartMinutes(set.startTime),
      ...formatTimeParts(set.startTime),
      endTime: formatTimeParts(set.endTime).time,
      // One code point per accented letter, so the width table and the font see the same letter.
      name: artistDisplayName(set, festival.b2bSeparator).normalize('NFC'),
      stage: stageName.get(set.stageId) ?? '',
      pick: priority === 'want-to-see' ? 'want' : priority,
      ...(crew && { crew }),
    };
  });
  const name = owner?.trim();
  return {
    ...rest,
    festival: festival.name,
    separator: festival.b2bSeparator,
    day: chip?.label ?? `Day ${dayIndex + 1}`,
    date: chip?.date ?? '',
    nextDay: dayAfter(day?.date),
    owner: name ? `${name}’s picks` : NO_OWNER,
    rows,
    clashes: detectConflicts(sets, (id) => picks?.[id]).map((c) => ({ a: c.setA.id, b: c.setB.id, minutes: c.overlapMinutes })),
    note: untimed ? `+${untimed} ${untimed === 1 ? 'pick has' : 'picks have'} no set time yet` : '',
  };
}
