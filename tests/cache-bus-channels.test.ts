import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createCacheInvalidationBus, pubsubName } from '../lib/redis.js';

const log = { info() {}, warn() {}, error() {}, debug() {} };

function run(db?: number) {
  const published: string[] = [];
  let subscribed: string[] = [];
  let onMessage: (channel: string, message: string) => void = () => {};
  const sub = {
    on(event: string, handler: any) {
      if (event === 'message') onMessage = handler;
    },
    subscribe(...args: any[]) {
      subscribed = args.filter((a) => typeof a === 'string');
    },
  };
  const redis: any = {
    options: db === undefined ? {} : { db },
    duplicate: () => sub,
    publish: async (channel: string) => {
      published.push(channel);
      return 1;
    },
  };
  const calls: string[] = [];
  const bus = createCacheInvalidationBus(redis, {
    log,
    onInvalidateUsers: () => calls.push('users'),
    onInvalidateFestivals: () => calls.push('festivals'),
  })!;
  bus.publishUserInvalidation();
  bus.publishFestivalInvalidation();
  return { published, subscribed, calls, emit: onMessage };
}

test('pubsubName keeps the base name for db 0 or unset and suffixes others', () => {
  assert.equal(pubsubName('x', undefined), 'x');
  assert.equal(pubsubName('x', 0), 'x');
  assert.equal(pubsubName('x', 1), 'x-db1');
});

test('cache bus uses legacy channel names on db 0', () => {
  const r = run(0);
  assert.deepEqual(r.subscribed, ['cache:invalidate:users', 'cache:invalidate:festivals']);
  assert.deepEqual(r.published, ['cache:invalidate:users', 'cache:invalidate:festivals']);
});

test('cache bus suffixes channels on db 1 and ignores the other db', () => {
  const r = run(1);
  assert.deepEqual(r.subscribed, ['cache:invalidate:users-db1', 'cache:invalidate:festivals-db1']);
  assert.deepEqual(r.published, ['cache:invalidate:users-db1', 'cache:invalidate:festivals-db1']);
  r.emit('cache:invalidate:users', '1');
  r.emit('cache:invalidate:users-db1', '1');
  assert.deepEqual(r.calls, ['users']);
});
