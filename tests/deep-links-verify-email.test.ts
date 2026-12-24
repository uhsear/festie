import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import createDeepLinkRoutes from '../routes/deep-links.js';
import { sendError, ErrorCodes } from '../lib/response.js';

describe('AASA covers /verify-email', () => {
  test('paths and components list /verify-email', async () => {
    const app = express();
    app.use(
      createDeepLinkRoutes({
        config: { APPLE_TEAM_ID: 'REALTEAMID' },
        sendError,
        ErrorCodes,
      } as any),
    );
    const res = await request(app).get('/apple-app-site-association').expect(200);
    const detail = res.body.applinks.details[0];
    assert.ok(detail.paths.includes('/verify-email'));
    assert.ok(detail.components.some((c: any) => c['/'] === '/verify-email'));
  });
});
