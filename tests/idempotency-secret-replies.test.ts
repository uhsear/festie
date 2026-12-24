import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';

import { createIdempotencyMiddleware } from '../lib/idempotency-middleware.js';
import { makeFakeRedis } from './_fake-redis.js';

/** Sends one keyed POST through a fresh middleware and returns both stores as the reply left them. */
async function postWithKey(path: string) {
  const redis = makeFakeRedis();
  const { middleware, cache } = createIdempotencyMiddleware({ ttl: 5 * 60 * 1000, maxEntries: 5000, redis });
  let sent: unknown = null;
  const res: any = {
    statusCode: 200,
    json(body: unknown) {
      sent = body;
      return res;
    },
    on: () => res,
  };
  const reply = { token: 'raw-value' };
  const req = { method: 'POST', headers: { 'idempotency-key': randomUUID() }, ip: '192.0.2.1', baseUrl: '/api/v1', path };
  middleware(req, res, () => res.json(reply));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(sent, reply, 'the handler ran and replied');
  return { stored: redis.strings.size, cached: cache.size };
}

describe('idempotency: replies that carry a token are never stored', () => {
  for (const path of [
    '/admin/users/u1/reset-link',
    '/account/share-link/fest-1',
    '/calendar-sync/fest-1',
    '/Admin/Users/u1/Reset-Link',
    '/account/share-link/fest-1/',
  ]) {
    it(`POST ${path}`, async () => {
      assert.deepEqual(await postWithKey(path), { stored: 0, cached: 0 });
    });
  }

  for (const path of ['/crews', '/admin/users/u1/roles']) {
    it(`POST ${path} is still stored`, async () => {
      assert.deepEqual(await postWithKey(path), { stored: 1, cached: 1 });
    });
  }
});
