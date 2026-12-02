#!/usr/bin/env node
// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// compose.mjs — compose the store screenshots and the Play feature graphic.
//
//   node scripts/store-media/compose.mjs --raw <dir> --out <dir> [--draft]
//
// --raw  holds the raw captures: <id>.png for iOS (1320x2868) and android/<id>.png for Android
//        (1080x2400). The ids are in shots.json. It also holds facts.json, the numbers that the
//        captions quote (check-media.mjs gives its shape).
// --out  must be outside this repository, because the repository is public and media is not.
// --draft  makes a placeholder render. A missing capture becomes a labelled placeholder frame, a
//        missing Android capture falls back to the iOS one, missing facts come from draftFacts in
//        shots.json, and warnings stay warnings. check-media.mjs rejects a draft.
// Without --draft the render is final: a missing facts.json, a missing capture or a warning fails it.
//
// Type is set by Chromium (Playwright) from shot.html, because that gives hinted, kerned text.
// Captures are cut and scaled by sharp (lanczos3), so Chromium draws every capture pixel 1:1.
// Windows renders are previews: font rasterisation differs per platform, so render finals on Linux.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { TARGETS, captionProblems, factsProblems, loadShots, overlapMinutes, pickFacts, readFacts, resolveShots } from './check-media.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const GROUND = '#0a0a0a';
const FEATURE = 'play-feature-1024x500';
const NATIVE_RAW = { ios: { width: 1320, height: 2868 }, android: { width: 1080, height: 2400 } };
const DESIGN_WIDTH = 1320;

/** Design pixels from the caption's bottom edge to the anchor's top edge that the composer aims for (the check allows 0 to 120). */
const ANCHOR_GAP = 96;
/** The empty band above the caption may take at most this share of the canvas (plan 2.4 #5). */
const MAX_BAND = 0.22;

/** Height of the caption block, plus its disclosure line, as shot.html sets it (white-space: pre, line-height 1.05). */
export function textHeight(shot, font) {
  const caption = shot.caption.split('\n').length * font * 1.05;
  return Math.ceil(shot.disclosure ? caption + font * 0.36 + font * (40 / 84) * 1.2 : caption);
}

/**
 * The first raw row to show. Without an anchor it is crop.top. With one, the capture slides so the
 * anchor sits ANCHOR_GAP under the caption, as far as the other rules allow: a native crop keeps its
 * full height, and a standard capture keeps the empty band above the caption within MAX_BAND. An
 * anchor beyond that reach stays where it is, and layoutProblems reports it.
 */
function firstRow(shot, target, { native, scale, gap, font, maxH, bottom, top }) {
  const anchor = shot.anchor?.[target.platform];
  if (!anchor) return top;
  const want = anchor.y - Math.round(((ANCHOR_GAP * target.width) / DESIGN_WIDTH - gap) / scale);
  const minRows = native ? maxH : Math.ceil(((1 - MAX_BAND) * target.height - gap - textHeight(shot, font)) / scale) + 1;
  return Math.max(top, Math.min(want, bottom - minRows));
}

/**
 * Pure layout for one shot on one canvas. Lengths are design pixels on the 1320 px canvas, scaled with
 * the canvas width. `extract` is the raw-capture region and `capture` is where it lands on the canvas.
 * A capture is never scaled up, and it always reaches the bottom edge.
 */
export function layout(shot, target, raw) {
  const { width: W, height: H, platform } = target;
  const k = W / DESIGN_WIDTH;
  const crop = { top: 0, bottom: 0, ...shot.crop?.[platform] };
  const base = { width: W, height: H, margin: Math.round(96 * k), gap: Math.round(64 * k), font: 84 * k };
  const native = shot.layout === 'native';
  const bottom = raw.height - crop.bottom;
  if (native) {
    const w = Math.min(raw.width, W);
    const maxH = H - Math.round(0.219 * H);
    const top = firstRow(shot, target, { ...base, native, scale: 1, maxH, bottom, top: crop.top });
    const h = Math.min(bottom - top, maxH);
    return {
      ...base, scale: 1, radius: 0, side: w < W ? 1 : 0,
      capture: { x: Math.floor((W - w) / 2), y: H - h, w, h },
      extract: { left: Math.floor((raw.width - w) / 2), top, width: w, height: h },
    };
  }
  const w = Math.round(raw.width * Math.min((0.781 * W) / raw.width, (0.782 * H) / raw.height, 1));
  // The height takes the rounded width's scale, so the x and y scale stay equal (plan 2.4 #12).
  const scale = w / raw.width;
  const top = firstRow(shot, target, { ...base, native, scale, bottom, top: crop.top });
  const rows = bottom - top;
  const h = Math.min(H, Math.round(rows * scale));
  return {
    ...base, scale, radius: Math.round(48 * k), side: 1,
    capture: { x: Math.round((W - w) / 2), y: H - h, w, h },
    extract: { left: 0, top, width: raw.width, height: rows },
  };
}

/** Layout checks from the plan (section 2.4), on the boxes Chromium measured. */
export function layoutProblems(shot, target, p, boxes) {
  const errors = [];
  const warnings = [];
  const { width: W, height: H, platform } = target;
  const textBottom = boxes.text.y + boxes.text.h;
  if (boxes.caption.x + boxes.caption.w > W - p.margin) errors.push('caption is wider than the canvas minus the margins');
  if (boxes.caption.h > 2 * 1.05 * p.font + 1) errors.push('caption takes more than 2 lines');
  if (textBottom > p.capture.y) errors.push('caption or disclosure overlaps the capture');
  if (boxes.text.y > 0.22 * H) errors.push('empty band above the caption is taller than 22 % of the canvas');
  if (boxes.text.y < p.margin) errors.push('caption is closer to the top edge than the margin');
  const uncropped = !shot.crop?.[platform] && p.extract.top === 0;
  if (shot.layout !== 'native' && uncropped && (p.capture.h < 0.68 * H || p.capture.h > 0.82 * H)) {
    errors.push(`capture height is ${Math.round((100 * p.capture.h) / H)} % of the canvas, expected 68 to 82 %`);
  }
  // An anchor is optional. A full-height capture can slide only a few hundred rows (see firstRow),
  // so an anchor in the lower part of a screen can never sit under the caption. Set one only for an
  // element that the slide can reach; once set, it is checked.
  const anchor = shot.anchor?.[platform];
  if (anchor) {
    const gapPx = p.capture.y + (anchor.y - p.extract.top) * p.scale - textBottom;
    const limit = (120 * W) / DESIGN_WIDTH;
    if (gapPx < 0 || gapPx > limit) {
      warnings.push(`anchor is ${Math.round(gapPx)} px under the caption, expected 0 to ${Math.round(limit)} px. It is out of the capture's reach: choose a frame with the anchor higher on the screen, or the native layout`);
    }
  }
  return { errors, warnings };
}

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A labelled stand-in for a capture that does not exist yet. Never ships: check-media rejects it. */
function placeholder(shot, { width, height }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#1a1a1a"/>
    <path d="M0 0L${width} ${height}M${width} 0L0 ${height}" stroke="#2c2c2c" stroke-width="4"/>
    <text x="${width / 2}" y="${height / 2 - 40}" text-anchor="middle" font-family="Arial, sans-serif" font-size="72" fill="#8787a8">PLACEHOLDER</text>
    <text x="${width / 2}" y="${height / 2 + 60}" text-anchor="middle" font-family="Arial, sans-serif" font-size="56" fill="#8787a8">${xml(shot.id)} ${width}x${height}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function resolveRaw(rawDir, shot, platform) {
  const ios = join(rawDir, `${shot.id}.png`);
  const candidates = platform === 'android' ? [['capture', join(rawDir, 'android', `${shot.id}.png`)], ['ios-fallback', ios]] : [['capture', ios]];
  const hit = candidates.find(([, file]) => existsSync(file));
  if (hit) return { source: hit[0], input: hit[1] };
  return { source: 'placeholder', input: await placeholder(shot, NATIVE_RAW[platform]) };
}

/** Cut and scale the capture to its exact canvas box, so the browser draws it 1:1. */
async function captureDataUrl(input, p) {
  const buffer = await sharp(input)
    .extract(p.extract)
    .resize(p.capture.w, p.capture.h, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

/** Write a 24-bit sRGB PNG without alpha: both stores reject transparency. */
async function writeRgbPng(buffer, file) {
  mkdirSync(dirname(file), { recursive: true });
  await sharp(buffer).flatten({ background: GROUND }).removeAlpha().withIccProfile('srgb').png({ compressionLevel: 9 }).toFile(file);
  return statSync(file).size;
}

/** Shoot the ground under each text box with the text hidden, for the contrast check in check-media. */
async function groundClips(page, boxes, outDir, stem) {
  const hideText = (on) => page.evaluate((hidden) => document.getElementById('canvas').classList.toggle('ground', hidden), on);
  await hideText(true);
  const text = [];
  for (const id of ['caption', 'disclosure'].filter((key) => boxes[key])) {
    const b = boxes[id];
    const clip = { x: Math.floor(b.x), y: Math.floor(b.y), width: Math.ceil(b.w) + 1, height: Math.ceil(b.h) + 1 };
    const ground = `ground/${stem}.${id}.png`;
    await writeRgbPng(await page.screenshot({ type: 'png', clip }), join(outDir, ground));
    text.push({ id, color: boxes.colors[id], ground });
  }
  await hideText(false);
  return text;
}

async function composeShot(page, shot, name, rawDir, outDir) {
  const target = TARGETS[name];
  const raw = await resolveRaw(rawDir, shot, target.platform);
  const meta = await sharp(raw.input).metadata();
  const p = layout(shot, target, meta);
  await page.setViewportSize({ width: target.width, height: target.height });
  const boxes = await page.evaluate((params) => window.render(params), {
    ...p, caption: shot.caption, disclosure: shot.disclosure, image: await captureDataUrl(raw.input, p),
  });
  if (!boxes.fontLoaded) throw new Error('Space Grotesk did not load; check packages/web/public/fonts/space-grotesk');
  const { errors, warnings } = layoutProblems(shot, target, p, boxes);
  if (errors.length) throw new Error(`${name}/${shot.id}: ${errors.join('; ')}`);
  const file = join(outDir, name, `${shot.id}.png`);
  const bytes = await writeRgbPng(await page.screenshot({ type: 'png' }), file);
  const text = await groundClips(page, boxes, outDir, `${name}/${shot.id}`);
  return {
    file: relative(outDir, file).replace(/\\/g, '/'), id: shot.id, bytes, source: raw.source, caption: shot.caption, disclosure: shot.disclosure,
    scale: p.scale, extract: p.extract, boxes, text, warnings,
  };
}

const distanceToRect = (cx, cy, b) => Math.hypot(Math.max(b.x - cx, 0, cx - b.x - b.w), Math.max(b.y - cy, 0, cy - b.y - b.h));

/** Feature graphic rules: clear of Play's centre play button and of the bottom-left title overlay. */
export function featureProblems(boxes) {
  const problems = [];
  for (const [id, b] of Object.entries(boxes)) {
    if (distanceToRect(512, 250, b) < 100) problems.push(`${id} enters the 200 px centre circle`);
    if (b.x < 400 && b.y + b.h > 400) problems.push(`${id} enters the bottom-left overlay zone`);
  }
  for (const id of ['lockup', 'headline']) {
    const b = boxes[id];
    if (b.x < 64 || b.y < 64 || b.x + b.w > 960 || b.y + b.h > 436) problems.push(`${id} is within 64 px of an edge`);
  }
  if (boxes.lockup.w < 80) problems.push('lockup is narrower than 80 px');
  // One hatch: as wide as both bars together, and exactly as tall as the time that they share.
  const [a, b, c] = [boxes['set-0'], boxes['set-1'], boxes.clash];
  const want = [Math.min(a.x, b.x), Math.max(a.y, b.y), Math.max(a.x + a.w, b.x + b.w), Math.min(a.y + a.h, b.y + b.h)];
  if ([c.x, c.y, c.x + c.w, c.y + c.h].some((v, i) => Math.abs(v - want[i]) > 1)) problems.push('the clash hatch does not span the overlap of the two set bars');
  return problems;
}

async function composeFeatureGraphic(page, graphic, outDir) {
  const target = TARGETS[FEATURE];
  await page.goto(pathToFileURL(join(HERE, 'feature-graphic.html')).href);
  await page.setViewportSize({ width: target.width, height: target.height });
  const result = await page.evaluate((params) => window.render(params), {
    ...graphic,
    minutes: overlapMinutes(graphic.sets),
    lockupSvg: readFileSync(join(ROOT, 'docs/brand/lockup-horizontal.svg'), 'utf8'),
  });
  if (!result.fontLoaded) throw new Error('Space Grotesk did not load; check packages/web/public/fonts/space-grotesk');
  const problems = featureProblems(result.boxes);
  if (problems.length) throw new Error(`${FEATURE}: ${problems.join('; ')}`);
  const file = join(outDir, FEATURE, 'featureGraphic.png');
  const bytes = await writeRgbPng(await page.screenshot({ type: 'png' }), file);
  return { file: relative(outDir, file).replace(/\\/g, '/'), bytes, source: 'capture', boxes: result.boxes, warnings: [] };
}

/** One PNG with every output at search-result size (230 px wide), grouped by target. */
async function contactSheet(outDir, entries) {
  const PAD = 24, LABEL = 44, THUMB = 230;
  const composites = [];
  let labels = '';
  let y = PAD;
  let width = 0;
  for (const name of Object.keys(TARGETS)) {
    const files = entries.filter((e) => e.file.startsWith(`${name}/`));
    const w = name === FEATURE ? 512 : THUMB;
    const h = Math.round((w * TARGETS[name].height) / TARGETS[name].width);
    labels += `<text x="${PAD}" y="${y + 28}" font-family="Arial, sans-serif" font-size="22" fill="#eaeaf2">${name} (${files.length})</text>`;
    for (const [i, e] of files.entries()) {
      composites.push({ input: await sharp(join(outDir, e.file)).resize(w, h).toBuffer(), left: PAD + i * (w + PAD), top: y + LABEL });
    }
    width = Math.max(width, PAD + files.length * (w + PAD));
    y += LABEL + h + PAD;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y}">${labels}</svg>`;
  const file = join(outDir, 'contact-sheet.png');
  await sharp({ create: { width, height: y, channels: 3, background: '#303038' } })
    .composite([...composites, { input: Buffer.from(svg), left: 0, top: 0 }])
    .png()
    .toFile(file);
  return file;
}

function parseArgs(argv) {
  const value = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const rawDir = value('--raw');
  const outDir = value('--out');
  if (!rawDir || !outDir) throw new Error('Usage: node scripts/store-media/compose.mjs --raw <dir> --out <dir> [--draft]');
  const inRepo = relative(ROOT, resolve(outDir));
  if (!inRepo.startsWith('..') && !isAbsolute(inRepo)) throw new Error(`--out ${outDir} is inside the public repository; write media outside it`);
  return { rawDir: resolve(rawDir), outDir: resolve(outDir), draft: argv.includes('--draft') };
}

/** The caption facts per platform. A final render needs the capture run's facts.json. */
function loadFacts(rawDir, config, draft) {
  const facts = {};
  for (const platform of ['ios', 'android']) {
    const found = readFacts(rawDir, platform);
    if (!found && !draft) {
      throw new Error(`${join(rawDir, 'facts.json')} is missing. The capture run writes it, for example { "clashMinutes": 30, "leaveAt": "6:52 PM" }. Pass --draft for a placeholder render`);
    }
    const values = pickFacts(found ?? config.draftFacts);
    const problems = [...factsProblems(values), ...captionProblems(config, undefined, values)];
    if (problems.length) throw new Error(`caption checks failed (${platform}):\n  - ${problems.join('\n  - ')}`);
    facts[platform] = { source: found ? 'facts.json' : 'draft', values };
  }
  return facts;
}

async function main() {
  const { rawDir, outDir, draft } = parseArgs(process.argv.slice(2));
  const config = loadShots();
  const facts = loadFacts(rawDir, config, draft);
  const browser = await chromium.launch();
  const entries = [];
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(join(HERE, 'shot.html')).href);
    for (const name of Object.keys(TARGETS).filter((n) => n !== FEATURE)) {
      const shots = resolveShots(config, facts[TARGETS[name].platform].values);
      for (const shot of shots) entries.push(await composeShot(page, shot, name, rawDir, outDir));
    }
    entries.push(await composeFeatureGraphic(page, config.featureGraphic, outDir));
  } finally {
    await browser.close();
  }
  const manifest = { mode: draft ? 'draft' : 'final', g2Disclosure: config.g2Disclosure === true, facts, files: entries };
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const sheet = await contactSheet(outDir, entries);
  for (const e of entries) console.log(`${e.file}  ${e.bytes} bytes  ${e.source}${e.warnings.map((w) => `\n    warning: ${w}`).join('')}`);
  console.log(`contact sheet: ${sheet}`);
  const unfit = entries.filter((e) => e.warnings.length || e.source !== 'capture');
  if (!draft && unfit.length) throw new Error(`final render: ${unfit.length} file(s) have a warning or no real capture. Fix them, or pass --draft for a placeholder render`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(`compose: ${err.message}`);
    process.exit(1);
  });
}
