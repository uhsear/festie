// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Unit tests (no DB) for the share page link previews: og:image, JSON-LD,
 * 12-hour times, the compare call to action, the og.png route and the vanity JSON route.
 */

import assert from 'node:assert/strict';
import { describe, test, mock } from 'node:test';
import express from 'express';
import request from 'supertest';
import sharp from 'sharp';
import { buildShareOgSvg, buildFestivalOgSvg, buildInviteOgSvg, buildSetOgSvg, pickOgArtists } from '../lib/helpers/share-og-image.js';
import { colors } from '../packages/shared/src/tokens/colors';
import { contrastRatio } from '../packages/shared/src/utils/lockscreenModel';
import { festieIconParts } from '../packages/shared/src/brand/icons';
import { FESTIE_NAME_FLAG_PATH, FESTIE_NAME_LETTERS_PATH } from '../packages/shared/src/brand/festieMark';
import { festivalTint, posterBand } from '../packages/shared/src/utils/festivalTint';
import { PAGE_THEME_CSP_HASH, pageThemeInlineTag } from '../lib/page-theme-script';
import { HALF, expectLayout, inkOf, partsOf, words } from './_og-card';

const noopLog = { info() {}, warn() {}, error() {}, debug() {} };

function makeFestival(overrides: any = {}) {
  return {
    id: 'f1', name: 'Test Fest', location: 'Somewhere', b2bSeparator: 'b2b',
    stages: [{ id: 'stg-1', name: 'Main', color: '#ff3366' }],
    days: [
      {
        label: 'Friday', date: '2026-06-05',
        sets: [
          { id: 'set-a', artist: 'Alpha', stageId: 'stg-1', startTime: '21:30', endTime: '22:45' },
          { id: 'set-b', artist: 'Bravo', stageId: 'stg-1', startTime: null, endTime: null },
        ],
      },
      {
        label: 'Saturday', date: '2026-06-06',
        sets: [{ id: 'set-c', artist: 'Charlie', stageId: 'stg-1', startTime: '20:00', endTime: '' }],
      },
    ],
    ...overrides,
  };
}

function makeDeps(overrides: any = {}) {
  const festival = overrides.festival ?? makeFestival();
  return {
    express,
    config: { NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://localhost:3000' },
    log: noopLog,
    stores: {
      users: {
        getByUsername: mock.fn(async () => overrides.user ?? null),
      },
      profiles: {
        getById: mock.fn(async (id: string) => ({
          id, userId: 'u1', festivalId: 'f1',
          picks: overrides.picks ?? { 'set-a': 'must', 'set-b': 'want-to-see', 'set-c': 'maybe' },
        })),
      },
      // T22 share links: tokens resolve to a profile; a reset token resolves to null.
      shareLinks: {
        findProfileId: mock.fn(async (id: string) => (id === 'reset-token' ? null : 'p1')),
        newestProfile: mock.fn(async () => ({ profileId: 'p1', festivalId: 'f1', festivalName: festival.name })),
      },
    },
    getFestivalById: mock.fn(async () => festival),
    getUserById: mock.fn(async (id: any) => ({ id, username: 'testuser' })),
    buildAvatarUrl: mock.fn(() => ''),
    rateLimit: () => (_req: any, _res: any, next: any) => next(),
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: any, msg: any, code: any) =>
      res.status(status).json({ data: null, error: { message: msg, status, code: code || 'ERROR' } }),
    ErrorCodes: { INVALID_INPUT: 'INVALID_INPUT', NOT_FOUND: 'NOT_FOUND', INTERNAL_ERROR: 'INTERNAL_ERROR' },
  };
}

async function buildApp(overrides: any = {}) {
  const { default: createShareRoutes } = await import('../routes/share.js');
  const app = express();
  app.use('/s', createShareRoutes(makeDeps(overrides) as any));
  return app;
}

function jsonLdBlocks(html: string) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
}

const binaryParser = (res: any, cb: any) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('share page previews', () => {
  test('names sets like the festival page and suffixes the title with Festie', async () => {
    const festival = makeFestival({
      days: [{ label: 'Friday', date: '2026-06-05', sets: [
        { id: 'set-a', displayName: 'Shown Name', stageId: 'stg-1', startTime: '21:30' },
        { id: 'set-b', stageId: 'stg-1', startTime: '22:30' },
      ] }],
    });
    const res = await request(await buildApp({ festival, picks: { 'set-a': 'must', 'set-b': 'must' } })).get('/s/tok123');
    assert.ok(res.text.includes('>Shown Name<') && res.text.includes('>Artist TBA<'));
    assert.ok(!res.text.includes('>undefined<'));
    assert.ok(res.text.includes("<title>testuser's Test Fest picks · Festie</title>"));
  });

  test('corrects a weekday label that contradicts the date', async () => {
    // 2026-12-24 is a Thursday.
    const festival = makeFestival({
      days: [{ label: 'Friday', date: '2026-12-24', sets: [{ id: 'set-a', artist: 'Alpha', stageId: 'stg-1', startTime: '21:30' }] }],
    });
    const res = await request(await buildApp({ festival, picks: { 'set-a': 'must' } })).get('/s/tok123');
    assert.ok(res.text.includes('<h2>Thursday <span class="share-date">Dec 24</span></h2>'));
    assert.ok(!res.text.includes('Friday'));
  });

  test('has og:image, a large twitter card, theme-color and one Event JSON-LD block', async () => {
    const res = await request(await buildApp()).get('/s/tok123');
    assert.equal(res.status, 200);
    assert.match(res.text, /<meta property="og:image" content="http:\/\/localhost:3000\/s\/tok123\/og\.png">/);
    assert.ok(res.text.includes('<meta name="twitter:card" content="summary_large_image">'));
    assert.ok(!res.text.includes('content="summary"'));
    assert.ok(res.text.includes('<meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)">'));
    assert.ok(res.text.includes('og:image:alt" content="testuser&#39;s picks for Test Fest"'));
    const blocks = jsonLdBlocks(res.text);
    assert.equal(blocks.length, 1);
    const event = JSON.parse(blocks[0]!);
    assert.equal(event['@type'], 'Event');
    assert.equal(event.name, 'Test Fest');
    assert.equal(event.startDate, '2026-06-05');
    assert.equal(event.endDate, '2026-06-06');
    assert.equal(event.url, 'http://localhost:3000/s/tok123');
    assert.deepEqual(event.image, ['http://localhost:3000/s/tok123/og.png']);
    assert.equal(event.location.name, 'Somewhere');
  });

  test('a festival name cannot break out of the title or the JSON-LD script', async () => {
    const res = await request(await buildApp({ festival: makeFestival({ name: '</script><b>x' }) })).get('/s/tok123');
    assert.equal(res.status, 200);
    assert.ok(res.text.includes('&lt;/script&gt;&lt;b&gt;x'));
    assert.ok(!res.text.includes('<b>x'));
    const [block] = jsonLdBlocks(res.text);
    assert.ok(block!.includes('\\u003c/script\\u003e'));
    assert.equal(JSON.parse(block!).name, '</script><b>x');
  });

  test('geo appears only when latitude and longitude are numbers', async () => {
    const withGeo = await request(await buildApp({ festival: makeFestival({ latitude: 28.5, longitude: -81.4 }) })).get('/s/tok123');
    const geo = JSON.parse(jsonLdBlocks(withGeo.text)[0]!).location.geo;
    assert.deepEqual(geo, { '@type': 'GeoCoordinates', latitude: 28.5, longitude: -81.4 });

    for (const coords of [{}, { latitude: '28.5', longitude: '-81.4' }, { latitude: null, longitude: null }]) {
      const res = await request(await buildApp({ festival: makeFestival(coords) })).get('/s/tok123');
      assert.equal(JSON.parse(jsonLdBlocks(res.text)[0]!).location.geo, undefined);
    }
  });

  test('times render 12-hour, start only without an end, and TBA without a start', async () => {
    const res = await request(await buildApp()).get('/s/tok123');
    assert.ok(res.text.includes('<time class="fp-set-time" datetime="21:30">9:30 PM <span>to 10:45 PM</span></time>'));
    assert.ok(res.text.includes('<time class="fp-set-time" datetime="20:00">8:00 PM</time>'));
    assert.ok(res.text.includes('<time class="fp-set-time">TBA</time>'));
    assert.ok(!res.text.replaceAll('datetime="21:30"', '').includes('21:30'));
  });

  test('each row names its priority beside the sign, with the stage', async () => {
    const res = await request(await buildApp()).get('/s/tok123');
    const lines = [...res.text.matchAll(/<div class="fp-set-line">(.*?)<\/div>/g)].map((m) => m[1]!);
    assert.deepEqual(lines.map((line) => line.replace(/<[^>]*>/g, ' ').replace(/ +/g, ' ').trim()), ['Main Must', 'Main Want', 'Main Maybe']);
    assert.deepEqual(lines.map((line) => /var\((--pr-\w+)\)/.exec(line)![1]), ['--pr-must', '--pr-want', '--pr-maybe']);
    for (const line of lines) assert.match(line, /<svg [^>]*aria-hidden="true"/, 'the word is there, so the sign is not read');
  });

  test('the cloth holds the name, the festival and the dates, and a photo stands in the facts row only when there is one', async () => {
    const res = await request(await buildApp()).get('/s/tok123');
    assert.ok(res.text.includes(`<div class="ds-cloth" style="--cloth: ${colors.accent.aqua}; `));
    assert.ok(res.text.includes("<h1>testuser's picks</h1><p>Test Fest · Jun 5–6, 2026</p></div>"));
    assert.ok(!res.text.includes('<img'));
    const { default: createShareRoutes } = await import('../routes/share.js');
    const app = express();
    app.use('/s', createShareRoutes({ ...makeDeps(), buildAvatarUrl: () => '/avatars/a.png"x' } as any));
    const photo = await request(app).get('/s/tok123');
    assert.ok(photo.text.includes('<div class="share-stats"><img class="ds-face" src="/avatars/a.png&quot;x" alt="">'));
  });

  test('call to action links to the compare page and the app', async () => {
    const upcoming = makeFestival({ days: makeFestival().days.map((day: any) => ({ ...day, date: '2999-06-05' })) });
    const res = await request(await buildApp({ festival: upcoming })).get('/s/tok123');
    assert.ok(res.text.includes('href="http://localhost:3000/friend-picks?from=tok123">Compare picks</a>'));
    assert.ok(res.text.includes('href="http://localhost:3000/friend-picks?from=tok123#add">Add to my picks</a>'));
    assert.ok(res.text.includes('<a class="ds-cta ds-cta-quiet ds-open-app" href="festie://friend-picks?from=tok123">Open in app</a>'));
    // A computer has no app to open, so the pill shows only on touch devices.
    assert.match(res.text, /@media \(hover: hover\) and \(pointer: fine\) \{ \.ds-head \.ds-open-app \{ display: none; \} \}/);
    assert.ok(res.text.includes('href="http://localhost:3000/?ref=share-picks">Plan your own days</a>'));
    assert.ok(!res.text.includes('Compare picks with your crew on Festie'));
  });

  test('a finished or archived festival keeps the compare link and offers nothing to add', async () => {
    const dated = (date: string, extra = {}) => makeFestival({ days: makeFestival().days.map((day: any) => ({ ...day, date })), ...extra });
    for (const festival of [dated('2020-06-05'), dated('2999-06-05', { archivedAt: '2026-06-10T00:00:00.000Z' })]) {
      const res = await request(await buildApp({ festival })).get('/s/tok123');
      assert.ok(res.text.includes('href="http://localhost:3000/friend-picks?from=tok123">Compare picks</a>'));
      assert.ok(!res.text.includes('Add to my picks') && !res.text.includes('#add'));
    }
  });

  test('a viewer can report the page by mail, with the page address in the subject', async () => {
    const res = await request(await buildApp()).get('/s/tok123');
    const subject = encodeURIComponent('Report a shared page: http://localhost:3000/s/tok123');
    assert.ok(res.text.includes(`href="mailto:support@festie.us?subject=${subject}">Report this page`));
  });

  test('vanity page links use u/<username> as the ref', async () => {
    const app = await buildApp({ user: { id: 'u1', username: 'testuser', publicSchedule: true } });
    const res = await request(app).get('/s/u/TestUser');
    assert.equal(res.status, 200);
    assert.ok(res.text.includes('/friend-picks?from=u%2Ftestuser'));
    assert.ok(res.text.includes('festie://friend-picks?from=u%2Ftestuser'));
    assert.ok(res.text.includes('content="http://localhost:3000/s/u/testuser/og.png"'));
  });
});

describe('GET og.png', () => {
  test('token route returns a 1200x630 PNG with private, no-cache', async () => {
    const res = await request(await buildApp()).get('/s/tok123/og.png').buffer(true).parse(binaryParser);
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'image/png');
    assert.equal(res.headers['cache-control'], 'private, no-cache');
    assert.equal(res.headers['x-robots-tag'], 'noindex');
    const png: Buffer = res.body;
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const meta = await sharp(png).metadata();
    assert.equal(meta.width, 1200);
    assert.equal(meta.height, 630);
  });

  test('a reset token returns a plain 404', async () => {
    const res = await request(await buildApp()).get('/s/reset-token/og.png');
    assert.equal(res.status, 404);
    assert.equal(res.text, '');
  });

  test('vanity route serves a public user and 404s a private one', async () => {
    const pub = await request(await buildApp({ user: { id: 'u1', username: 'testuser', publicSchedule: true } }))
      .get('/s/u/testuser/og.png').buffer(true).parse(binaryParser);
    assert.equal(pub.status, 200);
    assert.equal(pub.headers['content-type'], 'image/png');

    const priv = await request(await buildApp({ user: { id: 'u1', username: 'testuser', publicSchedule: false } }))
      .get('/s/u/testuser/og.png');
    assert.equal(priv.status, 404);
  });
});

describe('GET /s/u/:username/json', () => {
  test('returns 404 for a private user', async () => {
    const res = await request(await buildApp({ user: { id: 'u1', username: 'testuser', publicSchedule: false } }))
      .get('/s/u/testuser/json');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('returns 400 for an invalid username', async () => {
    const res = await request(await buildApp()).get('/s/u/bad!name/json');
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_INPUT');
  });

  test('returns the payload with festival.b2bSeparator for a public user', async () => {
    const res = await request(await buildApp({ user: { id: 'u1', username: 'testuser', publicSchedule: true } }))
      .get('/s/u/testuser/json');
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'private, no-cache');
    assert.equal(res.body.data.username, 'testuser');
    assert.equal(res.body.data.festivalId, 'f1');
    assert.equal(res.body.data.festival.b2bSeparator, 'b2b');
    assert.equal(res.body.data.festival.days.length, 2);
  });

  test('token JSON also carries b2bSeparator, null when unset', async () => {
    const res = await request(await buildApp({ festival: makeFestival({ b2bSeparator: undefined }) })).get('/s/tok123/json');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.festival.b2bSeparator, null);
  });
});

const LONG_NAME = 'Moonlit Orchard Music & Arts Festival';
const LONG_LATIN = 'W'.repeat(32);
const NAME_300 = 'Harbour Lights '.repeat(20);
const CJK_A = '音乐节音乐节音乐节音乐节音乐节音乐节音乐节音乐节';
const CJK_B = '你好我们你好我们你好我们你好我们你好我们你好我们你好我们你好我们';
const EMOJI_NAME = '🎉🎶🎪🎧🎉🎶🎪🎧🎉🎶🎪🎧🎉🎶🎪🎧🎉🎶🎪🎧';

const count = (svg: string, part: string) => svg.split(part).length - 1;

describe('buildShareOgSvg', () => {
  const base = { username: 'sam', festivalName: 'Fest', artists: ['A', 'B'], total: 3, must: 1 };

  test('escapes every text value and drops characters that XML cannot hold', async () => {
    const svg = await buildShareOgSvg({ ...base, username: '<u>&', festivalName: '</text><script>', artists: ['<x>', 'A "B"\u0001\uD800'] });
    assert.ok(!svg.includes('<script>') && !svg.includes('<u>') && !svg.includes('<x>'));
    assert.deepEqual(words(svg), ['&lt;u&gt;&amp;&#39;s picks', '&lt;x&gt;', 'A &quot;B&quot;', '+1 at &lt;/text&gt;&lt;script&gt;']);
    assert.ok(!svg.includes('>FESTIE<'), 'the wordmark is outlined, not live text');
    await sharp(Buffer.from(svg)).png().toBuffer();
  });

  test('counts the picks that are not on the card', async () => {
    const note = async (o: object) => words(await buildShareOgSvg({ ...base, ...o })).at(-1);
    assert.equal(await note({}), '+1 at Fest');
    assert.equal(await note({ artists: ['A', 'B', 'C', 'D', 'E'], total: 23 }), '+20 at Fest');
    assert.equal(await note({ total: 2 }), 'Fest', 'nothing left to count');
    // Picks whose sets have no name leave no row, so the line counts them all.
    assert.equal(await note({ artists: [], total: 1 }), '1 set at Fest');
    assert.equal(await note({ artists: [], total: 3 }), '3 sets at Fest');
  });

  test('draws a zero-pick card', async () => {
    const svg = await buildShareOgSvg({ ...base, artists: [], total: 0, must: 0 });
    assert.deepEqual(words(svg), ['sam&#39;s picks', 'No picks yet', 'Fest']);
    await expectLayout(svg, 1);
  });

  test('shows the longest username in full, at most 3 acts, and a long festival name on two lines', async () => {
    const svg = await buildShareOgSvg({ ...base, username: 'u'.repeat(30), festivalName: LONG_NAME, artists: ['A'.repeat(80), 'b', 'c', 'fourth'], total: 23 });
    const [user, first, , , ...note] = words(svg);
    assert.equal(user, `${'u'.repeat(30)}&#39;s picks`);
    assert.match(first!, /^A{20,}…$/);
    assert.ok(!svg.includes('fourth'));
    assert.equal(note.join(' '), '+20 at Moonlit Orchard Music &amp; Arts Festival');
    await expectLayout(svg, 1);
  });
});

describe('OG card brand and layout', () => {
  const plan = { username: 'sam', festivalName: 'EDC Orlando 2026', artists: ['Must 1', 'Must 2', 'Want 1'], total: 9, must: 2 };
  const fest = { festivalName: 'EDC Orlando 2026', dateRange: 'Nov 6–8, 2026', location: 'Tinker Field, Orlando, FL' };

  test('both cards draw the Festie name from the shared paths, flat on the stage ground, with no brand font', async () => {
    for (const svg of [await buildShareOgSvg(plan), await buildFestivalOgSvg(fest)]) {
      const { name } = partsOf(svg);
      assert.ok(name.startsWith('<g transform="translate(934 524) scale(0.42)">'));
      assert.ok(name.includes(`<path fill="${colors.accent.aqua}" d="${FESTIE_NAME_FLAG_PATH}"/>`));
      assert.ok(name.includes(`<path fill="${colors.text.primary}" d="${FESTIE_NAME_LETTERS_PATH}"/>`));
      assert.ok(svg.includes(`<rect width="1200" height="630" fill="${colors.bg.primary}"/>`));
      // Coral stays on the Must signs (danger and must mean coral); the brand paths carry none.
      assert.ok(!svg.includes(`<path fill="${colors.accent.coral}"`) && !svg.includes('Gradient') && !svg.includes('080810'));
    }
  });

  test('plan card gives each sign the shape and colour of its own priority and carries no festival hue', async () => {
    const svg = await buildShareOgSvg(plan);
    const { signs } = partsOf(svg);
    const fills = signs.map((sign) => /fill="([^"]+)"/.exec(sign)![1]);
    assert.deepEqual(fills, [colors.priority.must, colors.priority.must, colors.priority.want]);
    assert.deepEqual(signs.map((sign) => /data-sign="([^"]+)"/.exec(sign)![1]), ['must', 'must', 'want']);
    for (const [i, key] of (['must', 'must', 'want'] as const).entries()) {
      for (const { d } of festieIconParts(key, true)) assert.ok(signs[i]!.includes(`d="${d}"`), key);
    }
    assert.ok(partsOf(svg).shapes[0]!.startsWith(`<path fill="${colors.accent.aqua}"`));
    assert.ok(!svg.includes(posterBand(plan.festivalName).colour));
  });

  test('festival card carries exactly one shape in the festival hue, with the name, the dates and the place', async () => {
    const svg = await buildFestivalOgSvg(fest);
    const { colour } = posterBand(fest.festivalName);
    assert.ok(partsOf(svg).shapes[0]!.startsWith(`<path fill="${colour}"`));
    assert.equal(count(svg, colour), 1);
    assert.deepEqual(words(svg), ['EDC Orlando 2026', 'Nov 6–8, 2026', 'Tinker Field, Orlando, FL']);
  });

  test('festival card turns a hue near aqua instead of going grey', async () => {
    const near = 'Beta';
    const { hue, colour } = posterBand(near);
    assert.notEqual(hue, festivalTint(near).hue);
    const svg = await buildFestivalOgSvg({ ...fest, festivalName: near });
    assert.equal(count(svg, colour), 1);
    assert.ok(!svg.includes(colors.stage.fallback));
  });

  test('an ended festival with a place on two lines keeps every word', async () => {
    const location = 'Central Florida Fairgrounds, Orlando, FL';
    const svg = await buildFestivalOgSvg({ ...fest, location, ended: true });
    assert.equal(words(svg)[1], 'Ended, Nov 6–8, 2026');
    assert.equal(words(svg).slice(2).join(' '), location);
    const baselines = partsOf(svg).texts.map((t) => Number(/ y="([\d.]+)"/.exec(t)![1]));
    assert.ok(baselines[2]! - baselines[1]! > 58, 'the dates move up to make room for two lines');
    await expectLayout(svg, 1);
  });

  test('both cards stay under 80 KB', async () => {
    for (const svg of [await buildShareOgSvg({ ...plan, festivalName: LONG_NAME }), await buildFestivalOgSvg({ ...fest, festivalName: LONG_NAME })]) {
      const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 7 }).toBuffer();
      assert.ok(png.length < 80 * 1024, `${png.length} bytes`);
    }
  });
});

describe('OG card fonts', () => {
  const plan = { username: 'sam', total: 2, must: 1 };
  const fest = { dateRange: 'Nov 6–8, 2026', location: 'Field' };
  /** The title rows of a festival card, as raw pixels, so two names can be compared. */
  const titleRows = (png: Buffer) => sharp(png).extract({ left: 164, top: 100, width: 968, height: 220 }).raw().toBuffer();

  test('real, long, CJK, emoji and one-word names keep every part inside the margins, on the cloth and apart', async () => {
    for (const festivalName of ['EDC', LONG_NAME, LONG_LATIN, NAME_300, CJK_A, EMOJI_NAME]) {
      const festival = await buildFestivalOgSvg({ ...fest, festivalName, dateRange: festivalName });
      await expectLayout(festival, words(festival).length - 2);
      await expectLayout(await buildShareOgSvg({ ...plan, festivalName, artists: [festivalName, festivalName.slice(0, 20)] }), 1);
    }
  });

  test('CJK names draw real glyphs: different strings give different pixels, not identical tofu boxes', async () => {
    const [a, b, blank] = await Promise.all([CJK_A, CJK_B, 'Fest'].map(async (festivalName) =>
      titleRows(await sharp(Buffer.from(await buildFestivalOgSvg({ ...fest, festivalName }))).png().toBuffer())));
    assert.notDeepEqual(a, b);
    assert.notDeepEqual(a, blank);
  });

  test('an emoji name draws glyphs, not blank space', async () => {
    const texts = partsOf(await buildFestivalOgSvg({ ...fest, festivalName: EMOJI_NAME })).texts;
    const covered = (await inkOf(texts[0]!)).filter((v) => v > HALF).length;
    assert.ok(covered > 5000, `${covered} px of ink`);
  });
});

describe('buildSetOgSvg', () => {
  const base = { artist: 'Kaskade', stageColor: '#F472B6', when: 'Sat 10:31 PM · Kinetic Field', festivalName: 'EDC Orlando 2026' };
  const fillOf = (svg: string) => /fill="([^"]+)"/.exec(partsOf(svg).shapes[0]!)![1]!;

  test('puts the act on a flag in the stage colour, with the time, the stage and the festival below', async () => {
    const svg = await buildSetOgSvg(base);
    assert.equal(fillOf(svg), '#f472b6');
    assert.deepEqual(words(svg), ['Kaskade', 'Sat 10:31 PM · Kinetic Field', 'EDC Orlando 2026']);
    await expectLayout(svg, 1);
  });

  test('keeps a 51-character act in full on two lines, and cuts a joined name of 3000 characters', async () => {
    const artist = 'Skull Machine (Black Tiger Sex Machine x Kai Wachi)';
    const svg = await buildSetOgSvg({ ...base, artist, festivalName: LONG_NAME });
    assert.equal(words(svg).slice(0, 2).join(' '), artist);
    assert.ok((await expectLayout(svg, 2)).length < 80 * 1024);
    const joined = await buildSetOgSvg({ ...base, artist: Array.from({ length: 200 }, (_, i) => `Artist ${i}`).join(' b2b ') });
    assert.ok(words(joined)[1]!.endsWith('…'));
    await expectLayout(joined, 2);
  });

  test('keeps the ink readable on dark and light stage colours', async () => {
    for (const stageColor of ['#000000', '#6D28D9', '#1e3a8a', '#777777', '#22D3EE', '#ffffff', '#f00']) {
      const svg = await buildSetOgSvg({ ...base, stageColor });
      const ink = /fill="([^"]+)"/.exec(partsOf(svg).texts[0]!)![1]!;
      assert.ok(contrastRatio(ink, fillOf(svg)) >= 4.4, `${stageColor}: ${ink} on ${fillOf(svg)}`);
      assert.ok(contrastRatio(fillOf(svg), colors.bg.primary) >= 3, `${stageColor} on the ground`);
    }
  });

  test('takes the festival colour when the stage has none, and never prints a bad colour', async () => {
    for (const stageColor of [null, undefined, '', '"/><script>']) {
      const svg = await buildSetOgSvg({ ...base, stageColor });
      assert.equal(fillOf(svg), posterBand(base.festivalName).colour);
      assert.ok(!svg.includes('<script>'));
    }
  });
});

describe('buildInviteOgSvg', () => {
  const base = { crewName: 'Night Owls', festivalName: 'EDC Orlando 2026', dateRange: 'Nov 6–8, 2026' };

  /** The lines of the crew name, which are the ones that stand on the cloth. */
  const crewLines = (svg: string) => words(svg).slice(0, words(svg).indexOf('saved you a spot'));

  test('shows the crew on the flag of its festival, then the offer, the festival and the dates', async () => {
    const svg = await buildInviteOgSvg(base);
    assert.deepEqual(words(svg).slice(0, 2), ['Night Owls', 'saved you a spot']);
    assert.equal(words(svg).slice(2).join(' ').replaceAll('\u00a0', ' '), 'EDC Orlando 2026, Nov 6–8, 2026');
    assert.ok(partsOf(svg).shapes[0]!.startsWith(`<path fill="${posterBand(base.festivalName).colour}"`));
    assert.ok(svg.includes(`<rect width="1200" height="630" fill="${colors.bg.primary}"/>`));
    await expectLayout(svg, 1);
  });

  test('keeps the dates together on one line', async () => {
    // With plain spaces this name leaves room for all but the year on its own line.
    const lines = words(await buildInviteOgSvg({ ...base, festivalName: 'Moonlit Orchard Fest 2027' })).slice(2);
    assert.deepEqual(lines.map((line) => line.replaceAll('\u00a0', ' ')), ['Moonlit Orchard Fest 2027,', 'Nov 6–8, 2026']);
  });

  test('ends after the offer when the crew has no festival', async () => {
    const svg = await buildInviteOgSvg({ ...base, festivalName: null, dateRange: null });
    assert.deepEqual(words(svg), ['Night Owls', 'saved you a spot']);
    assert.ok(partsOf(svg).shapes[0]!.startsWith(`<path fill="${colors.accent.aqua}"`));
    await expectLayout(svg, 1);
  });

  test('keeps names of every length clear of the flag and of each other, whole up to 60 characters', async () => {
    const crews = [
      'Night Owls', 'Sunrise Crew Forever Together', 'The Sunset Set Survivors of Orlando West',
      'The Extremely Coordinated Sunrise Breakfast Burrito Alliance', '音乐节音乐节音乐节音乐节音乐节音乐节',
    ];
    for (const crewName of crews) {
      for (const festivalName of [base.festivalName, LONG_NAME]) {
        const svg = await buildInviteOgSvg({ ...base, crewName, festivalName });
        const crew = crewLines(svg);
        assert.equal(crew.join('').replaceAll(' ', ''), crewName.replaceAll(' ', ''), 'the whole name');
        const png = await expectLayout(svg, crew.length);
        assert.ok(png.length < 80 * 1024, `${png.length} bytes for ${crewName}`);
      }
    }
  });

  test('breaks one unbroken 60-character word and never returns an empty name', async () => {
    const svg = await buildInviteOgSvg({ ...base, crewName: 'W'.repeat(60) });
    const crew = crewLines(svg);
    assert.deepEqual(crew, Array(3).fill('W'.repeat(20)), 'the whole word on three lines');
    await expectLayout(svg, crew.length);
  });

  test('escapes both names', async () => {
    const svg = await buildInviteOgSvg({ ...base, crewName: '<b>&', festivalName: '"><image href="x"/>' });
    assert.ok(!svg.includes('<b>') && !svg.includes('<image'));
    assert.equal(words(svg)[0], '&lt;b&gt;&amp;');
  });
});

describe('pickOgArtists', () => {
  test('Must first, then Want; by day, then festival time with past-midnight last; TBA last; maybe left out', () => {
    const festival = {
      days: [
        {
          sets: [
            { id: 'night', artist: 'Night', startTime: '01:00' },
            { id: 'late', artist: 'Late', startTime: '23:30' },
            { id: 'tba', artist: 'Tba', startTime: null },
            { id: 'want1', artist: 'Want1', startTime: '18:00' },
            { id: 'maybe', artist: 'Maybe', startTime: '12:00' },
          ],
        },
        { sets: [{ id: 'day2', artist: 'DayTwo', startTime: '14:00' }] },
      ],
    };
    const picks = { night: 'must', late: 'must', tba: 'must', day2: 'must', want1: 'want-to-see', maybe: 'maybe' };
    assert.deepEqual(pickOgArtists(festival, picks, 'b2b'), ['Late', 'Night', 'DayTwo', 'Tba', 'Want1']);
  });

  test('uses the billed displayName over the joined artists', () => {
    const festival = { days: [{ sets: [{ id: 's1', artist: 'A b2b B', displayName: 'A & B', artists: [{ name: 'A' }, { name: 'B' }], startTime: '20:00' }] }] };
    assert.deepEqual(pickOgArtists(festival, { s1: 'must' }, 'b2b'), ['A & B']);
  });

  test('joins B2B artists with the festival separator', () => {
    const festival = { days: [{ sets: [{ id: 's1', artist: 'A x B', artists: [{ name: 'A' }, { name: 'B' }], startTime: '20:00' }] }] };
    assert.deepEqual(pickOgArtists(festival, { s1: 'must' }, 'x'), ['A x B']);
  });

  test('keeps a custom flat name as the share page does, and drops a set with no name', () => {
    const sets = [
      { id: 's1', artist: 'A x B (Sunset Set)', artists: [{ name: 'A' }, { name: 'B' }], startTime: '20:00' },
      { id: 's2', artist: '', artists: [], startTime: '21:00' },
    ];
    assert.deepEqual(pickOgArtists({ days: [{ sets }] }, { s1: 'must', s2: 'must' }, 'x'), ['A x B (Sunset Set)']);
  });
});

describe('share page: round 4 sparse data and errors', () => {
  test('counts only picks whose set still exists, and shows the empty state when none do', async () => {
    const stale = { 'set-a': 'must', 'gone-1': 'must', 'gone-2': 'want-to-see' };
    const res = await request(await buildApp({ picks: stale })).get('/s/tok123');
    assert.equal(res.status, 200);
    assert.ok(res.text.includes('<b>1</b> Must</span>'));
    assert.ok(res.text.includes('<b>0</b> Want</span>'));
    assert.ok(res.text.includes('content="1 Must See, 0 Want to See, 0 Maybe - 1 total pick"'));

    const none = await request(await buildApp({ picks: { 'gone-1': 'must' } })).get('/s/tok123');
    assert.ok(none.text.includes("<h2>No picks yet</h2><p>testuser hasn't saved a set at this festival.</p>"));
    assert.ok(!none.text.includes('class="share-stats"'), 'no zero counts on an empty page');
    assert.ok(none.text.includes('has not picked any sets for'));
    assert.ok(!none.text.includes('0 total picks') && !none.text.includes('Compare picks') && !none.text.includes('Add to my picks'));
    assert.ok(none.text.includes('>Open in app</a>'));
    assert.ok(none.text.includes('<a class="ds-cta" href="http://localhost:3000/?ref=share-picks">Plan your own days</a>'));
    assert.equal(none.text.split('Plan your own days').length - 1, 1, 'the quiet pill does not repeat the button');
  });

  test('answers an unexpected failure with the HTML error page, not JSON', async () => {
    const deps: any = makeDeps();
    deps.stores.shareLinks.findProfileId = mock.fn(async () => { throw new Error('db down'); });
    const { default: createShareRoutes } = await import('../routes/share.js');
    const app = express();
    app.use('/s', createShareRoutes(deps));
    const res = await request(app).get('/s/tok123');
    assert.equal(res.status, 500);
    assert.match(res.headers['content-type']!, /text\/html/);
    assert.ok(res.text.includes('We cannot load this schedule'));
    assert.ok(res.text.includes('<a class="ds-cta" href="">Try again</a>') && res.text.includes('href="mailto:support@festie.us"'), 'the link may be fine');
    assert.ok(!res.text.startsWith('{'));
  });
});
