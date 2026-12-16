import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import { AMENITY_MIN_ZOOM } from '@festie/shared/utils';
import { buildMapHtml } from './mapDocument';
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
  ['no offline basemap (online OSM raster)', buildMapHtml(CENTER, RASTER_STYLE, null, false, null)],
  ['remote PMTiles basemap', buildMapHtml(CENTER, RASTER_STYLE, 'festie.us', false, null)],
  ['local cached PMTiles archive', buildMapHtml(CENTER, RASTER_STYLE, null, true, null)],
  ['site-plan overlay', buildMapHtml(CENTER, RASTER_STYLE, null, false, 'cdn.example.org')],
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
    const raster = buildMapHtml(CENTER, RASTER_STYLE, null, false, null);
    const remote = buildMapHtml(CENTER, RASTER_STYLE, 'festie.us', false, null);
    const local = buildMapHtml(CENTER, RASTER_STYLE, null, true, null);
    expect(raster.includes(PMTILES_JS_SRC)).toBe(false);
    expect(remote.includes(`<script>${PMTILES_JS_SRC}</script>`)).toBe(true);
    expect(local.includes(`<script>${PMTILES_JS_SRC}</script>`)).toBe(true);
  });
});

describe('map document theme', () => {
  it('keeps the dark ground for Stage and uses Daylight bg.primary for Daylight', () => {
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'daylight');
    expect(buildMapHtml(CENTER, RASTER_STYLE, null, false, null)).toBe(stage);
    expect(stage).toContain('background: #0a0a0a; }');
    expect(stage).toContain('rgba(10,10,10,0.9)');
    expect(day).toContain(`background: ${colorsDaylight.bg.primary}; }`);
    expect(day).toContain('rgba(244,244,247,0.9)');
    expect(day).not.toContain('rgba(8,8,16,0.82)');
  });

  it('injects the brand colours from the theme tokens as CSS variables, with no off-token hex', () => {
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'daylight');
    expect(stage).toContain(`--festie-aqua: ${colors.accent.aqua};`);
    expect(stage).toContain(`--festie-self: ${colors.map.self};`);
    expect(day).toContain(`--festie-aqua: ${colorsDaylight.accent.aqua};`);
    expect(day).toContain(`--festie-self: ${colorsDaylight.map.self};`);
    for (const html of [stage, day]) {
      expect(html).not.toMatch(/#19e3d3|#2f80ff/i);
    }
  });

  it('uses theme chrome borders for the stage-tag and zone-label fallbacks, not the dark white', () => {
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'daylight');
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage');
    expect(day).not.toMatch(/'rgba\(255,255,255,0\.(18|25)\)'/);
    expect(day).toContain("(p.color || 'rgba(0,0,0,0.14)')");
    expect(day).toContain("shade(z.color) || 'rgba(0,0,0,0.25)'");
    expect(stage).toContain("(p.color || 'rgba(255,255,255,0.14)')");
  });

  it('shades amenity and zone colours and rings markers dark on Daylight only', () => {
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'daylight');
    expect(day).toContain('var DAYLIGHT = true;');
    expect(stage).toContain('var DAYLIGHT = false;');
    expect(day).toContain(`border: 2px solid ${colorsDaylight.text.primary}; box-shadow`);
    expect(stage).toContain(`border: 2px solid ${colors.text.onAccent}; box-shadow`);
  });

  it('paints the stale peer from theme tokens, not fixed hex or a grayscale filter', () => {
    const stage = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage');
    const day = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'daylight');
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
});

describe('map document place taps and camera padding', () => {
  const html = VARIANTS[0]![1];
  const body = (name: string) => {
    const start = html.indexOf(`function ${name}(`);
    return html.slice(start, html.indexOf('\n    function ', start + 1));
  };

  it('posts place-select and pads every fit with FIT_PADDING', () => {
    expect(html).toContain('place-select');
    expect(html).toContain('var FIT_PADDING =');
    expect(html).not.toContain('padding: 48');
    expect(html).not.toContain('padding: 64');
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

  it('hides amenity markers below the shared zoom threshold and never gates stages', () => {
    expect(html).toContain(`var AMENITY_MIN_ZOOM = ${AMENITY_MIN_ZOOM};`);
    expect(html).toContain('.festie-amenity.festie-amenity-hidden { display: none; }');
    expect(html).toContain("map.on('zoom', function () { applyAmenityZoom(map); });");
    expect(body('renderMapData')).toContain('applyAmenityZoom(map);');
    expect(body('applyAmenityZoom')).toContain("classList.contains('festie-amenity')");
  });

  it('posts amenity-zoom to RN only when the hidden state changes', () => {
    const fn = body('applyAmenityZoom');
    expect(fn).toContain('if (hidden !== AMENITY_ZOOM_POSTED)');
    expect(fn).toContain('AMENITY_ZOOM_POSTED = hidden;');
    expect(fn).toContain("post({ type: 'amenity-zoom', hidden: hidden });");
    expect(html).toContain('var AMENITY_ZOOM_POSTED = null;');
  });

  it('keeps amenities visible at every zoom while authoring is armed', () => {
    expect(html).toContain('var AUTHORING_ON = false;');
    expect(body('applyAmenityZoom')).toContain('!AUTHORING_ON && isFinite(zoom) && zoom < AMENITY_MIN_ZOOM');
    const setter = html.slice(html.indexOf('window.__festieSetAuthoring'));
    const setterBody = setter.slice(0, setter.indexOf('map.on('));
    expect(setterBody).toContain("AUTHORING_ON = AUTHORING !== 'off';");
    expect(setterBody).toContain('applyAmenityZoom(map);');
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

    // A cached archive is read over file:, and adds no remote origin.
    const local = cspOf(VARIANTS[2]![1]);
    expect(local['connect-src']).toContain('file:');
    expect(local['img-src']).toContain('file:');
    expect(local['connect-src']).not.toContain('https://festie.us');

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
  const html = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage', { url });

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
    const hostile = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage', {
      url: 'file:///x.pmtiles</script><script>alert(1)</script>',
    });
    expect(hostile).not.toContain('<script>alert(1)');
  });

  it('paints the SOS marker on the deep coral fill with a large glyph', () => {
    const html = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage');
    const rule = html.match(/\.festie-sos \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain(`background: ${colors.accent.coralStrong}`);
    expect(rule).toContain('font: 700 18px');
    expect(html).toMatch(/\.festie-chip \{[^}]*font: 600 12px/);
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
    const base = buildMapHtml(CENTER, RASTER_STYLE, null, false, null);
    expect(base).toContain('font: 700 11px');
    const big = buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage', null, 1.4);
    expect(big).toContain('font: 700 15.4px');
    expect(big).toContain('font-size: 18.2px');
    expect(big).not.toContain('font: 700 11px');
  });

  it('never shrinks below the base size and ignores a non-finite scale', () => {
    const base = buildMapHtml(CENTER, RASTER_STYLE, null, false, null);
    expect(buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage', null, 0.8)).toBe(base);
    expect(buildMapHtml(CENTER, RASTER_STYLE, null, false, null, 'stage', null, Number.NaN)).toBe(base);
  });
});
