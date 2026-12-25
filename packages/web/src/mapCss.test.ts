import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UNUSED_MAP_PARTS, dropUnusedMapRules } from '../mapCss';

const library = readFileSync(resolve(process.cwd(), 'node_modules/maplibre-gl/dist/maplibre-gl.css'), 'utf8');
const kept = dropUnusedMapRules(library);

const sources = readdirSync(resolve(process.cwd(), 'src'), { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
  .map((name) => readFileSync(resolve(process.cwd(), 'src', name), 'utf8'))
  .join('\n');

describe('the map stylesheet', () => {
  it.each([
    '.maplibregl-canvas-container.maplibregl-interactive',
    '.maplibregl-marker',
    '.maplibregl-popup-content',
    '.maplibregl-popup-close-button',
    '.maplibregl-boxzoom',
    '.maplibregl-ctrl-zoom-in',
    '.maplibregl-ctrl-zoom-out',
    '.maplibregl-ctrl-attrib-button',
    '.maplibregl-touch-zoom-rotate',
  ])('keeps every %s rule', (part) => {
    expect(library).toContain(part);
    expect(kept.split(part).length).toBe(library.split(part).length);
  });

  it('drops the pictures of the controls the map does not have', () => {
    expect(kept).not.toMatch(/ctrl-(logo|geolocate|globe|terrain|fullscreen)/);
    expect(kept.split('{').length).toBe(kept.split('}').length);
    expect(kept.length).toBeLessThan(library.length / 4);
  });

  it('keeps a rule that a used part shares with an unused one', () => {
    expect(dropUnusedMapRules('.maplibregl-ctrl-group button.maplibregl-ctrl-compass,.maplibregl-canvas{color:red}')).toContain('red');
  });

  it('has no use for the dropped parts anywhere in the app', () => {
    expect(sources).toContain('new maplibregl.NavigationControl({ showCompass: false })');
    expect(sources.match(/new maplibregl\.\w+Control\(/g)).toEqual(['new maplibregl.NavigationControl(']);
    expect(sources).not.toMatch(/cooperativeGestures|maplibreLogo/);
    expect(sources).not.toMatch(UNUSED_MAP_PARTS);
    expect(sources).not.toMatch(/['"`\s]maplibregl-(?:user-location|ctrl-(?:geolocate|logo|scale))/);
  });
});
