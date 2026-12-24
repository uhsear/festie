// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Link-preview images (og:image) for the public share, festival, set and invite pages: 1200x630
 * SVGs that routes/share.ts and routes/pages.ts convert to PNG with sharp.
 *
 * Each card is one large flag that carries its title. The flag and the Festie name are drawn from the shared
 * brand paths (packages/shared/src/brand). All other words are live text in the fonts bundled under
 * assets/og-fonts (Space Grotesk, then Noto Sans, Noto Sans SC and Noto Emoji), so Latin, CJK and emoji draw
 * the same on every host. A chat shows the card about 300 px wide, so no text is under 40 px. Lines are
 * measured with sharp, then shrunk, wrapped or cut to fit.
 */

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { escapeHtml } from './sanitize.js';
import { clothPath } from '../../packages/shared/src/brand/cloth';
import { FESTIE_MARK_PATH, festieNameArt } from '../../packages/shared/src/brand/festieMark';
import { parseHex, toHex } from '../../packages/shared/src/utils/contrast';
import { colors } from '../../packages/shared/src/tokens/colors';
import { posterBand } from '../../packages/shared/src/utils/festivalTint';
import { inkOn, stageMark } from '../../packages/shared/src/utils/lockscreenModel';
import { festivalStartMinutes } from '../time-zone.js';
import { shownSetName } from '../artist-key.js';

// Point fontconfig at the bundled fonts before sharp renders its first text. The helper sits two
// folders below the repo root under tsx and one below it in the dist/server.js bundle.
const fontsConf = ['../../assets/og-fonts/fonts.conf', '../assets/og-fonts/fonts.conf']
  .map((rel) => fileURLToPath(new URL(rel, import.meta.url)))
  .find((candidate) => existsSync(candidate));
if (fontsConf) process.env.FONTCONFIG_FILE = fontsConf;

/** Latin first, then CJK, then emoji: the fallback order for every glyph. */
const FONT_FAMILY = 'Space Grotesk, Noto Sans, Noto Sans SC, Noto Emoji';

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

/** 24-hour `HH:MM`, the stored set time format. */
export const CLOCK_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "1 set", "2 sets". */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Code points whose widest ink was measured with the bundled fonts at every size the cards use:
 * Basic Latin to Latin Extended-A, the ellipsis, kana, CJK ideographs, hangul syllables, ZWJ, VS16,
 * and the emoji blocks below. None passes 1.33 em (the widest Space Grotesk glyph, @, is 1.02 em, a wide emoji
 * 1.33). Anything outside has glyphs that draw far wider (U+01C4 1.5 em, Myanmar, Tamil, cuneiform up to
 * 4.4 em, or a missing glyph drawn as a hex box), so such text is always measured on the full canvas.
 */
const BOUNDED_INK_RE = /^(?:[\u0020-\u017F\u2026\u2600-\u26FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7A3\u{1F300}-\u{1F64F}\u{1F900}-\u{1F9FF}]|\u200D|\uFE0F)*$/u;
/** Ink per code point for BOUNDED_INK_RE text stays under this, in em. */
const MAX_INK_EM = 1.4;
/** Every string is measured once, at this size, and scaled. */
const MEASURE_SIZE = 50;
/** Wider than any line on a card, so text that fills the canvas never counts as fitting. */
const MEASURE_CANVAS_MAX = OG_WIDTH * 4;

const MEASURE_CACHE_MAX = 500;
const measureCache = new Map<string, number>();

/** Ink width of `value` drawn alone, in em, read from the trimmed render. */
async function emWidth(value: string, weight: number): Promise<number> {
  if (value.trim() === '') return 0;
  const key = `${weight}|${value}`;
  const hit = measureCache.get(key);
  if (hit !== undefined) return hit;
  // Text with bounded ink only needs room for itself: a wider canvas costs rasterising and trimming empty pixels.
  const canvasWidth = BOUNDED_INK_RE.test(value)
    ? Math.min(MEASURE_CANVAS_MAX, Math.ceil([...value].length * MEASURE_SIZE * MAX_INK_EM + 2 * MEASURE_SIZE))
    : MEASURE_CANVAS_MAX;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${MEASURE_SIZE * 2}">` +
    `<rect width="100%" height="100%" fill="#fff"/>` +
    `<text x="${MEASURE_SIZE}" y="${MEASURE_SIZE * 1.4}" font-family="${FONT_FAMILY}" font-size="${MEASURE_SIZE}" font-weight="${weight}" fill="#000">${escapeHtml(value)}</text></svg>`;
  const { info } = await sharp(Buffer.from(svg)).trim().raw().toBuffer({ resolveWithObject: true });
  // 1% headroom covers hinting differences between sizes.
  const width = (info.width * 1.01) / MEASURE_SIZE;
  if (measureCache.size >= MEASURE_CACHE_MAX) measureCache.delete(measureCache.keys().next().value!);
  measureCache.set(key, width);
  return width;
}

/** True when `value` fits in `room` em. Short text with bounded ink needs no measuring render. */
const fits = async (value: string, weight: number, room: number) =>
  (BOUNDED_INK_RE.test(value) && [...value].length * MAX_INK_EM <= room) || (await emWidth(value, weight)) <= room;

interface TextBox {
  weight: 500 | 700;
  /** Room for a line, in px. */
  width: number;
  /** Font sizes for text on one line. */
  max: number;
  min: number;
  /** Font sizes to try, largest first, once the text does not fit on one line at `min`. */
  steps?: readonly number[];
  /** Room for a wrapped line, when it has less than `width`. */
  wrapWidth?: number;
  /** The most lines at a font size. */
  maxLines?: (size: number) => number;
}

interface FittedText {
  size: number;
  weight: number;
  lines: string[];
}

/** More than any card can show, so a very long name costs a bounded number of measuring renders. */
const MAX_CHARS = 240;

/** Whole words on up to `maxLines` lines of `room` em, or null when they do not fit. */
async function wrapWords(words: string[], weight: number, room: number, maxLines: number): Promise<string[] | null> {
  const lines: string[] = [];
  for (const word of words) {
    const joined = `${lines.at(-1)} ${word}`;
    if (lines.length > 0 && (await fits(joined, weight, room))) lines[lines.length - 1] = joined;
    else if (lines.length < maxLines && (await fits(word, weight, room))) lines.push(word);
    else return null;
  }
  return lines;
}

/** Fills `maxLines` lines of `room` em, breaking a word that is wider than a line, and ends in an ellipsis when text is left. */
async function cutLines(value: string, weight: number, room: number, maxLines: number): Promise<string[]> {
  const lines: string[] = [];
  let rest = value;
  while (!(await fits(rest, weight, room))) {
    const chars = [...rest];
    const end = lines.length === maxLines - 1 ? '…' : '';
    const head = (count: number) => chars.slice(0, count).join('').trimEnd() + end;
    let kept = 1;
    for (let high = chars.length - 1; kept < high; ) {
      const middle = Math.ceil((kept + high) / 2);
      if (await fits(head(middle), weight, room)) kept = middle;
      else high = middle - 1;
    }
    if (end) return [...lines, head(kept)];
    const space = chars.lastIndexOf(' ', kept);
    if (space > 0) kept = space;
    lines.push(head(kept));
    rest = chars.slice(kept).join('').trimStart();
  }
  return [...lines, rest];
}

/** The largest type that shows `value` in the box: one line, else wrapped words, else cut at the last step. */
async function fitText(value: string, box: TextBox): Promise<FittedText> {
  const { weight, width, max, min, steps = [min], wrapWidth = width, maxLines = () => 1 } = box;
  // Control characters and lone surrogates are not valid XML, and one of them would fail the whole picture.
  const chars = [...String(value ?? '').replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/gu, ' ')];
  const clean = chars.slice(0, MAX_CHARS).join('').replace(/\s+/g, ' ').trim();
  const em = await emWidth(clean, weight);
  if (em * min <= width) return { size: Math.min(max, Math.floor(width / em)), weight, lines: [clean] };
  const words = clean.split(' ');
  for (const size of steps) {
    // Wider than every line together: skip the measuring renders of the words.
    if (em > (wrapWidth / size) * maxLines(size)) continue;
    const lines = await wrapWords(words, weight, wrapWidth / size, maxLines(size));
    if (lines) return { size, weight, lines };
  }
  const size = steps.at(-1)!;
  return { size, weight, lines: await cutLines(clean, weight, wrapWidth / size, maxLines(size)) };
}

const px = (value: number) => Math.round(value * 10) / 10;
const LINE_HEIGHT = 1.04;
const lineStep = (text: FittedText) => text.size * LINE_HEIGHT;

/** The lines of `text` with the last baseline at `y`. Every value is escaped; escapeHtml's entities are valid XML. */
const textLines = (text: FittedText, x: number, y: number, fill: string) =>
  text.lines
    .filter(Boolean)
    .map((line, i) => {
      const baseline = px(y - (text.lines.length - 1 - i) * lineStep(text));
      return `<text x="${x}" y="${baseline}" font-family="${FONT_FAMILY}" font-size="${text.size}" font-weight="${text.weight}" fill="${fill}">${escapeHtml(line)}</text>`;
    })
    .join('');

/** The one-line Festie name from the shared path data, with capitals 42 px tall. */
const brandName = (x: number, y: number, palette: Parameters<typeof festieNameArt>[0] = colors) =>
  `<g transform="translate(${x} ${y}) scale(0.42)">${festieNameArt(palette).parts.map((p) => `<path fill="${p.fill}" d="${p.d}"/>`).join('')}</g>`;

const svgDocument = (ground: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}"><rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${ground}"/>${body}</svg>`;

// ── The flag cards ───────────────────────────────────────────────────
/** The one text column, right of the leaning pole at every height. */
const TEXT_X = 164;
const TEXT_WIDTH = 968;

/** One flag that flies out of the picture, with its cloth `t` tall. */
const flag = (fill: string, t: number) =>
  `<path fill="${fill}" d="${clothPath({ x: 102, y: -20, pole: 62, foot: 700, drop: 62, w: 1180, t, a: 50 })}"/>`;

/** The quiet line at the foot of a flag card, beside the Festie name. A long festival name takes two lines. */
const fitNote = (value: string) => fitText(value, { weight: 500, width: 730, max: 44, min: 40, maxLines: () => 2 });

const flagDocument = (body: string, note: FittedText) =>
  svgDocument(colors.bg.primary, `${body}${textLines(note, TEXT_X, 570, colors.text.secondary)}${brandName(934, 524)}`);

/** A title in ink on a large cloth of `fill`, with a large fact and a note below it. */
async function titleCard(fill: string, title: string, fact: string, factFill: string, note: string): Promise<string> {
  const name = await fitText(title, {
    weight: 700, width: TEXT_WIDTH, max: 132, min: 100, steps: [116, 108, 100, 92, 84, 76, 70], maxLines: () => 2,
  });
  const factText = await fitText(fact, { weight: 700, width: TEXT_WIDTH, max: 64, min: 48 });
  const noteText = await fitNote(note);
  // The lines sit around the middle of the cloth, y 206, where 0.35 em centres the capitals.
  const titleY = 206 + ((name.lines.length - 1) * lineStep(name)) / 2 + name.size * 0.35;
  const factY = noteText.lines.length > 1 ? 466 : 492;
  return flagDocument(
    flag(fill, 330) + textLines(name, TEXT_X, titleY, inkOn(fill)) + textLines(factText, TEXT_X, factY, factFill),
    noteText,
  );
}

interface ShareOgInput {
  username: string;
  festivalName: string;
  artists: string[];
  total: number;
  must: number;
}

/**
 * Returns the plan card SVG: whose picks they are on an aqua flag, then the first three picks with Must See
 * first. The plan card never carries the festival hue.
 */
export async function buildShareOgSvg(input: ShareOgInput): Promise<string> {
  const title = await fitText(`${input.username}'s picks`, { weight: 700, width: TEXT_WIDTH, max: 104, min: 40 });
  let body = flag(colors.accent.aqua, 184) + textLines(title, TEXT_X, 164, inkOn(colors.accent.aqua));
  const shown = input.artists.slice(0, 3);
  for (const [i, artist] of shown.entries()) {
    const y = 322 + i * 76;
    // pickOgArtists lists Must See first, so the first `must` rows are the Must picks.
    const dot = i < input.must ? colors.priority.must : colors.priority.want;
    const row = await fitText(artist, { weight: 700, width: 920, max: 60, min: 52 });
    body += `<circle cx="${TEXT_X + 14}" cy="${y - 20}" r="14" fill="${dot}"/>${textLines(row, TEXT_X + 48, y, colors.text.primary)}`;
  }
  if (input.total === 0) {
    const empty = await fitText('No picks yet', { weight: 700, width: TEXT_WIDTH, max: 60, min: 52 });
    body += textLines(empty, TEXT_X, 322, colors.text.primary);
  }
  const more = input.total - shown.length;
  const count = shown.length > 0 ? `+${more}` : plural(more, 'set');
  return flagDocument(body, await fitNote(more > 0 ? `${count} at ${input.festivalName}` : input.festivalName));
}

interface FestivalOgInput {
  festivalName: string;
  dateRange: string | null;
  setCount: number;
  stageCount: number;
  /** Announced acts with no sets yet. With zero sets the image counts these instead of "0 sets". */
  announcedCount?: number;
  /** The festival is archived or past its last day. */
  ended?: boolean;
}

/**
 * Preview SVG for the public festival page (/f/<slug>/og.png): the festival name on a flag in the festival's own
 * colour, then the dates and a count line. The flag is the one shape in the festival hue.
 */
export async function buildFestivalOgSvg(input: FestivalOgInput): Promise<string> {
  const stages = plural(input.stageCount, 'stage');
  const stagesPart = input.stageCount > 0 ? ` · ${stages}` : '';
  const announced = input.setCount === 0 ? (input.announcedCount ?? 0) : 0;
  const counts =
    announced > 0
      ? `${plural(announced, 'act')} announced${stagesPart}`
      : input.setCount === 0
        ? `${input.ended ? 'No lineup recorded' : 'Lineup to come'}${stagesPart}`
        : `${plural(input.setCount, 'set')}${stagesPart}`;
  const summary = input.ended ? `Ended · ${counts}` : counts;
  // An ended festival's dates read in the secondary colour.
  const dateFill = input.ended ? colors.text.secondary : colors.text.primary;
  return titleCard(posterBand(input.festivalName).colour, input.festivalName, input.dateRange ?? '', dateFill, summary);
}

interface SetOgInput {
  artist: string;
  /** The stage's stored colour. Without a usable one the flag takes the festival's own colour. */
  stageColor: string | null | undefined;
  /** "Sat 9:35 PM · Circuit Grounds". */
  when: string;
  festivalName: string;
}

/** Preview SVG for one set (/set/<id>/og.png): the act on a flag in the stage's colour, then the time and the festival. */
export async function buildSetOgSvg({ artist, stageColor, when, festivalName }: SetOgInput): Promise<string> {
  const stage = parseHex(stageColor ?? '');
  const fill = stage ? stageMark(toHex(...stage), 'dark') : posterBand(festivalName).colour;
  return titleCard(fill, artist, when, colors.text.primary, festivalName);
}

interface InviteOgInput {
  crewName: string;
  /** Null for a crew with no festival or a draft one: the card then ends after the crew. */
  festivalName: string | null;
  dateRange: string | null;
}

/**
 * Preview SVG for a crew invite (/join/<code>/og.png): the crew name and "saved you a spot" on aqua, beside one
 * large flag that runs off the right edge. It shows only what the invite page shows.
 */
export async function buildInviteOgSvg({ crewName, festivalName, dateRange }: InviteOgInput): Promise<string> {
  const ink = colors.bg.primary;
  const x = 64;
  const festival = await fitText(festivalName ?? '', { weight: 700, width: 560, max: 46, min: 46, steps: [46, 42], maxLines: () => 2 });
  // Keeps "saved you a spot" clear of the festival name, which may take two lines.
  const crewHeight = festival.lines.length > 1 ? 217 : 290;
  const crew = await fitText(crewName, {
    weight: 700, width: 660, max: 132, min: 104, wrapWidth: 630, steps: [104, 96, 88, 80, 72, 64, 56, 50],
    maxLines: (size) => Math.min(size > 58 ? 3 : 4, Math.floor(crewHeight / (size * LINE_HEIGHT))),
  });
  const crewY = 128 + crew.size * 0.78 + (crew.lines.length - 1) * lineStep(crew);
  const line = (value: string, size: number): FittedText => ({ size, weight: 500, lines: [value] });
  return svgDocument(colors.accent.aqua, [
    `<path fill="${ink}" transform="translate(600 -10) scale(1.62)" d="${FESTIE_MARK_PATH}"/>`,
    brandName(52, 30, { text: { primary: ink }, brand: { nameFlag: ink } }),
    textLines(crew, x, crewY, ink),
    textLines(line('saved you a spot', 50), x, crewY + 78, ink),
    textLines(festival, x, dateRange ? 526 : 582, ink),
    textLines(line(dateRange ?? '', 46), x, 582, ink),
  ].join(''));
}

const OG_RANK: Record<string, number> = { must: 0, 'want-to-see': 1 };

/** Up to 5 picked artist names: Must See first, then Want to See; each by day, then festival time, TBA last. */
export function pickOgArtists(festival: any, picks: Record<string, string>, sep: string): string[] {
  const rows: Array<{ name: string; rank: number; tba: number; day: number; minutes: number }> = [];
  (festival?.days || []).forEach((day: any, dayIndex: number) => {
    for (const set of day?.sets || []) {
      const rank = OG_RANK[picks?.[set.id] as string];
      if (rank === undefined) continue;
      const timed = CLOCK_TIME_RE.test(String(set.startTime || ''));
      rows.push({
        // shownSetName says 'Unknown' for a set with no name; the card leaves that set out.
        name: set.displayName || set.artist || set.artists?.length ? shownSetName(set, sep) : '',
        rank,
        tba: timed ? 0 : 1,
        day: dayIndex,
        minutes: timed ? festivalStartMinutes(set.startTime) : 0,
      });
    }
  });
  rows.sort((a, b) => a.rank - b.rank || a.tba - b.tba || a.day - b.day || a.minutes - b.minutes);
  return rows.filter((r) => r.name).slice(0, 5).map((r) => r.name);
}
