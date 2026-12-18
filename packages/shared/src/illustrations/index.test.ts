import { describe, it, expect } from 'vitest';
import { illustrationAccent, illustrationDataUri, illustrationSlot, illustrationSvg, type IllustrationName } from './index';
import * as svgs from './svgs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PEEPS: IllustrationName[] = ['noPicks', 'noCrew', 'emptyList'];
const TRAILS: IllustrationName[] = ['offline', 'loadError', 'notFound'];
const NAMES: IllustrationName[] = [...PEEPS, ...TRAILS];
// The SVG namespace is required for an <img> data URI to render; it is not a fetch.
const withoutNamespace = (s: string) => s.replace(' xmlns="http://www.w3.org/2000/svg"', '');

describe('illustrations', () => {
  it.each(NAMES)('%s is a safe, local, single-ink SVG', (name) => {
    const raw = svgs[name];
    expect(raw.startsWith('<svg')).toBe(true);
    expect(raw).not.toMatch(/<script/i);
    expect(raw).not.toMatch(/\son\w+\s*=/i);
    expect(withoutNamespace(raw)).not.toMatch(/http/i);
    expect(raw).toContain('currentColor');
    expect(raw).toMatch(/viewBox="/);
    expect(raw).not.toMatch(/\s(width|height)=/);
    expect(new TextEncoder().encode(raw).length).toBeLessThan(8192);
  });

  it.each(NAMES)('%s takes the given colour everywhere', (name) => {
    const svg = illustrationSvg(name, '#123456');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).not.toContain('currentColor');
    expect(svg).toContain('#123456');
  });

  it('builds an encoded data URI', () => {
    const uri = illustrationDataUri('noCrew', '#123456');
    expect(uri.startsWith('data:image/svg+xml;utf8,%3Csvg')).toBe(true);
    expect(decodeURIComponent(uri.slice('data:image/svg+xml;utf8,'.length))).toBe(illustrationSvg('noCrew', '#123456'));
  });

  it('has one 160 by 112 slot', () => {
    expect(illustrationSlot).toEqual({ width: 160, height: 112 });
  });

  it('covers every name in the accent map', () => {
    expect(Object.keys(illustrationAccent).sort()).toEqual([...NAMES].sort());
  });

  it('puts the accent part in the art that names an accent, and nowhere else', () => {
    for (const name of NAMES) {
      expect(svgs[name].includes('currentAccent')).toBe(illustrationAccent[name] !== null);
    }
  });

  it('sets the accent part apart from the ink', () => {
    const svg = illustrationSvg('offline', '#111111', '#ffb020');
    expect(svg).toContain('#ffb020');
    expect(svg).not.toContain('currentAccent');
  });

  describe.each(TRAILS)('%s trail art', (name) => {
    const raw = svgs[name];
    const rects = [...raw.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-\d+z/g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      w: Number(m[3]),
      h: Number(m[4]),
    }));

    it('draws plain rects in the 160 by 112 slot', () => {
      expect(raw).toContain(`viewBox="0 0 ${illustrationSlot.width} ${illustrationSlot.height}"`);
      expect(rects.length).toBeGreaterThanOrEqual(6);
      for (const r of rects) {
        expect(r.x + r.w).toBeLessThanOrEqual(illustrationSlot.width);
        expect(r.y + r.h).toBeLessThanOrEqual(illustrationSlot.height);
      }
    });

    it('has no part under 9 units', () => {
      for (const r of rects) expect(Math.min(r.w, r.h)).toBeGreaterThanOrEqual(9);
    });

    it('still reads when the accent is drawn in the ink (grey alone)', () => {
      const grey = illustrationSvg(name, '#999999');
      expect(grey).not.toContain('currentAccent');
      expect(grey).not.toMatch(/#(?!999999)[0-9a-f]{6}/i);
    });
  });

  it('keeps the metadata module free of the svg templates so web can load it on first paint', () => {
    const meta = readFileSync(join(__dirname, 'meta.ts'), 'utf8');
    expect(meta).not.toMatch(/from\s+['"]\.\/svgs['"]/);
    expect(meta).not.toContain('<svg');
  });
});
