#!/usr/bin/env node
// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// check-media.mjs — verify composed store media before an upload.
//
//   node scripts/store-media/check-media.mjs <out-dir> --raw <dir>
//   node scripts/store-media/check-media.mjs <out-dir> --allow-placeholders
//
// <out-dir> is what compose.mjs wrote: one folder per target (see TARGETS), ground/ and manifest.json.
// --raw is the raw-capture folder that compose.mjs read. Its facts.json must match the drawn captions.
// --allow-placeholders accepts a --draft render: placeholder frames and draft facts.
// Checks: exact pixel size, PNG, 8-bit RGB without alpha, sRGB, file size, file count per target,
// caption rules (length, lines, shape, denylist, no typed number), caption numbers equal to
// facts.json, text contrast (plan 2.4 #6), uniform capture scale (plan 2.4 #12), no disclosure
// line unless g2Disclosure is set, and no placeholder frame. Exits 1 on any failure and prints the
// check and the file.
//
// Facts are the numbers a caption quotes. The capture lane writes them from the seed and the frame:
//   <raw>/facts.json          { "clashMinutes": 30, "leaveAt": "6:52 PM" }
//   <raw>/android/facts.json  optional, when the Android frames show other values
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
export const MIN_CONTRAST = 4.5;
export const MAX_SCALE_DRIFT_PX = 0.5;
const FEATURE_DIR = 'play-feature-1024x500';

const FACT_RULES = {
  clashMinutes: { ok: (v) => Number.isInteger(v) && v > 0, shape: 'a whole number of minutes above 0' },
  leaveAt: { ok: (v) => /^(1[0-2]|[1-9]):[0-5]\d [AP]M$/.test(v), shape: 'a time such as "6:52 PM"' },
};

/** The known facts only, in a fixed key order, so two fact sets compare as JSON. */
export function pickFacts(facts) {
  return Object.fromEntries(Object.keys(FACT_RULES).map((key) => [key, facts?.[key]]));
}

export function factsProblems(facts) {
  return Object.entries(FACT_RULES)
    .filter(([key, rule]) => !rule.ok(facts?.[key]))
    .map(([key, rule]) => `facts: ${key} is ${JSON.stringify(facts?.[key])}, expected ${rule.shape}`);
}

/** The facts for one platform from the raw-capture folder, or null when the capture lane wrote none. */
export function readFacts(rawDir, platform) {
  const root = join(rawDir, 'facts.json');
  const file = (platform === 'android' ? [join(rawDir, 'android', 'facts.json'), root] : [root]).find((f) => existsSync(f));
  return file ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

const fill = (text, facts = {}) => text.replace(/\{(\w+)\}/g, (name, key) => facts[key] ?? name);

/** The shots as drawn: fact names filled in, and no disclosure line unless g2Disclosure is true. */
export function resolveShots(config, facts = config.draftFacts) {
  return config.shots.map((shot) => ({
    ...shot,
    caption: fill(shot.caption, facts),
    disclosure: config.g2Disclosure === true ? shot.disclosure : undefined,
  }));
}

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

/** Caption rules from the plan: length, lines, shape, denylist and facts. Returns a list of problems. */
export function captionProblems(config, rules = parseDenylist(), facts = config.draftFacts) {
  const problems = [];
  const shapes = new Map();
  for (const shot of config.shots) {
    if (/\d/.test(shot.caption)) problems.push(`typed number: ${shot.id} caption has a digit; name a fact from facts.json, such as {clashMinutes}`);
  }
  const shots = resolveShots(config, facts);
  for (const shot of shots) {
    const text = flat(shot.caption);
    if (/\{\w+\}/.test(text)) problems.push(`facts: ${shot.id} caption "${text}" names a fact that facts.json does not have`);
    if (text.length > MAX_CAPTION_CHARS) problems.push(`caption length: ${shot.id} has ${text.length} characters, the limit is ${MAX_CAPTION_CHARS}`);
    if (shot.caption.split('\n').length > MAX_CAPTION_LINES) problems.push(`caption lines: ${shot.id} has more than ${MAX_CAPTION_LINES} lines`);
    const shape = `${shot.firstWordPos} / ${lengthBand(text.length)}`;
    if (shapes.has(shape)) problems.push(`caption shape: ${shot.id} and ${shapes.get(shape)} share "${shape}"`);
    shapes.set(shape, shot.id);
  }
  for (const { where, text } of addedTexts({ ...config, shots })) {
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

const linear = (c) => (c <= 10 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** WCAG 2 contrast ratio of two 8-bit sRGB colours, from 1 to 21. */
export function contrastRatio(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Plan 2.4 #6: the lowest contrast between a text colour and any pixel of the ground under its box. */
export async function worstContrast(groundFile, textRgb) {
  const { data, info } = await sharp(groundFile).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let worst = Infinity;
  for (let i = 0; i < data.length; i += info.channels) {
    worst = Math.min(worst, contrastRatio(textRgb, [data[i], data[i + 1], data[i + 2]]));
  }
  return worst;
}

/** Plan 2.4 #12: how far, in canvas pixels over the full capture, the x and y scale factors differ. */
export function scaleDrift({ extract, boxes }) {
  const sx = boxes.capture.w / extract.width;
  const sy = boxes.capture.h / extract.height;
  return Math.abs(sx - sy) * Math.max(extract.width, extract.height);
}

/** Checks on one composed shot from its manifest entry: scale, contrast, caption facts and disclosure. */
export async function entryProblems(outDir, entry, shots) {
  if (!entry.extract || !entry.text) return [`manifest: ${entry.file} has no scale or text record, render again with compose.mjs`];
  const problems = [];
  const drift = scaleDrift(entry);
  if (drift >= MAX_SCALE_DRIFT_PX) problems.push(`uniform scale: ${entry.file} x and y scale differ by ${drift.toFixed(2)} px over the capture, the limit is ${MAX_SCALE_DRIFT_PX}`);
  for (const text of entry.text) {
    const ground = join(outDir, text.ground);
    const worst = existsSync(ground) ? await worstContrast(ground, text.color) : 0;
    if (worst < MIN_CONTRAST) problems.push(`contrast: ${entry.file} ${text.id} has ${worst.toFixed(2)}:1 at its worst pixel (${text.ground}), the minimum is ${MIN_CONTRAST}:1`);
  }
  const shot = shots.find((s) => s.id === entry.id);
  if (entry.caption !== shot?.caption) problems.push(`computed: ${entry.file} draws "${flat(entry.caption ?? '')}", but shots.json with the manifest facts gives "${flat(shot?.caption ?? '')}"`);
  if ((entry.disclosure ?? '') !== (shot?.disclosure ?? '')) problems.push(`disclosure: ${entry.file} draws "${entry.disclosure ?? ''}", but g2Disclosure allows "${shot?.disclosure ?? ''}"`);
  return problems;
}

/** The manifest's facts per platform: valid, from a capture run, and equal to facts.json in rawDir. */
export function manifestFactsProblems(manifest, { allowPlaceholders = false, rawDir } = {}) {
  const problems = [];
  if (!allowPlaceholders && manifest.mode !== 'final') problems.push('draft: the manifest is from a --draft render, not a final render');
  if (!allowPlaceholders && !rawDir) problems.push('facts: pass --raw <dir>, so the captions can be checked against facts.json');
  for (const platform of ['ios', 'android']) {
    const facts = manifest.facts?.[platform];
    problems.push(...factsProblems(facts?.values).map((p) => `${p} (${platform}, manifest)`));
    if (!allowPlaceholders && facts?.source !== 'facts.json') problems.push(`facts: the ${platform} captions use draft facts, not the facts.json of a capture run`);
    if (rawDir && JSON.stringify(pickFacts(readFacts(rawDir, platform))) !== JSON.stringify(facts?.values)) {
      problems.push(`computed: the ${platform} facts in the manifest are not the facts.json values in ${rawDir}`);
    }
  }
  return problems;
}

/** Check every target folder under outDir, then every manifest entry. */
export async function checkOutput(outDir, { allowPlaceholders = false, rawDir, config = loadShots() } = {}) {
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
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  problems.push(...manifestFactsProblems(manifest, { allowPlaceholders, rawDir }));
  for (const entry of manifest.files) {
    if (!allowPlaceholders && entry.source !== 'capture') problems.push(`placeholder: ${entry.file} was composed from a ${entry.source} frame, not a real capture`);
    if (entry.file.startsWith(`${FEATURE_DIR}/`)) continue;
    const platform = TARGETS[entry.file.split('/')[0]]?.platform;
    problems.push(...(await entryProblems(outDir, entry, resolveShots(config, manifest.facts?.[platform]?.values))));
  }
  return problems;
}

async function main() {
  const args = process.argv.slice(2);
  const rawDir = args.includes('--raw') ? args[args.indexOf('--raw') + 1] : undefined;
  const outDir = args.find((a) => !a.startsWith('--') && a !== rawDir);
  if (!outDir || (args.includes('--raw') && !rawDir)) {
    console.error('Usage: node scripts/store-media/check-media.mjs <out-dir> (--raw <dir> | --allow-placeholders)');
    process.exit(2);
  }
  const problems = [
    ...captionProblems(loadShots()),
    ...(await checkOutput(resolve(outDir), { allowPlaceholders: args.includes('--allow-placeholders'), rawDir: rawDir && resolve(rawDir) })),
  ];
  if (problems.length) {
    console.error(`check-media: ${problems.length} failed check(s)\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log('check-media: ok');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
