import assert from 'node:assert/strict';
import { after, describe, it, mock } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import express from 'express';
import sharp from 'sharp';
import request from 'supertest';

import { escapeHtml } from '../lib/helpers/sanitize';
import {
  renderInviteJoinPage,
  renderInviteErrorPage,
  renderInviteIcs,
  inviteIcsName,
  INVITE_ERROR_MESSAGES,
} from '../lib/invite-pages';
import { loadInvitePreview } from '../lib/invite-preview';
import { pageThemeInlineTag } from '../lib/page-theme-script';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';
import { wordSpacing } from '../packages/shared/src/tokens/typography';
import { posterBand } from '../packages/shared/src/utils/festivalTint';
import createPageRoutes from '../routes/pages';

// ---------------------------------------------------------------------------
// escapeHtml (from lib/helpers/sanitize)
// ---------------------------------------------------------------------------

describe('escapeHtml', () => {
  it('escapes all dangerous HTML characters', () => {
    const input = '<script>alert("xss")</script> & \'backtick`';
    const result = escapeHtml(input);
    assert.ok(!result.includes('<'));
    assert.ok(!result.includes('>'));
    assert.ok(!result.includes('"'));
    assert.ok(result.includes('&lt;script&gt;'));
    assert.ok(result.includes('&amp;'));
    assert.ok(result.includes('&#39;'));
    assert.ok(result.includes('&#96;'));
  });

  it('coerces non-string values to string', () => {
    assert.equal(escapeHtml(42 as any), '42');
    assert.equal(escapeHtml(null as any), 'null');
    assert.equal(escapeHtml(undefined as any), 'undefined');
  });

  it('returns safe strings unchanged', () => {
    assert.equal(escapeHtml('hello world'), 'hello world');
  });
});

// ---------------------------------------------------------------------------
// renderInviteJoinPage
// ---------------------------------------------------------------------------

describe('invite-pages: renderInviteJoinPage', () => {
  const defaultArgs = {
    crewName: 'Test Crew',
    ownerName: 'Dana',
    memberCount: 6,
    spotsLeft: 2,
    festivalName: 'EDC Orlando',
    startDate: '2026-11-06',
    endDate: '2026-11-08',
    inviteCode: 'ABC123',
    origin: 'https://festie.us',
  };

  const NOW = new Date('2026-10-28T12:00:00Z');

  it('uses the brand tokens: aqua CTA, Clash Display, both schemes, no legacy colours or eyebrow', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, memberInitials: ['D'], now: NOW });
    assert.ok(html.includes('class="ds-cta"'));
    assert.ok(html.includes("font-family: 'Clash Display'"));
    assert.ok(html.includes('@media (prefers-color-scheme: light)'));
    assert.ok(!/d6154f|ff5c85|Crew invite|border-top: 4px/i.test(html));
    assert.ok(renderInviteErrorPage('x').includes('@media (prefers-color-scheme: light)'));
  });

  it('breaks a long crew name without spaces inside the Join button', () => {
    const crewName = 'M'.repeat(60);
    const html = renderInviteJoinPage({ ...defaultArgs, crewName, now: NOW });
    assert.ok(html.includes(`class="ds-cta">Join ${crewName}</a>`));
    assert.match(html, /\.ds-cta \{[^}]*overflow-wrap: anywhere/);
  });

  it('replaces Join and Save for later with a full-crew message and an Open Festie link when no spots are left', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, spotsLeft: 0, now: NOW });
    assert.ok(html.includes('This crew is full. Ask the owner to make room.'));
    assert.ok(html.includes('>Open Festie</a>'));
    assert.ok(!html.includes('joinCrew='));
    assert.ok(!html.includes('save.ics'));
    assert.ok(!html.includes('after you choose Join'));
  });

  it('follows the visitor scheme with the daylight tokens, since a server page cannot read the app theme', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, now: NOW });
    const light = html.slice(html.indexOf('@media (prefers-color-scheme: light)'));
    assert.ok(light.includes(`--ds-bg: ${colorsDaylight.bg.primary}`));
    assert.ok(light.includes(`--ds-card: ${colorsDaylight.bg.card}`));
    assert.ok(html.includes(`:root { color-scheme: dark light; --ds-bg: ${colors.bg.primary}`));
  });

  it('gives the display heading the display word spacing and zero tracking at 32px', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, now: NOW });
    const word = `word-spacing: ${wordSpacing.display}em`;
    assert.ok(/\.ds-cloth h1 \{[^}]*letter-spacing: 0;/.test(html), 'the h1 is not tracked at -0.02em');
    // A long name at 200% text is wider than the cloth on a 360 px phone.
    assert.match(html, /\.ds-cloth \{[^}]*overflow-wrap: anywhere/);
    // So is a 24 character username in "Led by ..." and the word "Happening".
    assert.match(html, /\.iv-crew p \{[^}]*overflow-wrap: anywhere/);
    assert.ok(/h1 \{[^}]*font-weight: 700[^}]*word-spacing/.test(html), 'the shared h1 rule carries the word spacing');
    assert.ok(html.includes(word));
  });

  it('leads with the crew on the cloth of its festival, then the faces and the countdown', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, memberCount: 3, memberInitials: ['D', 'A', '<'], now: NOW });
    assert.ok(html.includes('<span class="ds-face">D</span><span class="ds-face">A</span><span class="ds-face">&lt;</span>'));
    assert.ok(html.includes('<h1>Test Crew</h1><p>saved you a spot</p><p>EDC Orlando · Nov 6–8, 2026</p></div>'));
    assert.ok(html.includes(`style="--cloth: ${posterBand('EDC Orlando').colour}; `));
    assert.ok(html.includes('<span>Led by Dana, in 9 days</span>'));
    const bare = renderInviteJoinPage({ ...defaultArgs, festivalName: null, startDate: null, endDate: null });
    assert.ok(bare.includes('<h1>Test Crew</h1><p>saved you a spot</p></div>'));
    assert.ok(bare.includes(`style="--cloth: ${colors.accent.aqua}; `), 'a crew with no festival flies aqua');
  });

  it('shows two faces and the rest as a number in a larger crew, in the colours of the app', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, memberInitials: ['D', 'A', 'B', 'C', 'E'], memberColors: ['#7c3aed', '"><b>'], now: NOW });
    assert.ok(html.includes('<span class="ds-face" style="background: #7c3aed; color: #fff">D</span>'));
    assert.ok(html.includes('<span class="ds-face">+4</span></span>') && !html.includes('>B</span>'));
    assert.ok(!html.includes('"><b>'));
  });

  it('sends only a letter and a colour of a member: no name, id or photo address', async () => {
    const members = [
      { userId: 'user-1-secret', role: 'owner', username: 'dana', name: 'Dana Lopez', avatarUrl: '/avatars/user-1-secret.png' },
      { userId: 'user-2-secret', role: 'member', username: 'benny', name: 'Ben Ortiz', avatarUrl: 'https://cdn.example/ben.png' },
    ];
    const result = await loadInvitePreview({
      stores: {
        crews: {
          getByInviteCode: async () => ({ id: 'crew-secret', name: 'Test Crew', festivalId: 'fest-secret', maxMembers: 8 }),
          getExpiredByInviteCode: async () => null,
          getMembers: async () => members,
        },
      },
      getFestivalById: async () => ({ id: 'fest-secret', name: 'EDC Orlando', publishedAt: '2026-01-01T00:00:00.000Z', days: [{ date: '2026-11-06' }] }),
    } as any, 'ABC123');
    assert.equal(result.status, 'ok');
    if (result.status !== 'ok') return;
    const html = renderInviteJoinPage({
      ...result.preview, inviteCode: 'ABC123', origin: 'https://festie.us', memberInitials: result.memberInitials, memberColors: result.memberColors, now: NOW,
    });
    assert.equal(html.match(/class="ds-face"/g)?.length, 2);
    for (const leak of ['secret', 'Ben Ortiz', 'benny', '/avatars/', 'cdn.example', '<img']) assert.ok(!html.includes(leak), leak);
  });

  it('weighs at most a tenth more than the page before it, because it opens on weak signal', () => {
    const args = { ...defaultArgs, memberInitials: ['D', 'A', 'B', 'C', 'E'], memberColors: ['#7c3aed', '#b45309', '#0e7490', '#be185d', '#15803d'], now: NOW };
    const bytes = gzipSync(renderInviteJoinPage(args)).length;
    assert.ok(bytes <= 4180, `${bytes} bytes after gzip`);
  });

  it('lets the faces and the crew line wrap, so 200% text does not push the page sideways', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, memberInitials: ['D', 'A', 'B', 'C', 'E'], now: NOW });
    assert.match(html, /\.iv-crew \{[^}]*flex-wrap: wrap/);
    assert.match(html, /\.iv-faces \{[^}]*flex-wrap: wrap; max-width: 100%/);
  });

  it('shows no faces row content without initials', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, now: NOW });
    assert.ok(!html.includes('class="ds-face"') && !html.includes('class="iv-faces"'));
  });

  it('says Happening now for a running festival and Ended after it', () => {
    const args = { ...defaultArgs, festivalTimeZone: 'America/New_York' };
    const live = renderInviteJoinPage({ ...args, now: new Date('2026-11-06T15:30:00Z') });
    assert.ok(live.includes('<span>Led by Dana</span><span>Happening now</span>') && !live.includes('Starts today'));
    const over = renderInviteJoinPage({ ...args, now: new Date('2026-12-01T00:00:00Z') });
    assert.ok(over.includes('<span>Ended</span>'));
  });

  it('returns valid HTML document', () => {
    const html = renderInviteJoinPage(defaultArgs);
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('</html>'));
  });

  it('puts the crew in the title, og:title and h1', () => {
    const html = renderInviteJoinPage(defaultArgs);
    assert.ok(html.includes('<title>Join Test Crew · Festie</title>'));
    assert.ok(html.includes('<meta property="og:title" content="Join Test Crew on Festie">'));
    assert.ok(html.includes('<h1>Test Crew</h1>'));
  });

  it('describes festival, dates and spots in og:description', () => {
    const html = renderInviteJoinPage(defaultArgs);
    assert.ok(
      html.includes(
        'og:description" content="EDC Orlando · Nov 6–8, 2026 · Crew of 6 · 2 spots left. Plan your sets together on Festie.">',
      ),
    );
  });

  it('leaves null parts out of the description and body', () => {
    const html = renderInviteJoinPage({
      ...defaultArgs,
      ownerName: null,
      festivalName: null,
      startDate: null,
      endDate: null,
    });
    assert.ok(html.includes('og:description" content="Crew of 6 · 2 spots left. Plan your sets together on Festie.">'));
    assert.ok(!html.includes('Led by'));
    assert.ok(!html.replace(pageThemeInlineTag(), '').includes('null'));
  });

  it('says full when no spots are left, and the last spot on the page', () => {
    assert.ok(renderInviteJoinPage({ ...defaultArgs, memberCount: 30, spotsLeft: 0 }).includes('<b>Crew of 30</b>, full<span>'));
    assert.ok(renderInviteJoinPage({ ...defaultArgs, spotsLeft: 1 }).includes('<b>Crew of 6</b>, room for 1 more<span>'));
  });

  it('says full when no spots are left, and 1 spot in the singular', () => {
    assert.ok(renderInviteJoinPage({ ...defaultArgs, memberCount: 30, spotsLeft: 0 }).includes('Crew of 30 · full'));
    assert.ok(renderInviteJoinPage({ ...defaultArgs, spotsLeft: 1 }).includes('Crew of 6 · 1 spot left'));
  });

  it('renders the body lines in order', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, now: NOW });
    const bodyStart = html.indexOf('<body>');
    const order = [
      '<h1>Test Crew</h1>',
      'saved you a spot',
      'EDC Orlando · Nov 6–8, 2026',
      '<b>Crew of 6</b>, room for 2 more',
      'Led by Dana, in 9 days',
      '>Join Test Crew</a>',
      '>Save for later</a>',
      'New to Festie? You can create an account after you choose Join.',
    ].map((part) => html.indexOf(part, bodyStart));
    assert.ok(order.every((i) => i > bodyStart), `missing body part: ${order}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order);
  });

  it('links Join relative to the app with the code, and keeps og:url and og:image absolute', () => {
    const html = renderInviteJoinPage(defaultArgs);
    assert.ok(html.includes('href="/?joinCrew=ABC123&amp;ref=crew-invite"'));
    assert.ok(html.includes('og:url" content="https://festie.us/join/ABC123"'));
    assert.ok(html.includes('og:type" content="website"'));
    for (const tag of ['property="og:image"', 'name="twitter:image"']) {
      assert.ok(html.includes(`<meta ${tag} content="https://festie.us/join/ABC123/og.png">`), tag);
    }
    assert.ok(html.includes('og:image:alt" content="Test Crew saved you a spot at EDC Orlando"'));
    assert.ok(html.includes('og:image:width" content="1200"'));
    assert.ok(html.includes('og:image:height" content="630"'));
    assert.ok(html.includes('twitter:card" content="summary_large_image"'));
    assert.ok(html.includes('theme-color" content="#0a0a0a"'));
  });

  it('keeps the site picture for a full crew, which has no spot to offer', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, spotsLeft: 0 });
    for (const tag of ['property="og:image"', 'name="twitter:image"']) {
      assert.ok(html.includes(`<meta ${tag} content="https://festie.us/og-image.png">`), tag);
    }
    assert.ok(!html.includes('og.png') && !html.includes('saved you a spot'));
  });

  it('leaves the festival out of the picture text when the crew has none', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, festivalName: null });
    assert.ok(html.includes('og:image:alt" content="Test Crew saved you a spot"'));
  });

  it('escapes every interpolated value inside the renderer', () => {
    const html = renderInviteJoinPage({
      ...defaultArgs,
      crewName: '<script>alert(1)</script>',
      ownerName: '"><img src=x>',
      festivalName: 'Rock & Roll',
      inviteCode: 'A"B',
      origin: 'https://x.test"><b>',
    });
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(!html.includes('<img src=x>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('Rock &amp; Roll'));
    assert.ok(html.includes('joinCrew=A%22B'));
  });

  it('embeds viewport meta tag for mobile', () => {
    const html = renderInviteJoinPage(defaultArgs);
    assert.ok(html.includes('width=device-width, initial-scale=1.0'));
  });

  it('offers Save for later after Join when the festival has dates', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, now: NOW });
    assert.match(html, /<a href="\/join\/ABC123\/save\.ics" class="ds-cta ds-cta-outline" download><svg aria-hidden="true"[^>]*><path [^>]*\/><\/svg>Save for later<\/a>/, 'the calendar sign says where it goes');
    assert.ok(html.indexOf('>Join Test Crew</a>') < html.indexOf('Save for later'));
    const height = /\.ds-cta \{[^}]*min-height: (\d+)px/.exec(html);
    assert.ok(Number(height?.[1]) >= 44, 'the button is at least 44 px tall');
  });

  it('names the calendar file after the crew', () => {
    assert.equal(inviteIcsName('Night Owls'), 'festie-night-owls-invite.ics');
    assert.equal(inviteIcsName('音乐节 "\r\n/..'), 'festie-invite.ics');
  });

  it('has no Save for later link without both dates', () => {
    for (const dates of [{ startDate: null }, { endDate: null }, { startDate: null, endDate: null }]) {
      const html = renderInviteJoinPage({ ...defaultArgs, ...dates });
      assert.ok(!html.includes('save.ics'));
      assert.ok(!html.includes('Save for later'));
    }
  });

  it('keeps Save for later through the last night and drops it once the festival has ended', () => {
    const args = { ...defaultArgs, festivalTimeZone: 'America/New_York' };
    // 05:59 and 06:00 in New York on the morning after the last day.
    assert.ok(renderInviteJoinPage({ ...args, now: new Date('2026-11-09T10:59:00Z') }).includes('save.ics'));
    const over = renderInviteJoinPage({ ...args, now: new Date('2026-11-09T11:00:00Z') });
    assert.ok(!over.includes('save.ics'));
    assert.ok(!over.includes('Save for later'));
    assert.ok(!over.includes('to your calendar'));
    assert.ok(over.includes('>Join Test Crew</a>'));
  });

  it('encodes and escapes the code in the Save for later link', () => {
    const html = renderInviteJoinPage({ ...defaultArgs, inviteCode: 'A"B<x>', now: NOW });
    assert.ok(html.includes('href="/join/A%22B%3Cx%3E/save.ics"'));
    assert.ok(!html.includes('A"B<x>'));
  });

  it('invite join page leaves out the icon links and keeps both browser-bar colours', () => {
    const join = renderInviteJoinPage(defaultArgs);
    const error = renderInviteErrorPage('Nope');
    assert.doesNotMatch(join, /rel="(?:icon|apple-touch-icon)"/);
    assert.equal(join.match(/<meta name="theme-color"/g)?.length, 2);
    assert.match(error, /rel="icon"/);
    assert.match(error, /rel="apple-touch-icon"/);
  });

  it('invite join page carries the chosen-theme rules the script switches on', () => {
    assert.ok(renderInviteJoinPage(defaultArgs).includes(':root[data-theme="daylight"]'));
  });
});

// ---------------------------------------------------------------------------
// renderInviteIcs
// ---------------------------------------------------------------------------

describe('invite-pages: renderInviteIcs', () => {
  // The public preview this comes from also knows the owner and members. None
  // of that may reach the calendar file.
  const preview = {
    crewName: 'Bass Gang',
    ownerName: 'Ana Lopez',
    members: [
      { userId: 'u-1', username: 'ana', name: 'Ana Lopez', role: 'owner' },
      { userId: 'u-2', username: 'ben', name: 'Ben Ortiz', role: 'member' },
    ],
    festivalName: 'EDC Orlando',
    startDate: '2026-11-06',
    endDate: '2026-11-08',
  };
  const args = {
    festivalName: preview.festivalName,
    crewName: preview.crewName,
    startDate: preview.startDate,
    endDate: preview.endDate,
    inviteCode: 'ABC123',
    origin: 'https://festie.us',
  };

  it('is one all-day event over the festival dates, with an exclusive end', () => {
    const ics = renderInviteIcs(args);
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR'));
    assert.equal(ics.split('BEGIN:VEVENT').length - 1, 1);
    assert.ok(ics.includes('\r\nDTSTART;VALUE=DATE:20261106\r\n'));
    assert.ok(ics.includes('\r\nDTEND;VALUE=DATE:20261109\r\n'));
    assert.ok(ics.includes('PRODID:-//Festie//Invite//EN'));
    assert.ok(ics.includes('X-WR-CALNAME:EDC Orlando'));
    assert.ok(ics.includes('SUMMARY:Crew invite: EDC Orlando'));
    assert.ok(ics.includes('UID:invite-ABC123@https://festie.us'));
    assert.ok(!ics.includes('VALARM'));
    assert.ok(!ics.includes('LOCATION:'));
  });

  it('crosses a month end for the exclusive end date', () => {
    const ics = renderInviteIcs({ ...args, startDate: '2026-12-30', endDate: '2026-12-31' });
    assert.ok(ics.includes('DTEND;VALUE=DATE:20270101'));
  });

  it('holds the invite URL and no owner, member or user id', () => {
    // Unfold first so a folded line cannot hide or split a string.
    const ics = renderInviteIcs(args).replace(/\r\n /g, '');
    assert.ok(ics.includes('DESCRIPTION:Crew invite to Bass Gang on Festie: https://festie.us/join/ABC123'));
    for (const leak of ['Ana Lopez', 'Ben Ortiz', 'ana', 'ben', 'u-1', 'u-2']) {
      assert.ok(!ics.includes(leak), `ICS leaks ${leak}`);
    }
    assert.ok(!/u-\d/.test(ics));
  });

  it('escapes commas and semicolons in the crew name', () => {
    const ics = renderInviteIcs({ ...args, crewName: 'Bass, Gang; Crew' }).replace(/\r\n /g, '');
    assert.ok(ics.includes('Crew invite to Bass\\, Gang\\; Crew on Festie'));
  });

  it('falls back to generic names without a festival name', () => {
    const ics = renderInviteIcs({ ...args, festivalName: null });
    assert.ok(ics.includes('SUMMARY:Crew invite: Festival'));
    assert.ok(ics.includes('X-WR-CALNAME:Festie'));
  });
});

// ---------------------------------------------------------------------------
// GET /join/:code/og.png
// ---------------------------------------------------------------------------

describe('invite-pages: GET /join/:code/og.png', () => {
  const CREW = { id: 'c1', name: 'Night Owls', festivalId: 'fest-1', maxMembers: 3 };
  const FESTIVAL = { id: 'fest-1', name: 'EDC Orlando', publishedAt: '2026-01-01T00:00:00.000Z', days: [{ date: '2026-11-06' }] };
  const SITE_CARD = Buffer.from('the site card');
  const tempDirs: string[] = [];
  after(() => tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

  function inviteApp(opts: { crew?: object | null; expired?: object; festival?: object; members?: number; throws?: boolean } = {}) {
    // The site card lies beside the SPA shell.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'festie-invite-og-'));
    tempDirs.push(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), '<title>shell</title>');
    fs.writeFileSync(path.join(dir, 'og-image.png'), SITE_CARD);
    const limits: [number, string][] = [];
    const log = { info() {}, warn() {}, debug() {}, error: mock.fn() };
    const getByInviteCode = mock.fn(async (_code: string) => {
      if (opts.throws) throw new Error('db down');
      return opts.crew === undefined ? CREW : opts.crew;
    });
    const app = express();
    app.use(createPageRoutes({
      express,
      config: { PUBLIC_ORIGIN: 'https://festie.us', PUBLIC_DIR: dir, WEB_DIST: dir, AUTH_RATE_LIMIT_MAX: 10 },
      rateLimit: (max: number, scope: string) => {
        limits.push([max, scope]);
        return (_req: unknown, _res: unknown, next: () => void) => next();
      },
      log,
      stores: {
        crews: {
          getByInviteCode,
          getExpiredByInviteCode: async () => opts.expired ?? null,
          getMembers: async () => Array.from({ length: opts.members ?? 1 }, (_, i) => ({ userId: `u${i}`, role: 'member', username: `m${i}` })),
        },
      },
      getFestivalById: async () => opts.festival ?? FESTIVAL,
    } as any));
    return { app, limits, log, getByInviteCode };
  }
  const get = (app: express.Express, code = 'abc123') => request(app).get(`/join/${code}/og.png`).buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  });

  it('draws a 1200x630 PNG for a good code, with the page headers and its own rate limit', async () => {
    const { app, limits, getByInviteCode } = inviteApp();
    const res = await get(app, 'abc-123');
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'image/png');
    assert.equal(res.headers['cache-control'], 'public, max-age=60');
    assert.equal(res.headers['x-robots-tag'], 'noindex');
    assert.equal(getByInviteCode.mock.calls[0]!.arguments[0], 'ABC123');
    assert.deepEqual(limits.filter(([, scope]) => scope === 'crew-invite-og'), [[30, 'crew-invite-og']]);
    const meta = await sharp(res.body).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['png', 1200, 630]);
  });

  it('answers the same site card for a wrong, malformed, expired, locked and full invite', async () => {
    const cases = {
      wrong: inviteApp({ crew: null }),
      expired: inviteApp({ crew: null, expired: { id: 'c1' } }),
      locked: inviteApp({ crew: { ...CREW, inviteLocked: true } }),
      full: inviteApp({ members: 3 }),
    };
    const answers = [await get(cases.wrong.app, '%3C%3E')];
    for (const { app } of Object.values(cases)) answers.push(await get(app));
    for (const res of answers) {
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, SITE_CARD);
      assert.equal(res.headers['content-type'], 'image/png');
      assert.equal(res.headers['cache-control'], 'public, max-age=60');
      assert.equal(res.headers['x-robots-tag'], 'noindex');
    }
  });

  it('answers an empty 500 with no-store when loading fails, and logs no code', async () => {
    const { app, log } = inviteApp({ throws: true });
    const res = await get(app);
    assert.equal(res.status, 500);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.length, 0);
    assert.ok(!JSON.stringify(log.error.mock.calls.map((c) => c.arguments)).includes('ABC123'));
  });

  it('renders a crew name with markup and control characters', async () => {
    const { app } = inviteApp({ crew: { ...CREW, name: '</text><script>\u0001 & "Owls"' } });
    const res = await get(app);
    assert.equal(res.status, 200);
    assert.equal((await sharp(res.body).metadata()).width, 1200);
  });
});

// ---------------------------------------------------------------------------
// renderInviteErrorPage
// ---------------------------------------------------------------------------

describe('invite-pages: renderInviteErrorPage', () => {
  it('returns valid HTML document', () => {
    const html = renderInviteErrorPage(INVITE_ERROR_MESSAGES.expired);
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('</html>'));
  });

  it('contains the error title', () => {
    const html = renderInviteErrorPage(INVITE_ERROR_MESSAGES.invalid);
    assert.ok(html.includes('<title>This invite doesn&#39;t work · Festie</title>'));
    assert.ok(html.includes('<h1>This invite doesn&#39;t work</h1>'));
  });

  it('has the locked message', () => {
    assert.equal(INVITE_ERROR_MESSAGES.locked, "This crew isn't taking new members.");
    const html = renderInviteErrorPage(INVITE_ERROR_MESSAGES.locked);
    assert.ok(html.includes('This crew isn&#39;t taking new members.'));
  });

  it('contains the escaped error message', () => {
    const expired = renderInviteErrorPage(INVITE_ERROR_MESSAGES.expired);
    assert.ok(expired.includes('This invite has expired. Ask someone in the crew for a new link.'));
    const invalid = renderInviteErrorPage(INVITE_ERROR_MESSAGES.invalid);
    assert.ok(invalid.includes('We couldn&#39;t find a crew with this code. Check the link or ask for a new one.'));
  });

  it('links Open Festie relative, so it keeps the origin the visitor is on', () => {
    const html = renderInviteErrorPage('error');
    assert.ok(html.includes('href="/"'));
    assert.ok(!html.includes('https://'));
    assert.ok(html.includes('Open Festie'));
  });

  it('HTML-escapes the message', () => {
    const html = renderInviteErrorPage('<script>alert("xss")</script>');
    assert.ok(!html.replace(pageThemeInlineTag(), '').includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;'));
  });

  it('escapes ampersands in error message', () => {
    const html = renderInviteErrorPage('A & B');
    assert.ok(html.includes('A &amp; B'));
  });

  it('carries the mark and an aqua Open Festie button', () => {
    const html = renderInviteErrorPage('error');
    assert.ok(html.includes('class="ds-lockup"') && html.includes('aria-label="Festie"'));
    assert.ok(html.includes('<a class="ds-cta" href="/">Open Festie</a>'));
    assert.ok(!/d6154f|ff5c85/i.test(html));
  });

  it('contains viewport meta tag', () => {
    const html = renderInviteErrorPage('error');
    assert.ok(html.includes('width=device-width, initial-scale=1.0'));
  });
});
