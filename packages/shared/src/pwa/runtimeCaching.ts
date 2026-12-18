// Single source of truth for the web PWA service-worker runtimeCaching config.
//
// THE GATE: this file is the cross-account cache boundary. The web service worker
// (`packages/web/src/sw.ts`, built by VitePWA's injectManifest strategy) imports
// FESTIE_RUNTIME_CACHING and registers a route per rule, so the shipped service
// worker is built from THIS config — not a copy. `sw-parity.test.ts` guards it.
// Editing the cache rules in sw.ts directly is therefore impossible without it
// drifting from the gate; do it here.
//
// Why it lives in @festie/shared and not packages/web: the unification plan
// (v2 §3.3) moves the SW config here so web + mobile share one boundary
// definition. Mobile does not consume the runtimeCaching array at runtime, but
// the regex constants below are the shared contract for "what is safe to cache".
//
// IMPORTANT: do NOT import workbox-build's types here. workbox-build is a
// web-only build dependency; importing it would leak a web-only dep into shared
// (consumed by React Native). The rule shape is hand-written below as
// RuntimeCachingRule.

/**
 * The PUBLIC festival-catalog endpoints that are safe to URL-key cache:
 * `GET /api/v1/festivals` and `GET /api/v1/festivals/:id`.
 *
 * It deliberately REJECTS per-user / sub-resource paths
 * (`/festivals/:id/picks`, `/profiles/me`, `/crews`, `/auth/me`) — those are
 * keyed by session cookie and must never be served stale across an account
 * switch on a shared device. This regex is the cross-account boundary the gate
 * test asserts.
 */
export const FESTIVAL_CATALOG_RE = /^\/api\/v1\/festivals(\/[^/]+)?$/;

/**
 * The PUBLIC weather endpoint (`GET /api/v1/weather/:festivalId`). Weather keys
 * off the festival's coordinates, not the user, so URL-keyed caching is safe.
 */
export const WEATHER_RE = /^\/api\/v1\/weather\/[^/]+$/;

/** Cache name for a festival's offline PMTiles archive. */
export const OFFLINE_MAP_CACHE = 'offline-map-cache';

/**
 * Local structural type mirroring the subset of workbox-build's
 * `RuntimeCaching` shape that we use. Hand-written on purpose so shared does not
 * depend on the web-only `workbox-build` package (see file header). `vite-plugin-pwa`
 * accepts this structure directly.
 */
export interface RuntimeCachingRule {
  urlPattern: RegExp | ((opts: { url: URL; request: Request; sameOrigin?: boolean }) => boolean);
  handler:
    | 'StaleWhileRevalidate'
    | 'NetworkFirst'
    | 'CacheFirst'
    | 'NetworkOnly'
    | 'CacheOnly'
    | ((opts: { request: Request }) => Promise<Response>);
  options?: {
    cacheName?: string;
    networkTimeoutSeconds?: number;
    expiration?: { maxEntries?: number; maxAgeSeconds?: number };
    cacheableResponse?: { statuses?: number[] };
    rangeRequests?: boolean;
  };
}

/**
 * The runtimeCaching rules transcribed 1:1 from the (former) inline array
 * in `packages/web/vite.config.ts`. The comments preserve the load-bearing
 * rationale for each rule.
 */
export const FESTIE_RUNTIME_CACHING: RuntimeCachingRule[] = [
  {
    // Cache ONLY the public festival catalog (GET /festivals,
    // /festivals/:id) for offline schedule viewing. Per-user endpoints
    // (/auth, /profiles, /crews, /account) must never be cached —
    // StaleWhileRevalidate keys by URL only (ignores the session
    // cookie), so on a shared device an account switch would otherwise
    // repaint the previous user's data until the revalidate lands.
    // The regex stays inlined so the matcher is self-contained and a test can call it.
    urlPattern: ({ url, request }: { url: URL; request: Request }) =>
      request.method === 'GET' && /^\/api\/v1\/festivals(\/[^/]+)?$/.test(url.pathname),
    handler: 'StaleWhileRevalidate',
    options: {
      cacheName: 'api-cache',
      expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 },
      cacheableResponse: { statuses: [0, 200] },
    },
  },
  {
    // F5: cache the PUBLIC weather GET (/api/v1/weather/:festivalId) so a
    // downloaded festival shows its forecast offline. Weather is NOT
    // per-user (it keys off the festival's coords), so URL-keyed SW
    // caching is safe here — unlike /profiles or /crews, which stay in
    // zustand-persist. NetworkFirst with a short timeout: prefer fresh
    // data when online, fall back to the cached forecast when offline.
    urlPattern: ({ url, request }: { url: URL; request: Request }) =>
      request.method === 'GET' && /^\/api\/v1\/weather\/[^/]+$/.test(url.pathname),
    handler: 'NetworkFirst',
    options: {
      cacheName: 'weather-cache',
      networkTimeoutSeconds: 4,
      expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 6 },
      cacheableResponse: { statuses: [0, 200] },
    },
  },
  {
    // F5: CacheFirst for artist/album art (Spotify CDNs + our app art
    // host). These are immutable, content-addressed PUBLIC images — once
    // cached they render offline on set cards / detail panels. Bounded to
    // ~300 entries so the cache can't grow unbounded on a big lineup.
    urlPattern: ({ url }: { url: URL }) =>
      /(^|\.)scdn\.co$/.test(url.hostname) ||
      /(^|\.)spotifycdn\.com$/.test(url.hostname) ||
      url.hostname === 'art.festie.us',
    handler: 'CacheFirst',
    options: {
      cacheName: 'art-cache',
      expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 },
      cacheableResponse: { statuses: [0, 200] },
    },
  },
  {
    urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
    handler: 'CacheFirst',
    options: {
      cacheName: 'google-fonts',
      expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
    },
  },
  {
    // T29: a festival's offline PMTiles archive. The web card stores the WHOLE
    // file here (one cache.put); pmtiles then reads it with Range requests, and
    // rangeRequests slices the cached 200 into 206s offline. A Range miss is a 206
    // from the network, which statuses [200] keeps out of the cache.
    urlPattern: ({ url, request }: { url: URL; request: Request }) =>
      request.method === 'GET' && url.pathname.endsWith('.pmtiles'),
    handler: 'CacheFirst',
    options: { cacheName: OFFLINE_MAP_CACHE, rangeRequests: true, cacheableResponse: { statuses: [200] } },
  },
  {
    // A festival's site-plan overlay image (immutable, content-addressed), so the
    // official festival map still draws over the basemap offline.
    urlPattern: ({ url, request }: { url: URL; request: Request }) =>
      request.method === 'GET' && url.pathname.startsWith('/uploads/siteplans/'),
    handler: 'CacheFirst',
    options: {
      cacheName: 'siteplan-cache',
      expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 30 },
      cacheableResponse: { statuses: [200] },
    },
  },
  {
    // Offline fallback for navigations the SPA shell does not cover (legal,
    // support, /f/, /join/ and other navigateFallbackDenylist paths). Workbox
    // registers the NavigationRoute first, so only denylisted navigations reach
    // this rule. Network only: nothing is cached, so no cross-account risk. On
    // failure, serve the precached offline.html (revision query ignored).
    urlPattern: ({ request }: { url: URL; request: Request }) => request.mode === 'navigate',
    handler: ({ request }: { request: Request }) =>
      fetch(request).catch(async () => {
        const offline = await caches.match('/offline.html', { ignoreSearch: true });
        return offline ?? Response.error();
      }),
  },
  {
    // Hashed build assets the precache leaves out (the admin-only chunks, see globIgnores in
    // vite.config.ts). The file name carries a content hash, so a cached copy is never stale and
    // the first online use keeps it for later. The precache route is registered first, so this
    // rule only sees assets that are not precached. A missing chunk answers 404, which stays out.
    // sameOrigin comes from workbox; the rule never touches a cross-origin /assets/ path.
    urlPattern: ({ url, request, sameOrigin }: { url: URL; request: Request; sameOrigin?: boolean }) =>
      sameOrigin === true && request.method === 'GET' && /^\/assets\/[^/]+\.(?:js|css)$/.test(url.pathname),
    handler: 'CacheFirst',
    options: {
      cacheName: 'assets-cache',
      expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
      cacheableResponse: { statuses: [200] },
    },
  },
];
