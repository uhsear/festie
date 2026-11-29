import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import express from 'express';
import createActivityRoutes from '../routes/activity';
import { createActivityStore, logCrewActivity } from '../lib/db/stores/activity';

function mockReq(overrides: any = {}): any {
  return {
    params: {},
    query: {},
    path: '/',
    method: 'GET',
    headers: {},
    user: { userId: 'user-1' },
    validatedParams: { crewId: 'crew-1' },
    validatedQuery: { cursor: undefined, limit: 50 },
    ...overrides,
  };
}

function mockRes(): any {
  const res: any = {
    _status: 200,
    _headers: {} as any,
    _sent: null as any,
    headersSent: false,
    status(code: any) { res._status = code; return res; },
    setHeader(k: any, v: any) { res._headers[k] = v; return res; },
    json(body: any) { res._sent = body; res.headersSent = true; return res; },
    send(body: any) { res._sent = body; res.headersSent = true; return res; },
    end() { res.headersSent = true; return res; },
  };
  return res;
}

function buildDeps(overrides: any = {}): any {
  return {
    express,
    stores: {
      crews: {
        getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })),
      },
      activity: {
        getByCrew: mock.fn(async () => ({
          items: [{ id: 'act-1', type: 'join', userId: 'user-1', createdAt: '2026-06-01' }],
          nextCursor: null,
        })),
      },
      ...overrides.stores,
    },
    userAuth: (_req: any, _res: any, next: any) => next(),
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: any, msg: any, code: any) => res.status(status).json({ data: null, error: { message: msg, status, code: code || 'ERROR' } }),
    ErrorCodes: {
      INVALID_INPUT: 'INVALID_INPUT',
      FORBIDDEN: 'FORBIDDEN',
      INTERNAL_ERROR: 'INTERNAL_ERROR',
    },
    log: {
      info: mock.fn(),
      warn: mock.fn(),
      error: mock.fn(),
      debug: mock.fn(),
    },
    sanitizeIdentifier: (v: any) => {
      if (typeof v !== 'string') return null;
      const trimmed = v.trim().slice(0, 100);
      if (!trimmed || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) return null;
      return trimmed;
    },
    rateLimit: (max: any, label: any) => (_req: any, _res: any, next: any) => next(),
    schemas: {
      crewIdParams: { parse: (v: any) => v },
      paginationQuery: { parse: (v: any) => v },
    },
    validateParams: (_schema: any) => (req: any, _res: any, next: any) => next(),
    validateQuery: (_schema: any) => (req: any, _res: any, next: any) => next(),
    ...overrides,
  };
}

function getHandler(router: any, routePath: string): any {
  const layer = router.stack.find((l: any) => l.route && l.route.path === routePath);
  if (!layer) throw new Error(`Route not found: ${routePath}`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function getMiddleware(router: any, routePath: string): any {
  const layer = router.stack.find((l: any) => l.route && l.route.path === routePath);
  if (!layer) throw new Error(`Route not found: ${routePath}`);
  return layer.route.stack.map((s: any) => s.handle);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('activity: route registration', () => {
  it('registers GET /crews/:crewId/activity', () => {
    const router = createActivityRoutes(buildDeps());
    const layer = router.stack.find((l: any) => l.route && l.route.path === '/crews/:crewId/activity');
    assert.ok(layer, 'route should exist');
  });

  it('uses GET method', () => {
    const router = createActivityRoutes(buildDeps());
    const layer = router.stack.find((l: any) => l.route && l.route.path === '/crews/:crewId/activity');
    assert.ok((layer!.route as any).methods.get, 'should use GET method');
  });

  it('has userAuth, rateLimit, validateParams, validateQuery middleware', () => {
    const router = createActivityRoutes(buildDeps());
    const mw = getMiddleware(router, '/crews/:crewId/activity');
    // Should have: userAuth, readLimit, validateParams, validateQuery, handler = 5
    assert.ok(mw.length >= 5, `Expected at least 5 handlers (middleware + controller), got ${mw.length}`);
  });
});

describe('activity: GET /crews/:crewId/activity', () => {
  it('returns activity items for a crew member', async () => {
    const deps = buildDeps();
    const router = createActivityRoutes(deps);
    const handler = getHandler(router, '/crews/:crewId/activity');

    const req = mockReq();
    const res = mockRes();
    await handler(req, res);

    assert.equal(res._status, 200);
    assert.equal(res._sent.error, null);
    assert.ok(Array.isArray(res._sent.data.items));
    assert.equal(res._sent.data.items.length, 1);
    assert.equal(res._sent.data.items[0].id, 'act-1');
    assert.equal(res._sent.data.nextCursor, null);
  });

  it('returns 400 for invalid crew ID', async () => {
    const deps = buildDeps();
    const router = createActivityRoutes(deps);
    const handler = getHandler(router, '/crews/:crewId/activity');

    const req = mockReq({
      validatedParams: { crewId: '!!invalid!!' },
    });
    const res = mockRes();
    await handler(req, res);

    assert.equal(res._status, 400);
    assert.equal(res._sent.data, null);
    assert.equal(res._sent.error.code, 'INVALID_INPUT');
  });

  it('returns 403 when user is not a crew member', async () => {
    const deps = buildDeps({
      stores: {
        crews: { getMember: mock.fn(async () => null) },
        activity: { getByCrew: mock.fn(async () => ({ items: [], nextCursor: null })) },
      },
    });
    const router = createActivityRoutes(deps);
    const handler = getHandler(router, '/crews/:crewId/activity');

    const req = mockReq();
    const res = mockRes();
    // The membership gate runs just before the handler.
    await getMiddleware(router, '/crews/:crewId/activity').at(-2)(req, res, () => {});

    assert.equal(res._status, 403);
    assert.equal(res._sent.data, null);
    assert.equal(res._sent.error.code, 'FORBIDDEN');
  });

  it('returns 500 when store throws an error', async () => {
    const deps = buildDeps({
      stores: {
        crews: { getMember: mock.fn(async () => { throw new Error('DB down'); }) },
        activity: { getByCrew: mock.fn(async () => ({ items: [], nextCursor: null })) },
      },
    });
    const router = createActivityRoutes(deps);
    const handler = getHandler(router, '/crews/:crewId/activity');

    const req = mockReq();
    const res = mockRes();
    // The membership gate runs just before the handler.
    await getMiddleware(router, '/crews/:crewId/activity').at(-2)(req, res, () => {});

    assert.equal(res._status, 500);
    assert.equal(res._sent.data, null);
    assert.equal(res._sent.error.code, 'INTERNAL_ERROR');
    assert.equal(deps.log.error.mock.callCount(), 1);
  });

  it('passes cursor and limit from validated query', async () => {
    const getByCrewMock = mock.fn(async () => ({
      items: [],
      nextCursor: 'cursor-2',
    }));
    const deps = buildDeps({
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })) },
        activity: { getByCrew: getByCrewMock },
      },
    });
    const router = createActivityRoutes(deps);
    const handler = getHandler(router, '/crews/:crewId/activity');

    const req = mockReq({
      validatedQuery: { cursor: 'cursor-1', limit: 25 },
    });
    const res = mockRes();
    await handler(req, res);

    assert.equal(res._status, 200);
    assert.equal(getByCrewMock.mock.callCount(), 1);
    const [crewId, opts, viewerId] = (getByCrewMock.mock.calls[0] as any).arguments;
    assert.equal(crewId, 'crew-1');
    assert.equal(viewerId, 'user-1');
    assert.equal(opts.cursor, 'cursor-1');
    assert.equal(opts.limit, 25);
    assert.equal(res._sent.data.nextCursor, 'cursor-2');
  });

  it('returns 500 when activity store throws', async () => {
    const deps = buildDeps({
      stores: {
        crews: { getMember: mock.fn(async () => ({ userId: 'user-1', role: 'member' })) },
        activity: { getByCrew: mock.fn(async () => { throw new Error('Query failed'); }) },
      },
    });
    const router = createActivityRoutes(deps);
    const handler = getHandler(router, '/crews/:crewId/activity');

    const req = mockReq();
    const res = mockRes();
    await handler(req, res);

    assert.equal(res._status, 500);
    assert.equal(res._sent.data, null);
    assert.equal(res._sent.error.code, 'INTERNAL_ERROR');
  });
});

describe('activity store: getByCrew cursor', () => {
  const rowAt = (id: string, iso: string) => ({ id, created_at: new Date(iso), username: 'u' });

  it('returns a created_at|id cursor and passes it back as two params', async () => {
    const query = mock.fn(async (_sql: string, _params: any[]) => ({
      rows: [rowAt('b', '2026-06-01T10:00:00.000Z'), rowAt('a', '2026-06-01T09:00:00.000Z')],
    }));
    const store = createActivityStore({ query } as any);
    const page = await store.getByCrew('crew-1', { limit: 1 });
    assert.equal(page.nextCursor, '2026-06-01T10:00:00.000Z|b');

    await store.getByCrew('crew-1', { cursor: page.nextCursor, limit: 1 });
    const params = (query.mock.calls as any[])[1].arguments[1];
    assert.deepEqual(params, ['crew-1', 2, '2026-06-01T10:00:00.000Z', 'b']);
  });

  it('runs the first-page query when the cursor has no |', async () => {
    const query = mock.fn(async (_sql: string, _params: any[]) => ({ rows: [] }));
    const store = createActivityStore({ query } as any);
    await store.getByCrew('crew-1', { cursor: 'old-style-id', limit: 5 });
    assert.deepEqual((query.mock.calls as any[])[0].arguments[1], ['crew-1', 6]);
  });

  it('adds the block predicate after the cursor params when a viewer is given', async () => {
    const query = mock.fn(async (_sql: string, _params: any[]) => ({ rows: [] }));
    const store = createActivityStore({ query } as any);
    await store.getByCrew('crew-1', { cursor: '2026-06-01T10:00:00.000Z|b', limit: 1 }, 'viewer-1');
    const [sql, params] = (query.mock.calls as any[])[0].arguments;
    assert.match(sql, /ub\.blocker_id = \$5 AND ub\.blocked_id = a\.user_id/);
    assert.deepEqual(params, ['crew-1', 2, '2026-06-01T10:00:00.000Z', 'b', 'viewer-1']);
    await store.getByCrew('crew-1', { limit: 1 }, 'viewer-1');
    const [sql2, params2] = (query.mock.calls as any[])[1].arguments;
    assert.match(sql2, /ub\.blocker_id = \$3 /);
    assert.deepEqual(params2, ['crew-1', 2, 'viewer-1']);
  });
});

describe('logCrewActivity', () => {
  it('logs a failed feed write with the crew id and type and never throws', async () => {
    const warn = mock.fn();
    const deps = {
      stores: { activity: { log: mock.fn(async () => { throw new Error('db down'); }) } },
      emitter: { crewActivityLogged: mock.fn() },
      log: { warn },
    };
    await assert.doesNotReject(() =>
      logCrewActivity(deps, { crewId: 'crew-1', userId: 'user-1', type: 'member-joined' }),
    );
    assert.equal(warn.mock.calls.length, 1);
    const [msg, meta] = (warn.mock.calls as any[])[0].arguments;
    assert.equal(msg, 'crew activity log failed');
    assert.deepEqual(meta, { crewId: 'crew-1', type: 'member-joined', error: 'db down' });
    assert.equal(deps.emitter.crewActivityLogged.mock.calls.length, 0);
  });
});
