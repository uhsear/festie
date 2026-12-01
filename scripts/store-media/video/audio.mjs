// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// The audio bed for the store videos (PLAN 1.6): two stage loops made by ffmpeg from sine and noise
// sources, so Festie owns the audio and no Content ID claim can exist. Loop A sits left at one tempo,
// loop B enters right at another: the clash, heard as two stages that bleed into each other.
import { ffmpeg, quietestSecond } from './lib.mjs';

const RATE = 48000;
const sines = (freqs) => freqs.map((f) => `sin(2*PI*${f}*t)+0.3*sin(2*PI*${2 * f}*t)`).join('+');
// A sine kick whose pitch drops from about 160 Hz to 48 Hz, once per beat.
const kick = (beat, gain) => `${gain}*sin(2*PI*(48*mod(t,${beat})+3.2*(1-exp(-35*mod(t,${beat})))))*exp(-7*mod(t,${beat}))`;
// A chord stab with fundamentals in 250-600 Hz, the band a phone speaker and the low-pass both keep.
const stab = (freqs, u, gate = '1') => `0.14*(${gate})*(1-exp(-400*${u}))*exp(-9*${u})*(${sines(freqs)})`;
const tone = (expr, d) => `aevalsrc='${expr}':s=${RATE}:d=${d}`;
const noise = (seed, d) => `anoisesrc=c=white:a=0.6:seed=${seed}:r=${RATE}:d=${d}`;

function loopA({ bpm, lowpassHz, openFrom, openTo, openHz }, d) {
  const beat = 60 / bpm;
  const offbeat = `mod(t+${beat / 2},${beat})`;
  const threeOfFour = `lt(mod(floor((t+${beat / 2})/${beat}),4),3)`;
  const open = `clip((t-${openFrom})/${openTo - openFrom},0,1)`;
  return [
    `${tone(`${kick(beat, 0.6)}+${stab([262, 311, 392, 466], offbeat, threeOfFour)}`, d)}[a_tone]`,
    `${noise(7, d)},bandpass=f=1400:width_type=h:w=1100[a_noise]`,
    `${tone(`exp(-28*mod(t+${beat},${2 * beat}))`, d)}[a_env]`,
    '[a_noise][a_env]amultiply[a_clap]',
    '[a_tone][a_clap]amix=inputs=2:normalize=0,pan=stereo|c0=0.9*c0|c1=0.4*c0,asplit[a_1][a_2]',
    // shortcut: the filter "opens" as a crossfade from the closed path to the open path, not a cutoff
    // sweep. Change to asendcmd on the lowpass if the step between the two is audible.
    `[a_1]lowpass=f=${lowpassHz},lowpass=f=${lowpassHz},volume='1-${open}':eval=frame[a_closed]`,
    `[a_2]lowpass=f=${openHz},volume='${open}':eval=frame[a_open]`,
  ];
}

function loopB({ bpm, lowpassHz, in: start, fadeFrom, fadeDuration }, d) {
  const beat = 60 / bpm;
  return [
    `${tone(`${kick(beat, 0.35)}+${stab([294, 370, 440, 554], `mod(t,${1.5 * beat})`)}`, d)}[b_tone]`,
    `${noise(11, d)},bandpass=f=3000:width_type=h:w=2500[b_noise]`,
    `${tone(`exp(-70*mod(t,${beat / 2}))`, d)}[b_env]`,
    '[b_noise][b_env]amultiply[b_hat]',
    `[b_tone][b_hat]amix=inputs=2:normalize=0,pan=stereo|c0=0.4*c0|c1=0.9*c0,lowpass=f=${lowpassHz},` +
      `adelay=${Math.round(start * 1000)}:all=1,afade=t=out:st=${fadeFrom}:d=${fadeDuration}[b]`,
  ];
}

/** Integrated loudness (LUFS) and true peak (dBTP) of a file, after an optional filter prefix. */
export function loudness(file, pre = '') {
  const log = ffmpeg(['-i', file, '-vn', '-af', `${pre}loudnorm=print_format=json`, '-f', 'null', '-']);
  const stats = JSON.parse(log.slice(log.lastIndexOf('{'), log.lastIndexOf('}') + 1));
  return { lufs: Number(stats.input_i), truePeak: Number(stats.input_tp) };
}

/** The quietest 1 s (LUFS) between `from` and `to` seconds, after an optional filter prefix. Uses EBU R128 momentary loudness. */
export function quietestSecondOf(file, from, to, pre = '') {
  const log = ffmpeg(['-i', file, '-vn', '-af', `${pre}ebur128`, '-f', 'null', '-']);
  const readings = [...log.matchAll(/\bt:\s*([\d.]+)\s+TARGET:.*?\bM:\s*(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  // A momentary reading covers the 400 ms before its time, so the first full one is at from + 0.4.
  const inRange = readings.filter(([t]) => t >= from + 0.4 && t <= to).map(([, m]) => m);
  if (inRange.length < 10) throw new Error(`ebur128 gave ${inRange.length} readings for ${file} between ${from} s and ${to} s. Check the ffmpeg build.`);
  return quietestSecond(inRange);
}

/** Writes the bed as a 48 kHz stereo WAV of exactly `duration` seconds at the storyboard loudness. */
export function makeBed(audio, duration, rawFile, outFile) {
  const graph = [
    ...loopA(audio.loopA, duration),
    ...loopB(audio.loopB, duration),
    `[a_closed][a_open][b]amix=inputs=3:normalize=0,atrim=duration=${duration},` +
      `afade=t=out:st=${audio.fadeOutFrom}:d=${duration - audio.fadeOutFrom}[out]`,
  ].join(';');
  ffmpeg(['-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_f32le', rawFile]);
  // Gain to the target loudness, then a limiter 2 dB under the peak limit: the AAC encode overshoots.
  const gain = audio.lufs - loudness(rawFile).lufs;
  const ceiling = 10 ** ((audio.maxTruePeak - 2) / 20);
  const chain = `volume=${gain.toFixed(2)}dB,alimiter=limit=${ceiling.toFixed(3)}:level=false:attack=2:release=40`;
  ffmpeg(['-i', rawFile, '-af', chain, '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_s24le', outFile]);
}
