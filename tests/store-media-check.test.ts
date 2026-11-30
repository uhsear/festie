/**
 * Store media checks (scripts/store-media/check-media.mjs): exact pixel sizes, no alpha,
 * the caption rules and the denylist. Images are made in a temporary folder with sharp.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
// @ts-expect-error plain .mjs script with no type declarations
import { TARGETS, captionProblems, checkImage, denylistHits, loadShots, overlapMinutes, parseDenylist } from '../scripts/store-media/check-media.mjs';
// @ts-expect-error plain .mjs script with no type declarations
import { layout } from '../scripts/store-media/compose.mjs';

let dir = '';
before(() => { dir = mkdtempSync(join(tmpdir(), 'store-media-')); });
after(() => { rmSync(dir, { recursive: true, force: true }); });

async function png(name: string, width: number, height: number, channels: 3 | 4): Promise<string> {
  const file = join(dir, name);
  await sharp({ create: { width, height, channels, background: { r: 10, g: 10, b: 10, alpha: 0.5 } } }).png().toFile(file);
  return file;
}

describe('check-media image checks', () => {
  it('accepts an exact-size RGB PNG for every target', async () => {
    for (const [name, target] of Object.entries<{ width: number; height: number }>(TARGETS)) {
      assert.deepEqual(await checkImage(await png(`${name}.png`, target.width, target.height, 3), target), []);
    }
  });

  it('rejects a wrong pixel size', async () => {
    const problems = await checkImage(await png('small.png', 1290, 2796, 3), TARGETS['ios-1320x2868']);
    assert.match(problems.join('\n'), /^size: .* is 1290x2796, expected 1320x2868$/m);
  });

  it('rejects an alpha channel', async () => {
    const problems = await checkImage(await png('alpha.png', 1206, 2622, 4), TARGETS['ios-1206x2622']);
    assert.match(problems.join('\n'), /^alpha: /m);
  });

  it('rejects a file over the Play size limit', async () => {
    const file = await png('limit.png', 1440, 2560, 3);
    const problems = await checkImage(file, { ...TARGETS['android-1440x2560'], maxBytes: 10 });
    assert.match(problems.join('\n'), /^file size: /m);
  });
});

describe('check-media caption checks', () => {
  const rules = parseDenylist();
  const shot = (caption: string, firstWordPos = 'noun') => ({ id: 'x', caption, firstWordPos, layout: 'standard' });

  it('passes the captions in shots.json', () => {
    assert.deepEqual(captionProblems(loadShots()), []);
  });

  it('catches banned words and claims', () => {
    for (const bad of ['Calls 911 for you.', 'An emergency service.', 'Better than Clashfinder.', 'See Skrillex at EDC.', 'Free. Download now.', 'The #1 planner.', 'Static Orchard at 5.']) {
      assert.notDeepEqual(denylistHits(bad, rules), [], bad);
    }
  });

  it('matches whole words only', () => {
    for (const ok of ['Newer picks first.', 'Freedom to roam.', 'Your crew, your clash.', 'Leave at 6:52 PM.']) {
      assert.deepEqual(denylistHits(ok, rules), [], ok);
    }
  });

  it('rejects a caption over 30 characters or over 2 lines', () => {
    const long = captionProblems({ shots: [shot('This caption is far too long to fit.')] }, rules);
    assert.match(long.join('\n'), /caption length/);
    const tall = captionProblems({ shots: [shot('One\ntwo\nthree')] }, rules);
    assert.match(tall.join('\n'), /caption lines/);
  });

  it('rejects two captions with the same shape', () => {
    const problems = captionProblems({ shots: [shot('Must. Not maybe.'), shot('Picks, not guesses.')] }, rules);
    assert.match(problems.join('\n'), /caption shape/);
  });

  it('computes the feature graphic overlap from the set times', () => {
    assert.equal(overlapMinutes(loadShots().featureGraphic.sets), 30);
    assert.equal(overlapMinutes([{ start: '17:00', end: '18:00' }, { start: '18:00', end: '19:00' }]), 0);
  });
});

describe('compose layout', () => {
  const ios = { width: 1320, height: 2868 };

  it('scales a standard capture to 1031 px wide and bottom-aligns it', () => {
    const p = layout({ layout: 'standard' }, TARGETS['ios-1320x2868'], ios);
    assert.deepEqual(p.capture, { x: 145, y: 628, w: 1031, h: 2240 });
  });

  it('never scales a capture up, and keeps a native crop at 1:1', () => {
    const android = layout({ layout: 'standard' }, TARGETS['android-1440x2560'], { width: 1080, height: 2400 });
    assert.ok(android.scale <= 1);
    const native = layout({ layout: 'native' }, TARGETS['ios-1206x2622'], ios);
    assert.equal(native.scale, 1);
    assert.deepEqual({ w: native.capture.w, left: native.extract.left, width: native.extract.width }, { w: 1206, left: 57, width: 1206 });
  });
});
