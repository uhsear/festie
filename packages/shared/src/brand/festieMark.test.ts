import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { colors } from '../tokens/colors';
import { colorsDaylight } from '../tokens/colorsDaylight';
import {
  FESTIE_MARK_PATHS,
  FESTIE_MARK_SMALL_PATHS,
  FESTIE_WORDMARK_PATH,
  festieMarkFills,
  festieMarkParts,
  festieMarkStepsSvgBody,
} from './festieMark';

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

const allPaths = [...Object.values(FESTIE_MARK_PATHS), ...Object.values(FESTIE_MARK_SMALL_PATHS), FESTIE_WORDMARK_PATH];

describe('festie mark path data', () => {
  it('is absolute move, line, arc and close commands only', () => {
    for (const d of allPaths) expect(d).toMatch(/^M[\d\s.MHVAZ]+Z$/);
  });

  it('draws the head as a full circle of radius 36 on the centre of the art box', () => {
    expect(FESTIE_MARK_PATHS.head).toBe('M220 256A36 36 0 1 0 292 256A36 36 0 1 0 220 256Z');
  });

  it('has no mask, filter, transform, text or font in the shared markup', () => {
    const markup = festieMarkStepsSvgBody(festieMarkFills(colors));
    expect(markup).not.toMatch(/mask|filter|transform|<text|font|<use|<defs|gradient/i);
    expect(markup).toContain(FESTIE_MARK_PATHS.head);
  });
});

describe('docs/brand masters match the shared path and the theme tokens', () => {
  it.each([
    ['docs/brand/mark.svg', colors],
    ['docs/brand/mark-daylight.svg', colorsDaylight],
  ])('%s', (file, palette) => {
    const svg = repo(file);
    expect(pathsOf(svg)).toEqual(Object.values(FESTIE_MARK_PATHS));
    expect(fillsOf(svg)).toEqual(Object.values(festieMarkFills(palette)).map((f) => f.toLowerCase()));
    expect(svg).not.toMatch(/mask|filter|transform|<text|font/i);
  });

  it.each([
    ['docs/brand/mark-small.svg', colors],
    ['docs/brand/mark-small-daylight.svg', colorsDaylight],
  ])('%s', (file, palette) => {
    const svg = repo(file);
    const { mid, new: now, head } = festieMarkFills(palette);
    expect(pathsOf(svg)).toEqual(Object.values(FESTIE_MARK_SMALL_PATHS));
    expect(fillsOf(svg)).toEqual([mid, now, head].map((f) => f.toLowerCase()));
  });

  it.each([
    ['docs/brand/wordmark.svg', colors],
    ['docs/brand/wordmark-daylight.svg', colorsDaylight],
  ])('%s is one path in text.primary', (file, palette) => {
    const svg = repo(file);
    expect(pathsOf(svg)).toEqual([FESTIE_WORDMARK_PATH]);
    expect(fillsOf(svg)).toEqual([palette.text.primary.toLowerCase()]);
    expect(svg).not.toMatch(/<text|font/i);
  });

  it('no master carries coral', () => {
    for (const f of ['mark', 'mark-daylight', 'mark-small', 'wordmark', 'lockup-horizontal', 'lockup-stacked']) {
      const svg = repo(`docs/brand/${f}.svg`).toLowerCase();
      for (const palette of [colors, colorsDaylight]) expect(svg).not.toContain(palette.accent.coral.toLowerCase());
    }
  });
});

describe('contrast on the ground', () => {
  it.each([
    ['Stage', colors],
    ['Daylight', colorsDaylight],
  ])('every %s fill clears 3:1', (_name, palette) => {
    for (const fill of Object.values(festieMarkFills(palette))) expect(contrast(fill, palette.bg.primary)).toBeGreaterThan(3);
  });

  it.each([
    ['Stage', colors],
    ['Daylight', colorsDaylight],
  ])('adjacent %s age steps sit at least 1.8:1 apart', (_name, palette) => {
    const { old, mid, new: now } = festieMarkFills(palette);
    expect(contrast(old, mid)).toBeGreaterThanOrEqual(1.8);
    expect(contrast(mid, now)).toBeGreaterThanOrEqual(1.8);
  });

  it('the middle step is an alias of a text token', () => {
    expect(colors.brand.trailMid).toBe(colors.text.secondary);
    expect(colorsDaylight.brand.trailMid).toBe(colorsDaylight.text.muted);
  });

  it('the Daylight ground is #f4f4f7', () => {
    expect(colorsDaylight.bg.primary).toBe('#f4f4f7');
  });
});

describe('festieMarkParts', () => {
  it.each([
    ['Stage', colors],
    ['Daylight', colorsDaylight],
  ])('%s fills equal the token values', (_name, palette) => {
    const fills = festieMarkFills(palette);
    expect(festieMarkParts(palette, 64)).toEqual([
      { fill: fills.old, d: FESTIE_MARK_PATHS.old },
      { fill: fills.mid, d: FESTIE_MARK_PATHS.mid },
      { fill: fills.new, d: FESTIE_MARK_PATHS.new },
      { fill: fills.head, d: FESTIE_MARK_PATHS.head },
    ]);
  });

  it('uses the small master under 32 px and the main mark from 32 px', () => {
    expect(festieMarkParts(colors, 31).map((p) => p.d)).toEqual(Object.values(FESTIE_MARK_SMALL_PATHS));
    expect(festieMarkParts(colors, 32).map((p) => p.d)).toEqual(Object.values(FESTIE_MARK_PATHS));
  });
});
