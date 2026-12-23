import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import {
  clearSosActive,
  isSosActive,
  listActiveSos,
  listSosSeen,
  markSosActive,
  markSosSeen,
  updateSosPosition,
} from '../lib/sos-state.js';

describe('sos-state: SOS active state', () => {
  it('listActiveSos skips an unparseable value and sorts newest first', async () => {
    const now = Date.parse('2026-07-11T22:00:00.000Z');
    const redis = {
      hgetall: async () => ({
        'user-a': JSON.stringify({ userId: 'user-a', raisedAt: '2026-07-11T21:50:00.000Z' }),
        'user-bad': '{not json',
        'user-b': JSON.stringify({ userId: 'user-b', raisedAt: '2026-07-11T21:55:00.000Z' }),
      }),
    };
    const list = await listActiveSos(redis, 'crew-1', now);
    assert.deepEqual(
      list?.map((e: any) => e.userId),
      ['user-b', 'user-a'],
    );
  });

  it('listActiveSos returns null, not an empty list, when Redis is missing or throws', async () => {
    assert.equal(await listActiveSos(null, 'crew-1', Date.now()), null);
    const redis = {
      hgetall: async () => {
        throw new Error('down');
      },
    };
    assert.equal(await listActiveSos(redis, 'crew-1', Date.now()), null);
  });

  it('clearSosActive returns { unknown: true } when Redis throws', async () => {
    const redis = {
      hdel: async () => {
        throw new Error('down');
      },
    };
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-a'), { unknown: true });
  });

  it('clearSosActive reports whether that raiser was active', async () => {
    const redis = { hdel: mock.fn(async (_key: string, field: string) => (field === 'user-a' ? 1 : 0)) };
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-a'), { wasActive: true });
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-b'), { wasActive: false });
    assert.deepEqual((redis.hdel.mock.calls as any[])[0].arguments, ['sos:raisers:crew-1', 'user-a']);
  });
});

/** In-memory Redis hashes; every command rejects while `down` is true. */
function makeFlakyRedis() {
  const hashes = new Map<string, Map<string, string>>();
  const state = { down: false };
  const command =
    <A extends string[], R>(run: (...args: A) => R) =>
    async (...args: A): Promise<R> => {
      if (state.down) throw new Error('Connection is closed');
      return run(...args);
    };
  return {
    state,
    hashes,
    pexpire: command((_key: string) => 1),
    hset: command((key: string, field: string, value: string) => {
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key)!.set(field, value);
      return 1;
    }),
    hget: command((key: string, field: string) => hashes.get(key)?.get(field) ?? null),
    hdel: command((key: string, field: string) => (hashes.get(key)?.delete(field) ? 1 : 0)),
    hgetall: command((key: string) => Object.fromEntries(hashes.get(key) ?? [])),
    hexists: command((key: string, field: string) => (hashes.get(key)?.has(field) ? 1 : 0)),
    del: command((key: string) => (hashes.delete(key) ? 1 : 0)),
  };
}

describe('sos-state: writes that fail while Redis is down', () => {
  const RAISERS = 'sos:raisers:crew-1';
  const sos = (userId: string, extra: object = {}) => ({ userId, raisedAt: new Date().toISOString(), ...extra });
  const activeIds = async (redis: any) => (await listActiveSos(redis, 'crew-1', Date.now()))?.map((e: any) => e.userId);
  const storedIds = (redis: any) => [...(redis.hashes.get(RAISERS)?.keys() ?? [])];
  /** Let the retry timer fire and its Redis calls settle. */
  async function retry() {
    mock.timers.tick(5_000);
    await new Promise((resolve) => setImmediate(resolve));
  }

  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('lists a raise that failed, then stores it once Redis is back', async () => {
    const redis = makeFlakyRedis();
    redis.state.down = true;
    assert.deepEqual(await markSosActive(redis, 'crew-1', sos('user-a')), { active: false });
    assert.equal(await isSosActive(redis, 'crew-1', 'user-a'), true);
    await retry(); // still down: the write must survive a failed retry

    redis.state.down = false;
    assert.deepEqual(await activeIds(redis), ['user-a']);
    assert.deepEqual(await listActiveSos(redis, 'crew-2', Date.now()), []);
    await retry();
    assert.deepEqual(storedIds(redis), ['user-a']);
  });

  it('hides an SOS whose clear failed, answers a second clear as done, then removes it', async () => {
    const redis = makeFlakyRedis();
    await markSosActive(redis, 'crew-1', sos('user-a'));
    await markSosActive(redis, 'crew-1', sos('user-b'));
    await redis.hset('sos:seen:crew-1:user-a', 'user-b', 'Bob');
    redis.state.down = true;
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-a'), { unknown: true });
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-a'), { wasActive: false });

    redis.state.down = false;
    assert.deepEqual(await activeIds(redis), ['user-b']);
    assert.equal(await isSosActive(redis, 'crew-1', 'user-a'), false);
    await retry();
    assert.deepEqual(storedIds(redis), ['user-b']);
    assert.equal(redis.hashes.has('sos:seen:crew-1:user-a'), false);
  });

  it('clears a raise that never reached Redis, and the retry does not bring it back', async () => {
    const redis = makeFlakyRedis();
    redis.state.down = true;
    await markSosActive(redis, 'crew-1', sos('user-a'));
    redis.state.down = false;
    assert.deepEqual(await clearSosActive(redis, 'crew-1', 'user-a'), { wasActive: true });
    await retry();
    assert.deepEqual(storedIds(redis), []);
  });

  it('keeps a new raise when an older clear is still waiting', async () => {
    const redis = makeFlakyRedis();
    redis.state.down = true;
    await clearSosActive(redis, 'crew-1', 'user-a');
    redis.state.down = false;
    await markSosActive(redis, 'crew-1', sos('user-a'));
    await retry();
    assert.deepEqual(storedIds(redis), ['user-a']);
  });

  it('a waiting clear leaves a newer SOS that another worker stored', async () => {
    const redis = makeFlakyRedis();
    redis.state.down = true;
    await clearSosActive(redis, 'crew-1', 'user-a');
    redis.state.down = false;
    const newer = sos('user-a', { raisedAt: new Date(Date.now() + 1_000).toISOString() });
    await redis.hset(RAISERS, 'user-a', JSON.stringify(newer));
    await retry();
    assert.deepEqual(storedIds(redis), ['user-a']);
  });

  it('adds a late position to a raise that is still waiting, and refuses one for a waiting clear', async () => {
    const redis = makeFlakyRedis();
    redis.state.down = true;
    await markSosActive(redis, 'crew-1', sos('user-a'));
    assert.deepEqual(await updateSosPosition(redis, 'crew-1', 'user-a', { lat: 1, lng: 2 }), { active: true });
    redis.state.down = false;
    await retry();
    assert.deepEqual(JSON.parse(redis.hashes.get(RAISERS)!.get('user-a')!).position, { lat: 1, lng: 2 });

    redis.state.down = true;
    await clearSosActive(redis, 'crew-1', 'user-a');
    assert.deepEqual(await updateSosPosition(redis, 'crew-1', 'user-a', { lat: 3, lng: 4 }), { active: false });
  });

  describe('seen list of a waiting raise', () => {
    const SEEN = 'sos:seen:crew-1:user-a';
    const bob = { userId: 'user-b', username: 'Bob' };
    const cy = { userId: 'user-c', username: 'Cy' };
    /** Redis is back, the raise still waits, and a viewer of the previous SOS is still stored. */
    async function raiseDuringOutage() {
      const redis = makeFlakyRedis();
      await redis.hset(SEEN, 'user-old', 'Old');
      redis.state.down = true;
      await markSosActive(redis, 'crew-1', sos('user-a'));
      redis.state.down = false;
      return redis;
    }

    it('keeps viewers who acked before the retry, without those of the previous SOS', async () => {
      const redis = await raiseDuringOutage();
      assert.deepEqual(await markSosSeen(redis, 'crew-1', 'user-a', bob), [bob]);
      assert.deepEqual(await markSosSeen(redis, 'crew-1', 'user-a', cy), [bob, cy]);
      await retry();
      assert.deepEqual(storedIds(redis), ['user-a']);
      assert.deepEqual(await listSosSeen(redis, 'crew-1', 'user-a'), [bob, cy]);
    });

    it('keeps an ack that is in progress when a late position replaces the waiting raise', async () => {
      const redis = await raiseDuringOutage();
      const ack = markSosSeen(redis, 'crew-1', 'user-a', bob);
      redis.state.down = true;
      const located = updateSosPosition(redis, 'crew-1', 'user-a', { lat: 1, lng: 2 });
      redis.state.down = false;
      await Promise.all([ack, located]);
      await markSosSeen(redis, 'crew-1', 'user-a', cy);
      await retry();
      assert.deepEqual(await listSosSeen(redis, 'crew-1', 'user-a'), [bob, cy]);
    });

    it('drops the old list after an ack that failed', async () => {
      const redis = await raiseDuringOutage();
      redis.state.down = true;
      assert.equal(await markSosSeen(redis, 'crew-1', 'user-a', bob), null);
      redis.state.down = false;
      await retry();
      assert.deepEqual(await listSosSeen(redis, 'crew-1', 'user-a'), []);
    });

    it('drops the old list when a late position stores the raise before the retry', async () => {
      const redis = await raiseDuringOutage();
      await updateSosPosition(redis, 'crew-1', 'user-a', { lat: 1, lng: 2 });
      assert.deepEqual(storedIds(redis), ['user-a']);
      assert.deepEqual(await listSosSeen(redis, 'crew-1', 'user-a'), []);
    });
  });
});
