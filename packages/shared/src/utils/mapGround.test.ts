// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, expect, it } from 'vitest';
import { contrastRatioRgb, parseHex } from './contrast';
import { amenityGlyph } from './mapPins';
import { MAP_AID, MAP_INK, OPENFREEMAP_HOST, SITEPLAN_LOOK, groundSource, groundStyle, type GroundStyle, type MapBase } from './mapStyle';

const THEMES = ['stage', 'daylight'] as const;
const BASES: MapBase[] = ['archive', 'online'];
const ratio = (a: string, b: string) => contrastRatioRgb(parseHex(a)!, parseHex(b)!);
const style = (base: MapBase, theme: (typeof THEMES)[number], more = {}) => groundStyle({ base, theme, url: 'https://tiles.test/x', ...more });
const layer = (s: GroundStyle, id: string) => s.layers.find((l) => l.id === id)!;

describe('contrast of the ground, both themes', () => {
  describe.each(THEMES)('%s', (theme) => {
    const c = MAP_INK[theme];

    it('names read on their halo and on everything they can lie on', () => {
      for (const name of [c.name, c.placeName]) {
        for (const under of [c.halo, c.ground, c.green, c.paved, c.building]) expect(ratio(name, under), `${name} on ${under}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(ratio(c.waterName, c.water)).toBeGreaterThanOrEqual(4.5);
    });

    it('a path shows on ground, park and paving', () => {
      for (const under of [c.ground, c.green, c.paved]) expect(ratio(c.path, under), under).toBeGreaterThanOrEqual(3);
    });

    it('a street stands out from the ground, by its fill or by its edge', () => {
      for (const road of [c.main, c.street]) {
        for (const under of [c.ground, c.green, c.paved]) {
          const best = Math.max(ratio(road, under), ratio(c.casing, under));
          expect(best, `${road} on ${under}`).toBeGreaterThanOrEqual(2);
        }
      }
    });

    it('water has a shore, a building a wall, and the saved map an edge', () => {
      expect(ratio(c.shore, c.ground)).toBeGreaterThanOrEqual(3);
      expect(ratio(c.wall, c.ground)).toBeGreaterThanOrEqual(3);
      expect(ratio(c.edge, c.beyond)).toBeGreaterThanOrEqual(3);
    });
  });
});

describe('first aid', () => {
  it('is green with room for a white cross in both themes, and never a red', () => {
    for (const theme of THEMES) {
      const [r, g, b] = parseHex(MAP_AID[theme])!;
      expect(ratio('#ffffff', MAP_AID[theme])).toBeGreaterThanOrEqual(4.5);
      expect(g).toBeGreaterThan(r);
      expect(g).toBeGreaterThan(b);
      expect(amenityGlyph('medical', theme).color).toBe(MAP_AID[theme]);
    }
    expect(MAP_AID).toEqual({ stage: '#0a7d4b', daylight: '#0a6b40' });
  });

  it('no other kind of place has its colour', () => {
    for (const type of ['water', 'toilet', 'food', 'atm', 'entrance', 'exit', 'info', 'charging']) {
      for (const theme of THEMES) expect(amenityGlyph(type, theme).color, type).not.toBe(MAP_AID[theme]);
    }
  });
});

describe('groundStyle', () => {
  it.each(BASES)('%s: draws names with fonts of the device, so they need no signal', (base) => {
    const s = style(base, 'stage');
    expect(s).not.toHaveProperty('glyphs');
    expect(s).not.toHaveProperty('sprite');
    expect(Object.keys(s.sources)).toEqual(['base']);
  });

  it.each(BASES)('%s: letters wait for the first draw, and everything else shows at once', (base) => {
    for (const l of style(base, 'stage').layers) expect(l.layout?.visibility, l.id).toBe(l.type === 'symbol' ? 'none' : undefined);
  });

  it.each(BASES)('%s: a theme changes colours only, at once', (base) => {
    const shape = (s: GroundStyle) => s.layers.map((l) => [l.id, l.type, l.filter, l.minzoom, l.maxzoom, l.layout]);
    expect(shape(style(base, 'daylight'))).toEqual(shape(style(base, 'stage')));
    expect(style(base, 'stage').transition).toEqual({ duration: 0, delay: 0 });
    expect(layer(style(base, 'daylight'), 'background').paint).toEqual({ 'background-color': MAP_INK.daylight.ground });
  });

  it('both sources draw the same ways, and leave out pavements, crossings and tunnels', () => {
    const ways = (base: MapBase) => style(base, 'stage').layers.filter((l) => l.type === 'line').map((l) => l.id);
    expect(ways('online')).toEqual(ways('archive'));
    expect(JSON.stringify(layer(style('archive', 'stage'), 'path').filter)).toMatch(/is_tunnel.*sidewalk.*crossing/);
    expect(JSON.stringify(layer(style('online', 'stage'), 'path').filter)).toMatch(/tunnel.*indoor/);
  });

  it('paths are solid and there from the opening view on', () => {
    const path = layer(style('online', 'stage'), 'path');
    expect(path.minzoom).toBe(13.8);
    expect(path.paint).not.toHaveProperty('line-dasharray');
  });

  it('widths grow with the zoom', () => {
    for (const id of ['motorway', 'main', 'street', 'lane', 'path']) {
      const width = layer(style('online', 'daylight'), id).paint!['line-width'] as unknown[];
      const values = width.slice(3).filter((_, i) => i % 2 === 1) as number[];
      expect(values, id).toEqual([...values].sort((a, b) => a - b));
    }
  });

  it('names grow with the text of the system and take the face of the app', () => {
    const size = (textScale: number) => (layer(style('online', 'stage', { textScale }), 'name-road').layout!['text-size'] as number[])[4];
    expect(size(1)).toBe(12);
    expect(size(1.4)).toBe(16.8);
    expect(layer(style('online', 'stage', { face: 'Space Grotesk' }), 'name-road').layout!['text-font']).toEqual(['Semibold', 'Space Grotesk']);
  });

  it('every layer has its own id', () => {
    for (const base of BASES) {
      const ids = style(base, 'stage').layers.map((l) => l.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe('groundSource', () => {
  it('the saved archive with its credit, else the online tiles', () => {
    const pmtilesUrl = 'https://festie.us/b.pmtiles';
    expect(groundSource({ version: 1, offlineBasemap: { pmtilesUrl } })).toEqual({
      base: 'archive', url: `pmtiles://${pmtilesUrl}`, attribution: '© OpenStreetMap',
    });
    expect(groundSource({ version: 1, offlineBasemap: { pmtilesUrl, attribution: 'City' } }).attribution).toBe('City');
    const online = { base: 'online', url: `https://${OPENFREEMAP_HOST}/planet` };
    expect(groundSource(null)).toEqual(online);
    expect(groundSource({ version: 1, offlineBasemap: { pmtilesUrl: 'http://festie.us/b.pmtiles' } })).toEqual(online);
  });
});

it('a drawn plan stays readable: never fainter than its floor, and as bright as the theme allows', () => {
  for (const theme of THEMES) {
    expect(SITEPLAN_LOOK[theme].minOpacity).toBeGreaterThanOrEqual(0.6);
    expect(SITEPLAN_LOOK[theme].brightnessMax).toBeLessThanOrEqual(1);
  }
  expect(SITEPLAN_LOOK.stage.brightnessMax).toBeLessThan(SITEPLAN_LOOK.daylight.brightnessMax);
});
