import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { renderFestivalErrorPage, renderFestivalNotFoundPage, renderFestivalPage } from '../lib/festival-page';
import { renderStatusPage } from '../lib/helpers/status-template';
import { renderInviteErrorPage, renderInviteJoinPage } from '../lib/invite-pages';
import { pageThemeInlineTag } from '../lib/page-theme-script';
import { renderSharePage, renderShareErrorPage } from '../routes/share';

// Every server-rendered page that embeds designCss needs the theme script, or the chosen Stage/Daylight
// theme never applies. They all inline it (their CSP carries its hash or a nonce), so first paint waits
// on no /page-theme.js request.
const LINKED = '<script src="/page-theme.js"></script>';
const INLINE = pageThemeInlineTag();

describe('server-rendered pages load the theme script', () => {
  const pages: Record<string, string> = {
    festival: renderFestivalPage({ festival: { id: 'f', name: 'Fest', days: [], stages: [] }, origin: 'https://festie.us', slug: 'fest' }),
    'festival not found': renderFestivalNotFoundPage('https://festie.us'),
    'festival error': renderFestivalErrorPage('fest'),
    'invite join': renderInviteJoinPage({
      crewName: 'Crew', ownerName: 'Ann', memberCount: 2, spotsLeft: 3, festivalName: 'Fest', startDate: '2026-11-06', endDate: '2026-11-08', inviteCode: 'ABC123', origin: 'https://festie.us',
    }),
    'invite error': renderInviteErrorPage('Nope'),
    share: renderSharePage({
      username: 'ann', avatarUrl: '', festivalName: 'Fest', festivalLocation: '', days: [], totalPicks: 0, mustCount: 0, wantCount: 0, maybeCount: 0,
      origin: 'https://festie.us', shareUrl: 'https://festie.us/s/x', ogUrl: 'https://festie.us/s/x/og.png', ogAlt: 'alt', jsonLd: '{}', compareUrl: '/c', addUrl: '/c#add', appUrl: 'festie://x', reportUrl: '',
    }),
    'share error': renderShareErrorPage('Title', 'Message', 'https://festie.us'),
    status: renderStatusPage({
      nonceAttr: '', uptimeStr: '1m', workerId: 1, mem: { rss: 1, heapUsed: 1, heapTotal: 1 }, connections: 0, onlineUsers: 0, totalUsers: 0, totalFestivals: 0, totalProfiles: 0, metrics: null,
    }),
  };
  for (const [name, html] of Object.entries(pages)) {
    it(`${name} page includes the script tag`, () => {
      assert.ok(html.includes(INLINE));
      assert.ok(!html.includes(LINKED));
    });
  }

  it('invite join page leaves out the icon links and keeps both browser-bar colours', () => {
    const icon = /rel="(?:icon|apple-touch-icon)"/;
    assert.doesNotMatch(pages['invite join']!, icon);
    assert.equal(pages['invite join']!.match(/<meta name="theme-color"/g)?.length, 2);
    assert.match(pages['invite error']!, /rel="icon"/);
    assert.match(pages['invite error']!, /rel="apple-touch-icon"/);
  });

  it('invite join page carries the chosen-theme rules the script switches on', () => {
    assert.ok(pages['invite join']!.includes(':root[data-theme="daylight"]'));
  });
});
