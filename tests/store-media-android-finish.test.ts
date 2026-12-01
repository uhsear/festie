// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain .mjs script with no type declarations
import { keepSpans } from '../scripts/store-media/android-finish.mjs';

const frames = (spans: number[][]) => spans.reduce((sum, [a, b]) => sum + b! - a!, 0);

test('keepSpans keeps every moving frame and cuts only still time to fit the beat', () => {
  // 240 still frames, 30 moving, 120 still, 15 moving, 90 still: a 105 frame beat.
  const { spans, fits }: { spans: number[][]; fits: boolean } = keepSpans([[0, 240], [270, 390], [405, 495]], 495, 105);
  assert.equal(fits, true);
  assert.equal(frames(spans), 105);
  const kept = (n: number) => spans.some(([a, b]) => n >= a! && n < b!);
  for (let n = 240; n < 270; n++) assert.ok(kept(n), `moving frame ${n}`);
  for (let n = 390; n < 405; n++) assert.ok(kept(n), `moving frame ${n}`);
  // The lead-in keeps its last 9 frames only, so the action starts within a third of a second.
  assert.deepEqual(spans[0], [231, 270 + 26]);
});

test('keepSpans leaves a clip that is shorter than its beat whole, for the encoder to pad', () => {
  assert.deepEqual(keepSpans([[10, 20]], 40, 90), { spans: [[0, 40]], fits: true });
});

test('keepSpans reports a movement that is longer than the beat and cuts from its start', () => {
  assert.deepEqual(keepSpans([[0, 100]], 400, 120), { spans: [[100, 220]], fits: false });
});
