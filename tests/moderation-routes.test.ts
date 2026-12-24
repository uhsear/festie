/**
 * Mock-based route tests for routes/moderation.ts (report and block). No database and no mail.
 */
import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { blockCreateSchema, blockUserParams, reportCreateSchema, setReportCreateSchema } from '../lib/schemas/moderation.js';
import { buildReportNoticeText } from '../lib/moderation-email.js';
import createModerationRoutes from '../routes/moderation.js';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response.js';

const noop = () => {};
const SET_REPORT = { festivalId: 'fest-1', setId: 'set-1', reason: 'wrong_time', details: 'starts at 9' };
const REPORT = { reportedUserId: 'user-2', crewId: 'crew-1', reason: 'harassment', details: 'rude messages' };

function build(opts: { activeSos?: string[]; lookupFails?: boolean; setFound?: boolean; members?: string[]; mailThrows?: boolean; created?: boolean; users?: Record<string, any> } = {}) {
  const members = new Set(opts.members ?? ['user-1', 'user-2']);
  const users: Record<string, any> = opts.users ?? { 'user-1': { username: 'ann' }, 'user-2': { username: 'bob' } };
  const sendNotice = mock.fn(async (_arg: any) => {
    if (opts.mailThrows) throw new Error('resend down');
    return true;
  });
  const createReport = mock.fn(async (input: any) => ({ id: opts.created === false ? 'rep-existing' : input.id, created: opts.created !== false }));
  const createSetReport = mock.fn(async (input: any) => (opts.setFound === false ? null : { id: opts.created === false ? 'rep-existing' : input.id, created: opts.created !== false }));
  const rateLimits: Array<[number, string]> = [];
  const block = mock.fn(async () => {});
  const unblock = mock.fn(async () => {});
  const clearBlockCache = mock.fn(async (_userId: string) => {});
  const toRoom = mock.fn((_room: string, _event: string, _payload: any) => {});
  const listBlocks = mock.fn(async () => [{ userId: 'user-2', username: 'bob', name: null, createdAt: '2026-11-26T00:00:00.000Z' }]);
  const logs = { info: mock.fn(noop), warn: mock.fn(noop), error: mock.fn(noop), debug: noop };
  const parse = (schema: any, source: string) => (req: any, res: any, next: any) => {
    const parsed = schema.safeParse(source === 'body' ? req.body : req.params);
    if (!parsed.success) return res.status(400).json({ data: null, error: { code: 'VALIDATION_ERROR' } });
    if (source === 'body') req.validatedBody = parsed.data;
    else req.validatedParams = parsed.data;
    next();
  };
  const deps: any = {
    log: logs,
    config: {},
    userAuth: (req: any, _res: any, next: any) => {
      req.user = { userId: 'user-1', username: 'ann' };
      next();
    },
    sanitizeIdentifier: (s: any) => String(s).trim(),
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit: (max: number, name: string) => {
      rateLimits.push([max, name]);
      let calls = 0;
      return (_req: any, res: any, next: any) => (++calls > max ? res.status(429).json({ data: null, error: { code: 'RATE_LIMITED' } }) : next());
    },
    validate: (schema: any) => parse(schema, 'body'),
    validateParams: (schema: any) => parse(schema, 'params'),
    schemas: { reportCreate: reportCreateSchema, setReportCreate: setReportCreateSchema, blockCreate: blockCreateSchema, blockUserParams },
    getUserById: async (id: string) => users[id] ?? null,
    stores: {
      crews: { getMember: async (_crew: string, user: string) => (members.has(user) ? { role: 'member' } : null), getById: async () => ({ name: 'Tent 9' }), listByUser: async () => { if (opts.lookupFails) throw new Error('down'); return [{ id: 'crew-1' }, { id: 'crew-2' }]; } },
      moderation: { createReport, createSetReport, block, unblock, listBlocks },
    },
    emitter: { clearBlockCache, toRoom },
    redis: { hexists: async (key: string, field: string) => ((opts.activeSos ?? []).includes(`${key}|${field}`) ? 1 : 0) },
    sendReportNoticeEmail: sendNotice,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1/moderation', createModerationRoutes(deps));
  return { app, rateLimits, createSetReport, sendNotice, createReport, block, unblock, logs, clearBlockCache, toRoom };
}

describe('POST /moderation/reports', () => {
  test('201, stores the report with username snapshots and sends one notice', async () => {
    const { app, sendNotice, createReport } = build();
    const res = await request(app).post('/api/v1/moderation/reports').send(REPORT);
    assert.equal(res.status, 201);
    assert.match(res.body.data.id, /^rep-/);
    assert.equal(sendNotice.mock.callCount(), 1);
    const stored = createReport.mock.calls[0]!.arguments[0];
    assert.equal(stored.reporterUsername, 'ann');
    assert.equal(stored.reportedUsername, 'bob');
    assert.equal(stored.crewName, 'Tent 9');
    // The mail gets the id and reason only; what the reporter wrote stays in the admin queue.
    assert.deepEqual(Object.keys(sendNotice.mock.calls[0]!.arguments[0].report).sort(), ['id', 'reason']);
  });

  test('a throwing mail stub still returns 201', async () => {
    const { app, logs } = build({ mailThrows: true });
    const res = await request(app).post('/api/v1/moderation/reports').send(REPORT);
    assert.equal(res.status, 201);
    assert.equal(logs.warn.mock.callCount(), 1);
  });

  test('a repeat open report returns the same id and sends no second mail', async () => {
    const { app, sendNotice } = build({ created: false });
    const res = await request(app).post('/api/v1/moderation/reports').send(REPORT);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.id, 'rep-existing');
    assert.equal(sendNotice.mock.callCount(), 0);
  });

  test('403 when the target is not in the crew, and when the caller is not', async () => {
    const noTarget = await request(build({ members: ['user-1'] }).app).post('/api/v1/moderation/reports').send(REPORT);
    assert.equal(noTarget.status, 403);
    const noCaller = await request(build({ members: ['user-2'] }).app).post('/api/v1/moderation/reports').send(REPORT);
    assert.equal(noCaller.status, 403);
  });

  test('400 when reporting yourself or sending a bad reason', async () => {
    const { app, createReport } = build();
    const self = await request(app).post('/api/v1/moderation/reports').send({ ...REPORT, reportedUserId: 'user-1' });
    assert.equal(self.status, 400);
    const bad = await request(app).post('/api/v1/moderation/reports').send({ ...REPORT, reason: 'because' });
    assert.equal(bad.status, 400);
    assert.equal(createReport.mock.callCount(), 0);
  });

  test('never logs the report details', async () => {
    const { app, logs } = build();
    await request(app).post('/api/v1/moderation/reports').send(REPORT);
    assert.ok(!JSON.stringify(logs.info.mock.calls.map((c) => c.arguments)).includes('rude messages'));
  });
});

describe('POST /moderation/set-reports', () => {
  test('201, stores the report for the caller and sends one notice with the id and reason only', async () => {
    const { app, sendNotice, createSetReport } = build();
    const res = await request(app).post('/api/v1/moderation/set-reports').send(SET_REPORT);
    assert.equal(res.status, 201);
    assert.match(res.body.data.id, /^rep-/);
    const stored = createSetReport.mock.calls[0]!.arguments[0];
    assert.deepEqual({ ...stored, id: undefined }, { id: undefined, reporterId: 'user-1', reporterUsername: 'ann', festivalId: 'fest-1', setId: 'set-1', reason: 'wrong_time', details: 'starts at 9' });
    assert.deepEqual(Object.keys(sendNotice.mock.calls[0]!.arguments[0].report).sort(), ['id', 'reason']);
  });

  test('a repeat open report returns the same id and sends no second mail', async () => {
    const { app, sendNotice } = build({ created: false });
    const res = await request(app).post('/api/v1/moderation/set-reports').send(SET_REPORT);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.id, 'rep-existing');
    assert.equal(sendNotice.mock.callCount(), 0);
  });

  test('404 when the set is not in that festival', async () => {
    const { app, sendNotice } = build({ setFound: false });
    const res = await request(app).post('/api/v1/moderation/set-reports').send(SET_REPORT);
    assert.equal(res.status, 404);
    assert.equal(sendNotice.mock.callCount(), 0);
  });

  test('400 for a bad reason, a member-only reason, a missing set id or details over 500 characters', async () => {
    const { app, createSetReport } = build();
    for (const bad of [{ reason: 'because' }, { reason: 'harassment' }, { setId: undefined }, { details: 'x'.repeat(501) }]) {
      const res = await request(app).post('/api/v1/moderation/set-reports').send({ ...SET_REPORT, ...bad });
      assert.equal(res.status, 400);
    }
    assert.equal(createSetReport.mock.callCount(), 0);
  });

  test('is rate limited like the member report, in its own bucket', () => {
    const { rateLimits } = build();
    assert.ok(rateLimits.some(([max, name]) => max === 10 && name === 'moderation-set-report'));
    assert.ok(rateLimits.some(([max, name]) => max === 10 && name === 'moderation-report'));
  });

  test('the set-report route runs its limiter: the 11th call gets 429', async () => {
    const { app, createSetReport } = build();
    for (let i = 0; i < 10; i++) assert.equal((await request(app).post('/api/v1/moderation/set-reports').send(SET_REPORT)).status, 201);
    assert.equal((await request(app).post('/api/v1/moderation/set-reports').send(SET_REPORT)).status, 429);
    assert.equal(createSetReport.mock.callCount(), 10);
  });

  test('never logs the report details', async () => {
    const { app, logs } = build();
    await request(app).post('/api/v1/moderation/set-reports').send(SET_REPORT);
    assert.ok(!JSON.stringify(logs.info.mock.calls.map((c) => c.arguments)).includes('starts at 9'));
  });
});

describe('blocks', () => {
  test('block, list and unblock round trip', async () => {
    const { app, block, unblock, clearBlockCache } = build();
    const blocked = await request(app).post('/api/v1/moderation/blocks').send({ userId: 'user-2' });
    assert.deepEqual(blocked.body.data, { blocked: true });
    assert.deepEqual(block.mock.calls[0]!.arguments, ['user-1', 'user-2']);
    const list = await request(app).get('/api/v1/moderation/blocks');
    assert.equal(list.body.data.blocks[0].userId, 'user-2');
    const unblocked = await request(app).delete('/api/v1/moderation/blocks/user-2');
    assert.deepEqual(unblocked.body.data, { blocked: false });
    assert.deepEqual(unblock.mock.calls[0]!.arguments, ['user-1', 'user-2']);
    // Both changes drop the blocker's cached live-location skip list.
    assert.deepEqual(clearBlockCache.mock.calls.map((c) => c.arguments[0]), ['user-1', 'user-1']);
  });

  test("a block takes the blocker's active SOS off the blocked member's screen, and tells nobody else", async () => {
    const { app, toRoom } = build({ activeSos: ['sos:raisers:crew-1|user-1', 'sos:raisers:crew-2|user-2'] });
    assert.equal((await request(app).post('/api/v1/moderation/blocks').send({ userId: 'user-2' })).status, 200);
    assert.equal(toRoom.mock.callCount(), 1);
    const [room, event, payload] = toRoom.mock.calls[0]!.arguments;
    assert.equal(room, 'user:user-2');
    assert.equal(event, 'sos:cleared');
    assert.deepEqual({ ...payload, clearedAt: '' }, { _v: 1, crewId: 'crew-1', userId: 'user-1', clearedBy: 'ann', clearedById: 'user-1', clearedAt: '' });
  });

  test('a block sends nothing without an active SOS or outside a shared crew, and a failed lookup does not fail it', async () => {
    const idle = build();
    await request(idle.app).post('/api/v1/moderation/blocks').send({ userId: 'user-2' });
    assert.equal(idle.toRoom.mock.callCount(), 0);
    const apart = build({ members: ['user-1'], activeSos: ['sos:raisers:crew-1|user-1'] });
    await request(apart.app).post('/api/v1/moderation/blocks').send({ userId: 'user-2' });
    assert.equal(apart.toRoom.mock.callCount(), 0);
    const down = build({ lookupFails: true });
    assert.equal((await request(down.app).post('/api/v1/moderation/blocks').send({ userId: 'user-2' })).status, 200);
    assert.equal(down.logs.warn.mock.callCount(), 1);
  });

  test('400 when blocking yourself, 404 when the user is missing', async () => {
    const { app, block } = build();
    assert.equal((await request(app).post('/api/v1/moderation/blocks').send({ userId: 'user-1' })).status, 400);
    assert.equal((await request(app).post('/api/v1/moderation/blocks').send({ userId: 'ghost' })).status, 404);
    assert.equal(block.mock.callCount(), 0);
  });
});

describe('report notice mail', () => {
  test('carries only the report id and reason', () => {
    const report = { id: 'rep-1', reason: 'spam', reporterUsername: 'ann', reportedUsername: 'bob', crewName: 'Tent 9', details: 'he keeps texting me' };
    const text = buildReportNoticeText(report);
    assert.match(text, /^Report rep-1: spam\./);
    for (const kept of ['ann', 'bob', 'Tent 9', 'texting']) assert.ok(!text.includes(kept), kept);
    assert.ok(!text.includes('@'));
    assert.ok(buildReportNoticeText(report, 'https://festie.example/').endsWith('\nhttps://festie.example/admin'));
  });
});
