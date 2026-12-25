// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** The header cloth and the set rows that the festival, picks and invite pages share. */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { renderFestivalPage } from '../lib/festival-page';
import { datesBeside, headerCloth, scheduleRowHtml } from '../lib/helpers/public-page';
import { renderInviteJoinPage } from '../lib/invite-pages';
import { colors } from '../packages/shared/src/tokens/colors';
import { posterBand } from '../packages/shared/src/utils/festivalTint';
import { contrastRatio } from '../packages/shared/src/utils/lockscreenModel';
import { renderSharePage } from '../routes/share';

const WORDS = ['Moonlit', 'Orchard', 'Harbour', 'Lights', 'Neon', 'Desert', 'Garden', 'Kingdom', 'Wasteland', 'Cove'];

describe('headerCloth', () => {
  it('keeps the ink at 4.5:1 or more on the colour of 200 festival names', () => {
    for (let i = 0; i < 200; i++) {
      const name = `${WORDS[i % 10]} ${WORDS[Math.floor(i / 10) % 10]} ${2020 + (i % 13)}`;
      const html = headerCloth({ title: name, under: [], colour: posterBand(name).colour });
      const [, cloth, ink] = /--cloth: (#[0-9a-f]{6}); --ink: (#[0-9a-f]{6})/i.exec(html)!;
      assert.ok(contrastRatio(ink!, cloth!) >= 4.5, `${name}: ${ink} on ${cloth}`);
    }
  });

  it('leaves out an empty line, and hides its drawing from a screen reader', () => {
    const html = headerCloth({ title: 'Night Owls', under: [null, '', 'Nov 6–8'], colour: colors.accent.aqua });
    assert.ok(html.endsWith('<h1>Night Owls</h1><p>Nov 6–8</p></div>'));
    assert.match(html, /<div class="ds-flag" aria-hidden="true"><svg /);
  });
});

describe('datesBeside', () => {
  it('drops the year only when the name says the same one', () => {
    assert.equal(datesBeside('Fest 2027', 'Jan 23–24, 2027'), 'Jan 23–24');
    assert.equal(datesBeside('Fest 2026', 'Jan 23–24, 2027'), 'Jan 23–24, 2027');
    assert.equal(datesBeside('Fest', 'Jan 23–24, 2027'), 'Jan 23–24, 2027');
    assert.equal(datesBeside('Fest 2027', 'Dec 30, 2026 – Jan 2, 2027'), 'Dec 30, 2026 – Jan 2, 2027');
    assert.equal(datesBeside('Fest 2027', null), null);
  });
});

describe('scheduleRowHtml', () => {
  it('has no empty line under an act without a stage or a sign', () => {
    const row = { dateTime: '', timeText: 'TBA', artist: 'Act', stage: '', stageColor: '#112233' };
    assert.ok(!scheduleRowHtml(row).includes('fp-set-line'));
    assert.ok(scheduleRowHtml(row, '<b>x</b>').includes('<div class="fp-set-line"><b>x</b></div>'));
  });
});

describe('the three public pages', () => {
  const origin = 'https://example.test';
  const pages = {
    festival: renderFestivalPage({ festival: { id: 'f', name: 'Example Fest', days: [] }, origin, slug: 'x' }),
    picks: renderSharePage({
      username: 'dana', avatarUrl: '', festivalName: 'Example Fest', dates: '', days: [], totalPicks: 0, mustCount: 0, wantCount: 0, maybeCount: 0,
      origin, shareUrl: '', ogUrl: '', ogAlt: '', jsonLd: '{}', compareUrl: '', addUrl: '', appUrl: 'festie://x',
    }),
    invite: renderInviteJoinPage({
      crewName: 'Night Owls', ownerName: null, memberCount: 1, spotsLeft: 7, festivalName: null, startDate: null, endDate: null, inviteCode: 'ABC123', origin,
    }),
  };

  for (const [name, html] of Object.entries(pages)) {
    it(`the ${name} page has one cloth, the name first and the legal row last`, () => {
      assert.equal(html.split('class="ds-cloth"').length - 1, 1);
      assert.equal(html.split('<h1>').length - 1, 1);
      assert.ok(!html.includes('ds-picture'), 'no picture below a cloth');
      const order = ['<header', '<main>', '</main>', '<footer>', 'href="/privacy.html"', '</footer>'].map((part) => html.indexOf(part));
      assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), `${order}`);
    });
  }

  it('the festival page says that the guide is unofficial', () => {
    assert.ok(pages.festival.includes('Unofficial guide. Festie is a planning app. It isn&#39;t run by or connected to Example Fest.'));
  });
});
