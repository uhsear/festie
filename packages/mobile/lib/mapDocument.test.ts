import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { festieIconParts } from '@festie/shared/brand';
import { colors, colorsDaylight, durationSpatial } from '@festie/shared/tokens';
import { AMENITY_ICON_STROKE, amenityDiscsToKeep, amenityIconPath, basemapPaint, pickMapStyle, shadeForDaylight, type MapPin } from '@festie/shared/utils';
import { MAP_INK } from '@festie/shared/utils/mapStyle';
import type { FestivalMapConfig } from '@festie/shared/types';
import { buildMapHtml, buildMapPageHtml, type MapPageDocument } from './mapDocument';
import { MAP_PAGE_HASH, MAP_PAGE_JS_SRC, MAP_PAGE_SOURCES } from '../vendor/mapPage';
import {
  MAPLIBRE_CSS_SRC,
  MAPLIBRE_JS_SRC,
  MAPLIBRE_SHARED_SRC,
  MAPLIBRE_WORKER_SRC,
  PMTILES_JS_SRC,
} from '../vendor/mapRuntime';

// The mobile test harness is node-only and cannot render a WebView, so these
// assert on the exact strings the WebView is handed: the generated document and
// the CSP inside it. That is the level at which "the map no longer fetches
// anything from a CDN" is actually decidable here.

const CENTER = { latitude: 28.5, longitude: -81.4 };
const RASTER_STYLE = { version: 8, sources: {}, layers: [] };
const SAVED = { url: 'file:///cache/festie-basemaps/abc.pmtiles' };

/** Pull the CSP out of the document's <meta http-equiv> and split it by directive. */
function cspOf(html: string): Record<string, string> {
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/);
  if (!m || !m[1]) throw new Error('no CSP meta in document');
  const out: Record<string, string> = {};
  for (const part of m[1].split('; ')) {
    const sp = part.indexOf(' ');
    if (sp === -1) out[part] = '';
    else out[part.slice(0, sp)] = part.slice(sp + 1);
  }
  return out;
}

/** The four shapes buildMapHtml can produce, by basemap/site-plan configuration. */
const VARIANTS: [string, string][] = [
  ['no offline basemap (online OSM raster)', buildMapHtml(CENTER, RASTER_STYLE, null, null)],
  ['remote PMTiles basemap', buildMapHtml(CENTER, RASTER_STYLE, 'festie.us', null)],
  ['saved PMTiles archive', buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage', SAVED)],
  ['site-plan overlay', buildMapHtml(CENTER, RASTER_STYLE, null, 'cdn.example.org')],
];

describe('map document — no CDN runtime', () => {
  for (const [name, html] of VARIANTS) {
    it(`mentions no unpkg URL at all (${name})`, () => {
      expect(html.includes('unpkg')).toBe(false);
    });

    it(`fetches no external subresource to boot the map (${name})`, () => {
      // Every <script>/<link> that could pull code or styles over the network.
      expect(/<script[^>]+src=/i.test(html)).toBe(false);
      expect(/<link\b/i.test(html)).toBe(false);
    });
  }

  it('inlines the vendored MapLibre runtime and stylesheet', () => {
    const [, html] = VARIANTS[0]!;
    // MapLibre 6 is ESM-only, so all three chunks ride along as non-executing
    // text blocks that the bootstrap turns into blob: modules.
    expect(html.includes(`<script id="mlgl-main" type="text/plain">${MAPLIBRE_JS_SRC}</script>`)).toBe(true);
    expect(html.includes(`<script id="mlgl-shared" type="text/plain">${MAPLIBRE_SHARED_SRC}</script>`)).toBe(
      true,
    );
    expect(html.includes(`<script id="mlgl-worker" type="text/plain">${MAPLIBRE_WORKER_SRC}</script>`)).toBe(
      true,
    );
    expect(html.includes(`<style>${MAPLIBRE_CSS_SRC}</style>`)).toBe(true);
  });

  it('inlines the PMTiles UMD only when a vector basemap is configured', () => {
    const raster = buildMapHtml(CENTER, RASTER_STYLE, null, null);
    const remote = buildMapHtml(CENTER, RASTER_STYLE, 'festie.us', null);
    const local = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage', SAVED);
    expect(raster.includes(PMTILES_JS_SRC)).toBe(false);
    expect(remote.includes(`<script>${PMTILES_JS_SRC}</script>`)).toBe(true);
    expect(local.includes(`<script>${PMTILES_JS_SRC}</script>`)).toBe(true);
  });
});

describe('map document theme', () => {
  it('keeps the dark ground for Stage and uses Daylight bg.primary for Daylight', () => {
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'daylight');
    expect(buildMapHtml(CENTER, RASTER_STYLE, null, null)).toBe(stage);
    expect(stage).toContain('background: #0a0a0a; }');
    expect(stage).toContain('rgba(10,10,10,0.9)');
    expect(day).toContain(`background: ${colorsDaylight.bg.primary}; }`);
    expect(day).toContain('rgba(244,244,247,0.9)');
    expect(day).not.toContain('rgba(8,8,16,0.82)');
  });

  it('injects the brand colours from the theme tokens as CSS variables, with no off-token hex', () => {
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'daylight');
    expect(stage).toContain(`--festie-aqua: ${colors.accent.aqua};`);
    expect(stage).toContain(`--festie-self: ${colors.map.self};`);
    expect(day).toContain(`--festie-aqua: ${colorsDaylight.accent.aqua};`);
    expect(day).toContain(`--festie-self: ${colorsDaylight.map.self};`);
    for (const html of [stage, day]) {
      expect(html).not.toMatch(/#19e3d3|#2f80ff/i);
    }
  });

  it('uses theme chrome borders for the stage-tag and zone-label fallbacks, not the dark white', () => {
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'daylight');
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage');
    expect(day).not.toMatch(/'rgba\(255,255,255,0\.(18|25)\)'/);
    expect(day).toContain("(shade(p.color) || 'rgba(0,0,0,0.14)')");
    expect(day).toContain("shade(z.color) || 'rgba(0,0,0,0.25)'");
    expect(stage).toContain("(shade(p.color) || 'rgba(255,255,255,0.14)')");
  });

  it('shades amenity and zone colours and rings markers dark on Daylight only', () => {
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'daylight');
    expect(day).toContain('var DAYLIGHT = true;');
    expect(stage).toContain('var DAYLIGHT = false;');
    expect(day).toContain(`border: 2px solid ${colorsDaylight.text.primary}; box-shadow`);
    expect(stage).toContain(`border: 2px solid ${colors.text.onAccent}; box-shadow`);
  });

  it('paints the stale peer from theme tokens, not fixed hex or a grayscale filter', () => {
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'daylight');
    expect(stage).toContain(`background: ${colors.text.muted}; color: ${colors.bg.primary};`);
    expect(day).toContain(`background: ${colorsDaylight.text.muted}; color: ${colorsDaylight.bg.primary};`);
    expect(stage).not.toContain('grayscale(1)');
  });
});

describe('map document attribution', () => {
  it.each(VARIANTS)('starts the compact credit collapsed behind the (i) button (%s)', (_name, html) => {
    expect(html).toContain('attributionControl: false');
    expect(html).toContain("new maplibregl.AttributionControl({ compact: true }), 'bottom-left'");
    expect(html).toContain("classList.remove('maplibregl-compact-show')");
  });

  // MapLibre paints the box white on the two-class selector, so a bare one-class rule would lose.
  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('themes the credit box and its links (%s)', (theme, c) => {
    const html = buildMapHtml(CENTER, RASTER_STYLE, null, null, theme);
    expect(html).toContain(
      `.maplibregl-ctrl-attrib.maplibregl-compact { background: ${c.bg.primary}; color: ${c.text.primary}; }`,
    );
    expect(html).toContain(`.maplibregl-ctrl-attrib a { color: ${c.text.primary}; }`);
    expect(html.includes('.maplibregl-ctrl-attrib-button { filter: invert(1); }')).toBe(theme !== 'daylight');
    // MapLibre clears the ring a tap leaves on its other buttons, but not on this one.
    expect(html).toContain('.maplibregl-ctrl-attrib-button:focus:not(:focus-visible) { box-shadow: none; }');
  });

  it('names the (i) button in plain words and gives it a 44px target that stays off the credit link', () => {
    const [, html] = VARIANTS[0]!;
    expect(html).toContain("locale: { 'AttributionControl.ToggleAttribution': 'Map credits' },");
    const inset = html.match(/\.maplibregl-ctrl-attrib-button::after \{ content: ''; position: absolute; inset: -(\d+)px -(\d+)px -(\d+)px -(\d+)px; \}/)!;
    const [top, right, bottom, left] = inset.slice(1).map(Number) as [number, number, number, number];
    // The button is 24px, and the open credit's text starts 28px from its left edge.
    expect([left + 24 + right, top + 24 + bottom]).toEqual([44, 44]);
    expect(24 + right).toBeLessThanOrEqual(28);
  });
});

describe('map document live markers', () => {
  const html = VARIANTS[0]![1];
  interface Item {
    id: string;
    kind: 'peer' | 'sos';
    label: string;
    latitude: number;
    longitude: number;
    initial?: string;
    sublabel?: string;
    stale?: boolean;
    age?: string;
    heading?: number;
  }

  class StubElement {
    classes = new Set<string>();
    attrs: Record<string, string> = {};
    style: Record<string, string> = {};
    children: StubElement[] = [];
    textContent = '';
    hidden = false;
    /** Its place on the screen, for the tests that need one. */
    box = { left: 0, right: 0, top: 0, bottom: 0 };
    getBoundingClientRect() {
      return this.box;
    }
    click = () => {};
    classList = {
      add: (c: string) => void this.classes.add(c),
      toggle: (c: string, on: boolean) => void (on ? this.classes.add(c) : this.classes.delete(c)),
    };
    set className(value: string) {
      this.classes = new Set(value.split(' '));
    }
    setAttribute(name: string, value: string) {
      this.attrs[name] = value;
    }
    appendChild(child: StubElement) {
      this.children.push(child);
    }
    addEventListener(_type: 'click', fn: () => void) {
      this.click = fn;
    }
    /** What the marker shows: the text of each child that is not hidden. */
    shown() {
      return this.children.filter((c) => !c.hidden).map((c) => c.textContent);
    }
  }

  /** Runs the document's own renderLive against stub DOM and MapLibre objects. */
  function load() {
    const count = { added: 0, removed: 0, elements: 0, fits: 0, moved: 0, extended: 0 };
    const markers: { el: StubElement; at: number[] }[] = [];
    const posted: unknown[] = [];
    class Marker {
      el: StubElement;
      at: number[] = [];
      constructor(options: { element: StubElement }) {
        this.el = options.element;
        this.el.classList.add('maplibregl-marker');
      }
      setLngLat(at: number[]) {
        count.moved++;
        this.at = at;
        return this;
      }
      addTo() {
        count.added++;
        markers.push(this);
        return this;
      }
      remove() {
        count.removed++;
        markers.splice(markers.indexOf(this), 1);
      }
    }
    class LngLatBounds {
      extend() {
        count.extended++;
      }
    }
    const createElement = () => {
      count.elements++;
      return new StubElement();
    };
    const start = html.indexOf('var LIVE_MARKERS');
    const code = html.slice(start, html.indexOf('// Static festival map data', start));
    const renderLive = new Function(
      'document',
      'maplibregl',
      'post',
      'fitTo',
      `var HAD_PINS = false, FRAMED_LIVE = false; ${code}; return renderLive;`,
    )({ createElement }, { Marker, LngLatBounds }, (msg: unknown) => posted.push(msg), () => count.fits++) as (
      map: unknown,
      live: { items: Item[] },
    ) => void;
    return {
      count,
      markers,
      posted,
      push: (items: Item[]) => {
        Object.assign(count, { added: 0, removed: 0, elements: 0, moved: 0, extended: 0 });
        renderLive({}, { items });
      },
    };
  }

  const peer = (n: number, over: Partial<Item> = {}): Item => ({
    id: `peer:${n}`, kind: 'peer', label: `P${n}`, initial: 'P', latitude: 28.5, longitude: -81.3, ...over,
  });
  const sos = (over: Partial<Item> = {}): Item => ({
    id: 'sos:9', kind: 'sos', label: 'Sam - SOS', latitude: 28.6, longitude: -81.4, ...over,
  });
  const zIndex = (cls: string) =>
    Number(html.match(new RegExp(`\\.${cls} \\{[^}]*z-index: (\\d+)`))?.[1] ?? 0);

  it('moves one of ten peers without removing or creating a marker', () => {
    const doc = load();
    const peers = Array.from({ length: 10 }, (_, i) => peer(i));
    doc.push(peers);
    expect(doc.count).toMatchObject({ added: 10, removed: 0 });
    // Each push parses fresh objects, so "unchanged" must mean equal, not identical.
    doc.push([peer(0, { latitude: 28.51 }), ...peers.slice(1).map((p) => ({ ...p }))]);
    // Only the friend who moved is written; the camera still measures all ten.
    expect(doc.count).toMatchObject({ added: 0, removed: 0, elements: 0, moved: 1, extended: 9 });
    expect(doc.markers[0]!.at).toEqual([-81.3, 28.51]);
    // The camera frames the live layer once, never on a later fix.
    expect(doc.count.fits).toBe(1);
  });

  it('removes only the peer that left, and adds it again when it returns', () => {
    const doc = load();
    doc.push([peer(1), peer(2)]);
    doc.push([peer(2)]);
    expect(doc.count).toMatchObject({ added: 0, removed: 1 });
    expect(doc.markers.map((m) => m.el.attrs['aria-label'])).toEqual(['P2']);
    doc.push([peer(1), peer(2)]);
    expect(doc.count).toMatchObject({ added: 1, removed: 0 });
  });

  it('relabels the same element when a peer goes stale and comes back', () => {
    const doc = load();
    doc.push([peer(1, { heading: 90, sublabel: 'live' })]);
    const { el } = doc.markers[0]!;
    expect(el.shown()).toEqual(['P', '▲']);
    expect(el.children[1]!.style.transform).toContain('rotate(90deg)');

    doc.push([peer(1, { stale: true, age: '6m ago', sublabel: 'last seen 6m ago' })]);
    expect(doc.markers[0]!.el).toBe(el);
    expect(el.shown()).toEqual(['P', '6m ago']);
    expect(el.attrs['aria-label']).toBe('P1 - last seen 6m ago');
    expect(el.attrs.title).toBe('P1 - last seen 6m ago');
    // MapLibre positions the marker through its own class, so an update must not drop it.
    expect([...el.classes].sort()).toEqual(['festie-peer', 'festie-peer-stale', 'maplibregl-marker']);

    doc.push([peer(1, { sublabel: 'live' })]);
    expect(el.shown()).toEqual(['P']);
    expect([...el.classes].sort()).toEqual(['festie-peer', 'maplibregl-marker']);
  });

  it('starts the way to the latest position when a moved SOS or peer is tapped', () => {
    const doc = load();
    doc.push([peer(1), sos()]);
    const [peerEl, sosEl] = doc.markers.map((m) => m.el);
    // A peer who joins after the SOS is appended behind it; the SOS element stays.
    doc.push([peer(1, { latitude: 28.52 }), peer(2), sos({ latitude: 28.61 })]);
    expect(doc.count).toMatchObject({ added: 1, removed: 0 });
    sosEl!.click();
    peerEl!.click();
    expect(doc.posted).toEqual([
      { type: 'pursue-select', id: 'sos:9', label: 'Sam - SOS', latitude: 28.61, longitude: -81.4 },
      { type: 'pursue-select', id: 'peer:1', label: 'P1', latitude: 28.52, longitude: -81.3 },
    ]);
  });

  it('ranks markers by z-index, so an SOS stays above a peer added after it', () => {
    const ranks = ['festie-amenity', 'festie-stage', 'festie-marker', 'festie-peer', 'festie-self', 'festie-sos'].map(zIndex);
    expect(ranks).toEqual([1, 0, 3, 4, 5, 6]);
  });

  it('keeps stage names over the discs in the organizer editor, which draws every pin', () => {
    const setter = html.slice(html.indexOf('window.__festieSetMapData ='), html.indexOf('window.__festieSetZones ='));
    const toggled: unknown[][] = [];
    const win: Record<string, (markers: unknown[], keepAll?: boolean) => void> = {};
    new Function('window', 'document', 'map', 'renderMapData', 'post', setter)(
      win, { body: { classList: { toggle: (...args: unknown[]) => toggled.push(args) } } }, {}, () => {}, () => {},
    );
    win.__festieSetMapData!([], true);
    win.__festieSetMapData!([]);
    expect(toggled).toEqual([['festie-editor', true], ['festie-editor', false]]);
    expect(zIndex('festie-editor \\.festie-stage')).toBeGreaterThan(zIndex('festie-amenity'));
  });

  describe('place markers', () => {
    interface Place { id: string; label: string; kind: string; latitude: number; longitude: number; color?: string; amenityType?: string; icon?: string }
    interface PlaceMarker { festiePlace: string; getElement: () => StubElement; options: { anchor: string; offset?: number[] } }
    /** The element a screen reader stops on: a stage's name tag, or the whole marker. */
    const buttonOf = (m: PlaceMarker) =>
      [m.getElement(), ...m.getElement().children].filter((el) => el.attrs.role === 'button');

    /** Runs the document's own renderPins and renderMapData against stub DOM and MapLibre objects. */
    function loadPlaces(source = html) {
      const markers: PlaceMarker[] = [];
      const posted: unknown[] = [];
      const view = { pxPerDegree: 1e5 };
      const map = {
        project: ([lng, lat]: [number, number]) => {
          const p = { x: lng * view.pxPerDegree, y: lat * view.pxPerDegree };
          return { ...p, dist: (o: typeof p) => Math.hypot(o.x - p.x, o.y - p.y) };
        },
      };
      class Marker {
        festiePlace = '';
        at: number[] = [];
        constructor(readonly options: { element: StubElement; anchor: string; offset?: number[] }) {}
        getElement() { return this.options.element; }
        getLngLat() { return this.at; }
        setLngLat(at: number[]) { this.at = at; return this; }
        addTo() { markers.push(this); return this; }
        remove() { markers.splice(markers.indexOf(this), 1); }
      }
      class LngLatBounds {
        extend() {}
      }
      const start = source.indexOf('var SELECTED');
      const code = source.slice(start, source.indexOf('// Zone polygons (Phase 4A).', start));
      const win = {} as { __festieSetSelected: (kind: string | null, id: string | null) => void };
      const create = () => new StubElement();
      const api = new Function(
        'window', 'document', 'maplibregl', 'post', 'fitTo',
        `var FRAMED_PINS = false, PLACE_TAPS = true; ${code}; return { renderPins, renderMapData, thinAmenities };`,
      )(win, { createElement: create, createElementNS: create }, { Marker, LngLatBounds }, (msg: unknown) => posted.push(msg), () => {}) as {
        renderPins: (map: unknown, places: Place[]) => void;
        renderMapData: (map: unknown, places: Place[], keepAll?: boolean) => void;
        thinAmenities: () => void;
      };
      const ringed = () =>
        markers.filter((m) => m.getElement().classes.has('festie-selected')).flatMap(buttonOf).map((el) => el.attrs['aria-label']);
      return {
        ...api,
        renderMapData: (_map: unknown, places: Place[], keepAll?: boolean) => api.renderMapData(map, places, keepAll),
        markers,
        posted,
        ringed,
        select: win.__festieSetSelected,
        /** The ids of the discs on screen. */
        shown: () => markers.filter((m) => m.getElement().style.display !== 'none').map((m) => m.festiePlace.split(':')[1]),
        zoomTo: (pxPerDegree: number) => {
          view.pxPerDegree = pxPerDegree;
          api.thinAmenities();
        },
      };
    }

    const place = (kind: string, id: string, over: Partial<Place> = {}): Place => ({
      id, kind, label: id, latitude: 28.5, longitude: -81.4, ...over,
    });

    it('stands a stage on its point and hangs a meeting point below it, so neither covers the other name', () => {
      const doc = loadPlaces();
      doc.renderMapData({}, [place('stage', 'main', { color: '#ff00aa' })]);
      doc.renderPins({}, [place('meeting-point', 'mp1')]);
      const [stage, point] = doc.markers;
      expect(stage!.options.anchor).toBe('bottom');
      expect(stage!.getElement().children.map((c) => [...c.classes][0])).toEqual(['festie-stage-tag', 'festie-stage-stem']);
      expect(stage!.getElement().children[0]!.style.border).toBe('2px solid #ff00aa');
      expect(stage!.getElement().children[1]!.style.background).toBe('#ff00aa');
      expect(point!.options).toMatchObject({ anchor: 'top', offset: [0, 2] });
    });

    it('darkens the stem on Daylight, where it is the only mark of the exact point', () => {
      const doc = loadPlaces(buildMapHtml(CENTER, RASTER_STYLE, null, null, 'daylight'));
      // The app sends the Stage-theme aqua for a stage without a colour.
      doc.renderMapData({}, [place('stage', 'main', { color: colors.accent.aqua }), place('stage', 'side')]);
      const stems = doc.markers.map((m) => m.getElement().children[1]!.style.background);
      expect(stems).toEqual([shadeForDaylight(colors.accent.aqua), 'var(--festie-aqua)']);
    });

    it('shows a meeting-point name as text, never as markup, with the full name for a screen reader', () => {
      const doc = loadPlaces();
      doc.renderPins({}, [place('meeting-point', 'mp1', { label: '<b>Totem</b>' })]);
      const el = doc.markers[0]!.getElement();
      const tag = el.children.find((c) => c.classes.has('festie-marker-tag'))!;
      expect(tag.textContent).toBe('<b>Totem</b>');
      expect(tag.children).toEqual([]);
      expect(el.attrs['aria-label']).toBe('<b>Totem</b>');
      expect(html.slice(html.indexOf('var CENTER ='))).not.toContain('innerHTML');
    });

    it('keeps the ring on the chosen place when both layers are pushed again, and moves or clears it on request', () => {
      const doc = loadPlaces();
      const pushMapData = () => doc.renderMapData({}, [place('stage', 'x'), place('amenity', 'x'), place('amenity', 'y')]);
      const pushPins = () => doc.renderPins({}, [place('meeting-point', 'x')]);
      pushMapData();
      pushPins();
      expect(doc.ringed()).toEqual([]);
      // The same id under another kind is another place.
      for (const [kind, label] of [['stage', 'Stage: x'], ['amenity', 'Amenity: x'], ['meeting-point', 'x']] as const) {
        doc.select(kind, 'x');
        expect(doc.ringed()).toEqual([label]);
        // Each push alone: the app re-sends one layer at a time, so neither may count on the other.
        for (const push of [pushMapData, pushPins]) {
          push();
          expect(doc.ringed()).toEqual([label]);
        }
      }
      doc.select(null, null);
      expect(doc.ringed()).toEqual([]);
    });

    it('rings without a transform and lifts a chosen stage or amenity over its neighbours only', () => {
      expect(zIndex('festie-stage\\.festie-selected')).toBe(2);
      const own = html.slice(html.indexOf(':root {'), html.indexOf('<div id="map">'));
      const rules = own.match(/[^{}]*\.festie-selected[^{}]*\{[^}]*\}/g)!;
      expect(rules).toHaveLength(2);
      expect(rules[0]).toMatch(/\.festie-marker\.festie-selected[\s\S]*box-shadow: 0 0 0 2px var\(--festie-ink\), 0 0 0 5px var\(--festie-aqua\)/);
      expect(rules[1]).not.toContain('.festie-marker');
      expect(rules.join()).not.toMatch(/(transform|scale)\s*:/);
    });

    it('draws first aid larger than the other amenities', () => {
      const doc = loadPlaces();
      doc.renderMapData({}, [place('amenity', 'aid', { amenityType: 'medical' }), place('amenity', 'tap', { amenityType: 'water' })]);
      expect(doc.markers.map((m) => m.getElement().classes.has('festie-medical'))).toEqual([true, false]);
      expect(html).toMatch(/\.festie-amenity \{[^}]*width: 20px; height: 20px/);
      expect(html).toMatch(/\.festie-medical \{ width: 24px; height: 24px/);
    });

    it('draws an amenity as the shared icon of its type, in the ink of the theme', () => {
      const doc = loadPlaces();
      const icon = amenityIconPath('water');
      doc.renderMapData({}, [place('amenity', 'tap', { amenityType: 'water', icon })]);
      const el = doc.markers[0]!.getElement();
      expect(el.textContent).toBe('');
      const svg = el.children[0]!;
      expect(svg.attrs).toMatchObject({ viewBox: '0 0 24 24', width: '14', height: '14', 'aria-hidden': 'true' });
      expect(svg.children[0]!.attrs).toMatchObject({
        d: icon, fill: 'none', stroke: 'currentColor', 'stroke-width': String(AMENITY_ICON_STROKE),
      });
      for (const [theme, c] of [['stage', colors], ['daylight', colorsDaylight]] as const) {
        const rule = buildMapHtml(CENTER, RASTER_STYLE, null, null, theme).match(/\.festie-amenity \{[^}]*\}/)![0];
        expect(rule, theme).toContain(` color: ${c.text.onLightAccent};`);
      }
      // First aid grows with the text size.
      expect(html).toMatch(/\.festie-medical svg \{ width: 1\.25em; height: 1\.25em; \}/);
    });

    it('makes the name tag the stage button, so its frame is the tag and not the clipped text around it', () => {
      const doc = loadPlaces();
      doc.renderMapData({}, [place('stage', 'main', { label: 'Neon Garden' }), place('amenity', 'tap')]);
      const [stage, tap] = doc.markers;
      const el = stage!.getElement();
      expect(el.attrs).toEqual({});
      expect(buttonOf(stage!)).toEqual([el.children[0]]);
      expect(el.children[0]!.attrs).toEqual({ role: 'button', 'aria-label': 'Stage: Neon Garden', title: 'Stage: Neon Garden' });
      expect(buttonOf(tap!)).toEqual([tap!.getElement()]);
      // The whole signpost stays the tap target: a press on the tag bubbles to it.
      (el.click as (e: unknown) => void)({ stopPropagation: () => {} });
      expect(doc.posted).toEqual([{ type: 'place-select', id: 'main', kind: 'stage' }]);
    });

    it('keeps the stage tap area behind the tag, so a finger on the name finds the button', () => {
      const shared = html.indexOf('.festie-stage::after, .festie-amenity::after {');
      const behind = html.indexOf('.festie-stage::after { z-index: -1; }');
      expect(shared).toBeGreaterThan(-1);
      expect(behind).toBeGreaterThan(shared);
      // The marker's own z-index makes it a stacking context, so -1 stays inside the marker.
      expect(html).toMatch(/\.festie-stage \{[^}]*z-index: 0;/);
    });

    describe('a stage name under a disc', () => {
      const box = (left: number, top: number, w: number, h: number) => ({ left, right: left + w, top, bottom: top + h });
      const disc = (left: number, top: number) => box(left, top, 24, 24);
      const NAME = box(100, 200, 90, 20);
      /** One stage per name box and one first aid per disc box; returns the stems' own heights ('' is the plain 14px). */
      function stems(names: ReturnType<typeof box>[], discs: ReturnType<typeof box>[], keepAll = false) {
        const doc = loadPlaces();
        doc.renderMapData({}, [
          ...names.map((_, i) => place('stage', `s${i}`)),
          ...discs.map((_, i) => place('amenity', `a${i}`, { amenityType: 'medical' })),
        ], keepAll);
        const els = doc.markers.map((m) => m.getElement());
        const run = (at: ReturnType<typeof box>[]) => {
          els.forEach((el, i) => ((i < names.length ? el.children[0]! : el).box = at[i]!));
          doc.zoomTo(1e6);
          return els.slice(0, names.length).map((el) => el.children[1]!.style.height ?? '');
        };
        return { heights: run([...names, ...discs]), run, els };
      }

      it('gets a longer stem that ends 2px above the disc, and the plain stem again once the zoom clears it', () => {
        // The name's bottom is at 220 and must rise to 208.
        const { heights, run } = stems([NAME], [disc(110, 210)]);
        expect(heights).toEqual(['26px']);
        expect(run([NAME, disc(300, 210)])).toEqual(['']);
        expect(html).toContain('.festie-stage-stem { width: 2px; height: 14px; }');
      });

      it('takes taps only on its tag while raised, and so does a plain stage whose stem it stands beside', () => {
        // The raised name stands at 188 to 208. The second name ends at 186, so its stem runs past the raised one.
        const names = [NAME, box(150, 166, 90, 20), box(300, 166, 90, 20)];
        const { heights, run, els } = stems(names, [disc(110, 210)]);
        const tagOnly = () => els.slice(0, 3).map((el) => el.classes.has('festie-tag-only'));
        expect(heights).toEqual(['26px', '', '']);
        expect(tagOnly()).toEqual([true, true, false]);
        run([...names, disc(300, 210)]);
        expect(tagOnly()).toEqual([false, false, false]);
        expect(html).toContain('.festie-tag-only { pointer-events: none; }');
        expect(html).toContain('.festie-tag-only .festie-stage-tag { pointer-events: auto; }');
      });

      it('rises over a second disc and over a name that was raised before it', () => {
        // Over the first disc to 208, then over the second to 183.
        expect(stems([NAME], [disc(110, 210), disc(150, 185)]).heights).toEqual(['51px']);
        // The lower name rises to 208 - 20 = 188, so the one above it must end at 186.
        expect(stems([box(100, 180, 90, 20), NAME], [disc(110, 210)]).heights).toEqual(['28px', '26px']);
      });

      it('stays down for a touch that hides no letters, a rise over 64px and one past the top of the map', () => {
        expect(stems([NAME], [disc(110, 214)]).heights).toEqual(['']);
        expect(stems([NAME], [disc(184, 200)]).heights).toEqual(['']);
        expect(stems([NAME], [disc(110, 200), disc(110, 176), disc(110, 152)]).heights).toEqual(['']);
        expect(stems([box(100, 8, 90, 20)], [disc(110, 18)]).heights).toEqual(['']);
        // Large text can start the northernmost name a little above the edge; it must not go further out of sight.
        expect(stems([box(100, -2, 90, 20)], [disc(110, 8)]).heights).toEqual(['']);
      });

      it('changes nothing in the organizer editor, where names rank above the discs', () => {
        expect(stems([NAME], [disc(110, 210)], true).heights).toEqual(['']);
      });
    });

    describe('amenity discs that would sit on each other', () => {
      const wc = (id: string, dLng: number, amenityType = 'toilet') =>
        place('amenity', id, { amenityType, longitude: -81.4 + dLng });
      // 10 px apart at 1e5 px per degree, 100 px apart at 1e6.
      const pair = [wc('a', 0), wc('b', 1e-4)];

      it('shows one of a crowded pair, and both once the map is zoomed in', () => {
        const doc = loadPlaces();
        doc.renderMapData({}, [place('stage', 'main'), place('stage', 'side'), ...pair]);
        expect(doc.shown()).toEqual(['main', 'side', 'a']);
        doc.zoomTo(1e6);
        expect(doc.shown()).toEqual(['main', 'side', 'a', 'b']);
        doc.zoomTo(1e5);
        expect(doc.shown()).toEqual(['main', 'side', 'a']);
        expect(html).toContain("map.on('zoomend', thinAmenities);");
        // A pan gives a name at the top edge the room to rise.
        expect(html).toContain("map.on('moveend', thinAmenities);");
      });

      it('gives the spot to the chosen place and hands it back when the card closes', () => {
        const doc = loadPlaces();
        doc.renderMapData({}, pair);
        doc.select('amenity', 'b');
        expect(doc.shown()).toEqual(['b']);
        doc.select(null, null);
        expect(doc.shown()).toEqual(['a']);
      });

      it('hides nothing in the organizer editor, where every pin must stay reachable', () => {
        const doc = loadPlaces();
        doc.renderMapData({}, pair, true);
        expect(doc.shown()).toEqual(['a', 'b']);
      });

      it('keeps the same discs as the shared rule that web uses', () => {
        const types = ['toilet', 'medical', 'water', 'toilet', 'toilet'] as const;
        const discs = Array.from({ length: 40 }, (_, i) => wc(`d${i}`, ((i * 37) % 101) * 1e-5, types[i % types.length]));
        const doc = loadPlaces();
        doc.renderMapData({}, discs);
        for (const pxPerDegree of [1e5, 3e5, 1e6, 1e7]) {
          for (const selected of [null, 'd3', 'd38']) {
            doc.select(selected && 'amenity', selected);
            doc.zoomTo(pxPerDegree);
            const keep = amenityDiscsToKeep(
              discs as (Place & Pick<MapPin, 'amenityType'>)[],
              selected,
              (a, b) => Math.abs(a.longitude - b.longitude) * pxPerDegree,
            );
            expect(doc.shown()).toEqual(discs.filter((_, i) => keep[i]).map((d) => d.id));
          }
        }
      });
    });
  });
});

describe('map document meeting point', () => {
  it.each([
    ['stage', colors, colors.text.onLightAccent],
    ['daylight', colorsDaylight, colorsDaylight.text.onAccent],
  ] as const)('is an aqua square with a readable flag and no coral (%s)', (theme, c, ink) => {
    const html = buildMapHtml(CENTER, RASTER_STYLE, null, null, theme);
    const rule = html.match(/\.festie-marker \{[^}]*\}/)![0];
    expect(html).toContain(`--festie-aqua: ${c.accent.aqua};`);
    expect(rule).toContain(`background: var(--festie-aqua); color: ${ink};`);
    expect(rule).toContain('border-radius: 8px');
    expect(html).not.toContain('--festie-coral');
  });

  it('draws the shared meeting flag on the marker, not the old pennant', () => {
    const html = VARIANTS[0]![1];
    const parts = festieIconParts('meet', true);
    expect(parts.length).toBeGreaterThan(0);
    for (const { d } of parts) expect(html).toContain(d);
    expect(html).not.toContain('M6 21V4h13l-4 4.5 4 4.5H6');
  });
});

describe('map document messages', () => {
  it('posts only the message types that OfflineMap reads', () => {
    const html = VARIANTS[0]![1];
    const bootstrap = html.slice(html.indexOf('var CENTER ='));
    const types = new Set([...bootstrap.matchAll(/post\(\{ type: '([^']+)'/g)].map((m) => m[1]!));
    const reader = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', 'components', 'OfflineMap.tsx'),
      'utf8',
    );
    expect(types.size).toBeGreaterThan(0);
    expect([...types].filter((type) => !reader.includes(`msg.type === '${type}'`))).toEqual([]);
  });
});

describe('map document place taps and camera padding', () => {
  const html = VARIANTS[0]![1];
  const body = (name: string) => {
    const start = html.indexOf(`function ${name}(`);
    return html.slice(start, html.indexOf('\n    function ', start + 1));
  };

  it('posts place-select and frames every fit through fitTo', () => {
    expect(html).toContain('place-select');
    const own = html.slice(html.indexOf('var CENTER ='));
    expect(own.match(/(?<!function )fitTo\(map, /g)).toHaveLength(3);
    expect(own.match(/\.fitBounds\(/g)).toHaveLength(1);
    expect(body('fitTo')).toContain('map.fitBounds(bounds, { padding: padding,');
  });

  interface Padding { top: number; bottom: number; left: number; right: number }
  /**
   * Runs the document's fitTo on a stub map: a site of w x h units, zoomed to fill what the padding leaves.
   * `tags` gives each stage name's left and right edge after a fit with that padding.
   */
  function fitRun(
    site: { w: number; h: number },
    inset: [number, number, number],
    { screen = { w: 390, h: 600 }, tags = () => [], duration = 0, minZoom = -2 }: {
      screen?: { w: number; h: number }; tags?: (p: Padding) => [number, number][]; duration?: number; minZoom?: number;
    } = {},
  ) {
    const start = html.indexOf('var INSET =');
    const code = html.slice(start, html.indexOf("// The festival's own view.", start));
    const used: Padding[] = [];
    let floor = minZoom;
    const map = {
      cameraForBounds: (_b: unknown, o: { padding: Padding }) => {
        const [w, h] = [screen.w - o.padding.left - o.padding.right, screen.h - o.padding.top - o.padding.bottom];
        return w > 0 && h > 0 ? { zoom: Math.log2(Math.min(w / site.w, h / site.h)) } : undefined;
      },
      fitBounds: (_b: unknown, o: { padding: Padding }) => used.push(o.padding),
      getMinZoom: () => floor,
      setMinZoom: (zoom: number) => (floor = zoom),
      getContainer: () => ({ clientWidth: screen.w }),
    };
    const doc = {
      querySelectorAll: () =>
        tags(used.at(-1)!).map(([left, right]) => ({ getBoundingClientRect: () => ({ left, right }) })),
    };
    const [bottom, stackHeight, stackWidth] = inset;
    new Function('map', 'document', `${code}; INSET = { bottom: ${bottom}, stackHeight: ${stackHeight}, stackWidth: ${stackWidth} }; fitTo(map, null, 17, ${duration});`)(map, doc);
    return { used, floor };
  }
  const fit = (site: { w: number; h: number }, inset: [number, number, number], screen = { w: 390, h: 600 }) =>
    fitRun(site, inset, { screen }).used.at(-1)!;

  it('opens a wide site above the button column and a tall one beside it, both clear of the tab bar', () => {
    const crew: [number, number, number] = [83, 287, 80];
    expect(fit({ w: 300, h: 150 }, crew)).toEqual({ top: 40, left: 16, right: 16, bottom: 299 });
    expect(fit({ w: 150, h: 400 }, crew)).toEqual({ top: 40, left: 16, right: 88, bottom: 99 });
    // No room above the column on a short screen: that view gives nothing, so the other one is used.
    expect(fit({ w: 300, h: 150 }, crew, { w: 320, h: 330 })).toEqual({ top: 40, left: 16, right: 88, bottom: 99 });
    expect(fit({ w: 300, h: 150 }, crew, { w: 320, h: 100 })).toEqual({ top: 40, left: 16, right: 88, bottom: 99 });
  });

  it('keeps an even 16 around the site in the organizer editor, where nothing covers the map', () => {
    expect(fit({ w: 300, h: 150 }, [0, 0, 0])).toEqual({ top: 40, left: 16, right: 16, bottom: 16 });
  });

  describe('a stage name over the side edge', () => {
    const editor: [number, number, number] = [0, 0, 0];
    const wide = { w: 300, h: 150 };
    const lefts = (run: { used: Padding[] }) => run.used.map((p) => [p.left, p.right]);

    it('moves the site in by what is cut off, on that side only', () => {
      // The name starts 9px off screen and moves in with the padding.
      expect(lefts(fitRun(wide, editor, { tags: (p) => [[p.left - 25, p.left + 75]] }))).toEqual([[16, 16], [33, 16]]);
      expect(lefts(fitRun(wide, editor, { tags: (p) => [[320 - p.right, 412 - p.right]] }))).toEqual([[16, 16], [16, 30]]);
      // Beside the button column the right padding is wider to begin with.
      expect(lefts(fitRun({ w: 150, h: 400 }, [83, 287, 80], { tags: () => [[-5, 90]] }))).toEqual([[16, 88], [29, 88]]);
    });

    it('fits once when every name is whole, and never more than twice', () => {
      expect(fitRun(wide, editor, { tags: () => [[0, 390]] }).used).toHaveLength(1);
      expect(fitRun(wide, editor, { tags: () => [[-5, 90]] }).used).toHaveLength(2);
    });

    it('leaves a stage outside the bounds off screen, and never measures a moving map', () => {
      expect(fitRun(wide, editor, { tags: () => [[-300, -100], [500, 600]] }).used).toHaveLength(1);
      expect(fitRun(wide, editor, { tags: () => [[-9, 91]], duration: 320 }).used).toHaveLength(1);
    });
  });

  it('lowers the zoom limit for a crew spread wider than the grounds, and only then', () => {
    // 358px of map is left between the side paddings, so this spread needs zoom -1.
    expect(fitRun({ w: 716, h: 100 }, [0, 0, 0], { minZoom: 1 }).floor).toBe(-1);
    expect(fitRun({ w: 100, h: 100 }, [0, 0, 0], { minZoom: 1 }).floor).toBe(1);
  });

  it('stops zooming out one step past the festival view, but only for bounds the organizer set', () => {
    const start = html.indexOf('window.__festieFitBounds =');
    const code = html.slice(start, html.indexOf('} catch (err) {\n        post({ type: \'error\', reason: \'init-throw\'', start));
    const floors: unknown[] = [];
    const win: Record<string, (...args: (number | boolean)[]) => void> = {};
    new Function('window', 'map', 'post', `var HOME; function fitTo() {} function checkAway() {} ${code}`)(
      win,
      { getCenter: () => [0, 0], getZoom: () => 15.5, setMinZoom: (zoom: unknown) => floors.push(zoom) },
      (msg: unknown) => { throw new Error(JSON.stringify(msg)); },
    );
    win.__festieFitBounds!(-81.41, 28.53, -81.39, 28.55, true);
    // Bounds that only frame the pins clear the limit of the festival before.
    win.__festieFitBounds!(-81.41, 28.53, -81.39, 28.55, false);
    expect(floors).toEqual([14.5, null]);
  });

  describe('a drag off the saved basemap', () => {
    const load = (editor = false) => {
      const start = html.indexOf('function keepDragOnBasemap(');
      const code = html.slice(start, html.indexOf('// Place-marker taps', start));
      const on: Record<string, (e: { originalEvent?: object }) => void> = {};
      const eased: [number, number][] = [];
      let center = { lng: 0.5, lat: 0.5 };
      const map = {
        on: (type: string, fn: (e: object) => void) => (on[type] = fn),
        getCenter: () => center,
        easeTo: (o: { center: [number, number] }) => eased.push(o.center),
      };
      new Function('map', 'KEEP_ALL_DISCS', `${code}; keepDragOnBasemap(map, [0, 0, 1, 1]);`)(map, editor);
      const end = (lng: number, lat: number, e: object) => {
        center = { lng, lat };
        on.moveend!(e);
        return eased.splice(0);
      };
      return {
        drag: (lng: number, lat: number) => end(lng, lat, { originalEvent: {} }),
        fly: (lng: number, lat: number) => end(lng, lat, {}),
        pulledTo: (lng: number, lat: number) => end(lng, lat, { pullBack: true }),
      };
    };

    it('goes back to the nearest edge, also when the next drag cuts that short', () => {
      const { drag, pulledTo } = load();
      expect(drag(0.9, 0.9)).toEqual([]);
      expect(drag(1.4, 0.3)).toEqual([[1, 0.3]]);
      pulledTo(1, 0.3);
      expect(drag(-2, 3)).toEqual([[0, 1]]);
      pulledTo(-1, 2);
      expect(drag(-1.5, 2)).toEqual([[0, 1]]);
    });

    it('never pulls back a flight to an SOS, or a drag that starts out there', () => {
      const { drag, fly } = load();
      expect(fly(5, 5)).toEqual([]);
      expect(drag(6, 6)).toEqual([]);
      // Back on the basemap, the edge holds again.
      expect(drag(0.5, 0.5)).toEqual([]);
      expect(drag(6, 6)).toEqual([[1, 1]]);
      expect(html.slice(html.indexOf('function init(mod)'))).not.toMatch(/maxBounds/i);
    });

    it('leaves the organizer editor free, where the site may not be on the saved map yet', () => {
      expect(load(true).drag(1.4, 0.3)).toEqual([]);
    });
  });

  it('posts camera-away only when the festival view is left or found again', () => {
    const start = html.indexOf('var HOME =');
    const code = html.slice(start, html.indexOf('// Place-marker taps', start));
    const posted: unknown[] = [];
    const view = { zoom: 15, inside: true };
    const map = { getZoom: () => view.zoom, getBounds: () => ({ contains: () => view.inside }) };
    const check = new Function('post', 'HAS_CENTER', 'CENTER', `${code}; return checkAway;`)(
      (msg: unknown) => posted.push(msg), true, { longitude: -81.4, latitude: 28.5 },
    ) as (m: unknown) => void;
    const move = (zoom: number, inside = true) => {
      Object.assign(view, { zoom, inside });
      check(map);
      return posted.splice(0);
    };
    expect(move(16)).toEqual([]);
    expect(move(16.1)).toEqual([{ type: 'camera-away', away: true }]);
    expect(move(18)).toEqual([]);
    expect(move(15)).toEqual([{ type: 'camera-away', away: false }]);
    expect(move(15, false)).toEqual([{ type: 'camera-away', away: true }]);
    // A new festival fit is the new home, so its own moveend is not measured against the old one.
    const fitter = html.slice(html.indexOf('window.__festieFitBounds ='));
    expect(fitter.slice(0, 700)).toMatch(/HOME = null;[^\n]*\n\s*fitTo\([^\n]*\n\s*HOME = \{ center: map\.getCenter\(\), zoom: map\.getZoom\(\) \};\n\s*checkAway\(map\);/);
  });

  it('moves an opened place only when its card or the tab bar covers it, and always when a zoom is asked for', () => {
    const start = html.indexOf('window.__festieReveal =');
    const code = html.slice(start, html.indexOf('// Sent before the first fit', start));
    const moves: { zoom: number; offset: number[]; duration: number }[] = [];
    let y = 0;
    const map = {
      getContainer: () => ({ clientHeight: 600 }),
      project: () => ({ y }),
      getZoom: () => 15,
      easeTo: (o: { zoom: number; offset: number[]; duration: number }) => moves.push(o),
    };
    const win: Record<string, (...args: (number | null)[]) => void> = {};
    new Function('window', 'map', 'INSET', 'post', code)(win, map, { bottom: 80 }, (msg: unknown) => {
      throw new Error(JSON.stringify(msg));
    });
    const reveal = (at: number, zoom: number | null = null, ...below: number[]) => {
      y = at;
      win.__festieReveal!(-81.4, 28.5, 200, zoom, ...below);
      return moves.splice(0);
    };
    // The clear area runs from 224 to 496, so its middle is 60 below the middle of the map.
    expect(reveal(224)).toEqual([]);
    expect(reveal(496)).toEqual([]);
    expect(reveal(223)).toMatchObject([{ center: [-81.4, 28.5], zoom: 15, offset: [0, 60] }]);
    expect(reveal(497)).toHaveLength(1);
    expect(reveal(300, 17)).toMatchObject([{ zoom: 17, offset: [0, 60], duration: durationSpatial.slow }]);
    // A card's own nudge settles with the card; the long move to a stage keeps the long duration.
    expect(reveal(223)).toMatchObject([{ duration: durationSpatial.med }]);
    // A marker that hangs 40 below its point ends the clear area 40 higher, at 456.
    expect(reveal(456, null, 40)).toEqual([]);
    expect(reveal(457, null, 40)).toMatchObject([{ zoom: 15, offset: [0, 40] }]);
    // padding would stay on the map and shift every later move.
    expect(code).not.toContain('padding:');
  });

  it('lifts the credit over the tab bar and shows zoom buttons only on request, in the theme colours', () => {
    // The right edge stops 8 px before the button column, so the open credit wraps instead of running under SOS.
    expect(html).toContain('.maplibregl-ctrl-bottom-left { left: 16px; right: calc(var(--festie-stack-width, 0px) + 8px); bottom: calc(var(--festie-bottom-inset, 0px) + 8px); }');
    // On two lines the (i) button stays where the finger was.
    expect(html).toContain('.maplibregl-ctrl-bottom-left .maplibregl-ctrl-attrib-button { top: auto; bottom: 0; }');
    expect(html).toContain("setProperty('--festie-bottom-inset', bottom + 'px')");
    expect(html).toContain("setProperty('--festie-stack-width', stackWidth + 'px')");
    expect(html).toContain('.maplibregl-ctrl-group { display: none; }');
    expect(html).toContain('.festie-zoom-buttons .maplibregl-ctrl-group { display: block; }');
    expect(html).toContain(`.maplibregl-ctrl-group:not(:empty) { background: ${colors.bg.elevated};`);
    expect(html).toContain('@media (forced-colors: none) { .maplibregl-ctrl-group .maplibregl-ctrl-icon { filter: invert(1); } }');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'daylight');
    expect(day).not.toContain('.maplibregl-ctrl-icon { filter: invert(1); }');
  });

  it('fades the map under the tab bar only when something covers it, below people, SOS and the credit', () => {
    const fade = html.match(/\.festie-fade #map::after \{[^}]*\}/)![0];
    expect(fade).toContain('z-index: 1; pointer-events: none;');
    expect(fade).toContain('height: calc(var(--festie-bottom-inset, 0px) + 32px);');
    const start = html.indexOf('window.__festieSetInset =');
    const code = html.slice(start, html.indexOf('window.__festieSetZoomButtons', start));
    const toggled: unknown[][] = [];
    const doc = {
      documentElement: { style: { setProperty: () => {} } },
      body: { classList: { toggle: (...args: unknown[]) => toggled.push(args) } },
    };
    const win: Record<string, (...args: number[]) => void> = {};
    new Function('window', 'document', `var INSET; ${code}`)(win, doc);
    win.__festieSetInset!(83, 287, 80);
    win.__festieSetInset!(0, 0, 0);
    expect(toggled).toEqual([['festie-fade', true], ['festie-fade', false]]);
  });

  it.each([
    ['stage', { 'raster-brightness-max': 0.7, 'raster-saturation': -0.25 }],
    ['daylight', {}],
  ] as const)('dims the site plan on the dark theme only, at the opacity the organizer chose (%s)', (theme, dimming) => {
    const doc = buildMapHtml(CENTER, RASTER_STYLE, null, null, theme);
    const slice = (from: string, to: string) => doc.slice(doc.indexOf(from), doc.indexOf(to, doc.indexOf(from)));
    const code = slice('var DAYLIGHT = ', 'function shade(') + slice('function renderSiteplan(', 'function init(mod)');
    const layers: { paint: unknown }[] = [];
    const map = { getSource: () => null, getLayer: () => null, addSource: () => {}, addLayer: (l: { paint: unknown }) => layers.push(l) };
    new Function('map', `${code}; renderSiteplan(map, { url: 'u', coordinates: [], opacity: 0.9 });`)(map);
    expect(layers.map((l) => l.paint)).toEqual([{ 'raster-opacity': 0.9, 'raster-fade-duration': 0, ...dimming }]);
  });

  it('lightens the online dark basemap as its style loads, and skips a layer the style no longer has', () => {
    const paint = (style: object | string, theme: 'stage' | 'daylight') => {
      const doc = buildMapHtml(CENTER, style, null, null, theme);
      const slice = (from: string, to: string) => doc.slice(doc.indexOf(from), doc.indexOf(to, doc.indexOf(from)));
      const set: unknown[][] = [];
      const map = {
        on: (_event: string, run: () => void) => run(),
        getLayer: (id: string) => (id === 'highway_path' ? undefined : { id }),
        setPaintProperty: (...args: unknown[]) => set.push(args),
      };
      new Function('map', slice('var BASEMAP_PAINT = ', '\n') + slice("map.on('style.load'", "map.on('load'"))(map);
      return set;
    };
    const online = pickMapStyle(null, 'stage');
    expect(paint(online, 'stage')).toEqual(basemapPaint(online, 'stage').filter(([id]) => id !== 'highway_path'));
    expect(paint(online, 'stage')).toContainEqual(['highway_minor', 'line-color', '#4a4a5e']);
    expect(paint(pickMapStyle(null, 'daylight'), 'daylight')).toEqual([]);
    expect(paint(RASTER_STYLE, 'stage')).toEqual([]);
  });

  it('stops the crew map at zoom 19 and lets an armed organizer target go to 22', () => {
    expect(html).toContain('maxZoom: CREW_MAX_ZOOM,');
    const start = html.indexOf('var AUTHORING = ');
    const code = html.slice(start, html.indexOf("map.on('click'", start));
    const zooms: number[] = [];
    let zoom = 15;
    const win: Record<string, (mode: string) => void> = {};
    new Function('window', 'map', 'CREW_MAX_ZOOM', `var PLACE_TAPS, PLACEMENT = false; ${code}`)(
      win, { setMaxZoom: (z: number) => zooms.push(z), getZoom: () => zoom }, 19,
    );
    win.__festieSetAuthoring!('off');
    win.__festieSetAuthoring!('stage');
    zoom = 21;
    win.__festieSetAuthoring!('off');
    expect(zooms).toEqual([19, 22, 21]);
  });

  // The RN place card replaces the popup. A place tap stops propagation only while
  // PLACE_TAPS is on, so placement and authoring still reach map.on('click') on a pin.
  it('posts place-select from place markers behind PLACE_TAPS, with no popup', () => {
    expect(body('renderPins')).toContain("kind: 'meeting-point'");
    for (const name of ['renderPins', 'renderMapData']) {
      expect(body(name)).toContain('place-select');
      expect(body(name)).toContain('if (!PLACE_TAPS) return;');
      expect(body(name)).toContain('stopPropagation');
      expect(body(name)).not.toContain('setPopup');
    }
  });

  it('draws every marker RN sends at every zoom: RN alone picks which amenities to send', () => {
    expect(body('renderMapData')).not.toMatch(/zoom|hidden|display/i);
    const own = html.slice(html.indexOf(':root {'), html.indexOf('<div id="map">'));
    expect(own).toContain('.festie-amenity {');
    expect(own).not.toMatch(/\.festie-(amenity|stage)[^{]*\{[^}]*display: none/);
    expect(html.slice(html.indexOf('function init(mod)'))).not.toMatch(/map\.on\('zoom'/);
  });

  it('keeps pursue-select on live markers and opens no popup', () => {
    expect(body('renderLive')).toContain("type: 'pursue-select'");
    expect(body('renderLive')).not.toContain('setPopup');
    expect(html).not.toContain('maplibregl.Popup');
  });

  it('keeps PLACE_TAPS in step with placement and authoring', () => {
    expect(html).toContain('var PLACE_TAPS = true;');
    const setter = (name: string) => {
      const start = html.indexOf(`window.${name} = function`);
      return html.slice(start, html.indexOf('\n        };', start));
    };
    expect(setter('__festieSetPlacement')).toContain("PLACE_TAPS = !PLACEMENT && AUTHORING === 'off';");
    expect(setter('__festieSetAuthoring')).toContain("PLACE_TAPS = !PLACEMENT && AUTHORING === 'off';");
    const click = html.slice(html.indexOf("map.on('click'"), html.indexOf('window.__festieFlyTo'));
    expect(click).toContain("PLACE_TAPS = !PLACEMENT && AUTHORING === 'off';");
  });
});

describe('map document CSP', () => {
  for (const [name, html] of VARIANTS) {
    it(`allows no unpkg.com origin in any directive (${name})`, () => {
      for (const value of Object.values(cspOf(html))) expect(value).not.toContain('unpkg');
    });

    it(`grants script-src and style-src no remote origin (${name})`, () => {
      const csp = cspOf(html);
      // 'unsafe-inline' covers the vendored blobs; blob: is MapLibre's workers.
      expect(csp['script-src']).toBe("'unsafe-inline' blob:");
      expect(csp['style-src']).toBe("'unsafe-inline'");
      expect(csp['default-src']).toBe("'none'");
    });

    it(`permits no file: scheme in any directive (${name})`, () => {
      for (const value of Object.values(cspOf(html))) expect(value).not.toContain('file:');
    });
  }

  it('still permits exactly what TILES need', () => {
    const raster = cspOf(VARIANTS[0]![1]);
    // The online OpenFreeMap basemap is still a network dependency.
    expect(raster['img-src']).toContain('https://tiles.openfreemap.org');
    expect(raster['connect-src']).toContain('https://tiles.openfreemap.org');

    // A festival's own remote PMTiles archive is byte-range fetched.
    const remote = cspOf(VARIANTS[1]![1]);
    expect(remote['connect-src']).toContain('https://festie.us');
    expect(remote['img-src']).toContain('https://festie.us');

    // A saved archive is read over the bridge, so it adds neither file: nor a remote origin.
    expect(cspOf(VARIANTS[2]![1])).toEqual(raster);

    // MapLibre fetch()es the site-plan image, so its origin and the offline
    // data: copy must be on connect-src as well as img-src.
    const siteplan = cspOf(VARIANTS[3]![1]);
    expect(siteplan['img-src']).toContain('https://cdn.example.org');
    expect(siteplan['connect-src']).toContain('https://cdn.example.org');
    expect(siteplan['connect-src']).toContain('data:');
    expect(remote['connect-src']).not.toContain('data:');
  });
});

describe('vendored runtime', () => {
  const dist = (p: string) => join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', p);

  // vendor/mapRuntime.ts is generated by scripts/vendor-map-runtime.mjs. Bumping
  // maplibre-gl or pmtiles without re-running it would ship a stale runtime, so
  // fail here rather than in the field.
  it('matches the installed packages byte for byte', () => {
    const fresh: [string, string, string][] = [
      ['maplibre-gl.mjs', MAPLIBRE_JS_SRC, 'maplibre-gl/dist/maplibre-gl.mjs'],
      ['maplibre-gl-shared.mjs', MAPLIBRE_SHARED_SRC, 'maplibre-gl/dist/maplibre-gl-shared.mjs'],
      ['maplibre-gl-worker.mjs', MAPLIBRE_WORKER_SRC, 'maplibre-gl/dist/maplibre-gl-worker.mjs'],
      ['maplibre-gl.css', MAPLIBRE_CSS_SRC, 'maplibre-gl/dist/maplibre-gl.css'],
      ['pmtiles.js', PMTILES_JS_SRC, 'pmtiles/dist/pmtiles.js'],
    ];
    for (const [name, vendored, rel] of fresh) {
      expect(
        vendored === readFileSync(dist(rel), 'utf8'),
        `vendor/mapRuntime.ts is stale for ${name} — run: node scripts/vendor-map-runtime.mjs`,
      ).toBe(true);
    }
  });

  it('carries no closing script/style tag that would break out of the inline host', () => {
    for (const src of [
      MAPLIBRE_JS_SRC,
      MAPLIBRE_SHARED_SRC,
      MAPLIBRE_WORKER_SRC,
      MAPLIBRE_CSS_SRC,
      PMTILES_JS_SRC,
    ]) {
      expect(/<\/(script|style)/i.test(src)).toBe(false);
    }
  });

  // The worker shim re-serializes these chunks at RUNTIME with JSON.stringify,
  // which leaves U+2028/U+2029 literal. Inside the JS string literal that shim
  // builds, either one is a line terminator and the worker dies on a SyntaxError.
  // The byte-for-byte drift test above cannot catch it: a future dist carrying
  // one would be vendored faithfully and still match node_modules.
  it('carries no U+2028/U+2029 in a blob that is re-serialized at runtime', () => {
    for (const src of [MAPLIBRE_JS_SRC, MAPLIBRE_SHARED_SRC, MAPLIBRE_WORKER_SRC, PMTILES_JS_SRC]) {
      expect(/[\u2028\u2029]/.test(src)).toBe(false);
    }
  });

  // The bootstrap rewrites this specifier to the shared chunk's blob: URL with a
  // single-occurrence String.replace. More than one hit (or none) would leave a
  // module MapLibre cannot resolve, and the map would never boot.
  it('references the shared chunk exactly once per importing bundle', () => {
    for (const src of [MAPLIBRE_JS_SRC, MAPLIBRE_WORKER_SRC]) {
      expect(src.split('./maplibre-gl-shared.mjs').length - 1).toBe(1);
    }
  });
});

describe('map document — saved archive read over the bridge', () => {
  const url = 'file:///cache/festie-basemaps/abc.pmtiles';
  const html = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage', { url });

  it('names the archive and asks React Native for byte ranges instead of embedding it', () => {
    expect(html).not.toContain('id="festie-basemap"');
    expect(html).toContain(`var SAVED_ARCHIVE_URL = "${url}";`);
    expect(html).toContain("type: 'archive-range'");
    expect(html).toContain('window.__festieArchiveChunk = function');
    expect(html).toContain('var USE_PMTILES = true;');
  });

  it('resolves a read when React Native answers it and rejects one it reports as failed', async () => {
    const code = html.slice(html.indexOf('var ARCHIVE_READS'), html.indexOf('function post(msg)'));
    const posted: unknown[] = [];
    const win: Record<string, (id: number, nonce: string, b64: string | null) => void> = {};
    const source = new Function('window', 'post', `${code}; return bridgedArchiveSource('u');`)(
      win,
      (msg: unknown) => posted.push(msg),
    ) as { getBytes: (offset: number, length: number) => Promise<{ data: ArrayBuffer }> };

    const first = source.getBytes(10, 3);
    const { nonce } = posted[0] as { nonce: string };
    expect(nonce).toMatch(/^[0-9a-z]{8,64}$/);
    expect(posted).toEqual([{ type: 'archive-range', id: 1, nonce, offset: 10, length: 3 }]);
    win.__festieArchiveChunk!(1, nonce, 'UE1U');
    expect([...new Uint8Array((await first).data)]).toEqual([80, 77, 84]);

    const second = source.getBytes(0, 1);
    win.__festieArchiveChunk!(2, nonce, null);
    await expect(second).rejects.toThrow('unavailable');
  });

  it('ignores a reply that was asked by an earlier document', async () => {
    const code = html.slice(html.indexOf('var ARCHIVE_READS'), html.indexOf('function post(msg)'));
    const load = () => {
      const posted: { nonce: string }[] = [];
      const win: Record<string, (id: number, nonce: string, b64: string | null) => void> = {};
      const source = new Function('window', 'post', `${code}; return bridgedArchiveSource('u');`)(
        win,
        (msg: { nonce: string }) => posted.push(msg),
      ) as { getBytes: (offset: number, length: number) => Promise<{ data: ArrayBuffer }> };
      return { posted, win, source };
    };
    const oldPage = load();
    const newPage = load();
    expect(newPage.posted).toEqual([]);
    const read = newPage.source.getBytes(5, 3);
    oldPage.source.getBytes(99, 3).catch(() => {});
    // The old page's read had id 1 as well; its reply reaches the new page.
    newPage.win.__festieArchiveChunk!(1, oldPage.posted[0]!.nonce, 'AAAA');
    let settled = false;
    read.then(() => (settled = true), () => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    newPage.win.__festieArchiveChunk!(1, newPage.posted[0]!.nonce, 'UE1U');
    expect([...new Uint8Array((await read).data)]).toEqual([80, 77, 84]);
  });

  it('widens nothing: no file: scheme and no remote origin', () => {
    const csp = cspOf(html);
    for (const value of Object.values(csp)) expect(value).not.toContain('file:');
    expect(csp['connect-src']).not.toContain('https://festie.us');
  });

  it('cannot be broken out of by a hostile archive url', () => {
    const hostile = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage', {
      url: 'file:///x.pmtiles</script><script>alert(1)</script>',
    });
    expect(hostile).not.toContain('<script>alert(1)');
  });

  it('paints the SOS marker on the deep coral fill with a large glyph', () => {
    const html = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage');
    const rule = html.match(/\.festie-sos \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain(`background: ${colors.accent.coralStrong}`);
    expect(rule).toContain('font: 700 18px');
    expect(html).toMatch(/\.festie-chip \{[^}]*font: 600 12px/);
  });

  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('pulses the SOS marker in coral, never in the aqua of a live friend (%s)', (theme, c) => {
    const doc = buildMapHtml(CENTER, RASTER_STYLE, null, null, theme);
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');
    const pulseOf = (cls: string) => {
      const name = doc.match(new RegExp(`\\.${cls} \\{[^}]*animation: (\\w+) `))![1]!;
      return [...doc.matchAll(/@keyframes (\w+) \{(?:[^{}]*\{[^}]*\})*/g)].find((m) => m[1] === name)![0];
    };
    expect(pulseOf('festie-sos').match(/rgba\([\d,]+/g)).toEqual([`rgba(${rgb(c.accent.coral)},0`, `rgba(${rgb(c.accent.coral)},0`]);
    expect(pulseOf('festie-peer')).toContain(`rgba(${rgb(c.accent.aqua)},`);
  });

  it('leaves marker positioning to MapLibre', () => {
    const html = buildMapHtml(CENTER, RASTER_STYLE, null);
    for (const cls of ['festie-marker', 'festie-peer', 'festie-sos', 'festie-stage', 'festie-amenity', 'festie-zone-label', 'festie-draft-dot', 'festie-self']) {
      const rule = html.match(new RegExp(`\\.${cls} \\{([^}]*)\\}`))?.[1] ?? '';
      expect(rule).not.toMatch(/position\s*:/);
    }
  });

  it('gives small markers a 44px tap area and adds zoom buttons', () => {
    const html = buildMapHtml(CENTER, RASTER_STYLE, null);
    for (const cls of ['festie-marker', 'festie-peer', 'festie-sos', 'festie-stage', 'festie-amenity']) {
      expect(html).toContain(`.${cls}::after`);
    }
    expect(html).toMatch(/\.festie-amenity::after \{[^}]*width: 44px; height: 44px/);
    expect(html).toContain('new maplibregl.NavigationControl({ showCompass: false })');
    expect(html).toMatch(/\.maplibregl-ctrl-group button \{ width: 44px; height: 44px; \}/);
  });

  it('exposes the self marker and frames meeting pins only once', () => {
    const html = buildMapHtml(CENTER, RASTER_STYLE, null);
    expect(html).toContain('window.__festieSetSelf');
    expect(html).toContain('!FRAMED_PINS');
    expect(html).toContain('FRAMED_PINS = true;');
  });
});

describe('map document font scale', () => {
  it('keeps the base sizes at scale 1 and multiplies them with the system font scale', () => {
    const base = buildMapHtml(CENTER, RASTER_STYLE, null, null);
    expect(base).toContain('font: 700 11px');
    const big = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage', null, 1.4);
    expect(big).toContain('font: 700 15.4px');
    expect(big).toContain('font-size: 18.2px');
    expect(big).not.toContain('font: 700 11px');
  });

  it('widens stage and zone pills with the text, so larger text does not cut a name', () => {
    const big = buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage', null, 1.4);
    for (const cls of ['festie-stage-tag', 'festie-zone-label']) {
      expect(big).toMatch(new RegExp(`\\.${cls} \\{[^}]*max-width: 196px`));
    }
  });

  it('never shrinks below the base size and ignores a non-finite scale', () => {
    const base = buildMapHtml(CENTER, RASTER_STYLE, null, null);
    expect(buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage', null, 0.8)).toBe(base);
    expect(buildMapHtml(CENTER, RASTER_STYLE, null, null, 'stage', null, Number.NaN)).toBe(base);
  });
});

describe('new map document (buildMapPageHtml)', () => {
  const ARCHIVE: FestivalMapConfig = { version: 1, offlineBasemap: { pmtilesUrl: 'https://festie.us/tiles/a.pmtiles' } };
  const PLAN: FestivalMapConfig = {
    version: 1,
    siteplan: { imageUrl: 'https://cdn.example.org/plan.webp', corners: [[-81.41, 28.54], [-81.39, 28.54], [-81.39, 28.53], [-81.41, 28.53]], opacity: 0.8 },
  };
  const page = (change: Partial<MapPageDocument> = {}) =>
    buildMapPageHtml({ mapConfig: null, savedArchive: null, exact: false, openingTheme: 'stage', ...change });
  const TILES = 'https://tiles.openfreemap.org';

  it.each([
    ['online map', {}, `data: blob: ${TILES}`, TILES],
    ['remote archive', { mapConfig: ARCHIVE }, `data: blob: ${TILES} https://festie.us`, `${TILES} https://festie.us`],
    ['saved archive', { mapConfig: ARCHIVE, savedArchive: SAVED }, `data: blob: ${TILES}`, TILES],
    ['drawn plan', { mapConfig: PLAN }, `data: blob: ${TILES} https://cdn.example.org`, `${TILES} https://cdn.example.org data:`],
  ] as [string, Partial<MapPageDocument>, string, string][])('permits only the hosts that the %s needs', (_name, change, img, connect) => {
    const html = page(change);
    expect(cspOf(html)).toEqual({
      'default-src': "'none'",
      'script-src': "'unsafe-inline' blob:",
      'style-src': "'unsafe-inline'",
      'img-src': img,
      'connect-src': connect,
      'worker-src': 'blob:',
      'font-src': 'data:',
    });
    expect(html).not.toMatch(/<script[^>]+src=|<link\b|unpkg/i);
  });

  it('reads the saved archive over the bridge, and says that its ground is saved', () => {
    const html = page({ mapConfig: ARCHIVE, savedArchive: SAVED });
    expect(html).toContain(`var SAVED_ARCHIVE_URL = "${SAVED.url}";`);
    expect(html).toContain(`"url":"pmtiles://${SAVED.url}"`);
    expect(html).toContain('"saved":true');
    expect(html).toContain(`<script>${PMTILES_JS_SRC}</script>`);
    expect(page()).not.toContain(PMTILES_JS_SRC);
  });

  it('cannot be broken out of by a hostile config', () => {
    const evil = '</script><script>alert(1)</script>';
    const mapConfig: FestivalMapConfig = { version: 1, offlineBasemap: { pmtilesUrl: `https://festie.us/${evil}`, attribution: evil } };
    for (const savedArchive of [null, { url: `file:///x${evil}` }]) {
      expect(page({ mapConfig, savedArchive })).not.toContain('<script>alert(1)');
    }
  });

  it('starts on the ground colour of the theme, so nothing flashes before the first picture', () => {
    expect(page()).toContain(`body { background: ${MAP_INK.stage.ground}; }`);
    expect(page({ openingTheme: 'daylight' })).toContain(`body { background: ${MAP_INK.daylight.ground}; }`);
  });

  it('carries the page that belongs to the sources of today', () => {
    const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const hash = createHash('sha256');
    for (const file of MAP_PAGE_SOURCES) hash.update(readFileSync(join(repo, file), 'utf8').replaceAll('\r\n', '\n'));
    expect(hash.digest('hex'), 'vendor/mapPage.ts is stale: run node packages/mobile/scripts/vendor-map-page.mjs').toBe(MAP_PAGE_HASH);
    expect(MAP_PAGE_SOURCES).toContain('packages/shared/src/map/mapPage.ts');
  });

  it('carries nothing in the page that breaks the inline script or runs text as code', () => {
    expect(MAP_PAGE_JS_SRC).toMatch(/^var FestieMapPage=/);
    expect(MAP_PAGE_JS_SRC).not.toMatch(/\beval\b|new Function|<\/(script|style)|<!--|[\u2028\u2029]/i);
    expect(MAP_PAGE_JS_SRC).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
    expect(page().includes(`<script>${MAP_PAGE_JS_SRC}</script>`)).toBe(true);
  });
});
