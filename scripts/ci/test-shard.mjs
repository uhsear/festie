// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Runs one CI shard of the backend suite under c8.
// Usage: node scripts/ci/test-shard.mjs <shard> <total>
// Files are split greedily by measured run time (scripts/ci/test-durations.json,
// per-file milliseconds summed from the top-level spec lines of a CI run's
// shard logs), so every shard gets a similar load and every file lands in
// exactly one shard. A file missing from the JSON is weighed at the median of
// the known durations; refresh the JSON from a recent run when shards drift.
// Each shard runs CONCURRENCY files at once through scripts/test-parallel.mjs: every file gets its own
// copy of the test database and its own Redis db slot. TEST_SHARD_CONCURRENCY overrides the count.
// The coverage floors are checked once, on the merged report, by the `test` job.

import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { failedTests } from './tap-failures.mjs';

// Startup cost of one node --test child, added to every file's measured time.
const FILE_OVERHEAD_MS = 1000;
// Files per shard at once. A hosted runner has 4 vCPUs; 3 files keep them busy without thrashing.
const CONCURRENCY = Number(process.env.TEST_SHARD_CONCURRENCY) || 3;

export function assignShards(names, total, durations) {
  const known = Object.values(durations).sort((a, b) => a - b);
  const fallback = known.length ? known[Math.floor(known.length / 2)] : 0;
  const files = names.map((name) => ({ name, weight: (durations[name] ?? fallback) + FILE_OVERHEAD_MS }));
  const shards = Array.from({ length: total }, () => ({ weight: 0, files: [] }));
  const heaviestFirst = files.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  for (const file of heaviestFirst) {
    const lightest = shards.reduce((min, s) => (s.weight < min.weight ? s : min));
    lightest.files.push(file.name);
    lightest.weight += file.weight;
  }
  return shards.map((s) => s.files.sort());
}

function main() {
  const shard = Number(process.argv[2]);
  const total = Number(process.argv[3]);
  if (!Number.isInteger(shard) || !Number.isInteger(total) || shard < 1 || shard > total) {
    console.error('Usage: node scripts/ci/test-shard.mjs <shard> <total>, with 1 <= shard <= total.');
    process.exit(2);
  }

  if (process.env.CI && !process.env.TEST_DATABASE_URL) {
    console.error(
      'TEST_DATABASE_URL is not set in CI, so every DB suite would skip and CI would pass without them. Set it in the test-shard job env.',
    );
    process.exit(2);
  }

  const dir = 'tests';
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.test.ts'))
    .map((f) => path.posix.join(dir, f));
  const durations = JSON.parse(readFileSync(new URL('./test-durations.json', import.meta.url), 'utf8'));
  const shards = assignShards(files, total, durations);

  const assigned = shards.flat();
  if (assigned.length !== files.length || new Set(assigned).size !== files.length) {
    console.error(`Shard split lost or duplicated files: ${assigned.length} assigned, ${files.length} found.`);
    process.exit(2);
  }

  const mine = shards[shard - 1];
  console.log(`Shard ${shard}/${total}: ${mine.length} of ${files.length} files`);
  for (const f of mine) console.log(`  ${f}`);

  // spec for the log, TAP to a file that is checked for hook failures after the run.
  const tapFile = path.join(mkdtempSync(path.join(tmpdir(), 'shard-')), 'results.tap');
  const result = spawnSync(
    'npx',
    [
      'c8',
      '--config',
      'config/c8rc.json',
      '--check-coverage=false',
      '--reporter=text-summary',
      'node',
      'scripts/test-parallel.mjs',
      String(CONCURRENCY),
      ...mine,
    ],
    { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, TEST_PARALLEL_TAP: tapFile } },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);

  const failed = failedTests(readFileSync(tapFile, 'utf8'));
  if (failed.length === 0) process.exit(0);
  console.error(`Shard ${shard}/${total}: exit 0 but ${failed.length} failing entries (hook failure):`);
  for (const f of failed) console.error(`  ${f}`);
  process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
