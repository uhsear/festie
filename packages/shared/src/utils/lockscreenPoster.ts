import { clothPath } from '../brand/cloth';
import { colors } from '../tokens/index.js';
import { contrastRatioRgb, parseHex, toHex } from './contrast';
import type { LockscreenPosterArt, LockscreenTheme } from './lockscreen';

/** Flag style (stored as 'poster'): the festival's flag flies behind the clock, above the schedule. */

/** Colour at `t` (0..1) between two hex colours. */
export function mixHex(from: string, to: string, t: number): string {
  const a = parseHex(from) ?? [0, 0, 0];
  const b = parseHex(to) ?? [0, 0, 0];
  const at = (i: number) => Math.round(a[i]! + (b[i]! - a[i]!) * t);
  return toHex(at(0), at(1), at(2));
}

/** `hue` darkened in 2% steps until white reads at 4.5:1 on it: both phone systems can draw a white clock. */
export function clockCloth(hue: string): string {
  for (let step = 0; step < 50; step++) {
    const cloth = mixHex(hue, colors.bg.primary, step / 50);
    if (contrastRatioRgb([255, 255, 255], parseHex(cloth)!) >= 4.5) return cloth;
  }
  return colors.bg.primary;
}

/**
 * The flag, sized in u and written in image pixels. `topU` is where the header area starts, so the cloth
 * grows with the clock setting. The dark foot stands just above the day name; the white sheet covers the light one.
 */
export function buildPosterArt(args: { hue: string; theme: LockscreenTheme; topU: number; width: number }): LockscreenPosterArt {
  const { hue, theme, topU, width } = args;
  const px = (u: number) => (u * width) / 100;
  return {
    color: clockCloth(hue),
    path: clothPath({
      x: px(14.7),
      y: px(-1.6),
      pole: px(6.5),
      foot: px(theme === 'dark' ? topU : topU + 4.7),
      drop: px(15.5),
      w: px(103),
      t: px(topU - 28.7),
      a: px(7),
    }),
  };
}
