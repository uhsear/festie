/// <reference lib="webworker" />
// The service worker, built by VitePWA's injectManifest strategy. It does what the former generateSW config did:
// precache the build, serve the SPA shell for client-routed navigations, register FESTIE_RUNTIME_CACHING, load
// push-sw.js, and update at once. The one change is the install step: workbox fetches its precache entries one at a
// time, so this worker runs the same per-entry fetch a few at a time (see sw/installPool.ts).
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { PrecacheController, PrecacheRoute, cleanupOutdatedCaches, type PrecacheEntry } from 'workbox-precaching';
import { RangeRequestsPlugin } from 'workbox-range-requests';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, CacheOnly, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { FESTIE_RUNTIME_CACHING } from '@festie/shared/pwa/runtimeCaching';
import { NAVIGATE_FALLBACK_DENYLIST } from '../chunking';
import { runLimited } from './sw/installPool';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<PrecacheEntry | string> };

self.importScripts('push-sw.js');
void self.skipWaiting();
clientsClaim();

const manifest = self.__WB_MANIFEST;
const precache = new PrecacheController();
precache.addToCacheList(manifest);
self.addEventListener('install', (event) => {
  event.waitUntil(installPrecache(event));
});
self.addEventListener('activate', precache.activate);

// Mirrors PrecacheController.install: the same request per entry (cache 'reload' when the entry has a revision,
// 'default' for hashed files), the same integrity and cache key, and a failed entry fails the install.
function installPrecache(event: ExtendableEvent) {
  const tasks = [...precache.getURLsToCacheKeys()].map(([url, cacheKey]) => () => {
    const request = new Request(url, {
      integrity: precache.getIntegrityForCacheKey(cacheKey),
      cache: cacheKey === url ? 'default' : 'reload',
      credentials: 'same-origin',
    });
    return Promise.all(precache.strategy.handleAll({ params: { cacheKey }, request, event }));
  });
  return runLimited(tasks);
}

registerRoute(new PrecacheRoute(precache, {}));
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(precache.createHandlerBoundToURL('index.html'), { denylist: NAVIGATE_FALLBACK_DENYLIST }));

for (const { urlPattern, handler, options = {} } of FESTIE_RUNTIME_CACHING) {
  if (typeof handler === 'function') {
    registerRoute(urlPattern, handler, 'GET');
    continue;
  }
  const { cacheName, networkTimeoutSeconds, expiration, cacheableResponse, rangeRequests } = options;
  const plugins = [
    ...(rangeRequests ? [new RangeRequestsPlugin()] : []),
    ...(expiration ? [new ExpirationPlugin(expiration)] : []),
    ...(cacheableResponse ? [new CacheableResponsePlugin(cacheableResponse)] : []),
  ];
  const strategy = { cacheName, plugins };
  const route =
    handler === 'NetworkFirst'
      ? new NetworkFirst({ ...strategy, networkTimeoutSeconds })
      : handler === 'StaleWhileRevalidate'
        ? new StaleWhileRevalidate(strategy)
        : handler === 'CacheFirst'
          ? new CacheFirst(strategy)
          : handler === 'CacheOnly'
            ? new CacheOnly(strategy)
            : new NetworkOnly(strategy);
  registerRoute(urlPattern, route, 'GET');
}
