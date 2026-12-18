// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Regenerates scripts/ci/test-durations.json, the per-file weights that
// scripts/ci/test-shard.mjs uses to balance the backend shards, and guards it.
//
//   node scripts/ci/update-test-durations.mjs --check [--max-missing N]
//       Exit 1 when more than N files in tests/ are absent from the table
//       (default 10). Run by the lint job, so a drifting table fails the PR.
//   node scripts/ci/update-test-durations.mjs <run-id | log-file>
//       Rewrite the table from the shard logs of a CI run. A run id is fetched
//       with `gh run view --log`; a path is read as that log. Pass the log of a
//       green run on main, so every shard ran every file.
//
// A shard log lists its files ("Shard N/T: ..." and one `  tests/x.test.ts` line
// each, in run order) and then prints the spec reporter's output. The top-level
// lines (a `✔` or `✖` in column 0) are one per describe/test, in file order, with
// the whole suite time in ms. Each line is attributed to the first file, at or
// after the previous match, whose source contains the title. A title no file
// contains (a template literal) stays with the current file. Files that print no
// top-level line were skipped and get 0.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { fileURLToPath } from 'node:url';

const DEFAULT_MAX_MISSING = 10;
const TESTS_DIR = 'tests';
const TABLE = new URL('./test-durations.json', import.meta.url);

export function listTestFiles(dir = TESTS_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.test.ts'))
    .map((f) => path.posix.join(dir, f))
    .sort();
}

export function missingFiles(files, durations) {
  return files.filter((f) => !(f in durations));
}

// Splits a `gh run view --log` dump into { shard, files, lines } per test-shard job.
// A log line is `<job>\t<step>\t<timestamp> <text>`; colour codes are stripped.
export function parseShardLogs(log) {
  const shards = new Map();
  for (const raw of log.split('\n')) {
    const m = /^test-shard \((\d+)\)\t[^\t]*\t\S+ (.*)$/.exec(raw.replace(/\r$/, ''));
    if (!m) continue;
    const text = stripVTControlCharacters(m[2]);
    const shard = Number(m[1]);
    const entry = shards.get(shard) ?? { shard, files: [], lines: [], listing: false };
    shards.set(shard, entry);
    if (/^Shard \d+\/\d+: \d+ of \d+ files$/.test(text)) {
      entry.listing = true;
      continue;
    }
    const file = /^ {2}(tests\/\S+\.test\.ts)$/.exec(text);
    if (entry.listing && file) {
      entry.files.push(file[1]);
      continue;
    }
    entry.listing = false;
    const top = /^[✔✖] (.*) \((\d+(?:\.\d+)?)ms\)$/.exec(text);
    if (top) entry.lines.push({ title: top[1], ms: Number(top[2]) });
  }
  return [...shards.values()].sort((a, b) => a.shard - b.shard);
}

// sources: file name -> file text. Returns file name -> whole milliseconds.
export function attribute(shard, sources) {
  const result = Object.fromEntries(shard.files.map((f) => [f, 0]));
  let current = 0;
  for (const { title, ms } of shard.lines) {
    const hit = shard.files.findIndex((f, i) => i >= current && (sources[f] ?? '').includes(title));
    if (hit !== -1) current = hit;
    result[shard.files[current]] += ms;
  }
  return Object.fromEntries(Object.entries(result).map(([f, ms]) => [f, Math.round(ms)]));
}

export function buildTable(log, sources) {
  const table = {};
  for (const shard of parseShardLogs(log)) Object.assign(table, attribute(shard, sources));
  return Object.fromEntries(Object.entries(table).sort(([a], [b]) => a.localeCompare(b)));
}

function check(maxMissing) {
  const files = listTestFiles();
  const durations = JSON.parse(readFileSync(TABLE, 'utf8'));
  const missing = missingFiles(files, durations);
  if (missing.length <= maxMissing) {
    console.log(`test-durations.json covers ${files.length - missing.length} of ${files.length} test files (${missing.length} missing, limit ${maxMissing}).`);
    return 0;
  }
  console.error(`test-durations.json is missing ${missing.length} of ${files.length} test files (limit ${maxMissing}), so the backend shards will drift out of balance:`);
  for (const f of missing) console.error(`  ${f}`);
  console.error('Fix: node scripts/ci/update-test-durations.mjs <run id of a green main run>, then commit the table.');
  return 1;
}

function regenerate(source) {
  const log = /^\d+$/.test(source)
    ? execFileSync('gh', ['run', 'view', source, '--log'], { encoding: 'utf8', maxBuffer: 1 << 30 })
    : readFileSync(source, 'utf8');
  const files = listTestFiles();
  const sources = Object.fromEntries(files.map((f) => [f, readFileSync(f, 'utf8')]));
  const table = buildTable(log, sources);
  const measured = Object.keys(table).filter((f) => files.includes(f));
  if (measured.length < files.length * 0.9) {
    console.error(`The log covers only ${measured.length} of ${files.length} test files; use the log of a full run (all shards).`);
    return 1;
  }
  const kept = Object.fromEntries(Object.entries(table).filter(([f]) => files.includes(f)));
  writeFileSync(TABLE, JSON.stringify(kept, null, 2) + '\n');
  console.log(`Wrote ${Object.keys(kept).length} entries; ${files.length - measured.length} files not in the log.`);
  return 0;
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--check') {
    const i = args.indexOf('--max-missing');
    const max = i === -1 ? DEFAULT_MAX_MISSING : Number(args[i + 1]);
    if (!Number.isInteger(max) || max < 0) {
      console.error('Usage: --check [--max-missing N] with N a non-negative integer.');
      process.exit(2);
    }
    process.exit(check(max));
  }
  if (args.length !== 1) {
    console.error('Usage: update-test-durations.mjs --check [--max-missing N] | <run-id | log-file>');
    process.exit(2);
  }
  process.exit(regenerate(args[0]));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
