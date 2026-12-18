// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Unit tests (no DB) for the OG card text fitting. The measuring canvas is sized to the text and the
 * measuring render is skipped for text that cannot overflow; both must pick the same font size as the
 * old fixed 4800 px canvas, which this file keeps as the reference.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import { buildFestivalOgSvg, buildShareOgSvg } from '../lib/helpers/share-og-image.js';

const FONT_FAMILY = 'Noto Sans, Noto Sans SC, Noto Emoji';
const USABLE = 1200 - 2 * 64;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** The measuring render before the canvas was sized to the text. */
async function referenceSize(value: string, size: number, weight: number, maxWidth: number) {
  if (value.trim() === '') return size;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="4800" height="${size * 2}"><rect width="100%" height="100%" fill="#fff"/>` +
    `<text x="${size}" y="${size * 1.4}" font-family="${FONT_FAMILY}" font-size="${size}" font-weight="${weight}" fill="#000">${esc(value)}</text></svg>`;
  const { info } = await sharp(Buffer.from(svg)).trim().toBuffer({ resolveWithObject: true });
  return info.width > maxWidth ? Math.max(8, Math.floor((size * maxWidth * 0.99) / info.width)) : size;
}

/** Font sizes of the `<text>` elements, in document order. */
const fontSizes = (svg: string) => [...svg.matchAll(/<text [^>]*font-size="(\d+)"/g)].map((m) => Number(m[1]));

const headlineSize = (name: string) => ([...name].length <= 16 ? 84 : [...name].length <= 24 ? 68 : 54);
const clip = (v: string, max: number) => ([...v].length > max ? `${[...v].slice(0, max).join('')}…` : v);

const SAMPLES = [
  'Short',
  'W'.repeat(14),
  'W'.repeat(32),
  'M&M <Fest> "q"',
  '東京ミュージックフェスティバル二千二十七年',
  'ミュージックフェスティバル',
  '한국음악축제한국음악축제',
  '🎪'.repeat(12),
  '👨‍👩‍👧'.repeat(6),
  'Mixed ミュ 🎪 Fest',
  '&'.repeat(30),
  // Outside the measured ranges: hex boxes and wide glyphs run past 1.4 em per code point, so these take the full canvas.
  '\u102A'.repeat(6),
  '\u01C4'.repeat(9),
  '\u{1242B}'.repeat(17),
  'ab\u2E3Bcd\u2E3Bef\u2E3Bgh',
];

describe('OG text fitting matches the fixed-canvas measure', () => {
  test('festival card: headline, date and location sizes', async () => {
    for (const sample of SAMPLES) {
      const name = clip(sample, 32);
      const date = clip(sample, 30);
      const location = clip(sample, 48);
      const svg = await buildFestivalOgSvg({ festivalName: sample, dateRange: sample, location: sample, setCount: 2, stageCount: 1 });
      const [headline, dateSize, , locationSize] = fontSizes(svg);
      assert.equal(headline, await referenceSize(name, headlineSize(name), 700, USABLE), `headline ${sample}`);
      assert.equal(dateSize, await referenceSize(date, 52, 700, USABLE), `date ${sample}`);
      assert.equal(locationSize, await referenceSize(location, 28, 400, USABLE), `location ${sample}`);
    }
  });

  test('plan card: festival, user line, must and want rows, location sizes', async () => {
    for (const sample of SAMPLES) {
      const svg = await buildShareOgSvg({ username: sample, festivalName: sample, location: sample, artists: [sample, sample], total: 2, must: 1 });
      const [festival, user, must, want, , location] = fontSizes(svg);
      assert.equal(festival, await referenceSize(clip(sample, 32), 54, 700, USABLE), `festival ${sample}`);
      assert.equal(user, await referenceSize(`${clip(sample, 24)}'s picks`, 30, 400, USABLE), `user ${sample}`);
      assert.equal(must, await referenceSize(clip(sample, 28), 46, 700, USABLE - 36), `must ${sample}`);
      assert.equal(want, await referenceSize(clip(sample, 28), 32, 500, USABLE - 36), `want ${sample}`);
      assert.equal(location, await referenceSize(clip(sample, 40), 26, 400, 600), `location ${sample}`);
    }
  });

  test('wide text still shrinks and short text keeps its size', async () => {
    const wide = fontSizes(await buildFestivalOgSvg({ festivalName: 'W'.repeat(32), dateRange: null, location: '', setCount: 1, stageCount: 1 }));
    assert.ok((wide[0] ?? 54) < 54, `32 W shrinks below 54, got ${wide[0]}`);
    const short = fontSizes(await buildFestivalOgSvg({ festivalName: 'EDC', dateRange: null, location: '', setCount: 1, stageCount: 1 }));
    assert.equal(short[0], 84);
  });
});
