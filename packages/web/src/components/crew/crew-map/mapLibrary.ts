// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { MapLibre } from './mapDom';

// Each import of the engine names the parts that it uses, also to warm it. One import of the whole module puts back the
// popups, the globe button and the other parts that no map here has.

/** Loads the map engine, its stylesheet and its worker ahead of the first map open. */
export function warmMapLibre() {
  return Promise.all([
    import('maplibre-gl').then(({ Map }) => Map),
    import('maplibre-gl/dist/maplibre-gl.css'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url').then(({ default: workerUrl }) => fetch(workerUrl)),
  ]);
}

// addProtocol registers for the whole page, and maplibre-gl v6 is ESM-only, so its frozen namespace cannot carry a mark.
// This holds the running registration, not a flag: maps that mount at the same time wait for the same one.
let pmtilesRegistration: Promise<void> | null = null;

/** The map engine, ready to use: stylesheet, worker, and the reader for saved maps when `archive` is true. */
export async function loadMapLibre(archive: boolean): Promise<MapLibre> {
  const { Map, Marker, AttributionControl, addProtocol, setWorkerUrl, setWorkerCount } = await import('maplibre-gl');
  await import('maplibre-gl/dist/maplibre-gl.css');
  // v6 finds its worker at run time from `import.meta.url`, which no bundler can see, so without this every vector
  // source silently draws nothing. `?worker&url` makes Vite emit the worker.
  const { default: workerUrl } = await import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url');
  setWorkerUrl(workerUrl);
  // One worker, as MapLibre already uses outside Safari, where it starts up to three. WebKit gives only the first
  // of those its service worker; the others import the shared chunk from the network, so offline the map never loads.
  setWorkerCount(1);
  if (archive) {
    // A failed attempt clears itself. Offline the usual failure is a chunk that is missing from the service worker's
    // cache, and a kept failure would leave the saved map dead until a full reload.
    pmtilesRegistration ??= (async () => {
      const { Protocol } = await import('pmtiles');
      addProtocol('pmtiles', new Protocol().tile);
    })().catch((err: unknown) => {
      pmtilesRegistration = null;
      throw err;
    });
    await pmtilesRegistration;
  }
  return { Map, Marker, AttributionControl };
}
