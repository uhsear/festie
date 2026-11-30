/**
 * GET /admin/reports and POST /admin/reports/:id/resolve on stub deps. No database.
 */
import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { AUDIT_ACTIONS } from '../lib/audit-actions.js';
import { adminReportListQuery, adminReportResolveSchema, reportIdParams } from '../lib/schemas/moderation.js';
import mountAdminReportRoutes from '../routes/admin-reports.js';

const pass = (_req: any, _res: any, next: any) => next();
const ITEM = { id: 'rep-1', reporterUsername: 'ann', reportedUsername: 'bob', crewName: 'Tent 9', reason: 'spam', details: 'x', status: 'open' };

function build() {
  const open = new Set(['rep-1']);
  const listReports = mock.fn(async (_opts: any) => ({ items: [ITEM], nextCursor: null }));
  const resolveReport = mock.fn(async ({ id }: any) => (open.delete(id) ? { ...ITEM, id, reportedUserId: 'user-2' } : null));
  const insert = mock.fn(async (_row: any) => {});
  const parse = (schema: any, key: 'body' | 'params' | 'query', target: string) => (req: any, res: any, next: any) => {
    const parsed = schema.safeParse(req[key]);
    if (!parsed.success) return res.status(400).json({ data: null, error: { code: 'VALIDATION_ERROR' } });
    req[target] = parsed.data;
    next();
  };
  const deps: any = {
    log: { info() {}, warn() {}, error() {}, debug() {} },
    setNoStore: (res: any) => res.setHeader('Cache-Control', 'no-store'),
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: number, message: string, code: string) => res.status(status).json({ data: null, error: { message, code } }),
    ErrorCodes: { ALREADY_EXISTS: 'ALREADY_EXISTS', INTERNAL_ERROR: 'INTERNAL_ERROR' },
    getRequestIp: () => '127.0.0.1',
    adminAuth: (req: any, res: any, next: any) => {
      if (req.get('x-who') !== 'admin') return res.status(403).json({ error: { code: 'FORBIDDEN' } });
      req.user = { userId: 'admin1' };
      next();
    },
    schemas: { adminReportList: adminReportListQuery, adminReportResolve: adminReportResolveSchema, reportIdParams },
    validate: (schema: any) => parse(schema, 'body', 'validatedBody'),
    validateQuery: (schema: any) => parse(schema, 'query', 'validatedQuery'),
    validateParams: (schema: any) => parse(schema, 'params', 'validatedParams'),
    stores: { moderation: { listReports, resolveReport }, auditLog: { insert } },
  };
  const router = express.Router();
  mountAdminReportRoutes({ router, deps, ctx: { adminWriteLimit: pass } });
  const app = express();
  app.use(express.json());
  app.use('/api/v1/admin', router);
  return { app, listReports, resolveReport, insert };
}

describe('admin reports', () => {
  test('403 for a non-admin on list and resolve', async () => {
    const { app, listReports } = build();
    assert.equal((await request(app).get('/api/v1/admin/reports')).status, 403);
    assert.equal((await request(app).post('/api/v1/admin/reports/rep-1/resolve').send({ status: 'actioned' })).status, 403);
    assert.equal(listReports.mock.callCount(), 0);
  });

  test('list defaults to open, passes the query through and shows no email address', async () => {
    const { app, listReports } = build();
    const res = await request(app).get('/api/v1/admin/reports').set('x-who', 'admin');
    assert.equal(res.status, 200);
    assert.deepEqual(listReports.mock.calls[0]!.arguments[0], { status: 'open', cursor: undefined, limit: 50 });
    assert.ok(!JSON.stringify(res.body).includes('@'));
    const bad = await request(app).get('/api/v1/admin/reports?status=weird').set('x-who', 'admin');
    assert.equal(bad.status, 400);
  });

  test('resolve writes an audit row and a second resolve returns 409', async () => {
    const { app, insert } = build();
    const first = await request(app).post('/api/v1/admin/reports/rep-1/resolve').set('x-who', 'admin').send({ status: 'actioned', note: 'removed' });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.data, { id: 'rep-1', status: 'actioned' });
    const row = insert.mock.calls[0]!.arguments[0];
    assert.equal(row.action, AUDIT_ACTIONS.REPORT_RESOLVED);
    assert.equal(row.actorId, 'admin1');
    assert.equal(row.targetId, 'user-2');
    const second = await request(app).post('/api/v1/admin/reports/rep-1/resolve').set('x-who', 'admin').send({ status: 'dismissed' });
    assert.equal(second.status, 409);
    assert.equal(insert.mock.callCount(), 2);
    const failed = insert.mock.calls[1]!.arguments[0];
    assert.equal(failed.action, AUDIT_ACTIONS.REPORT_RESOLVED);
    assert.equal(failed.status, 'failure');
  });

  test('resolve rejects a status other than actioned or dismissed', async () => {
    const { app } = build();
    const res = await request(app).post('/api/v1/admin/reports/rep-1/resolve').set('x-who', 'admin').send({ status: 'open' });
    assert.equal(res.status, 400);
  });
});
