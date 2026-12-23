/**
 * The emailed reset and the admin reset must revoke the same things in the same order.
 * No DB: both routers mount on stub deps that record each call.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';

const pass = (_req: any, _res: any, next: any) => next();
const noLog = { info() {}, warn() {}, error() {}, debug() {} };

function makeDeps(user: any) {
  const calls: any[][] = [];
  const record = (name: string, result?: any) => async (...args: any[]) => {
    calls.push([name, ...args]);
    return result;
  };
  const io = { name: 'io' };
  const deps: any = {
    express,
    io,
    config: { NODE_ENV: 'test' },
    log: noLog,
    sendSuccess: (res: any, data: any) => res.json({ data, error: null }),
    sendError: (res: any, status: number, message: string, code: string) =>
      res.status(status).json({ data: null, error: { message, code } }),
    ErrorCodes: {},
    adminAuth: pass,
    userAuth: pass,
    rateLimit: () => pass,
    schemas: {},
    validate: () => (req: any, _res: any, next: any) => {
      req.validatedBody = req.body;
      next();
    },
    validateQuery: () => pass,
    validateParams: () => (req: any, _res: any, next: any) => {
      req.validatedParams = req.params;
      next();
    },
    sanitizeIdentifier: String,
    hasRecentAuth: () => true,
    requireRecentAuth: pass,
    createAuditLog: (action: string) => ({ action }),
    getRequestIp: () => '127.0.0.1',
    checkPasswordPolicy: () => null,
    getUserById: async () => user,
    hashPassword: record('hashPassword', 'new-hash'),
    invalidateUserCache: () => void calls.push(['invalidateUserCache']),
    invalidateUserSessions: record('invalidateUserSessions'),
    disconnectUserSockets: record('disconnectUserSockets'),
    stores: {
      users: { update: record('users.update') },
      loginFailures: { reset: record('loginFailures.reset') },
      refreshTokens: { revokeAll: record('refreshTokens.revokeAll') },
      auditLog: { insert: async () => {} },
      emailTokens: {
        findResetToken: async () => ({ user_id: user.id }),
        consumeResetToken: async () => ({ user_id: user.id }),
        invalidatePendingEmailChanges: record('invalidatePendingEmailChanges'),
        invalidateResetTokens: record('invalidateResetTokens'),
      },
    },
  };
  return { deps, calls, io };
}

async function emailedReset(deps: any) {
  const { default: createEmailAuthRoutes } = await import('../routes/email-auth.js');
  const app = express().use(express.json(), createEmailAuthRoutes(deps));
  await request(app).post('/reset-password').send({ token: 't', newPassword: 'N3wStr0ng!Pw', confirmPassword: 'N3wStr0ng!Pw' }).expect(200);
}

async function adminReset(deps: any) {
  const { default: mountUsers } = await import('../routes/admin-users.js');
  const router = express.Router();
  const ctx: any = { adminWriteLimit: pass, passwordResetRateLimit: pass };
  mountUsers({ router, deps, ctx });
  await request(express().use(express.json(), router)).put('/users/user-2/reset-password').send({ newPassword: 'N3wStr0ng!Pw' }).expect(200);
}

describe('recovery password reset', () => {
  for (const [name, reset] of [['emailed link', emailedReset], ['admin', adminReset]] as const) {
    test(`${name}: revokes every way back into the account, in order`, async () => {
      const { deps, calls, io } = makeDeps({ id: 'user-2', username: 'bob', email: 'bob@example.org' });
      await reset(deps);
      assert.deepEqual(calls, [
        ['hashPassword', 'N3wStr0ng!Pw'],
        ['users.update', 'user-2', { passwordHash: 'new-hash' }],
        ['invalidateUserCache'],
        ['loginFailures.reset', 'user-2'],
        ['invalidateUserSessions', 'user-2'],
        ['refreshTokens.revokeAll', 'user-2'],
        ['invalidatePendingEmailChanges', 'user-2', 'bob@example.org'],
        ['invalidateResetTokens', 'user-2'],
        ['disconnectUserSockets', 'user-2', io],
      ]);
    });

    test(`${name}: works without an email address or the optional stores`, async () => {
      const { deps, calls } = makeDeps({ id: 'user-2', username: 'bob' });
      deps.stores.loginFailures = null;
      deps.stores.refreshTokens = null;
      await reset(deps);
      assert.deepEqual(calls.find(([call]) => call === 'invalidatePendingEmailChanges'), ['invalidatePendingEmailChanges', 'user-2', null]);
      assert.equal(calls.at(-1)?.[0], 'disconnectUserSockets');
    });
  }
});
