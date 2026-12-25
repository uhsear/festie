// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** The server pages draw the shared mark and names inline (DP-77): no image request, same path as the apps. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import express from 'express';
import sharp from 'sharp';
import request from 'supertest';

import { brandCss, brandLinkHtml, brandSvg, pictureHtml, type BrandVariant } from '../lib/brand-html';
import { renderFestivalErrorPage, renderFestivalNotFoundPage } from '../lib/festival-page';
import { renderStatusPage } from '../lib/helpers/status-template';
import { renderInviteErrorPage, renderInviteJoinPage, renderInviteLoadErrorPage } from '../lib/invite-pages';
import {
  FESTIE_DISPLAY_NAME_FLAG_PATH,
  FESTIE_DISPLAY_NAME_LETTERS_PATH,
} from '../packages/shared/src/brand/festieDisplayName';
import {
  FESTIE_MARK_PATH,
  FESTIE_NAME_FLAG_PATH,
  FESTIE_NAME_LETTERS_PATH,
} from '../packages/shared/src/brand/festieMark';
import { PICTURES } from '../packages/shared/src/illustrations';
import createShareRoutes, { renderShareErrorPage, renderSharePage } from '../routes/share';

const ROOT = path.join(import.meta.dirname, '..');
const read = (...parts: string[]) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

const SHARED: Record<BrandVariant, string[]> = {
  mark: [FESTIE_MARK_PATH],
  name: [FESTIE_NAME_FLAG_PATH, FESTIE_NAME_LETTERS_PATH],
  display: [FESTIE_DISPLAY_NAME_FLAG_PATH, FESTIE_DISPLAY_NAME_LETTERS_PATH],
};

/** Every path of the shared art appears in the page, byte for byte, and no other form of the logo sits beside it. */
function assertSharedBrand(html: string, variant: BrandVariant, label: string) {
  for (const [form, paths] of Object.entries(SHARED)) {
    for (const d of paths) assert.equal(html.includes(`d="${d}"`), form === variant, `${label}: the ${form} paths`);
  }
  assert.ok(!/<img|<image|<mask|<text|url\(#|festie-mark/.test(html), `${label}: no image request, mask or text`);
}

describe('brand-html', () => {
  it('draws every variant from the shared paths with token fills only', () => {
    for (const variant of ['mark', 'name', 'display'] as BrandVariant[]) {
      const svg = brandSvg(variant);
      assert.match(svg, /role="img" aria-label="Festie"/);
      assert.equal(svg.match(/<svg/g)?.length, 1, 'no nested svg');
      const fills = svg.match(/fill="[^"]*"/g);
      assert.deepEqual(fills, variant === 'mark' ? ['fill="var(--ds-accent)"'] : ['fill="var(--ds-name-flag)"', 'fill="var(--ds-text)"']);
      assertSharedBrand(svg, variant, variant);
    }
  });

  it('escapes the link target and sizes the names above the kit minimums', () => {
    assert.ok(brandLinkHtml('mark', '/"x').includes('href="/&quot;x"'));
    assert.match(brandCss, /ds-brand-name \{ width: 10\.8rem/);
    assert.match(brandCss, /ds-brand-display \{ width: 14rem/);
  });

  it('caps the display name at its container, so 200% text does not push the invite page sideways', () => {
    assert.match(brandCss, /\.ds-lockup \{[^}]*max-width: 100%/);
    assert.match(brandCss, /ds-brand-display \{[^}]*max-width: calc\(100% \+ 1\.05rem\)/);
  });

  for (const [variant, file, width, height] of [
    ['name', 'name.svg', 541, 143],
    ['display', 'display-name.svg', 533, 196],
  ] as const) {
    it(`the ${variant} variant renders like docs/brand/${file}`, async () => {
      const stage = { '--ds-name-flag': '#00e8d0', '--ds-text': '#eaeaf2' } as Record<string, string>;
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

  it('invite join and error pages use the display name', () => {
    for (const html of [renderInviteJoinPage(invite), renderInviteErrorPage('No.')]) {
      assertSharedBrand(html, 'display', 'invite');
      assert.ok(html.includes('class="ds-brand ds-brand-display"'));
      assert.ok(html.includes('.ds-brand-display'), 'the page carries brandCss');
    }
  });

  it('share and share error pages use the one-line name', () => {
    for (const html of [renderSharePage(share as never), renderShareErrorPage('Gone', 'Ask again.', 'https://example.test')]) {
      assertSharedBrand(html, 'name', 'share');
      assert.ok(html.includes('class="ds-brand ds-brand-name"') && html.includes('.ds-brand-name'));
    }
  });

  it('status page uses the one-line name', () => {
    const html = renderStatusPage({
      nonceAttr: '', uptimeStr: '1m', workerId: 1, mem: { rss: 0, heapUsed: 0, heapTotal: 0 }, connections: 0,
      onlineUsers: 0, totalUsers: 0, totalFestivals: 0, totalProfiles: 0, metrics: undefined,
    });
    assertSharedBrand(html, 'name', 'status');
    assert.ok(html.includes('class="ds-brand ds-brand-name"'));
  });

  for (const file of ['terms.html', 'privacy.html', 'dmca.html', 'delete-account.html', 'security-whitepaper.html']) {
    it(`public/${file} holds the one-line name and loads no image`, () => {
      const html = read('public', file);
      assertSharedBrand(html, 'name', file);
      assert.doesNotMatch(html, /<picture/);
    });
  }

  it('public/export-template.html holds the one-line name in one dark ink on the aqua strip, and loads no image', () => {
    const html = read('public', 'export-template.html');
    assertSharedBrand(html, 'name', 'export-template.html');
    assert.doesNotMatch(html, /<picture/);
    assert.match(html, /<div class="brand"><svg class="cloth"[^>]*aria-hidden="true"><path fill="var\(--ds-accent\)"/);
    assert.match(html, /\n\.brand\{[^}]*--ds-text:#0a0a0a;--ds-name-flag:#0a0a0a\}/);
  });

  it('public/offline.html holds the offline picture from the shared data, hidden and with no image request', () => {
    const html = read('public', 'offline.html');
    assert.ok(html.includes(pictureHtml('offline')));
    for (const d of Object.values(PICTURES.offline)) assert.ok(html.includes(`d="${d}"`));
    assert.match(html, /<svg class="ds-picture" aria-hidden="true"/);
    assert.match(html, /fill="var\(--ds-warning\)"/);
    assert.equal(html.match(/--ds-warning: #/g)?.length, 4, 'one value in every scheme block');
    assert.ok(!html.includes(FESTIE_MARK_PATH));
    assert.doesNotMatch(html, /<img|<picture|<image|url\(#/);
  });

  it('only dead-link pages draw the not-found picture', () => {
    const dead = [renderInviteErrorPage('No.'), renderFestivalNotFoundPage('x'), renderShareErrorPage('Gone', 'Ask again.', 'https://example.test', true)];
    const other = [renderInviteLoadErrorPage(), renderFestivalErrorPage('x'), renderShareErrorPage('Down', 'Try again.', 'https://example.test'), renderInviteJoinPage(invite)];
    for (const html of dead) assert.ok(html.includes(pictureHtml('notFound')));
    for (const html of other) assert.ok(!html.includes('ds-picture'));
  });

  it('the share route draws the picture for a dead link and none for a server error', async () => {
    const get = (findProfileId: () => Promise<string | null>) => {
      const app = express();
      app.use('/s', createShareRoutes({
        express, config: {}, log: { error() {} }, stores: { shareLinks: { findProfileId } },
        rateLimit: () => (_req: unknown, _res: unknown, next: () => void) => next(),
      } as never));
      return request(app).get('/s/tok123');
    };
    const dead = await get(async () => null);
    assert.equal(dead.status, 404);
    assert.ok(dead.text.includes(pictureHtml('notFound')));
    const down = await get(async () => { throw new Error('db down'); });
    assert.equal(down.status, 500);
    assert.ok(!down.text.includes('ds-picture'));
  });
});
