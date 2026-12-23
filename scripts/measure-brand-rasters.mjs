#!/usr/bin/env node
/**
 * measure-brand-rasters.mjs: reports, for each brand raster, the mark's bounding box as a percentage of
 * the canvas, the farthest mark pixel from the centre (radius as a percentage of the canvas width) and the
 * four corner pixel colours. With --check it also fails when:
 *   - an opaque raster's corners are not its token colour (accent.aqua for an icon tile, else bg.primary, both Stage),
 *   - an adaptive foreground or monochrome mark leaves the circular safe zone (centre 66 of 108 dp),
 *   - the maskable icon's mark leaves the PWA safe circle (80% of the canvas),
 *   - a splash icon mark leaves the Android 12 circular mask (centre 2/3 of the canvas; an emulator capture confirms the mask size).
 * The mark is every pixel with alpha above 16 on transparent art, or every pixel that differs from the
 * top-left corner colour by more than 24 in any channel on opaque art.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = (rel) => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const token = (re) => re.exec(readFileSync(root('packages/shared/src/tokens/colors.ts'), 'utf8'))[1];
const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const WANT = {
  ground: hexToRgb(token(/bg:\s*\{\s*primary:\s*'(#[0-9a-f]{6})'/i)),
  tile: hexToRgb(token(/accent:\s*\{[^}]*?\baqua:\s*'(#[0-9a-f]{6})'/i)),
};
const SAFE_ADAPTIVE = 66 / 108; // diameter of the guaranteed-visible circle, as a share of the 108 dp canvas
const SAFE_MASKABLE = 0.8; // PWA maskable safe circle, as a share of the canvas
const SAFE_SPLASH = 2 / 3; // Android 12 splash icon mask, as a share of the icon canvas

// kind: tile = opaque raster that must sit on the Stage accent; ground = opaque on the stage ground;
// layer = transparent art, no ground check.
const FILES = [
  { rel: 'packages/web/public/apple-touch-icon.png', kind: 'tile' },
  { rel: 'packages/web/public/icons/icon-192.png', kind: 'tile' },
  { rel: 'packages/web/public/icons/icon-512.png', kind: 'tile' },
  { rel: 'packages/web/public/icons/icon-maskable-512.png', kind: 'tile', safe: SAFE_MASKABLE },
  { rel: 'packages/mobile/assets/icon.png', kind: 'tile' },
  { rel: 'packages/mobile/assets/icon-tinted.png', kind: 'ground' },
  { rel: 'packages/mobile/assets/favicon.png', kind: 'layer' },
  { rel: 'packages/mobile/assets/android-icon-background.png', kind: 'tile' },
  { rel: 'packages/mobile/assets/android-icon-foreground.png', kind: 'layer', safe: SAFE_ADAPTIVE },
  { rel: 'packages/mobile/assets/android-icon-monochrome.png', kind: 'layer', safe: SAFE_ADAPTIVE },
  { rel: 'packages/mobile/assets/notification-icon.png', kind: 'layer' },
  { rel: 'packages/mobile/assets/splash-icon.png', kind: 'layer', safe: SAFE_SPLASH },
];

async function measure({ rel, kind, safe }) {
  const { data, info } = await sharp(root(rel)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const px = (x, y) => Array.from(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));
  const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
  const base = corners[0];
  const isMark = (p) => (base[3] < 255 || kind === 'layer' ? p[3] > 16 : [0, 1, 2].some((c) => Math.abs(p[c] - base[c]) > 24));
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  let farthest = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isMark(px(x, y))) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      farthest = Math.max(farthest, Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2));
    }
  }
  return { rel, kind, safe, w, h, corners, bbox: [x0, y0, x1 + 1, y1 + 1], farthestPct: (200 * farthest) / w };
}

// The notification icon is tinted by alpha: every visible pixel must be white, and the mark's edges must sit on
// a 2 dp grid (8 px of the 96 px canvas) so they land on whole pixels at mdpi, hdpi, xhdpi, xxhdpi and xxxhdpi.
async function notificationIconProblems(rel) {
  const { data, info } = await sharp(root(rel)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const problems = [];
  let [x0, y0, x1, y1] = [info.width, info.height, -1, -1];
  for (let i = 0; i < info.width * info.height; i++) {
    if (data[i * 4 + 3] <= 16) continue;
    if (data[i * 4] < 255 || data[i * 4 + 1] < 255 || data[i * 4 + 2] < 255) problems.push(`${rel}: pixel ${i} is not white`);
    const [x, y] = [i % info.width, Math.floor(i / info.width)];
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
  }
  const step = info.width / 12;
  for (const [name, v] of Object.entries({ left: x0, top: y0, right: x1, bottom: y1 })) {
    if (v % step) problems.push(`${rel}: ${name} edge at ${v} px is off the ${step} px (2 dp) grid`);
  }
  return problems.slice(0, 5);
}

const check = process.argv.includes('--check');
const errors = [];
for (const file of FILES) {
  const m = await measure(file);
  const pct = (v, size) => ((100 * v) / size).toFixed(1);
  const [x0, y0, x1, y1] = m.bbox;
  console.log(`${m.rel} ${m.w}x${m.h}`);
  console.log(`  mark bbox x ${pct(x0, m.w)}-${pct(x1, m.w)}%  y ${pct(y0, m.h)}-${pct(y1, m.h)}%  (width ${pct(x1 - x0, m.w)}%, height ${pct(y1 - y0, m.h)}%)`);
  console.log(`  farthest mark pixel from centre: ${m.farthestPct.toFixed(1)}% of canvas diameter${m.safe ? `  (limit ${(100 * m.safe).toFixed(1)}%)` : ''}`);
  console.log(`  corners (RGBA): ${m.corners.map((c) => `(${c.join(',')})`).join(' ')}`);
  if (!check) continue;
  if (m.kind !== 'layer') {
    const want = WANT[m.kind];
    for (const c of m.corners) if (c[3] !== 255 || want.some((v, i) => v !== c[i])) errors.push(`${m.rel}: corner (${c.join(',')}) is not ${m.kind} rgb(${want.join(',')})`);
  }
  if (m.safe && m.farthestPct > 100 * m.safe) errors.push(`${m.rel}: mark reaches ${m.farthestPct.toFixed(1)}% of the canvas diameter, limit ${(100 * m.safe).toFixed(1)}%`);
}
if (check) for (const rel of ['packages/mobile/assets/notification-icon.png', 'packages/web/public/icons/badge-96.png']) errors.push(...(await notificationIconProblems(rel)));
if (check) {
  if (errors.length) {
    console.error(`measure-brand-rasters: ${errors.length} problem(s)\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }
  console.log('measure-brand-rasters: ok');
}
