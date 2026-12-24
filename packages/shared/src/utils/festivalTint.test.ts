import { describe, expect, it } from 'vitest';
import { festivalTint, posterBand } from './festivalTint';
import { POSTER } from '../tokens/poster';
import { colors } from '../tokens/colors';
import { parseHex, relativeLuminance } from './contrast';
import { inkOn } from './lockscreenModel';

function lum(hex: string): number {
  const [r, g, b] = parseHex(hex)!;
  return relativeLuminance(r, g, b);
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe('festivalTint', () => {
  it.each([
    ['Coachella', 135, '#08160c', '#122b18', '#21452a', '#42f06e'],
    ['  edc orlando ', 248, '#0a0816', '#16122b', '#262145', '#5942f0'],
    ['', 61, '#161608', '#2a2b12', '#444521', '#edf042'],
  ])('tints %j', (name, hue, bg, pale, faint, active) => {
    expect(festivalTint(name)).toEqual({ hue, bg, pale, faint, active });
  });

  it('treats null and undefined like an empty name', () => {
    expect(festivalTint(null)).toEqual(festivalTint(''));
    expect(festivalTint(undefined)).toEqual(festivalTint(''));
  });

  it('keeps secondary text readable on bg and pale for every hue', () => {
    const byHue = new Map<number, ReturnType<typeof festivalTint>>();
    for (let i = 0; byHue.size < 360 && i < 100000; i++) {
      const t = festivalTint(`fest-${i}`);
      if (!byHue.has(t.hue)) byHue.set(t.hue, t);
    }
    expect(byHue.size).toBe(360);
    for (const t of byHue.values()) {
      expect(ratio('#9999bb', t.bg)).toBeGreaterThanOrEqual(4.5);
      expect(ratio('#9999bb', t.pale)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('posterBand', () => {
  const byHue = () => {
    const seen = new Map<number, string>();
    for (let i = 0; seen.size < 360 && i < 100000; i++) {
      const name = `fest-${i}`;
      const hue = festivalTint(name).hue;
      if (!seen.has(hue)) seen.set(hue, name);
    }
    return [...seen.values()];
  };

  it('stays away from coral and aqua, off grey, 3:1 on the ground and 4.4:1 under its ink, for every hue', () => {
    const names = byHue();
    expect(names.length).toBe(360);
    let turned = 0;
    for (const name of names) {
      const band = posterBand(name);
      const tint = festivalTint(name);
      expect(ratio(band.colour, POSTER.colors.ground)).toBeGreaterThanOrEqual(POSTER.band.minContrast);
      expect(ratio(inkOn(band.colour), band.colour)).toBeGreaterThanOrEqual(4.4);
      expect(Math.abs(((band.hue - 345 + 540) % 360) - 180)).toBeGreaterThan(POSTER.band.hueExclusion);
      expect(Math.abs(((band.hue - 173.79 + 540) % 360) - 180)).toBeGreaterThan(POSTER.band.hueExclusion);
      expect(band.colour).not.toBe(colors.stage.fallback);
      if (band.hue === tint.hue) {
        expect(band.colour).toBe(tint.active);
      } else {
        turned++;
        expect(band.hue).toBe((tint.hue + 70) % 360);
        expect(band.colour).toBe(festivalTint(names.find((n) => festivalTint(n).hue === band.hue)).active);
      }
    }
    expect(turned).toBe(101);
  });

  it('turns a hue next to coral and keeps a green one', () => {
    const coralName = byHue().find((n) => festivalTint(n).hue === 345)!;
    const greenName = byHue().find((n) => festivalTint(n).hue === 135)!;
    expect(posterBand(coralName)).toEqual({ hue: 55, colour: festivalTint(byHue().find((n) => festivalTint(n).hue === 55)).active });
    expect(posterBand(greenName)).toEqual({ hue: 135, colour: '#42f06e' });
  });
});
