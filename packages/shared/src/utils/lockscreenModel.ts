import { PRIORITY_SYMBOLS } from '../constants/config';
import type { FestivalSet, Priority, Stage } from '../types/domain';
import { colors } from '../tokens/colors';
import { contrastRatioRgb, parseHex, toHex } from './contrast';
import { artistDisplayName, formatTime, formatTimeCompact } from './format';
import {
  LOCKSCREEN_ZONES,
  POSTER_TOP_U,
  type LockscreenCanvas,
  type LockscreenGridBlock,
  type LockscreenGridPage,
  type LockscreenInput,
  type LockscreenLegendItem,
  type LockscreenPalette,
  type LockscreenPicture,
  type LockscreenPictures,
  type LockscreenTheme,
} from './lockscreen';
import { dayPosterInput, lockscreenPosters, posterModel, type PosterInput } from './dayPoster';
import { mixHex } from './lockscreenPoster';
import { em } from './posterType';
import { festivalStartMinutes, getSetTimeBounds, setMinuteRange } from './setStatus';

const HHMM = /^\d{1,2}:\d{2}$/;
/** Row of the stage names; the lower one is for a grid under a big clock, where names need every line of height. */
const STAGE_ROW_H = 4;
const LOW_STAGE_ROW_H = 3.5;
/** The last hour label and the legend share this line: the legend sits right of the label, in the columns area. */
const LEGEND_H = 3.3;
const GUTTER_W = 6;
const COL_GAP = 0.8;
/** Space under a set; the lower one is for a grid under a big clock. */
const ROW_GAP = 0.3;
const LOW_ROW_GAP = 0.2;
const MAX_HOUR_U = 16;
const DARK_BG = '#0a0a0a';
const LIGHT_SHEET = '#ffffff';
const NEAR_BLACK = '#0a0a0a';
const WHITE = '#ffffff';
const FALLBACK_STAGE = colors.text.secondary;
const LEGEND: LockscreenLegendItem[] = [
  { mark: 'square', word: 'pick' },
  ...(['must', 'want-to-see', 'maybe'] as const).map((p) => ({ mark: PRIORITY_SYMBOLS[p].icon, word: PRIORITY_SYMBOLS[p].short.toLowerCase() })),
];
/** Grid text floor: hour labels, stage headers, block times, names and the legend. */
const GRID_LABEL_U = 2.8;
/** The dot before a stage name (1.4u) and its gap (0.9u) in both LockscreenPoster files. */
const STAGE_DOT_U = 2.3;
/** Smallest artist size in a grid block before the name moves to a footnote. */
const GRID_MIN_U: Record<LockscreenCanvas, number> = { lockscreen: 2.2, poster: 2.0 };
/** A footnote row, and the smallest footnote text size (it shrinks to fit one row). */
const NOTE_ROW_U = GRID_LABEL_U * 1.25;
const NOTE_MIN_U = 2.0;
const MAX_NOTE_ROWS = 12;
/** Blocks shorter than this show only the footnote marker. */
const MIN_TEXT_BLOCK_U = 1.4;
/** A name keeps its words whole down to this size before a word breaks with a hyphen. */
const WHOLE_WORD_MIN_U = 1.8;
/** A name that does not fit at GRID_MIN_U shrinks down to this size, with tight padding, before it becomes a footnote. */
const TINY_MIN_U = 0.8;
const BLOCK_PAD_U = 0.8;
const TIGHT_PAD_U = 0.2;
/** Under a big clock. The font leaves about 0.2 em free above its capitals, so the letters still clear the edge. */
const LOW_TIGHT_PAD_U = 0.05;
/** The grid legend sits between the torch and camera buttons. */
const SAFE_X = 26;
const SAFE_W = 48;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const LOCKSCREEN_PALETTES: Record<LockscreenTheme, LockscreenPalette> = {
  dark: { text: '#eaeaf2', text2: '#9999bb', muted: '#8787a8', surface: '#17171f', border: '#26263a' },
  light: { text: '#0b0b12', text2: '#2e2e44', muted: '#45455c', surface: '#eeeef4', border: '#c9c9d6' },
};

/**
 * Minimum grid hour height in u by column count. Spec 4.5 proposed 11 / 12 / 13, but with
 * the 11u header and the legend, a full EDC Friday (13:00-24:00, 5 stages) needs more than
 * two images at 13u. 11 / 11.5 keeps it at two.
 */
const minHourU = (cols: number) => (cols <= 2 ? 11 : 11.5);

// ---- colour -------------------------------------------------------------

const rgbOf = (hex: string): [number, number, number] => parseHex(hex) ?? parseHex(FALLBACK_STAGE)!;

export function contrastRatio(a: string, b: string): number {
  return contrastRatioRgb(rgbOf(a), rgbOf(b));
}

/** Mix `hex` toward white (dark theme) or black (light theme) until it reaches `target`:1 on `bg`. */
function adjustToContrast(hex: string, bg: string, theme: LockscreenTheme, target: number): string {
  const [r, g, b] = rgbOf(hex);
  const toward = theme === 'dark' ? 255 : 0;
  for (let step = 0; step <= 50; step++) {
    const mix = (c: number) => Math.round(c + ((toward - c) * step) / 50);
    const out = toHex(mix(r), mix(g), mix(b));
    if (contrastRatio(out, bg) >= target) return out;
  }
  return toHex(toward, toward, toward);
}

const themeBg = (theme: LockscreenTheme) => (theme === 'dark' ? DARK_BG : LIGHT_SHEET);
/** Stage colour for text, at least 4.5:1 on the theme background. */
export const stageText = (hex: string, theme: LockscreenTheme) => adjustToContrast(hex, themeBg(theme), theme, 4.5);
/** Stage colour for bars, chips and blocks, at least 3:1 on the theme background. */
export const stageMark = (hex: string, theme: LockscreenTheme) => adjustToContrast(hex, themeBg(theme), theme, 3);
/** Near-black or white, whichever reads better on `fill`. */
export const inkOn = (fill: string) =>
  contrastRatio(NEAR_BLACK, fill) >= contrastRatio(WHITE, fill) ? NEAR_BLACK : WHITE;

// ---- text fitting -------------------------------------------------------

// shortcut: width table, not measured text; replace with per-platform measuring if a name clips in QA.
// Calibrated on Clash Display 600-700, measured on staging and local renders: capitals run wider than lowercase.
// Past the Latin letters the poster table decides: a Chinese or Japanese sign and an emoji are wider than any letter.
const glyphEm = (ch: string) => (ch > '\u024f' ? em(ch, 'must') : ch === ' ' ? 0.3 : ch !== ch.toLowerCase() ? 0.76 : 0.6);
/** The real font may run a little wider than the table; every width check leaves this much room. */
const FIT_SLACK = 1.06;
const wordEms = new Map<string, number>();
/** A grid with long names tries many sizes and page plans, so each text is measured once. */
export function wordWidthU(word: string, sizeU: number): number {
  let sum = wordEms.get(word);
  if (sum === undefined) {
    sum = [...word].reduce((total, ch) => total + glyphEm(ch), 0);
    wordEms.set(word, sum);
  }
  return sum * sizeU * FIT_SLACK;
}

/** Pieces of a word wider than the line: breaks after an existing "/" or "-" first, then inside a part with a new "-". */
function breakWord(word: string, sizeU: number, widthU: number): string[] {
  const out: string[] = [];
  for (const part of word.match(/[^/-]+[/-]?|[/-]/g) ?? [word]) {
    let rest = part;
    while (wordWidthU(rest, sizeU) > widthU && [...rest].length >= 4) {
      const chars = [...rest];
      let n = chars.length - 2;
      while (n > 2 && wordWidthU(`${chars.slice(0, n).join('')}-`, sizeU) > widthU) n--;
      out.push(`${chars.slice(0, n).join('')}-`);
      rest = chars.slice(n).join('');
    }
    out.push(rest);
  }
  return out;
}

/**
 * Greedy word wrap using the width table. Lines break between words. A word wider than a line
 * breaks with a hyphen (at least 2 characters stay on each side), so no name is ever cut.
 */
export function wrapArtist(text: string, sizeU: number, widthU: number): string[] {
  const lines: string[] = [];
  let line = '';
  const put = (piece: string, space: boolean) => {
    const joined = line ? `${line}${space ? ' ' : ''}${piece}` : piece;
    if (!line || wordWidthU(joined, sizeU) <= widthU) line = joined;
    else {
      lines.push(line);
      line = piece;
    }
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (wordWidthU(word, sizeU) <= widthU) put(word, true);
    else breakWord(word, sizeU, widthU).forEach((piece, i) => put(piece, i === 0));
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

/**
 * Largest size from `startU` down to `minU` (steps of 0.2u) whose wrapped lines fit `widthU` and `heightU`; null when
 * none does. A first pass keeps every word whole and may go down to WHOLE_WORD_MIN_U. The second pass breaks with a
 * hyphen only the words that are too long even then; the other words of the name stay whole.
 */
export function fitBlockText(
  text: string,
  startU: number,
  minU: number,
  widthU: number,
  heightU: number,
): { sizeU: number; lines: string[] } | null {
  const words = text.split(/\s+/).filter(Boolean);
  const wholeMinU = Math.min(minU, WHOLE_WORD_MIN_U);
  const breakable = words.filter((w) => wordWidthU(w, wholeMinU) > widthU);
  const passes: { mayBreak: string[]; floorU: number }[] = [
    { mayBreak: [], floorU: wholeMinU },
    { mayBreak: breakable, floorU: minU },
  ];
  for (const { mayBreak, floorU } of passes) {
    for (let size = startU; size >= floorU - 1e-9; size = Math.round((size - 0.2) * 10) / 10) {
      if (!words.every((w) => mayBreak.includes(w) || wordWidthU(w, size) <= widthU)) continue;
      const lines = wrapArtist(text, size, widthU);
      if (lines.length * size * 1.12 + 1.2 <= heightU && lines.every((l) => wordWidthU(l, size) <= widthU)) return { sizeU: size, lines };
    }
  }
  return null;
}

// ---- pagination ---------------------------------------------------------

/** Split `n` items into `k` near-equal ranges, larger ranges first (14 in 2 gives 7+7, never 12+2). */
export function balancedRanges(n: number, k: number): Array<[number, number]> {
  const base = Math.floor(n / k);
  const extra = n % k;
  const out: Array<[number, number]> = [];
  let at = 0;
  for (let i = 0; i < k; i++) {
    const size = base + (i < extra ? 1 : 0);
    out.push([at, at + size]);
    at += size;
  }
  return out;
}

interface GridPagePlan {
  /** Festival-day minutes, whole hours. */
  startMinute: number;
  endMinute: number;
}

/**
 * Cuts a grid's time span into pages on whole hours. Every page gets the same hour height.
 * `startMinutes` are the sets' start times; cuts balance how many sets start on each page.
 * `onePage` forces one page and lets the hour height fall below the minimum; `minPages` overrides it.
 */
export function gridPages(
  startMinute: number,
  endMinute: number,
  startMinutes: number[],
  cols: number,
  availU: number,
  onePage: boolean,
  minPages = 1,
): { pages: GridPagePlan[]; hourU: number } {
  const hours = Math.max(1, Math.round((endMinute - startMinute) / 60));
  const maxHours = Math.max(1, Math.floor(availU / minHourU(cols) + 1e-9));
  const k = Math.min(hours, Math.max(minPages, onePage ? 1 : Math.ceil(hours / maxHours)));
  const cuts: number[] = [0];
  for (let j = 1; j < k; j++) {
    const ideal = (startMinutes.length * j) / k;
    const prev = cuts[j - 1]!;
    const lo = Math.max(prev + 1, hours - (k - j) * maxHours);
    const hi = Math.min(prev + maxHours, hours - (k - j));
    let best = lo;
    let bestGap = Infinity;
    for (let c = lo; c <= hi; c++) {
      const before = startMinutes.filter((m) => m < startMinute + c * 60).length;
      const gap = Math.abs(before - ideal);
      if (gap < bestGap) {
        best = c;
        bestGap = gap;
      }
    }
    cuts.push(best);
  }
  cuts.push(hours);
  const pages = cuts.slice(0, -1).map((c, i) => ({
    startMinute: startMinute + c * 60,
    endMinute: startMinute + cuts[i + 1]! * 60,
  }));
  const longest = Math.max(...pages.map((p) => (p.endMinute - p.startMinute) / 60));
  return { pages, hourU: Math.min(MAX_HOUR_U, availU / longest) };
}

// ---- small formatters ---------------------------------------------------

const h12 = (h: number) => h % 12 || 12;
const hourOfDay = (min: number) => Math.floor(min / 60) % 24;
const meridiem = (min: number) => (hourOfDay(min) >= 12 ? 'PM' : 'AM');
const minuteText = (min: number) => (min % 60 ? `:${String(min % 60).padStart(2, '0')}` : '');

/** "1p", "12a", "7:30p" for a festival-day minute. */
const shortTime = (min: number) => `${h12(hourOfDay(min))}${minuteText(min)}${meridiem(min) === 'PM' ? 'p' : 'a'}`;
/** "1-2:25" with no meridiem, for inline block times. */
const compactRange = (start: number, end: number) =>
  `${h12(hourOfDay(start))}${minuteText(start)}-${h12(hourOfDay(end))}${minuteText(end)}`;

/** "1 PM – 9 PM": first start to the latest end of the sets on one image. */
export function setsSpanLabel(pageSets: FestivalSet[]): string {
  if (!pageSets.length) return '';
  const short = (t: string) => formatTimeCompact(t);
  const endOf = (s: FestivalSet) => setMinuteRange(s)?.end ?? 0;
  const last = pageSets.reduce((a, b) => (endOf(b) > endOf(a) ? b : a));
  return `${short(pageSets[0]!.startTime)} – ${short(last.endTime || last.startTime)}`;
}

function savedStamp(d: Date): string {
  const time = formatTime(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${time}`;
}

function initialsOf(m: { name?: string; username?: string }): string {
  const words = (m.name || m.username || '?').trim().split(/\s+/);
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : words[0]!.slice(0, 2);
  return letters.toUpperCase();
}

/**
 * Renderer helper: real screen px, falling back to 1290x2796 when it is not a portrait phone (9:16 to 9:21). A 16:9 phone
 * would cut the top and the bottom off the tall picture. 750x1334 is 1.7787, so the limit is a little under 16/9.
 */
export function lockscreenSizeFromScreen(
  cssWidth: number,
  cssHeight: number,
  pixelRatio: number,
): { width: number; height: number } {
  const width = Math.round(cssWidth * pixelRatio);
  const height = Math.round(cssHeight * pixelRatio);
  const ratio = height / width;
  return width > 0 && ratio >= 1.77 && ratio <= 21 / 9 ? { width, height } : { width: 1290, height: 2796 };
}

// ---- model --------------------------------------------------------------

interface Item {
  set: FestivalSet;
  priority: Priority | null;
  start: number;
  end: number;
}

interface Ctx {
  input: LockscreenInput;
  palette: LockscreenPalette;
  stageById: Map<string, Stage>;
  stageOrder: Map<string, number>;
  contentTopU: number;
  contentEndU: number;
  cornerSafeU: number;
  sideU: number;
  canvas: LockscreenCanvas;
  /** The grid starts under a big clock, with or without widgets, so everything above it is kept low. */
  low: boolean;
}

function stageColors(stage: Stage | undefined, theme: LockscreenTheme) {
  const raw = stage?.color && parseHex(stage.color) ? stage.color : FALLBACK_STAGE;
  return { text: stageText(raw, theme), mark: stageMark(raw, theme) };
}

// A leading article names no stage: "The Grove" must not print as "The".
const shortStageName = (name: string) => name.replace(/^the\s+(?=\S)/i, '').split(/\s+/)[0]!;

function selectItems(input: LockscreenInput, dayIndex: number): Item[] {
  const { sets, picks, mode } = input;
  const wanted = input.priorities?.length ? new Set(input.priorities) : null;
  const stageIds = input.stageIds ? new Set(input.stageIds) : null;
  const { fromMs } = input;
  const items: Item[] = [];
  for (const set of sets) {
    if ((set.dayIndex ?? 0) !== dayIndex || !HHMM.test(set.startTime ?? '')) continue;
    const priority = picks?.[set.id] ?? null;
    if ((mode === 'picks' || mode === 'crew') && (!priority || (wanted && !wanted.has(priority)))) continue;
    if (mode === 'stages' && stageIds && !stageIds.has(set.stageId)) continue;
    if (fromMs != null) {
      const bounds = getSetTimeBounds(set, input.days, input.timeZone);
      if (bounds && bounds.endMs <= fromMs) continue;
    }
    const start = festivalStartMinutes(set.startTime);
    items.push({ set, priority, start, end: setMinuteRange(set)?.end ?? start + 60 });
  }
  return items.sort((a, b) => a.start - b.start);
}

/** Picks on `dayIndex` that pass the priority filter but have no set time yet, so the list cannot draw them. */
function untimedPickCount(input: LockscreenInput, dayIndex: number): number {
  if (input.mode !== 'picks' && input.mode !== 'crew') return 0;
  const wanted = input.priorities?.length ? new Set(input.priorities) : null;
  return input.sets.filter((set) => {
    const priority = input.picks?.[set.id];
    return (set.dayIndex ?? 0) === dayIndex && priority && (!wanted || wanted.has(priority)) && !HHMM.test(set.startTime ?? '');
  }).length;
}

function dayIndexesFor(input: LockscreenInput): number[] {
  if (input.dayIndex !== 'all') return [input.dayIndex];
  const seen = new Set<number>(input.days.map((d, i) => d.dayIndex ?? i));
  for (const s of input.sets) seen.add(s.dayIndex ?? 0);
  return [...seen].sort((a, b) => a - b).filter((d) => selectItems(input, d).length > 0);
}

// ---- grid pages ---------------------------------------------------------

function buildBlock(
  it: Item,
  col: { x: number; width: number; mark: string },
  page: { startMinute: number; endMinute: number; gridY: number; hourU: number },
  ctx: Ctx,
  cols: number,
  notes: Array<{ n: number; text: string }>,
): LockscreenGridBlock {
  const { input, palette } = ctx;
  const picked = it.priority !== null;
  const stage = ctx.stageById.get(it.set.stageId);
  const colors = stageColors(stage, input.theme);
  const from = Math.max(it.start, page.startMinute);
  const to = Math.min(it.end, page.endMinute);
  const y = page.gridY + ((from - page.startMinute) / 60) * page.hourU;
  const height = Math.max(0, ((to - from) / 60) * page.hourU - (ctx.low ? LOW_ROW_GAP : ROW_GAP));
  const artist = artistDisplayName(it.set, input.festival.b2bSeparator);
  const carryOver = it.start < page.startMinute;
  const inlineTime = cols <= 2 && !carryOver ? compactRange(it.start, it.end) : null;
  // A short carry-over block keeps the name and drops the start time.
  const carryLabel = carryOver ? (height < 7.6 ? `↑ ${artist}` : `↑ ${shortTime(it.start)} ${artist}`) : null;
  const text = carryLabel ?? (inlineTime ? `${artist} ${inlineTime}` : artist);
  const textX = col.x + 1.2;
  // Want and maybe draw a corner mark at the top right; keep the name clear of it.
  const markRoom = it.priority === 'want-to-see' || it.priority === 'maybe' ? 2.4 : 0;
  const textWidth = col.width - 1.6 - markRoom;
  const minU = GRID_MIN_U[ctx.canvas];
  const roomy = height < MIN_TEXT_BLOCK_U ? null : fitBlockText(text, cols <= 2 ? 4.8 : 4, minU, textWidth, height);
  // fitBlockText allows 1.2u of padding; give that back minus the tight padding so short sets keep their name, and so
  // a name that had to go below the usual minimum is as large as its block allows. Both keep the words whole there.
  const tightPad = ctx.low ? LOW_TIGHT_PAD_U : TIGHT_PAD_U;
  const tight = roomy && roomy.sizeU >= minU ? null : fitBlockText(text, minU, TINY_MIN_U, textWidth, height + 1.2 - 2 * tightPad);
  const fit = tight && tight.sizeU > (roomy?.sizeU ?? 0) ? tight : roomy;
  let note: number | null = null;
  if (!fit) {
    note = notes.length + 1;
    notes.push({ n: note, text: `${note} ${artist} ${shortStageName(stage?.name ?? '')}` });
  }
  // The hour axis already shows the time; add a start-time line only when one more line fits.
  const timeShown = !!fit && !inlineTime && !carryOver && fit.lines.length * fit.sizeU * 1.12 + 1.2 + GRID_LABEL_U * 1.15 <= height;
  const fill = !picked ? palette.surface : it.priority === 'maybe' ? mixHex(colors.mark, palette.surface, 0.4) : colors.mark;
  const isTight = fit !== roomy;
  const outline = picked && input.theme === 'light' ? '#0b0b12' : null;
  const ringU = it.priority === 'must' ? 0.4 : outline ? 0.3 : 0;
  return {
    setId: it.set.id,
    stageId: it.set.stageId,
    x: col.x,
    y,
    width: col.width,
    height,
    time: shortTime(it.start),
    artist,
    artistSizeU: fit?.sizeU ?? Math.max(0, Math.min(GRID_LABEL_U, (height - 1.2) / 1.12)),
    textX,
    textWidth,
    textPadU: roomy && fit === roomy ? BLOCK_PAD_U : tightPad,
    textMode: fit ? 'full' : 'note',
    artistLines: fit ? fit.lines : [String(note)],
    note,
    timeShown,
    inlineTime,
    priority: it.priority,
    picked,
    fill,
    edge: colors.mark,
    ink: picked ? inkOn(fill) : palette.text2,
    outline,
    ring: it.priority === 'must',
    // A name that fills its block gets a thin ring, so the ring stays clear of the letters.
    ringU: isTight ? Math.min(ringU, 0.2) : ringU,
    carryOver,
    carryLabel,
  };
}

interface GridPlan {
  page: LockscreenGridPage;
  items: Item[];
}

/** Rows a page's footnotes use: the lowest line of any note, counted from the first note row. */
const noteRows = (page: LockscreenGridPage) =>
  Math.max(0, ...page.notes.map((n) => Math.round((n.y - page.legendY) / NOTE_ROW_U) + n.lines.length));

interface NoteArea {
  x: number;
  width: number;
  cols: 1 | 2;
  /** Lowest y the notes may reach. */
  endU: number;
}

/**
 * Wraps footnotes into one or two columns inside `area`. The size is the largest from the label size down
 * to the floor at which every note fits one line; at the floor a long note wraps to more rows. Row `y` is relative to the first row.
 */
function layoutNotes(notes: Array<{ n: number; text: string }>, area: NoteArea) {
  const { x: left, cols } = area;
  const gap = 2;
  const width = (area.width - (cols - 1) * gap) / cols;
  let sizeU = GRID_LABEL_U;
  while (sizeU > NOTE_MIN_U + 1e-9 && !notes.every((n) => wordWidthU(n.text, sizeU) <= width)) sizeU = Math.round((sizeU - 0.2) * 10) / 10;
  const wrapped = notes.map((n) => ({ ...n, lines: wrapArtist(n.text, sizeU, width) }));
  const perColumn = Math.ceil(wrapped.reduce((sum, n) => sum + n.lines.length, 0) / cols);
  const cursor = new Array<number>(cols).fill(0);
  let col = 0;
  const placed = wrapped.map((n) => {
    if (col < cols - 1 && cursor[col]! > 0 && cursor[col]! + n.lines.length > perColumn) col++;
    const y = cursor[col]! * NOTE_ROW_U;
    cursor[col] = cursor[col]! + n.lines.length;
    return { ...n, x: left + col * (width + gap), y, width };
  });
  return { sizeU, notes: placed };
}

/** `headerY` is the top of the stage names, the first line of the grid. */
function gridPageModels(items: Item[], ctx: Ctx, headerY: number): GridPlan[] {
  const { input } = ctx;
  const stageIds = [...new Set(items.map((i) => i.set.stageId))].sort(
    (a, b) => (ctx.stageOrder.get(a) ?? 1e6) - (ctx.stageOrder.get(b) ?? 1e6),
  );
  const cols = stageIds.length;
  const colW = (100 - 2 * ctx.sideU - GUTTER_W - COL_GAP * (cols - 1)) / cols;
  const columns = stageIds.map((id, i) => {
    const stage = ctx.stageById.get(id);
    const colors = stageColors(stage, input.theme);
    const short = shortStageName(stage?.name ?? '');
    return {
      stageId: id,
      name: stage?.name ?? '',
      short,
      sizeU: Math.min(GRID_LABEL_U, (colW - STAGE_DOT_U) / em(short, 'strong')),
      x: ctx.sideU + GUTTER_W + i * (colW + COL_GAP),
      width: colW,
      text: colors.text,
      mark: colors.mark,
    };
  });
  const gridY = headerY + (ctx.low ? LOW_STAGE_ROW_H : STAGE_ROW_H);
  const first = Math.floor(Math.min(...items.map((i) => i.start)) / 60) * 60;
  const last = Math.ceil(Math.max(...items.map((i) => i.end)) / 60) * 60;
  const plan = (availU: number, noteArea: NoteArea, minPages = 1): GridPlan[] => {
    const { pages, hourU } = gridPages(first, last, items.map((i) => i.start), cols, availU, input.onePage ?? true, minPages);
    return pages.map((p) => {
      const inPage = items.filter((i) => i.end > p.startMinute && i.start < p.endMinute);
      const notes: Array<{ n: number; text: string }> = [];
      const blocks = inPage.map((it) =>
        buildBlock(it, columns.find((c) => c.stageId === it.set.stageId)!, { ...p, gridY, hourU }, ctx, cols, notes),
      );
      const hoursInPage = (p.endMinute - p.startMinute) / 60;
      const hours = Array.from({ length: hoursInPage + 1 }, (_, i) => {
        const min = p.startMinute + i * 60;
        return { label: shortTime(min), y: gridY + i * hourU, dashed: min === 1440 };
      });
      const laid = layoutNotes(notes, noteArea);
      const page: LockscreenGridPage = {
        kind: 'grid',
        columns,
        gutterWidth: GUTTER_W,
        startMinute: p.startMinute,
        endMinute: p.endMinute,
        hourU,
        headerY,
        gridY,
        hours,
        blocks,
        legend: LEGEND,
        showLegend: blocks.some((b) => b.picked),
        notes: [],
        noteSizeU: laid.sizeU,
        noteRowU: NOTE_ROW_U,
        legendX: SAFE_X,
        legendY: gridY + hoursInPage * hourU + 0.3,
        legendWidth: SAFE_W,
        labelSizeU: GRID_LABEL_U,
      };
      page.notes = laid.notes.map((n) => ({ ...n, y: n.y + page.legendY }));
      return { page, items: inPage.filter((i) => i.start >= p.startMinute) };
    });
  };
  // Footnote rows replace the legend and take height from the grid, which can create more notes. Try, in order, one
  // then two columns above the torch and camera buttons (cornerSafeU), then one column in the safe band down to
  // contentEndU. Each tries every row count; keep the plan whose notes overflow its rows least (a runaway grid of
  // all-note blocks never wins).
  const wide = { x: ctx.sideU + GUTTER_W, width: 100 - 2 * ctx.sideU - GUTTER_W };
  const areas: NoteArea[] = [
    { ...wide, cols: 1, endU: ctx.cornerSafeU },
    { ...wide, cols: 2, endU: ctx.cornerSafeU },
    { x: SAFE_X, width: SAFE_W, cols: 1, endU: ctx.contentEndU },
  ];
  const rowsFor = (r: GridPlan[]) => Math.max(...r.map((x) => noteRows(x.page)));
  let result = plan(ctx.contentEndU - gridY - LEGEND_H, areas[0]!);
  let overflow = rowsFor(result);
  // Last resort when no layout fits the notes: cut the day into up to four images, which raises the hour height.
  for (const minPages of [1, 2, 3, 4]) {
    for (const area of areas) {
      for (let rows = 1; rows <= MAX_NOTE_ROWS && overflow > 0; rows++) {
        const tryPlan = plan(area.endU - gridY - 0.3 - rows * NOTE_ROW_U, area, minPages);
        const over = Math.max(0, rowsFor(tryPlan) - rows);
        if (over < overflow) {
          result = tryPlan;
          overflow = over;
        }
      }
    }
  }
  return result;
}

// ---- entry point --------------------------------------------------------

function contextOf(input: LockscreenInput): Ctx {
  const heightU = (input.height / input.width) * 100;
  const clock = input.clock ?? (input.tallClock ? 'big' : 'normal');
  const top = { normal: LOCKSCREEN_ZONES.top, big: LOCKSCREEN_ZONES.tallTop, widgets: LOCKSCREEN_ZONES.widgetsTop }[clock];
  const canvas = input.canvas ?? 'lockscreen';
  return {
    input,
    palette: LOCKSCREEN_PALETTES[input.theme],
    stageById: new Map(input.stages.map((s) => [s.id, s])),
    stageOrder: new Map(input.stages.map((s, i) => [s.id, i])),
    contentTopU: canvas === 'poster' ? POSTER_TOP_U : top * heightU,
    contentEndU: LOCKSCREEN_ZONES.contentEnd * heightU,
    cornerSafeU: LOCKSCREEN_ZONES.cornerSafe * heightU,
    sideU: LOCKSCREEN_ZONES.sidePadU,
    canvas,
    low: canvas === 'lockscreen' && clock !== 'normal',
  };
}

/** The head and the name of each picture come from dayPoster.ts; in the grid modes the grid starts under the head. */
function gridPictures(items: Item[], ctx: Ctx, head: PosterInput): Pick<LockscreenPicture, 'poster' | 'grid' | 'setIds'>[] {
  const { input } = ctx;
  const stageCount = new Set(items.map((i) => i.set.stageId)).size;
  const label = input.mode === 'full' ? 'Full lineup' : `${stageCount} ${stageCount === 1 ? 'stage' : 'stages'}`;
  const frames = (of: number) => Array.from({ length: of }, (_, i) => posterModel({ ...head, label, grid: true, lowHead: ctx.low }, { n: i + 1, of }));
  const plan = (of: number) => gridPageModels(items, ctx, Math.max(...frames(of).map((f) => f.gridTop)));
  let plans = plan(1);
  // "1 of 2" can push the festival to a second line, and then the grid starts lower.
  if (plans.length > 1) plans = plan(plans.length);
  const posters = frames(plans.length);
  return plans.map(({ page, items: drawn }, i) => ({ poster: posters[i]!, grid: page, setIds: drawn.map((it) => it.set.id) }));
}

/** Who else goes to a set: "with JR, SK, TM +2" or "just you"; undefined until the crew's picks have loaded. */
function crewText(input: LockscreenInput, setId: string): string | undefined {
  const members = (input.crewOverlap?.[setId]?.members ?? []).filter((m) => m.userId !== input.selfUserId);
  if (!members.length) return input.crewLoaded ? 'just you' : undefined;
  const more = members.length > 3 ? ` +${members.length - 3}` : '';
  return `with ${members.slice(0, 3).map(initialsOf).join(', ')}${more}`;
}

const modeLabelOf = (input: LockscreenInput) => {
  if (input.mode === 'crew') return 'Picks + crew';
  return input.priorities?.length === 1 && input.priorities[0] === 'must' ? 'Must-sees' : '';
};

/** False when `buildLockscreenPictures` would draw nothing. Cheap, so a screen can ask it for each day before it draws one. */
export const lockscreenHasSets = (input: LockscreenInput) =>
  dayIndexesFor(input).some((dayIndex) => selectItems(input, dayIndex).length > 0);

/**
 * Every lock-screen image for these options. Picks and crew: one flag per day, split in as few images as show every
 * name at a readable size; the 'poster' canvas is for the grid modes only. Slow on a phone: call it in a memo.
 */
export function buildLockscreenPictures(input: LockscreenInput): LockscreenPictures {
  const { width, height, theme, mode, festival, stages, picks } = input;
  const isGrid = mode === 'full' || mode === 'stages';
  const ctx = contextOf(isGrid ? input : { ...input, canvas: 'lockscreen' });
  const pages = dayIndexesFor(input).flatMap((dayIndex): LockscreenPicture[] => {
    const items = selectItems(input, dayIndex);
    if (!items.length) return [];
    const poster = dayPosterInput({
      format: 'lockscreen', width, height, theme, festival, stages, picks, dayIndex,
      day: input.days.find((d, i) => (d.dayIndex ?? i) === dayIndex),
      sets: isGrid ? [] : items.map((it) => it.set),
      label: modeLabelOf(input),
      saved: `Saved ${savedStamp(input.savedAt)}`,
      top: ctx.contentTopU / ((height / width) * 100),
      untimed: untimedPickCount(input, dayIndex),
      crewText: mode === 'crew' ? (id) => crewText(input, id) : undefined,
    });
    const pictures = isGrid
      ? gridPictures(items, ctx, poster)
      : lockscreenPosters(poster).map((p) => ({ poster: p, grid: null, setIds: p.setIds }));
    return pictures.map((p) => ({ ...p, day: poster.day, dayIndex }));
  });
  return { width, height, theme, palette: ctx.palette, sideU: ctx.sideU, mode, pages, empty: pages.length === 0 };
}
