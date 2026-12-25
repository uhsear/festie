import { describe, expect, it } from 'vitest';
import { contrastRatio, inkOn } from '../utils/lockscreenModel';
import { posterBand } from '../utils/festivalTint';
import { clockHead, foldColours, paleFolds, stripPath } from './clothStrips';

const HUES = Array.from({ length: 360 }, (_, hue) => hue);

describe('day poster colours', () => {
  it('a white clock reads at 4.5:1 on the head, and the head at 3:1 on the ground, for every hue', () => {
    for (const hue of HUES) {
      const head = clockHead(hue);
      expect(contrastRatio('#ffffff', head), `hue ${hue}`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(head, '#0a0a0a'), `hue ${hue}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('white reads at 6:1 on every fold, and each fold is darker than the strip above it, for every hue', () => {
    for (const hue of HUES) {
      const strips = [clockHead(hue), ...foldColours(hue, clockHead(hue))].map((c) => contrastRatio('#ffffff', c));
      expect(strips).toHaveLength(5);
      strips.slice(1).forEach((contrast, i) => {
        expect(contrast, `hue ${hue}`).toBeGreaterThanOrEqual(6);
        expect(contrast / strips[i]!, `hue ${hue}`).toBeGreaterThan(1.15);
      });
    }
  });
  it('gives each festival the colours of the design', () => {
    const cases = [
      ['EDC Orlando 2027', '#f07f42', '#b84a0f', '#b8310f', '#590865'],
      ['Coachella 2027', '#f0cd42', '#b14f0e', '#b8310f', '#590865'],
      ['EDC', '#42f07f', '#0a7d32', '#09713b', '#06374e'],
      ['Tomorrowland', '#5742f0', '#5742f0', '#3013ea', '#24096d'],
    ] as const;
    for (const [name, story, lock, first, last] of cases) {
      const { hue, colour } = posterBand(name);
      const folds = foldColours(hue, colour);
      expect([colour, clockHead(hue), folds[0], folds[3]], name).toEqual([story, lock, first, last]);
      expect(contrastRatio(inkOn(colour), colour), name).toBeGreaterThanOrEqual(4.5);
      for (const pale of paleFolds(colour)) expect(contrastRatio('#0b0b12', pale), name).toBeGreaterThanOrEqual(7);
    }
  });
});

describe('stripPath', () => {
  it('uses absolute M, L, C and Z only, flies out of the page, and ends inside it when cut', () => {
    const strip = { top: 20, bottom: 40, a: 3, w: 108 };
    const right = (d: string) => Math.max(...[...d.matchAll(/(-?[\d.]+) -?[\d.]+/g)].map((m) => Number(m[1])));
    const open = stripPath(() => 6, strip);
    const cut = stripPath(() => 6, { ...strip, w: 50, cut: true });
    for (const d of [open, cut]) expect(d).toMatch(/^M[-\d. LC]+Z$/);
    expect(right(open)).toBeGreaterThan(100);
    expect(right(cut)).toBeLessThanOrEqual(56);
  });
});
