import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { colors } from '../tokens/colors';
import { colorsDaylight } from '../tokens/colorsDaylight';
import {
  FESTIE_MARK_PATH,
  FESTIE_MARK_SMALL_PATH,
  FESTIE_NAME_FLAG_PATH,
  FESTIE_NAME_LETTERS_PATH,
  FESTIE_NAME_VIEWBOX,
  festieMarkPath,
  festieNameArt,
} from './festieMark';
import {
  FESTIE_DISPLAY_NAME,
  FESTIE_DISPLAY_NAME_FLAG_PATH,
  FESTIE_DISPLAY_NAME_LETTERS_PATH,
  FESTIE_DISPLAY_NAME_VIEWBOX,
} from './festieDisplayName';

const here = dirname(fileURLToPath(import.meta.url));
const repo = (p: string) => readFileSync(resolve(here, '../../../..', p), 'utf8');
const pathsOf = (svg: string) => [...svg.matchAll(/<path[^>]*? d="([^"]+)"/g)].map((m) => m[1]);
const fillsOf = (svg: string) => [...svg.matchAll(/<path fill="([^"]+)"/g)].map((m) => m[1]!.toLowerCase());

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const allPaths = [
  FESTIE_MARK_PATH,
  FESTIE_MARK_SMALL_PATH,
  FESTIE_NAME_FLAG_PATH,
  FESTIE_NAME_LETTERS_PATH,
  FESTIE_DISPLAY_NAME_FLAG_PATH,
  FESTIE_DISPLAY_NAME_LETTERS_PATH,
];

describe('festie mark path data', () => {
  it('is absolute move, line, curve and close commands only', () => {
    for (const d of allPaths) expect(d).toMatch(/^M[\d\s.MLCZ]+Z$/);
  });

  it('draws the mark and the flag in each name as one shape', () => {
    for (const d of [FESTIE_MARK_PATH, FESTIE_MARK_SMALL_PATH, FESTIE_NAME_FLAG_PATH, FESTIE_DISPLAY_NAME_FLAG_PATH]) {
      expect(d.match(/M/g)).toHaveLength(1);
    }
  });

  it('keeps the outlines the owner approved on 2026-12-23, to the digit', () => {
    expect(createHash('sha256').update(allPaths.join('\n')).digest('hex')).toBe('2abb0afe328e8f74853ab0507bb4e08f18d547f7cc599d119b8c058aa565e3c8');
  });
});

describe('docs/brand masters match the shared path and the theme tokens', () => {
  it.each([
    ['docs/brand/mark.svg', colors, FESTIE_MARK_PATH],
    ['docs/brand/mark-daylight.svg', colorsDaylight, FESTIE_MARK_PATH],
    ['docs/brand/mark-small.svg', colors, FESTIE_MARK_SMALL_PATH],
    ['docs/brand/mark-small-daylight.svg', colorsDaylight, FESTIE_MARK_SMALL_PATH],
  ])('%s is one path in the accent', (file, palette, d) => {
    const svg = repo(file);
    expect(pathsOf(svg)).toEqual([d]);
    expect(fillsOf(svg)).toEqual([palette.accent.aqua.toLowerCase()]);
    expect(svg).not.toMatch(/mask|filter|transform|<text|font/i);
  });

  it.each([
    ['docs/brand/name.svg', colors, false],
    ['docs/brand/name-daylight.svg', colorsDaylight, false],
    ['docs/brand/display-name.svg', colors, true],
    ['docs/brand/display-name-daylight.svg', colorsDaylight, true],
  ])('%s is the flag, then the letters', (file, palette, display) => {
    const svg = repo(file);
    const { viewBox, parts } = festieNameArt(palette, display ? FESTIE_DISPLAY_NAME : undefined);
    expect(svg).toContain(viewBox.replace(/\.0\b/g, ''));
    expect(pathsOf(svg)).toEqual(parts.map((p) => p.d));
    expect(fillsOf(svg)).toEqual(parts.map((p) => p.fill.toLowerCase()));
    expect(svg).not.toMatch(/mask|filter|transform|<text|font/i);
  });

  it('no master carries coral', () => {
    for (const f of ['mark', 'mark-daylight', 'mark-small', 'mark-small-daylight', 'name', 'name-daylight', 'display-name', 'display-name-daylight']) {
      const svg = repo(`docs/brand/${f}.svg`).toLowerCase();
      for (const palette of [colors, colorsDaylight]) expect(svg).not.toContain(palette.accent.coral.toLowerCase());
    }
  });

  it('both favicons are the small flag in the ground colour on one aqua tile', () => {
    const svg = repo('packages/web/public/favicon.svg');
    expect(repo('packages/web/public/favicon-daylight.svg')).toBe(svg);
    expect(svg).toContain(`<rect width="512" height="512" rx="112" fill="${colors.accent.aqua}"/>`);
    expect(fillsOf(svg)).toEqual([colors.bg.primary]);
  });
});

describe('contrast on the ground', () => {
  it.each([
    ['Stage', colors],
    ['Daylight', colorsDaylight],
  ])('every %s fill clears 3:1', (_name, palette) => {
    for (const fill of [palette.accent.aqua, ...festieNameArt(palette).parts.map((p) => p.fill)]) {
      expect(contrast(fill, palette.bg.primary)).toBeGreaterThan(3);
    }
  });

  it('the flag on the icon tile clears 3:1', () => {
    expect(contrast(colors.bg.primary, colors.accent.aqua)).toBeGreaterThan(3);
  });

  it('the flag in the name is an alias: the accent on Stage, the text colour on Daylight', () => {
    expect(colors.brand.nameFlag).toBe(colors.accent.aqua);
    expect(colorsDaylight.brand.nameFlag).toBe(colorsDaylight.text.primary);
  });

  it('the Daylight ground is #f4f4f7', () => {
    expect(colorsDaylight.bg.primary).toBe('#f4f4f7');
  });
});

describe('festieNameArt', () => {
  it.each([
    ['Stage', colors],
    ['Daylight', colorsDaylight],
  ])('%s fills equal the token values', (_name, palette) => {
    expect(festieNameArt(palette)).toEqual({
      viewBox: FESTIE_NAME_VIEWBOX,
      aspect: 541.3 / 143,
      parts: [
        { fill: palette.brand.nameFlag, d: FESTIE_NAME_FLAG_PATH },
        { fill: palette.text.primary, d: FESTIE_NAME_LETTERS_PATH },
      ],
    });
    expect(festieNameArt(palette, FESTIE_DISPLAY_NAME)).toEqual({
      viewBox: FESTIE_DISPLAY_NAME_VIEWBOX,
      aspect: 532.7 / 195.5,
      parts: [
        { fill: palette.brand.nameFlag, d: FESTIE_DISPLAY_NAME_FLAG_PATH },
        { fill: palette.text.primary, d: FESTIE_DISPLAY_NAME_LETTERS_PATH },
      ],
    });
  });
});

describe('festieMarkPath', () => {
  it('uses the small master under 32 px and the main mark from 32 px', () => {
    expect(festieMarkPath(31)).toBe(FESTIE_MARK_SMALL_PATH);
    expect(festieMarkPath(32)).toBe(FESTIE_MARK_PATH);
  });
});
