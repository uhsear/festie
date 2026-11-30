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
    if (!['band', 'fullbleed'].includes(b.framing)) errors.push(`beat ${b.id} framing "${b.framing}" is not band or fullbleed`);
    if (b.framing === 'fullbleed' && b.caption && typeof b.captionY !== 'number') errors.push(`beat ${b.id} is fullbleed and needs captionY`);
    if (!b.clip && !sb.beats.some((o) => o.id === b.holdLastFrameOf && o.clip)) errors.push(`beat ${b.id} needs clip or holdLastFrameOf`);
  }
  if (Math.abs(t - sb.duration) > 1e-6) errors.push(`beats end at ${t}, duration is ${sb.duration}`);
  return errors;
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
