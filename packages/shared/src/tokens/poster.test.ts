import { describe, it, expect } from 'vitest';
import { POSTER } from './poster';
import { colors } from './colors';
import { festivalTint, posterBand } from '../utils/festivalTint';
import { contrastRatio, inkOn } from '../utils/lockscreenModel';

describe('POSTER colours', () => {
  it('reads the ground and ink colours from the shared tokens', () => {
    expect(POSTER.colors.ground).toBe(colors.bg.primary);
    expect(POSTER.colors.text).toBe(colors.text.primary);
    expect(POSTER.colors.muted).toBe(colors.text.muted);
  });

  // The title is large text (3:1). Three hues between near black and white stop just short of 4.5: 225, 275 and 276.
  it('keeps the title readable on the flag at 4.4:1 for every festival hue', () => {
    const colourByHue = new Map<number, string>();
    for (let i = 0; colourByHue.size < 360 && i < 100000; i++) colourByHue.set(festivalTint(`fest-${i}`).hue, posterBand(`fest-${i}`).colour);
    expect(colourByHue.size).toBe(360);
    for (const colour of colourByHue.values()) expect(contrastRatio(inkOn(colour), colour)).toBeGreaterThanOrEqual(4.4);
  });
});

describe('POSTER layout', () => {
  const { layout, cloth, font, height, dominantSize, line, detailLine } = POSTER;
  const footerTop = height - layout.footerBottom - layout.footerHeight;

  it('keeps the dominant object at 360 px or more and the weight at 700', () => {
    expect(dominantSize).toBeGreaterThanOrEqual(360);
    expect(layout.dominantHeight).toBeGreaterThanOrEqual(dominantSize);
    expect(POSTER.weight).toBe(700);
  });

  it('keeps all text at 36 px or more and below the Story controls', () => {
    expect(Math.min(...Object.values(font))).toBeGreaterThanOrEqual(36);
    expect(layout.kickerTop).toBeGreaterThanOrEqual(250);
    expect(layout.dominantTop).toBeGreaterThanOrEqual(250);
  });

  it('keeps the title on the cloth, inside the wave of both edges', () => {
    const clothTop = cloth.y + cloth.drop;
    const wave = cloth.a * 0.51;
    expect(layout.kickerTop).toBeGreaterThanOrEqual(clothTop + wave);
    expect(layout.headlineTop).toBeGreaterThanOrEqual(layout.kickerTop + font.kicker * line);
    expect(layout.headlineTop + 4 * font.label * line).toBeLessThanOrEqual(clothTop + cloth.t - wave);
    expect(layout.labelTop + 2 * font.longLabel * line).toBeLessThanOrEqual(clothTop + cloth.t - wave);
    expect(layout.labelTop + font.label * line).toBeLessThanOrEqual(clothTop + cloth.t - wave);
  });

  it('fits one fact line and five rows with two-line names between the flag and the footer', () => {
    expect(layout.maxRows).toBe(5);
    expect(2 * font.longName * line + detailLine).toBeLessThanOrEqual(layout.rowHeight);
    expect(cloth.y + cloth.foot).toBeLessThanOrEqual(layout.bodyTop);
    expect(layout.bodyTop + detailLine + layout.subGap + layout.maxRows * layout.rowHeight).toBeLessThan(footerTop);
    expect(layout.footerHeight).toBeGreaterThanOrEqual(2 * font.festival * line + 8 + detailLine);
  });

  it('fits a nine-line memory and two lines for its act and stage above the footer', () => {
    const quote = 34 + 9 * font.quote * 1.3;
    const by = 20 + 2 * detailLine;
    expect(layout.bodyTop + quote + by).toBeLessThan(footerTop);
  });

  it('keeps a stacked byline clear of the fullest body with the small festival size', () => {
    const stackedTop = height - layout.footerBottom - (2 * Math.round(font.longFestival * line) + 8 + 2 * detailLine);
    expect(layout.bodyTop + detailLine + layout.subGap + layout.maxRows * layout.rowHeight).toBeLessThan(stackedTop);
    expect(layout.bodyTop + 34 + 9 * Math.round(font.quote * 1.3) + 20 + 2 * detailLine).toBeLessThan(stackedTop);
  });

  it('draws no glow tokens: the flag replaces them', () => {
    expect(POSTER).not.toHaveProperty('glowAlpha');
    expect(POSTER.colors).not.toHaveProperty('glowBottom');
    expect(POSTER.band.height).toBeGreaterThan(0);
  });
});
