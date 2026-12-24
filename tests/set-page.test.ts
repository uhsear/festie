// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * The link preview of one set: GET /set/:id sends the SPA shell with the set's own title and preview tags, and
 * GET /set/:id/og.png draws its picture. No DB: the page routes run in a real express app with stub stores.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it, mock } from 'node:test';

import express from 'express';
import sharp from 'sharp';
import request from 'supertest';

import createPageRoutes from '../routes/pages';

// The real shell source, so a change to its tags that breaks the swap fails here.
const SHELL = fs.readFileSync(new URL('../packages/web/index.html', import.meta.url), 'utf8');
const SITE_CARD = Buffer.from('the site card');

const FESTIVAL = {
  id: 'fest-1',
  name: 'EDC Orlando 2026',
  updatedAt: '2026-11-01T00:00:00.000Z',
  timeZone: 'America/New_York',
  stages: [{ id: 'st-1', name: 'Circuit Grounds', color: '#22D3EE' }],
  days: [
    { date: '2026-11-06', label: 'Friday', sets: [] },
    {
      date: '2026-11-07',
      label: 'Day 2',
      sets: [
        { id: 'set-timed', artist: 'Kaskade', stageId: 'st-1', startTime: '21:35', endTime: '22:35' },
        { id: 'set-late', artist: 'Night Act', stageId: 'st-1', startTime: '00:30', endTime: '01:30' },
        { id: 'set-tba', artist: 'Later Act', stageId: 'st-1', startTime: null, endTime: null },
        { id: 'set-markup', artist: '"><script>alert(1)</script> $& $1', stageId: 'st-1', startTime: '20:00' },
        { id: 'set-nostage', artist: 'Lost Act', stageId: null, startTime: '20:00' },
      ],
    },
  ],
};

const tempDirs: string[] = [];
after(() => tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function setApp(opts: { shell?: string; throws?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'festie-set-page-'));
  tempDirs.push(dir);
  const shellFile = path.join(dir, 'index.html');
  fs.writeFileSync(shellFile, opts.shell ?? SHELL);
  fs.writeFileSync(path.join(dir, 'og-image.png'), SITE_CARD);
  const limits: [number, string][] = [];
  const log = { info() {}, warn() {}, debug() {}, error: mock.fn() };
  const state = { festival: FESTIVAL as any };
  // As the store does: a set of a draft or deleted festival is not found unless drafts are asked for.
  const locateSet = mock.fn(async (id: string, includeDrafts: boolean) => {
    if (opts.throws) throw new Error('db down');
    if (id === 'set-draft') return includeDrafts ? { festivalId: 'fest-1', published: false } : null;
    return FESTIVAL.days.some((day) => day.sets.some((s) => s.id === id)) ? { festivalId: 'fest-1', published: true } : null;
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
    stores: { festivals: { locateSet } },
    getFestivalById: async () => state.festival,
  } as any));
  return { app, limits, log, locateSet, state, shellFile };
}

const getOg = (app: express.Express, id: string) => request(app).get(`/set/${id}/og.png`).buffer(true).parse((res, done) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
});

/** The content of a preview tag, wherever its line breaks are. */
const tag = (html: string, key: string) => new RegExp(`<meta\\s+(?:property|name)="${key}"\\s+content="([^"]*)"`).exec(html)?.[1];
const withoutTags = (html: string) => html.replace(/<title>[^<]*<\/title>/, '').replace(/<meta\s[^>]*>/g, '');

describe('GET /set/:id', () => {
  it('sends the shell with the act, the time and the stage in its tags', async () => {
    const { app } = setApp();
    const res = await request(app).get('/set/set-timed');
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['x-robots-tag'], 'noindex');
    assert.ok(res.text.includes('<title>Kaskade at EDC Orlando 2026 · Festie</title>'));
    const description = 'Sat 9:35 PM · Circuit Grounds. See the set and plan your day with Festie.';
    const picture = 'https://festie.us/set/set-timed/og.png';
    const alt = 'Kaskade, Sat 9:35 PM · Circuit Grounds, EDC Orlando 2026';
    const expected = {
      description,
      'og:url': 'https://festie.us/set/set-timed',
      'og:title': 'Kaskade at EDC Orlando 2026',
      'og:description': description,
      'og:image': picture,
      'og:image:alt': alt,
      'twitter:title': 'Kaskade at EDC Orlando 2026',
      'twitter:description': description,
      'twitter:image': picture,
      'twitter:image:alt': alt,
    };
    for (const [key, value] of Object.entries(expected)) assert.equal(tag(res.text, key), value, key);
  });

  it('changes nothing but those tags, so the app and its script hashes still work', async () => {
    const { app } = setApp();
    const { text } = await request(app).get('/set/set-timed');
    assert.equal(withoutTags(text), withoutTags(SHELL));
    const scripts = (html: string) => html.split('<script').slice(1).map((part) => part.split('</script>')[0]);
    assert.ok(scripts(SHELL).length > 0);
    assert.deepEqual(scripts(text), scripts(SHELL));
    for (const key of ['og:type', 'og:image:width', 'og:image:height', 'og:image:type', 'twitter:card', 'viewport']) {
      assert.equal(tag(text, key), tag(SHELL, key), key);
    }
  });

  it('keeps the festival day of a set after midnight, and leaves out what is not known', async () => {
    const { app } = setApp();
    const line = async (id: string) => tag((await request(app).get(`/set/${id}`)).text, 'og:description')!.split('. ')[0];
    assert.equal(await line('set-late'), 'Sat 12:30 AM · Circuit Grounds');
    assert.equal(await line('set-tba'), 'Sat · Circuit Grounds');
    assert.equal(await line('set-nostage'), 'Sat 8:00 PM');
  });

  it('escapes a name with markup and takes "$" as text', async () => {
    const { app } = setApp();
    const { text } = await request(app).get('/set/set-markup');
    assert.ok(!text.includes('<script>alert(1)'));
    assert.equal(tag(text, 'og:title'), '&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt; $&amp; $1 at EDC Orlando 2026');
    assert.equal(withoutTags(text), withoutTags(SHELL));
  });

  it('sends the untouched shell for an unknown, draft or malformed set', async () => {
    const { app, locateSet } = setApp();
    for (const id of ['nope', 'set-draft', 'a%20b', 'x'.repeat(101)]) {
      const res = await request(app).get(`/set/${id}`);
      assert.equal(res.status, 200, id);
      assert.equal(res.text, SHELL, id);
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(res.headers['x-robots-tag'], undefined);
    }
    assert.deepEqual(locateSet.mock.calls.map((c) => c.arguments), [['nope', false], ['set-draft', false]]);
  });

  it('sends the untouched shell when the lookup fails or a tag is missing', async () => {
    const failing = setApp({ throws: true });
    assert.equal((await request(failing.app).get('/set/set-timed')).text, SHELL);
    assert.equal(failing.log.error.mock.callCount(), 1);
    const shell = SHELL.replace(/<meta property="og:url"[^>]*>/, '');
    assert.notEqual(shell, SHELL);
    assert.equal((await request(setApp({ shell }).app).get('/set/set-timed')).text, shell);
  });

  it('reads a new shell after the file changes, without a restart', async () => {
    const { app, shellFile } = setApp();
    await request(app).get('/set/set-timed');
    fs.writeFileSync(shellFile, SHELL.replace('</head>', '<!-- next build --></head>'));
    fs.utimesSync(shellFile, new Date(), new Date(Date.now() + 5000));
    assert.ok((await request(app).get('/set/set-timed')).text.includes('<!-- next build -->'));
  });

  it('limits the picture and not the page', () => {
    const { limits } = setApp();
    assert.deepEqual(limits.filter(([, scope]) => scope.startsWith('set')), [[30, 'set-og']]);
  });
});

describe('GET /set/:id/og.png', () => {
  it('draws a 1200x630 PNG with long cache headers', async () => {
    const res = await getOg(setApp().app, 'set-timed');
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'image/png');
    assert.equal(res.headers['cache-control'], 'public, max-age=3600');
    const meta = await sharp(res.body).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['png', 1200, 630]);
  });

  it('draws each set on its own, and draws again once the festival changes', async () => {
    const { app, state } = setApp();
    const first = (await getOg(app, 'set-timed')).body as Buffer;
    assert.ok(!first.equals((await getOg(app, 'set-late')).body));
    const moved = structuredClone(FESTIVAL);
    moved.days[1]!.sets[0]!.startTime = '23:05';
    state.festival = moved;
    assert.ok(first.equals((await getOg(app, 'set-timed')).body), 'same updatedAt: from the cache');
    state.festival = { ...moved, updatedAt: '2026-11-02T00:00:00.000Z' };
    assert.ok(!first.equals((await getOg(app, 'set-timed')).body), 'the moved time shows at once');
  });

  it('sends the site card for an unknown, draft or malformed set', async () => {
    const { app } = setApp();
    for (const id of ['nope', 'set-draft', 'a%20b']) {
      const res = await getOg(app, id);
      assert.equal(res.status, 200, id);
      assert.deepEqual(res.body, SITE_CARD);
      assert.equal(res.headers['cache-control'], 'public, max-age=60');
    }
  });

  it('answers an empty 500 with no-store when loading fails', async () => {
    const res = await getOg(setApp({ throws: true }).app, 'set-timed');
    assert.equal(res.status, 500);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.length, 0);
  });
});
