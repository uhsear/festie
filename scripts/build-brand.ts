// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Writes every brand file from the shared path data in packages/shared/src/brand/festieMark.ts and the
 * colour tokens, so a change to the mark reaches each platform with one command:
 *
 *   node --import tsx/esm scripts/build-brand.ts          masters, icons, favicon, email header
 *   node --import tsx/esm scripts/build-brand.ts --text   also the four graphics that hold sentences
 *
 * The --text graphics (og-image.png, the GitHub social preview, the Play feature graphic and
 * clear-space.png) set sentences in Space Grotesk. librsvg cannot read the repository's woff2 files, so
 * install the face (OFL) first, or set FONTCONFIG_PATH to a folder whose fonts.conf lists it. Without the
 * face librsvg substitutes another one and prints no warning: look at the four files before you commit.
 *
 * The masters hold baked coordinates: placement happens here, so no master carries a transform.
 * Rules for use are in docs/brand/README.md. After a run, also run `npm run build:static-pages`,
 * `npm run check:brand-gaps` and `npm run check:brand-rasters`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import {
  FESTIE_MARK_PATHS,
  FESTIE_MARK_SMALL_PATHS,
  FESTIE_WORDMARK_PATH,
  festieMarkFills,
  type FestieMarkFills,
} from '../packages/shared/src/brand/festieMark';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const withText = process.argv.includes('--text');

type Palette = typeof colors | typeof colorsDaylight;
type Paths = Partial<Record<keyof FestieMarkFills, string>>;

// ── Path placement ───────────────────────────────────────────────────
const num = (v: number) => String(Number(v.toFixed(3)));

/** Scales path data by `s`, then moves it by (tx, ty). Handles the absolute M, H, V, A and Z the shared paths use. */
function place(d: string, s: number, tx = 0, ty = 0): string {
  return d.replace(/([MHVA])([^MHVAZ]*)/g, (_, cmd: string, args: string) => {
    const v = args.trim().split(/\s+/).map(Number);
    if (cmd === 'H') return `H${num(v[0]! * s + tx)}`;
    if (cmd === 'V') return `V${num(v[0]! * s + ty)}`;
    if (cmd === 'M') return `M${num(v[0]! * s + tx)} ${num(v[1]! * s + ty)}`;
    return `A${num(v[0]! * s)} ${num(v[1]! * s)} ${v[2]} ${v[3]} ${v[4]} ${num(v[5]! * s + tx)} ${num(v[6]! * s + ty)}`;
  });
}

const pathEl = (fill: string, d: string) => `<path fill="${fill}" fill-rule="evenodd" d="${d}"/>`;

/** One <path> per age step, placed. */
function steps(paths: Paths, fills: FestieMarkFills, s = 1, tx = 0, ty = 0): string {
  return (Object.keys(paths) as (keyof FestieMarkFills)[]).map((k) => pathEl(fills[k], place(paths[k]!, s, tx, ty))).join('');
}

/** Every step as one path in one colour. */
function mono(paths: Paths, fill: string, s = 1, tx = 0, ty = 0): string {
  return pathEl(fill, place(Object.values(paths).join(''), s, tx, ty));
}

const svg = (w: number, h: number, body: string, opts: { title?: string; ground?: string; px?: [number, number] } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${opts.px?.[0] ?? w}" height="${opts.px?.[1] ?? h}">` +
  `${opts.title ? `<title>${opts.title}</title>` : ''}${opts.ground ? `<rect width="${w}" height="${h}" fill="${opts.ground}"/>` : ''}${body}</svg>\n`;

// ── Lockups ──────────────────────────────────────────────────────────
// The wordmark's first sub-path is the F. The horizontal lockup draws the mark in its place.
const WORD_AFTER_F = FESTIE_WORDMARK_PATH.slice(FESTIE_WORDMARK_PATH.indexOf('Z') + 1);
/** Lockup fills: every step in ink and the head in the accent, so the mark weighs as much as "ESTIE". */
const inkFills = (c: Palette): FestieMarkFills => ({ old: c.text.primary, mid: c.text.primary, new: c.text.primary, head: c.accent.aqua });

/** Horizontal lockup body in a 480 x 140 box, scaled by `s` and moved. Same geometry as festieLockup.ts. */
const lockupHorizontal = (c: Palette, s = 1, tx = 0, ty = 0) =>
  steps(FESTIE_MARK_PATHS, inkFills(c), 0.3125 * s, -20 * s + tx, -10 * s + ty) + pathEl(c.text.primary, place(WORD_AFTER_F, s, 15 * s + tx, ty));

/** Stacked lockup body in a 465 x 430 box. Same geometry as lib/brand-html.ts. */
const lockupStacked = (c: Palette, s = 1, tx = 0, ty = 0) =>
  steps(FESTIE_MARK_PATHS, festieMarkFills(c), 0.78125 * s, 32.5 * s + tx, -55 * s + ty) + pathEl(c.text.primary, place(FESTIE_WORDMARK_PATH, s, tx, 290 * s + ty));

// ── Icon art ─────────────────────────────────────────────────────────
// Opaque app icons share one placement on a 512 box: the mark at 19/16 scale (stroke 76), 8 units right
// and 12 units down of centre, so the empty lower right quarter of the F does not pull it up and left.
const ICON = { s: 1.1875, tx: -40, ty: -36 };
const iconArt = (fills: FestieMarkFills, k: number) => steps(FESTIE_MARK_PATHS, fills, ICON.s * k, ICON.tx * k, ICON.ty * k);
/** The mark centred on a square canvas at `k` px per unit. Masked icons stay centred: the two far corners of the F set the safe-zone limit. */
const centred = (canvas: number, k: number) => [k, canvas / 2 - 256 * k, canvas / 2 - 256 * k] as const;

// Rec. 709 luma, for the iOS tinted icon: the system tints by brightness, so the steps stay apart.
const grey = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  const v = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b).toString(16).padStart(2, '0');
  return `#${v}${v}${v}`;
};
const mapFills = (f: FestieMarkFills, fn: (hex: string) => string): FestieMarkFills => ({ old: fn(f.old), mid: fn(f.mid), new: fn(f.new), head: fn(f.head) });

// The notification glyph is the main mark with a full-square tail: at 24 px the half-width tail of the
// master falls between pixels.
const NOTIFICATION_PATHS: Paths = { ...FESTIE_MARK_PATHS, old: 'M320 224H384V288H320ZM128 352H192V416H128Z' };

// ── Output ───────────────────────────────────────────────────────────
function write(rel: string, data: string | Buffer) {
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.error(`wrote ${rel}`);
}

/** Renders SVG markup to PNG. `alpha: false` writes 24-bit RGB, which the iOS icon and the store graphics need. */
async function png(markup: string, alpha = true): Promise<Buffer> {
  const image = sharp(Buffer.from(markup));
  return (alpha ? image.ensureAlpha() : image.removeAlpha()).png({ compressionLevel: 9 }).toBuffer();
}

/**
 * For the web icons and the email header: the palette encoding of `full`, unless it changes a pixel (a palette
 * holds 256 colours). The Play icon keeps `full`, because its listing needs 32-bit colour.
 */
async function paletted(full: Buffer): Promise<Buffer> {
  const small = await sharp(full).png({ palette: true, compressionLevel: 9, effort: 10, quality: 100 }).toBuffer();
  const [a, b] = await Promise.all([full, small].map((data) => sharp(data).ensureAlpha().raw().toBuffer()));
  return a!.equals(b!) ? small : full;
}

/** An .ico that holds PNG frames. */
function ico(frames: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * frames.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  frames.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...frames.map((f) => f.data)]);
}

const STAGE = festieMarkFills(colors);
const GROUND = colors.bg.primary;

function writeMasters() {
  for (const [suffix, c] of [['', colors], ['-daylight', colorsDaylight]] as const) {
    const fills = festieMarkFills(c);
    const mark = svg(512, 512, steps(FESTIE_MARK_PATHS, fills), { title: 'Festie mark' });
    const small = svg(512, 512, steps(FESTIE_MARK_SMALL_PATHS, fills), { title: 'Festie' });
    write(`docs/brand/mark${suffix}.svg`, mark);
    write(`docs/brand/mark-small${suffix}.svg`, small);
    write(`packages/web/public/mark${suffix}.svg`, mark);
    write(`packages/web/public/favicon${suffix}.svg`, small);
    write(`docs/brand/wordmark${suffix}.svg`, svg(465, 140, pathEl(c.text.primary, FESTIE_WORDMARK_PATH), { title: 'FESTIE' }));
    write(`docs/brand/lockup-horizontal${suffix}.svg`, svg(480, 140, lockupHorizontal(c), { title: 'Festie' }));
    write(`docs/brand/lockup-stacked${suffix}.svg`, svg(465, 430, lockupStacked(c), { title: 'Festie' }));
  }
  write('docs/brand/mark-mono-black.svg', svg(512, 512, mono(FESTIE_MARK_PATHS, '#000000'), { title: 'Festie mark, one colour' }));
  write('docs/brand/mark-mono-white.svg', svg(512, 512, mono(FESTIE_MARK_PATHS, '#ffffff'), { title: 'Festie mark, one colour' }));
}

async function writeIcons() {
  const opaque = (px: number, fills = STAGE) => svg(px, px, iconArt(fills, px / 512), { ground: GROUND });
  const layer = (px: number, body: string) => svg(px, px, body);
  const small = (px: number) => png(svg(512, 512, steps(FESTIE_MARK_SMALL_PATHS, STAGE), { px: [px, px] }));

  // iOS: light is opaque with no alpha, dark is the art alone so the system gradient shows, tinted is greyscale.
  write('packages/mobile/assets/icon.png', await png(opaque(1024), false));
  write('packages/mobile/assets/icon-dark.png', await png(layer(1024, iconArt(STAGE, 2))));
  write('packages/mobile/assets/icon-tinted.png', await png(opaque(1024, mapFills(STAGE, grey)), false));

  // Android adaptive: 1.5 px per unit keeps the far corners inside the 66 dp circle (60.0% against 61.1%).
  const adaptive = centred(1024, 1.5);
  write('packages/mobile/assets/android-icon-foreground.png', await png(layer(1024, steps(FESTIE_MARK_PATHS, STAGE, ...adaptive))));
  write('packages/mobile/assets/android-icon-monochrome.png', await png(layer(1024, mono(FESTIE_MARK_PATHS, '#ffffff', ...adaptive))));
  write('packages/mobile/assets/splash-icon.png', await png(layer(1024, steps(FESTIE_MARK_PATHS, STAGE, ...centred(1024, 1.625)))));
  // 96 px is 24 dp. The glyph is 64 x 80 px on whole 8 px cells, inside the 20 dp live area.
  write('packages/mobile/assets/notification-icon.png', await png(layer(96, mono(NOTIFICATION_PATHS, '#ffffff', 0.25, -16, -16))));
  write('packages/mobile/assets/favicon.png', await small(48));

  // Web and store.
  write('packages/web/public/apple-touch-icon.png', await paletted(await png(opaque(180))));
  write('packages/web/public/icons/icon-192.png', await paletted(await png(opaque(192))));
  const icon512 = await png(opaque(512));
  write('packages/web/public/icons/icon-512.png', await paletted(icon512));
  write('packages/mobile/store/play/images/en-US/icon/icon.png', icon512);
  // Maskable: 0.9375 px per unit keeps the whole mark inside the 80% circle.
  write('packages/web/public/icons/icon-maskable-512.png', await paletted(await png(svg(512, 512, steps(FESTIE_MARK_PATHS, STAGE, ...centred(512, 0.9375)), { ground: GROUND }))));
  write('packages/web/public/favicon.ico', ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await small(size) })))));

  // Email header, a 2x band: the lockup with a 56 px cap height above a rule drawn as one trail.
  const rule = [[64, 304, STAGE.old], [312, 632, STAGE.mid], [640, 1136, STAGE.new]]
    .map(([x0, x1, fill]) => `<rect x="${x0}" y="144" width="${(x1 as number) - (x0 as number)}" height="8" fill="${fill}"/>`).join('');
  write('public/icons/email-header.png', await paletted(await png(svg(1200, 176, lockupHorizontal(colors, 0.56, 52.8, 36.8) + rule, { ground: GROUND }))));
}

// ── Graphics that hold sentences ─────────────────────────────────────
const text = (x: number, y: number, s: string, size: number, fill: string, weight = 500, anchor = 'start') =>
  `<text x="${x}" y="${y}" font-family="Space Grotesk" font-weight="${weight}" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${s}</text>`;

/** The clear-space diagram: each art box inside a dashed frame that sits x away, with the x square in the corner. */
function clearSpaceSvg(): string {
  const c = colors;
  const frame = (x: number, w: number, h: number) =>
    `<rect x="${x}" y="140" width="${w}" height="${h}" fill="none" stroke="${c.text.muted}" stroke-width="2" stroke-dasharray="8 6"/>`;
  const xBox = (x: number) => `<rect x="${x}" y="140" width="24" height="24" fill="${c.bg.secondary}" stroke="${c.accent.aqua}" stroke-width="2"/>`;
  const label = (x: number, y: number, title: string, ...lines: string[]) =>
    text(x, y + 40, title, 24, c.text.primary, 700) + lines.map((line, i) => text(x, y + 72 + 28 * i, line, 20, c.text.secondary)).join('');
  return svg(1598, 806, [
    text(80, 70, 'Clear space: x on every side. x is the stroke width, one fifth of the mark height.', 24, c.text.primary),
    frame(80, 144, 168), steps(FESTIE_MARK_PATHS, STAGE, 0.375, 56, 128), xBox(80),
    label(80, 308, 'Mark', 'Min 32 px tall.', 'Under 32 px: mark-small.svg.'),
    frame(304, 576, 168), lockupHorizontal(c, 1.2, 304, 140), xBox(304),
    label(304, 308, 'Horizontal lockup', 'Min 120 px wide. The mark is the F.'),
    frame(960, 558, 516), lockupStacked(c, 1.2, 960, 140), xBox(960),
    label(960, 656, 'Stacked lockup', 'Min 64 px wide.'),
  ].join(''), { ground: c.bg.primary });
}

async function writeTextGraphics() {
  const c = colors;
  write('docs/brand/clear-space.png', await png(clearSpaceSvg()));

  write('packages/web/public/og-image.png', await png(svg(1200, 630, [
    lockupHorizontal(c, 2.2, 44, 52),
    text(88, 412, 'Crew planning for multi-day festivals.', 44, c.text.primary),
    text(88, 470, 'Shared picks, a crew map, meeting points and SOS.', 32, c.text.secondary),
    `<rect x="0" y="540" width="1200" height="90" fill="${c.bg.secondary}"/>`,
    text(88, 597, 'festie.us', 30, c.text.primary, 700),
    text(1112, 597, 'Web, Android and iOS', 26, c.text.secondary, 500, 'end'),
  ].join(''), { ground: GROUND }), false));

  // The mark at 46 px per grid cell, with the product's two freshness limits beside the friend's path.
  write('docs/brand/social/github-social-1280x640.png', await png(svg(1280, 640, [
    steps(FESTIE_MARK_PATHS, STAGE, 1.4375, -34, -48),
    text(122, 146, 'live', 26, c.text.primary, 500, 'end'),
    text(122, 261, '30 s', 26, c.text.secondary, 500, 'end'),
    text(122, 546, '2 min', 26, c.text.muted, 500, 'end'),
    text(334, 330, 'you', 26, c.bg.primary, 700, 'middle'),
    pathEl(c.text.primary, place(FESTIE_WORDMARK_PATH, 0.8, 664, 184)),
    text(680, 360, 'Real-time crew coordination', 36, c.text.primary),
    text(680, 406, 'for music festivals.', 36, c.text.primary),
    text(680, 470, 'Web PWA, Android and iOS.', 26, c.text.secondary),
    text(680, 508, 'Express, React, Expo, PostgreSQL.', 26, c.text.secondary),
  ].join(''), { ground: GROUND })));

  // Play feature graphic: the extended trail (README, "Extended trail"). Stroke 80 px, head radius 45 px.
  write('packages/mobile/store/play/images/en-US/featureGraphic/featureGraphic.png', await png(svg(1024, 500, [
    pathEl(STAGE.new, 'M500 240V180A120 120 0 0 1 620 60H1024V140H620A40 40 0 0 0 580 180V240Z'),
    `<rect x="500" y="280" width="80" height="120" fill="${STAGE.mid}"/><rect x="500" y="440" width="80" height="60" fill="${STAGE.old}"/>`,
    `<circle cx="665" cy="300" r="45" fill="${STAGE.head}"/>`,
    `<rect x="750" y="260" width="170" height="80" fill="${STAGE.mid}"/><rect x="960" y="260" width="64" height="80" fill="${STAGE.old}"/>`,
    lockupHorizontal(c, 0.64, 51.2, 59.2),
    text(64, 250, 'Find your crew', 52, c.text.primary, 700),
    text(64, 312, 'between sets.', 52, c.text.primary, 700),
    text(64, 372, 'Plan picks together and', 28, c.text.secondary),
    text(64, 410, 'meet up on the festival map.', 28, c.text.secondary),
  ].join(''), { ground: GROUND }), false));
}

writeMasters();
write('docs/brand/clear-space.svg', clearSpaceSvg());
await writeIcons();
if (withText) await writeTextGraphics();
