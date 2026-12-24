import { describe, it, expect } from 'vitest';
import { basemapPaint, pickMapStyle, pmtilesVectorStyle, OPENFREEMAP_HOST, isPmtilesInput, setOfflineBasemap } from '../mapStyle';

describe('pickMapStyle', () => {
  it('uses the dark OpenFreeMap style for Stage and when no theme is given', () => {
    expect(pickMapStyle(null)).toBe(`https://${OPENFREEMAP_HOST}/styles/dark`);
    expect(pickMapStyle(undefined, 'stage')).toBe(`https://${OPENFREEMAP_HOST}/styles/dark`);
  });

  it('uses the light OpenFreeMap style for Daylight', () => {
    expect(pickMapStyle({ version: 1 }, 'daylight')).toBe(`https://${OPENFREEMAP_HOST}/styles/positron`);
  });

  it('keeps the festival PMTiles basemap whatever the theme', () => {
    const style = pickMapStyle({ version: 1, offlineBasemap: { pmtilesUrl: 'https://festie.us/b.pmtiles' } }, 'daylight');
    expect(typeof style).toBe('object');
    expect(JSON.stringify(style)).toContain('pmtiles://https://festie.us/b.pmtiles');
  });
});

describe('pmtilesVectorStyle', () => {
  const bg = (s: { layers: Array<Record<string, any>> }) => s.layers[0]!.paint['background-color'];
  it('keeps the dark palette for Stage and by default', () => {
    expect(bg(pmtilesVectorStyle('https://festie.us/b.pmtiles'))).toBe('#0c0c14');
    expect(pmtilesVectorStyle('https://festie.us/b.pmtiles', undefined, 'stage')).toEqual(
      pmtilesVectorStyle('https://festie.us/b.pmtiles'),
    );
  });

  it('uses the light palette for Daylight', () => {
    const style = pmtilesVectorStyle('https://festie.us/b.pmtiles', undefined, 'daylight');
    expect(bg(style)).toBe('#f2f0eb');
    expect(style.layers.find((l) => l.id === 'roads')?.paint).toEqual({ 'line-color': '#c9c5bd', 'line-width': 1.5 });
  });

  it('pickMapStyle passes the theme to the PMTiles style', () => {
    const cfg = { version: 1 as const, offlineBasemap: { pmtilesUrl: 'https://festie.us/b.pmtiles' } };
    expect(bg(pickMapStyle(cfg, 'daylight') as any)).toBe('#f2f0eb');
  });
});

describe('roads on the dark basemap', () => {
  const luminance = (hex: string) =>
    [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return sum + weight * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
  const contrast = (light: string, dark: string) => (luminance(light) + 0.05) / (luminance(dark) + 0.05);

  it('lifts roads to 2:1 and road names to 4.5:1 on the ground OpenFreeMap serves', () => {
    const paint = basemapPaint(pickMapStyle(null, 'stage'), 'stage');
    const value = (id: string, property: string) => String(paint.find(([l, p]) => l === id && p === property)?.[2]);
    for (const id of ['highway_path', 'highway_minor', 'highway_major_inner', 'highway_motorway_inner']) {
      expect(contrast(value(id, 'line-color'), '#0c0c0c'), id).toBeGreaterThan(2);
    }
    for (const id of ['highway_name_other', 'highway_name_motorway']) {
      expect(contrast(value(id, 'text-color'), '#0c0c0c'), id).toBeGreaterThan(4.5);
    }
    // Place names lie on the lighter roads, so the halo behind them must be solid.
    for (const id of ['place_other', 'place_suburb', 'place_village', 'place_town', 'place_city', 'place_city_large']) {
      expect(contrast(value(id, 'text-color'), value(id, 'text-halo-color')), id).toBeGreaterThan(4.5);
      expect(value(id, 'text-halo-blur'), id).toBe('0');
    }
  });

  it('draws the one-way arrows at full strength on the lighter roads', () => {
    const paint = basemapPaint(pickMapStyle(null, 'stage'), 'stage');
    expect(paint).toContainEqual(['road_oneway', 'icon-opacity', 1]);
    expect(paint).toContainEqual(['road_oneway_opposite', 'icon-opacity', 1]);
  });

  it('leaves Daylight and a PMTiles basemap to their own colours', () => {
    const saved = pmtilesVectorStyle('https://festie.us/b.pmtiles');
    expect(basemapPaint(pickMapStyle(null, 'daylight'), 'daylight')).toEqual([]);
    expect(basemapPaint(saved, 'stage')).toEqual([]);
    const color = (id: string, property: string) => (saved.layers.find((l) => l.id === id) as any).paint[property];
    expect(contrast(color('roads', 'line-color'), color('earth', 'fill-color'))).toBeGreaterThan(2);
  });
});

describe('isPmtilesInput', () => {
  it('accepts https URLs and /tiles/ paths only', () => {
    expect(isPmtilesInput('https://festie.us/tiles/a.pmtiles')).toBe(true);
    expect(isPmtilesInput('/tiles/fest-2026.pmtiles')).toBe(true);
    for (const bad of ['', 'http://x/a.pmtiles', '/tiles/../a.pmtiles', '/tiles/A.pmtiles', '/uploads/a.pmtiles', 'javascript:alert(1)', 'https://', 'https:// x', null, 5]) {
      expect(isPmtilesInput(bad)).toBe(false);
    }
  });
});

describe('setOfflineBasemap', () => {
  it('sets the basemap, keeps the rest and does not mutate the input', () => {
    const before = { version: 1 as const, center: [1, 2] as [number, number] };
    const next = setOfflineBasemap(before, '/tiles/a.pmtiles', ' OSM ');
    expect(next).toEqual({ version: 1, center: [1, 2], offlineBasemap: { pmtilesUrl: '/tiles/a.pmtiles', attribution: 'OSM' } });
    expect(before).toEqual({ version: 1, center: [1, 2] });
  });
  it('starts a config from null and drops a blank attribution', () => {
    expect(setOfflineBasemap(null, 'https://x.example/a.pmtiles', '  ')).toEqual({
      version: 1,
      offlineBasemap: { pmtilesUrl: 'https://x.example/a.pmtiles' },
    });
  });
  it('removes the basemap on null and leaves other keys', () => {
    const cfg = { version: 1 as const, offlineBasemap: { pmtilesUrl: 'https://x.example/a.pmtiles' }, center: [1, 2] as [number, number] };
    expect(setOfflineBasemap(cfg, null)).toEqual({ version: 1, center: [1, 2] });
  });
});
