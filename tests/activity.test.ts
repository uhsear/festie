import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import express from 'express';
import createActivityRoutes from '../routes/activity';
import { createActivityStore, logCrewActivity } from '../lib/db/stores/activity';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response';
import { ensureTestSchema, skip, TEST_DATABASE_URL, withPool } from './_test-schema';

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
    sendSuccess,
    sendError,
    ErrorCodes,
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

describe('activity store: battery-low rows and blocks', { skip }, () => {
  it('hides the line from both sides of a block, and only that line from the blocked member', async () => {
    await ensureTestSchema(TEST_DATABASE_URL!);
    await withPool(async (pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const [sharer, blocked, other] = ['sharer', 'blocked', 'other'].map((name) => `batt-${name}-${Date.now()}`) as [string, string, string];
        for (const id of [sharer, blocked, other]) {
          await client.query(`INSERT INTO users (id, username, password_hash, created_at) VALUES ($1::text, $1::text, 'x', NOW())`, [id]);
        }
        await client.query(`INSERT INTO festivals (id, name) VALUES ($1, 'Battery Fest')`, [sharer]);
        await client.query(`INSERT INTO crews (id, festival_id, name, created_by) VALUES ($1, $1, 'Crew', $1)`, [sharer]);
        await client.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [sharer, blocked]);
        const store = createActivityStore(client as any);
        for (const userId of [sharer, blocked]) {
          await store.log({ crewId: sharer, userId, type: 'battery-low', detail: '7%' });
          await store.log({ crewId: sharer, userId, type: 'note', detail: 'hi' });
        }
        const seenBy = async (viewer: string) =>
          (await store.getByCrew(sharer, {}, viewer)).items.map((r: any) => `${r.user_id === sharer ? 'sharer' : 'blocked'} ${r.type}`).sort();

        assert.deepEqual(await seenBy(blocked), ['blocked battery-low', 'blocked note', 'sharer note']);
        assert.deepEqual(await seenBy(sharer), ['sharer battery-low', 'sharer note']);
        assert.deepEqual(await seenBy(other), ['blocked battery-low', 'blocked note', 'sharer battery-low', 'sharer note']);
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });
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
