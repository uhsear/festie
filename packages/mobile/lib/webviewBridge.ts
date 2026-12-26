// webviewBridge — mobile-LOCAL, framework-free helpers for the OfflineMap
// WebView transport. Extracted from components/OfflineMap.tsx so the two
// highest-blast-radius pure functions (the script serializer + the host
// allowlist) can be unit-tested in isolation without mounting the WebView or
// any native module.
//
// No React, no react-native, no WebView imports — keep this importable from a
// plain Jest test.

import type { FestivalMapPage, MapPageOptions } from '@festie/shared/map/mapPage';
import { OPENFREEMAP_HOST } from '@festie/shared/utils';

// U+2028 / U+2029 are valid whitespace in JSON output but are literal line
// terminators inside a JS string literal — they must be \u-escaped before the
// JSON is spliced into the WebView's JS context. Built from char codes so this
// source file stays plain-ASCII.
const LS_RE = new RegExp(String.fromCharCode(0x2028), 'g');
const PS_RE = new RegExp(String.fromCharCode(0x2029), 'g');

/**
 * Context-aware serializer for values pushed INTO the WebView's JS context via
 * injectJavaScript. `JSON.stringify` alone is NOT safe to splice into a script
 * context: it does not escape `<` (so a `</script>`-style payload could break
 * out if the result were ever placed in an inline <script>), nor the JS line
 * terminators U+2028 / U+2029 (which are literal newlines inside a JS string
 * and would produce a syntax error / injection seam). We escape all three to
 * `\uXXXX` so the result is safe in both JS-string and HTML contexts. This is
 * the single hardened transport for ALL user-controlled pin/peer/SOS data
 * (security-review-2026-06-06 H3 + L6).
 */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(LS_RE, '\\u2028').replace(PS_RE, '\\u2029');
}

/**
 * Hosts permitted for in-WebView resource/navigation loads. Anything else is
 * blocked (default-deny), mirroring the hardened Spotify embed WebView. The
 * MapLibre runtime is vendored into the app and inlined into the document (see
 * lib/mapDocument.ts), so unpkg.com is NO LONGER permitted here — the only
 * baked-in host left is the OpenFreeMap basemap host (`OPENFREEMAP_HOST`, which
 * serves the style, tiles, glyphs and sprites). It is matched by strict
 * equality, so lookalikes such as `tiles.openfreemap.org.evil.com` or
 * `eviltiles.openfreemap.org` never match.
 *
 * Phase 3A: a festival MAY carry an offline PMTiles vector basemap, whose archive
 * is byte-range fetched over HTTPS from a per-festival host. That host is NOT
 * baked in here (it's config-driven, admin-controlled, and validated https
 * upstream); the renderer passes it in via `extraHost` so the allowlist permits
 * EXACTLY that one origin and nothing more — default-deny is preserved. The host
 * is compared by strict equality (no wildcard), so only the configured origin
 * (and the static basemap host) can ever load.
 *
 * Phase 4B: `extraHost` may be an ARRAY so the renderer can permit BOTH the
 * basemap host AND the georeferenced site-plan image host (each config-driven,
 * admin-controlled, validated https upstream). Each is matched by strict
 * equality; a single string is still accepted for backward compatibility.
 */
export function isAllowedMapHost(host: string, extraHost?: string | string[] | null): boolean {
  if (host === OPENFREEMAP_HOST) return true;
  // The festival's configured host(s) (PMTiles basemap / site-plan image), when
  // present. Strict equality only — no wildcard. Empty strings never match.
  if (!extraHost) return false;
  const list = Array.isArray(extraHost) ? extraHost : [extraHost];
  return list.some((h) => !!h && host === h);
}

// ── Authoring mode (Phase D) ────────────────────────────────────────────────
//
// The admin festival-map editor reuses the SAME WebView map document as the
// crew map, switched into an "authoring" mode where a single map tap reports a
// coordinate back to RN (so the editor can place/move a stage pin or drop an
// amenity). Authoring REUSES the existing one-shot tap path (the `map-longpress`
// message): the editor arms placement via `__festieSetPlacement(true)` exactly
// like the meeting-point drop, then receives `{type:'map-longpress', latitude,
// longitude}`. `__festieSetAuthoring(mode)` only flips a cosmetic cursor/affordance
// flag in the document — it does NOT introduce a second tap channel, weaken the
// CSP, the host allowlist, or the safeJsonForScript transport. All values pushed
// into the document still go through safeJsonForScript.

/** Authoring sub-modes the editor can put the map document into. */
export type AuthoringMode = 'off' | 'stage' | 'amenity' | 'zone' | 'siteplan';

/** True for one of the recognized authoring sub-modes. */
export function isAuthoringMode(value: unknown): value is AuthoringMode {
  return (
    value === 'off' || value === 'stage' || value === 'amenity' || value === 'zone' || value === 'siteplan'
  );
}

/**
 * Build the `injectJavaScript` snippet that flips the document's authoring mode.
 * The mode string is validated + whitelisted here (never interpolated raw), so a
 * caller can't splice arbitrary JS through this path; an unknown value coerces to
 * 'off'. Returns a statement ending in `true;` (react-native-webview requires the
 * injected script to evaluate to a truthy value to avoid a warning).
 */
export function buildSetAuthoringScript(mode: AuthoringMode): string {
  const safe: AuthoringMode = isAuthoringMode(mode) ? mode : 'off';
  return `window.__festieSetAuthoring && window.__festieSetAuthoring(${JSON.stringify(safe)}); true;`;
}

// ── The new festival map (buildMapPageHtml) ─────────────────────────────────
//
// 1. The page says `ready`: it takes calls. MapLibre still loads.
// 2. Answer with `start`, once for each `ready`. Then send only what changes.
// 3. The page says `drawn` when the first picture is on the screen. Only then is the load window over.

export type MapPageStart = Pick<MapPageOptions, 'marks' | 'home' | 'covers' | 'theme' | 'textScale'>;

type PageMethod =
  | 'set'
  | 'live'
  | 'covers'
  | 'setLook'
  | 'heading'
  | 'lowPower'
  | 'credit'
  | 'show'
  | 'goHome'
  | 'keepView'
  | 'back'
  | 'retry'
  | 'focus';

/** What the app may ask of the page. The methods of the shared page keep their names; mapPageHost.ts answers all. */
export type MapPageCalls = {
  [Name in PageMethod]: (...args: Parameters<FestivalMapPage[Name]>) => void;
} & {
  start(input: MapPageStart): void;
  /** For a screen reader and for the organizer's editor. */
  zoomButtons(on: boolean): void;
};

/** One call as a script for `injectJavaScript`. All data goes through safeJsonForScript. */
export function mapPageScript<Name extends keyof MapPageCalls>(call: Name, ...args: Parameters<MapPageCalls[Name]>): string {
  // JSON has no undefined, and an argument that is left out must stay so.
  const list = args.map((arg: unknown) => (arg === undefined ? 'undefined' : safeJsonForScript(arg))).join(', ');
  return `window.__festie && window.__festie.${call}(${list}); true;`;
}

export type MapPageMessage =
  | { type: 'ready' | 'drawn' | 'empty' }
  /** False: "Streets need signal". */
  | { type: 'streets'; on: boolean }
  /** True once the camera left the festival's own view. */
  | { type: 'away'; away: boolean }
  /** A tap on a mark: give both to `viewForPick`. The ids only name something; show the store's data for it. */
  | { type: 'pick'; ids: string[]; kind: string }
  | { type: 'placement'; on: boolean }
  /** The coordinate of a tap while placement was armed. */
  | { type: 'map-longpress'; latitude: number; longitude: number }
  | { type: 'archive-range'; id: number; nonce: string; offset: number; length: number }
  /** `fatal`: there is no map. Otherwise one call failed and the map stays. */
  | { type: 'error'; reason: string; fatal: boolean };

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Checks a message from the page. It is untrusted: whatever does not have exactly this shape is null. */
export function readMapPageMessage(data: string): MapPageMessage | null {
  let m: Record<string, unknown>;
  try {
    m = Object(JSON.parse(data));
  } catch {
    return null;
  }
  switch (m.type) {
    case 'ready':
    case 'drawn':
    case 'empty':
      return { type: m.type };
    case 'streets':
    case 'placement':
      return typeof m.on === 'boolean' ? { type: m.type, on: m.on } : null;
    case 'away':
      return typeof m.away === 'boolean' ? { type: 'away', away: m.away } : null;
    case 'pick': {
      const { ids, kind } = m;
      const named = Array.isArray(ids) && ids.length > 0 && ids.every((id): id is string => typeof id === 'string');
      return named && typeof kind === 'string' ? { type: 'pick', ids, kind } : null;
    }
    case 'map-longpress': {
      const { latitude, longitude } = m;
      return isNumber(latitude) && isNumber(longitude) ? { type: 'map-longpress', latitude, longitude } : null;
    }
    case 'archive-range': {
      const { id, nonce, offset, length } = m;
      // Both go back into a script, so they must be exactly what the page makes.
      if (!Number.isSafeInteger(id) || typeof nonce !== 'string' || !/^[0-9a-z]{1,64}$/.test(nonce)) return null;
      return isNumber(offset) && isNumber(length) ? { type: 'archive-range', id: id as number, nonce, offset, length } : null;
    }
    case 'error': {
      const reason = String(m.reason);
      return { type: 'error', reason, fatal: reason === 'no-maplibre' || reason === 'init-throw' };
    }
    default:
      return null;
  }
}
