import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import createAdminStatusRoutes from '../routes/admin-status.js';
import { renderStatusPage } from '../lib/helpers/status-template.js';
import { sendSuccess, sendError, ErrorCodes } from '../lib/response.js';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';

test('GET /admin/status sends a nonce CSP that matches the inline style', async () => {
  const deps: any = {
    express,
    config: {},
    log: { info() {}, warn() {}, error() {}, debug() {} },
    setNoStore: (res: any) => res.setHeader('Cache-Control', 'no-store'),
    sendSuccess,
    sendError,
    ErrorCodes,
    adminAuth: (_req: any, _res: any, next: any) => next(),
    io: { engine: { clientsCount: 0 } },
    state: { onlineUsers: new Set() },
    stores: {
      users: { countActive: async () => 0 },
      festivals: { count: async () => 0 },
      profiles: { countAll: async () => ({ profiles: 0, picks: 0 }) },
    },
    metrics: undefined,
  };
  const app = express();
  app.use(createAdminStatusRoutes(deps).router);
  const res = await request(app).get('/admin/status');
  assert.equal(res.status, 200);
  const csp = String(res.headers['content-security-policy']);
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
  assert.ok(nonce, `no nonce in CSP: ${csp}`);
  assert.ok(res.text.includes(`<style nonce="${nonce}"`));
});

test('status page uses status tokens, not hand-written hex', () => {
  const html = renderStatusPage({
    nonceAttr: '', uptimeStr: '1m', workerId: 1,
    mem: { rss: 0, heapUsed: 0, heapTotal: 0 }, connections: 0,
    onlineUsers: 0, totalUsers: 0, totalFestivals: 0, totalProfiles: 0, metrics: undefined,
  });
  assert.doesNotMatch(html, /4ade80|facc15|ef4444|0f0f0f|Courier/i);
  assert.match(html, new RegExp(`--ds-ok: ${colors.status.verified}`));
  assert.match(html, new RegExp(`--ds-warn: ${colors.status.warning}`));
  // A theme chosen in the app beats the system scheme for the status colours too.
  for (const [theme, c] of [['stage', colors], ['daylight', colorsDaylight]] as const) {
    assert.ok(html.includes(`:root[data-theme="${theme}"] { --ds-ok: ${c.status.verified}; --ds-warn: ${c.status.warning}; }`), theme);
  }
});
