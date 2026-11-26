// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** The server pages draw the shared Trail F mark inline (DP-77): no image request, same path as the apps. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import sharp from 'sharp';

import { brandCss, brandLinkHtml, brandSvg, type BrandVariant } from '../lib/brand-html';
import { renderStatusPage } from '../lib/helpers/status-template';
import { renderInviteErrorPage, renderInviteJoinPage } from '../lib/invite-pages';
import { FESTIE_MARK_PATHS, FESTIE_WORDMARK_PATH } from '../packages/shared/src/brand/festieMark';
import { renderShareErrorPage, renderSharePage } from '../routes/share';

const ROOT = path.join(import.meta.dirname, '..');
const read = (...parts: string[]) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

/** Every step path of the shared mark appears in the page, byte for byte. */
function assertSharedMark(html: string, label: string) {
  for (const [step, d] of Object.entries(FESTIE_MARK_PATHS)) {
    assert.ok(html.includes(`d="${d}"`), `${label}: the ${step} step is not the shared path`);
  }
  assert.ok(!/<img|<image|<mask|<text|url\(#|festie-mark/.test(html), `${label}: no image request, mask or text`);
}

describe('brand-html', () => {
  it('draws every variant from the shared paths with token fills only', () => {
    for (const variant of ['mark', 'horizontal', 'stacked'] as BrandVariant[]) {
      const svg = brandSvg(variant);
      assert.match(svg, /role="img" aria-label="Festie"/);
      assert.equal(svg.match(/<svg/g)?.length, 1, 'no nested svg');
      for (const fill of svg.match(/fill="[^"]*"/g)!) assert.match(fill, /^fill="var\(--ds-(text-muted|text-secondary|text|accent)\)"$/);
    }
    assertSharedMark(brandSvg('mark'), 'mark');
    assert.ok(brandSvg('stacked').includes(`d="${FESTIE_WORDMARK_PATH}"`), 'stacked lockup holds the whole wordmark');
    assert.ok(brandSvg('horizontal').includes(FESTIE_WORDMARK_PATH.slice(FESTIE_WORDMARK_PATH.indexOf('Z') + 1)));
  });

  it('escapes the link target and sizes lockups above the kit minimums', () => {
    assert.ok(brandLinkHtml('mark', '/"x').includes('href="/&quot;x"'));
    assert.match(brandCss, /ds-brand-horizontal \{ width: 9\.6rem/);
    assert.match(brandCss, /ds-brand-stacked \{ width: 7\.5rem/);
  });

  for (const [variant, file, width, height] of [
    ['horizontal', 'lockup-horizontal.svg', 480, 140],
    ['stacked', 'lockup-stacked.svg', 465, 430],
  ] as const) {
    it(`the ${variant} lockup renders like docs/brand/${file}`, async () => {
      const stage = { '--ds-text-muted': '#8787a8', '--ds-text-secondary': '#9999bb', '--ds-text': '#eaeaf2', '--ds-accent': '#00e8d0' } as Record<string, string>;
      const mine = brandSvg(variant).replace(/var\((--[a-z-]+)\)/g, (_, name) => stage[name]!).replace('<svg ', `<svg width="${width}" height="${height}" `);
      const pixels = (svg: Buffer | string) => sharp(Buffer.from(svg)).resize(width, height).ensureAlpha().raw().toBuffer();
      const [a, b] = await Promise.all([pixels(mine), pixels(read('docs', 'brand', file))]);
      let different = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i + 3]! - b[i + 3]!) > 40) different++;
      assert.ok(different < 50, `${different} pixels differ from the kit`);
    });
  }
});

describe('server pages carry the shared mark inline', () => {
  const invite = {
    crewName: 'Test Crew', ownerName: 'Dana', memberCount: 6, spotsLeft: 2, festivalName: 'Example Fest',
    startDate: '2026-11-06', endDate: '2026-11-08', inviteCode: 'ABC123', origin: 'https://example.test',
  };
  const share = {
    username: 'dana', avatarUrl: '', festivalName: 'Example Fest', festivalLocation: '', days: [],
    totalPicks: 0, mustCount: 0, wantCount: 0, maybeCount: 0, origin: 'https://example.test',
    shareUrl: 'https://example.test/s/x', ogUrl: 'https://example.test/s/x/og.png', ogAlt: 'alt', jsonLd: '{}',
    compareUrl: 'https://example.test/c', addUrl: 'https://example.test/c#add', appUrl: 'festie://x',
  };

  it('invite join and error pages use the stacked lockup', () => {
    for (const html of [renderInviteJoinPage(invite), renderInviteErrorPage('https://example.test', 'No.')]) {
      assertSharedMark(html, 'invite');
      assert.ok(html.includes('ds-brand-stacked') && html.includes(`d="${FESTIE_WORDMARK_PATH}"`));
      assert.ok(html.includes('.ds-brand-stacked'), 'the page carries brandCss');
    }
  });

  it('share and share error pages use the horizontal lockup', () => {
    for (const html of [renderSharePage(share as never), renderShareErrorPage('Gone', 'Ask again.', 'https://example.test')]) {
      assertSharedMark(html, 'share');
      assert.ok(html.includes('ds-brand-horizontal') && html.includes('.ds-brand-horizontal'));
    }
  });

  it('status page uses the horizontal lockup', () => {
    const html = renderStatusPage({
      nonceAttr: '', uptimeStr: '1m', workerId: 1, mem: { rss: 0, heapUsed: 0, heapTotal: 0 }, connections: 0,
      onlineUsers: 0, totalUsers: 0, totalFestivals: 0, totalProfiles: 0, metrics: undefined,
    });
    assertSharedMark(html, 'status');
    assert.ok(html.includes('ds-brand-horizontal'));
  });

  for (const file of ['terms.html', 'privacy.html', 'dmca.html', 'delete-account.html', 'security-whitepaper.html', 'offline.html', 'export-template.html']) {
    it(`public/${file} holds the mark and loads no image`, () => {
      const html = read('public', file);
      assertSharedMark(html, file);
      assert.doesNotMatch(html, /<picture/);
    });
  }
});
