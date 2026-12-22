// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const gate = (input: string) => spawnSync('node', ['scripts/ci/check-licenses.mjs'], { input, encoding: 'utf8' });

test('check-licenses fails when the lister produced no packages', () => {
  // A failed lister leaves stdin empty, because the workflow pipes without pipefail.
  for (const input of ['', '{}', '{"error":{"code":"E404"}}']) {
    const result = gate(input);
    assert.equal(result.status, 2, `input ${JSON.stringify(input)}: ${result.stdout}`);
    assert.match(result.stderr, /no packages/);
  }
});

test('check-licenses passes a permissive list and fails an AGPL one', () => {
  const ok = gate(JSON.stringify({ MIT: [{ name: 'a', version: '1' }] }));
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /OK — 1 pkgs/);
  assert.equal(gate(JSON.stringify({ 'b@2': { licenses: 'AGPL-3.0' } })).status, 1);
});
