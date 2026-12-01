// Run: node --test scripts/store-media/video/storyboard.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { captionBox, frameGeometry, isEmptyGround, quietestSecond, storyboardErrors } from './lib.mjs';

const sb = JSON.parse(readFileSync(new URL('./storyboard.json', import.meta.url), 'utf8'));

test('the storyboard meets the plan: 23.5 s, continuous beats, captions within the limits', () => {
  assert.deepEqual(storyboardErrors(sb), []);
  assert.equal(sb.duration, 23.5);
});

test('storyboardErrors reports a gap, a long caption, a short caption beat and full-bleed misuse', () => {
  const beats = [
    { id: 1, start: 0, end: 2, clip: 'a.mp4', caption: 'x'.repeat(31), framing: 'band' },
    { id: 2, start: 3, end: 23.5, clip: 'b.mp4', caption: 'ok', framing: 'fullbleed' },
  ];
  assert.equal(storyboardErrors({ duration: 23.5, beats }).length, 5);
});

test('only beats 1, 3 and 5 may leave band, and the end beat closes on the caption, not the disclosure', () => {
  assert.deepEqual(sb.beats.filter((b) => b.framing !== 'band').map((b) => b.id), [1, 3, 5]);
  const end = sb.beats.at(-1);
  assert.ok(end.caption && end.lockup);
  assert.doesNotMatch(end.caption, /account/i);
  assert.equal(storyboardErrors({ ...sb, beats: sb.beats.map((b) => (b === end ? { ...b, caption: null } : b)) }).length, 1);
});

test('auto framing goes full-bleed only on a flat, dark caption area', () => {
  assert.deepEqual(captionBox(sb.targets.ios, sb.layout, { caption: 'a\nb', captionY: 112 }), { x: 61, y: 112, w: 764, h: 118 });
  assert.equal(isEmptyGround(16, 30), true);
  assert.equal(isEmptyGround(16, 235), false);
  assert.equal(isEmptyGround(200, 210), false);
});

test('quietestSecond is the power mean of the quietest ten readings', () => {
  const loud = Array(10).fill(-20);
  assert.ok(Math.abs(quietestSecond([...loud, ...Array(10).fill(-40), ...loud]) + 40) < 1e-9);
  assert.ok(quietestSecond([...loud, -70, ...loud]) > -21);
  assert.equal(quietestSecond(loud.slice(1)), Infinity);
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
