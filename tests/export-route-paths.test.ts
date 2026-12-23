import 'dotenv/config';
import assert from 'node:assert/strict';
import { afterEach, describe, test, mock } from 'node:test';
import request from 'supertest';
import express from 'express';
import { serializeExportCrewProfile } from '../lib/helpers/export-utils.js';

// Mocked-deps drive of routes/export.ts: the error mapping, the cooldown cap and the presence route.
// MAX_CONCURRENT_EXPORTS -1 keeps the worker pool empty, so every export runs the inline path.
const festival = {
  id: 'f1', name: 'Path Fest', location: 'TN',
  stages: [{ id: 'st1', name: 'Main', color: '#ff3366' }],
  days: [{ date: '2026-06-10', label: 'Day 1', sets: [{ id: 's1', artist: 'DJ Test', stageId: 'st1', startTime: '14:00', endTime: '15:00' }] }],
};

function makeDeps(overrides: any = {}, configOverrides: any = {}) {
  return {
    express,
    log: { info() {}, warn() {}, error() {}, debug() {} },
    config: { PUBLIC_DIR: import.meta.dirname, MAX_CONCURRENT_EXPORTS: -1, EXPORT_COOLDOWN_MS: 0, MAX_EXPORT_COOLDOWN_ENTRIES: 1000, ...configOverrides },
    userAuth: (req: any, _res: any, next: any) => { req.user = { userId: req.get('x-uid') || 'user-1' }; next(); },
    setNoStore: () => {},
    getFestivalById: async (id: string) => (id === 'f1' ? festival : null),
    getUserFestivalProfile: async (uid: string) => (uid === 'user-1' ? { id: 'p1' } : null),
    getUserById: async (id: string) => ({ id, username: id }),
    serializeOwnProfile: (profile: any, user: any) => ({ ...profile, username: user?.username }),
    serializeExportCrewProfile,
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: number, message: string, code: string) => res.status(status).json({ data: null, error: { message, status, code } }),
    ErrorCodes: { INVALID_INPUT: 'INVALID_INPUT', NOT_FOUND: 'NOT_FOUND', FORBIDDEN: 'FORBIDDEN', RATE_LIMITED: 'RATE_LIMITED', INTERNAL_ERROR: 'INTERNAL_ERROR' },
    sanitizeIdentifier: (s: any) => (s ? String(s).trim() : null),
    rateLimit: () => (_req: any, _res: any, next: any) => next(),
    schemas: { festivalIdParams: {} },
    validateParams: () => (req: any, _res: any, next: any) => { req.validatedParams = req.params; next(); },
    exportContentSecurityPolicy: "default-src 'self'",
    encodeContentDispositionFilename: encodeURIComponent,
    stores: {
      profiles: {
        getById: async (id: string) => (id === 'p1' || id === 'p2' ? { id, userId: id === 'p1' ? 'user-1' : 'user-2', festivalId: 'f1', name: 'Mine', picks: { s1: 'must' }, notes: {} } : null),
      },
      crews: { listByUserAndFestival: async () => [], getMembersForCrews: async () => new Map() },
      moderation: { blockedIds: async () => [] },
    },
    ...overrides,
  };
}

async function appFor(deps: any) {
  const { default: createExportRoutes } = await import('../routes/export.js');
  const app = express();
  app.use(createExportRoutes(deps));
  return app;
}

afterEach(() => mock.timers.reset());

describe('GET /export/:festivalId/:profileId error mapping', () => {
  test('maps a worker overload error to 503 so the client retries', async () => {
    const app = await appFor(makeDeps({ getUserById: async () => { throw new Error('Too many concurrent exports'); } }));
    const res = await request(app).get('/export/f1/p1').expect(503);
    assert.equal(res.body.error.message, 'Server busy, try again shortly');
  });

  test('maps any other failure to 500 without leaking the cause', async () => {
    const app = await appFor(makeDeps({ getUserById: async () => { throw new Error('db password is hunter2'); } }));
    const res = await request(app).get('/export/f1/p1').expect(500);
    assert.equal(res.body.error.message, 'Failed to export');
    assert.ok(!JSON.stringify(res.body).includes('hunter2'));
  });

  test("refuses to export another member's profile and an unknown festival", async () => {
    const app = await appFor(makeDeps());
    await request(app).get('/export/f1/p2').expect(403);
    await request(app).get('/export/nope/p1').expect(404);
  });

  test('names the download after the festival and profile, stripped to safe characters', async () => {
    const app = await appFor(makeDeps({ getFestivalById: async () => ({ ...festival, name: 'Path/Fest: 2026!' }) }));
    const res = await request(app).get('/export/f1/p1').expect(200);
    assert.match(String(res.headers['content-disposition']), /^attachment; filename="Path_Fest_2026_Mine_schedule\.html"/);
  });
});

describe('crew scoping when the exporter shares a crew', () => {
  const profiles = [
    { id: 'p1', userId: 'user-1', festivalId: 'f1', name: 'Mine', picks: { s1: 'must' }, notes: {} },
    { id: 'p2', userId: 'user-2', festivalId: 'f1', name: 'CrewmateName', picks: { s1: 'want-to-see' }, notes: {} },
    { id: 'p3', userId: 'user-3', festivalId: 'f1', name: 'StrangerName', picks: { s1: 'want-to-see' }, notes: {} },
    { id: 'p4', userId: 'user-2', festivalId: 'other', name: 'OtherFestName', picks: {}, notes: {} },
  ];
  const crews = {
    listByUserAndFestival: async () => [{ id: 'c1' }],
    getMembersForCrews: async () => new Map([['c1', [{ userId: 'user-1' }, { userId: 'user-2' }]]]),
  };
  const moderation = { blockedIds: async () => [] as string[] };
  // Filters like the real query: the route relies on the arguments it passes.
  const listPicks = () => mock.fn(async (festivalId: string, userIds: string[]) =>
    profiles.filter((p) => p.festivalId === festivalId && userIds.includes(p.userId)));

  test('leaves out a crewmate the exporter blocked', async () => {
    const blockedIds = mock.fn(async (_blockerId: string) => ['user-2']);
    const listPicksByFestival = listPicks();
    const stores = { crews, moderation: { blockedIds }, profiles: { getById: async () => profiles[0], listPicksByFestival } };
    const res = await request(await appFor(makeDeps({ stores }))).get('/export/f1/p1').expect(200);
    assert.ok(!res.text.includes('CrewmateName'));
    assert.ok(res.text.includes('DJ Test'), "the exporter's own picks still render");
    assert.deepEqual(blockedIds.mock.calls[0]!.arguments, ['user-1']);
    assert.deepEqual(listPicksByFestival.mock.calls[0]!.arguments, ['f1', ['user-1']]);
  });

  test('includes crewmates and drops strangers', async () => {
    const stores = { crews, moderation, profiles: { getById: async () => profiles[0], listPicksByFestival: listPicks() } };
    const res = await request(await appFor(makeDeps({ stores }))).get('/export/f1/p1').expect(200);
    assert.ok(res.text.includes('CrewmateName'));
    assert.ok(!res.text.includes('StrangerName'));
  });

  test('reads only this festival and these crewmates', async () => {
    const listPicksByFestival = listPicks();
    const stores = { crews, moderation, profiles: { getById: async () => profiles[0], listPicksByFestival } };
    const res = await request(await appFor(makeDeps({ stores }))).get('/export/f1/p1').expect(200);
    assert.deepEqual(listPicksByFestival.mock.calls.map((c) => c.arguments), [['f1', ['user-1', 'user-2']]]);
    assert.ok(!res.text.includes('OtherFestName'));
  });
});

describe('export cooldown map cap', () => {
  test('the 60 s sweep evicts the oldest entry once the map exceeds its cap', async () => {
    mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
    const app = await appFor(makeDeps({}, { EXPORT_COOLDOWN_MS: 600_000, MAX_EXPORT_COOLDOWN_ENTRIES: 1 }));
    await request(app).get('/export/f1/p1').set('x-uid', 'user-1').expect(200);
    mock.timers.tick(1_000);
    await request(app).get('/export/f1/p2').set('x-uid', 'user-2').expect(200);
    mock.timers.tick(60_000);
    await request(app).get('/export/f1/p2').set('x-uid', 'user-2').expect(429); // newest entry survives the sweep
    await request(app).get('/export/f1/p1').set('x-uid', 'user-1').expect(200); // oldest entry was evicted
  });

  test('the sweep drops entries older than twice the cooldown', async () => {
    mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
    const app = await appFor(makeDeps({}, { EXPORT_COOLDOWN_MS: 1_000 }));
    await request(app).get('/export/f1/p1').expect(200);
    await request(app).get('/export/f1/p1').expect(429);
    mock.timers.tick(61_000);
    await request(app).get('/export/f1/p1').expect(200);
  });
});

describe('export worker pool lifecycle', () => {
  // Under tsx the worker path ends in .ts, so the pool stays empty and exports run inline. The bundle starts
  // the 2-worker pool on the first export instead of at boot; the shutdown callback must cope with no pool.
  test('the shutdown callback accepts an empty pool before and after the first export', async () => {
    const state = { timers: [] as any[], shutdownCallbacks: [] as Array<() => void> };
    const app = await appFor(makeDeps({ state }, { MAX_CONCURRENT_EXPORTS: 4 }));
    assert.equal(state.shutdownCallbacks.length, 1);
    assert.doesNotThrow(() => state.shutdownCallbacks[0]!());
    const res = await request(app).get('/export/f1/p1').expect(200);
    assert.match(String(res.headers['content-type']), /text\/html/);
    assert.ok(res.text.includes('DJ Test'));
    assert.doesNotThrow(() => state.shutdownCallbacks[0]!());
    state.timers.forEach((timer) => clearInterval(timer));
  });
});
