// Run: node --test scripts/store-media/video/storyboard.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { frameGeometry, storyboardErrors } from './lib.mjs';

const sb = JSON.parse(readFileSync(new URL('./storyboard.json', import.meta.url), 'utf8'));

test('the storyboard meets the plan: 23.5 s, continuous beats, captions within the limits', () => {
  assert.deepEqual(storyboardErrors(sb), []);
  assert.equal(sb.duration, 23.5);
});

test('storyboardErrors reports a gap, a long caption and a short caption beat', () => {
  const beats = [
    { id: 1, start: 0, end: 2, clip: 'a.mp4', caption: 'x'.repeat(31), framing: 'band' },
    { id: 2, start: 3, end: 23.5, clip: 'b.mp4', caption: 'ok', framing: 'fullbleed' },
  ];
  assert.equal(storyboardErrors({ duration: 23.5, beats }).length, 4);
});

test('band framing on iOS is the plan geometry: 764x1660, left 61, under a 260 px band', () => {
  const { capture, filter } = frameGeometry(sb.targets.ios, sb.layout, 'band', 1320, 2868);
  assert.deepEqual(capture, { x: 61, y: 260, w: 764, h: 1660 });
  assert.match(filter, /^scale=764:1660,/);
});

test('band framing never fills the caption band, and full-bleed has no capture box', () => {
  const tall = frameGeometry(sb.targets.play, sb.layout, 'band', 1320, 2868).capture;
  assert.equal(tall.y, sb.layout.bandHeight);
  assert.equal(tall.y + tall.h, sb.targets.play.height);
  assert.equal(frameGeometry(sb.targets.ios, sb.layout, 'fullbleed', 1320, 2868).capture, null);
});
