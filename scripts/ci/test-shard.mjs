// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Runs one CI shard of the backend suite under c8.
// Usage: node scripts/ci/test-shard.mjs <shard> <total>
// Files are split greedily by size, a stable proxy for run time, so every
// shard gets a similar load and every file lands in exactly one shard.
// The coverage floors are checked once, on the merged report, by the `test` job.

import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { failedTests } from './tap-failures.mjs';

function assignShards(files, total) {
  const shards = Array.from({ length: total }, () => ({ size: 0, files: [] }));
  const bySize = [...files].sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  for (const file of bySize) {
    const lightest = shards.reduce((min, s) => (s.size < min.size ? s : min));
    lightest.files.push(file.name);
    lightest.size += file.size;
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
    .map((f) => ({ name: path.posix.join(dir, f), size: statSync(path.join(dir, f)).size }));
  const shards = assignShards(files, total);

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
      '--import',
      'tsx/esm',
      '--test',
      '--test-force-exit',
      '--test-concurrency=1',
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=tap',
      `--test-reporter-destination=${tapFile}`,
      ...mine,
    ],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);

  const failed = failedTests(readFileSync(tapFile, 'utf8'));
  if (failed.length === 0) process.exit(0);
  console.error(`Shard ${shard}/${total}: exit 0 but ${failed.length} failing entries (hook failure):`);
  for (const f of failed) console.error(`  ${f}`);
  process.exit(1);
}

main();
