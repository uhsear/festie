/**
 * Store media checks (scripts/store-media/check-media.mjs): exact pixel sizes, no alpha,
 * the caption rules and the denylist. Images are made in a temporary folder with sharp.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
// @ts-expect-error plain .mjs script with no type declarations
import { TARGETS, captionProblems, checkImage, contrastRatio, denylistHits, entryProblems, factsProblems, loadShots, manifestFactsProblems, overlapMinutes, parseDenylist, readFacts, resolveShots, scaleDrift, worstContrast } from '../scripts/store-media/check-media.mjs';
// @ts-expect-error plain .mjs script with no type declarations
import { featureProblems, layout, layoutProblems, textHeight } from '../scripts/store-media/compose.mjs';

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

  it('accepts one clash hatch that spans the overlap of both set bars, and rejects a hatch per bar', () => {
    const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
    const boxes = { lockup: box(64, 64, 206, 60), headline: box(64, 252, 320, 122), 'set-0': box(616, 46, 180, 278), 'set-1': box(808, 213, 180, 259), clash: box(616, 213, 372, 111) };
    assert.deepEqual(featureProblems(boxes), []);
    assert.match(featureProblems({ ...boxes, clash: box(778, 213, 18, 111) }).join('\n'), /clash hatch does not span/);
    assert.match(featureProblems({ ...boxes, clash: box(616, 213, 372, 140) }).join('\n'), /clash hatch does not span/);
  });
});

describe('check-media caption facts', () => {
  const facts = { clashMinutes: 45, leaveAt: '9:05 PM' };
  const caption = (config: object, id: string, f?: object) => resolveShots(config, f).find((s: { id: string }) => s.id === id).caption;

  it('fills caption numbers from the facts, never from shots.json', () => {
    const config = loadShots();
    assert.equal(caption(config, '02-clash', facts), '45 minutes,\ntwo stages.');
    assert.equal(caption(config, '05-leave-at', facts), 'Leave at 9:05 PM.');
    for (const shot of config.shots) assert.doesNotMatch(shot.caption, /\d/, shot.id);
  });

  it('rejects a typed number and a fact that is missing', () => {
    const typed = captionProblems({ shots: [{ id: 'x', caption: '30 minutes.', firstWordPos: 'numeral' }] }, []);
    assert.match(typed.join('\n'), /^typed number: x /m);
    const missing = captionProblems({ shots: [{ id: 'x', caption: 'Leave at {leaveAt}.', firstWordPos: 'verb' }] }, [], {});
    assert.match(missing.join('\n'), /^facts: x .* names a fact that facts\.json does not have$/m);
  });

  it('validates the facts shape', () => {
    assert.deepEqual(factsProblems(facts), []);
    assert.equal(factsProblems({ clashMinutes: '30', leaveAt: '18:52' }).length, 2);
    assert.equal(factsProblems(null).length, 2);
  });

  it('reads facts.json per platform, and Android falls back to the shared file', () => {
    const raw = join(dir, 'raw');
    mkdirSync(join(raw, 'android'), { recursive: true });
    assert.equal(readFacts(raw, 'ios'), null);
    writeFileSync(join(raw, 'facts.json'), JSON.stringify(facts));
    assert.deepEqual(readFacts(raw, 'android'), facts);
    writeFileSync(join(raw, 'android', 'facts.json'), JSON.stringify({ ...facts, clashMinutes: 20 }));
    assert.equal(readFacts(raw, 'android').clashMinutes, 20);
    assert.equal(readFacts(raw, 'ios').clashMinutes, 45);
  });

  it('rejects draft facts, a draft render and facts that differ from facts.json', () => {
    const raw = join(dir, 'raw-final');
    mkdirSync(raw);
    writeFileSync(join(raw, 'facts.json'), JSON.stringify(facts));
    const side = { source: 'facts.json', values: facts };
    assert.deepEqual(manifestFactsProblems({ mode: 'final', facts: { ios: side, android: side } }, { rawDir: raw }), []);
    const stale = { source: 'facts.json', values: { ...facts, clashMinutes: 30 } };
    assert.match(manifestFactsProblems({ mode: 'final', facts: { ios: stale, android: side } }, { rawDir: raw }).join('\n'), /^computed: the ios facts/m);
    const draft = { source: 'draft', values: facts };
    const problems = manifestFactsProblems({ mode: 'draft', facts: { ios: draft, android: draft } }).join('\n');
    assert.match(problems, /^draft: /m);
    assert.match(problems, /^facts: pass --raw/m);
    assert.match(problems, /^facts: the ios captions use draft facts/m);
    assert.deepEqual(manifestFactsProblems({ mode: 'draft', facts: { ios: draft, android: draft } }, { allowPlaceholders: true }), []);
  });
});

describe('check-media disclosure gate', () => {
  const disclosures = (config: object) => resolveShots(config).filter((s: { disclosure?: string }) => s.disclosure).map((s: { id: string }) => s.id);

  it('draws no disclosure line unless g2Disclosure is true', () => {
    const config = loadShots();
    assert.notEqual(config.g2Disclosure, true);
    assert.deepEqual(disclosures(config), []);
    assert.deepEqual(disclosures({ ...config, g2Disclosure: 'true' }), []);
    assert.deepEqual(disclosures({ ...config, g2Disclosure: true }), ['03-crew-plan']);
  });
});

describe('check-media contrast and scale checks', () => {
  const INK = [234, 234, 242];
  const ground = async (name: string, spot?: { r: number; g: number; b: number }): Promise<string> => {
    const base = sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 10, g: 10, b: 10 } } });
    const dot = spot && { input: { create: { width: 1, height: 1, channels: 3 as const, background: spot } }, left: 7, top: 3 };
    await (dot ? base.composite([dot]) : base).png().toFile(join(dir, name));
    return name;
  };
  const entry = (over: object = {}) => ({
    file: 'ios-1320x2868/x.png', id: 'x', caption: 'Must.', extract: { width: 1320, height: 2868 },
    boxes: { capture: { w: 1031, h: 2240 } }, text: [], ...over,
  });
  const shots = [{ id: 'x', caption: 'Must.' }];

  it('computes WCAG contrast', () => {
    assert.equal(contrastRatio([0, 0, 0], [255, 255, 255]), 21);
    assert.ok(contrastRatio(INK, [10, 10, 10]) > 16);
    assert.ok(contrastRatio([153, 153, 187], [10, 10, 10]) > 4.5);
  });

  it('finds the worst pixel under a text box', async () => {
    assert.ok((await worstContrast(join(dir, await ground('dark.png')), INK)) > 16);
    assert.ok((await worstContrast(join(dir, await ground('spot.png', { r: 150, g: 150, b: 150 })), INK)) < 4.5);
  });

  it('fails an entry with a light pixel under its caption, or with no ground file', async () => {
    const good = entry({ text: [{ id: 'caption', color: INK, ground: await ground('ok.png') }] });
    assert.deepEqual(await entryProblems(dir, good, shots), []);
    const bad = entry({ text: [{ id: 'caption', color: INK, ground: await ground('bad.png', { r: 150, g: 150, b: 150 }) }] });
    assert.match((await entryProblems(dir, bad, shots)).join('\n'), /^contrast: .* caption has \d\.\d\d:1 at its worst pixel/m);
    const lost = entry({ text: [{ id: 'caption', color: INK, ground: 'none.png' }] });
    assert.match((await entryProblems(dir, lost, shots)).join('\n'), /^contrast: /m);
  });

  it('fails a capture that is scaled unevenly', async () => {
    assert.ok(scaleDrift(entry()) < 0.5);
    const squashed = entry({ boxes: { capture: { w: 1031, h: 2238 } } });
    assert.match((await entryProblems(dir, squashed, shots)).join('\n'), /^uniform scale: /m);
  });

  it('keeps every layout on every canvas within 0.5 px of uniform', () => {
    const raws = { ios: { width: 1320, height: 2868 }, android: { width: 1080, height: 2400 } };
    for (const [name, target] of Object.entries<{ platform: 'ios' | 'android'; width: number }>(TARGETS)) {
      if (name === 'play-feature-1024x500') continue;
      for (const shot of [{ layout: 'standard' }, { layout: 'native' }, { layout: 'standard', crop: { [target.platform]: { top: 137, bottom: 61 } } }]) {
        const p = layout(shot, target, raws[target.platform]);
        const drift = scaleDrift({ extract: p.extract, boxes: { capture: p.capture } });
        assert.ok(drift < 0.5, `${name} ${JSON.stringify(shot)} drifts ${drift} px`);
      }
    }
  });

  it('fails a caption or a disclosure that differs from shots.json and the facts', async () => {
    assert.match((await entryProblems(dir, entry({ caption: 'Typed 31.' }), shots)).join('\n'), /^computed: /m);
    assert.match((await entryProblems(dir, entry({ disclosure: 'Crew features need an account.' }), shots)).join('\n'), /^disclosure: /m);
    assert.match((await entryProblems(dir, { file: 'old.png' }, shots)).join('\n'), /^manifest: /m);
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

  // The boxes Chromium would measure: the caption block sits one gap above the capture (shot.html).
  const measured = (shot: { caption: string }, p: { margin: number; gap: number; font: number; capture: { y: number } }) => {
    const h = textHeight(shot, p.font);
    const text = { x: p.margin, y: p.capture.y - p.gap - h, w: 600, h };
    return { text, caption: text };
  };
  const problems = (shot: object, name: string, raw = ios) => {
    const target = TARGETS[name];
    const p = layout(shot, target, raw);
    return { p, ...layoutProblems(shot, target, p, measured(shot as { caption: string }, p)) };
  };

  it('slides an anchored capture so the anchor sits under the caption, and passes its own checks', () => {
    for (const name of ['ios-1320x2868', 'ios-1206x2622', 'android-1440x2560']) {
      const raw = name.startsWith('android') ? { width: 1080, height: 2400 } : ios;
      for (const [shotLayout, y] of [['standard', 250], ['native', 300], ['native', 380]] as const) {
        const shot = { id: 'x', caption: 'Two\nlines.', layout: shotLayout, anchor: { ios: { y }, android: { y } } };
        const { p, errors, warnings } = problems(shot, name, raw);
        assert.deepEqual({ errors, warnings }, { errors: [], warnings: [] }, `${name} ${shotLayout} anchor ${y}`);
        assert.ok(p.extract.top > 0, `${name} ${shotLayout} anchor ${y} did not move the capture`);
        assert.ok(scaleDrift({ extract: p.extract, boxes: { capture: p.capture } }) < 0.5);
      }
    }
  });

  it('keeps the band rule when an anchor is out of reach, and says how to fix the shot', () => {
    const shot = { id: 'x', caption: 'Two\nlines.', layout: 'standard', anchor: { ios: { y: 2000 } } };
    const { errors, warnings } = problems(shot, 'ios-1320x2868');
    assert.deepEqual(errors, []);
    assert.match(warnings.join('\n'), /^anchor is \d+ px under the caption.*native layout$/m);
  });

  it('places a capture with no anchor exactly as before', () => {
    const p = layout({ layout: 'native', crop: { android: { top: 636 } } }, TARGETS['android-1440x2560'], { width: 1080, height: 2400 });
    assert.deepEqual(p.extract, { left: 0, top: 636, width: 1080, height: 1764 });
    const shot = { id: 'x', caption: 'Two\nlines.', layout: 'standard' };
    assert.deepEqual(problems(shot, 'ios-1320x2868').warnings, []);
  });
});
