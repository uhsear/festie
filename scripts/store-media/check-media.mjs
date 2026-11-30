#!/usr/bin/env node
// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// check-media.mjs — verify composed store media before an upload.
//
//   node scripts/store-media/check-media.mjs <out-dir> [--allow-placeholders]
//
// <out-dir> is what compose.mjs wrote: one folder per target (see TARGETS) plus manifest.json.
// Checks: exact pixel size, PNG, 8-bit RGB without alpha, sRGB, file size, file count per target,
// caption rules (length, lines, shape, denylist) and no placeholder frame. Exits 1 on any failure
// and prints the check and the file.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

const HERE = dirname(fileURLToPath(import.meta.url));
const MB = 1024 * 1024;

// Sizes and limits from the Apple screenshot specification and the Play asset rules.
// Play gives no file size limit for the feature graphic, so it has none here.
export const TARGETS = {
  'ios-1320x2868': { width: 1320, height: 2868, platform: 'ios', min: 1, max: 10 },
  'ios-1206x2622': { width: 1206, height: 2622, platform: 'ios', min: 1, max: 10 },
  'android-1440x2560': { width: 1440, height: 2560, platform: 'android', min: 2, max: 8, maxBytes: 8 * MB },
  'play-feature-1024x500': { width: 1024, height: 500, platform: 'android', min: 1, max: 1 },
};

export const MAX_CAPTION_CHARS = 30;
export const MAX_CAPTION_LINES = 2;

export function loadShots(file = join(HERE, 'shots.json')) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parse denylist.txt into { term, re } rules. Plain terms match as whole words. */
export function parseDenylist(text = readFileSync(join(HERE, 'denylist.txt'), 'utf8')) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('# ') && line !== '#')
    .map((term) => {
      const regex = /^\/(.+)\/$/.exec(term);
      const source = regex ? regex[1] : `(?<![\\w#])${escapeRe(term)}(?!\\w)`;
      return { term, re: new RegExp(source, 'i') };
    });
}

export function denylistHits(text, rules) {
  return rules.filter((rule) => rule.re.test(text)).map((rule) => rule.term);
}

export function lengthBand(chars) {
  if (chars <= 15) return 'at most 15';
  return chars <= 22 ? '16-22' : '23-30';
}

const flat = (caption) => caption.replace(/\n/g, ' ');

/** Overlap of the two feature-graphic sets, in minutes, from their HH:MM times. */
export function overlapMinutes([a, b]) {
  const min = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  return Math.max(0, Math.min(min(a.end), min(b.end)) - Math.max(min(a.start), min(b.start)));
}

/** Every string that compose.mjs draws, with a label for error messages. */
export function addedTexts({ shots, featureGraphic }) {
  const texts = shots.flatMap((s) => [
    { where: `${s.id} caption`, text: flat(s.caption) },
    ...(s.disclosure ? [{ where: `${s.id} disclosure`, text: s.disclosure }] : []),
  ]);
  if (!featureGraphic) return texts;
  texts.push({ where: 'feature graphic headline', text: flat(featureGraphic.headline) });
  for (const set of featureGraphic.sets) texts.push({ where: 'feature graphic set', text: `${set.name} ${set.stage}` });
  return texts;
}

/** Caption rules from the plan: length, lines, shape and denylist. Returns a list of problems. */
export function captionProblems(config, rules = parseDenylist()) {
  const problems = [];
  const shapes = new Map();
  for (const shot of config.shots) {
    const text = flat(shot.caption);
    if (text.length > MAX_CAPTION_CHARS) problems.push(`caption length: ${shot.id} has ${text.length} characters, the limit is ${MAX_CAPTION_CHARS}`);
    if (shot.caption.split('\n').length > MAX_CAPTION_LINES) problems.push(`caption lines: ${shot.id} has more than ${MAX_CAPTION_LINES} lines`);
    const shape = `${shot.firstWordPos} / ${lengthBand(text.length)}`;
    if (shapes.has(shape)) problems.push(`caption shape: ${shot.id} and ${shapes.get(shape)} share "${shape}"`);
    shapes.set(shape, shot.id);
  }
  for (const { where, text } of addedTexts(config)) {
    for (const term of denylistHits(text, rules)) problems.push(`denylist: ${where} "${text}" contains "${term}"`);
  }
  const graphic = config.featureGraphic;
  if (graphic && !new RegExp(`\\b${overlapMinutes(graphic.sets)}\\b`).test(graphic.headline)) {
    problems.push(`feature graphic: the headline does not quote the ${overlapMinutes(graphic.sets)} minute overlap of its sets`);
  }
  return problems;
}

/** Check one image file against a TARGETS entry. Returns a list of problems. */
export async function checkImage(file, target) {
  const problems = [];
  const fail = (check, detail) => problems.push(`${check}: ${file} ${detail}`);
  const meta = await sharp(file).metadata();
  if (meta.format !== 'png') fail('format', `is ${meta.format}, expected png`);
  if (meta.width !== target.width || meta.height !== target.height) {
    fail('size', `is ${meta.width}x${meta.height}, expected ${target.width}x${target.height}`);
  }
  if (meta.hasAlpha || meta.channels !== 3) fail('alpha', `has ${meta.channels} channels (alpha: ${meta.hasAlpha}), expected 3 without alpha`);
  if (meta.depth !== 'uchar') fail('depth', `is ${meta.depth}, expected 8 bits per channel`);
  if (meta.space !== 'srgb') fail('colour space', `is ${meta.space}, expected srgb`);
  // ICC v4 stores the profile name as UTF-16, so drop the zero bytes before the search.
  if (meta.icc && !meta.icc.toString('latin1').replaceAll('\0', '').includes('sRGB')) fail('colour profile', 'embeds an ICC profile that is not sRGB');
  const bytes = statSync(file).size;
  if (target.maxBytes && bytes > target.maxBytes) fail('file size', `is ${bytes} bytes, the limit is ${target.maxBytes}`);
  return problems;
}

/** Check every target folder under outDir, plus the manifest's placeholder flags. */
export async function checkOutput(outDir, { allowPlaceholders = false } = {}) {
  const problems = [];
  for (const [name, target] of Object.entries(TARGETS)) {
    const dir = join(outDir, name);
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => !f.startsWith('.')) : [];
    if (files.length < target.min || files.length > target.max) {
      problems.push(`file count: ${dir} has ${files.length} files, expected ${target.min} to ${target.max}`);
    }
    for (const f of files) problems.push(...(await checkImage(join(dir, f), target)));
  }
  const manifestFile = join(outDir, 'manifest.json');
  if (!existsSync(manifestFile)) return [...problems, `manifest: ${manifestFile} is missing, run compose.mjs first`];
  if (allowPlaceholders) return problems;
  for (const entry of JSON.parse(readFileSync(manifestFile, 'utf8')).files) {
    if (entry.source !== 'capture') problems.push(`placeholder: ${entry.file} was composed from a ${entry.source} frame, not a real capture`);
  }
  return problems;
}

async function main() {
  const args = process.argv.slice(2);
  const outDir = args.find((a) => !a.startsWith('--'));
  if (!outDir) {
    console.error('Usage: node scripts/store-media/check-media.mjs <out-dir> [--allow-placeholders]');
    process.exit(2);
  }
  const problems = [
    ...captionProblems(loadShots()),
    ...(await checkOutput(resolve(outDir), { allowPlaceholders: args.includes('--allow-placeholders') })),
  ];
  if (problems.length) {
    console.error(`check-media: ${problems.length} failed check(s)\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log('check-media: ok');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
