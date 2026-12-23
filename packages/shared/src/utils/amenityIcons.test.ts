import { describe, expect, it } from 'vitest';
import { amenityIconPath } from './amenityIcons';
import { MAP_AMENITY_CATEGORIES } from './mapPlace';
import { amenityGlyph } from './mapPins';
import { contrastRatio } from './lockscreenModel';
import { mixHex } from './lockscreenPoster';
import { colors, colorsDaylight } from '../tokens';

describe('amenityIconPath', () => {
  it('gives each of the nine types its own path, so entrance and exit differ', () => {
    expect(MAP_AMENITY_CATEGORIES).toHaveLength(9);
    expect(new Set(MAP_AMENITY_CATEGORIES.map(amenityIconPath)).size).toBe(9);
  });

  it('starts every path with an absolute move', () => {
    for (const type of MAP_AMENITY_CATEGORIES) expect(amenityIconPath(type)).toMatch(/^M[\d.]+ [\d.]+/);
  });

  it('falls back to the info icon for an unknown or absent type', () => {
    for (const type of ['merch', 'toString', '', null, undefined]) {
      expect(amenityIconPath(type)).toBe(amenityIconPath('info'));
    }
  });
});

describe('amenity icon contrast', () => {
  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('keeps every icon at 3:1 on its disc and on a chip in the %s theme', (theme, palette) => {
    // A chosen chip on web is filled with 10% aqua over the page.
    const chosenFill = mixHex(palette.bg.primary, palette.accent.aqua, 0.1);
    for (const type of MAP_AMENITY_CATEGORIES) {
      const { color } = amenityGlyph(type, theme);
      expect(contrastRatio(palette.text.onLightAccent, color), `${type} disc`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(color, palette.bg.secondary), `${type} chip`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(color, chosenFill), `${type} chosen chip`).toBeGreaterThanOrEqual(3);
    }
  });
});
