// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
// @ts-expect-error plain .mjs script with no type declarations
import { failedTests } from '../scripts/ci/tap-failures.mjs';
// @ts-expect-error plain .mjs script with no type declarations
import { assignShards } from '../scripts/ci/test-shard.mjs';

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
