import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { visualizer } from 'rollup-plugin-visualizer';
import { colors } from '@festie/shared/tokens/colors';
import path from 'path';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { LOADED_WITH_ENTRY, SHARED_SIDE_EFFECT_FREE } from './chunking';
import { dropUnusedMapRules } from './mapCss';
import { dropQrCanvas } from './qrSvgOnly';
import { adminOnlyUrls } from './swPrecache';

// Build id for the Account version line and the Sentry release. Vitest keeps 'dev'.
function buildId(): string {
  if (process.env.VITE_APP_VERSION) return process.env.VITE_APP_VERSION;
  if (process.env.VITEST) return 'dev';
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev';
  } catch {
    return 'dev';
  }
}

// P-30: maplibre-gl.mjs and maplibre-gl-worker.mjs both import maplibre-gl-shared.mjs. The main build and the
// ?worker&url build each bundled their own copy (117 KB gz twice). Emit the file once, untouched, and make both
// builds import it by URL: the browser fetches it once, and the module worker reads it from the HTTP cache.
// The name ends in .js so the service worker glob still precaches it. Needs base '/'.
const MAPLIBRE_SHARED_SRC = path.resolve(__dirname, 'node_modules/maplibre-gl/dist/maplibre-gl-shared.mjs');
const maplibreSharedSource = readFileSync(MAPLIBRE_SHARED_SRC);
const MAPLIBRE_SHARED_FILE = `assets/maplibre-gl-shared-${createHash('sha256').update(maplibreSharedSource).digest('base64url').slice(0, 8)}.js`;
function maplibreSharedOnce(emit: boolean): Plugin {
  return {
    name: 'festie:maplibre-shared-once',
    enforce: 'pre',
    apply: 'build', // the dev server pre-bundles maplibre-gl, so it needs no emitted file
    resolveId(source, importer) {
      if (!importer || !/maplibre-gl-shared\.mjs$/.test(source)) return null;
      if (!/[\\/]maplibre-gl[\\/]dist[\\/]maplibre-gl(-worker)?\.mjs$/.test(importer)) return null;
      return { id: `/${MAPLIBRE_SHARED_FILE}`, external: true };
    },
    generateBundle() {
      if (emit) this.emitFile({ type: 'asset', fileName: MAPLIBRE_SHARED_FILE, source: maplibreSharedSource });
    },
  };
}

// The library's own stylesheet, without the rules for the controls the map does not have (see mapCss.ts).
function maplibreCssInUse(): Plugin {
  return {
    name: 'festie:maplibre-css-in-use',
    enforce: 'pre',
    transform: (code, id) => (/[\\/]maplibre-gl\.css$/.test(id) ? { code: dropUnusedMapRules(code), map: null } : null),
  };
}

// The QR code library without the component the app does not use (see qrSvgOnly.ts).
function qrSvgOnly(): Plugin {
  return {
    name: 'festie:qr-svg-only',
    apply: 'build', // the dev server pre-bundles the library, so size does not matter there
    transform: (code, id) => (/[\\/]qrcode\.react[\\/]lib[\\/]esm[\\/]index\.js$/.test(id) ? { code: dropQrCanvas(code), map: null } : null),
  };
}

const SHARED_SRC = /[\\/]packages[\\/]shared[\\/]src[\\/]/;

// Android long-press shortcut menu: without icons it shows generic glyphs.
const shortcutIcons = [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }];

export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(buildId()),
  },
  worker: { format: 'es', plugins: () => [maplibreSharedOnce(false)] },
  build: {
    chunkSizeWarningLimit: 600,
    target: 'es2022',
    modulePreload: {
      // The engine imports the shared file by URL, which Vite's preload list cannot see. Without this the browser
      // finds it only after the engine chunk arrives, one round trip later.
      resolveDependencies: (filename, allDeps, { hostType }) => {
        // index.html must list every file of the first load; a script loads after them.
        const deps = hostType === 'js' ? allDeps.filter((dep) => !LOADED_WITH_ENTRY.test(dep)) : allDeps;
        return /^assets\/maplibre-gl-[\w-]+\.js$/.test(filename) && !deps.includes(MAPLIBRE_SHARED_FILE) ? [...deps, MAPLIBRE_SHARED_FILE] : deps;
      },
    },
    cssCodeSplit: true,
    // Hidden maps exist only for the deploy build (scripts/deploy/deploy.py sets FESTIE_WEB_SOURCEMAPS=1),
    // which uploads them with scripts/ci/sentry-sourcemaps.mjs and then deletes them from dist/. The token
    // alone is not enough: it lives in a login shell that rollback and staging builds share.
    sourcemap: process.env.FESTIE_WEB_SOURCEMAPS === '1' && process.env.SENTRY_AUTH_TOKEN ? 'hidden' : false,
    rolldownOptions: {
      // Without this, the shared barrel keeps every shared module as a side-effect import of festie-shared,
      // so lazy-only code loads on first paint (see chunking.ts).
      treeshake: { moduleSideEffects: [{ test: SHARED_SIDE_EFFECT_FREE, sideEffects: false }] },
      output: {
        // Split the vendor bundle into logical chunks so the 697 KB index chunk
        // becomes a small shell + cacheable vendor groups. Parallel HTTP/2 load
        // plus cache longevity (react-core rarely changes; export-tools only
        // loads on Share/Export tap). Matches the bundle-viz treemap groupings.
        // Rolldown's legacy manualChunks always pulls a captured module's whole
        // dependency tree into its chunk, which dragged the admin-only lineup tools
        // into festie-shared. codeSplitting groups can turn that off.
        codeSplitting: {
          includeDependenciesRecursively: false,
          // tags: ['$initial'] limits a group to modules the entry reaches by static import. Code that only a dynamic
          // import reaches (the socket client, Sentry) then stays in its own lazy chunk, and
          // the first-paint groups no longer import back into the entry, which was a festie-shared to data to index cycle.
          groups: [
            // One chunk for @festie/shared instead of ~15 tiny shared chunks: the
            // entry needs nearly all of it, and each chunk was its own
            // modulepreload request (37 -> 12 on first load, FCP -0.5s in Lighthouse).
            { name: 'festie-shared', test: SHARED_SRC, tags: ['$initial'], priority: 10 },
            { name: 'react-core', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 9 },
            // Only the router uses use-sync-external-store. Alone it was one more request on first load.
            { name: 'router', test: /@tanstack|use-sync-external-store/, tags: ['$initial'], priority: 8 },
            { name: 'data', test: /zustand|socket\.io|engine\.io|@socket\.io/, tags: ['$initial'], priority: 7 },
            // motion re-exports framer-motion, motion-dom and motion-utils. Left out, they formed a
            // separate chunk that imported ui-motion while ui-motion imported it: a cycle that threw
            // "ie is not iterable" at load and left the app on "Loading Festie…".
            { name: 'ui-motion', test: /@radix-ui|[\\/](framer-)?motion(-dom|-utils)?[\\/]|@use-gesture/, tags: ['$initial'], priority: 6 },
            { name: 'icons', test: /lucide-react/, tags: ['$initial'], priority: 5 },
            { name: 'export-tools', test: /html-to-image/, priority: 4 },
            { name: 'telemetry', test: /@sentry|web-vitals|workbox/, tags: ['$initial'], priority: 3 },
            // The other icons that two lazy pages share: one file of 4 KB. Each was a file of its own, up to 19 for one page.
            { name: 'icons-late', test: /lucide-react/, minShareCount: 2, priority: 1 },
          ],
        },
      },
    },
  },
  plugins: [
    maplibreSharedOnce(true),
    maplibreCssInUse(),
    qrSvgOnly(),
    react(),
    tailwindcss(),
    process.env.ANALYZE && visualizer({ open: true, gzipSize: true, brotliSize: true }),
    VitePWA({
      registerType: 'autoUpdate',
      // Deferred, so the SW registration script never blocks first paint.
      injectRegister: 'script-defer',
      // globPatterns already matches the icons; the default would list them twice.
      includeManifestIcons: false,
      manifest: {
        name: 'Festival Planner · Festie',
        short_name: 'Festie',
        description: 'Plan your festival schedule with your crew',
        id: '/',
        categories: ['entertainment', 'music', 'social'],
        theme_color: colors.bg.primary,
        background_color: colors.bg.primary,
        display: 'standalone',
        start_url: '/',
        scope: '/',
        lang: 'en',
        dir: 'ltr',
        orientation: 'any',
        shortcuts: [
          { name: 'Picks', url: '/picks', icons: shortcutIcons },
          { name: 'Now & Next', url: '/festival-mode', icons: shortcutIcons },
          { name: 'Crew', url: '/crew', icons: shortcutIcons },
        ],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // injectManifest: src/sw.ts is the worker (workbox's install loop is sequential, so it installs a few entries at a time).
      // It registers the @festie/shared/pwa/runtimeCaching rules, the single source for the cache boundary.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: {
        // A classic worker: push-sw.js loads with importScripts, which a module worker forbids.
        rollupFormat: 'iife',
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Only link-preview crawlers fetch the share image, and the browser's own app install step fetches the
        // 512 px icons itself; keep them out of the install-time precache.
        globIgnores: ['og-image.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'],
        // Admin and organizer chunks need the API, so they skip the install-time precache (see swPrecache.ts); the
        // assets-cache rule caches each on first online use.
        manifestTransforms: [
          (entries) => {
            const readText = (url: string) => {
              try {
                return readFileSync(path.resolve(__dirname, 'dist', url), 'utf8');
              } catch {
                return undefined;
              }
            };
            const dropped = adminOnlyUrls(entries, readText);
            return { manifest: entries.filter((entry) => !dropped.has(entry.url)), warnings: [] };
          },
        ],
        // offline.html lives in the repo-root public/ (server-served), not in this
        // build's dist, so precache it explicitly. The catch rule in
        // @festie/shared/pwa/runtimeCaching serves it when a denylisted navigation fails offline.
        additionalManifestEntries: [
          {
            url: '/offline.html',
            revision: createHash('md5').update(readFileSync(path.resolve(__dirname, '../../public/offline.html'))).digest('hex'),
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@festie/shared': path.resolve(__dirname, '../shared/src'),
      // The router asks for the variant that carries a stand-in for React before 18. With React's own hook present the
      // stand-in never runs, so take the variant without it. The rest of the two files is the same.
      'use-sync-external-store/shim/with-selector': 'use-sync-external-store/with-selector',
      // The reader for saved maps. The package's built file is for old browsers and keeps every part, so the build takes its
      // source, which leaves out what the map does not use.
      pmtiles: path.resolve(__dirname, './node_modules/pmtiles/src/index.ts'),
      fflate: path.resolve(__dirname, './noFflate.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_URL || 'http://127.0.0.1:4000',
        changeOrigin: true,
        // Rewrite Origin header so Express CSRF check doesn't reject dev server origin
        headers: { Origin: 'http://127.0.0.1:4000' },
        // Strip Secure flag from cookies so they work over HTTP in dev
        cookieDomainRewrite: '',
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            const sc = proxyRes.headers['set-cookie'];
            if (sc) {
              proxyRes.headers['set-cookie'] = (Array.isArray(sc) ? sc : [sc]).map((c) =>
                c.replace(/;\s*Secure/gi, '').replace(/;\s*SameSite=Strict/gi, '; SameSite=Lax'),
              );
            }
          });
        },
      },
      // Friend picks read /s/<ref>/json from the page's own origin; without this the dev server answers with the SPA shell.
      '^/s/[^/]+/json$': {
        target: process.env.VITE_API_URL || 'http://127.0.0.1:4000',
        changeOrigin: true,
        headers: { Origin: 'http://127.0.0.1:4000' },
      },
      '/socket.io': {
        target: process.env.VITE_API_URL || 'http://127.0.0.1:4000',
        changeOrigin: true,
        ws: true,
        headers: { Origin: 'http://127.0.0.1:4000' },
      },
    },
  },
});
