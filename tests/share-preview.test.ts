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
import { buildShareOgSvg, buildFestivalOgSvg, pickOgArtists } from '../lib/helpers/share-og-image.js';
import { colors } from '../packages/shared/src/tokens/colors';
import { FESTIE_NAME_FLAG_PATH, FESTIE_NAME_LETTERS_PATH } from '../packages/shared/src/brand/festieMark';
import { posterBand } from '../packages/shared/src/utils/festivalTint';
import { PAGE_THEME_CSP_HASH, pageThemeInlineTag } from '../lib/page-theme-script';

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

  test('times render 12-hour, start only without an end, and Time TBA without a start', async () => {
    const res = await request(await buildApp()).get('/s/tok123');
    assert.ok(res.text.includes('<div class="share-set-time">9:30 PM – 10:45 PM</div>'));
    assert.ok(res.text.includes('<div class="share-set-time">8:00 PM</div>'));
    assert.ok(res.text.includes('<div class="share-set-time">Time TBA</div>'));
    assert.ok(!res.text.includes('21:30'));
  });

  test('call to action links to the compare page and the app', async () => {
    const res = await request(await buildApp()).get('/s/tok123');
    assert.ok(res.text.includes('href="http://localhost:3000/friend-picks?from=tok123">Compare with my picks'));
    assert.ok(res.text.includes('href="http://localhost:3000/friend-picks?from=tok123#add">Add their picks to my plan'));
    assert.ok(res.text.includes('href="festie://friend-picks?from=tok123">Open in the app'));
    assert.ok(res.text.includes('href="http://localhost:3000/?ref=share-picks">New to Festie? Plan your own schedule'));
    assert.ok(!res.text.includes('Compare picks with your crew on Festie'));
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

const LONG_LATIN = 'W'.repeat(32);
const CJK_A = '音乐节音乐节音乐节音乐节音乐节音乐节音乐节音乐节';
const CJK_B = '你好我们你好我们你好我们你好我们你好我们你好我们你好我们你好我们';
const EMOJI_NAME = '🎉🎶🎪🎧🎉🎶🎪🎧🎉🎶🎪🎧🎉🎶🎪🎧🎉🎶🎪🎧';

/** Renders a card and checks that nothing draws in the side margins between the header and the footer. */
async function expectCardInsideMargins(svg: string) {
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 630);
  for (const left of [1140, 12]) {
    const { channels } = await sharp(await sharp(png).extract({ left, top: 100, width: left === 12 ? 48 : 60, height: 460 }).toBuffer()).stats();
    for (const c of channels) assert.equal(c.min, c.max, `ink in the margin strip at x=${left}`);
  }
  return png;
}

/** The name row of a card, as raw pixels, so two names can be compared. */
async function nameRow(png: Buffer, top: number, height: number) {
  return sharp(png).extract({ left: 64, top, width: 1072, height }).raw().toBuffer();
}

describe('buildShareOgSvg', () => {
  const base = { username: 'sam', festivalName: 'Fest', location: '', artists: [], total: 3, must: 1 };

  test('escapes every text value', async () => {
    const svg = (await buildShareOgSvg({
      ...base, username: '<u>&', festivalName: '</text><script>', location: 'A "B"', artists: ['<x>'],
    }));
    assert.ok(!svg.includes('<script>'));
    assert.ok(!svg.includes('<u>'));
    assert.ok(!svg.includes('<x>'));
    assert.ok(svg.includes('&lt;/text&gt;&lt;script&gt;'));
    assert.ok(svg.includes('&lt;u&gt;&amp;&#39;s picks'));
    assert.ok(svg.includes('A &quot;B&quot;'));
    assert.ok(svg.includes('3 sets · 1 Must See'));
    assert.ok(!svg.includes('>FESTIE<'), 'the wordmark is outlined, not live text');
  });

  test('pluralises the count line, truncates the username and draws a zero-pick card', async () => {
    assert.ok((await buildShareOgSvg({ ...base, total: 1, must: 1 })).includes('1 set · 1 Must See'));
    assert.ok((await buildShareOgSvg({ ...base, username: 'u'.repeat(30) })).includes(`>${'u'.repeat(24)}…&#39;s picks<`));
    const empty = await buildShareOgSvg({ ...base, artists: [], total: 0, must: 0 });
    assert.ok(empty.includes('>No picks yet<'));
    assert.ok(!empty.includes('0 sets') && !empty.includes('Picks to come'));
  });

  test('shrinks long all-caps text to fit the margins, leaves short text at full size', async () => {
    const sizeOf = (svg: string, label: string) => Number(new RegExp(`font-size="(\\d+)"[^>]*>${label}<`).exec(svg)![1]);
    const long = await buildShareOgSvg({ ...base, festivalName: LONG_LATIN });
    assert.ok(sizeOf(long, LONG_LATIN) < 54, 'festival name shrinks');
    assert.ok(!long.includes('textLength'));
    assert.equal(sizeOf(await buildShareOgSvg({ ...base, festivalName: 'Fest' }), 'Fest'), 54);
  });

  test('truncates the festival name at 32 and artists at 28 characters, and shows at most 5 artists', async () => {
    const svg = (await buildShareOgSvg({
      ...base,
      festivalName: 'F'.repeat(40),
      artists: ['A'.repeat(30), 'b', 'c', 'd', 'e', 'sixth'],
    }));
    assert.ok(svg.includes(`>${'F'.repeat(32)}…<`));
    assert.ok(svg.includes(`>${'A'.repeat(28)}…<`));
    assert.ok(!svg.includes('sixth'));
    assert.ok(svg.includes('width="1200" height="630"'));
  });

  test('leaves short values whole', async () => {
    const svg = await buildShareOgSvg({ ...base, festivalName: 'F'.repeat(32) });
    assert.ok(svg.includes(`>${'F'.repeat(32)}<`));
  });
});

describe('OG card brand and layout', () => {
  const plan = { username: 'sam', festivalName: 'Fest', location: 'Here', artists: ['M1', 'M2', 'W1', 'W2'], total: 9, must: 2 };
  const fest = { festivalName: 'EDC Orlando 2026', dateRange: 'Nov 6 – 8, 2026', location: 'Here', setCount: 3, stageCount: 2 };
  const fontSizeOf = (svg: string, label: string) => Number(new RegExp(`font-size="(\\d+)"[^>]*>${label}<`).exec(svg)![1]);

  test('both cards draw the Festie name from the shared paths, flat on the stage ground, with no brand font', async () => {
    const nameAt = { plan: 'translate(64 52) scale(0.4)', festival: 'translate(64 76) scale(0.4)' };
    const cards = { plan: (await buildShareOgSvg(plan)), festival: (await buildFestivalOgSvg(fest)) } as const;
    for (const [card, svg] of Object.entries(cards)) {
      assert.ok(svg.includes(`<g transform="${nameAt[card as keyof typeof nameAt]}">`), `${card} name position`);
      assert.ok(svg.includes(`<path fill="${colors.accent.aqua}" d="${FESTIE_NAME_FLAG_PATH}"/>`), `${card} flag`);
      assert.ok(svg.includes(`<path fill="${colors.text.primary}" d="${FESTIE_NAME_LETTERS_PATH}"/>`), `${card} letters`);
      assert.ok(svg.includes(`<rect width="1200" height="630" fill="${colors.bg.primary}"/>`));
      // Coral stays on the Must dots (danger and must mean coral); the brand paths carry none.
      assert.ok(!svg.includes(`<path fill="${colors.accent.coral}"`) && !svg.includes('Gradient') && !svg.includes('080810'));
    }
  });

  test('plan card draws Must picks larger than Want picks and carries no festival hue', async () => {
    const svg = await buildShareOgSvg({ ...plan, festivalName: 'EDC Orlando 2026' });
    assert.ok(fontSizeOf(svg, 'M1') > fontSizeOf(svg, 'W1'));
    assert.equal(fontSizeOf(svg, 'M1'), fontSizeOf(svg, 'M2'));
    assert.equal(svg.match(new RegExp(`<circle [^>]*fill="${colors.priority.must}"`, 'g'))!.length, 2);
    assert.ok(!svg.includes(posterBand('EDC Orlando 2026').colour));
  });

  test('festival card carries one band in the festival hue (OD-4 C)', async () => {
    const svg = await buildFestivalOgSvg(fest);
    const band = posterBand(fest.festivalName);
    assert.equal(band.fallback, false);
    assert.ok(svg.includes(`<rect x="0" y="0" width="1200" height="24" fill="${band.colour}"/>`));
    assert.ok(svg.includes(`fill="${colors.accent.aqua}"`));
  });

  test('festival card swaps a hue near aqua for the neutral stage colour', async () => {
    const near = 'Beta';
    assert.equal(posterBand(near).fallback, true);
    assert.ok((await buildFestivalOgSvg({ ...fest, festivalName: near })).includes(`height="24" fill="${colors.stage.fallback}"`));
  });

  test('both cards render to a 1200x630 PNG', async () => {
    for (const svg of [(await buildShareOgSvg(plan)), (await buildFestivalOgSvg(fest))]) {
      const meta = await sharp(Buffer.from(svg)).png().metadata();
      assert.equal(meta.width, 1200);
      assert.equal(meta.height, 630);
    }
  });
});

describe('OG card fonts', () => {
  const plan = { username: 'sam', festivalName: 'Fest', location: 'Here', artists: ['M1', 'W1'], total: 2, must: 1 };
  const fest = { festivalName: 'Fest', dateRange: 'Nov 6 – 8, 2026', location: 'Here', setCount: 3, stageCount: 2 };

  test('a long Latin, a CJK and an emoji name stay inside the margins on both cards', async () => {
    for (const festivalName of [LONG_LATIN, CJK_A, EMOJI_NAME]) {
      await expectCardInsideMargins(await buildShareOgSvg({ ...plan, festivalName, artists: [festivalName, festivalName.slice(0, 20)] }));
      await expectCardInsideMargins(await buildFestivalOgSvg({ ...fest, festivalName, location: festivalName }));
    }
  });

  test('CJK names draw real glyphs: different strings give different pixels, not identical tofu boxes', async () => {
    const a = await expectCardInsideMargins(await buildFestivalOgSvg({ ...fest, festivalName: CJK_A }));
    const b = await expectCardInsideMargins(await buildFestivalOgSvg({ ...fest, festivalName: CJK_B }));
    const blank = await expectCardInsideMargins(await buildFestivalOgSvg({ ...fest, festivalName: 'Fest' }));
    const rowA = await nameRow(a, 200, 90);
    assert.notDeepEqual(rowA, await nameRow(b, 200, 90));
    assert.notDeepEqual(rowA, await nameRow(blank, 200, 90));
  });

  test('an emoji name draws glyphs, not blank space', async () => {
    const png = await expectCardInsideMargins(await buildFestivalOgSvg({ ...fest, festivalName: EMOJI_NAME }));
    const spaces = await expectCardInsideMargins(await buildFestivalOgSvg({ ...fest, festivalName: ' '.repeat(20) + 'x' }));
    assert.notDeepEqual(await nameRow(png, 200, 90), await nameRow(spaces, 200, 90));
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
    assert.ok(res.text.includes('1 Must</span>'));
    assert.ok(res.text.includes('0 Want</span>'));
    assert.ok(res.text.includes('content="1 Must See, 0 Want to See, 0 Maybe - 1 total pick"'));

    const none = await request(await buildApp({ picks: { 'gone-1': 'must' } })).get('/s/tok123');
    assert.ok(none.text.includes('No picks saved yet.'));
    assert.ok(!none.text.includes('class="share-stats"'), 'no zero counts on an empty page');
    assert.ok(none.text.includes('has not picked any sets for'));
    assert.ok(!none.text.includes('0 total picks') && !none.text.includes('Compare with my picks') && !none.text.includes('Add their picks'));
    assert.ok(none.text.includes('Open in the app') && none.text.includes('New to Festie?'));
    assert.ok(none.text.includes('<a class="ds-cta" href="http://localhost:3000/?ref=share-picks">Plan your own schedule</a>'));
    assert.ok(!none.text.includes('New to Festie? Plan your own schedule'), 'the old text link does not repeat the button');
  });

  test('inlines the theme script and allows it by hash', async () => {
    const res = await request(await buildApp()).get('/s/tok123');
    const csp = res.headers['content-security-policy']!;
    assert.match(csp, /script-src 'self'/);
    assert.ok(csp.includes(PAGE_THEME_CSP_HASH), csp);
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
    assert.ok(res.text.includes(pageThemeInlineTag()));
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
    assert.ok(!res.text.startsWith('{'));
  });

  test('OG card drops the Must clause when nothing is a Must pick', async () => {
    const svg = await buildShareOgSvg({ username: 'sam', festivalName: 'Fest', location: '', artists: [], total: 3, must: 0 });
    assert.ok(svg.includes('>3 sets<'));
    assert.ok(!svg.includes('Must See'));
  });
});
