import { describe, expect, it } from 'vitest';
import { buildMapHtml } from '../lib/mapDocument';
import { buildSetAuthoringScript, type AuthoringMode } from '../lib/webviewBridge';
import { read } from './read-source';

const src = read('components/OfflineMap.tsx');

function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
  const end = text.indexOf(to, start);
  expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
  return text.slice(start + from.length, end);
}

// The document's own placement and click handlers, run against a stub map.
const documentHandlers = between(
  buildMapHtml({ latitude: 28.5, longitude: -81.4 }, { version: 8, sources: {}, layers: [] }, null, false, null),
  '// contextmenu on a finger long-press across iOS/Android WebViews.',
  '// RN-driven recenter',
);
// The body of OfflineMap's placement effect (plain JavaScript, no types).
const placementEffect = between(
  src.slice(src.indexOf('const prevAuthRef = useRef')),
  'useEffect(() => {',
  '}, [phase, docGen, authoringMode]);',
);

interface Post {
  type: string;
  on?: boolean;
}

function openMap() {
  const prevAuthRef = { current: 'off' };
  let posts: Post[] = [];
  let win: Record<string, unknown> = {};
  let click: (e: unknown) => void = () => {};

  const loadDocument = () => {
    win = {};
    const map = {
      getCanvas: () => ({ style: {} }),
      on: (name: string, fn: typeof click) => {
        if (name === 'click') click = fn;
      },
    };
    new Function(
      'window',
      'map',
      'post',
      'applyAmenityZoom',
      `var PLACE_TAPS = true; var AUTHORING_ON = false; ${documentHandlers}`,
    )(win, map, (m: Post) => posts.push(m), () => {});
  };
  const inject = (script: string) => new Function('window', script)(win);
  const setMode = (mode: AuthoringMode) => {
    inject(buildSetAuthoringScript(mode));
    new Function('phase', 'webRef', 'authoringMode', 'prevAuthRef', placementEffect)(
      'map',
      { current: { injectJavaScript: inject } },
      mode,
      prevAuthRef,
    );
  };
  loadDocument();
  return {
    inject,
    setMode,
    loadDocument,
    /** Taps the map and returns how many coordinates reach React Native. */
    tap: () => {
      posts = [];
      click({ lngLat: { lng: -81.4, lat: 28.5 } });
      return posts.filter((p) => p.type === 'map-longpress').length;
    },
  };
}

describe('map editor placement', () => {
  it.each(['stage', 'amenity'] as const)('arming %s makes the next tap, and only that tap, report a coordinate', (mode) => {
    const map = openMap();
    map.setMode(mode);
    expect(map.tap()).toBe(1);
    expect(map.tap()).toBe(0);
  });

  it.each(['zone', 'siteplan'] as const)('%s keeps placement armed for every tap', (mode) => {
    const map = openMap();
    map.setMode(mode);
    expect([map.tap(), map.tap(), map.tap()]).toEqual([1, 1, 1]);
  });

  it('reports nothing while off, and a cancelled target disarms the document', () => {
    const map = openMap();
    map.setMode('off');
    expect(map.tap()).toBe(0);
    map.setMode('stage');
    map.setMode('off');
    expect(map.tap()).toBe(0);
  });

  it('arms again for the next target, and after the document reloads', () => {
    const map = openMap();
    map.setMode('stage');
    map.tap();
    map.setMode('off');
    map.setMode('amenity');
    map.loadDocument();
    map.setMode('amenity');
    expect(map.tap()).toBe(1);
  });

  it('leaves the crew map alone: a re-run while off does not cancel an armed meeting point', () => {
    const map = openMap();
    map.setMode('off');
    map.inject('window.__festieSetPlacement(true);');
    map.setMode('off');
    expect(map.tap()).toBe(1);
  });

  it('keeps the crew pill and Android Back out of the editor', () => {
    expect(src).toContain("if (authoringMode === 'off') setPlacing(!!msg.on);");
    expect(read('components/admin/festival-map/MapAuthoringPane.tsx')).toContain(
      "onMapPress={authoringMode === 'off' ? undefined : handleMapPress}",
    );
  });
});
