/**
 * GET /profiles/:festivalId with stubbed stores: the exact response body for each read path, and
 * proof that independent reads overlap instead of waiting on each other.
 */
import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import createProfilesRoutes from '../routes/profiles.js';
import { serializeProfileForViewer } from '../lib/helpers/export-utils.js';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response.js';

const own = {
  id: 'p-own', festivalId: 'f1', userId: 'u-own', name: 'Own', createdAt: '2026-01-01T00:00:00.000Z',
  picks: { s1: 'must', s2: 'maybe' }, notes: { s1: 'front left' }, reminders: { s1: 15 },
};
const mate = {
  id: 'p-mate', festivalId: 'f1', userId: 'u-mate', name: 'Mate', createdAt: '2026-01-02T00:00:00.000Z',
  picks: { s1: 'maybe' }, notes: {}, reminders: {},
};
const stranger = {
  id: 'p-stranger', festivalId: 'f1', userId: 'u-stranger', name: 'Stranger', createdAt: '2026-01-03T00:00:00.000Z',
  picks: { s1: 'must', s3: 'must' }, notes: {}, reminders: {},
};
const users = new Map<string, any>([
  ['u-own', { id: 'u-own', username: 'own' }],
  ['u-mate', { id: 'u-mate', username: 'mate' }],
]);

const tick = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

function buildApp(stores: any, extra: Record<string, unknown> = {}) {
  const pass = () => (_req: any, _res: any, next: any) => next();
  const router = createProfilesRoutes({
    express,
    log: { error: () => {}, warn: () => {}, info: () => {} },
    userAuth: (req: any, _res: any, next: any) => { req.user = { userId: 'u-own' }; next(); },
    adminAuth: pass(),
    setNoStore: () => {},
    getFestivalById: async (id: string) => (id === 'f1' ? { id } : null),
    getUserFestivalProfile: async () => own,
    serializeProfileForViewer,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit: pass,
    schemas: {},
    validate: pass,
    validateParams: () => (req: any, _res: any, next: any) => { req.validatedParams = req.params; next(); },
    validateQuery: () => (req: any, _res: any, next: any) => {
      req.validatedQuery = { ...req.query, limit: req.query.limit ? Number(req.query.limit) : undefined };
      next();
    },
    stores,
    ...extra,
  } as any);
  const app = express();
  app.use('/profiles', router);
  return app;
}

function crewStores(delayMs = 0) {
  return {
    listByUserAndFestival: mock.fn(async () => { await tick(delayMs); return [{ id: 'c1' }]; }),
    getMembersForCrews: mock.fn(async () => new Map([['c1', [{ userId: 'u-own' }, { userId: 'u-mate' }]]])),
  };
}

describe('GET /profiles/:festivalId response body', () => {
  test('picks-only list with store counts', async () => {
    const stores = {
      profiles: {
        listPicksByFestival: mock.fn(async () => [{ ...own, notes: {}, reminders: {} }, mate]),
        pickCountsByFestival: mock.fn(async () => ({ s1: 2, s3: 1 })),
      },
      users: { getByIds: mock.fn(async () => users) },
      crews: crewStores(),
    };
    const res = await request(buildApp(stores)).get('/profiles/f1');
    assert.equal(res.status, 200);
    assert.equal(
      res.text,
      '{"data":[{"id":"p-own","festivalId":"f1","name":"Own","avatarUrl":null,"picks":{"s1":"must","s2":"maybe"},"createdAt":"2026-01-01T00:00:00.000Z","userId":"u-own","notes":{"s1":"front left"},"reminders":{"s1":15},"interests":{}},' +
      '{"id":"p-mate","festivalId":"f1","name":"Mate","avatarUrl":null,"picks":{"s1":"maybe"},"createdAt":"2026-01-02T00:00:00.000Z","userId":"u-mate"}],' +
      '"error":null,"meta":{"pickCounts":{"s1":2,"s3":1}}}',
    );
  });

  test('paged list with store counts', async () => {
    const stores = {
      profiles: {
        listPicksByFestival: mock.fn(async () => []),
        listPicksPageByFestival: mock.fn(async () => ({
          profiles: [mate],
          pagination: { hasMore: false, nextCursor: null, pageSize: 5, total: 1 },
        })),
        pickCountsByFestival: mock.fn(async () => ({ s1: 2 })),
      },
      users: { getByIds: mock.fn(async () => users) },
      crews: crewStores(),
    };
    const res = await request(buildApp(stores)).get('/profiles/f1?limit=5');
    assert.equal(res.status, 200);
    assert.equal(stores.profiles.listPicksByFestival.mock.callCount(), 0);
    assert.equal(
      res.text,
      '{"data":[{"id":"p-mate","festivalId":"f1","name":"Mate","avatarUrl":null,"picks":{"s1":"maybe"},"createdAt":"2026-01-02T00:00:00.000Z","userId":"u-mate"}],' +
      '"error":null,"meta":{"pagination":{"hasMore":false,"nextCursor":null,"pageSize":5,"total":1},"pickCounts":{"s1":2}}}',
    );
  });

  test('reads the list for the viewer and crew mates only, and counts that skip the viewer', async () => {
    const listPicksByFestival = mock.fn(async (_festivalId: string, _userIds: string[]) => [own, mate, stranger]);
    const pickCountsByFestival = mock.fn(async (_festivalId: string, _excludeUserId: string) => ({ s1: 2, s3: 1 }));
    const stores = {
      profiles: { listPicksByFestival, pickCountsByFestival },
      users: { getByIds: mock.fn(async () => users) },
      crews: crewStores(),
    };
    const res = await request(buildApp(stores)).get('/profiles/f1');
    assert.equal(res.status, 200);
    assert.deepEqual(listPicksByFestival.mock.calls[0]!.arguments, ['f1', ['u-own', 'u-mate']]);
    assert.deepEqual(pickCountsByFestival.mock.calls[0]!.arguments, ['f1', 'u-own']);
    // A stranger the store returned by mistake still stays out of the response.
    assert.deepEqual(res.body.data.map((p: any) => p.id), ['p-own', 'p-mate']);
    assert.deepEqual(res.body.meta.pickCounts, { s1: 2, s3: 1 });
  });

  test('a viewer who has not joined gets an empty list and no counts', async () => {
    const stores = {
      profiles: { listPicksByFestival: mock.fn(async () => []), pickCountsByFestival: mock.fn(async () => ({})) },
      users: { getByIds: mock.fn(async () => users) },
      crews: crewStores(),
    };
    const app = buildApp(stores, { getUserFestivalProfile: async () => null });
    const res = await request(app).get('/profiles/f1');
    assert.equal(res.text, '{"data":[],"error":null,"meta":{"pickCounts":{}}}');
    assert.equal(stores.profiles.listPicksByFestival.mock.callCount(), 0);
    assert.equal(stores.profiles.pickCountsByFestival.mock.callCount(), 0);
  });

  test('an unknown festival is a 404 before any store read', async () => {
    const stores = { profiles: {}, users: {}, crews: crewStores() };
    const res = await request(buildApp(stores)).get('/profiles/nope');
    assert.equal(res.status, 404);
    assert.equal(stores.crews.listByUserAndFestival.mock.callCount(), 0);
  });

  test('a failed counts read is a 500, not a hang or a partial body', async () => {
    const stores = {
      profiles: {
        listPicksByFestival: mock.fn(async () => { await tick(); return [own]; }),
        pickCountsByFestival: mock.fn(async () => { throw new Error('boom'); }),
      },
      users: { getByIds: mock.fn(async () => users) },
      crews: crewStores(),
    };
    const res = await request(buildApp(stores)).get('/profiles/f1');
    assert.equal(res.status, 500);
  });
});

describe('GET /profiles/:festivalId overlaps independent reads', () => {
  test('own profile and crew lookup start together; list and counts start together', async () => {
    const events: string[] = [];
    const timed = <T>(name: string, value: T) => async () => {
      events.push(`${name}:start`);
      await tick();
      events.push(`${name}:end`);
      return value;
    };
    const stores = {
      profiles: {
        listPicksByFestival: mock.fn(timed('list', [own])),
        pickCountsByFestival: mock.fn(timed('counts', {})),
      },
      users: { getByIds: mock.fn(async () => users) },
      crews: {
        listByUserAndFestival: mock.fn(timed('crews', [])),
        getMembersForCrews: mock.fn(async () => new Map()),
      },
    };
    const app = buildApp(stores, { getUserFestivalProfile: timed('own', own) });
    const res = await request(app).get('/profiles/f1');
    assert.equal(res.status, 200);
    assert.deepEqual(events.slice(0, 2).sort(), ['crews:start', 'own:start']);
    const afterFirst = events.slice(events.indexOf('own:end'));
    assert.ok(afterFirst.indexOf('list:start') !== -1 && afterFirst.indexOf('counts:start') !== -1);
    assert.ok(events.indexOf('counts:start') < events.indexOf('list:end'));
    assert.ok(events.indexOf('list:start') < events.indexOf('counts:end'));
  });
});
