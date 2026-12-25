// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, expect, it } from 'vitest';
import { contrastRatioRgb, parseHex } from '../utils/contrast';
import { MARK_INK, MARKS_CSS, OLD_FACE } from './marksCss';

const contrastRatio = (a: string, b: string) => contrastRatioRgb(parseHex(a)!, parseHex(b)!);

describe('the colours of marks and names', () => {
  it.each(Object.entries(MARK_INK))('read in the sun and at night: %s', (_, c) => {
    const words: [string, string, string][] = [
      ['a name on its halo', c.text, c.ground],
      ['an age or a time', c.quietText, c.ground],
      ['Now', c.live, c.ground],
      ['No-go', c.noGo, c.ground],
      ['the open name', c.onAccent, c.accent],
      ['a place plate', c.onPlate, c.plate],
      ['SOS', '#ffffff', c.sos],
      ['the first-aid cross', '#ffffff', c.aid],
    ];
    for (const [what, ink, paper] of words) expect(contrastRatio(ink, paper), what).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.accent, c.ground), 'your own dot').toBeGreaterThanOrEqual(3);
  });

  it('an old face reads, and its ring shows', () => {
    expect(contrastRatio(OLD_FACE.initials, OLD_FACE.face)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(OLD_FACE.ring, OLD_FACE.face)).toBeGreaterThanOrEqual(3);
  });

  it('first aid is green, and red means help or danger only', () => {
    for (const c of Object.values(MARK_INK)) {
      const [r, g, b] = parseHex(c.aid)!;
      expect(g > r && g > b).toBe(true);
      const [sr, sg, sb] = parseHex(c.sos)!;
      expect(sr > 2 * sg && sr > 2 * sb).toBe(true);
    }
  });
});

describe('the sheet', () => {
  const rules = MARKS_CSS.replace(/@media[^{]*\{/g, '').match(/[^{}]+(?=\{)/g)!.map((s) => s.trim());

  it('touches nothing outside the map', () => {
    expect(rules.length).toBeGreaterThan(40);
    for (const selector of rules.flatMap((r) => r.split(/,(?![^(]*\))/))) expect(selector.trim()).toMatch(/^\.fm(?![\w-])/);
  });

  it('an age reads from left to right beside a name in any script', () => {
    expect(MARKS_CSS).toMatch(/\.fm \.fm-age\{[^}]*direction:ltr;unicode-bidi:isolate\}/);
  });

  it('has no motion that never ends', () => {
    expect(MARKS_CSS).not.toMatch(/@keyframes|animation|infinite/);
  });
});
