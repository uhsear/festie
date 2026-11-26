import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const listing = JSON.parse(readFileSync(join(here, 'listing.en-US.json'), 'utf8')) as Record<'language' | 'title' | 'shortDescription' | 'fullDescription', string>;
// Mirrors LIMITS in publish.py: Play rejects a listing that exceeds them.
const LIMITS = { title: 30, shortDescription: 80, fullDescription: 4000 } as const;

describe('Play store listing', () => {
  it.each(Object.entries(LIMITS) as [keyof typeof LIMITS, number][])('%s is non-empty and within %i characters', (field, limit) => {
    const value = listing[field];
    expect(value.trim().length).toBeGreaterThan(0);
    expect(value.length).toBeLessThanOrEqual(limit);
  });

  it('declares the en-US language the images directory is keyed on', () => {
    expect(listing.language).toBe('en-US');
    expect(existsSync(join(here, 'images', listing.language))).toBe(true);
  });

  it.each(['featureGraphic/featureGraphic.png', 'icon/icon.png'])(
    'ships image %s',
    (rel) => {
      expect(existsSync(join(here, 'images', 'en-US', rel))).toBe(true);
    },
  );

  // PNG IHDR: width and height at bytes 16-23, colour type at byte 25 (2 = RGB, 6 = RGBA).
  const ihdr = (rel: string) => {
    const png = readFileSync(join(here, 'images', 'en-US', rel));
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), colorType: png[25] };
  };

  it('feature graphic is 1024 by 500 with no alpha channel', () => {
    expect(ihdr('featureGraphic/featureGraphic.png')).toEqual({ width: 1024, height: 500, colorType: 2 });
  });

  it('icon is 512 by 512 with 32-bit colour', () => {
    expect(ihdr('icon/icon.png')).toEqual({ width: 512, height: 512, colorType: 6 });
  });
});
