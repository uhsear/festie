import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UNUSED_MAP_PARTS, dropUnusedMapRules } from '../mapCss';

const library = readFileSync(resolve(process.cwd(), 'node_modules/maplibre-gl/dist/maplibre-gl.css'), 'utf8');
const kept = dropUnusedMapRules(library);

/** Every match in the app's own source, without tests. */
const inSource = (pattern: RegExp) =>
  readdirSync(resolve(process.cwd(), 'src'), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name))
    .flatMap((name) => readFileSync(resolve(process.cwd(), 'src', name), 'utf8').match(pattern) ?? []);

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
    // The zoom buttons, without the compass, are the only control the map adds itself.
    expect(inSource(/new maplibregl\.\w+Control\([^)]*\)/g)).toEqual(['new maplibregl.NavigationControl({ showCompass: false })']);
    expect(inSource(/cooperativeGestures|maplibreLogo/g)).toEqual([]);
    // Class names in code have no dot in front.
    expect(inSource(new RegExp(UNUSED_MAP_PARTS.source.replace(String.raw`\.`, ''), 'g'))).toEqual([]);
  });
});
