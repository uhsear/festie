// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Link-preview images (og:image) for the public share and festival pages: 1200x630
 * SVGs that routes/share.ts and routes/pages.ts convert to PNG with sharp.
 *
 * The lockup is drawn from the shared brand paths (packages/shared/src/brand). Festival names, dates
 * and artist names are live text in the fonts bundled under assets/og-fonts (Noto Sans, Noto Sans SC,
 * Noto Emoji), so Latin, CJK and emoji draw the same on every host. Lines are measured with sharp
 * and shrunk to fit the margins.
 */

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { escapeHtml } from './sanitize.js';
import { festieLockupHorizontalLayers } from '../../packages/shared/src/brand/festieLockup';
import { colors } from '../../packages/shared/src/tokens/colors';
import { posterBand } from '../../packages/shared/src/utils/festivalTint';
import { festivalStartMinutes } from '../time-zone.js';

// Point fontconfig at the bundled fonts before sharp renders its first text. The helper sits two
// folders below the repo root under tsx and one below it in the dist/server.js bundle.
const fontsConf = ['../../assets/og-fonts/fonts.conf', '../assets/og-fonts/fonts.conf']
  .map((rel) => fileURLToPath(new URL(rel, import.meta.url)))
  .find((candidate) => existsSync(candidate));
if (fontsConf) process.env.FONTCONFIG_FILE = fontsConf;

/** Latin first, then CJK, then emoji: the fallback order for every glyph. */
const FONT_FAMILY = 'Noto Sans, Noto Sans SC, Noto Emoji';

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const MARGIN = 64;
/** Height of the festival-hue band on the festival card (POSTER.band.height). */
const BAND_HEIGHT = 24;

/** 24-hour `HH:MM`, the stored set time format. */
export const CLOCK_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

interface ShareOgInput {
  username: string;
  festivalName: string;
  location: string;
  artists: string[];
  total: number;
  must: number;
}

/** "1 set", "2 sets". */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function truncate(value: string, max: number) {
  const chars = [...String(value ?? '')];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
}

/** Room for text between the margins. */
const USABLE_WIDTH = OG_WIDTH - 2 * MARGIN;

/**
 * Code points whose widest ink was measured with the bundled fonts at every size the cards use:
 * Basic Latin to Latin Extended-A, the ellipsis, kana, CJK ideographs, hangul syllables, ZWJ, VS16,
 * and the emoji blocks below. None passes 1.33 em (a W at weight 700 is 1.16 em, a wide emoji 1.33).
 * Anything outside has glyphs that draw far wider (U+01C4 1.5 em, Myanmar, Tamil, cuneiform up to
 * 4.4 em, or a missing glyph drawn as a hex box), so such text is always measured on the full canvas.
 */
const BOUNDED_INK_RE = /^(?:[\u0020-\u017F\u2026\u2600-\u26FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7A3\u{1F300}-\u{1F64F}\u{1F900}-\u{1F9FF}]|\u200D|\uFE0F)*$/u;
/** Ink per code point for BOUNDED_INK_RE text stays under this, in em. */
const MAX_INK_EM = 1.4;
const MEASURE_CANVAS_MAX = OG_WIDTH * 4;

const MEASURE_CACHE_MAX = 500;
const measureCache = new Map<string, number>();

/** Ink width in px of `value` drawn alone at `size`, read from the trimmed render. */
async function measureWidth(value: string, size: number, weight: number): Promise<number> {
  if (value.trim() === '') return 0;
  const key = `${size}|${weight}|${value}`;
  const hit = measureCache.get(key);
  if (hit !== undefined) return hit;
  // Text with bounded ink only needs room for itself: a wider canvas costs rasterising and trimming empty pixels.
  const canvasWidth = BOUNDED_INK_RE.test(value)
    ? Math.min(MEASURE_CANVAS_MAX, Math.ceil([...value].length * size * MAX_INK_EM + 2 * size))
    : MEASURE_CANVAS_MAX;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${size * 2}">` +
    `<rect width="100%" height="100%" fill="#fff"/>` +
    `<text x="${size}" y="${size * 1.4}" font-family="${FONT_FAMILY}" font-size="${size}" font-weight="${weight}" fill="#000">${escapeHtml(value)}</text></svg>`;
  const { info } = await sharp(Buffer.from(svg)).trim().toBuffer({ resolveWithObject: true });
  if (measureCache.size >= MEASURE_CACHE_MAX) measureCache.delete(measureCache.keys().next().value!);
  measureCache.set(key, info.width);
  return info.width;
}

/** One text line. The font size drops from `size` only when the measured width passes `maxWidth`. */
async function text(x: number, y: number, size: number, fill: string, value: string, weight = 400, anchor = 'start', maxWidth = USABLE_WIDTH) {
  // Bounded-ink text that cannot overflow keeps its size, so the measuring render is skipped.
  const mayOverflow = !BOUNDED_INK_RE.test(value) || [...value].length * size * MAX_INK_EM > maxWidth;
  const width = mayOverflow ? await measureWidth(value, size, weight) : 0;
  // 1% headroom covers hinting differences between sizes.
  const fitted = width > maxWidth ? Math.max(8, Math.floor((size * maxWidth * 0.99) / width)) : size;
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FONT_FAMILY}" font-size="${fitted}" font-weight="${weight}" fill="${fill}">${escapeHtml(value)}</text>`;
}

/** Horizontal lockup (the Trail F mark, then "ESTIE") from the shared path data, drawn `height` px tall. */
const lockup = (x: number, y: number, height: number) =>
  `<g transform="translate(${x} ${y}) scale(${height / 140})">` +
  festieLockupHorizontalLayers(colors)
    .map(
      (layer) =>
        `<g transform="${layer.transform}">${layer.parts.map((p) => `<path fill="${p.fill}" fill-rule="evenodd" d="${p.d}"/>`).join('')}</g>`,
    )
    .join('') +
  '</g>';

/** Flat stage ground. The brand has no glow, ray or gradient, so every card starts from this frame. */
const frame = () => `<rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${colors.bg.primary}"/>`;

const svgDocument = (lines: string[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">${frame()}${lines.join('')}</svg>`;

/** Shorter festival names get larger type. */
const headlineSize = (name: string) => ([...name].length <= 16 ? 84 : [...name].length <= 24 ? 68 : 54);

/**
 * Returns the plan card SVG: the festival, then the picks as a stack with Must See largest.
 * Aqua only: the plan card never carries the festival hue. Every text value is escaped;
 * escapeHtml's entities are valid XML.
 */
export async function buildShareOgSvg(input: ShareOgInput): Promise<string> {
  const festivalName = truncate(input.festivalName, 32);
  const userLine = `${truncate(input.username, 24)}'s picks`;
  const lines = [
    lockup(MARGIN, 52, 56),
    `<rect x="0" y="0" width="8" height="${OG_HEIGHT}" fill="${colors.accent.aqua}"/>`,
    await text(MARGIN, 172, 54, colors.text.primary, festivalName, 700),
    await text(MARGIN, 220, 30, colors.text.secondary, userLine, 400),
  ];
  // pickOgArtists lists Must See first, so the first `must` rows are the Must picks.
  let y = 296;
  for (const [i, artist] of input.artists.slice(0, 5).entries()) {
    const isMust = i < input.must;
    const size = isMust ? 46 : 32;
    const dot = isMust ? colors.priority.must : colors.priority.want;
    lines.push(`<circle cx="${MARGIN + 10}" cy="${y - size * 0.32}" r="${isMust ? 9 : 6}" fill="${dot}"/>`);
    const row = truncate(artist, 28);
    lines.push(await text(MARGIN + 36, y, size, isMust ? colors.text.primary : colors.text.secondary, row, isMust ? 700 : 500, 'start', USABLE_WIDTH - 36));
    y += isMust ? 58 : 46;
  }
  if (input.total === 0) lines.push(await text(MARGIN, 296, 40, colors.text.secondary, 'No picks yet', 500));
  if (input.total > 0) {
    lines.push(await text(MARGIN, 592, 26, colors.text.secondary, `${plural(input.total, 'set')}${input.must > 0 ? ` · ${input.must} Must See` : ''}`));
  }
  // The location ends at the right margin, so it gets less room than the count line on the left.
  if (input.location) lines.push(await text(OG_WIDTH - MARGIN, 592, 26, colors.text.secondary, truncate(input.location, 40), 400, 'end', 600));

  return svgDocument(lines);
}

interface FestivalOgInput {
  festivalName: string;
  dateRange: string | null;
  location: string;
  setCount: number;
  stageCount: number;
  /** Announced acts with no sets yet. With zero sets the image counts these instead of "0 sets". */
  announcedCount?: number;
  /** The festival is archived or past its last day. */
  ended?: boolean;
}

/**
 * Preview SVG for the public festival page (/f/<slug>/og.png): the festival name, a large date
 * line and a count line. The one band along the top edge carries the festival hue (OD-4 C);
 * `posterBand` swaps in the neutral stage colour when the hue is near coral or aqua or too dark.
 */
export async function buildFestivalOgSvg(input: FestivalOgInput): Promise<string> {
  const festivalName = truncate(input.festivalName, 32);
  const lines = [
    `<rect x="0" y="0" width="${OG_WIDTH}" height="${BAND_HEIGHT}" fill="${posterBand(input.festivalName).colour}"/>`,
    lockup(MARGIN, 76, 56),
    await text(MARGIN, 280, headlineSize(festivalName), colors.text.primary, festivalName, 700),
  ];
  // Aqua marks a live festival; an ended one reads in the secondary colour and says so below.
  if (input.dateRange) {
    const dateLine = truncate(input.dateRange, 30);
    lines.push(await text(MARGIN, 366, 52, input.ended ? colors.text.secondary : colors.accent.aqua, dateLine, 700));
  }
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
  lines.push(await text(MARGIN, 440, 38, colors.text.primary, summary, 500));
  if (input.location) lines.push(await text(MARGIN, 592, 28, colors.text.secondary, truncate(input.location, 48)));
  return svgDocument(lines);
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
      const names = Array.isArray(set.artists) ? set.artists.map((a: any) => a?.name).filter(Boolean) : [];
      rows.push({
        name: set.displayName || (names.length > 0 ? names.join(` ${sep} `) : String(set.artist || '')),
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
