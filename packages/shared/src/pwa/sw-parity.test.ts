import { describe, it, expect, vi } from 'vitest';
import {
  FESTIE_RUNTIME_CACHING,
  FESTIVAL_CATALOG_RE,
  WEATHER_RE,
  OFFLINE_MAP_CACHE,
  type RuntimeCachingRule,
} from './runtimeCaching';

// THE GATE (unification plan v2 §3.3).
//
// The cross-account cache boundary lives in the festival-catalog regex: the SW
// may URL-key cache the PUBLIC catalog, but must NEVER cache per-user paths
// (those are keyed by session cookie, so on a shared device an account switch
// would repaint the previous user's data). src/sw.ts (packages/web) imports
// FESTIE_RUNTIME_CACHING and registers a route per rule, so this test
// guards the real service worker — not a copy. If it fails, do NOT relax it: the
// boundary is a security property.

describe('SW cache boundary — festival catalog regex', () => {
  it('matches the public catalog endpoints', () => {
    expect(FESTIVAL_CATALOG_RE.test('/api/v1/festivals')).toBe(true);
    expect(FESTIVAL_CATALOG_RE.test('/api/v1/festivals/abc')).toBe(true);
  });

  it('REJECTS per-user and sub-resource paths (cross-account boundary)', () => {
    // Festival sub-resource that carries inline per-user pick state.
    expect(FESTIVAL_CATALOG_RE.test('/api/v1/festivals/abc/picks')).toBe(false);
    // The four per-user prefixes that must stay out of the URL-keyed cache.
    expect(FESTIVAL_CATALOG_RE.test('/api/v1/profiles/me')).toBe(false);
    expect(FESTIVAL_CATALOG_RE.test('/api/v1/crews')).toBe(false);
    expect(FESTIVAL_CATALOG_RE.test('/api/v1/auth/me')).toBe(false);
  });
});

describe('SW cache boundary — weather regex', () => {
  it('matches the public per-festival weather endpoint', () => {
    expect(WEATHER_RE.test('/api/v1/weather/abc')).toBe(true);
  });

  it('rejects the bare /weather path (no festival id)', () => {
    expect(WEATHER_RE.test('/api/v1/weather')).toBe(false);
    expect(WEATHER_RE.test('/api/v1/weather/')).toBe(false);
  });
});

describe('SW cache boundary — the SHIPPED matcher functions (not just the consts)', () => {
  // Exercise the actual urlPattern callables that workbox routes against, so a
  // matcher that referenced the wrong const, dropped the GET check, or inverted
  // the logic is caught — the consts above could be correct while the shipped
  // matcher is not.
  const m = (i: number) => FESTIE_RUNTIME_CACHING[i]!.urlPattern as (o: {
    url: URL;
    request: Request;
  }) => boolean;
  const call = (i: number, path: string, method = 'GET') =>
    m(i)({
      url: new URL(`https://festie.us${path}`),
      request: { method } as Request,
    });

  it('api-cache matcher caches the catalog, never per-user paths', () => {
    expect(call(0, '/api/v1/festivals')).toBe(true);
    expect(call(0, '/api/v1/festivals/abc')).toBe(true);
    expect(call(0, '/api/v1/festivals/abc/picks')).toBe(false);
    expect(call(0, '/api/v1/profiles/me')).toBe(false);
    expect(call(0, '/api/v1/crews')).toBe(false);
    // Non-GET (e.g. a pick mutation) must never hit the cache route.
    expect(call(0, '/api/v1/festivals', 'POST')).toBe(false);
  });

  it('weather-cache matcher matches per-festival weather GETs only', () => {
    expect(call(1, '/api/v1/weather/abc')).toBe(true);
    expect(call(1, '/api/v1/weather')).toBe(false);
    expect(call(1, '/api/v1/weather/abc', 'POST')).toBe(false);
  });

  it('art-cache matcher matches the public art hosts', () => {
    const art = FESTIE_RUNTIME_CACHING[2]!.urlPattern as (o: { url: URL }) => boolean;
    expect(art({ url: new URL('https://i.scdn.co/image/abc') })).toBe(true);
    expect(art({ url: new URL('https://art.festie.us/x.png') })).toBe(true);
    expect(art({ url: new URL('https://evil.example.com/x.png') })).toBe(false);
  });
});

describe('runtimeCaching config parity (vite.config.ts ↔ shared)', () => {
  it('has exactly eight rules', () => {
    expect(FESTIE_RUNTIME_CACHING).toHaveLength(8);
  });

  it('declares the expected cacheNames in order', () => {
    const names = FESTIE_RUNTIME_CACHING.map((r) => r.options?.cacheName);
    expect(names).toEqual(['api-cache', 'weather-cache', 'art-cache', 'google-fonts', 'offline-map-cache', 'siteplan-cache', undefined, 'assets-cache']);
  });

  it('declares the expected handlers in order', () => {
    const handlers = FESTIE_RUNTIME_CACHING.map((r) => r.handler);
    expect(handlers).toEqual([
      'StaleWhileRevalidate',
      'NetworkFirst',
      'CacheFirst',
      'CacheFirst',
      'CacheFirst',
      'CacheFirst',
      expect.any(Function),
      'CacheFirst',
    ]);
  });

  it('keeps the load-bearing per-rule options (timeouts + expiration)', () => {
    const byName = Object.fromEntries(
      FESTIE_RUNTIME_CACHING.map((r) => [r.options?.cacheName, r] as const),
    ) as Record<string, RuntimeCachingRule>;

    expect(byName['api-cache']!.options?.expiration).toEqual({
      maxEntries: 50,
      maxAgeSeconds: 60 * 60,
    });
    expect(byName['weather-cache']!.options?.networkTimeoutSeconds).toBe(4);
    expect(byName['weather-cache']!.options?.expiration).toEqual({
      maxEntries: 30,
      maxAgeSeconds: 60 * 60 * 6,
    });
    expect(byName['art-cache']!.options?.expiration).toEqual({
      maxEntries: 300,
      maxAgeSeconds: 60 * 60 * 24 * 30,
    });
    expect(byName['google-fonts']!.options?.expiration).toEqual({
      maxEntries: 10,
      maxAgeSeconds: 60 * 60 * 24 * 365,
    });
    expect(byName['assets-cache']!.options?.expiration).toEqual({
      maxEntries: 200,
      maxAgeSeconds: 60 * 60 * 24 * 30,
    });
  });
});

describe('SW offline map rule', () => {
  const rule = FESTIE_RUNTIME_CACHING[4];
  const match = (method: string, path: string) =>
    (rule!.urlPattern as (o: { url: URL; request: Request }) => boolean)({
      url: new URL(`https://festie.us${path}`),
      request: { method } as Request,
    });

  it('matches GET .pmtiles only', () => {
    expect(match('GET', '/uploads/basemaps/x.pmtiles')).toBe(true);
    expect(match('POST', '/uploads/basemaps/x.pmtiles')).toBe(false);
    expect(match('GET', '/api/v1/profiles/me')).toBe(false);
  });

  it('serves ranges from a whole-file 200', () => {
    expect(rule!.options?.rangeRequests).toBe(true);
    expect(rule!.options?.cacheName).toBe(OFFLINE_MAP_CACHE);
    expect(rule!.options?.cacheableResponse?.statuses).toEqual([200]);
  });
});

describe('SW matchers are self-contained', () => {
  // Matchers must not reference module constants: rebuilt from source text alone,
  // each one still has to run. generateSW once copied them into sw.js that way,
  // where a free reference threw and disabled that rule AND every rule after it.
  const rebuild = (fn: unknown) =>
    // eslint-disable-next-line no-new-func -- evaluating source text is the point: it mirrors sw.js
    new Function(`return (${String(fn)})`)() as (o: { url: URL; request: Request }) => boolean;
  const opts = (path: string) => ({
    url: new URL(`https://festie.us${path}`),
    request: { method: 'GET' } as Request,
  });

  it('every function matcher runs with no module scope', () => {
    for (const rule of FESTIE_RUNTIME_CACHING) {
      if (typeof rule.urlPattern !== 'function') continue;
      expect(() => rebuild(rule.urlPattern)(opts('/x'))).not.toThrow();
    }
  });

  it('rebuilt matchers agree with the exported boundary regexes', () => {
    for (const path of ['/api/v1/festivals', '/api/v1/festivals/abc', '/api/v1/festivals/abc/picks', '/api/v1/crews']) {
      expect(rebuild(FESTIE_RUNTIME_CACHING[0]!.urlPattern)(opts(path))).toBe(FESTIVAL_CATALOG_RE.test(path));
    }
    for (const path of ['/api/v1/weather/abc', '/api/v1/weather', '/api/v1/weather/']) {
      expect(rebuild(FESTIE_RUNTIME_CACHING[1]!.urlPattern)(opts(path))).toBe(WEATHER_RE.test(path));
    }
    expect(rebuild(FESTIE_RUNTIME_CACHING[4]!.urlPattern)(opts('/uploads/basemaps/x.pmtiles'))).toBe(true);
    expect(rebuild(FESTIE_RUNTIME_CACHING[5]!.urlPattern)(opts('/uploads/siteplans/x.webp'))).toBe(true);
    expect(rebuild(FESTIE_RUNTIME_CACHING[5]!.urlPattern)(opts('/uploads/avatars/x.webp'))).toBe(false);
  });
});

describe('SW offline navigation fallback', () => {
  // Rebuild from source text, as sw.js does, so a free reference fails here.
  const rebuild = <T,>(fn: unknown) => new Function(`return (${String(fn)})`)() as T; // eslint-disable-line no-new-func
  const rule = FESTIE_RUNTIME_CACHING[6]!;
  const matcher = rebuild<(o: { url: URL; request: Request }) => boolean>(rule.urlPattern);
  const nav = (mode: string) => matcher({ url: new URL('https://festie.us/terms'), request: { mode } as Request });

  it('matches navigations only', () => {
    expect(nav('navigate')).toBe(true);
    expect(nav('cors')).toBe(false);
  });

  it('serves precached offline.html when the network fails, never caching', async () => {
    const handler = rebuild<(o: { request: Request }) => Promise<Response>>(rule.handler);
    const offline = new Response('offline');
    const matchSpy = vi.fn().mockResolvedValue(offline);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    vi.stubGlobal('caches', { match: matchSpy });
    expect(await handler({ request: {} as Request })).toBe(offline);
    expect(matchSpy).toHaveBeenCalledWith('/offline.html', { ignoreSearch: true });
    vi.unstubAllGlobals();
  });

  it('passes the network response through when online', async () => {
    const handler = rebuild<(o: { request: Request }) => Promise<Response>>(rule.handler);
    const ok = new Response('ok');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok));
    expect(await handler({ request: {} as Request })).toBe(ok);
    vi.unstubAllGlobals();
  });
});

describe('SW hashed asset rule', () => {
  const rule = FESTIE_RUNTIME_CACHING[7]!;
  const match = (path: string, { method = 'GET', sameOrigin = true }: { method?: string; sameOrigin?: boolean } = {}) =>
    (rule.urlPattern as (o: { url: URL; request: Request; sameOrigin?: boolean }) => boolean)({
      url: new URL(`https://festie.us${path}`),
      request: { method } as Request,
      sameOrigin,
    });

  it('matches same-origin hashed js and css under /assets/', () => {
    expect(match('/assets/AdminUsers-C91D6AvB.js')).toBe(true);
    expect(match('/assets/index-DDJqLU2r.css')).toBe(true);
  });

  it('leaves every other request to its own rule', () => {
    expect(match('/assets/AdminUsers-C91D6AvB.js', { sameOrigin: false })).toBe(false);
    expect(match('/assets/AdminUsers-C91D6AvB.js', { method: 'POST' })).toBe(false);
    expect(match('/assets/nested/x.js')).toBe(false);
    expect(match('/assets/x.js.map')).toBe(false);
    expect(match('/api/v1/assets/x.js')).toBe(false);
    expect(match('/fonts/space-grotesk/space-grotesk.css')).toBe(false);
  });

  it('caches only a complete 200, so a 404 or an error page never lands in the cache', () => {
    expect(rule.handler).toBe('CacheFirst');
    expect(rule.options?.cacheableResponse?.statuses).toEqual([200]);
  });
});
