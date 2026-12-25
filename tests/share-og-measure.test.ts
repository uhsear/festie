// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Unit tests (no DB) for the OG card text fitting. The helper measures each string once, at 50 px on a canvas
 * sized to the text, and scales the result. The reference here draws each printed line at its own size on a
 * fixed 4800 px canvas: every line must fit its box, and the type must be as large as the box allows.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import { buildFestivalOgSvg, buildShareOgSvg } from '../lib/helpers/share-og-image.js';

const FONT_FAMILY = 'Space Grotesk, Noto Sans, Noto Sans SC, Noto Emoji';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Ink width of a line drawn at its real size on a canvas that no line can fill. */
async function referenceWidth(value: string, size: number, weight: number) {
  if (value.trim() === '') return 0;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="4800" height="${size * 2}"><rect width="100%" height="100%" fill="#fff"/>` +
    `<text x="${size}" y="${size * 1.4}" font-family="${FONT_FAMILY}" font-size="${size}" font-weight="${weight}" fill="#000">${esc(value)}</text></svg>`;
  const { info } = await sharp(Buffer.from(svg)).trim().toBuffer({ resolveWithObject: true });
  return info.width;
}

interface Line { y: number; size: number; weight: number; value: string }

/** The `<text>` elements in document order. */
const linesOf = (svg: string): Line[] =>
  [...svg.matchAll(/<text x="\d+" y="([\d.]+)" font-family="([^"]+)" font-size="(\d+)" font-weight="(\d+)" fill="[^"]+">([^<]*)<\/text>/g)].map((m) => {
    assert.equal(m[2], FONT_FAMILY);
    return { y: Number(m[1]), size: Number(m[3]), weight: Number(m[4]), value: unesc(m[5]!) };
  });

/** The words of `value` as printed, or a cut prefix of them that ends in an ellipsis. */
function expectWords(lines: Line[], value: string, label: string) {
  const squash = (s: string) => s.replace(/\s+/g, '');
  const printed = squash(lines.map((l) => l.value).join(''));
  if (!printed.endsWith('…')) return assert.equal(printed, squash(value), label);
  assert.ok(printed.length > 1 && squash(value).startsWith(printed.slice(0, -1)), `${label} is cut, not changed: ${printed}`);
}

interface Box {
  weight: number;
  room: number;
  /** Sizes for text on one line. */
  max: number;
  min: number;
  /** Sizes for text that does not fit on one line at `min`, largest first. */
  steps?: number[];
  maxLines?: number;
}

const TITLE: Box = { weight: 700, room: 968, max: 132, min: 100, steps: [116, 108, 100, 92, 84, 76, 70], maxLines: 2 };
const DATE: Box = { weight: 700, room: 968, max: 54, min: 40 };
const USER: Box = { weight: 700, room: 968, max: 104, min: 40 };
const ACT: Box = { weight: 700, room: 904, max: 60, min: 52 };
const NOTE: Box = { weight: 500, room: 730, max: 48, min: 40, maxLines: 2 };

/** Checks that `lines` print `value` inside the box, that no larger size could, and that a cut keeps all that fits. */
async function expectLargest(lines: Line[], value: string, { weight, room, max, min, steps = [min], maxLines = 1 }: Box) {
  const { size } = lines[0]!;
  const label = `${value.slice(0, 40)} at ${size}`;
  // The helper keeps 1% headroom.
  const tooWide = async (text: string, at: number) => (await referenceWidth(text, at, weight)) > room * 0.99;
  assert.ok(lines.length <= maxLines, `${label}: ${lines.length} lines`);
  for (const line of lines) {
    assert.deepEqual([line.size, line.weight], [size, weight], label);
    assert.ok((await referenceWidth(line.value, size, weight)) <= room, `${label}: too wide: ${line.value}`);
  }
  expectWords(lines, value, label);

  const whole = lines.map((l) => l.value).join(' ') === value;
  if (whole && lines.length === 1 && size >= min) {
    // Two px up, because whole-pixel ink can hide a step of one.
    return assert.ok(size === max || (size < max && (await tooWide(value, size + 2))), `${label} can be larger`);
  }
  assert.ok(steps.includes(size), `${label} is not a step`);
  assert.ok(await tooWide(value, min), `${label} fits on one line at ${min}`);
  // Only the last step may break a word or cut the text, and only when whole words do not fit at that step.
  if (!whole) assert.equal(size, steps.at(-1), label);
  const refused = whole ? steps[steps.indexOf(size) - 1] : size;
  const words = value.split(' ');
  for (let i = maxLines === 1 ? words.length : 1; refused && i <= words.length; i++) {
    const wide = (await tooWide(words.slice(0, i).join(' '), refused)) || (await tooWide(words.slice(i).join(' '), refused));
    assert.ok(wide, `${label}: whole words fit at ${refused}`);
  }
  const last = lines.at(-1)!.value;
  if (!last.endsWith('…')) return;
  assert.equal(lines.length, maxLines, label);
  let end = 0;
  for (const line of lines) {
    const text = line.value.replace(/…$/, '');
    end = value.indexOf(text, end) + text.length;
  }
  const next = /^\s*\S/u.exec(value.slice(end))![0];
  assert.ok(await tooWide(last.replace(/…$/, `${next}…`), size), `${label}: room for more before the ellipsis`);
}

const SAMPLES = [
  'Short',
  'W'.repeat(14),
  'W'.repeat(32),
  'M&M <Fest> "q"',
  'Moonlit Orchard Music & Arts Festival',
  'Harbour Lights '.repeat(20).trim(),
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
  test('festival card: the name, the date and the place fit their boxes at the largest type', async () => {
    for (const sample of SAMPLES) {
      const lines = linesOf(await buildFestivalOgSvg({ festivalName: sample, dateRange: sample, location: 'Field' }));
      const [note] = lines.splice(-1);
      const [date] = lines.splice(-1);
      assert.equal(note!.value, 'Field');
      assert.equal(note!.size, 48);
      await expectLargest(lines, sample, TITLE);
      await expectLargest([date!], sample, DATE);
      // The place takes two lines at most, like the festival name on a plan card.
      await expectLargest(linesOf(await buildFestivalOgSvg({ festivalName: 'Fest', dateRange: null, location: sample })).slice(1), sample, NOTE);
    }
  });

  test('plan card: the name, each act and the festival line fit their boxes at the largest type', async () => {
    for (const sample of SAMPLES) {
      const svg = await buildShareOgSvg({ username: sample, festivalName: sample, artists: [sample, sample], total: 3, must: 1 });
      const [user, must, want, ...note] = linesOf(svg);
      await expectLargest([user!], `${sample}'s picks`, USER);
      for (const row of [must!, want!]) await expectLargest([row], sample, ACT);
      await expectLargest(note, `+1 at ${sample}`, NOTE);
    }
  });

  test('a real name of 37 characters prints in full, 300 characters are cut and short text keeps its size', async () => {
    const card = (festivalName: string) => buildFestivalOgSvg({ festivalName, dateRange: null, location: 'Field' });
    const real = linesOf(await card('Moonlit Orchard Music & Arts Festival')).slice(0, -1);
    assert.deepEqual(real.map((l) => l.value), ['Moonlit Orchard', 'Music & Arts Festival']);
    const long = linesOf(await card('Harbour Lights '.repeat(20).trim())).slice(0, -1);
    assert.equal(long.length, 2);
    assert.equal(long[0]!.size, 70);
    assert.ok(long[1]!.value.endsWith('…'));
    const short = await buildFestivalOgSvg({ festivalName: 'EDC', dateRange: 'Nov 6–8, 2026', location: 'Field' });
    assert.deepEqual(linesOf(short).map((l) => l.size), [132, 54, 48]);
    const plan = await buildShareOgSvg({ username: 'sam', festivalName: 'Fest', artists: ['Kaskade'], total: 2, must: 1 });
    assert.deepEqual(linesOf(plan).map((l) => l.size), [104, 60, 48]);
  });
});
