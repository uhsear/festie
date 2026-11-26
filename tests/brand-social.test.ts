// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** DP-81: the GitHub social preview has the right size and the README banner makes no invented claims. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = path.join(import.meta.dirname, '..');

describe('social preview and README banner', () => {
  it('social preview is 1280 by 640 and under 1 MB', () => {
    const file = path.join(ROOT, 'docs/brand/social/github-social-1280x640.png');
    const png = fs.readFileSync(file);
    assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
    assert.equal(png.readUInt32BE(16), 1280);
    assert.equal(png.readUInt32BE(20), 640);
    assert.ok(png.length < 1_000_000, `preview is ${png.length} bytes`);
  });

  it('README banner follows the theme and its images exist', () => {
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    const picture = /<picture>[\s\S]*?<\/picture>/.exec(readme)?.[0] ?? '';
    assert.match(picture, /prefers-color-scheme: dark/);
    assert.match(picture, /prefers-color-scheme: light/);
    for (const match of picture.matchAll(/(?:srcset|src)="([^"]+)"/g)) {
      const src = match[1] ?? '';
      assert.ok(fs.existsSync(path.join(ROOT, src)), `${src} is missing`);
    }
  });

  it('banner images carry no text, so they cannot state a user count', () => {
    for (const name of ['lockup-horizontal.svg', 'lockup-horizontal-daylight.svg']) {
      assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'docs/brand', name), 'utf8'), /<text|<tspan/);
    }
  });
});
