/**
 * What the admin and the member artist routes answer when the store fails, and the one refresh per festival
 * after several artists of it changed. Stub deps, no database.
 */
import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { ArtistError } from '../lib/db/stores/artists.js';
import { ErrorCodes, sendError, sendSuccess } from '../lib/response.js';
import { refreshStaleSpotifyArtists } from '../lib/spotify-refresh.js';
import createArtistsRoutes from '../routes/artists.js';
import createManageArtistsRoutes from '../routes/manage-artists.js';

const pass = (_req: any, _res: any, next: any) => next();

function build(createRoutes: (deps: any) => any, artists: Record<string, unknown>) {
  const error = mock.fn();
  const deps: any = {
    express,
    log: { info() {}, warn() {}, error, debug() {} },
    rateLimit: () => pass,
    validate: () => (req: any, _res: any, next: any) => {
      req.validatedBody = req.body;
      next();
    },
    validateQuery: () => (req: any, _res: any, next: any) => {
      req.validatedQuery = {};
      next();
    },
    validateParams: () => pass,
    schemas: {},
    sendSuccess,
    sendError,
    ErrorCodes,
    getRequestIp: () => '127.0.0.1',
    requireRecentAuth: pass,
    setNoStore() {},
    config: { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' },
    emitter: { festivalUpdated: mock.fn() },
    invalidateFestivalCache: mock.fn(),
    clearSpotifyPreview: mock.fn(),
    stores: { artists, organizations: { listForUser: async () => [{ id: 'o1', role: 'owner', status: 'active' }] } },
  };
  const app = express();
  app.use(express.json());
  app.use((req: any, _res: any, next: any) => {
    req.user = { userId: 'u1' };
    next();
  });
  app.use(createRoutes(deps));
  return { app, deps, error };
}

for (const [name, createRoutes] of [
  ['admin', createArtistsRoutes],
  ['member', createManageArtistsRoutes],
] as const) {
  describe(`${name} artist route errors`, () => {
    const failWith = (failure: unknown) =>
      build(createRoutes, {
        list: async () => {
          throw failure;
        },
      });

    for (const code of ['40P01', '40001']) {
      test(`${code} answers 503 busy and logs nothing`, async () => {
        const { app, error } = failWith(Object.assign(new Error('aborted'), { code }));
        const res = await request(app).get('/').expect(503);
        assert.equal(res.body.error.message, 'Festie is busy. Try again.');
        assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
        assert.equal(error.mock.callCount(), 0);
      });
    }

    test('an ArtistError keeps its status, code, message and details', async () => {
      const { app } = failWith(new ArtistError(409, 'ARTIST_EXISTS', 'That name is taken.', { artistId: 'a1' }));
      const res = await request(app).get('/').expect(409);
      const { status, code, message, artistId } = res.body.error;
      assert.deepEqual({ status, code, message, artistId }, { status: 409, code: 'ARTIST_EXISTS', message: 'That name is taken.', artistId: 'a1' });
    });

    test('any other error answers 500 without its text, and is logged', async () => {
      const { app, error } = failWith(new Error('secret detail'));
      const res = await request(app).get('/').expect(500);
      assert.equal(res.body.error.message, 'Failed to load artists');
      assert.equal(res.body.error.code, 'INTERNAL_ERROR');
      assert.deepEqual(error.mock.calls[0]!.arguments, ['load artists', { error: 'secret detail' }]);
    });
  });
}

test('the admin artist route answers a Spotify rate limit with 503', async () => {
  const { app } = build(createArtistsRoutes, {
    list: async () => {
      throw Object.assign(new Error('limited'), { code: 'SPOTIFY_RATE_LIMITED' });
    },
  });
  const res = await request(app).get('/').expect(503);
  assert.equal(res.body.error.code, 'SPOTIFY_RATE_LIMITED');
  assert.equal(res.body.error.message, 'Spotify is busy right now. Try again in a minute.');
});

describe('two changed artists on one festival', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // Artist a1 is on set s1 of f1; a2 is on s2 of f1 and s3 of f2.
  const festival = (id: string, setIds: string[]) => ({ id, published: true, timeZone: null, lastDate: '2999-01-01', setIds });
  const syncedBy: Record<string, unknown[]> = { a1: [festival('f1', ['s1'])], a2: [festival('f1', ['s2']), festival('f2', ['s3'])] };
  const update = async (id: string) => ({ status: 'saved', artist: { id }, synced: syncedBy[id] });

  // One body serves the token request and the artist lookups: each caller reads only its own fields.
  const stubSpotify = () => {
    globalThis.fetch = (async (url: string) =>
      new Response(JSON.stringify({ access_token: 't', expires_in: 3600, id: url.split('/').pop(), name: 'X' }))) as typeof fetch;
  };

  const assertOneRefresh = (deps: any) => {
    assert.deepEqual(deps.clearSpotifyPreview.mock.calls.map((call: any) => call.arguments[0]), ['s1', 's2', 's3']);
    assert.deepEqual(deps.emitter.festivalUpdated.mock.calls.map((call: any) => call.arguments[0].festival.id), ['f1', 'f2']);
    assert.equal(deps.invalidateFestivalCache.mock.callCount(), 1);
  };

  test('POST /spotify-picks refreshes each festival once, with the sets of both artists', async () => {
    stubSpotify();
    const { app, deps } = build(createArtistsRoutes, { pickSpotify: update });
    await request(app)
      .post('/spotify-picks')
      .send({ festivalId: 'f1', picks: [{ artistId: 'a1', spotifyId: 'x1' }, { artistId: 'a2', spotifyId: 'x2' }] })
      .expect(200);
    assertOneRefresh(deps);
  });

  test('POST /spotify-refresh refreshes each festival once, with the sets of both artists', async () => {
    stubSpotify();
    const { app, deps } = build(createArtistsRoutes, {
      list: async () => [{ id: 'a1', spotifyId: 'x1' }, { id: 'a2', spotifyId: 'x2' }],
      refreshSpotifyDetails: update,
    });
    await request(app).post('/spotify-refresh').send({ festivalId: 'f1' }).expect(200);
    assertOneRefresh(deps);
  });

  test('refreshStaleSpotifyArtists returns each festival once, with the sets of both artists', async () => {
    const pages = [[{ id: 'a1', spotifyId: 'x1' }, { id: 'a2', spotifyId: 'x2' }], []];
    const { synced } = await refreshStaleSpotifyArtists({
      stores: { artists: { listStaleSpotify: async () => pages.shift(), renewSpotifyDetails: update } },
      config: { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' },
      log: {},
      lookup: async (ids) => new Map(ids.map((id) => [id, { imageUrl: null, genres: [] }])),
    });
    assert.deepEqual(synced, [festival('f1', ['s1', 's2']), festival('f2', ['s3'])]);
  });
});
