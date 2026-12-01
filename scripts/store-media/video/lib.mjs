// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// Shared helpers for the store video pipeline: process runners, storyboard checks and frame geometry.
import { spawnSync } from 'node:child_process';

/** Runs a tool. Returns stdout for ffprobe and stderr for ffmpeg. Throws with the tool's last lines when it fails. */
export function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${cmd} did not start: ${r.error.message}. Install ffmpeg and put it on PATH.`);
  if (r.status !== 0) throw new Error(`${cmd} failed (${r.status}):\n${r.stderr.split('\n').slice(-12).join('\n')}`);
  return cmd === 'ffprobe' ? r.stdout : r.stderr;
}

export const ffmpeg = (args) => run('ffmpeg', ['-hide_banner', '-y', '-nostdin', ...args]);

export function probe(file) {
  return JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]));
}

const even = (n) => 2 * Math.round(n / 2);

/** Returns every storyboard rule the plan sets that the data breaks. Empty means valid. */
export function storyboardErrors(sb) {
  const errors = [];
  let t = 0;
  for (const b of sb.beats) {
    if (Math.abs(b.start - t) > 1e-6) errors.push(`beat ${b.id} starts at ${b.start}, expected ${t}`);
    t = b.end;
    const caption = b.caption?.replace(/\n/g, ' ');
    if (caption && caption.length > 30) errors.push(`beat ${b.id} caption has ${caption.length} characters, limit 30`);
    if (b.clip && b.caption && b.end - b.start < 2.5) errors.push(`beat ${b.id} shows its caption for under 2.5 s`);
    if (!['band', 'fullbleed', 'auto'].includes(b.framing)) errors.push(`beat ${b.id} framing "${b.framing}" is not band, fullbleed or auto`);
    if (b.framing !== 'band' && b.caption && typeof b.captionY !== 'number') errors.push(`beat ${b.id} is ${b.framing} and needs captionY`);
    if (b.framing !== 'band' && !sb.layout?.fullbleedBeats?.includes(b.id)) errors.push(`beat ${b.id} may not be full-bleed. PLAN 4.1 allows only layout.fullbleedBeats`);
    if (b.disclosure && !b.caption) errors.push(`beat ${b.id} has a disclosure and no caption. The disclosure must not be the last words`);
    if (!b.clip && !sb.beats.some((o) => o.id === b.holdLastFrameOf && o.clip)) errors.push(`beat ${b.id} needs clip or holdLastFrameOf`);
  }
  if (Math.abs(t - sb.duration) > 1e-6) errors.push(`beats end at ${t}, duration is ${sb.duration}`);
  return errors;
}

/** The rectangle a full-bleed caption covers, in target pixels. */
export function captionBox(target, layout, beat) {
  const k = target.width / layout.refWidth;
  const w = Math.round(layout.captureWidth * k);
  const lines = beat.caption.split('\n').length;
  return { x: Math.round((target.width - w) / 2), y: Math.round(beat.captionY * k), w, h: Math.round(lines * layout.captionPx * 1.05 * k) };
}

/** True when luma that stays within yMin..yMax (8-bit) is a flat, dark ground that the light caption can sit on. */
export const isEmptyGround = (yMin, yMax) => yMax - yMin <= 24 && yMax <= 80;

/**
 * The quietest 1 s of a list of momentary loudness readings (LUFS, one per 100 ms).
 * shortcut: a window is the power mean of 10 readings of 400 ms each, so it spans 1.3 s. Change to a
 * true 1 s gate if a bed fails or passes by under 1 LU.
 */
export function quietestSecond(readings) {
  let min = Infinity;
  for (let i = 0; i + 10 <= readings.length; i++) {
    const power = readings.slice(i, i + 10).reduce((sum, m) => sum + 10 ** (m / 10), 0) / 10;
    min = Math.min(min, 10 * Math.log10(power));
  }
  return min;
}

/**
 * The ffmpeg filter that puts a source of srcW x srcH into the target frame, and the rectangle the
 * capture covers. Footage is only ever scaled uniformly (PLAN 4.1): full-bleed covers the frame and
 * crops the overflow evenly; band scales to the capture width and sits on the bottom edge.
 */
export function frameGeometry(target, layout, framing, srcW, srcH) {
  const { width: W, height: H } = target;
  if (framing === 'fullbleed') {
    return { filter: `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`, capture: null };
  }
  const w = even((W * layout.captureWidth) / layout.refWidth);
  const scaledH = even((w * srcH) / srcW);
  // A source taller than 9:16 loses its bottom rows here, so record Play clips at 9:16.
  const h = Math.min(scaledH, H - layout.bandHeight);
  const x = (W - w) / 2;
  const ground = layout.ground.replace('#', '0x');
  const filter = `scale=${w}:${scaledH},crop=${w}:${h}:0:0,pad=${W}:${H}:${x}:${H - h}:color=${ground},setsar=1`;
  return { filter, capture: { x, y: H - h, w, h } };
}
