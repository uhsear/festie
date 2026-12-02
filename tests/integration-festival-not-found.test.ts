import { afterEach, describe, test } from 'node:test';
import { assert, startServer, loginAdmin } from './_integration-helpers';
import type { TestServer } from './_boot-server';

const servers: TestServer[] = [];

afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close();
});

// Every route that checks "does this festival exist" answers an unknown id with the same envelope.
const NOT_FOUND_ROUTES = [
  '/api/v1/admin/festivals/nope/set-engagement',
  '/api/v1/festivals/nope/sets/links',
  '/api/v1/manage/festivals/nope/engagement',
];

describe('Integration — unknown festival id', { concurrency: 1 }, () => {
  test('answers 404 Festival not found with the NOT_FOUND code on every existence check', async () => {
    const server = await startServer();
    servers.push(server);
    const adminToken = await loginAdmin(server);

    for (const path of NOT_FOUND_ROUTES) {
      const res = await server.request.get(path).set('x-user-token', adminToken).expect(404);
      assert.equal(res.body.data, null, path);
      assert.equal(res.body.error.message, 'Festival not found', path);
      assert.equal(res.body.error.code, 'NOT_FOUND', path);
      assert.equal(res.body.error.status, 404, path);
      assert.equal(res.body.error.retryable, false, path);
    }
  });

  test('a real festival passes the existence check', async () => {
    const server = await startServer();
    servers.push(server);
    const adminToken = await loginAdmin(server);

    await server.request.get('/api/v1/festivals/fest-1/sets/links').set('x-user-token', adminToken).expect(200);
  });
});
