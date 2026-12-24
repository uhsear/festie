import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';
import createDeepLinkRoutes from '../routes/deep-links.js';
import { sendError, ErrorCodes } from '../lib/response.js';

describe('AASA covers /f/* and /discord/*', () => {
  test('paths and components list both prefixes', async () => {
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
    for (const path of ['/f/*', '/discord/*']) {
      assert.ok(detail.paths.includes(path), `paths lists ${path}`);
      assert.ok(detail.components.some((c: any) => c['/'] === path), `components lists ${path}`);
    }
  });
});
