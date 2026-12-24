// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Writes every brand file from the shared path data in packages/shared/src/brand/festieMark.ts and the
 * colour tokens, so a change to the mark reaches each platform with one command:
 *
 *   node --import tsx/esm scripts/build-brand.ts          masters, icons, favicon, email header, phone tab icons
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

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import { FESTIE_MARK_PATH, FESTIE_MARK_SMALL_PATH, festieNameArt } from '../packages/shared/src/brand/festieMark';
import { FESTIE_DISPLAY_NAME } from '../packages/shared/src/brand/festieDisplayName';
import { APP_SECTION_ICON, FESTIE_ICON_TAB_STROKE, festieIconParts } from '../packages/shared/src/brand/icons';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const withText = process.argv.includes('--text');

// ── Path placement ───────────────────────────────────────────────────
const num = (v: number) => String(Number(v.toFixed(3)));

/** Scales path data by `s`, then moves it by (tx, ty). Every argument of the M, L and C the shared paths use is a coordinate pair. */
function place(d: string, s: number, tx = 0, ty = 0): string {
  let i = 0;
  return d.replace(/[\d.]+/g, (v) => num(Number(v) * s + (i++ % 2 ? ty : tx)));
}

const pathEl = (fill: string, d: string) => `<path fill="${fill}" d="${d}"/>`;

const svg = (w: number, h: number, body: string, opts: { title?: string; ground?: string; px?: [number, number] } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${opts.px?.[0] ?? w}" height="${opts.px?.[1] ?? h}">` +
  `${opts.title ? `<title>${opts.title}</title>` : ''}${opts.ground ? `<rect width="${w}" height="${h}" fill="${opts.ground}"/>` : ''}${body}</svg>\n`;

/** The name's paths, scaled by `s` and moved. */
const nameArt = (c: Parameters<typeof festieNameArt>[0], display: boolean, s: number, tx: number, ty: number) =>
  festieNameArt(c, display ? FESTIE_DISPLAY_NAME : undefined).parts.map((part) => pathEl(part.fill, place(part.d, s, tx, ty))).join('');

// ── Flag placement ───────────────────────────────────────────────────
/** Each mark path with the centre and the height of the flag in it. */
const MAIN = { d: FESTIE_MARK_PATH, cx: 273.6, cy: 261.2, h: 416 };
const SMALL = { d: FESTIE_MARK_SMALL_PATH, cx: 275.6, cy: 262.4, h: 398 };

/**
 * The flag on a square canvas, `share` of it tall. The flag is heavy at the top right and empty at the
 * lower right, so its box sits `nudge` of the canvas right of and below the centre to look centred.
 */
function flag(art: typeof MAIN, fill: string, canvas: number, share: number, nudge = 0.015): string {
  const s = (canvas * share) / art.h;
  const centre = canvas * (0.5 + nudge);
  return pathEl(fill, place(art.d, s, centre - art.cx * s, centre - art.cy * s));
}

/**
 * The email header's cloth: 1200 px wide, its lower edge the wave of the mark's upper strip (the three curves
 * after the strip leaves the pole), with the crest at y 196 and the trough at y 244.
 */
function headerCloth(): string {
  const commands = FESTIE_MARK_PATH.match(/[MLC][^MLCZ]+/g)!.map((c) => c.slice(1).trim().split(' ').map(Number));
  const start = commands[4]!.slice(-2);
  const wave = [...start, ...commands.slice(5, 8).flat()];
  const xs = wave.filter((_, i) => i % 2 === 0);
  const ys = wave.filter((_, i) => i % 2 === 1);
  const sx = 1200 / (xs.at(-1)! - xs[0]!);
  const sy = (244 - 196) / (Math.max(...ys) - Math.min(...ys));
  const p = xs.map((x, i) => `${num((x - xs[0]!) * sx)} ${num(196 + (ys[i]! - Math.min(...ys)) * sy)}`);
  return `M${p[0]}C${p.slice(1, 4).join(' ')}C${p.slice(4, 7).join(' ')}C${p.slice(7, 10).join(' ')}L1200 0L0 0Z`;
}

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
 * For the web icons: the palette encoding of `full`, unless it changes a pixel (a palette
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

const AQUA = colors.accent.aqua;
const GROUND = colors.bg.primary;

/** One rounded tile for both schemes: it shows on light and on dark browser tabs. */
const favicon = (px = 512) =>
  svg(512, 512, `<rect width="512" height="512" rx="112" fill="${AQUA}"/>${flag(SMALL, GROUND, 512, 0.72)}`, { title: 'Festie', px: [px, px] });

function writeMasters() {
  for (const [suffix, c] of [['', colors], ['-daylight', colorsDaylight]] as const) {
    const mark = svg(512, 512, pathEl(c.accent.aqua, FESTIE_MARK_PATH), { title: 'Festie mark' });
    write(`docs/brand/mark${suffix}.svg`, mark);
    write(`docs/brand/mark-small${suffix}.svg`, svg(512, 512, pathEl(c.accent.aqua, FESTIE_MARK_SMALL_PATH), { title: 'Festie mark' }));
    write(`packages/web/public/mark${suffix}.svg`, mark);
    write(`packages/web/public/favicon${suffix}.svg`, favicon());
    write(`docs/brand/name${suffix}.svg`, svg(541.3, 143, nameArt(c, false, 1, 0, 0), { title: 'Festie' }));
    write(`docs/brand/display-name${suffix}.svg`, svg(532.7, 195.5, nameArt(c, true, 1, 0, 0), { title: 'Festie' }));
  }
  write('docs/brand/mark-mono-black.svg', svg(512, 512, pathEl('#000000', FESTIE_MARK_PATH), { title: 'Festie mark, one colour' }));
  write('docs/brand/mark-mono-white.svg', svg(512, 512, pathEl('#ffffff', FESTIE_MARK_PATH), { title: 'Festie mark, one colour' }));
}

async function writeIcons() {
  const TILE_SHARE = 0.72;
  const tile = (px: number) => svg(px, px, flag(MAIN, GROUND, px, TILE_SHARE), { ground: AQUA });
  const layer = (px: number, body: string) => svg(px, px, body);
  const small = (px: number) => png(favicon(px));

  // iOS: light is opaque with no alpha, dark is the art alone so the system gradient shows. The system tints
  // the greyscale icon by brightness, so its flag is white.
  write('packages/mobile/assets/icon.png', await png(tile(1024), false));
  write('packages/mobile/assets/icon-dark.png', await png(layer(1024, flag(MAIN, AQUA, 1024, TILE_SHARE))));
  write('packages/mobile/assets/icon-tinted.png', await png(svg(1024, 1024, flag(MAIN, '#ffffff', 1024, TILE_SHARE), { ground: GROUND }), false));

  // Android adaptive: 43% of the 108 dp layer keeps the far corners inside the 66 dp circle (60.2% against 61.1%).
  write('packages/mobile/assets/android-icon-background.png', await png(svg(1024, 1024, '', { ground: AQUA })));
  write('packages/mobile/assets/android-icon-foreground.png', await png(layer(1024, flag(MAIN, GROUND, 1024, 0.43))));
  write('packages/mobile/assets/android-icon-monochrome.png', await png(layer(1024, flag(MAIN, '#ffffff', 1024, 0.43))));
  // The splash icon stays inside the Android 12 circle, two thirds of the canvas.
  write('packages/mobile/assets/splash-icon.png', await png(layer(1024, flag(MAIN, AQUA, 1024, 0.47))));
  // 96 px is 24 dp. The flag fills the 20 dp live area, 80 px, with its edges on whole 8 px cells, so it has no nudge.
  const glyph = await png(layer(96, flag(MAIN, '#ffffff', 96, 0.8297, 0)));
  write('packages/mobile/assets/notification-icon.png', glyph);
  write('packages/web/public/icons/badge-96.png', await paletted(glyph));
  write('packages/mobile/assets/favicon.png', await small(48));

  // Web and store.
  write('packages/web/public/apple-touch-icon.png', await paletted(await png(tile(180))));
  write('packages/web/public/icons/icon-192.png', await paletted(await png(tile(192))));
  const icon512 = await png(tile(512));
  write('packages/web/public/icons/icon-512.png', await paletted(icon512));
  write('packages/mobile/store/play/images/en-US/icon/icon.png', icon512);
  // Maskable: 56% keeps the whole flag inside the 80% circle (78.3%).
  write('packages/web/public/icons/icon-maskable-512.png', await paletted(await png(svg(512, 512, flag(MAIN, GROUND, 512, 0.56), { ground: AQUA }))));
  write('packages/web/public/favicon.ico', ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await small(size) })))));

  // Email header: aqua cloth with the name in one dark ink, clear below the wave, so it sits on a light and a dark
  // card. email-header.png stays in the folder untouched: mails already delivered load it.
  const ink = { text: { primary: GROUND }, brand: { nameFlag: GROUND } };
  // Always the palette encoding: its soft edges need more than 256 colours, which halving the download is worth.
  const header = svg(1200, 264, pathEl(AQUA, headerCloth()) + nameArt(ink, false, 1.02, 56, 26));
  write('public/icons/email-header-2.png', await sharp(Buffer.from(header)).png({ palette: true, compressionLevel: 9, effort: 10, quality: 100 }).toBuffer());
<<<<<<< origin/main
=======
}

/** The phone tab icons: white, 24 pt, at 1x to 4x. The tab bar tints them. icons.test.ts compares paths.sha256 with the shared paths. */
async function writeTabIcons() {
  const cuts = Object.values(APP_SECTION_ICON).flatMap((name) =>
    ([['line', false], ['solid', true]] as const).map(([cut, solid]) => ({ file: `${name}-${cut}`, solid, parts: festieIconParts(name, solid) })),
  );
  for (const { file, solid, parts } of cuts) {
    const paths = parts
      .map((p) => `<path d="${p.d}"${p.strokeWidth ? ` fill="none" stroke-width="${p.strokeWidth}"` : ''}/>`)
      .join('');
    const art =
      `<g fill="${solid ? '#ffffff' : 'none'}" fill-rule="evenodd" stroke="#ffffff" stroke-width="${FESTIE_ICON_TAB_STROKE}" ` +
      `stroke-linecap="round" stroke-linejoin="round">${paths}</g>`;
    for (const scale of [1, 2, 3, 4]) {
      const px = 24 * scale;
      write(`packages/mobile/assets/tabs/${file}${scale > 1 ? `@${scale}x` : ''}.png`, await png(svg(24, 24, art, { px: [px, px] })));
    }
  }
  const drawn = JSON.stringify([FESTIE_ICON_TAB_STROKE, cuts.map(({ file, parts }) => [file, parts])]);
  write('packages/mobile/assets/tabs/paths.sha256', `${createHash('sha256').update(drawn).digest('hex')}\n`);
>>>>>>> land/g-one-icon-set
}

// ── Graphics that hold sentences ─────────────────────────────────────
const text = (x: number, y: number, s: string, size: number, fill: string, weight = 500, anchor = 'start') =>
  `<text x="${x}" y="${y}" font-family="Space Grotesk" font-weight="${weight}" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${s}</text>`;

/** The clear-space diagram: each art box inside a dashed frame that sits x away, with the x square in the corner. */
function clearSpaceSvg(): string {
  const c = colors;
  const frame = (x: number, w: number, h: number, clear: number) =>
    `<rect x="${x}" y="140" width="${w}" height="${h}" fill="none" stroke="${c.text.muted}" stroke-width="2" stroke-dasharray="8 6"/>` +
    `<rect x="${x}" y="140" width="${clear}" height="${clear}" fill="${c.bg.secondary}" stroke="${c.text.secondary}" stroke-width="2"/>`;
  const label = (x: number, title: string, ...lines: string[]) =>
    text(x, 420, title, 24, c.text.primary, 700) + lines.map((line, i) => text(x, 452 + 28 * i, line, 20, c.text.secondary)).join('');
  // The mark is 160 px tall here, so x is 32 px. The names carry their clear space as padding: 20 units at 1.2.
  const s = 160 / MAIN.h;
  return svg(1830, 540, [
    text(80, 70, 'Clear space: x on every side. For the mark, x is one fifth of its height. The name files include it.', 24, c.text.primary),
    frame(80, 225, 224, 32), pathEl(c.accent.aqua, place(FESTIE_MARK_PATH, s, 192.5 - MAIN.cx * s, 252 - MAIN.cy * s)),
    label(80, 'Mark', 'Min 16 px tall.', 'Under 32 px: mark-small.svg.'),
    frame(400, 649.6, 171.6, 24), nameArt(c, false, 1.2, 400, 140),
    label(400, 'Name', 'Min 72 px wide. The flag is the F.'),
    frame(1110, 639.2, 234.6, 24), nameArt(c, true, 1.2, 1110, 140),
    label(1110, 'Display name', 'Min 200 px wide.'),
  ].join(''), { ground: c.bg.primary });
}

async function writeTextGraphics() {
  const c = colors;
  write('docs/brand/clear-space.png', await png(clearSpaceSvg()));

  write('packages/web/public/og-image.png', await png(svg(1200, 630, [
    nameArt(c, true, 1.7, 54, 38),
    text(88, 412, 'Crew planning for multi-day festivals.', 44, c.text.primary),
    text(88, 470, 'Shared picks, a crew map, meeting points and SOS.', 32, c.text.secondary),
    `<rect x="0" y="540" width="1200" height="90" fill="${c.bg.secondary}"/>`,
    text(88, 597, 'festie.us', 30, c.text.primary, 700),
    text(1112, 597, 'Web, Android and iOS', 26, c.text.secondary, 500, 'end'),
  ].join(''), { ground: GROUND }), false));

  // One large flag that runs off the right edge, clear of the text column.
  write('docs/brand/social/github-social-1280x640.png', await png(svg(1280, 640, [
    pathEl(AQUA, place(FESTIE_MARK_PATH, 1.6, 640, -10)),
    nameArt(c, false, 0.9, 62, 170),
    text(80, 360, 'Real-time crew coordination', 36, c.text.primary),
    text(80, 406, 'for music festivals.', 36, c.text.primary),
    text(80, 470, 'Web PWA, Android and iOS.', 26, c.text.secondary),
    text(80, 508, 'Express, React, Expo, PostgreSQL.', 26, c.text.secondary),
  ].join(''), { ground: GROUND })));

  write('packages/mobile/store/play/images/en-US/featureGraphic/featureGraphic.png', await png(svg(1024, 500, [
    pathEl(AQUA, place(FESTIE_MARK_PATH, 1.35, 430, -20)),
    nameArt(c, false, 0.64, 51.2, 59.2),
    text(64, 250, 'Find your crew', 52, c.text.primary, 700),
    text(64, 312, 'between sets.', 52, c.text.primary, 700),
    text(64, 372, 'Plan picks together and', 28, c.text.secondary),
    text(64, 410, 'meet up on the festival map.', 28, c.text.secondary),
  ].join(''), { ground: GROUND }), false));
}

writeMasters();
write('docs/brand/clear-space.svg', clearSpaceSvg());
await writeIcons();
await writeTabIcons();
if (withText) await writeTextGraphics();
