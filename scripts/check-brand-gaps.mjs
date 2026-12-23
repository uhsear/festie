#!/usr/bin/env node
/**
 * check-brand-gaps.mjs: rasterises the brand mark masters in docs/brand and checks that the ground between
 * the flag's upper and lower strip stays open at small sizes (DP-71). A pixel is covered when the mark
 * touches any of it, so anti-aliased edges count as the mark. A render at 2048 px finds the columns that
 * cross both strips and where the ground lies in each. The script fails when
 *   - those columns are not one unbroken span (the strips touch), or the span is under a quarter of the box,
 *   - at a tested size, a pixel column inside the span has no uncovered pixel in that ground.
 * Cases: mark-small.svg at 16 and 32 px (the favicon sizes), mark.svg at 32 and 512 px, and both Daylight
 * masters. The main mark is not tested at 16 px: under 32 px the small master is the rule.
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
const REFERENCE = 2048;

/** covered(x, y) for the master drawn at `size` px. */
async function coverage(svg, size) {
  const { data, info } = await sharp(svg, { density: (72 * size) / 512 }).resize(size, size).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return (x, y) => data[(y * size + x) * info.channels + 3] > 0;
}

/** The ground between the two lowest covered runs of a column as [first row, end row], or null for one run. The notch at the pole's top is a higher run. */
function slit(covered, x, size) {
  const runs = [];
  for (let y = 0; y < size; y++) {
    if (!covered(x, y)) continue;
    if (runs.at(-1)?.[1] === y) runs.at(-1)[1]++;
    else runs.push([y, y + 1]);
  }
  return runs.length > 1 ? [runs.at(-2)[1], runs.at(-1)[0]] : null;
}

let failed = false;
const report = (ok, message) => {
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
};
for (const [file, sizes] of CASES) {
  const svg = readFileSync(root(file));
  const reference = await coverage(svg, REFERENCE);
  const slits = Array.from({ length: REFERENCE }, (_, x) => slit(reference, x, REFERENCE));
  const [first, last] = [slits.findIndex(Boolean), slits.findLastIndex(Boolean)];
  const broken = slits.slice(first, last + 1).filter((s) => !s).length;
  const span = first === -1 ? 0 : last + 1 - first;
  report(span >= REFERENCE / 4 && broken === 0, `${file}: both strips cross ${((100 * span) / REFERENCE).toFixed(1)}% of the box, ${broken} closed columns`);
  for (const size of sizes) {
    const covered = await coverage(svg, size);
    const unit = REFERENCE / size;
    let tested = 0;
    let closed = 0;
    for (let x = Math.ceil(first / unit); (x + 1) * unit <= last + 1; x++) {
      const inside = slits.slice(x * unit, (x + 1) * unit).filter(Boolean);
      const [top, bottom] = [Math.min(...inside.map((s) => s[0])), Math.max(...inside.map((s) => s[1]))];
      tested++;
      let open = false;
      for (let y = Math.ceil(top / unit); (y + 1) * unit <= bottom; y++) open ||= !covered(x, y);
      if (!open) closed++;
    }
    report(tested > 0 && closed === 0, `${file} @${size}px: ${tested} pixel columns cross both strips, ${closed} without a ground pixel`);
  }
}
if (failed) {
  console.error('The ground between the flag strips is not open. Use mark-small.svg under 32 px, or widen the gap in the shared path.');
  process.exit(1);
}
