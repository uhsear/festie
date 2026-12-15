// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Link-preview images (og:image) for the public share and festival pages: 1200x630
 * SVGs that routes/share.ts and routes/pages.ts convert to PNG with sharp.
 *
 * The lockup is drawn from the shared brand paths (packages/shared/src/brand), so the brand needs no
 * server font. Festival names, dates and artist names are live text in the server's sans font:
 * outlining arbitrary text needs a bundled font file, and a font change on the production host is
 * an owner decision.
 */

import { escapeHtml } from './sanitize.js';
import { festieLockupHorizontalLayers } from '../../packages/shared/src/brand/festieLockup';
import { colors } from '../../packages/shared/src/tokens/colors';
import { posterBand } from '../../packages/shared/src/utils/festivalTint';
import { festivalStartMinutes } from '../time-zone.js';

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

const text = (x: number, y: number, size: number, fill: string, value: string, weight = 400, anchor = 'start', squeezeTo?: number) =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}"${squeezeTo ? ` textLength="${squeezeTo}" lengthAdjust="spacingAndGlyphs"` : ''}>${escapeHtml(value)}</text>`;

/** Room for text between the margins. */
const USABLE_WIDTH = OG_WIDTH - 2 * MARGIN;

/**
 * The width to squeeze `value` into when a rough bold-sans estimate says it would run past the
 * margins, else undefined. Capitals and wide glyphs count heavier than lower case.
 * shortcut: an estimate, not a measurement (no font file on the server); bundle a font to measure.
 */
function fitWidth(value: string, size: number, indent = 0): number | undefined {
  const em = [...value].reduce((sum, ch) => sum + (/[A-Z0-9WM@%&]|[^\u0020-\u024f]/.test(ch) ? 0.76 : ch === ' ' ? 0.3 : 0.58), 0);
  return em * size > USABLE_WIDTH - indent ? USABLE_WIDTH - indent : undefined;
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
export function buildShareOgSvg(input: ShareOgInput): string {
  const festivalName = truncate(input.festivalName, 32);
  const userLine = `${truncate(input.username, 24)}'s picks`;
  const lines = [
    lockup(MARGIN, 52, 56),
    `<rect x="0" y="0" width="8" height="${OG_HEIGHT}" fill="${colors.accent.aqua}"/>`,
    text(MARGIN, 172, 54, colors.text.primary, festivalName, 700, 'start', fitWidth(festivalName, 54)),
    text(MARGIN, 220, 30, colors.text.secondary, userLine, 400, 'start', fitWidth(userLine, 30)),
  ];
  // pickOgArtists lists Must See first, so the first `must` rows are the Must picks.
  let y = 296;
  input.artists.slice(0, 5).forEach((artist, i) => {
    const isMust = i < input.must;
    const size = isMust ? 46 : 32;
    const dot = isMust ? colors.priority.must : colors.priority.want;
    lines.push(`<circle cx="${MARGIN + 10}" cy="${y - size * 0.32}" r="${isMust ? 9 : 6}" fill="${dot}"/>`);
    const row = truncate(artist, 28);
    lines.push(
      text(MARGIN + 36, y, size, isMust ? colors.text.primary : colors.text.secondary, row, isMust ? 700 : 500, 'start', fitWidth(row, size, 36)),
    );
    y += isMust ? 58 : 46;
  });
  if (input.total === 0) lines.push(text(MARGIN, 296, 40, colors.text.secondary, 'No picks yet', 500));
  lines.push(
    text(MARGIN, 592, 26, colors.text.secondary, input.total === 0 ? 'Picks to come' : `${plural(input.total, 'set')}${input.must > 0 ? ` · ${input.must} Must See` : ''}`),
  );
  if (input.location) lines.push(text(OG_WIDTH - MARGIN, 592, 26, colors.text.secondary, truncate(input.location, 40), 400, 'end'));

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
export function buildFestivalOgSvg(input: FestivalOgInput): string {
  const festivalName = truncate(input.festivalName, 32);
  const lines = [
    `<rect x="0" y="0" width="${OG_WIDTH}" height="${BAND_HEIGHT}" fill="${posterBand(input.festivalName).colour}"/>`,
    lockup(MARGIN, 76, 56),
    text(MARGIN, 280, headlineSize(festivalName), colors.text.primary, festivalName, 700, 'start', fitWidth(festivalName, headlineSize(festivalName))),
  ];
  // Aqua marks a live festival; an ended one reads in the secondary colour and says so below.
  if (input.dateRange) {
    const dateLine = truncate(input.dateRange, 30);
    lines.push(text(MARGIN, 366, 52, input.ended ? colors.text.secondary : colors.accent.aqua, dateLine, 700, 'start', fitWidth(dateLine, 52)));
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
  lines.push(text(MARGIN, 440, 38, colors.text.primary, summary, 500));
  if (input.location) lines.push(text(MARGIN, 592, 28, colors.text.secondary, truncate(input.location, 48)));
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
