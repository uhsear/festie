process.env.REDIS_ENABLED = 'false';

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import express from 'express';
import request from 'supertest';

import { renderFestivalErrorPage, renderFestivalNotFoundPage, renderFestivalPage } from '../lib/festival-page';
import { buildContentSecurityPolicy, collectInlineHashes } from '../lib/helpers';
import { renderStatusPage } from '../lib/helpers/status-template';
import { renderInviteErrorPage, renderInviteJoinPage } from '../lib/invite-pages';
import { PAGE_THEME_CSP_HASH, PAGE_THEME_SCRIPT, pageThemeInlineTag } from '../lib/page-theme-script';
import createEmailAuthRoutes from '../routes/email-auth';
import createPageRoutes from '../routes/pages';
import createShareRoutes, { renderShareErrorPage, renderSharePage } from '../routes/share';
import { INLINE_LEGAL_PAGES } from '../scripts/build-legal-css';

const PUBLIC_DIR = path.join(import.meta.dirname, '..', 'public');
const hashOf = (body: string) => `'sha256-${crypto.createHash('sha256').update(body, 'utf8').digest('base64')}'`;
// The first inline script without a src, which is the theme script in every page below.
const between = (html: string, open: string, close: string) => {
  const from = html.indexOf(open);
  const to = html.indexOf(close, from);
  return from === -1 || to === -1 ? undefined : html.slice(from + open.length, to);
};
const inlineScriptBody = (html: string) => between(html, '<script>', '</script>');

const festival = { id: 'f', name: 'Fest', days: [], stages: [] };
const invite = {
  crewName: 'Crew', ownerName: 'Ann', memberCount: 2, spotsLeft: 3, festivalName: 'Fest', startDate: '2026-11-06', endDate: '2026-11-08', inviteCode: 'ABC123', origin: 'https://festie.us',
};

describe('inline theme script and its CSP hash', () => {
  it('hashes the script exactly as the browser does, from the text between the tags', () => {
    assert.equal(PAGE_THEME_CSP_HASH, hashOf(PAGE_THEME_SCRIPT));
    assert.equal(pageThemeInlineTag(), `<script>${PAGE_THEME_SCRIPT}</script>`);
    assert.equal(pageThemeInlineTag(' nonce="abc"'), `<script nonce="abc">${PAGE_THEME_SCRIPT}</script>`);
  });

  // Every server-rendered page that embeds designCss needs this script, or the chosen Stage/Daylight theme
  // never applies. Inlined, first paint waits on no /page-theme.js request.
  const pages: Record<string, string> = {
    festival: renderFestivalPage({ festival, origin: 'https://festie.us', slug: 'fest' }),
    'festival not found': renderFestivalNotFoundPage('https://festie.us'),
    'festival error': renderFestivalErrorPage('fest'),
    'invite join': renderInviteJoinPage(invite),
    'invite error': renderInviteErrorPage('Nope'),
    share: renderSharePage({
      username: 'ann', avatarUrl: '', festivalName: 'Fest', festivalLocation: '', days: [], totalPicks: 0, mustCount: 0, wantCount: 0, maybeCount: 0,
      origin: 'https://festie.us', shareUrl: 'https://festie.us/s/x', ogUrl: 'https://festie.us/s/x/og.png', ogAlt: 'alt', jsonLd: '{}', compareUrl: '/c', addUrl: '/c#add', appUrl: 'festie://x', reportUrl: '',
    }),
    'share error': renderShareErrorPage('Title', 'Message', 'https://festie.us'),
  };
  for (const [name, html] of Object.entries(pages)) {
    it(`${name} page inlines the script that PAGE_THEME_CSP_HASH covers`, () => {
      assert.equal(hashOf(inlineScriptBody(html)!), PAGE_THEME_CSP_HASH);
      assert.doesNotMatch(html, /page-theme\.js/);
    });
  }

  it('status page inlines the script with the request nonce', () => {
    const html = renderStatusPage({
      nonceAttr: ' nonce="n0nce"', uptimeStr: '1m', workerId: 1, mem: { rss: 1, heapUsed: 1, heapTotal: 1 }, connections: 0, onlineUsers: 0, totalUsers: 0, totalFestivals: 0, totalProfiles: 0, metrics: null,
    });
    assert.ok(html.includes(`<script nonce="n0nce">${PAGE_THEME_SCRIPT}</script>`));
    assert.doesNotMatch(html, /page-theme\.js/);
  });

  it('the global CSP hashes of the static pages include the same script hash and the inline legal css', () => {
    const { script, style } = collectInlineHashes(PUBLIC_DIR);
    assert.ok(script.includes(PAGE_THEME_CSP_HASH));
    for (const file of INLINE_LEGAL_PAGES) {
      const html = fs.readFileSync(path.join(PUBLIC_DIR, file), 'utf8');
      assert.equal(hashOf(inlineScriptBody(html)!), PAGE_THEME_CSP_HASH, file);
      const css = between(html, '<style>', '</style>')!;
      assert.ok(style.includes(hashOf(css)), `${file} style hash`);
    }
  });

  describe('route CSP', () => {
    const noop = () => {};
    const passThrough = () => (_req: any, _res: any, next: any) => next();
    const app = express();
    app.use('/s', createShareRoutes({
      express,
      config: { PUBLIC_ORIGIN: 'https://festie.us' },
      log: { info: noop, warn: noop, error: noop, debug: noop },
      rateLimit: passThrough,
      stores: {
        shareLinks: { findProfileId: async (id: string) => (id === 'tok123' ? 'p1' : null) },
        profiles: { getById: async () => ({ userId: 'u1', festivalId: 'f', picks: {} }) },
      },
      getFestivalById: async () => festival,
      getUserById: async () => ({ username: 'ann' }),
      buildAvatarUrl: () => '',
    } as any));
    app.use(createPageRoutes({
      express,
      config: { PUBLIC_ORIGIN: 'https://festie.us', PUBLIC_DIR },
      log: { info: noop, warn: noop, error: noop, debug: noop },
      rateLimit: passThrough,
      stores: { festivals: { findPublicIdBySlug: async () => 'fest-1' } },
      getFestivalById: async () => festival,
    } as any));

    for (const url of ['/f/fest', '/join/ABC123', '/s/tok123', '/s/gone']) {
      it(`${url} allows the inline theme script by hash, never by unsafe-inline`, async () => {
        const res = await request(app).get(url);
        const csp = String(res.headers['content-security-policy']);
        assert.ok(csp.includes(`script-src 'self' ${PAGE_THEME_CSP_HASH};`), csp);
        assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
        assert.equal(hashOf(inlineScriptBody(res.text)!), PAGE_THEME_CSP_HASH);
      });
    }
  });

  // The verify and unsubscribe pages set no CSP of their own, so the app-wide policy has to allow the script.
  describe('email link pages under the app-wide CSP', () => {
    const noop = () => {};
    const passThrough = () => (_req: any, _res: any, next: any) => next();
    const config = { PUBLIC_DIR };
    const app = express();
    app.use((_req, res, next) => {
      res.setHeader('Content-Security-Policy', buildContentSecurityPolicy(config, collectInlineHashes(PUBLIC_DIR), { allowStyleAttributes: true }));
      next();
    });
    app.use(createEmailAuthRoutes({
      express,
      config,
      log: { info: noop, warn: noop, error: noop, debug: noop },
      rateLimit: passThrough,
      validate: passThrough,
      userAuth: passThrough(),
      schemas: {},
    } as any));

    for (const url of ['/verify-email?token=bad', '/unsubscribe?token=bad']) {
      it(`${url} inlines the theme script and the policy allows it by hash`, async () => {
        const res = await request(app).get(url);
        assert.equal(res.status, 400);
        const csp = String(res.headers['content-security-policy']);
        assert.ok(csp.split(';').some((d) => d.trim().startsWith('script-src ') && d.includes(PAGE_THEME_CSP_HASH)), csp);
        assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
        assert.equal(hashOf(inlineScriptBody(res.text)!), PAGE_THEME_CSP_HASH);
        assert.doesNotMatch(res.text, /page-theme\.js/);
      });
    }
  });
});
