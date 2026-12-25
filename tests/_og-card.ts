// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** Reads a link-preview card SVG in parts and checks its layout by pixels, for the tests of every card. */

import assert from 'node:assert/strict';
import sharp from 'sharp';

const WIDTH = 1200;

/** The pixels that a piece of SVG covers on the 1200x630 canvas. */
export async function inkOf(fragment: string) {
  const white = fragment.replace(/fill="[^"]*"/g, 'fill="#fff"');
  const { data } = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630"/>${white}</svg>`))
    .extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  return data;
}

const SIGN_RE = /<g data-sign="[\s\S]*?<\/g>/g;

/** The drawn parts of a card: the large shape, the Festie name, and each priority sign and text line. */
export function partsOf(svg: string) {
  const name = /<g transform[\s\S]*?<\/g>/.exec(svg)![0];
  const rest = svg.replace(name, '');
  return {
    name,
    shapes: rest.replace(SIGN_RE, '').match(/<path [^>]*\/>/g) ?? [],
    signs: rest.match(SIGN_RE) ?? [],
    texts: rest.match(/<text [^>]*>[^<]*<\/text>/g) ?? [],
  };
}

export const HALF = 128;
const overlap = (a: Buffer, b: Buffer) => a.some((v, i) => v > HALF && b[i]! > HALF);

/**
 * Checks a card by its pixels: no ink in the margins except the flag itself, no two parts on top of each other,
 * and each text wholly on the shape (`onShape` lines from the top) or wholly clear of it. Text is 40 px or more.
 */
export async function expectLayout(svg: string, onShape: number) {
  const { name, shapes, signs, texts } = partsOf(svg);
  assert.equal(shapes.length, 1, 'one large shape');
  const shape = await inkOf(shapes[0]!);
  const parts = await Promise.all([...texts, ...signs, name].map(async (part) => ({ part, ink: await inkOf(part) })));
  for (const [i, { part, ink }] of parts.entries()) {
    assert.ok(ink.some((v) => v > HALF), `nothing drawn for ${part.slice(0, 200)}`);
    ink.forEach((v, at) => {
      const x = at % WIDTH;
      const y = Math.floor(at / WIDTH);
      const right = part === name ? 1160 : 1136;
      if (v > 0 && (x < 56 || x > right || y < 16 || y > 606)) assert.fail(`ink in the margin at ${x},${y}: ${part.slice(0, 200)}`);
    });
    for (const other of parts.slice(i + 1)) assert.ok(!overlap(ink, other.ink), `${part.slice(0, 200)} runs into ${other.part.slice(0, 200)}`);
    if (i < onShape) assert.ok(!ink.some((v, at) => v > HALF && shape[at]! <= HALF), `leaves the cloth: ${part}`);
    else assert.ok(!overlap(ink, shape), `touches the flag: ${part.slice(0, 200)}`);
  }
  for (const text of texts) assert.ok(Number(/font-size="(\d+)"/.exec(text)![1]) >= 40, text);
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 7 }).toBuffer();
  const meta = await sharp(png).metadata();
  assert.deepEqual([meta.width, meta.height], [1200, 630]);
  return png;
}

/** The printed words of a card, line by line. */
export const words = (svg: string) => partsOf(svg).texts.map((t) => Array.from(t.matchAll(/>([^<]*)/g), (m) => m[1]).join(''));
