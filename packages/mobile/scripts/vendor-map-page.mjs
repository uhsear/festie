#!/usr/bin/env node
// Regenerate vendor/mapPage.ts: the shared festival map page with its phone host (lib/mapPageHost.ts), as one script
// that lib/mapDocument.ts inlines into the WebView document. Function text does not survive Hermes, so the page
// cannot be taken from the app's own code with fn.toString().
//
// Run it after each change to lib/mapPageHost.ts, packages/shared/src/map or a helper they import:
//   node packages/mobile/scripts/vendor-map-page.mjs
//
// lib/mapDocument.test.ts compares only the hash of the sources, because the mobile CI job has no esbuild: it comes
// from the repo root (`npm ci`).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(mobile, '..', '..');
const { buildSync } = createRequire(join(repo, 'package.json'))('esbuild');

const { outputFiles, metafile } = buildSync({
  absWorkingDir: repo,
  entryPoints: ['packages/mobile/lib/mapPageHost.ts'],
  bundle: true,
  write: false,
  metafile: true,
  minify: true,
  format: 'iife',
  globalName: 'FestieMapPage',
  target: 'es2022',
  charset: 'ascii',
  legalComments: 'none',
  tsconfigRaw: {},
});
const js = outputFiles[0].text.trim();

const files = Object.keys(metafile.inputs);
const foreign = files.filter((file) => !/^packages\/(mobile\/lib|shared\/src)\//.test(file));
if (foreign.length) throw new Error(`The map page may import only our own code, not ${foreign.join(', ')}`);
// Each of these would break the inline script that hosts the bundle, or the document's policy.
for (const [name, bad] of [
  ['eval', /\beval\b|new Function/],
  ['a closing script or style tag', /<\/(script|style)/i],
  ['an HTML comment', /<!--/],
  ['a character outside ASCII', /[^\x20-\x7e\n]/],
]) {
  if (bad.test(js)) throw new Error(`The map page contains ${name}; it cannot go into the document`);
}

// This script is a source too: another option gives another bundle.
const sources = [...files, 'packages/mobile/scripts/vendor-map-page.mjs'].sort();
const hash = createHash('sha256');
for (const file of sources) hash.update(readFileSync(join(repo, file), 'utf8').replaceAll('\r\n', '\n'));

const out = `// GENERATED FILE - DO NOT EDIT BY HAND.
// Produced by scripts/vendor-map-page.mjs from the sources below. lib/mapDocument.test.ts fails when they change
// without a new run.

/** From the repo root, in the order of the hash. */
export const MAP_PAGE_SOURCES = ${JSON.stringify(sources, null, 2).replaceAll('"', "'")};

/** SHA-256 of all of them. */
export const MAP_PAGE_HASH = '${hash.digest('hex')}';

/** One classic script. It defines the global FestieMapPage with openMapPage(post, config). */
export const MAP_PAGE_JS_SRC = ${JSON.stringify(js)};
`;
writeFileSync(join(mobile, 'vendor', 'mapPage.ts'), out);
console.log(`vendored ${files.length} files -> vendor/mapPage.ts (${js.length} bytes)`);
