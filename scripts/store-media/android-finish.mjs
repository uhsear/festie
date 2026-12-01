#!/usr/bin/env node
// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// android-finish.mjs — make the raw Android captures fit for the store pipeline, then check them.
// android-capture.sh runs it after the last recording.
//
//   node scripts/store-media/android-finish.mjs --shots <dir> --raw-clips <dir> --clips <dir>
//
// Frames (--shots): `adb screencap` writes an alpha channel and Play accepts 24-bit PNG only, so each
// frame is flattened in place. Then every frame must be a 1080x2400, 8-bit RGB PNG under 8 MB, there
// must be at least 6 frames, and no two may be equal (a stalled navigation gives two equal frames).
//
// Clips (--raw-clips to --clips): `adb screenrecord` writes a variable frame rate at a low bit rate,
// and each clip holds the seconds Maestro waits between its steps. Each raw clip named by a beat in
// video/storyboard.json becomes constant 30 fps H.264 High at 11 Mbps, exactly as long as its beat.
// Only frozen time is cut: every moving frame stays, at its recorded speed. A beat with no raw clip
// is left out (the map beat, until the seed has a map). The level is the encoder's choice: 1080x2400
// is above Level 4.0, and video/render.mjs scales the final file down to it.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { checkImage } from './check-media.mjs';
import { ffmpeg, probe } from './video/lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW_FRAME = { width: 1080, height: 2400, maxBytes: 8 * 1024 * 1024 };
const MIN_FRAMES = 6;
const FPS = 30;
const BITRATE = 11_000_000;
/** The still lead-in before the first movement keeps at most this many frames. */
const MAX_LEAD = 9;

/**
 * Chooses the frames of a clip that fill a beat of `length` frames. `frozen` lists the still
 * spans as [first frame, end frame) pairs and `total` is the clip's frame count. Returns the spans
 * to keep, in order, as [first, end) pairs, and `fits`: false when the movement alone is longer than
 * the beat, in which case the result is a plain cut from the first movement.
 * Moving frames are all kept. The beat's spare frames go to the still spans in equal shares, and a
 * still span shorter than its share gives the rest to the longer ones.
 */
export function keepSpans(frozen, total, length) {
  const still = frozen.map(([a, b]) => [Math.max(0, a), Math.min(total, b)]).filter(([a, b]) => b > a);
  const moving = total - still.reduce((sum, [a, b]) => sum + b - a, 0);
  if (moving > length) {
    const first = still[0]?.[0] === 0 ? still[0][1] : 0;
    return { spans: [[first, Math.min(total, first + length)]], fits: false };
  }
  const leads = still[0]?.[0] === 0;
  const keep = still.map(([a, b], i) => (leads && i === 0 ? Math.min(b - a, MAX_LEAD) : b - a));
  let spare = length - moving;
  const order = keep.map((_, i) => i).sort((x, y) => keep[x] - keep[y]);
  order.forEach((i, done) => {
    keep[i] = Math.min(keep[i], Math.floor(spare / (order.length - done)));
    spare -= keep[i];
  });
  const spans = [];
  const add = (a, b) => {
    if (b <= a) return;
    if (spans.at(-1)?.[1] === a) spans.at(-1)[1] = b;
    else spans.push([a, b]);
  };
  let at = 0;
  still.forEach(([a, b], i) => {
    add(at, a);
    // The lead-in keeps its last frames, next to the movement. Every other still span keeps its first.
    if (leads && i === 0) add(b - keep[i], b);
    else add(a, a + keep[i]);
    at = b;
  });
  add(at, total);
  return { spans, fits: true };
}

/** The still spans of a clip at 30 fps, as [first frame, end frame) pairs, and its frame count. */
function stillSpans(file) {
  const log = ffmpeg(['-i', file, '-vf', `fps=${FPS},freezedetect=n=0.0001:d=0.2`, '-an', '-f', 'null', '-']);
  const total = Number(log.match(/frame=\s*(\d+)(?![\s\S]*frame=)/)?.[1]);
  if (!total) throw new Error(`ffmpeg reported no frames for ${file}`);
  const frame = (seconds) => Math.round(Number(seconds) * FPS);
  const starts = [...log.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => frame(m[1]));
  const ends = [...log.matchAll(/freeze_end: ([\d.]+)/g)].map((m) => frame(m[1]));
  return { total, frozen: starts.map((start, i) => [start, ends[i] ?? total]) };
}

function normaliseClip(raw, out, seconds) {
  const length = Math.round(seconds * FPS);
  const { total, frozen } = stillSpans(raw);
  const { spans, fits } = keepSpans(frozen, total, length);
  const select = spans.map(([a, b]) => `between(n,${a},${b - 1})`).join('+');
  ffmpeg(['-i', raw,
    '-vf', `fps=${FPS},select='${select}',setpts=N/${FPS}/TB,tpad=stop_mode=clone:stop_duration=${seconds},scale=out_color_matrix=bt709,format=yuv420p`,
    '-t', String(seconds), '-r', String(FPS), '-an', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium',
    '-b:v', String(BITRATE), '-minrate', String(BITRATE), '-maxrate', String(BITRATE), '-bufsize', String(BITRATE),
    '-x264-params', 'nal-hrd=cbr:force-cfr=1', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', out]);
  return fits;
}

function clipProblems(file, seconds) {
  const v = probe(file).streams.find((s) => s.codec_type === 'video');
  const problems = [];
  const fail = (check, detail) => problems.push(`${check}: ${file} ${detail}`);
  if (v.codec_name !== 'h264' || v.profile !== 'High') fail('codec', `is ${v.codec_name} ${v.profile}, expected h264 High`);
  if (v.pix_fmt !== 'yuv420p') fail('pixel format', `is ${v.pix_fmt}, expected yuv420p`);
  if (v.r_frame_rate !== `${FPS}/1` || v.avg_frame_rate !== `${FPS}/1`) fail('frame rate', `is ${v.r_frame_rate} (average ${v.avg_frame_rate}), expected constant ${FPS}/1`);
  if (v.bit_rate < 10e6 || v.bit_rate > 12e6) fail('bit rate', `is ${(v.bit_rate / 1e6).toFixed(2)} Mbps, expected 10 to 12`);
  if (Math.abs(Number(v.duration) - seconds) > 1 / FPS) fail('length', `is ${v.duration} s, expected ${seconds} s`);
  console.log(`${file}  ${v.width}x${v.height} ${v.profile} L${v.level} ${v.r_frame_rate} fps ${(v.bit_rate / 1e6).toFixed(2)} Mbps ${Number(v.duration).toFixed(3)} s`);
  return problems;
}

/** Flattens and checks the frames in `dir`. Returns the problems. */
export async function finishFrames(dir) {
  const problems = [];
  const files = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  const seen = new Map();
  for (const name of files) {
    const file = join(dir, name);
    const flat = await sharp(file).removeAlpha().png().toBuffer();
    writeFileSync(file, flat);
    problems.push(...(await checkImage(file, RAW_FRAME)));
    const hash = createHash('sha256').update(flat).digest('hex');
    if (seen.has(hash)) problems.push(`duplicate: ${file} equals ${seen.get(hash)}, so a screen did not change`);
    seen.set(hash, name);
    console.log(`${file}  ${RAW_FRAME.width}x${RAW_FRAME.height} checked, ${flat.length} bytes`);
  }
  if (files.length < MIN_FRAMES) problems.push(`count: ${dir} has ${files.length} frames, expected at least ${MIN_FRAMES}`);
  return problems;
}

/** Normalises and checks the clips. Returns the problems. */
export function finishClips(rawDir, outDir, storyboard) {
  const problems = [];
  mkdirSync(outDir, { recursive: true });
  let total = 0;
  for (const beat of storyboard.beats) {
    const seconds = beat.end - beat.start;
    const raw = beat.clip && join(rawDir, beat.clip);
    if (beat.clip && !existsSync(raw)) {
      console.log(`beat ${beat.id}: no raw clip ${beat.clip}, left out`);
      continue;
    }
    total += seconds;
    if (!beat.clip) continue;
    const out = join(outDir, beat.clip);
    if (!normaliseClip(raw, out, seconds)) problems.push(`movement: ${raw} moves for longer than its ${seconds} s beat, so the cut drops the end of the action`);
    problems.push(...clipProblems(out, seconds));
  }
  const cap = Math.min(...Object.values(storyboard.targets).map((t) => t.maxDuration));
  console.log(`beats with footage: ${total} s of the ${cap} s cap`);
  if (total > cap) problems.push(`length: the beats with footage take ${total} s, the cap is ${cap} s`);
  return problems;
}

async function main() {
  const { values: opt } = parseArgs({ options: { shots: { type: 'string' }, 'raw-clips': { type: 'string' }, clips: { type: 'string' } } });
  if (!opt.shots || !opt['raw-clips'] || !opt.clips) throw new Error('Pass --shots <dir> --raw-clips <dir> --clips <dir>. See the header of this file.');
  const storyboard = JSON.parse(readFileSync(join(HERE, 'video/storyboard.json'), 'utf8'));
  const problems = [...(await finishFrames(opt.shots)), ...finishClips(opt['raw-clips'], opt.clips, storyboard)];
  for (const problem of problems) console.error(`::error::${problem}`);
  if (problems.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(`::error::android-finish: ${err.message}`);
    process.exit(1);
  });
}
