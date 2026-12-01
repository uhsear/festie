#!/usr/bin/env node
// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// render.mjs — cut the iOS App Preview and the Play promo video from raw screen recordings.
//
// It reads storyboard.json, trims one clip per beat, frames it, lays the caption card over it, joins
// the beats with hard cuts, adds the generated audio bed, encodes, then checks each file with ffprobe.
//
//   node scripts/store-media/video/render.mjs --out <dir> --ios-clips <dir> --play-clips <dir>
//   node scripts/store-media/video/render.mjs --out <dir> --standin-still <capture.png>
//
//   --out            output folder. It must be outside this repository, which is public.
//   --ios-clips      folder with the simulator recordings, named as each beat's "clip" (beat-1.mp4 ...)
//   --play-clips     the same for the Android emulator recordings (record at 9:16)
//   --standin-still  a screen capture. A target with no clips folder gets stand-in clips made from it,
//                    and its file name ends in -standin. Never upload a stand-in file.
//   --target         ios or play. Default: both.
//   --no-lockup      leave the lockup off the end frame, for a resubmission (PLAN 4.1)
//
// Needs ffmpeg and ffprobe on PATH and the Playwright Chromium (npx playwright install chromium).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loudness, makeBed, quietestSecondOf } from './audio.mjs';
import { renderCards } from './cards.mjs';
import { captionBox, ffmpeg, frameGeometry, isEmptyGround, probe, storyboardErrors } from './lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const BT709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
const videoOf = (file) => probe(file).streams.find((s) => s.codec_type === 'video');

/** A stand-in clip: the still, with its list area scrolled once, so the edit has motion to cut. */
function makeStandin(still, beat, fps, file) {
  const { width: w, height: h } = videoOf(still);
  // The list area of the sample lineup capture: below the day pills, above the tab bar.
  const top = 2 * Math.round(h * 0.26);
  const rows = 2 * Math.round(h * 0.19);
  const ease = 'clip((t-0.7)/1.4,0,1)';
  const y = `${160 + beat.id * 70}*(3*pow(${ease},2)-2*pow(${ease},3))`;
  const strip = `crop=${w}:${rows}:0:${top}`;
  const graph =
    `[0:v]split=4[bg][s][hd][ft];[s]${strip},split[s1][s2];[s1][s2]vstack[tall];` +
    `[bg][tall]overlay=0:'${top}-${y}'[m];[hd]crop=${w}:${top}:0:0[h1];[m][h1]overlay=0:0[m2];` +
    `[ft]crop=${w}:${h - top - rows}:0:${top + rows}[f1];` +
    `[m2][f1]overlay=0:${top + rows},scale=out_color_matrix=bt709,format=yuv420p[v]`;
  const seconds = String(beat.end - beat.start + 0.5);
  ffmpeg(['-loop', '1', '-framerate', String(fps), '-t', seconds, '-i', still, '-filter_complex', graph,
    '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', ...BT709, file]);
}

/** The clip file for each beat that has one. Real clips must all exist; stand-ins are made new on each run. */
function resolveClips(sb, clipsDir, still, standinDir) {
  const clips = new Map();
  for (const beat of sb.beats.filter((b) => b.clip)) {
    const file = join(clipsDir ?? standinDir, beat.clip);
    if (clipsDir && !existsSync(file)) throw new Error(`Clip ${file} is missing. Record beat ${beat.id} or fix "clip" in storyboard.json.`);
    if (!clipsDir) makeStandin(still, beat, sb.fps, file);
    const video = videoOf(file);
    const need = beat.in + beat.end - beat.start;
    const have = Number(video.duration ?? probe(file).format.duration);
    if (have < need) throw new Error(`Clip ${file} is ${have} s long. Beat ${beat.id} needs ${need} s from "in" ${beat.in}.`);
    clips.set(beat.id, { file, width: video.width, height: video.height });
  }
  return clips;
}

/** PLAN 4.1: a caption may sit on full-bleed footage only where the app's own area under it stays empty for the whole beat. */
function captionAreaIsEmpty(beat, source, target, layout) {
  const box = captionBox(target, layout, beat);
  const full = frameGeometry(target, layout, 'fullbleed', source.width, source.height).filter;
  const log = ffmpeg(['-ss', String(beat.in), '-t', String(beat.end - beat.start), '-i', source.file,
    '-vf', `${full},crop=${box.w}:${box.h}:${box.x}:${box.y},signalstats,metadata=print`, '-f', 'null', '-']);
  const lumas = (key) => [...log.matchAll(new RegExp(`signalstats\\.${key}=(\\d+)`, 'g'))].map((m) => Number(m[1]));
  const [low, high] = [lumas('YMIN'), lumas('YMAX')];
  if (!low.length) throw new Error(`signalstats gave no luma for ${source.file}. Check the ffmpeg build.`);
  return isEmptyGround(Math.min(...low), Math.max(...high));
}

/** One entry per beat: its ffmpeg input, its framing (auto is settled here), its framing filter and its caption card. */
function planBeats(sb, target, clips, workDir, standin) {
  return sb.beats.map((beat) => {
    const seconds = beat.end - beat.start;
    const source = clips.get(beat.clip ? beat.id : beat.holdLastFrameOf);
    const auto = beat.framing === 'auto' && (captionAreaIsEmpty(beat, source, target, sb.layout) ? 'fullbleed' : 'band');
    const framing = auto || beat.framing;
    const geometry = frameGeometry(target, sb.layout, framing, source.width, source.height);
    let input = ['-ss', String(beat.in), '-t', String(seconds + 0.2), '-i', source.file];
    if (!beat.clip) {
      const held = sb.beats.find((b) => b.id === beat.holdLastFrameOf);
      const still = join(workDir, `hold-${beat.id}.png`);
      ffmpeg(['-ss', String(held.in + held.end - held.start - 1 / sb.fps), '-i', source.file, '-frames:v', '1', still]);
      input = ['-loop', '1', '-framerate', String(sb.fps), '-t', String(seconds), '-i', still];
    }
    const dim = beat.dim ? `colorchannelmixer=rr=${beat.dim}:gg=${beat.dim}:bb=${beat.dim},` : '';
    const frames = Math.round(seconds * sb.fps);
    const filter = `fps=${sb.fps},trim=end_frame=${frames},setpts=PTS-STARTPTS,${dim}${geometry.filter}`;
    return { beat, framing, input, filter, capture: geometry.capture, standin, file: join(workDir, `card-${beat.id}.png`) };
  });
}

/** The PLAN 4.2 encode: hard cuts between beats, constant 30 fps, H.264 High 4.0 CBR, AAC 256k 48 kHz. */
function encode(sb, plan, bed, outFile) {
  const n = plan.length;
  const chains = plan.map((p, i) => `[${i}:v]${p.filter}[f${i}];[f${i}][${n + i}:v]overlay[v${i}]`);
  const graph = `${chains.join(';')};${plan.map((_, i) => `[v${i}]`).join('')}concat=n=${n}:v=1:a=0,format=yuv420p[v]`;
  ffmpeg([
    ...plan.flatMap((p) => p.input),
    ...plan.flatMap((p) => ['-i', p.file]),
    '-i', bed,
    '-filter_complex', graph, '-map', '[v]', '-map', `${2 * n}:a`,
    '-r', String(sb.fps), '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-pix_fmt', 'yuv420p',
    '-b:v', '11M', '-minrate', '11M', '-maxrate', '11M', '-bufsize', '11M', '-x264-params', 'nal-hrd=cbr',
    ...BT709, '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2',
    '-t', String(sb.duration), '-movflags', '+faststart', outFile,
  ]);
}

/** PLAN 6.3 video checks that a machine can make. Returns the summary and the list of failed checks. */
function verify(file, sb, target) {
  const { streams, format } = probe(file);
  const v = streams.find((s) => s.codec_type === 'video');
  const a = streams.find((s) => s.codec_type === 'audio');
  const loud = loudness(file);
  const speaker = (from, to) => loudness(file, `highpass=f=300,atrim=${from}:${to},`).lufs;
  const open = sb.audio.loopA.openFrom;
  const speakerGap = Math.abs(speaker(0, open) - speaker(open, sb.audio.fadeOutFrom));
  const quietest = quietestSecondOf(file, 0, sb.audio.fadeOutFrom, 'highpass=f=300,');
  const fps = `${sb.fps}/1`;
  const checks = {
    size: v.width === target.width && v.height === target.height,
    'constant frame rate': v.r_frame_rate === fps && v.avg_frame_rate === fps,
    'h264 High 4.0 yuv420p progressive': v.codec_name === 'h264' && v.profile === 'High' && v.level === 40 && v.pix_fmt === 'yuv420p' && v.field_order === 'progressive',
    'video bitrate': v.bit_rate >= target.bitrate[0] && v.bit_rate <= target.bitrate[1],
    'aac stereo 48 kHz 256k': a.codec_name === 'aac' && a.channels === 2 && a.sample_rate === '48000' && Math.abs(a.bit_rate - 256000) < 38000,
    duration: Math.abs(format.duration - sb.duration) < 0.05 && format.duration >= target.minDuration && format.duration <= target.maxDuration,
    'audio and video within one frame': Math.abs(v.duration - a.duration) < 1 / sb.fps,
    'under 500 MB': format.size < 500e6,
    'loudness within 1 LU': Math.abs(loud.lufs - sb.audio.lufs) <= 1,
    'true peak': loud.truePeak <= sb.audio.maxTruePeak,
    'phone speaker (300 Hz high-pass) halves within 6 LU': speakerGap <= 6,
    'phone speaker: no 1 s below -35 LUFS before the fade': quietest >= sb.audio.minSpeakerLufs,
  };
  const summary = `${v.width}x${v.height} ${v.codec_name} ${v.profile} L${v.level} ${v.pix_fmt} ${v.r_frame_rate} fps ` +
    `${(v.bit_rate / 1e6).toFixed(2)} Mbps ${Number(v.duration).toFixed(3)} s | ${a.codec_name} ${a.channels} ch ${a.sample_rate} Hz ` +
    `${Math.round(a.bit_rate / 1000)} kbps ${Number(a.duration).toFixed(3)} s | ${(format.size / 1e6).toFixed(1)} MB | ` +
    `${loud.lufs} LUFS ${loud.truePeak} dBTP, speaker gap ${speakerGap.toFixed(1)} LU, quietest 1 s ${quietest.toFixed(1)} LUFS`;
  return { summary, failed: Object.keys(checks).filter((name) => !checks[name]) };
}

const LICENSES = `# Audio licence

The audio bed in these videos is generated, owned by Festie.

- Source: \`scripts/store-media/video/audio.mjs\` in the festie repository. It builds the bed with ffmpeg
  from sine and noise generators (\`aevalsrc\`, \`anoisesrc\`).
- The bed contains no sample, no recording and no third-party composition. No licence from another
  party applies.
- The bed names no artist or track and imitates none.

# Type

Added text is Space Grotesk, under the SIL Open Font License 1.1
(\`packages/web/public/fonts/space-grotesk/OFL.txt\`). Clash Display is not used in added type.
`;

async function renderTarget(key, sb, opt, bed) {
  const target = sb.targets[key];
  const clipsDir = opt[`${key}-clips`];
  if (!clipsDir && !opt['standin-still']) throw new Error(`Pass --${key}-clips <dir>, or --standin-still <png> for stand-in footage.`);
  const workDir = join(opt.out, 'work', key);
  const standinDir = join(opt.out, 'standin');
  for (const dir of [workDir, standinDir]) mkdirSync(dir, { recursive: true });
  const clips = resolveClips(sb, clipsDir, opt['standin-still'], standinDir);
  const plan = planBeats(sb, target, clips, workDir, !clipsDir);
  await renderCards({ target, layout: sb.layout, cards: plan, lockup: !opt['no-lockup'] });
  const name = `${target.file}${clipsDir ? '' : '-standin'}${opt['no-lockup'] ? '-nolockup' : ''}.mp4`;
  const file = join(opt.out, name);
  encode(sb, plan, bed, file);
  const framing = plan.map((p) => `${p.beat.id} ${p.framing}`).join(', ');
  return { file, framing, ...verify(file, sb, target) };
}

async function main() {
  const { values: opt } = parseArgs({ options: {
    out: { type: 'string' }, 'ios-clips': { type: 'string' }, 'play-clips': { type: 'string' },
    'standin-still': { type: 'string' }, target: { type: 'string' }, 'no-lockup': { type: 'boolean' },
  } });
  if (!opt.out) throw new Error('Pass --out <dir>. See the header of this file.');
  opt.out = resolve(opt.out);
  // On Windows a folder on another drive has no relative path, so relative() returns it absolute.
  const inRepo = relative(ROOT, opt.out);
  if (!inRepo.startsWith('..') && !isAbsolute(inRepo) && statSync(join(ROOT, '.git'), { throwIfNoEntry: false })) {
    throw new Error(`--out ${opt.out} is inside the repository. Rendered media must stay out of the public repo.`);
  }
  const sb = JSON.parse(readFileSync(join(HERE, 'storyboard.json'), 'utf8'));
  const errors = storyboardErrors(sb);
  if (errors.length) throw new Error(`storyboard.json is not valid:\n- ${errors.join('\n- ')}`);
  mkdirSync(join(opt.out, 'work'), { recursive: true });
  const bed = join(opt.out, 'work', 'bed.wav');
  makeBed(sb.audio, sb.duration, join(opt.out, 'work', 'bed-raw.wav'), bed);
  writeFileSync(join(opt.out, 'LICENSES.md'), LICENSES);
  let failed = false;
  for (const key of opt.target ? [opt.target] : Object.keys(sb.targets)) {
    const result = await renderTarget(key, sb, opt, bed);
    console.log(`${result.file}\n  ${result.summary}\n  framing: ${result.framing}`);
    for (const check of result.failed) console.error(`  FAILED: ${check} (${result.file})`);
    failed ||= result.failed.length > 0;
  }
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
