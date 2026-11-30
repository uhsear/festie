import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

import { serveSpaForMalformedUrl } from '../lib/malformed-url';

describe('malformed percent-encoding in a page URL', () => {
  const dir = fs.mkdtempSync(path.join(process.cwd(), 'tests', 'spa-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<div id="root"></div>');
  const config = { PUBLIC_DIR: dir, WEB_DIST: dir };

  const app = express();
  app.get('/join/:code', (_req, res) => res.send('ok'));
  app.use(((error: any, req: any, res: any, _next: any) => {
    if (serveSpaForMalformedUrl(error, req, res, config)) return;
    res.status(error.status || 500).json({ error: { message: error.message } });
  }) as any);

  function get(p: string, accept: string): Promise<{ status: number; type: string; body: string }> {
    return new Promise((resolve, reject) => {
      const server = app.listen(0, () => {
        const { port } = server.address() as any;
        http.get({ port, path: p, headers: { accept } }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => {
            server.close();
            resolve({ status: res.statusCode!, type: String(res.headers['content-type']), body });
          });
        }).on('error', reject);
      });
    });
  }

  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('serves the SPA shell to a browser navigation', async () => {
    const r = await get('/join/%E0%A4%A', 'text/html,application/xhtml+xml');
    assert.equal(r.status, 404);
    assert.match(r.type, /text\/html/);
    assert.match(r.body, /id="root"/);
  });

  it('keeps JSON for non-HTML clients and API paths', async () => {
    const json = await get('/join/%E0%A4%A', 'application/json');
    assert.equal(json.status, 400);
    assert.match(json.type, /application\/json/);
  });
});
