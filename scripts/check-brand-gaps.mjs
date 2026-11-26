#!/usr/bin/env node
/**
 * check-brand-gaps.mjs: rasterises each part of the brand mark masters in docs/brand and checks that the
 * gaps between parts stay pure ground pixels at small sizes (DP-71). A pixel belongs to a part when the
 * part covers any of it, so anti-aliased edges count as the part. For each render the script fails when
 *   - one pixel is covered by two parts (they overlap),
 *   - two different parts sit next to each other in a row or column with no uncovered pixel between them,
 *   - no gap between two parts exists at all.
 * Cases: mark-small.svg at 16 and 32 px (the favicon sizes), mark.svg at 32 and 512 px, and both Daylight
 * masters. The main mark is not tested at 16 px: under 24 px the small master is the rule.
 * Parts are the <path> elements in file order; their fills are not read.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = (rel) => fileURLToPath(new URL(`../docs/brand/${rel}`, import.meta.url));
const CASES = [
  ['mark-small.svg', [16, 32]],
  ['mark.svg', [32, 512]],
  ['mark-small-daylight.svg', [16, 32]],
  ['mark-daylight.svg', [32, 512]],
];

async function coverage(open, d, size) {
  const svg = `${open}<path d="${d}" fill="#000" fill-rule="evenodd"/></svg>`;
  const { data, info } = await sharp(Buffer.from(svg), { density: (72 * size) / 512 }).resize(size, size).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return Array.from({ length: size * size }, (_, i) => data[i * info.channels + 3] > 0);
}

function scan(labels, size) {
  let touching = 0;
  let gaps = 0;
  for (const along of [(line, i) => line * size + i, (line, i) => i * size + line]) {
    for (let line = 0; line < size; line++) {
      let last = -1;
      let uncovered = 0;
      for (let i = 0; i < size; i++) {
        const label = labels[along(line, i)];
        if (label === -1) {
          uncovered++;
        } else {
          if (last !== -1 && label !== last) uncovered === 0 ? touching++ : gaps++;
          last = label;
          uncovered = 0;
        }
      }
    }
  }
  return { touching, gaps };
}

let failed = false;
for (const [file, sizes] of CASES) {
  const svg = readFileSync(root(file), 'utf8');
  const open = svg.match(/<svg[^>]*>/)[0];
  const ds = [...svg.matchAll(/<path[^>]*? d="([^"]+)"/g)].map((m) => m[1]);
  for (const size of sizes) {
    const masks = await Promise.all(ds.map((d) => coverage(open, d, size)));
    let overlap = 0;
    const labels = Array.from({ length: size * size }, (_, i) => {
      const hits = masks.map((m, p) => (m[i] ? p : -1)).filter((p) => p !== -1);
      if (hits.length > 1) overlap++;
      return hits.length ? hits[0] : -1;
    });
    const { touching, gaps } = scan(labels, size);
    const ok = overlap === 0 && touching === 0 && gaps > 0;
    if (!ok) failed = true;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${file} @${size}px: overlapping pixels ${overlap}, touching parts ${touching}, ground gaps ${gaps}`);
  }
}
if (failed) {
  console.error('A gap between mark parts is not a pure ground pixel. Use mark-small.svg under 24 px or redraw on the grid.');
  process.exit(1);
}
