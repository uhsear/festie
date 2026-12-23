import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';

// ---------------------------------------------------------------------------
// lib/spotify.js — exports and input handling
// ---------------------------------------------------------------------------
import * as spotifyModule from '../lib/spotify.js';

// ---------------------------------------------------------------------------
// routes/pages.js — factory function that returns an Express router
// ---------------------------------------------------------------------------
import createPageRoutes from '../routes/pages.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a minimal mock Express Router that records registered routes */
function createMockRouter() {
  const routes: any[] = [];
  const handler = (method: any) => (pathPattern: any, ...handlers: any[]) => {
    routes.push({ method, path: pathPattern, handlers });
  };
  return {
    get: handler('GET'),
    post: handler('POST'),
    put: handler('PUT'),
    delete: handler('DELETE'),
    use: handler('USE'),
    _routes: routes,
  };
}

/** Minimal mock Express module with Router factory */
function createMockExpress() {
  const fn = () => {};
  fn.Router = () => createMockRouter();
  fn.static = () => (req: any, res: any, next: any) => next();
  return fn;
}

/** Mock request object */
function mockReq(overrides: any = {}) {
  return {
    params: {},
    query: {},
    path: '/',
    method: 'GET',
    headers: {},
    ...overrides,
  };
}

/** Mock response object that records calls */
function mockRes() {
  const res: any = {
    _status: 200,
    _headers: {} as Record<string, any>,
    _sent: null as any,
    _redirectUrl: null as any,
    _sentFile: null as any,
    headersSent: false,
    status(code: any) { res._status = code; return res; },
    setHeader(k: any, v: any) { res._headers[k] = v; return res; },
    send(body: any) { res._sent = body; res.headersSent = true; return res; },
    json(body: any) { res._sent = JSON.stringify(body); res.headersSent = true; return res; },
    redirect(url: any) { res._redirectUrl = url; res.headersSent = true; return res; },
    sendFile(filePath: any, cb: any) { res._sentFile = filePath; if (cb) cb(); return res; },
    end() { res.headersSent = true; return res; },
  };
  return res;
}

/** Build deps object for createPageRoutes */
function buildPageDeps(overrides: any = {}) {
  const express = createMockExpress();
  return {
    express,
    config: {
      PUBLIC_ORIGIN: 'https://festie.us',
      PUBLIC_DIR: 'C:\\fake\\public',
      AUTH_RATE_LIMIT_MAX: 10,
      ...overrides.config,
    },
    rateLimit: () => (req: any, res: any, next: any) => next(),
    pool: {
      query: async () => ({ rows: [], rowCount: 0 }),
      ...overrides.pool,
    },
    state: {
      _adminResetTokens: new Map(),
      ...overrides.state,
    },
    log: {
      info: () => {},
      warn: () => {},
      error: () => {},
      ...overrides.log,
    },
    sendError: (res: any, status: any, msg: any, code: any) => res.status(status).json({ data: null, error: { message: msg, status, code: code || 'ERROR' } }),
    ErrorCodes: { NOT_FOUND: 'NOT_FOUND', INTERNAL_ERROR: 'INTERNAL_ERROR' },
    ...overrides,
  };
}

// ===================================================================
// PART 1: routes/pages.js tests
// ===================================================================

describe('routes/pages.js: createPageRoutes factory', () => {
  it('returns a router object', () => {
    const deps = buildPageDeps();
    const router = createPageRoutes(deps);
    assert.ok(router, 'should return a truthy value');
  });

  it('registers /join/:code route', () => {
    const deps = buildPageDeps();
    const router = createPageRoutes(deps);
    const joinRoute = router._routes.find((r: any) => r.path === '/join/:code');
    assert.ok(joinRoute, 'should register /join/:code');
    assert.equal(joinRoute.method, 'GET');
  });

  it('registers /reset/:token route', () => {
    const deps = buildPageDeps();
    const router = createPageRoutes(deps);
    const resetRoute = router._routes.find((r: any) => r.path === '/reset/:token');
    assert.ok(resetRoute, 'should register /reset/:token');
    assert.equal(resetRoute.method, 'GET');
  });

  it('registers /reset-password route', () => {
    const deps = buildPageDeps();
    const router = createPageRoutes(deps);
    const resetPwRoute = router._routes.find((r: any) => r.path === '/reset-password');
    assert.ok(resetPwRoute, 'should register /reset-password');
  });

  it('registers static page routes /privacy, /terms, /security-whitepaper', () => {
    const deps = buildPageDeps();
    const router = createPageRoutes(deps);
    for (const p of ['/privacy', '/terms', '/security-whitepaper']) {
      const route = router._routes.find((r: any) => r.path === p);
      assert.ok(route, `should register ${p}`);
      assert.equal(route.method, 'GET');
    }
  });

  it('registers SPA catch-all route', () => {
    const deps = buildPageDeps();
    const router = createPageRoutes(deps);
    const catchAll = router._routes.find((r: any) => r.path === '/{*splat}');
    assert.ok(catchAll, 'should register catch-all');
    assert.equal(catchAll.method, 'GET');
  });
});

describe('routes/pages.js: /join/:code handler', () => {
  // Full coverage of the invite page lives in tests/pages.test.ts.
  it('renders the invite page instead of redirecting', async () => {
    const deps = buildPageDeps({
      stores: { crews: { getByInviteCode: async () => null, getExpiredByInviteCode: async () => null } },
      getFestivalById: async () => null,
    });
    const router = createPageRoutes(deps);
    const joinRoute = router._routes.find((r: any) => r.path === '/join/:code');
    const handler = joinRoute.handlers[joinRoute.handlers.length - 1];

    const req = mockReq({ params: { code: 'ABC123' } });
    const res = mockRes();
    await handler(req, res);

    assert.equal(res._redirectUrl, null);
    assert.equal(res._status, 404);
    assert.match(res._sent, /This invite doesn't work/);
  });
});

describe('routes/pages.js: SPA catch-all handler', () => {
  it('returns 404 for /uploads/ paths', () => {
    const deps = buildPageDeps();
    const router = createPageRoutes(deps);
    const catchAll = router._routes.find((r: any) => r.path === '/{*splat}');
    const handler = catchAll.handlers[catchAll.handlers.length - 1];

    const req = mockReq({ path: '/uploads/avatar.png' });
    const res = mockRes();
    handler(req, res, () => {});

    assert.equal(res._status, 404);
  });

  it('sets Cache-Control: no-store on SPA responses', () => {
    const deps = buildPageDeps();
    const router = createPageRoutes(deps);
    const catchAll = router._routes.find((r: any) => r.path === '/{*splat}');
    const handler = catchAll.handlers[catchAll.handlers.length - 1];

    const req = mockReq({ path: '/dashboard' });
    const res = mockRes();
    handler(req, res, () => {});

    assert.equal(res._headers['Cache-Control'], 'no-store');
  });
});

// ===================================================================
// PART 2: lib/spotify.js tests
// ===================================================================

describe('lib/spotify.js: searchArtist input validation', () => {
  it('returns null when name is empty', async () => {
    const result = await spotifyModule.searchArtist('', 'id', 'secret');
    assert.equal(result, null);
  });

  it('returns null when name is null', async () => {
    const result = await spotifyModule.searchArtist(null, 'id', 'secret');
    assert.equal(result, null);
  });

  it('returns null when clientId is missing', async () => {
    const result = await spotifyModule.searchArtist('Deadmau5', '', 'secret');
    assert.equal(result, null);
  });

  it('returns null when clientSecret is missing', async () => {
    const result = await spotifyModule.searchArtist('Deadmau5', 'id', '');
    assert.equal(result, null);
  });

  it('returns null when all params are falsy', async () => {
    const result = await spotifyModule.searchArtist(null, null, null);
    assert.equal(result, null);
  });
});

describe('lib/spotify.js: module exports', () => {
  it('exports searchArtist function', () => {
    assert.equal(typeof spotifyModule.searchArtist, 'function');
  });

  it('exports bulkSearchArtists function', () => {
    assert.equal(typeof spotifyModule.bulkSearchArtists, 'function');
  });

  it('exports getToken function', () => {
    assert.equal(typeof spotifyModule.getToken, 'function');
  });
});

describe('lib/spotify.js: bulkSearchArtists input handling', () => {
  it('returns empty map when names array is empty', async () => {
    // bulkSearchArtists filters out falsy names, so empty array = no searches
    const results = await spotifyModule.bulkSearchArtists([], 'id', 'secret');
    assert.equal(results.size, 0);
    assert.ok(results instanceof Map);
  });

  it('returns empty map when all names are falsy', async () => {
    const results = await spotifyModule.bulkSearchArtists([null, '', undefined], 'id', 'secret');
    assert.equal(results.size, 0);
  });

  it('deduplicates artist names', async () => {
    // searchArtist will return null for missing clientId, so results will be empty
    // but we can verify no crash on duplicates
    const results = await spotifyModule.bulkSearchArtists(
      ['Daft Punk', 'Daft Punk', 'Daft Punk'],
      '', 'secret', { delayMs: 0 },
    );
    assert.equal(results.size, 0);
  });
});
