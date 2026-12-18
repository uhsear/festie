// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
// @ts-expect-error plain .mjs script with no type declarations
import { failedTests } from '../scripts/ci/tap-failures.mjs';
// @ts-expect-error plain .mjs script with no type declarations
import { assignShards } from '../scripts/ci/test-shard.mjs';
// @ts-expect-error plain .mjs script with no type declarations
import { attribute, buildTable, missingFiles, parseShardLogs } from '../scripts/ci/update-test-durations.mjs';

test('test-shard exits 2 in CI when TEST_DATABASE_URL is empty', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1' };
  delete env.TEST_DATABASE_URL;
  const result = spawnSync('node', ['scripts/ci/test-shard.mjs', '1', '4'], { env, encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /TEST_DATABASE_URL is not set in CI/);
});

test('failedTests finds a suite whose after() hook failed even when the summary says fail 0', () => {
  const tap = ['TAP version 13', '    ok 1 - inner', 'not ok 1 - suite', '# fail 0'].join('\n');
  assert.deepEqual(failedTests(tap), ['not ok 1 - suite']);
});

test('failedTests ignores passing, skipped and todo entries', () => {
  const tap = ['ok 1 - a', 'ok 2 - b # SKIP', 'not ok 3 - c # TODO', '  not ok 4 - d \\# TODO name'].join('\n');
  assert.deepEqual(failedTests(tap), ['not ok 4 - d \\# TODO name']);
});

test('assignShards puts every file in exactly one shard and balances by duration', () => {
  const durations: Record<string, number> = { 'a': 100000, 'b': 60000, 'c': 50000, 'd': 40000, 'e': 1000 };
  const names = ['a', 'b', 'c', 'd', 'e', 'new'];
  const shards: string[][] = assignShards(names, 3, durations);
  assert.deepEqual(shards.flat().sort(), [...names].sort());
  assert.ok(shards.some((s) => s.includes('a') && !s.includes('b')), 'the heaviest file shares no shard with the second heaviest');
  const load = shards.map((s) => s.reduce((sum, n) => sum + (durations[n] ?? 50000), 0));
  assert.ok(Math.max(...load) - Math.min(...load) <= 60000, `unbalanced: ${load}`);
});

test('assignShards is deterministic and tolerates an empty duration map', () => {
  const names = ['x', 'y', 'z'];
  assert.deepEqual(assignShards(names, 2, {}), assignShards([...names].reverse(), 2, {}));
});

const logLine = (shard: number, text: string) => `test-shard (${shard})\tUNKNOWN STEP\t2026-12-18T01:12:07.5042165Z ${text}`;
const sampleLog = [
  logLine(1, 'Shard 1/2: 2 of 4 files'),
  logLine(1, '  tests/a.test.ts'),
  logLine(1, '  tests/b.test.ts'),
  logLine(1, '  \u2714 nested a (1ms)'),
  logLine(1, '\u2714 suite a (1000.4ms)'),
  logLine(1, '\u2714 suite dup (20ms)'),
  logLine(1, '\u2714 suite b (500ms)'),
  logLine(1, '\u2714 suite dup (30ms)'),
  logLine(1, '\u2714 title built from a template (5ms)'),
  logLine(2, 'Shard 2/2: 2 of 4 files'),
  logLine(2, '  tests/c.test.ts'),
  logLine(2, '  tests/d.test.ts'),
  logLine(2, '\u2716 suite c (70ms)'),
].join('\n');
const sources = {
  'tests/a.test.ts': "describe('suite a') describe('suite dup')",
  'tests/b.test.ts': "describe('suite b') describe('suite dup')",
  'tests/c.test.ts': "describe('suite c')",
  'tests/d.test.ts': 'nothing runs here',
};

test('parseShardLogs reads each shard file list and only its top-level result lines', () => {
  const shards = parseShardLogs(sampleLog);
  assert.deepEqual(shards.map((s: { files: string[] }) => s.files), [['tests/a.test.ts', 'tests/b.test.ts'], ['tests/c.test.ts', 'tests/d.test.ts']]);
  assert.equal(shards[0].lines.length, 5);
  assert.equal(shards[1].lines[0].title, 'suite c');
});

test('attribute walks the files in run order, so a title shared by two files goes to the right one', () => {
  const [first] = parseShardLogs(sampleLog);
  assert.deepEqual(attribute(first, sources), { 'tests/a.test.ts': 1020, 'tests/b.test.ts': 535 });
});

test('buildTable gives a file that printed nothing 0 and sorts the keys', () => {
  assert.deepEqual(buildTable(sampleLog, sources), {
    'tests/a.test.ts': 1020,
    'tests/b.test.ts': 535,
    'tests/c.test.ts': 70,
    'tests/d.test.ts': 0,
  });
});

test('missingFiles lists the test files that have no entry', () => {
  assert.deepEqual(missingFiles(['tests/a.test.ts', 'tests/z.test.ts'], { 'tests/a.test.ts': 1 }), ['tests/z.test.ts']);
});

test('update-test-durations --check passes on the committed table and fails past the limit', () => {
  const ok = spawnSync('node', ['scripts/ci/update-test-durations.mjs', '--check', '--max-missing', '1000'], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  const bad = spawnSync('node', ['scripts/ci/update-test-durations.mjs', '--check', '--max-missing', '-1'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
});
