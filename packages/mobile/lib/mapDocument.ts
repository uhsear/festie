// mapDocument — builds the inline HTML document that hosts MapLibre inside the
// OfflineMap WebView. Mobile-LOCAL and framework-free (no React, no
// react-native, no WebView imports) for the same reason webviewBridge.ts is:
// the document and its CSP are the highest-blast-radius strings in the app, so
// they must be unit-testable without mounting a WebView or a native module.
//
// SELF-CONTAINED RUNTIME: MapLibre GL JS, its stylesheet and the PMTiles UMD are
// INLINED from vendor/mapRuntime.ts (copied verbatim out of the installed
// maplibre-gl / pmtiles packages by scripts/vendor-map-runtime.mjs). They used
// to be fetched from unpkg.com at runtime, which meant (a) the map could not
// start without a network round-trip to a third party, and (b) ~1 MB of
// third-party JavaScript was executed, un-integrity-checked, inside a WebView
// that renders live crew coordinates and SOS positions. Inlining removes both.
// The cost is ~1.1 MB of vendored text in the JS bundle; the benefit is that the
// map runtime now needs no network at all and no origin outside the app.
//
// Inlining needs NO CSP widening: script-src and style-src already carry
// 'unsafe-inline' for the document's own bootstrap script, so the vendored
// blobs load under the existing grant while https://unpkg.com is removed from
// every directive.
//
// VERSION NOTE: this document tracks whatever maplibre-gl packages/mobile has
// installed, so THIS package's two maps - this WebView document on native, and
// components/OfflineMap.web.tsx on react-native-web - run ONE MapLibre; the
// separate packages/web SPA pins its own. It is currently 6.6.0, taken to pick
// up the DOM.sanitize fix in 6.4.1 (GHSA-jrc7-96c5-q579, no 5.x backport).
// MapLibre 6 is ESM-only — the UMD bundle this document used to inline as one
// <script> no longer exists — so the runtime is now stitched
// together from three vendored chunks at the bottom of the bootstrap script.
// The APIs this document uses (Map, Marker, LngLatBounds, addProtocol)
// are unchanged across 5 -> 6, but this document's exact behaviour on a device
// is NOT verified here — the mobile test harness is node-only and cannot render
// a WebView. Needs a device smoke test.
//
// WHAT THIS DOES NOT DO: it does not make the map work offline by itself. TILES
// are a separate problem — a festival still needs a cached PMTiles archive
// (lib/basemapCache.ts) to draw anything without a network.

import { colors, colorsDaylight, durationSpatial, spacing } from '@festie/shared/tokens';
import type { ThemePreference } from '@festie/shared/stores';
import type { FestivalMapConfig } from '@festie/shared/types';
import {
  AMENITY_DISC_PX,
  AMENITY_ICON_STROKE,
  DAYLIGHT_SHADE,
  MAP_COPY,
  OPENFREEMAP_HOST,
  basemapPaint,
  extractSiteplan,
  pmtilesHost,
} from '@festie/shared/utils';
import { MAP_INK, groundSource } from '@festie/shared/utils/mapStyle';
import { inkOnFill } from './inkOnFill';
import { safeJsonForScript } from './webviewBridge';
import { festieIconParts } from '@festie/shared/brand/icons';
import { MAP_PAGE_JS_SRC } from '../vendor/mapPage';
import {
  MAPLIBRE_CSS_SRC,
  MAPLIBRE_JS_SRC,
  MAPLIBRE_SHARED_SRC,
  MAPLIBRE_WORKER_SRC,
  PMTILES_JS_SRC,
} from '../vendor/mapRuntime';

// The meeting flag as one path: the map's iconSvg draws a single `d`.
const MEET_FLAG_PATH = festieIconParts('meet', true).map((part) => part.d).join('');

// How far a stage's name stands above its point when nothing covers it.
const STAGE_STEM_PX = 14;

// The basemap style is CHOSEN by the shared `pickMapStyle` (Phase 3A) and
// templated into buildMapHtml per-festival: a festival with an offline PMTiles
// basemap gets a vector style; every other festival gets the themed online
// OpenFreeMap style URL.


/**
 * Build the HTML document hosting MapLibre.
 *
 * SECURITY (security-review-2026-06-06 H3 + L6): NO user-controlled data is ever
 * interpolated into this document. The page itself holds no pin data;
 * meeting-point pins, live peers and SOS markers are all pushed in AFTER load
 * via `injectJavaScript` (window.__festieSetPins / __festieSetPeers) using the
 * `safeJsonForScript` serializer, which escapes for both JS-string and HTML
 * contexts. Only the numeric map center (non-user-controlled, range-checked
 * coords) is templated in here. An in-document CSP + the WebView's
 * `originWhitelist` + `onShouldStartLoadWithRequest` provide defense in depth.
 *
 * The page posts back `{type:'ready'}` once the map style loads and
 * `{type:'error'}` if the inlined runtime fails to define `maplibregl` or the
 * map throws while initializing — RN uses those to decide map vs fallback.
 */
const DARK_CHROME = {
  bg: colors.bg.primary,
  text: colors.text.primary,
  chipText: colors.text.secondary,
  staleBg: colors.text.muted,
  staleInk: colors.bg.primary,
  shadow: 'rgba(0,0,0,0.5)',
  chipBorder: 'rgba(255,255,255,0.14)',
  zoneBorder: 'rgba(255,255,255,0.25)',
  ring: colors.text.onAccent,
};

/** Brand colours the document paints, read from the theme's tokens and injected as CSS variables. */
function documentBrand(theme: ThemePreference) {
  const c = theme === 'daylight' ? colorsDaylight : colors;
  return {
    coral: c.accent.coral,
    coralStrong: c.accent.coralStrong,
    aqua: c.accent.aqua,
    aquaInk: inkOnFill(c.accent.aqua, c.text.onAccent, c.text.onLightAccent),
    self: c.map.self,
    ink: c.text.onAccent,
    discInk: c.text.onLightAccent,
    fallback: c.stage.fallback,
  };
}

/** Document ground + chip colours per theme. */
function documentChrome(theme: ThemePreference) {
  if (theme !== 'daylight') return DARK_CHROME;
  return {
    bg: colorsDaylight.bg.primary,
    text: colorsDaylight.text.primary,
    chipText: colorsDaylight.text.secondary,
    staleBg: colorsDaylight.text.muted,
    staleInk: colorsDaylight.bg.primary,
    shadow: 'rgba(0,0,0,0.25)',
    chipBorder: 'rgba(0,0,0,0.14)',
    zoneBorder: 'rgba(0,0,0,0.25)',
    ring: colorsDaylight.text.primary,
  };
}

function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** The one policy of both documents: no remote code at all, and only the hosts that tiles and the drawn plan need. */
function contentPolicy(pmtilesOrigin: string | null, siteplanOrigin: string | null): string {
  // Phase 3A CSP widening (the one security-sensitive change). When — and only
  // when — a festival has a REMOTE offline basemap, we add its EXACT https origin
  // to connect-src (the archive is byte-range fetched via fetch()) and img-src (a
  // raster-tile PMTiles archive returns image bytes). default-src stays 'none'
  // (default-deny); no wildcard origin is ever added — only the single
  // configured host.
  const extra = pmtilesOrigin ? ` https://${pmtilesOrigin}` : '';
  // Phase 4B: permit EXACTLY the site-plan image's https origin on img-src (the
  // raster is loaded as an image). No script-src change.
  // With no site plan this is empty and the CSP is byte-for-byte as before.
  const siteplanExtra = siteplanOrigin ? ` https://${siteplanOrigin}` : '';
  // MapLibre loads an image source with fetch(), so connect-src governs it too.
  // `data:` covers the offline copy, which RN hands over as a data URL.
  const siteplanConnect = siteplanOrigin ? ` https://${siteplanOrigin} data:` : '';
  // The map runtime is inlined (see the file header), so NO remote origin is
  // needed to start the map: script-src and style-src carry no host at all, and
  // the only https origins left anywhere in the policy are the ones TILES still
  // need — the OpenFreeMap host plus, conditionally, the festival's own PMTiles
  // and site-plan hosts. 'unsafe-inline' covers the vendored blobs exactly as it
  // already covered the bootstrap script; `blob:` stays because MapLibre spawns
  // its render workers from blob URLs, and since MapLibre 6 the vendored ES
  // modules are loaded from blob: URLs too (see the bootstrap at the bottom).
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline' blob:",
    "style-src 'unsafe-inline'",
    `img-src data: blob: https://${OPENFREEMAP_HOST}${extra}${siteplanExtra}`,
    `connect-src https://${OPENFREEMAP_HOST}${extra}${siteplanConnect}`,
    'worker-src blob:',
    'font-src data:',
  ].join('; ');
}

/** MapLibre as non-executing text blocks for LOAD_MAPLIBRE, which must run after them. */
const maplibreChunks = () => `<script id="mlgl-shared" type="text/plain">${MAPLIBRE_SHARED_SRC}</script>
  <script id="mlgl-worker" type="text/plain">${MAPLIBRE_WORKER_SRC}</script>
  <script id="mlgl-main" type="text/plain">${MAPLIBRE_JS_SRC}</script>`;

/** Page script: the reads of the saved archive, and the one way to send a message to React Native. */
const ARCHIVE_AND_POST = `// The saved archive is read by byte range over the bridge. RN owns the file
    // and answers each request with that slice as base64, so no message or string
    // is ever the size of the archive. An unanswered read times out so a tile
    // fetch cannot hang the map.
    var ARCHIVE_READS = {};
    var ARCHIVE_SEQ = 0;
    var ARCHIVE_READ_TIMEOUT_MS = 20000;
    // A reply is injected into whichever page is loaded when RN finishes the read, and ids
    // restart at 1 per document. The per-document nonce lets a page ignore a reply to a read
    // that an earlier page asked for.
    var ARCHIVE_NONCE = Math.random().toString(36).slice(2) + Date.now().toString(36);
    window.__festieArchiveChunk = function (id, nonce, b64) {
      if (nonce !== ARCHIVE_NONCE) return;
      var read = ARCHIVE_READS[id];
      if (!read) return;
      delete ARCHIVE_READS[id];
      clearTimeout(read.timer);
      if (typeof b64 !== 'string') { read.reject(new Error('archive range unavailable')); return; }
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      read.resolve({ data: bytes.buffer });
    };
    function bridgedArchiveSource(url) {
      return {
        getKey: function () { return url; },
        getBytes: function (offset, length) {
          return new Promise(function (resolve, reject) {
            var id = ++ARCHIVE_SEQ;
            var timer = setTimeout(function () {
              delete ARCHIVE_READS[id];
              reject(new Error('archive range timed out'));
            }, ARCHIVE_READ_TIMEOUT_MS);
            ARCHIVE_READS[id] = { resolve: resolve, reject: reject, timer: timer };
            post({ type: 'archive-range', id: id, nonce: ARCHIVE_NONCE, offset: offset, length: length });
          });
        }
      };
    }

    function post(msg) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(msg));
      }
    }`;

/** Page script: needs USE_PMTILES, SAVED_ARCHIVE_URL and the loaded maplibregl. */
const REGISTER_PMTILES = `// Phase 3A: when a vector basemap is configured, register the pmtiles
        // protocol so MapLibre can resolve pmtiles-scheme sources. The pmtiles
        // UMD script was loaded in the head, so the pmtiles global is present; if
        // it somehow is not we fall through (the vector source then errors and RN
        // falls back to the honest list) rather than throwing here.
        if (USE_PMTILES && typeof pmtiles !== 'undefined' && pmtiles.Protocol) {
          try {
            var protocol = new pmtiles.Protocol();
            if (SAVED_ARCHIVE_URL) protocol.add(new pmtiles.PMTiles(bridgedArchiveSource(SAVED_ARCHIVE_URL)));
            maplibregl.addProtocol('pmtiles', protocol.tile);
          } catch (e) {}
        }`;

/** Page script: starts MapLibre and calls the page's own init(module). Needs maplibreChunks() and post(). */
const LOAD_MAPLIBRE = `// MapLibre 6 is ESM-only. Its entry module imports a shared chunk by the
    // RELATIVE specifier './maplibre-gl-shared.mjs', and it derives its worker
    // URL from import.meta.url - neither of which resolves in a document that
    // has no base URL (this one is handed to the WebView as a raw HTML string).
    // So the three vendored chunks are parked in <head> as non-executing
    // type="text/plain" blocks and reassembled here into blob: modules, with
    // that one specifier rewritten to the shared chunk's blob URL. blob: was
    // already granted on script-src/worker-src - MapLibre has always spawned
    // its render workers from blob URLs - so the CSP is unchanged.
    var maplibregl;

    function blobUrl(src) {
      return URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    }
    // The vendored chunks ride in <head> as non-executing text blocks.
    function chunk(id) {
      return document.getElementById(id).textContent;
    }

    try {
      // MapLibre 6 is ESM-only. Its entry module imports the shared chunk by the
      // RELATIVE specifier './maplibre-gl-shared.mjs' (exactly once per chunk -
      // scripts/vendor-map-runtime.mjs fails the regen if that stops holding),
      // and it derives its worker URL from import.meta.url. Neither resolves in
      // a document with no base URL, so both become blob: URLs here. blob: was
      // already granted on script-src/worker-src - MapLibre has always spawned
      // its render workers from blob URLs - so the CSP is unchanged.
      var sharedUrl = blobUrl(chunk('mlgl-shared'));

      // The render worker cannot be handed sharedUrl, and cannot be a module
      // worker at all, because this document ALWAYS has an opaque origin: it is
      // given to the WebView as a raw HTML string, so it loads at about:blank.
      // At an opaque origin Chromium refuses module workers outright, and refuses a worker any blob
      // the DOCUMENT minted (it counts as a local resource). A worker may still
      // import a blob it minted itself, so the shim below is a CLASSIC script
      // that carries both chunks and mints its own. It buffers messages that
      // arrive before the dynamic import installs MapLibre's listeners and
      // replays them: unlike a static import, the shim's own evaluation
      // finishes - opening the message port - before the module is in.
      // Both specifier rewrites below pass a replacer FUNCTION, not a string: a
      // string replacement would interpret the $-patterns ($&, $n and friends)
      // inside the blob: URL it substitutes.
      var workerUrl = blobUrl(
        'var s=URL.createObjectURL(new Blob([' +
          JSON.stringify(chunk('mlgl-shared')) +
          '],{type:"text/javascript"}));' +
          'var w=URL.createObjectURL(new Blob([' +
          JSON.stringify(chunk('mlgl-worker')) +
          '.replace("./maplibre-gl-shared.mjs",function(){return s})],{type:"text/javascript"}));' +
          'var q=[],ready=false;' +
          'self.addEventListener("message",function(e){if(!ready)q.push(e.data);});' +
          'import(w).then(function(){ready=true;' +
          'for(var i=0;i<q.length;i++)self.dispatchEvent(new MessageEvent("message",{data:q[i]}));' +
          'q=[];});',
      );

      // MapLibre reaches the Worker constructor by several routes, always
      // asking for a module (it even re-wraps the URL in a second module shim
      // when it reads it as cross-origin), and every one of those routes is refused at an opaque origin.
      // So the document supplies the worker instead of the URL: the shim
      // above is the only worker this page may run, and MapLibre's own
      // module/classic and same/cross-origin branching drops out. Nothing else
      // in this document constructs a Worker.
      var NativeWorker = window.Worker;
      window.Worker = function () {
        return new NativeWorker(workerUrl);
      };

      import(blobUrl(chunk('mlgl-main').replace('./maplibre-gl-shared.mjs', function () { return sharedUrl; }))).then(
        init,
        // Same contract as the old script.onerror path: RN falls back to the
        // honest list rather than showing a dead canvas.
        function () { post({ type: 'error', reason: 'no-maplibre' }); },
      );
    } catch (e) {
      post({ type: 'error', reason: 'no-maplibre' });
    }`;

export function buildMapHtml(
  center: { latitude: number; longitude: number } | null,
  /** MapLibre style object (raster OSM by default, PMTiles vector when configured). */
  style: object | string,
  /** The festival's PMTiles host to permit in the CSP, or null for none. */
  pmtilesOrigin: string | null,
  /**
   * Phase 4B: the host of the georeferenced site-plan image, or null. When set,
   * its EXACT https origin is added to the CSP `img-src` so MapLibre's `image`
   * source can load the organizer's site-plan raster. Config-driven, admin-
   * controlled, validated https upstream; never a wildcard. With no site plan
   * this is null and the CSP is byte-for-byte as before.
   */
  siteplanOrigin: string | null = null,
  /** The app theme: Daylight swaps the document ground and the chip chrome to the light palette. */
  theme: ThemePreference = 'stage',
  /**
   * The saved PMTiles archive: the URL the style's `pmtiles://` source names.
   * WebKit's fetch cannot read a `file://` archive, so the document asks React
   * Native for each byte range it needs (an `archive-range` message, answered
   * through `window.__festieArchiveChunk`). The archive is never embedded or
   * sent whole, and no CSP or file access is widened for it.
   */
  savedArchive: { url: string } | null = null,
  /** The system font scale, already capped by the caller (MAX_FONT_SCALE). Marker and chip text multiplies by it. */
  fontScale: number = 1,
): string {
  const scale = Number.isFinite(fontScale) ? Math.max(fontScale, 1) : 1;
  const px = (n: number) => `${Math.round(n * scale * 10) / 10}px`;
  const ui = documentChrome(theme);
  const brand = documentBrand(theme);
  // center is numeric, non-user-controlled coords — safe to template. Still run
  // it through the hardened serializer for uniformity.
  const centerJson = safeJsonForScript(center ?? { latitude: 0, longitude: 0 });
  const hasCenter = center != null;
  // The chosen basemap style, serialized with the hardened context-aware
  // serializer (it carries only config-derived numbers/strings; the pmtilesUrl
  // was validated https upstream, but we still escape `<` / line terminators so
  // it can never break out of the JS string context — same transport as pins).
  const styleJson = safeJsonForScript(style);
  // Phase 3A/3B: load the pmtiles UMD when a vector basemap is configured — either
  // a remote https archive (pmtilesOrigin set) OR the saved one read over the bridge
  // (savedArchive set). With neither, the map is the online OpenFreeMap style.
  const usePmtiles = pmtilesOrigin != null || savedArchive != null;
  const csp = contentPolicy(pmtilesOrigin, siteplanOrigin);
  // The pmtiles UMD, inlined only when a vector basemap is configured (a raster
  // festival should not pay for it, or run it). It sits BEFORE the bootstrap
  // script so the `pmtiles` global exists by the time init() registers the
  // protocol.
  const pmtilesScriptTag = usePmtiles ? `<script>${PMTILES_JS_SRC}</script>` : '';
  // maplibre ships the zoom buttons for a white ground, which Daylight keeps.
  const zoomChrome =
    theme === 'daylight'
      ? ''
      : `.maplibregl-ctrl-group:not(:empty) { background: ${colors.bg.elevated}; box-shadow: 0 0 0 1px ${ui.chipBorder}; }
    .maplibregl-ctrl-group button + button { border-top: 1px solid ${ui.chipBorder}; }
    .maplibregl-ctrl-group button:not(:disabled):active { background-color: ${ui.chipBorder}; }
    @media (forced-colors: none) { .maplibregl-ctrl-group .maplibregl-ctrl-icon { filter: invert(1); } }`;
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <style>${MAPLIBRE_CSS_SRC}</style>
  ${pmtilesScriptTag}
  ${maplibreChunks()}
  <style>
    :root {
      --festie-aqua: ${brand.aqua}; --festie-self: ${brand.self}; --festie-self-ring: ${withAlpha(brand.self, 0.25)};
      --festie-ink: ${brand.ink}; --festie-fallback: ${brand.fallback};
    }
    html, body, #map { margin: 0; padding: 0; height: 100%; width: 100%; background: ${ui.bg}; }
    /* Meeting point: a square flag with its name below it, so a stage's name above the same point stays clear. */
    .festie-marker {
      width: 26px; height: 26px; border-radius: 8px;
      background: var(--festie-aqua); color: ${brand.aquaInk}; border: 2px solid var(--festie-ink);
      display: flex; align-items: center; justify-content: center;
      /* Rank, not add order, decides overlap: stage 0, amenity 1, chosen place 2, meeting point 3, peer 4, self 5, SOS 6.
         The crew map draws only first aid, the chosen type and the open place, so a name must not hide one of them. */
      z-index: 3;
    }
    /* Live peer: round aqua avatar disc with the member's initials + a pulsing ring,
       distinct from the square meeting-point flags. */
    .festie-peer {
      width: 26px; height: 26px; border-radius: 50%;
      background: var(--festie-aqua); color: ${ui.bg}; border: 2px solid var(--festie-ink);
      font: 700 ${px(11)} -apple-system, system-ui, sans-serif;
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 0 0 4px ${withAlpha(brand.aqua, 0.25)};
      animation: festiePulse 2s ease-out infinite;
      z-index: 4;
    }
    /* Stale peer (Snap Map-style): desaturated, no pulse, "last seen N ago" chip
       so an out-of-date dot can't be mistaken for a live one. */
    .festie-peer-stale {
      background: ${ui.staleBg}; color: ${ui.staleInk}; border-color: ${ui.chipText};
      box-shadow: none; animation: none; opacity: 0.9;
    }
    .festie-chip {
      position: absolute; top: 28px; left: 50%; transform: translateX(-50%);
      white-space: nowrap; background: ${withAlpha(ui.bg, 0.9)}; color: ${ui.chipText};
      font: 600 ${px(12)} -apple-system, system-ui, sans-serif;
      padding: 1px 6px; border-radius: 8px; border: 1px solid ${ui.chipBorder};
    }
    /* Phase 4C: direction-of-travel caret pinned above the avatar, rotated inline
       per-peer by the GPS course. */
    .festie-peer-dir {
      position: absolute; bottom: calc(100% - 1px); left: 50%;
      transform-origin: 50% 16px; font-size: ${px(9)}; line-height: 1;
      color: var(--festie-aqua); text-shadow: 0 0 2px ${withAlpha(ui.bg, 0.9)}; pointer-events: none;
    }
    /* SOS: emphasized, larger coral marker with a stronger pulse. */
    .festie-sos {
      width: 30px; height: 30px; border-radius: 50%;
      background: ${brand.coralStrong}; color: var(--festie-ink); border: 3px solid var(--festie-ink);
      font: 700 ${px(18)} -apple-system, system-ui, sans-serif;
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 0 0 6px ${withAlpha(brand.coral, 0.35)};
      animation: festieSosPulse 1.2s ease-out infinite;
      z-index: 6;
    }
    @keyframes festiePulse {
      0% { box-shadow: 0 0 0 0 ${withAlpha(brand.aqua, 0.45)}; }
      100% { box-shadow: 0 0 0 14px ${withAlpha(brand.aqua, 0)}; }
    }
    @keyframes festieSosPulse {
      0% { box-shadow: 0 0 0 0 ${withAlpha(brand.coral, 0.45)}; }
      100% { box-shadow: 0 0 0 14px ${withAlpha(brand.coral, 0)}; }
    }
    /* Respect the OS Reduce Motion setting inside the WebView (the RN reduce-motion
       hook can't reach this document) — drop the infinite pulse, keep the dot. */
    @media (prefers-reduced-motion: reduce) {
      .festie-peer, .festie-sos { animation: none; }
    }
    /* Festival map data (Phase C). Stage = a signpost: name pill on a stem whose foot
       is the exact point; amenity = a small disc carrying the category icon. Color is
       set inline per-marker from the shared amenityGlyph/stage-color source on the RN side. */
    .festie-stage {
      display: flex; flex-direction: column; align-items: center;
      z-index: 0;
    }
    /* The organizer editor draws every amenity, and that many discs would bury the names. */
    .festie-editor .festie-stage { z-index: 2; }
    .festie-marker-tag, .festie-stage-tag {
      white-space: nowrap; max-width: ${px(140)}; overflow: hidden; text-overflow: ellipsis;
      background: ${withAlpha(ui.bg, 0.82)}; color: ${ui.text};
      font: 700 ${px(12)}/1.4 -apple-system, system-ui, sans-serif;
      padding: 1px 6px; border-radius: 8px;
    }
    .festie-marker-tag {
      position: absolute; top: calc(100% + 5px); left: 50%; transform: translateX(-50%);
      border: 1px solid var(--festie-aqua);
    }
    .festie-stage-stem { width: 2px; height: ${STAGE_STEM_PX}px; }
    .festie-amenity {
      display: flex; align-items: center; justify-content: center;
      width: 20px; height: 20px; border-radius: 50%; color: ${brand.discInk};
      border: 2px solid ${ui.ring}; box-shadow: 0 0 6px ${ui.shadow};
      z-index: 1;
    }
    /* First aid stays the largest disc, the only one with room for an icon that grows with the text (16px at scale 1). */
    .festie-medical { width: 24px; height: 24px; font-size: ${px(13)}; }
    .festie-medical svg { width: 1.25em; height: 1.25em; }
    /* The chosen place: a ring, never a scale, because MapLibre positions the marker with transform. */
    .festie-amenity.festie-selected, .festie-marker.festie-selected, .festie-selected .festie-stage-tag {
      box-shadow: 0 0 0 2px var(--festie-ink), 0 0 0 5px var(--festie-aqua);
    }
    .festie-amenity.festie-selected, .festie-stage.festie-selected { z-index: 2; }
    /* A 44px invisible tap target around each small marker, as on web. A stage's covers its whole signpost. */
    .festie-marker::after, .festie-peer::after, .festie-sos::after, .festie-stage::after, .festie-amenity::after {
      content: ''; position: absolute; top: 50%; left: 50%;
      width: 44px; height: 44px; min-width: 100%; min-height: 100%; transform: translate(-50%, -50%);
    }
    /* Behind the tag, which is the stage's button: a screen reader finds what is under the finger by hit test. */
    .festie-stage::after { z-index: -1; }
    /* Where a raised signpost stands over another name, only the tags take taps; the rest would open the wrong stage. */
    .festie-tag-only { pointer-events: none; }
    .festie-tag-only .festie-stage-tag { pointer-events: auto; }
    /* Zoom buttons: 44px touch targets (maplibre ships 29px). */
    .maplibregl-ctrl-group button { width: 44px; height: 44px; }
    .maplibregl-ctrl-group { display: none; }
    .festie-zoom-buttons .maplibregl-ctrl-group { display: block; }
    ${zoomChrome}
    /* Keeps the tab bar's labels on the theme ground. It is drawn after the markers, so rank 1 covers the plan,
       stages and amenities; the chosen place, people, SOS and the credit rank above it. */
    .festie-fade #map::after {
      content: ''; position: absolute; left: 0; right: 0; bottom: 0; z-index: 1; pointer-events: none;
      height: calc(var(--festie-bottom-inset, 0px) + 32px);
      background: linear-gradient(transparent, ${withAlpha(ui.bg, 0.85)});
    }
    /* The credit ends level with the bottom of SOS and wraps before it; the zoom buttons sit above it. */
    .maplibregl-ctrl-bottom-left { left: ${spacing[4]}px; right: calc(var(--festie-stack-width, 0px) + 8px); bottom: calc(var(--festie-bottom-inset, 0px) + ${spacing[2]}px); }
    .maplibregl-ctrl-bottom-left .maplibregl-ctrl { margin: ${spacing[3]}px 0 0; }
    /* Credit box and links: maplibre ships them for a white ground. */
    .maplibregl-ctrl-attrib.maplibregl-compact { background: ${ui.bg}; color: ${ui.text}; }
    .maplibregl-ctrl-attrib a { color: ${ui.text}; }
    ${theme === 'daylight' ? '' : '.maplibregl-ctrl-attrib-button { filter: invert(1); }'}
    /* maplibre clears the focus ring that a tap leaves on its other buttons, but not on this one. */
    .maplibregl-ctrl-attrib-button:focus:not(:focus-visible) { box-shadow: none; }
    /* maplibre pins the button to the top, so it would jump up when the credit opens on two lines. */
    .maplibregl-ctrl-bottom-left .maplibregl-ctrl-attrib-button { top: auto; bottom: 0; }
    /* 44px target around the 24px button, out to the screen edge and clear of the open credit's link. */
    .maplibregl-ctrl-attrib-button::after { content: ''; position: absolute; inset: -10px -4px -10px -16px; }
    /* Zone label (Phase 4A): small uppercase chip at the zone centroid, tinted
       with the zone color. The polygon fill itself is a GL layer beneath every
       marker. Non-interactive. */
    .festie-zone-label {
      white-space: nowrap; max-width: ${px(140)}; overflow: hidden; text-overflow: ellipsis;
      background: ${withAlpha(ui.bg, 0.7)}; color: ${ui.text};
      font: 700 ${px(12)}/1.3 -apple-system, system-ui, sans-serif;
      letter-spacing: 0.02em; text-transform: uppercase;
      padding: 2px 7px; border-radius: 8px; border: 1px solid ${ui.zoneBorder};
      pointer-events: none;
    }
    /* Authoring draft dot (Phase 4A/4B): a small aqua dot rendered at each tapped
       zone vertex / site-plan corner so taps give feedback below the polygon/
       overlay render threshold. Non-interactive. */
    .festie-draft-dot {
      width: 12px; height: 12px; border-radius: 50%;
      background: var(--festie-aqua); border: 2px solid var(--festie-ink);
      box-shadow: 0 0 6px ${withAlpha(brand.aqua, 0.85)};
      pointer-events: none;
    }
    /* "You are here" dot. No position property: MapLibre positions markers absolutely. */
    .festie-self {
      width: 16px; height: 16px; border-radius: 50%;
      background: var(--festie-self); border: 3px solid var(--festie-ink);
      box-shadow: 0 0 0 6px var(--festie-self-ring);
      pointer-events: none;
      z-index: 5; /* above stage and amenity markers, which are re-added after it */
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    // SECURITY: this document holds no pin data. Meeting-point pins are pushed in via
    // window.__festieSetPins AFTER 'ready' (see RN side) — never templated here,
    // so user-controlled label/sublabel text can never reach this script context
    // (security-review-2026-06-06 H3). CENTER is numeric coords only.
    var CENTER = ${centerJson};
    var HAS_CENTER = ${hasCenter};
    // The chosen basemap style (raster OSM by default; PMTiles vector when the
    // festival configured one) + whether the pmtiles protocol must be registered.
    var STYLE = ${styleJson};
    var BASEMAP_PAINT = ${safeJsonForScript(basemapPaint(style, theme))};
    var USE_PMTILES = ${usePmtiles ? 'true' : 'false'};
    var SAVED_ARCHIVE_URL = ${safeJsonForScript(savedArchive ? savedArchive.url : null)};
    // Tracks whether meeting-point pins exist, so live peer/SOS auto-framing only
    // kicks in when there are no pins to anchor the view. Updated by __festieSetPins.
    var HAD_PINS = false;
    // One-shot guard: auto-frame the live (peer/SOS) layer only the FIRST time it
    // appears, not on every position tick (which would yank the camera as peers
    // move). RN owns the one-shot SOS framing separately (__festieFlyTo).
    var FRAMED_LIVE = false;
    // Same one-shot for meeting pins: a crew edit must not yank a panned view.
    var FRAMED_PINS = false;
    // What the RN controls cover, sent with __festieSetInset: the strip under the tab bar, then how far the
    // button column reaches up from the bottom edge and in from the right edge. All 0 in the organizer editor.
    var INSET = { bottom: 0, stackHeight: 0, stackWidth: 0 };
    // Two views clear the controls: a wide site sits above the button column, a tall one beside it. The one
    // that draws the site larger wins. The top leaves room for the stage names. A name that still hangs over a
    // side edge gets a second fit, moved in by what is cut off. A moving map cannot be measured.
    function fitTo(map, bounds, maxZoom, duration) {
      var cut = { left: 0, right: 0 };
      for (var pass = 0; pass < 2; pass++) {
        var above = { top: 40, left: 16 + cut.left, right: 16 + cut.right, bottom: Math.max(INSET.bottom + 16, INSET.stackHeight + 12) };
        var beside = { top: 40, left: 16 + cut.left, right: Math.max(16, INSET.stackWidth + 8) + cut.right, bottom: INSET.bottom + 16 };
        var a = map.cameraForBounds(bounds, { padding: above, maxZoom: maxZoom });
        var b = map.cameraForBounds(bounds, { padding: beside, maxZoom: maxZoom });
        var useAbove = a && (!b || a.zoom >= b.zoom);
        var padding = useAbove ? above : beside;
        var view = useAbove ? a : b;
        // A crew spread wider than the grounds must still fit, so it lowers the zoom limit (-2 is the least allowed).
        if (view && view.zoom < map.getMinZoom()) map.setMinZoom(Math.max(-2, view.zoom));
        map.fitBounds(bounds, { padding: padding, maxZoom: maxZoom, duration: duration });
        if (duration) return;
        cut = cutNames(map.getContainer().clientWidth);
        if (!cut.left && !cut.right) return;
      }
    }
    // How far to move in on each side so that no stage name is cut, with 8px to spare. A name whose middle is
    // off screen belongs to a stage outside the bounds, which no padding should chase.
    function cutNames(width) {
      var cut = { left: 0, right: 0 };
      document.querySelectorAll('.festie-stage-tag').forEach(function (tag) {
        var box = tag.getBoundingClientRect();
        var middle = (box.left + box.right) / 2;
        if (middle < 0 || middle > width) return;
        if (box.left < 0) cut.left = Math.max(cut.left, 8 - box.left);
        if (box.right > width) cut.right = Math.max(cut.right, box.right - width + 8);
      });
      return cut;
    }
    // The festival's own view. RN offers the way back once the user has left it, so post only when that flips.
    var HOME = HAS_CENTER ? { center: [CENTER.longitude, CENTER.latitude], zoom: 15 } : null;
    var AWAY = false;
    function checkAway(map) {
      if (!HOME) return;
      var away = map.getZoom() > HOME.zoom + 1 || !map.getBounds().contains(HOME.center);
      if (away === AWAY) return;
      AWAY = away;
      post({ type: 'camera-away', away: away });
    }
    // Past the edge of the saved basemap the map is only black, so the user's own drag off it goes back to the
    // edge. Never maxBounds: that also stops a flight to an SOS or a friend outside the grounds.
    // area: [west, south, east, north].
    function keepDragOnBasemap(map, area) {
      // Where the map last rested, because dragstart fires after the first movement.
      var restedOn = true;
      // The glide after a drag ends here too. Only a move by the user carries originalEvent.
      map.on('moveend', function (e) {
        // Done, or cut short by the next drag, which must not count as one that starts off the basemap.
        if (e.pullBack) return;
        var c = map.getCenter();
        var lng = Math.min(Math.max(c.lng, area[0]), area[2]);
        var lat = Math.min(Math.max(c.lat, area[1]), area[3]);
        var off = lng !== c.lng || lat !== c.lat;
        if (off && restedOn && e.originalEvent && !KEEP_ALL_DISCS) {
          map.easeTo({ center: [lng, lat], duration: ${durationSpatial.fast} }, { pullBack: true });
          return;
        }
        restedOn = !off;
      });
    }
    // Place-marker taps open the RN place card only while neither placement nor
    // authoring is armed. PLACEMENT and AUTHORING live inside init(), so their
    // setters keep this top-level copy in step for renderPins/renderMapData.
    var PLACE_TAPS = true;

    ${ARCHIVE_AND_POST}

    // The place the open card or the way bar is about, as 'kind:id'. Kept here because renderPins and
    // renderMapData rebuild every element, which would drop the ring.
    var SELECTED = null;
    function markSelected() {
      PIN_MARKERS.concat(MAPDATA_MARKERS).forEach(function (m) {
        m.getElement().classList.toggle('festie-selected', m.festiePlace === SELECTED);
      });
      thinAmenities();
    }
    window.__festieSetSelected = function (kind, id) {
      SELECTED = kind ? kind + ':' + id : null;
      markSelected();
    };

    // Meeting-point markers. renderPins is now called repeatedly (pins are pushed
    // in after load via __festieSetPins), so we track + remove the previous batch
    // to avoid stacking duplicates on re-push.
    var PIN_MARKERS = [];
    function iconSvg(d, size, fill, strokeWidth) {
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', size);
      svg.setAttribute('height', size);
      svg.setAttribute('aria-hidden', 'true');
      var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', fill);
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', strokeWidth);
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
      return svg;
    }
    function renderPins(map, pins) {
      PIN_MARKERS.forEach(function (m) { try { m.remove(); } catch (e) {} });
      PIN_MARKERS = [];
      var bounds = null;
      pins.forEach(function (p) {
        var el = document.createElement('div');
        el.className = 'festie-marker';
        el.appendChild(iconSvg('${MEET_FLAG_PATH}', '16', 'currentColor', '1.75'));
        // A crew wrote this name: textContent only, never parsed as HTML.
        var tag = document.createElement('span');
        tag.className = 'festie-marker-tag';
        tag.textContent = p.label;
        el.appendChild(tag);
        // a11y: the full name, because the visible one can be cut.
        var aLabel = p.label + (p.sublabel ? ' - ' + p.sublabel : '');
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', aLabel);
        el.setAttribute('title', aLabel);
        // With PLACE_TAPS off the tap bubbles to map.on('click'), so placement
        // on top of a pin still drops there.
        (function (pin) {
          el.addEventListener('click', function (e) {
            if (!PLACE_TAPS) return;
            e.stopPropagation();
            post({ type: 'place-select', id: pin.id, kind: 'meeting-point' });
          });
        })(p);
        var marker = new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, 2] })
          .setLngLat([p.longitude, p.latitude])
          .addTo(map);
        marker.festiePlace = 'meeting-point:' + p.id;
        PIN_MARKERS.push(marker);
        if (!bounds) {
          bounds = new maplibregl.LngLatBounds([p.longitude, p.latitude], [p.longitude, p.latitude]);
        } else {
          bounds.extend([p.longitude, p.latitude]);
        }
      });
      markSelected();
      if (bounds && pins.length > 1 && !FRAMED_PINS) {
        FRAMED_PINS = true;
        fitTo(map, bounds, 16, 0);
      }
    }

    // Live peer + SOS markers are pushed separately from meeting points. One marker
    // per id persists across pushes: a new fix moves and relabels the same element,
    // so screen-reader focus and a tap in progress survive a friend walking.
    var LIVE_MARKERS = Object.create(null);
    function createLiveElement(kind) {
      var el = document.createElement('div');
      el.setAttribute('role', 'button');
      if (kind === 'sos') {
        el.className = 'festie-sos';
        el.textContent = '!';
        return { el: el };
      }
      el.className = 'festie-peer';
      var ini = document.createElement('span');
      // Phase 4C: direction-of-travel caret, rotated by the GPS course.
      var dir = document.createElement('span');
      dir.className = 'festie-peer-dir';
      dir.setAttribute('aria-hidden', 'true');
      dir.textContent = '▲';
      var chip = document.createElement('span');
      chip.className = 'festie-chip';
      el.appendChild(ini);
      el.appendChild(dir);
      el.appendChild(chip);
      return { el: el, ini: ini, dir: dir, chip: chip };
    }
    // Classes change through classList only: MapLibre adds its own class to the
    // element. All text via textContent — never parsed as HTML (security-review H3/L6).
    function updateLiveElement(entry, p) {
      entry.item = p;
      entry.sig = JSON.stringify(p);
      var aLabel = p.label + (p.sublabel ? ' - ' + p.sublabel : '');
      entry.el.setAttribute('aria-label', aLabel);
      entry.el.setAttribute('title', aLabel);
      if (p.kind === 'sos') return;
      // Avatar disc: greyed + chipped when stale, pulsing aqua when live.
      entry.el.classList.toggle('festie-peer-stale', !!p.stale);
      entry.ini.textContent = p.initial || '?';
      // RN gates the heading (live peers with a real course only).
      var hasHeading = typeof p.heading === 'number' && isFinite(p.heading);
      entry.dir.hidden = !hasHeading;
      if (hasHeading) entry.dir.style.transform = 'translateX(-50%) rotate(' + p.heading + 'deg)';
      entry.chip.hidden = !(p.stale && p.age);
      entry.chip.textContent = p.age || '';
    }
    function renderLive(map, live) {
      var items = (live && live.items) || [];
      var present = Object.create(null);
      items.forEach(function (p) { present[p.id] = true; });
      Object.keys(LIVE_MARKERS).forEach(function (id) {
        if (present[id]) return;
        try { LIVE_MARKERS[id].marker.remove(); } catch (e) {}
        delete LIVE_MARKERS[id];
      });
      var bounds = null;
      items.forEach(function (p) {
        var entry = LIVE_MARKERS[p.id];
        if (entry) {
          // Every push carries the whole crew: write only the friends that changed.
          if (entry.sig !== JSON.stringify(p)) {
            updateLiveElement(entry, p);
            entry.marker.setLngLat([p.longitude, p.latitude]);
          }
        } else {
          entry = createLiveElement(p.kind);
          updateLiveElement(entry, p);
          // Tapping a live peer or the SOS marker selects it as the pursue target.
          // RN owns the arrow/ETA overlay; the document reports the latest item.
          entry.el.addEventListener('click', function () {
            var pin = entry.item;
            post({ type: 'pursue-select', id: pin.id, label: pin.label, latitude: pin.latitude, longitude: pin.longitude });
          });
          entry.marker = new maplibregl.Marker({ element: entry.el })
            .setLngLat([p.longitude, p.latitude])
            .addTo(map);
          LIVE_MARKERS[p.id] = entry;
        }
        if (!bounds) {
          bounds = new maplibregl.LngLatBounds([p.longitude, p.latitude], [p.longitude, p.latitude]);
        } else {
          bounds.extend([p.longitude, p.latitude]);
        }
      });
      // Only auto-frame live markers when there were no meeting-point pins to
      // anchor the view, and only ONCE (FRAMED_LIVE) so the camera isn't yanked
      // on every position tick as peers move.
      if (bounds && !HAD_PINS && !FRAMED_LIVE && items.length > 0) {
        FRAMED_LIVE = true;
        fitTo(map, bounds, 16, ${durationSpatial.med});
      }
    }

    // Static festival map data: stage + amenity markers. Re-rendered wholesale on
    // each push (small N), tracked so a re-push doesn't stack duplicates. Icon path +
    // color arrive resolved from the RN side (shared amenityIconPath, amenityGlyph) — no category
    // logic here. All text via textContent — never parsed as HTML.
    var MAPDATA_MARKERS = [];
    // Daylight basemap: darken the stage stem, amenity and zone colours (same factor as the
    // shared shadeForDaylight) so they hold 3:1 on the light ground. Non-hex passes through.
    var DAYLIGHT = ${theme === 'daylight'};
    function shade(c) {
      if (!DAYLIGHT || typeof c !== 'string' || c.length !== 7 || c.charAt(0) !== '#') return c;
      var n = parseInt(c.slice(1), 16);
      if (isNaN(n)) return c;
      function ch(v) { var h = Math.round(v * ${DAYLIGHT_SHADE}).toString(16); return h.length < 2 ? '0' + h : h; }
      return '#' + ch((n >> 16) & 255) + ch((n >> 8) & 255) + ch(n & 255);
    }
    // A copy of shared amenityDiscsToKeep, which this page cannot import; change both. It runs after every
    // render, selection and zoom. The organizer editor keeps every disc, because each pin must stay reachable.
    var DISC_MAP = null;
    var KEEP_ALL_DISCS = false;
    function thinAmenities() {
      if (KEEP_ALL_DISCS) return;
      var keep = [];
      MAPDATA_MARKERS.filter(function (m) { return m.festiePlace.indexOf('amenity:') === 0; }).forEach(function (disc, i, discs) {
        keep[i] = disc.festiePlace === SELECTED || disc.festieType === 'medical' || !discs.some(function (other, j) {
          return (other.festiePlace === SELECTED || (j < i && keep[j])) && other.festieType === disc.festieType &&
            DISC_MAP.project(other.getLngLat()).dist(DISC_MAP.project(disc.getLngLat())) < ${AMENITY_DISC_PX};
        });
        disc.getElement().style.display = keep[i] ? '' : 'none';
      });
      liftNames();
    }
    // Discs rank above stage names, so a covered name gets a longer stem that raises it clear of the discs and
    // of the names below it. The foot stays on the point. It runs again after a pan, because a name at the top edge gets room then.
    function liftNames() {
      // An overlap this small hides no letters.
      var TOUCH = 6;
      // Higher than this, a name no longer reads as part of its stage, so it stays down.
      var MAX_LIFT = 64;
      var isStage = function (m) { return m.festiePlace.indexOf('stage:') === 0; };
      var names = MAPDATA_MARKERS.filter(isStage).map(function (m) {
        var parts = m.getElement().children;
        parts[1].style.height = '';
        return { el: m.getElement(), tag: parts[0], stem: parts[1] };
      });
      var taken = MAPDATA_MARKERS.filter(function (m) { return !isStage(m) && m.getElement().style.display !== 'none'; })
        .map(function (m) { return m.getElement().getBoundingClientRect(); });
      names.forEach(function (n) { n.box = n.tag.getBoundingClientRect(); });
      names.sort(function (a, b) { return b.box.bottom - a.box.bottom; }).forEach(function (n) {
        var box = n.box;
        var lift = 0;
        var hits = function (t) {
          return Math.min(box.right, t.right) - Math.max(box.left, t.left) > TOUCH &&
            Math.min(box.bottom - lift, t.bottom) - Math.max(box.top - lift, t.top) > TOUCH;
        };
        for (var hit = taken.find(hits); hit; hit = taken.find(hits)) lift = box.bottom - hit.top + 2;
        // Not off the top of the map either.
        if (lift > MAX_LIFT || (box.bottom > 0 && box.top < lift)) lift = 0;
        n.lift = lift;
        if (lift) n.stem.style.height = ${STAGE_STEM_PX} + lift + 'px';
        n.at = { left: box.left, right: box.right, top: box.top - lift, bottom: box.bottom - lift };
        taken.push(n.at);
      });
      names.forEach(function (n) {
        // A plain signpost's 44px target reaches down past its foot, where a raised name can now stand.
        var low = n.at.bottom + ${STAGE_STEM_PX} + 5;
        n.el.classList.toggle('festie-tag-only', n.lift > 0 || names.some(function (o) {
          return o.lift > 0 && o.at.left < n.at.right && o.at.right > n.at.left && o.at.top < low && o.at.bottom > n.at.top;
        }));
      });
    }
    function renderMapData(map, markers, keepAll) {
      DISC_MAP = map;
      KEEP_ALL_DISCS = !!keepAll;
      MAPDATA_MARKERS.forEach(function (m) { try { m.remove(); } catch (e) {} });
      MAPDATA_MARKERS = [];
      (markers || []).forEach(function (p) {
        var el = document.createElement('div');
        var button = el;
        if (p.kind === 'stage') {
          el.className = 'festie-stage';
          var tag = document.createElement('span');
          // The tag is the button, because VoiceOver gave the whole signpost a frame far larger than it. A press bubbles to el.
          button = tag;
          tag.className = 'festie-stage-tag';
          // RN sends aqua for a stage without a colour, so these fallbacks are only a guard.
          tag.style.border = '2px solid ' + (shade(p.color) || '${ui.chipBorder}');
          tag.textContent = p.label;
          // A group's label is a sentence of known length: cut at a stage name's width it would lose its point.
          if (p.group) tag.style.maxWidth = 'none';
          el.appendChild(tag);
          var stem = document.createElement('span');
          stem.className = 'festie-stage-stem';
          stem.style.background = shade(p.color) || 'var(--festie-aqua)';
          el.appendChild(stem);
        } else {
          el.className = 'festie-amenity' + (p.amenityType === 'medical' ? ' festie-medical' : '');
          el.style.background = shade(p.color) || 'var(--festie-fallback)';
          el.appendChild(iconSvg(p.icon, '14', 'none', '${AMENITY_ICON_STROKE}'));
        }
        var aLabel = p.group ? p.label : (p.kind === 'stage' ? 'Stage: ' : 'Amenity: ') + p.label;
        button.setAttribute('role', 'button');
        button.setAttribute('aria-label', aLabel);
        button.setAttribute('title', aLabel);
        (function (pin) {
          el.addEventListener('click', function (e) {
            if (!PLACE_TAPS) return;
            e.stopPropagation();
            post({ type: 'place-select', id: pin.id, kind: pin.kind === 'stage' ? 'stage' : 'amenity' });
          });
        })(p);
        var marker = new maplibregl.Marker({ element: el, anchor: p.kind === 'stage' ? 'bottom' : 'center' })
          .setLngLat([p.longitude, p.latitude])
          .addTo(map);
        marker.festiePlace = (p.kind === 'stage' ? 'stage:' : 'amenity:') + p.id;
        marker.festieType = p.amenityType;
        MAPDATA_MARKERS.push(marker);
      });
      markSelected();
    }

    // Zone polygons (Phase 4A). A single GeoJSON source + a fill + outline layer
    // (data-driven color via ['get','color']) so the filled areas always sit
    // BENEATH every DOM marker. Zone labels are DOM markers at each centroid (no
    // glyphs endpoint needed). The source/layers are added once, then setData
    // updates them. Color arrives baked into each feature from the RN side.
    var ZONE_LABEL_MARKERS = [];
    function renderZones(map, payload) {
      var collection = (payload && payload.collection) || { type: 'FeatureCollection', features: [] };
      var labels = (payload && payload.labels) || [];
      try {
        collection = { type: 'FeatureCollection', features: (collection.features || []).map(function (f) {
          var props = Object.assign({}, f.properties, { color: shade(f.properties && f.properties.color) });
          return Object.assign({}, f, { properties: props });
        }) };
        var src = map.getSource('festie-zones');
        if (src) {
          src.setData(collection);
        } else {
          map.addSource('festie-zones', { type: 'geojson', data: collection });
          map.addLayer({ id: 'festie-zones-fill', type: 'fill', source: 'festie-zones',
            paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.22 } });
          map.addLayer({ id: 'festie-zones-line', type: 'line', source: 'festie-zones',
            paint: { 'line-color': ['get', 'color'], 'line-width': 1.5, 'line-opacity': 0.85 } });
        }
      } catch (e) {}
      ZONE_LABEL_MARKERS.forEach(function (m) { try { m.remove(); } catch (e) {} });
      ZONE_LABEL_MARKERS = [];
      labels.forEach(function (z) {
        var el = document.createElement('div');
        el.className = 'festie-zone-label';
        el.style.borderColor = shade(z.color) || '${ui.zoneBorder}';
        el.textContent = z.label || '';
        var marker = new maplibregl.Marker({ element: el }).setLngLat([z.longitude, z.latitude]).addTo(map);
        ZONE_LABEL_MARKERS.push(marker);
      });
    }

    // Authoring draft points (Phase 4A/4B): a small dot at each in-progress zone
    // vertex / site-plan corner. Re-rendered wholesale on each push (tiny N),
    // tracked so a re-push doesn't stack duplicates. Numeric coords only — never
    // any text parsed as HTML.
    var DRAFT_MARKERS = [];
    function renderDraftPoints(map, points) {
      DRAFT_MARKERS.forEach(function (m) { try { m.remove(); } catch (e) {} });
      DRAFT_MARKERS = [];
      (points || []).forEach(function (p) {
        if (!p || typeof p.latitude !== 'number' || typeof p.longitude !== 'number') return;
        var el = document.createElement('div');
        el.className = 'festie-draft-dot';
        el.setAttribute('aria-hidden', 'true');
        var marker = new maplibregl.Marker({ element: el }).setLngLat([p.longitude, p.latitude]).addTo(map);
        DRAFT_MARKERS.push(marker);
      });
    }

    // Site-plan raster overlay (Phase 4B). A MapLibre 'image' source + raster
    // layer positioned by the 4 corners at the configured opacity, inserted UNDER
    // the zones fill (and thus under every DOM marker). Pushed via
    // __festieSetSiteplan after 'ready'; a null payload tears it down. The image
    // URL was validated https + its host added to the CSP img-src on the RN side.
    function renderSiteplan(map, payload) {
      var SRC = 'festie-siteplan';
      var LAYER = 'festie-siteplan-layer';
      try {
        if (!payload || !payload.url || !payload.coordinates) {
          if (map.getLayer(LAYER)) map.removeLayer(LAYER);
          if (map.getSource(SRC)) map.removeSource(SRC);
          return;
        }
        var opacity = (typeof payload.opacity === 'number') ? payload.opacity : 0.6;
        var src = map.getSource(SRC);
        if (src) {
          src.updateImage({ url: payload.url, coordinates: payload.coordinates });
          if (map.getLayer(LAYER)) map.setPaintProperty(LAYER, 'raster-opacity', opacity);
        } else {
          map.addSource(SRC, { type: 'image', url: payload.url, coordinates: payload.coordinates });
          var paint = { 'raster-opacity': opacity, 'raster-fade-duration': 0 };
          // A printed plan at full brightness drowns the markers on the dark map.
          if (!DAYLIGHT) { paint['raster-brightness-max'] = 0.7; paint['raster-saturation'] = -0.25; }
          var layer = { id: LAYER, type: 'raster', source: SRC, paint: paint };
          // Keep the site plan UNDER zones: insert before the zones fill if it's
          // already added; otherwise append (zones added later go on top anyway).
          if (map.getLayer('festie-zones-fill')) map.addLayer(layer, 'festie-zones-fill');
          else map.addLayer(layer);
        }
      } catch (e) {}
    }

    function init(mod) {
      maplibregl = mod;
      if (!maplibregl || !maplibregl.Map) { post({ type: 'error', reason: 'no-maplibre' }); return; }
      try {
        ${REGISTER_PMTILES}
        // Closer than this the site plan is only a blur.
        var CREW_MAX_ZOOM = 19;
        var map = new maplibregl.Map({
          container: 'map',
          maxZoom: CREW_MAX_ZOOM,
          style: STYLE,
          center: HAS_CENTER ? [CENTER.longitude, CENTER.latitude] : [0, 0],
          zoom: HAS_CENTER ? 15 : 1,
          // The credit is added below at bottom-left, clear of the SOS control pinned bottom-right.
          attributionControl: false,
          locale: { 'AttributionControl.ToggleAttribution': '${MAP_COPY.mapCredits}' },
          // North-locked: our pursue arrow + heading carets are north-referenced,
          // so disable map rotation/pitch — a rotated basemap would desync them.
          dragRotate: false,
          pitchWithRotate: false
        });
        map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
        // Zoom buttons for people who cannot pinch: hidden until RN turns them on for a screen reader or the
        // organizer editor. The map is north-locked, so no compass.
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');
        // Also kill two-finger touch rotation (not covered by dragRotate).
        try { map.touchZoomRotate && map.touchZoomRotate.disableRotation(); } catch (e) {}
        try { map.keyboard && map.keyboard.disableRotation && map.keyboard.disableRotation(); } catch (e) {}
        map.on('moveend', function () { checkAway(map); });
        map.on('zoomend', thinAmenities);
        map.on('moveend', thinAmenities);
        // Before the first frame, so the map never flashes dark. The remote style may rename a layer: skip it then.
        map.on('style.load', function () {
          BASEMAP_PAINT.forEach(function (p) { if (map.getLayer(p[0])) map.setPaintProperty(p[0], p[1], p[2]); });
        });
        map.on('load', function () {
          // MapLibre opens the compact credit until the first drag, wrapping over the map. The OSMF
          // guidelines and OpenFreeMap allow it collapsed behind the (i) button, so start collapsed.
          var attrib = document.querySelector('.maplibregl-ctrl-attrib');
          if (attrib) attrib.classList.remove('maplibregl-compact-show');
          // pmtiles puts the archive's own bounds on the source. The online map has no edge.
          var basemap = USE_PMTILES && map.getSource('protomaps');
          if (basemap && basemap.bounds) keepDragOnBasemap(map, basemap.bounds);
          post({ type: 'ready' });
        });
        map.on('error', function (e) {
          // MapLibre's 'error' event is its general error-reporting channel: it
          // fires for routine per-source tile/data fetch failures (a dropped
          // tile on a saturated venue link) as well as truly fatal ones. MapLibre
          // tags source-scoped failures with a sourceId when forwarding them up
          // to the map; a source-less error is the fatal case (style load/parse
          // failure, WebGL loss) that actually means "no map" — only that should
          // tear the map down to the fallback list.
          if (e && e.sourceId) { console.warn('[OfflineMap] transient tile error', e.sourceId); return; }
          post({ type: 'error', reason: 'map-error' });
        });

        // Tap-to-create: a long-press (contextmenu) is unreliable on touch, so we
        // use an explicit "placement mode" instead. RN toggles PLACEMENT via
        // window.__festieSetPlacement; while it's on, the NEXT single map click
        // emits the coord and auto-exits placement. Far more reliable than
        // contextmenu on a finger long-press across iOS/Android WebViews.
        var PLACEMENT = false;
        window.__festieSetPlacement = function (on) {
          PLACEMENT = !!on;
          try { map.getCanvas().style.cursor = PLACEMENT ? 'crosshair' : ''; } catch (e) {}
          post({ type: 'placement', on: PLACEMENT });
          PLACE_TAPS = !PLACEMENT && AUTHORING === 'off';
        };

        // Authoring mode (Phase D, admin map editor). Cosmetic only: it records
        // which kind of feature the next placement tap will create ('stage' /
        // 'amenity') and posts nothing back to RN.
        // It does NOT open a second tap channel — placement still drives the
        // one-shot 'map-longpress' message exactly like the crew-map drop. The
        // mode value is whitelisted on the RN side before injection.
        var AUTHORING = 'off';
        window.__festieSetAuthoring = function (mode) {
          AUTHORING = (mode === 'stage' || mode === 'amenity' || mode === 'zone' || mode === 'siteplan')
            ? mode : 'off';
          PLACE_TAPS = !PLACEMENT && AUTHORING === 'off';
          // An organizer may zoom closer to place a pin. Ending a target must not pull that view back out.
          try { map.setMaxZoom(AUTHORING === 'off' ? Math.max(CREW_MAX_ZOOM, map.getZoom()) : 22); } catch (e) {}
        };
        map.on('click', function (e) {
          if (!PLACEMENT || !e || !e.lngLat) return;
          // Zone + site-plan authoring need MULTIPLE taps (one per vertex/corner),
          // so they KEEP placement armed. Every other mode is one-shot: drop the
          // pin, then exit placement so a stray tap can't keep firing creates.
          var multiTap = (AUTHORING === 'zone' || AUTHORING === 'siteplan');
          if (!multiTap) {
            PLACEMENT = false;
            PLACE_TAPS = !PLACEMENT && AUTHORING === 'off';
            try { map.getCanvas().style.cursor = ''; } catch (err) {}
          }
          post({ type: 'map-longpress', longitude: e.lngLat.lng, latitude: e.lngLat.lat });
        });

        // RN-driven recenter ("find me"): smoothly fly the map to a coordinate.
        // Coords are numeric + range-checked on the RN side before injection. home: this is the festival's view.
        window.__festieFlyTo = function (lng, lat, zoom, home) {
          try {
            if (home) HOME = { center: [lng, lat], zoom: zoom };
            map.flyTo({ center: [lng, lat], zoom: zoom || 16, duration: ${durationSpatial.slow} });
          } catch (err) { post({ type: 'error', reason: 'flyto' }); }
        };

        // Moves an opened place into the area its card leaves clear: below top, above the tab bar. Without a
        // zoom it moves only a place that is covered. offset, not padding, because padding would persist.
        // below: extra room for a marker that hangs under its point.
        window.__festieReveal = function (lng, lat, top, zoom, below) {
          try {
            var height = map.getContainer().clientHeight;
            var clearTop = top + 24;
            var clearBottom = height - INSET.bottom - 24 - (below || 0);
            var y = map.project([lng, lat]).y;
            if (!zoom && y >= clearTop && y <= clearBottom) return;
            map.easeTo({
              center: [lng, lat],
              zoom: zoom || map.getZoom(),
              offset: [0, (clearTop + clearBottom - height) / 2],
              duration: zoom ? ${durationSpatial.slow} : ${durationSpatial.med}
            });
          } catch (err) { post({ type: 'error', reason: 'flyto' }); }
        };

        // Sent before the first fit and on every change. Never a buildMapHtml input: that would reload the page.
        window.__festieSetInset = function (bottom, stackHeight, stackWidth) {
          INSET = { bottom: bottom, stackHeight: stackHeight, stackWidth: stackWidth };
          document.documentElement.style.setProperty('--festie-bottom-inset', bottom + 'px');
          document.documentElement.style.setProperty('--festie-stack-width', stackWidth + 'px');
          document.body.classList.toggle('festie-fade', bottom > 0);
        };
        window.__festieSetZoomButtons = function (on) {
          document.body.classList.toggle('festie-zoom-buttons', !!on);
        };

        // RN pushes the user's own GPS fix here; non-finite coords remove the dot.
        var SELF = null;
        window.__festieSetSelf = function (lng, lat) {
          try {
            if (typeof lng !== 'number' || !isFinite(lng) || typeof lat !== 'number' || !isFinite(lat)) {
              if (SELF) { SELF.remove(); SELF = null; }
              return;
            }
            if (!SELF) {
              var el = document.createElement('div');
              el.className = 'festie-self';
              el.setAttribute('aria-label', 'You are here');
              SELF = new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map);
            } else {
              SELF.setLngLat([lng, lat]);
            }
          } catch (e) {}
        };

        // RN pushes meeting-point pins here (after 'ready', and on any change).
        // This is the ONLY way pin data enters the document — never templated.
        window.__festieSetPins = function (next) {
          try {
            var arr = next || [];
            HAD_PINS = arr.length > 0;
            renderPins(map, arr);
          } catch (err) { post({ type: 'error', reason: 'pin-update' }); }
        };

        // Push live peers + SOS markers (reconciled by id on each call).
        window.__festieSetPeers = function (live) {
          try {
            renderLive(map, live || { items: [] });
          } catch (err) { post({ type: 'error', reason: 'peer-update' }); }
        };

        // Push static festival map data (stage + amenity markers). Independent of
        // the meeting/peer/SOS layers above — does not touch them.
        window.__festieSetMapData = function (markers, keepAll) {
          try {
            document.body.classList.toggle('festie-editor', !!keepAll);
            renderMapData(map, markers || [], keepAll);
          } catch (err) { post({ type: 'error', reason: 'mapdata-update' }); }
        };

        // Push zone polygons (a GeoJSON FeatureCollection + label anchors).
        // Independent of the meeting/peer/SOS/mapdata layers above.
        window.__festieSetZones = function (payload) {
          try {
            renderZones(map, payload || { collection: { type: 'FeatureCollection', features: [] }, labels: [] });
          } catch (err) { post({ type: 'error', reason: 'zones-update' }); }
        };

        // Push in-progress authoring vertices/corners (renders a dot per tap).
        // Independent of every other layer above; an empty array clears them.
        window.__festieSetDraftPoints = function (points) {
          try {
            renderDraftPoints(map, points || []);
          } catch (err) { post({ type: 'error', reason: 'draftpoints-update' }); }
        };

        // Push the georeferenced site-plan overlay (a null payload tears it down).
        // Independent of every other layer above.
        window.__festieSetSiteplan = function (payload) {
          try {
            renderSiteplan(map, payload || null);
          } catch (err) { post({ type: 'error', reason: 'siteplan-update' }); }
        };

        // RN-driven framing to explicit festival map-config bounds
        // ([[west,south],[east,north]] in GeoJSON [lng,lat]). Numeric, range-
        // checked on the RN side before injection. limitZoomOut: past one step out of this view the
        // stage names pile up on a thumbnail of the site.
        window.__festieFitBounds = function (west, south, east, north, limitZoomOut) {
          try {
            HOME = null; // the fit's own moveend must not measure against the old view
            fitTo(map, [[west, south], [east, north]], 17, 0);
            HOME = { center: map.getCenter(), zoom: map.getZoom() };
            checkAway(map);
            map.setMinZoom(limitZoomOut ? HOME.zoom - 1 : null);
          } catch (err) { post({ type: 'error', reason: 'fitbounds' }); }
        };
      } catch (err) {
        post({ type: 'error', reason: 'init-throw' });
      }
    }

    ${LOAD_MAPLIBRE}
  </script>
</body>
</html>`;
}

export interface MapPageDocument {
  /** Gives the ground and the hosts that the policy permits: the festival's own archive and its drawn plan. */
  mapConfig: FestivalMapConfig | null | undefined;
  /** The archive on this phone, or null. The page then reads it through `archive-range` messages. */
  savedArchive: { url: string } | null;
  /** The organizer's editor: every pin on its exact point, no groups. */
  exact: boolean;
  /** Only for the ground before the first picture. A later change goes through `setLook`, never through a new document. */
  openingTheme: ThemePreference;
}

/**
 * The document of the new festival map: the shared page (`@festie/shared/map/mapPage`, bundled by
 * scripts/vendor-map-page.mjs), hosted by lib/mapPageHost.ts.
 *
 * SECURITY: as with buildMapHtml, no name and no position is ever in this string. The page says `ready`, and all data
 * goes in through `mapPageScript` (lib/webviewBridge.ts). `readMapPageMessage` checks what comes back.
 */
export function buildMapPageHtml({ mapConfig, savedArchive, exact, openingTheme }: MapPageDocument): string {
  const source = groundSource(mapConfig);
  const ground = savedArchive ? { ...source, url: `pmtiles://${savedArchive.url}` } : source;
  const plan = extractSiteplan(mapConfig);
  const csp = contentPolicy(savedArchive ? null : pmtilesHost(mapConfig), plan && new URL(plan.imageUrl).hostname);
  const usePmtiles = ground.base === 'archive';
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <style>${MAPLIBRE_CSS_SRC}</style>
  ${usePmtiles ? `<script>${PMTILES_JS_SRC}</script>` : ''}
  ${maplibreChunks()}
  <style>
    html, body, #map { margin: 0; padding: 0; height: 100%; width: 100%; }
    body { background: ${MAP_INK[openingTheme].ground}; }
    /* Zoom buttons: 44px targets (maplibre ships 29px), only for a screen reader and the organizer editor. */
    .maplibregl-ctrl-group { display: none; }
    .festie-zoom-buttons .maplibregl-ctrl-group { display: block; margin: 0 0 ${spacing[3]}px; }
    .maplibregl-ctrl-group button { width: 44px; height: 44px; }
    /* maplibre ships them for a white ground, which Daylight keeps. */
    #map:not(.fm-day) .maplibregl-ctrl-group { background: ${colors.bg.elevated}; box-shadow: 0 0 0 1px ${DARK_CHROME.chipBorder}; }
    #map:not(.fm-day) .maplibregl-ctrl-group button + button { border-top: 1px solid ${DARK_CHROME.chipBorder}; }
    @media (forced-colors: none) { #map:not(.fm-day) .maplibregl-ctrl-group .maplibregl-ctrl-icon { filter: invert(1); } }
    /* The organizer's taps for a zone or a drawn plan, before there is enough of them to draw it. Above every mark. */
    .festie-draft-dot {
      width: 12px; height: 12px; border-radius: 50%; box-sizing: content-box;
      background: ${colors.accent.aqua}; border: 2px solid ${colors.text.onAccent}; z-index: 9; pointer-events: none;
    }
    .fm-day .festie-draft-dot { background: ${colorsDaylight.accent.aqua}; border-color: ${colorsDaylight.text.onAccent}; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>${MAP_PAGE_JS_SRC}</script>
  <script>
    var USE_PMTILES = ${usePmtiles};
    var SAVED_ARCHIVE_URL = ${safeJsonForScript(savedArchive ? savedArchive.url : null)};
    ${ARCHIVE_AND_POST}

    // Takes calls from React Native from now on, so the data can come while MapLibre still loads.
    var mapLibreIsHere = FestieMapPage.openMapPage(post, ${safeJsonForScript({ ground: { ...ground, saved: !!savedArchive }, exact })});
    function init(mod) {
      maplibregl = mod;
      if (!maplibregl || !maplibregl.Map) { post({ type: 'error', reason: 'no-maplibre' }); return; }
        ${REGISTER_PMTILES}
      mapLibreIsHere(maplibregl);
    }

    ${LOAD_MAPLIBRE}
  </script>
</body>
</html>`;
}
