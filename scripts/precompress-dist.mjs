// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Brotli precompression of the hashed web build output.
 *
 * Runs after `vite build` (see the @festie/web `build` script). It writes `<file>.br` next to every
 * hashed `assets/**\/*.{js,css}` file at quality 11, so the origin static handler in lib/middleware.ts
 * can serve it without compressing per request. Only hashed files qualify: their names change with
 * their content. Anything that rewrites a hashed file after this step (Sentry debug-id inject in
 * scripts/ci/sentry-sourcemaps.mjs) must run this again, or the `.br` goes stale. A rerun replaces
 * every `.br`, and removes one whose file no longer shrinks. Files that do not shrink, and files
 * under the compression threshold, get no `.br` and fall back to the dynamic compression middleware.
 *
 * Usage: node scripts/precompress-dist.mjs [distDir]   (default: packages/web/dist next to this script)
 */
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';

const brotli = promisify(brotliCompress);
const MIN_BYTES = 1024; // matches the compression middleware threshold
const HASHED_ASSET = /\.(js|css)$/;

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

/** Writes `.br` files for hashed assets under `<distDir>/assets`. Returns the files written. */
export async function precompressDist(distDir) {
  const files = [];
  for await (const file of walk(path.join(distDir, 'assets'))) {
    if (HASHED_ASSET.test(file)) files.push(file);
  }
  const written = [];
  // Batches keep libuv's four-thread pool busy without queuing 140 buffers at once.
  for (let i = 0; i < files.length; i += 8) {
    await Promise.all(
      files.slice(i, i + 8).map(async (file) => {
        const source = await readFile(file);
        if (source.length < MIN_BYTES) return rm(`${file}.br`, { force: true });
        const packed = await brotli(source, {
          params: {
            [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
            [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
            [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
          },
        });
        if (packed.length >= source.length) return rm(`${file}.br`, { force: true });
        await writeFile(`${file}.br`, packed);
        written.push(file);
      }),
    );
  }
  return written;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const distDir = path.resolve(process.argv[2] ?? fileURLToPath(new URL('../packages/web/dist', import.meta.url)));
  const written = await precompressDist(distDir);
  console.log(`precompress ok: ${written.length} brotli files in ${distDir}`);
}
