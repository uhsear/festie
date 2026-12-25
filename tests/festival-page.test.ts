import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join as joinPath } from 'node:path';
import { describe, it, mock } from 'node:test';
import { runInNewContext } from 'node:vm';

import sharp from 'sharp';

import createPageRoutes from '../routes/pages';
import { buildFestivalPageDays, buildFestivalPageLineup, dayHeadingDate, festivalTimeZoneLine, parseSpaWarmList, renderFestivalPage, spaWarmList, renderFestivalNotFoundPage, renderFestivalErrorPage } from '../lib/festival-page';
import { buildFestivalOgSvg } from '../lib/helpers/share-og-image';
import { PAGE_THEME_CSP_HASH, PAGE_THEME_SCRIPT, pageThemeInlineTag } from '../lib/page-theme-script';
import { FESTIE_NAME_FLAG_PATH } from '../packages/shared/src/brand/festieMark';
import { colors } from '../packages/shared/src/tokens/colors';
import { posterBand } from '../packages/shared/src/utils/festivalTint';
import { expectLayout, inkOf, partsOf, words } from './_og-card';

// Public festival page /f/:slug and its preview image (T50). No DB: the routes are
// built with mock deps, as in tests/pages.test.ts.

function createMockRouter() {
  const routes: any[] = [];
  const handler = (method: string) => (pathPattern: string, ...handlers: any[]) => {
    routes.push({ method, path: pathPattern, handlers });
  };
  return { get: handler('GET'), post: handler('POST'), use: handler('USE'), _routes: routes };
}

function mockRes() {
  const res: any = {
    _status: 200,
    _headers: {} as Record<string, string>,
    _sent: null as any,
    _ended: false,
    headersSent: false,
    status(code: number) { res._status = code; return res; },
    setHeader(k: string, v: string) { res._headers[k] = v; return res; },
    send(body: any) { res._sent = body; res.headersSent = true; return res; },
    end() { res._ended = true; res.headersSent = true; return res; },
  };
  return res;
}

// The fixtures run on 2026-11-06/07. Pin the clock before them so "live" pages stay live; ended-by-date tests pass `now`.
mock.method(Date, 'now', () => Date.parse('2026-10-01T00:00:00Z'));

const FESTIVAL = {
  id: 'fest 1/x',
  name: 'EDC Orlando',
  location: 'Tinker Field',
  timeZone: 'America/New_York',
  latitude: 28.5,
  longitude: -81.4,
  b2bSeparator: 'x',
  stages: [
    { id: 'main', name: 'Kinetic Field', color: '#ff3366' },
    { id: 'side', name: 'Neon Garden', color: 'red;background:url(x)' },
  ],
  days: [
    {
      label: 'Friday',
      date: '2026-11-06',
      sets: [
        { id: 's1', artist: 'Late Act', stageId: 'main', startTime: '01:00', endTime: '02:00' },
        { id: 's2', artist: 'TBA Act', stageId: 'side', startTime: null, endTime: null },
        { id: 's3', artist: 'Prime Act', stageId: 'main', startTime: '23:00', endTime: '00:30' },
        { id: 's4', artist: '', artists: [{ name: 'Alpha' }, { name: 'Beta' }], stageId: 'side', startTime: '20:00' },
      ],
    },
    { label: '', date: '2026-11-07', sets: [] },
  ],
};

function buildDeps(opts: { festival?: any; publicId?: string | null; throws?: boolean } = {}) {
  const findPublicIdBySlug = mock.fn(async (_slug: string) => {
    if (opts.throws) throw new Error('db down');
    return opts.publicId === undefined ? 'fest 1/x' : opts.publicId;
  });
  const getFestivalById = mock.fn(async () => (opts.festival === undefined ? FESTIVAL : opts.festival));
  const log = { info: mock.fn(), warn: mock.fn(), error: mock.fn(), debug: mock.fn() };
  return {
    deps: {
      express: { Router: () => createMockRouter() },
      config: { PUBLIC_ORIGIN: 'https://festie.us', PUBLIC_DIR: '/fake/public' },
      rateLimit: () => (_req: any, _res: any, next: any) => next(),
      pool: { query: async () => ({ rows: [] }) },
      log,
      // Only the festivals store: the page must not read users, picks or crews.
      stores: { festivals: { findPublicIdBySlug } },
      getFestivalById,
    },
    findPublicIdBySlug,
    getFestivalById,
    log,
  };
}

function handlerFor(deps: any, path: string) {
  const route = createPageRoutes(deps)._routes.find((r: any) => r.path === path);
  if (!route) throw new Error(`Route not found: ${path}`);
  return route.handlers[route.handlers.length - 1];
}

async function getPage(deps: any, slug: string, query: Record<string, unknown> = {}) {
  const res = mockRes();
  await handlerFor(deps, '/f/:slug')({ params: { slug }, query, protocol: 'https', get: () => 'festie.us' }, res);
  return res;
}

async function getOg(deps: any, slug: string, handler = handlerFor(deps, '/f/:slug/og.png')) {
  const res = mockRes();
  await handler({ params: { slug } }, res);
  return res;
}

const CSP = `default-src 'none'; script-src 'self' ${PAGE_THEME_CSP_HASH}; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'`;

describe('festival page: routes', () => {
  it('registers /f/:slug and the og image before the SPA catch-all, with their rate limits', () => {
    const calls: any[] = [];
    const { deps } = buildDeps();
    (deps as any).rateLimit = (max: number, key: string) => {
      calls.push({ max, key });
      return (_req: any, _res: any, next: any) => next();
    };
    const paths = createPageRoutes(deps as any)._routes.map((r: any) => r.path);
    assert.ok(paths.indexOf('/f/:slug') > paths.indexOf('/join/:code'));
    assert.ok(paths.indexOf('/f/:slug') < paths.indexOf('/{*splat}'));
    assert.ok(paths.indexOf('/f/:slug/og.png') < paths.indexOf('/{*splat}'));
    assert.ok(!paths.includes('/sitemap.xml'), 'no festival sitemap until indexing is cleared');
    assert.deepEqual(calls.find((c) => c.key === 'festival-page'), { max: 60, key: 'festival-page' });
    assert.deepEqual(calls.find((c) => c.key === 'festival-og'), { max: 30, key: 'festival-og' });
  });
});

describe('festival page: GET /f/:slug', () => {
  it('renders the page with preview tags, canonical link, JSON-LD and the CTA', async () => {
    const { deps, findPublicIdBySlug } = buildDeps();
    const res = await getPage(deps, 'edc-orlando-2026');
    const html: string = res._sent;
    assert.equal(res._status, 200);
    assert.equal(findPublicIdBySlug.mock.calls[0]!.arguments[0], 'edc-orlando-2026');
    assert.equal(res._headers['Content-Type'], 'text/html; charset=utf-8');
    assert.equal(res._headers['Cache-Control'], 'public, max-age=300');
    assert.equal(res._headers['Content-Security-Policy'], CSP);
    assert.equal(res._headers['X-Robots-Tag'], 'noindex');
    assert.ok(html.includes('<meta name="robots" content="noindex">'));
    assert.ok(html.includes('<title>EDC Orlando lineup and set times · Festie</title>'));
    assert.ok(html.includes('og:title" content="EDC Orlando lineup and set times"'));
    assert.ok(html.includes('og:image" content="https://festie.us/f/edc-orlando-2026/og.png"'));
    assert.ok(html.includes('og:image:alt" content="EDC Orlando, Nov 6–7, 2026, 4 sets, 2 stages"'));
    assert.ok(html.includes('<link rel="canonical" href="https://festie.us/f/edc-orlando-2026">'));
    assert.ok(html.includes('application/ld+json'));
    assert.ok(
      html.includes(
        'content="Lineup and set times for EDC Orlando · Nov 6–7, 2026 · Tinker Field. Plan your days with Festie."',
      ),
    );
    assert.ok(html.includes('href="/?festival=fest%201%2Fx&amp;ref=festival-page"'));
    assert.ok(html.includes('>Plan your days</a>'));
    assert.ok(html.includes('Times are local to the festival (EST).'));
    assert.ok(html.includes('<span class="fp-set-stage">Kinetic Field</span>') && !html.includes('<h2>Stages</h2>'), 'a stage stands on its rows, with no list of its own');
    assert.ok(html.includes('Unofficial guide. Festie is a planning app.'));
    assert.ok(html.includes('<h2>Day 2 <span class="fp-date">Sat, Nov 7</span></h2>'));
    assert.ok(html.includes('Set times to come.'));
    assert.ok(!html.replace(pageThemeInlineTag(), '').includes('<script>') && !html.includes('<img'), 'no scripts or images');
  });

  it('message pages keep the container side padding and link the support address', () => {
    for (const html of [renderFestivalNotFoundPage('x'), renderFestivalErrorPage('x')]) {
      assert.match(html, /body \{[^}]*padding: 0 max\(16px,/);
      assert.ok(!/footer \{[^}]*padding: /.test(html), 'no padding shorthand overrides the inline padding');
    }
    assert.ok(renderFestivalErrorPage('x').includes('href="mailto:support@festie.us"'));
    assert.match(renderFestivalErrorPage('x'), /\.help a \{ padding-block: 0\.75rem;/, 'the address stays easy to touch');
  });

  it('runs the theme script after the stylesheet, so it finds the fallback faces', () => {
    const pages = [renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'x' }), renderFestivalNotFoundPage('x')];
    for (const html of pages) {
      assert.ok(html.indexOf(pageThemeInlineTag()) > html.indexOf('</style>'));
      assert.ok(html.indexOf(pageThemeInlineTag()) < html.indexOf('</head>'));
    }
  });

  it('theme script loads only the fallback faces and survives missing fonts or storage', async () => {
    const run = (document: object, getItem: () => string | null = () => null) =>
      runInNewContext(PAGE_THEME_SCRIPT, { document, localStorage: { getItem } });
    const loaded: string[] = [];
    const face = (family: string) => ({
      family,
      load: () => {
        loaded.push(family);
        return Promise.reject(new Error('local() font not installed'));
      },
    });
    const fonts = [face('Space Grotesk'), face('Space Grotesk Fallback'), face('"Clash Display Fallback Roboto"')];

    run({ fonts }, () => {
      throw new Error('storage blocked');
    });
    // An unhandled rejection fails the test here.
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(loaded, ['Space Grotesk Fallback', '"Clash Display Fallback Roboto"']);
    assert.doesNotThrow(() => run({}));
  });

  it('uses the brand shell: token CTA, inline mark, open lineup, no legacy crimson or coral', async () => {
    const html = (await getPage(buildDeps().deps, 'edc-orlando-2026'))._sent as string;
    assert.ok(html.includes('class="ds-cta"') && html.includes('class="ds-lockup"'));
    assert.ok(html.includes('ds-brand-name') && html.includes(`d="${FESTIE_NAME_FLAG_PATH}"`), 'inline name from the shared path');
    assert.ok(html.includes('<div class="fp-days" id="lineup">') && !html.includes('<details'), 'short lineups are open');
    const longDays = Array.from({ length: 4 }, (_, i) => ({ label: `D${i}`, date: `2026-11-0${i + 1}`, sets: FESTIVAL.days[0]!.sets }));
    const long = (await getPage(buildDeps({ festival: { ...FESTIVAL, days: longDays } }).deps, 'edc-orlando-2026'))._sent as string;
    assert.ok(long.includes('<div class="fp-days" id="lineup">') && !long.includes('<details'), 'long lineups stay open too');
    assert.ok(html.includes('rel="apple-touch-icon"'));
    assert.ok(!/d6154f|ff5c85|border-top: 4px/i.test(html), 'no legacy colours');
    assert.ok(!html.includes('fp-eyebrow'));
    const empty = (await getPage(buildDeps({ festival: { ...FESTIVAL, days: [] } }).deps, 'edc-orlando-2026'))._sent as string;
    assert.ok(!empty.includes('<details') && empty.includes("The lineup isn't out yet."));
  });

  it('links each day from a jump nav when there are two or more days', async () => {
    const html: string = (await getPage(buildDeps().deps, 'edc-orlando-2026'))._sent;
    const dayCount = (html.match(/<section id="day-\d+"/g) ?? []).length;
    const links = html.match(/<a class="ds-cta ds-cta-quiet" href="#day-\d+">/g) ?? [];
    assert.ok(dayCount >= 2 && links.length === dayCount);
  });

  it('accepts and ignores ?view=, and keeps ref=discord', async () => {
    for (const view of ['lineup', 'times']) {
      const res = await getPage(buildDeps().deps, 'edc-orlando-2026', { view, ref: 'discord' });
      const html: string = res._sent;
      assert.equal(res._status, 200);
      assert.ok(html.includes('id="lineup"'));
      assert.ok(html.includes('&amp;ref=discord"'));
    }
  });

  it('passes an allow-listed ref through the CTA and falls back to festival-page for anything else', async () => {
    const cta = async (query: Record<string, unknown>) => {
      const html: string = (await getPage(buildDeps().deps, 'edc-orlando-2026', query))._sent;
      return /href="[^"]*\?festival=[^"]*&amp;ref=([^"]*)"/.exec(html)?.[1];
    };
    for (const ref of ['share-festival', 'share-wrap', 'share-picks', 'crew-invite', 'discord']) assert.equal(await cta({ ref }), ref);
    for (const ref of ['evil', 'festival-page-follow', 'SHARE-FESTIVAL', '"><script>', ['share-wrap'], { a: 1 }, undefined]) {
      assert.equal(await cta({ ref }), 'festival-page', JSON.stringify(ref));
    }
  });

  it('links "Get alerts" to the app, carrying a share tag or festival-page-follow', async () => {
    const follow = async (query: Record<string, unknown>) => {
      const html: string = (await getPage(buildDeps().deps, 'edc-orlando-2026', query))._sent;
      const [, href, label] = /<a class="ds-cta ds-cta-outline" href="([^"]*)">([^<]*)<\/a>/.exec(html) ?? [];
      return { href, label };
    };
    const tagged = await follow({ ref: 'share-festival' });
    assert.equal(tagged.label, 'Get alerts');
    assert.equal(tagged.href, '/?festival=fest%201%2Fx&amp;ref=share-festival');
    for (const ref of ['evil', 'festival-page', '"><script>', undefined]) {
      assert.equal((await follow({ ref })).href, '/?festival=fest%201%2Fx&amp;ref=festival-page-follow');
    }
  });

  it('says once, right under the buttons, that alerts need an account and planning does not', async () => {
    const html: string = (await getPage(buildDeps().deps, 'edc-orlando-2026'))._sent;
    assert.equal(html.split("Alerts need a free account. Planning doesn't.").length - 1, 1);
    assert.match(html, />Get alerts<\/a><\/div>\s*<p class="ds-hint">Alerts need a free account\. Planning doesn't\.<\/p>/);
  });

  it('shows the billed name on a set row, ahead of the joined artists', async () => {
    const festival = {
      ...FESTIVAL,
      days: [
        {
          label: 'Day 1',
          date: '2026-11-06',
          sets: [{ id: 'b', artist: 'Alpha b2b Beta', displayName: 'Alpha & Beta <live>', artists: [{ name: 'Alpha' }, { name: 'Beta' }], startTime: '20:00', endTime: '21:00', stageId: 'main' }],
        },
      ],
    };
    const html: string = (await getPage(buildDeps({ festival }).deps, 'edc-orlando-2026'))._sent;
    assert.ok(html.includes('Alpha &amp; Beta &lt;live&gt;'));
    assert.ok(!html.includes('Alpha b2b Beta'));
  });

  it('sorts sets in festival time: 11:00 PM before 1:00 AM, TBA last', async () => {
    const { deps } = buildDeps();
    const html: string = (await getPage(deps, 'edc-orlando-2026'))._sent;
    const order = ['Alpha x Beta', 'Prime Act', 'Late Act', 'TBA Act'].map((name) => html.indexOf(name));
    assert.ok(order.every((i) => i > 0), 'every set is shown');
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    assert.ok(html.indexOf('11:00 PM') < html.indexOf('1:00 AM'));
  });

  it('gives drafts, deleted and unknown slugs one identical 404', async () => {
    const unknown = await getPage(buildDeps({ publicId: null }).deps, 'no-such-festival');
    const vanished = await getPage(buildDeps({ festival: null }).deps, 'edc-orlando-2026');
    for (const res of [unknown, vanished]) {
      assert.equal(res._status, 404);
      assert.equal(res._headers['Cache-Control'], 'public, max-age=60');
      assert.equal(res._headers['X-Robots-Tag'], 'noindex');
      assert.equal(res._headers['Content-Security-Policy'], CSP);
      assert.ok(res._sent.includes('<h1>Festival not found</h1>'));
      assert.ok(res._sent.includes('href="/"'));
    }
    assert.equal(unknown._sent, vanished._sent);
    assert.deepEqual(unknown._headers, vanished._headers);
  });

  it('answers a malformed slug with the 404 and no store call', async () => {
    for (const slug of ['BAD_SLUG!', 'Edc-Orlando-2026', 'a'.repeat(81), '-lead', 'double--dash']) {
      const { deps, findPublicIdBySlug } = buildDeps();
      const res = await getPage(deps, slug);
      assert.equal(res._status, 404, slug);
      assert.equal(findPublicIdBySlug.mock.callCount(), 0, slug);
    }
    const { deps, findPublicIdBySlug } = buildDeps();
    await getPage(deps, 'a'.repeat(80));
    assert.equal(findPublicIdBySlug.mock.callCount(), 1);
  });

  it('sends a try-again page with 500 and no-store when the store throws', async () => {
    const { deps, log } = buildDeps({ throws: true });
    const res = await getPage(deps, 'edc-orlando-2026');
    assert.equal(res._status, 500);
    assert.equal(res._headers['Cache-Control'], 'no-store');
    assert.equal(res._headers['X-Robots-Tag'], 'noindex');
    assert.ok(!res._sent.includes('Festival not found'));
    assert.ok(res._sent.includes('load this festival'));
    assert.ok(res._sent.includes('href="/f/edc-orlando-2026"'));
    assert.equal(log.error.mock.calls[0]!.arguments[0], 'festival page failed');
    assert.deepEqual(log.error.mock.calls[0]!.arguments[1], { error: 'db down', slug: 'edc-orlando-2026' });
  });

  it('renders a hostile name as text and keeps it inside the JSON-LD', async () => {
    const festival = { ...FESTIVAL, name: '</script><b>x', location: '"><i>y' };
    const html: string = (await getPage(buildDeps({ festival }).deps, 'x-2026'))._sent;
    assert.ok(!html.includes('<b>x') && !html.includes('<i>y'));
    assert.ok(html.includes('<h1>&lt;/script&gt;&lt;b&gt;x</h1>'));
    assert.ok(html.includes('\\u003c/script\\u003e\\u003cb\\u003ex'));
    assert.equal(html.split('</script>').length, 3, 'only the JSON-LD block and the theme script close a script');
    assert.ok(!html.includes('red;background'), 'a bad stage colour falls back');
  });

  it('adds geo to the JSON-LD only for numeric coordinates', async () => {
    const withGeo: string = (await getPage(buildDeps().deps, 'a'))._sent;
    assert.ok(withGeo.includes('"geo":{"@type":"GeoCoordinates","latitude":28.5,"longitude":-81.4}'));
    const festival = { ...FESTIVAL, latitude: '28.5', longitude: null };
    const noGeo: string = (await getPage(buildDeps({ festival }).deps, 'a'))._sent;
    assert.ok(noGeo.includes('"@type":"Place"'));
    assert.ok(!noGeo.includes('"geo"'));
  });

  it('keeps ref=discord on the archived page CTA', async () => {
    const html: string = (await getPage(buildDeps({ festival: { ...FESTIVAL, archivedAt: '2026-12-14T20:27:12.441Z' } }).deps, 'edc-orlando-2026', { ref: 'discord' }))._sent;
    assert.ok(html.includes('&amp;ref=discord"'));
  });

  it('puts ref=discord on the follow link of a live page', async () => {
    const html: string = (await getPage(buildDeps().deps, 'edc-orlando-2026', { ref: 'discord' }))._sent;
    assert.match(html, /href="[^"]*&amp;ref=discord"[^>]*>Get alerts/);
  });

  it('offers the Smart App Banner and a user-tapped Open in app link on live and archived pages', async () => {
    for (const archivedAt of [undefined, '2026-12-14T20:27:12.441Z']) {
      const html: string = (await getPage(buildDeps({ festival: { ...FESTIVAL, archivedAt } }).deps, 'edc-orlando-2026'))._sent;
      assert.ok(html.includes('<meta name="apple-itunes-app" content="app-id=6776245156, app-argument=https://festie.us/f/edc-orlando-2026">'));
      assert.ok(html.includes('<a class="ds-cta ds-cta-quiet ds-open-app" href="festie://f/edc-orlando-2026">Open in app</a>'));
    }
  });

  it('keeps an archived festival public as a read-only record with an ended notice and no planning prompts', async () => {
    const html: string = (await getPage(buildDeps({ festival: { ...FESTIVAL, archivedAt: '2026-12-14T20:27:12.441Z' } }).deps, 'edc-orlando-2026'))._sent;
    assert.ok(html.includes('This festival has ended. The lineup stays here as a record.'));
    assert.ok(html.includes('<title>EDC Orlando lineup · Festie</title>'));
    assert.ok(html.includes('og:title" content="EDC Orlando lineup"'));
    assert.ok(html.includes('>Open Festie</a>'));
    assert.ok(!html.includes('Plan your days</a>'));
    assert.ok(!html.includes('Get alerts'));
    assert.ok(!html.includes('Alerts need a free account.'));
    assert.ok(html.includes('<span class="fp-set-stage">Kinetic Field</span>'), 'the record keeps the stages');
    const live: string = (await getPage(buildDeps().deps, 'edc-orlando-2026'))._sent;
    assert.ok(!live.includes('This festival has ended.'));
    assert.ok(live.includes('Plan your days</a>'));
  });

  it('treats a festival past its last day as ended even before archivedAt is set', () => {
    const render = (now: number, festival: any = FESTIVAL) => renderFestivalPage({ festival, origin: 'https://x.test', slug: 's', now });
    const ended = render(Date.parse('2026-11-08T12:00:00Z'));
    assert.ok(ended.includes('This festival has ended.'));
    assert.ok(!ended.includes('Get alerts'));
    assert.ok(!ended.includes('Times can change'));
    assert.ok(ended.includes(', kept as a record.'));
    assert.ok(!ended.includes('Plan your days with Festie.'));
    const live = render(Date.parse('2026-11-07T12:00:00Z'));
    assert.ok(!live.includes('This festival has ended.'));
    assert.ok(live.includes('Times can change'));
    const empty = render(0, { ...FESTIVAL, archivedAt: '2026-12-14T00:00:00Z', days: [] });
    assert.ok(empty.includes('No lineup was recorded for this festival.'));
    assert.ok(!empty.includes("The lineup isn't out yet."));
  });

  it('only uses --ds-* variables that the theme defines', () => {
    const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://x.test', slug: 's' });
    const style = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
    const defined = new Set([...style.matchAll(/(--ds-[a-z-]+)\s*:/g)].map((m) => m[1]));
    const used = new Set([...style.matchAll(/var\((--ds-[a-z-]+)/g)].map((m) => m[1]));
    for (const name of used) assert.ok(defined.has(name), `${name} is used but never defined`);
  });

  it('shows empty states: no days, no stages, no dates', async () => {
    const festival = { id: 'f2', name: 'Soon Fest', location: '', stages: [], days: [] };
    const html: string = (await getPage(buildDeps({ festival }).deps, 'soon-fest'))._sent;
    assert.ok(html.includes("The lineup isn't out yet."));
    assert.ok(html.includes('<h1>Soon Fest</h1></div>'), 'no empty line on the cloth');
    assert.ok(!html.includes('class="ds-fact"'), 'no countdown without dates');
    assert.ok(!html.includes('Times are local'), 'no time zone without one time');
    assert.ok(!html.includes('"startDate"'));
    assert.ok(html.includes('content="Lineup for Soon Fest. Plan your days with Festie."'));
  });

  it('omits the stage line on set rows with no resolvable stage', () => {
    const festival = { id: 'f3', name: 'No Stages', stages: [], days: [{ date: '2026-11-06', sets: [{ artist: 'Solo', startTime: '20:00' }] }] };
    const html: string = renderFestivalPage({ festival, origin: 'https://x.test', slug: 'no-stages' });
    assert.ok(html.includes('class="fp-set-artist">Solo'));
    assert.ok(!html.includes('class="fp-set-stage"') && !html.includes('class="fp-set-line"'));
    assert.ok(!html.includes('TBD'));
  });
});

describe('festival page: helpers', () => {
  it('festivalTimeZoneLine names the zone only when Intl accepts it', () => {
    const day = [{ date: '2026-07-18' }];
    assert.equal(festivalTimeZoneLine({ timeZone: 'America/New_York', days: day }), 'Times are local to the festival (EDT).');
    assert.equal(festivalTimeZoneLine({ days: day }), 'Times are local to the festival.');
    assert.equal(festivalTimeZoneLine({ timeZone: 'Not/AZone', days: day }), 'Times are local to the festival.');
    assert.match(festivalTimeZoneLine({ timeZone: 'Europe/Berlin', days: [] }), /^Times are local to the festival \(.+\)\.$/);
  });

  it('buildFestivalPageDays shows the flat artist when it differs from the joined artists, as the app does', () => {
    const [day] = buildFestivalPageDays({
      stages: [{ id: 'm', name: 'Main', color: '#abc' }],
      days: [{ date: '2026-11-06', sets: [{ artist: 'Jeanie and Vampa', artists: [{ name: 'Jeanie' }, { name: 'Vampa' }], stageId: 'm', startTime: '20:00' }] }],
    });
    assert.equal(day.sets[0].artist, 'Jeanie and Vampa');
  });

  it('buildFestivalPageDays carries the machine-readable start time for valid clock times only', () => {
    const [day] = buildFestivalPageDays({
      stages: [{ id: 'm', name: 'Main', color: '#abc' }],
      days: [{ date: '2026-11-06', sets: [{ artist: 'A', stageId: 'm', startTime: '21:30', endTime: '22:45' }, { artist: 'B', stageId: 'm', startTime: '25:00' }] }],
    });
    assert.deepEqual(day.sets.map((set: any) => set.dateTime), ['21:30', '']);
  });

  it('corrects a weekday label that contradicts the date', () => {
    // 2026-12-24 is a Thursday.
    const [day] = buildFestivalPageDays({ days: [{ label: 'Friday', date: '2026-12-24', sets: [] }] });
    assert.deepEqual([day.label, day.date], ['Thursday', 'Dec 24']);
  });

  it('names the weekday once in a day heading', async () => {
    const html: string = (await getPage(buildDeps().deps, 'edc-orlando-2026'))._sent;
    assert.ok(html.includes('<h2>Friday <span class="fp-date">Nov 6</span></h2>'));
    // 2026-11-08 is a Sunday.
    for (const [label, expected] of [
      ['Sunday', 'Nov 8'],
      ['sun', 'Nov 8'],
      ['Closing Sunday', 'Nov 8'],
      ['Sunrise', 'Sun, Nov 8'],
      ['Saturday', 'Sun, Nov 8'],
      ['Day 3', 'Sun, Nov 8'],
      ['', 'Sun, Nov 8'],
      [undefined, 'Sun, Nov 8'],
    ] as const) assert.equal(dayHeadingDate('2026-11-08', label), expected, String(label));
  });

  it('hides Open in app where a mouse says there is no phone app to open', async () => {
    for (const archivedAt of [undefined, '2026-12-14T20:27:12.441Z']) {
      const html: string = (await getPage(buildDeps({ festival: { ...FESTIVAL, archivedAt } }).deps, 'edc-orlando-2026'))._sent;
      assert.match(html, /@media \(hover: hover\) and \(pointer: fine\) \{ \.ds-head \.ds-open-app \{ display: none; \} \}/);
      assert.equal(html.match(/\.ds-open-app/g)?.length, 1, 'nothing else hides it');
      assert.match(html, /<a class="[^"]*ds-open-app" [^>]*>Open in app<\/a><\/header>/);
    }
  });

  it('buildFestivalPageDays escapes text and falls back to Artist TBA', () => {
    const [day] = buildFestivalPageDays({
      stages: [{ id: 'm', name: '<Main>', color: '#abc' }],
      days: [{ date: 'TBA', sets: [{ artist: '', stageId: 'm', startTime: '25:00' }, { artist: 'A&B', stageId: 'zz' }] }],
    });
    assert.equal(day.label, 'Day 1');
    assert.equal(day.date, '');
    assert.deepEqual(day.sets, [
      { dateTime: '', timeText: 'TBA', artist: 'Artist TBA', stage: '&lt;Main&gt;', stageColor: '#abc' },
      { dateTime: '', timeText: 'TBA', artist: 'A&amp;B', stage: '', stageColor: colors.stage.fallback },
    ]);
  });
});

describe('festival page: GET /f/:slug/og.png', () => {
  it('renders a 1200 x 630 PNG with long cache headers', async () => {
    const res = await getOg(buildDeps().deps, 'edc-orlando-2026');
    assert.equal(res._status, 200);
    assert.equal(res._headers['Content-Type'], 'image/png');
    assert.equal(res._headers['Cache-Control'], 'public, max-age=3600');
    const meta = await sharp(res._sent).metadata();
    assert.equal(meta.format, 'png');
    assert.equal(meta.width, 1200);
    assert.equal(meta.height, 630);
  });

  it('draws the place of the festival into the picture', async () => {
    const png = async (location: string | null) => (await getOg(buildDeps({ festival: { ...FESTIVAL, location } }).deps, 'edc-orlando-2026'))._sent as Buffer;
    const placed = await png('Tinker Field');
    assert.ok(placed.equals(await png('Tinker Field')), 'the same festival draws the same picture');
    assert.ok(!placed.equals(await png(null)), 'the place shows');
  });

  it('serves a second request inside 10 minutes from the cache and renders again after', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    const { deps } = buildDeps();
    const og = handlerFor(deps, '/f/:slug/og.png');
    const first = await getOg(deps, 'edc-orlando-2026', og);
    t.mock.timers.tick(9 * 60 * 1000);
    const second = await getOg(deps, 'edc-orlando-2026', og);
    assert.equal(second._sent, first._sent, 'same buffer: sharp skipped');
    t.mock.timers.tick(61 * 1000);
    const third = await getOg(deps, 'edc-orlando-2026', og);
    assert.notEqual(third._sent, first._sent, 'rendered again after the TTL');
    assert.equal(third._headers['Content-Type'], 'image/png');
  });

  it('renders again as soon as the festival updatedAt changes', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    const { deps, getFestivalById } = buildDeps();
    const og = handlerFor(deps, '/f/:slug/og.png');
    getFestivalById.mock.mockImplementation(async () => ({ ...FESTIVAL, updatedAt: '2026-12-01T00:00:00.000Z' }));
    const first = await getOg(deps, 'edc-orlando-2026', og);
    const same = await getOg(deps, 'edc-orlando-2026', og);
    assert.equal(same._sent, first._sent, 'unchanged version: cached');
    getFestivalById.mock.mockImplementation(async () => ({ ...FESTIVAL, name: 'Renamed', updatedAt: '2026-12-01T00:05:00.000Z' }));
    const edited = await getOg(deps, 'edc-orlando-2026', og);
    assert.notEqual(edited._sent, first._sent, 'new version: rendered again');
  });

  it('does not serve a cached image once the festival stops being public', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    const { deps, findPublicIdBySlug } = buildDeps();
    const og = handlerFor(deps, '/f/:slug/og.png');
    await getOg(deps, 'edc-orlando-2026', og);
    findPublicIdBySlug.mock.mockImplementation(async () => null);
    const res = await getOg(deps, 'edc-orlando-2026', og);
    assert.equal(res._status, 404);
  });

  it('answers an empty 404 for an unknown or malformed slug', async () => {
    const unknown = await getOg(buildDeps({ publicId: null }).deps, 'nope');
    assert.equal(unknown._status, 404);
    assert.equal(unknown._sent, null);
    const { deps, findPublicIdBySlug } = buildDeps();
    const bad = await getOg(deps, 'BAD_SLUG!');
    assert.equal(bad._status, 404);
    assert.equal(findPublicIdBySlug.mock.callCount(), 0);
  });

  it('answers an empty 500 with no-store when loading fails', async () => {
    const { deps, log } = buildDeps({ throws: true });
    const res = await getOg(deps, 'edc-orlando-2026');
    assert.equal(res._status, 500);
    assert.equal(res._headers['Cache-Control'], 'no-store');
    assert.equal(res._sent, null);
    assert.equal(log.error.mock.calls[0]!.arguments[0], 'festival og render failed');
  });

  it('buildFestivalOgSvg shows the name, the dates and the place, and no count', async () => {
    const base = { festivalName: 'Wasteland', dateRange: 'Jan 23–24, 2027', location: 'Orlando, FL' };
    assert.deepEqual(words(await buildFestivalOgSvg(base)), ['Wasteland', 'Jan 23–24, 2027', 'Orlando, FL']);
    assert.deepEqual(words(await buildFestivalOgSvg({ ...base, location: null })), ['Wasteland', 'Jan 23–24, 2027'], 'no place, no second line');
    assert.deepEqual(words(await buildFestivalOgSvg({ ...base, dateRange: null })), ['Wasteland', 'Orlando, FL']);
    assert.deepEqual(words(await buildFestivalOgSvg({ ...base, dateRange: null, location: null })), ['Wasteland']);
  });

  it('buildFestivalOgSvg drops an empty date line and escapes text', async () => {
    const svg = await buildFestivalOgSvg({ festivalName: '<x>', dateRange: null, location: '<y>' });
    assert.ok(svg.includes('&lt;y&gt;'));
    assert.ok(svg.includes('&lt;x&gt;'));
    assert.ok(!svg.includes('<x>') && !svg.includes('<y>'));
    assert.equal((svg.match(/<text /g) || []).length, 2);
    const rest = { dateRange: 'Nov 6 – Nov 8, 2026', location: 'Tinker Field' };
    const full = await buildFestivalOgSvg({ ...rest, festivalName: 'N'.repeat(40) });
    // These are all the words on the card.
    assert.deepEqual(words(full), ['N'.repeat(20), 'N'.repeat(20), 'Nov 6 – Nov 8, 2026', 'Tinker Field']);
    const cut = await buildFestivalOgSvg({ ...rest, festivalName: 'N'.repeat(300) });
    assert.deepEqual(words(cut), ['N'.repeat(20), `${'N'.repeat(19)}…`, 'Nov 6 – Nov 8, 2026', 'Tinker Field']);
  });
});

describe('festival page: announced lineup', () => {
  const entry = (id: string, names: string[], extra: any = {}) => ({
    id,
    artists: names.map((name) => ({ name, links: {} })),
    displayName: null,
    tier: null,
    dayDate: null,
    status: 'announced',
    announcedAt: '2026-11-20',
    linkedSetIds: [],
    ...extra,
  });
  const base = (lineup: any[], days: any[]) => ({
    id: 'f-1',
    name: 'Names Fest',
    location: 'Field',
    b2bSeparator: 'b2b',
    stages: [{ id: 'main', name: 'Main', color: '#ff3366' }],
    days,
    lineup,
  });
  const render = (festival: any) => renderFestivalPage({ festival, origin: 'https://festie.us', slug: 'names-fest' });
  const noSets = [
    { label: 'Fri', date: '2026-11-06', sets: [] },
    { label: 'Sat', date: '2026-11-07', sets: [] },
  ];

  it('places entries under their day, in the announced section by tier, and in the cancelled list', () => {
    const lineup = [
      entry('lu-1', ['Low Tier'], { tier: 3 }),
      entry('lu-2', ['Top Tier'], { tier: 1 }),
      entry('lu-3', ['No Tier']),
      entry('lu-4', ['Friday Act'], { dayDate: '2026-11-06' }),
      entry('lu-5', ['Gone Act'], { status: 'cancelled' }),
      entry('lu-6', ['Moved Day'], { dayDate: '2030-01-01' }),
    ];
    const lineupParts = buildFestivalPageLineup(base(lineup, noSets));
    assert.deepEqual(lineupParts.perDay, [['Friday Act'], []]);
    assert.deepEqual(lineupParts.undated, ['Top Tier', 'Low Tier', 'No Tier', 'Moved Day']);
    assert.deepEqual(lineupParts.cancelled, ['Gone Act']);

    const html = render(base(lineup, noSets));
    assert.ok(html.includes('Stages and times to come.'));
    assert.ok(html.includes('<h2>Announced lineup</h2>'));
    assert.ok(html.includes('Days and times to come.'));
    assert.ok(html.includes('<h2>Cancelled</h2>'));
    assert.ok(html.includes('Set times to come.'), 'Saturday has no sets and no acts');
    assert.ok(html.indexOf('Top Tier') < html.indexOf('Low Tier'));
    assert.ok(html.indexOf('Announced lineup') < html.indexOf('Cancelled'));
  });

  it('says nothing is coming once the festival has ended', () => {
    const lineup = [entry('lu-1', ['Undated Act']), entry('lu-4', ['Friday Act'], { dayDate: '2026-11-06' })];
    const html = renderFestivalPage({ festival: { ...base(lineup, noSets), archivedAt: '2026-12-14T00:00:00Z' }, origin: 'https://festie.us', slug: 'names-fest' });
    assert.ok(!html.includes('to come'));
    assert.ok(html.includes('Stages and times were not recorded.'));
    assert.ok(html.includes('Days and times were not recorded.'));
    assert.ok(html.includes('No set times were recorded.'));
  });

  it('lays a long act list out in columns and gives it the full grid row', () => {
    const many = Array.from({ length: 13 }, (_, i) => entry(`m-${i}`, [`Act ${i}`]));
    const html = render(base(many, noSets));
    assert.ok(html.includes('class="fp-acts fp-acts-many"'));
    assert.ok(html.includes('fp-day fp-wide'));
    const few = render(base(many.slice(0, 12), noSets));
    assert.ok(!few.includes('fp-acts-many"'));
    assert.ok(!few.includes('fp-wide"'));
  });

  it('leaves out a covered entry, since its set is already listed, and says "Lineup for" with no sets', () => {
    const days = [{ label: 'Fri', date: '2026-11-06', sets: [{ id: 's1', artist: 'Covered Act', stageId: 'main', startTime: '20:00', endTime: '21:00' }] }];
    const festival = base([entry('lu-1', ['Covered Act'], { dayDate: '2026-11-06' }), entry('lu-2', ['Still Open'])], days);
    const html = render(festival);
    assert.equal(html.split('Covered Act').length - 1, 1, 'the covered act shows once, as a set');
    assert.ok(html.includes('Still Open'));
    assert.ok(html.includes('content="Lineup and set times for Names Fest'));
    assert.ok(render(base([entry('lu-1', ['Still Open'])], noSets)).includes('content="Lineup for Names Fest'));
  });

  it('prints organizer text escaped, and prints no links', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const html = render(
      base(
        [
          entry('lu-1', [evil, 'Plain'], { artists: [{ name: evil, links: { web: 'javascript:alert(1)' } }] }),
          entry('lu-2', ['A'], { displayName: '<script>alert(2)</script>', status: 'cancelled' }),
        ],
        noSets,
      ),
    );
    assert.ok(!html.includes('<img src=x'));
    assert.ok(!html.includes('<script>alert(2)'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(html.includes('&lt;script&gt;alert(2)&lt;/script&gt;'));
    assert.ok(!html.includes('javascript:alert(1)'));
  });

  it("keeps the empty-lineup line only when there are no sets and no entries", () => {
    assert.ok(render(base([], [])).includes("The lineup isn't out yet."));
    assert.ok(!render(base([entry('lu-1', ['Solo'])], [])).includes("The lineup isn't out yet."));
  });

  it('asks a visitor to get alerts while only the dates are out, and counts the days', () => {
    const html = render(base([], noSets));
    assert.ok(html.includes("<h2>The lineup isn't out yet.</h2><p>Get alerts and we tell you when it is.</p>"));
    assert.ok(!html.includes('Set times to come.') && !html.includes('#day-1'), 'no list of empty days');
    assert.ok(html.includes('<p class="ds-fact">In 36 days</p>'), 'no full stop after the countdown alone, and no time zone');
    assert.match(html, /<a class="ds-cta" href="[^"]*ref=festival-page-follow">Get alerts<\/a><a class="ds-cta ds-cta-outline" href="[^"]*">Open Festie<\/a>/);
    assert.ok(!html.includes('ds-picture'), 'the cloth is the picture');
    const over = renderFestivalPage({ festival: { ...base([], noSets), archivedAt: '2026-12-14T00:00:00Z' }, origin: 'https://festie.us', slug: 'names-fest' });
    assert.ok(over.includes('No lineup was recorded for this festival.') && !over.includes('Get alerts'));
  });
});

describe('festival page: round 4 server-page fixes', () => {
  it('puts banner and contentinfo outside main and labels the lockup nav', () => {
    const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'x' });
    assert.doesNotMatch(html, /aria-label="Festie home"/);
    assert.match(html, /<footer[\s\S]*href="\/privacy\.html"[\s\S]*href="\/terms\.html"[\s\S]*href="\/support\.html"[\s\S]*<\/footer>/);
    assert.match(renderFestivalNotFoundPage('https://festie.us'), /href="\/privacy\.html"/);
    assert.match(renderFestivalErrorPage('x'), /support@festie\.us/);
    assert.ok(html.indexOf('</header>') < html.indexOf('<main>'));
    assert.ok(html.indexOf('</main>') < html.indexOf('<footer'));
  });

  it('keeps long stage names inside the row and names an unnamed stage "Stage TBA"', () => {
    const html = renderFestivalPage({ festival: { ...FESTIVAL, stages: [{ id: 'main', name: '', color: '#fff' }] }, origin: 'https://festie.us', slug: 'x' });
    assert.ok(html.includes('<span class="fp-set-stage">Stage TBA</span>'));
    assert.ok(!html.includes('TBD'));
    assert.match(html, /\.fp-set-time \+ div \{[^}]*min-width: 0; overflow-wrap: anywhere/);
  });

  it('puts the name, the dates and the place on a cloth in the festival colour, and one fact under it', () => {
    const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'x' });
    assert.ok(html.includes(`style="--cloth: ${posterBand('EDC Orlando').colour}; `));
    assert.ok(html.includes('<h1>EDC Orlando</h1><p>Nov 6–7, 2026 · Tinker Field</p></div>'));
    assert.ok(html.includes('<p class="ds-fact">In 37 days. Times are local to the festival (EST).</p>'));
    const over = renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'x', now: Date.parse('2027-01-01T00:00:00Z') });
    assert.ok(over.includes('<p class="ds-fact">This festival has ended. The lineup stays here as a record.</p>'));
  });

  it('gives a set its start, its end and its stage colour in one row, and TBA without a time', () => {
    const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'x' });
    assert.ok(html.includes('<time class="fp-set-time" datetime="23:00">11:00 PM <span>to 12:30 AM</span></time><div class="fp-set-body" style="--stage: #ff3366">'));
    assert.ok(html.includes('<time class="fp-set-time" datetime="20:00">8:00 PM</time>'), 'no end, no "to"');
    assert.ok(html.includes('<time class="fp-set-time">TBA</time>'));
  });

  it('drops a set below its time when large text leaves no room beside it, and lets the logo shrink', () => {
    const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'x' });
    assert.match(html, /\.fp-set \{ display: flex; flex-wrap: wrap;/);
    assert.match(html, /\.fp-set-time \+ div \{ flex: 1 1 6rem; min-width: 0; overflow-wrap: anywhere; \}/);
    assert.match(html, /ds-brand-name \{ width: 10\.8rem; max-width: calc\(100% \+ 0\.8rem\);/);
  });

  it('prints with white-paper tokens and an open lineup', () => {
    const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'x' });
    assert.match(html, /@media print \{\s*:root, :root\[data-theme\] \{ --ds-bg: #fff/);
  });

  it('renders a long Latin, a CJK and an emoji name to a 1200x630 PNG with the text inside the margins', async () => {
    const names = ['W'.repeat(32), '音乐节'.repeat(10), '🎉🎶🎪🎧'.repeat(5), '你好我们'.repeat(8)];
    const firstLines: string[] = [];
    const inks: Buffer[] = [];
    for (const festivalName of names) {
      const svg = await buildFestivalOgSvg({ festivalName, dateRange: festivalName, location: 'Field' });
      // The flag runs off the right edge by design, so the check reads the pixels of each text line.
      await expectLayout(svg, 2);
      firstLines.push(words(svg)[0]!);
      inks.push(await inkOf(partsOf(svg).texts[0]!));
    }
    // Ink has no flag colour, so only the glyphs can differ. Tofu boxes would make two lines of equal length match.
    const [, cjkA, emoji, cjkB] = inks;
    assert.equal([...firstLines[1]!].length, [...firstLines[3]!].length);
    assert.ok(!cjkA!.equals(cjkB!), 'two CJK names draw the same pixels');
    assert.ok(!cjkA!.equals(emoji!), 'a CJK and an emoji name draw the same pixels');
  });

  it('draws the ended state on the OG card, with quiet dates', async () => {
    const base = { festivalName: 'Wasteland', dateRange: 'Jul 18 – Jul 20, 2026', location: 'Field' };
    const live = await buildFestivalOgSvg(base);
    const ended = await buildFestivalOgSvg({ ...base, ended: true });
    assert.ok(live.includes(`fill="${colors.text.primary}">Jul 18 – Jul 20, 2026<`));
    assert.ok(ended.includes(`fill="${colors.text.secondary}">Ended, Jul 18 – Jul 20, 2026<`));
    assert.ok(!live.includes('Ended'));
    assert.ok((await buildFestivalOgSvg({ ...base, dateRange: null, ended: true })).includes('>Ended<'));
  });

  it('breaks a wide name over two lines at 70 px and truncates a long date line', async () => {
    const svg = await buildFestivalOgSvg({ festivalName: 'W'.repeat(32), dateRange: 'D'.repeat(60), location: null });
    assert.match(svg, /font-size="70"[^>]*>W{15}<\/text><text [^>]*font-size="70"[^>]*>W{14}…</);
    assert.ok(!svg.includes('textLength'));
    assert.match(svg, /font-size="40"[^>]*>D{36}…</);
    const short = await buildFestivalOgSvg({ festivalName: 'Wasteland', dateRange: null, location: null });
    assert.match(short, /font-size="132"[^>]*>Wasteland</);
  });
});

const SHELL = `<!doctype html><html><head>
    <link rel="stylesheet" crossorigin href="/assets/index-a.css">
    <script type="module" crossorigin src="/assets/index-a.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/react-b.js">
    <link rel="modulepreload" crossorigin href="/assets/react-b.js">
    <link rel="modulepreload" crossorigin href="/assets/router-c.js">
    <link rel="modulepreload" crossorigin href="//evil.example/x.js">
    <link rel="modulepreload" crossorigin href="https://evil.example/x.js">
    <link rel="preload" as="font" href="/fonts/f.woff2">
    <script src="/boot-guard.js"></script>
  </head><body></body></html>`;

describe('festival page: SPA warm-up', () => {
  const warm = ['/assets/index-a.js', '/assets/react-b.js', '/assets/router-c.js'];

  it('lists the entry script and every modulepreload of the shell once, same-origin only', () => {
    assert.deepEqual(parseSpaWarmList(SHELL), warm);
  });

  it('adds one external deferred script that carries the list, and no inline script', () => {
    const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'edc', warm });
    const tags = html.match(/<script[^>]*src="\/page-warm\.js"[^>]*><\/script>/g) ?? [];
    assert.equal(tags.length, 1);
    assert.match(tags[0]!, /^<script defer src="\/page-warm\.js" data-warm="\/assets\/index-a\.js \/assets\/react-b\.js \/assets\/router-c\.js"><\/script>$/);
    const inline = html.replace(tags[0]!, '').replace(pageThemeInlineTag(), '').match(/<script(?![^>]*\bsrc=)(?![^>]*ld\+json)[^>]*>/g);
    assert.equal(inline, null, 'no other inline script');
    assert.ok(!html.includes('rel="modulepreload"') && !html.includes('rel="prefetch"'), 'no static link tags');
  });

  it('leaves the page unchanged when the list is empty', () => {
    const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'edc' });
    assert.ok(!html.includes('page-warm'));
    assert.equal(html, renderFestivalPage({ festival: FESTIVAL, origin: 'https://festie.us', slug: 'edc', warm: [] }));
  });

  it('serves the list from the shell on disk and follows a dist swap without a restart', () => {
    const dir = fs.mkdtempSync(joinPath(os.tmpdir(), 'festie-warm-'));
    try {
      const index = joinPath(dir, 'index.html');
      assert.deepEqual(spaWarmList(index), [], 'no shell, no list');
      fs.writeFileSync(index, SHELL);
      assert.deepEqual(spaWarmList(index), warm);
      fs.writeFileSync(index, SHELL.replace(/-a\.js/g, '-z.js'));
      fs.utimesSync(index, new Date(), new Date(Date.now() + 5000));
      assert.equal(spaWarmList(index)[0], '/assets/index-z.js');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the /f route passes the list of its shell to the page', async () => {
    const dir = fs.mkdtempSync(joinPath(os.tmpdir(), 'festie-warm-'));
    try {
      fs.writeFileSync(joinPath(dir, 'index.html'), SHELL);
      const { deps } = buildDeps();
      (deps.config as any).WEB_DIST = dir;
      const html: string = (await getPage(deps, 'edc-orlando-2026'))._sent;
      assert.ok(html.includes(`data-warm="${warm.join(' ')}"`));
      assert.equal(scriptsAllowedByCsp(html), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// The CSP is script-src 'self' plus the theme hash: every script must be same-origin external, the theme tag or JSON-LD data.
function scriptsAllowedByCsp(html: string): boolean {
  return (html.match(/<script\b[^>]*>/gi) ?? []).every((tag) => /\bsrc="\//.test(tag) || tag === '<script>' || tag.includes('ld+json'));
}
