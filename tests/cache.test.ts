import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { createCacheHelpers } from '../lib/app-context/cache.js';
import createRolesStore from '../lib/db/stores/roles.js';

// ─── Mock Stores ─────────────────────────────────────────────────────────────

function makeStores(data: any = {}) {
  const users = data.users || [
    { id: 'u1', username: 'Alice' },
    { id: 'u2', username: 'Bob' },
  ];
  const festivals = data.festivals || [
    { id: 'f1', name: 'Bonnaroo' },
    { id: 'f2', name: 'Coachella' },
  ];
  const profiles = data.profiles || [
    { id: 'p1', userId: 'u1', festivalId: 'f1' },
    { id: 'p2', userId: 'u2', festivalId: 'f1' },
  ];

  return {
    users: {
      readAll: async () => [...users],
      getById: async (id: string) => users.find((u: any) => u.id === id && !u.deletedAt) || null,
    },
    festivals: {
      readAll: async () => [...festivals],
    },
    profiles: {
      readAll: async () => [...profiles],
      getById: async (id: string) => profiles.find((p: any) => p.id === id) || null,
      readByUserAndFestival: async (userId: string, festivalId: string) =>
        profiles.find((p: any) => p.userId === userId && p.festivalId === festivalId) || null,
    },
  };
}

const noopLog = { info() {}, warn() {}, error() {}, debug() {} };

// ─── Data access helpers ─────────────────────────────────────────────────────

describe('cache: data access helpers', () => {
  it('getFestivals returns festivals from store', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const festivals = await cache.getFestivals();
    assert.equal(festivals.length, 2);
    assert.equal(festivals[0].name, 'Bonnaroo');
  });

  it('getUsers returns users from store', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const users = await cache.getUsers();
    assert.equal(users.length, 2);
  });

  it('getProfiles returns profiles from store', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const profiles = await cache.getProfiles();
    assert.equal(profiles.length, 2);
  });

  it('getProfileById returns a specific profile', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const profile = await cache.getProfileById('p1');
    assert.equal(profile.userId, 'u1');
  });

  it('getProfileById returns null for missing id', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const profile = await cache.getProfileById('missing');
    assert.equal(profile, null);
  });

  it('getUserFestivalProfile returns profile for user+festival pair', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const profile = await cache.getUserFestivalProfile('u1', 'f1');
    assert.equal(profile.id, 'p1');
  });

  it('getUserFestivalProfile returns null for missing pair', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const profile = await cache.getUserFestivalProfile('u1', 'f999');
    assert.equal(profile, null);
  });

  it('getUserFestivalProfile returns null for null userId', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const profile = await cache.getUserFestivalProfile(null, 'f1');
    assert.equal(profile, null);
  });

  it('getUserFestivalProfile returns null for null festivalId', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const profile = await cache.getUserFestivalProfile('u1', null);
    assert.equal(profile, null);
  });
});

// ─── User cache ──────────────────────────────────────────────────────────────

describe('cache: user cache', () => {
  it('getUserMap returns a Map keyed by userId', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const map = await cache.getUserMap();
    assert.ok(map instanceof Map);
    assert.equal(map.size, 2);
    assert.equal(map.get('u1').username, 'Alice');
  });

  it('getUserById returns a user by ID', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const user = await cache.getUserById('u2');
    assert.equal(user.username, 'Bob');
  });

  it('getUserById returns null for unknown ID', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const user = await cache.getUserById('unknown');
    assert.equal(user, null);
  });

  it('invalidateUserCache causes next getUserMap to re-fetch', async () => {
    let fetchCount = 0;
    const stores = makeStores();
    const origReadAll = stores.users.readAll;
    stores.users.readAll = async () => { fetchCount++; return origReadAll(); };
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });
    await cache.getUserMap();
    assert.equal(fetchCount, 1);
    cache.invalidateUserCache();
    await cache.getUserMap();
    assert.equal(fetchCount, 2);
  });
});

describe('cache: getUserById per-id cache', () => {
  function countingStores(data: any = {}) {
    const stores = makeStores(data);
    const calls = { readAll: 0, getById: 0 };
    const { readAll, getById } = stores.users;
    stores.users.readAll = async () => { calls.readAll++; return readAll(); };
    stores.users.getById = async (id: string) => { calls.getById++; return getById(id); };
    return { stores, calls };
  }

  it('reads one row by primary key after invalidation, then serves it from cache', async () => {
    const { stores, calls } = countingStores();
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });
    cache.invalidateUserCache();
    const first = await cache.getUserById('u1');
    assert.equal(first.username, 'Alice');
    assert.equal(calls.readAll, 0);
    assert.equal(calls.getById, 1);
    await cache.getUserById('u1');
    assert.equal(calls.readAll, 0);
    assert.equal(calls.getById, 1);
  });

  it('reads the new row after invalidateUserCache', async () => {
    const users = [{ id: 'u1', username: 'Alice' }];
    const { stores, calls } = countingStores({ users });
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });
    await cache.getUserById('u1');
    users[0] = { id: 'u1', username: 'Alicia' };
    cache.invalidateUserCache();
    assert.equal((await cache.getUserById('u1')).username, 'Alicia');
    assert.equal(calls.getById, 2);
  });

  it('returns null for a soft-deleted id and does not cache null', async () => {
    const users = [{ id: 'gone', username: 'Gone', deletedAt: '2026-01-01' }];
    const { stores, calls } = countingStores({ users });
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });
    assert.equal(await cache.getUserById('gone'), null);
    assert.equal(await cache.getUserById('gone'), null);
    assert.equal(calls.getById, 2);
  });

  it('finds a new account at once after a miss', async () => {
    const users: any[] = [];
    const { stores } = countingStores({ users });
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });
    assert.equal(await cache.getUserById('new'), null);
    users.push({ id: 'new', username: 'Newbie' });
    assert.equal((await cache.getUserById('new')).username, 'Newbie');
  });

  it('never holds more than 5000 entries', async () => {
    const stores = makeStores();
    let getByIdCalls = 0;
    stores.users.getById = async (id: string) => { getByIdCalls++; return { id, username: id }; };
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });
    for (let i = 0; i < 5001; i++) await cache.getUserById(`id-${i}`);
    // id-5000 cleared the full map, so id-0 is a miss again; id-5000 is still cached.
    await cache.getUserById('id-5000');
    assert.equal(getByIdCalls, 5001);
    await cache.getUserById('id-0');
    assert.equal(getByIdCalls, 5002);
  });
});

// ─── Festival cache ──────────────────────────────────────────────────────────

describe('cache: festival cache', () => {
  it('getFestivalMap returns a Map keyed by festivalId', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const map = await cache.getFestivalMap();
    assert.ok(map instanceof Map);
    assert.equal(map.size, 2);
    assert.equal(map.get('f1').name, 'Bonnaroo');
  });

  it('getFestivalById returns a festival by ID', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const festival = await cache.getFestivalById('f2');
    assert.equal(festival.name, 'Coachella');
  });

  it('getFestivalById returns null for unknown ID', async () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    const festival = await cache.getFestivalById('unknown');
    assert.equal(festival, null);
  });

  it('invalidateFestivalCache causes next getFestivalMap to re-fetch', async () => {
    let fetchCount = 0;
    const stores = makeStores();
    const origReadAll = stores.festivals.readAll;
    stores.festivals.readAll = async () => { fetchCount++; return origReadAll(); };
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });
    await cache.getFestivalMap();
    assert.equal(fetchCount, 1);
    cache.invalidateFestivalCache();
    await cache.getFestivalMap();
    assert.equal(fetchCount, 2);
  });
});

// ─── Festival cache: single flight and stale-while-revalidate ───────────────

describe('cache: festival map rebuilds', () => {
  const TTL_MS = 60_000;
  afterEach(() => mock.timers.reset());

  // A store whose reads wait for release(), so a test can hold a rebuild in flight.
  function makeGatedStores() {
    let rows = [{ id: 'f1', name: 'v1' }];
    let reads = 0;
    let gate: Promise<void> | null = null;
    let release = () => {};
    let failNext = false;
    const stores: any = {
      ...makeStores(),
      festivals: {
        readAll: async () => {
          reads += 1;
          const snapshot = rows.map((row) => ({ ...row }));
          if (failNext) {
            failNext = false;
            throw new Error('db down');
          }
          if (gate) await gate;
          return snapshot;
        },
      },
    };
    return {
      stores,
      get reads() { return reads; },
      setRows(next: any[]) { rows = next; },
      hold() { gate = new Promise<void>((resolve) => { release = resolve; }); },
      release() { gate = null; release(); },
      failNext() { failNext = true; },
    };
  }

  it('shares one rebuild between concurrent cold callers', async () => {
    const src = makeGatedStores();
    const cache = createCacheHelpers({ stores: src.stores, redis: null, log: noopLog });
    src.hold();
    const calls = Array.from({ length: 20 }, () => cache.getFestivalMap());
    src.release();
    const maps = await Promise.all(calls);
    assert.equal(src.reads, 1);
    assert.ok(maps.every((map) => map === maps[0]));
  });

  it('serves the old map at once past the TTL and refreshes once in the background', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const src = makeGatedStores();
    const cache = createCacheHelpers({ stores: src.stores, redis: null, log: noopLog });
    const first = await cache.getFestivalMap();
    mock.timers.tick(TTL_MS + 1);
    src.setRows([{ id: 'f1', name: 'v2' }]);
    src.hold();
    const stale = await Promise.all(Array.from({ length: 20 }, () => cache.getFestivalMap()));
    assert.ok(stale.every((map) => map === first), 'no caller waited for the rebuild');
    assert.equal(src.reads, 2, 'one rebuild, not 20');
    src.release();
    await new Promise((resolve) => setImmediate(resolve));
    const fresh = await cache.getFestivalMap();
    assert.equal(fresh.get('f1').name, 'v2');
    assert.equal(src.reads, 2);
    assert.equal(await cache.getFestivalMap(), fresh, 'the refreshed map is cached for a full TTL');
  });

  it('keeps the same Map object when a refresh finds the data unchanged', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const src = makeGatedStores();
    const cache = createCacheHelpers({ stores: src.stores, redis: null, log: noopLog });
    const first = await cache.getFestivalMap();
    mock.timers.tick(TTL_MS + 1);
    assert.equal(await cache.getFestivalMap(), first);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(src.reads, 2);
    assert.equal(await cache.getFestivalMap(), first, 'identity kept, so the festival list cache stays valid');
    mock.timers.tick(TTL_MS - 1);
    await cache.getFestivalMap();
    assert.equal(src.reads, 2, 'the refresh restarted the TTL');
  });

  it('serialises only the new build on a refresh after the first compare', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const src = makeGatedStores();
    let serialised = 0;
    src.setRows([{ id: 'f1', name: 'v1', toJSON() { serialised += 1; return { id: this.id, name: this.name }; } }]);
    const cache = createCacheHelpers({ stores: src.stores, redis: null, log: noopLog });
    const first = await cache.getFestivalMap();
    const refresh = async () => {
      mock.timers.tick(TTL_MS + 1);
      await cache.getFestivalMap();
      await new Promise((resolve) => setImmediate(resolve));
      return cache.getFestivalMap();
    };
    assert.equal(await refresh(), first);
    assert.equal(serialised, 2, 'the first compare has no kept string');
    assert.equal(await refresh(), first);
    assert.equal(await refresh(), first);
    assert.equal(serialised, 4);
  });

  for (const via of ['a local write', 'a peer worker']) {
    it(`compares with the map built after an invalidation by ${via}, not the one before it`, async () => {
      mock.timers.enable({ apis: ['Date'], now: 0 });
      let onMessage: ((channel: string, message: string) => void) | undefined;
      const redis = {
        duplicate: () => ({ on: (_event: string, handler: any) => { onMessage = handler; }, subscribe() {} }),
        publish: async () => 1,
      };
      const src = makeGatedStores();
      const cache = createCacheHelpers({ stores: src.stores, redis, log: noopLog });
      const refresh = async () => {
        mock.timers.tick(TTL_MS + 1);
        await cache.getFestivalMap();
        await new Promise((resolve) => setImmediate(resolve));
        return cache.getFestivalMap();
      };
      await cache.getFestivalMap();
      await refresh();
      src.setRows([{ id: 'f1', name: 'v2' }]);
      if (via === 'a local write') cache.invalidateFestivalCache();
      else onMessage?.('cache:invalidate:festivals', '1');
      const second = await cache.getFestivalMap();
      assert.equal(await refresh(), second, 'unchanged data keeps the new map');
      src.setRows([{ id: 'f1', name: 'v1' }]);
      assert.equal((await refresh()).get('f1').name, 'v1', 'a return to the old data is seen as a change');
      src.setRows([{ id: 'f1', name: 'v3' }]);
      assert.equal((await refresh()).get('f1').name, 'v3');
    });
  }

  it('rebuilds in line when the map is older than the stale grace', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const src = makeGatedStores();
    const cache = createCacheHelpers({ stores: src.stores, redis: null, log: noopLog });
    await cache.getFestivalMap();
    mock.timers.tick(TTL_MS * 2 + 1);
    src.setRows([{ id: 'f1', name: 'v2' }]);
    assert.equal((await cache.getFestivalMap()).get('f1').name, 'v2');
    assert.equal(src.reads, 2);
  });

  it('never serves the old map after an invalidation, even past the TTL', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const src = makeGatedStores();
    const cache = createCacheHelpers({ stores: src.stores, redis: null, log: noopLog });
    await cache.getFestivalMap();
    mock.timers.tick(TTL_MS + 1);
    src.setRows([{ id: 'f1', name: 'published' }]);
    cache.invalidateFestivalCache();
    assert.equal((await cache.getFestivalMap()).get('f1').name, 'published');
  });

  it('does not share a rebuild that started before an invalidation with a caller after it', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const src = makeGatedStores();
    const cache = createCacheHelpers({ stores: src.stores, redis: null, log: noopLog });
    await cache.getFestivalMap();
    mock.timers.tick(TTL_MS + 1);
    src.hold();
    await cache.getFestivalMap();
    assert.equal(src.reads, 2, 'background refresh started');
    src.setRows([{ id: 'f1', name: 'archived' }]);
    cache.invalidateFestivalCache();
    const after = cache.getFestivalMap();
    assert.equal(src.reads, 3, 'the caller after the write starts its own rebuild');
    src.release();
    assert.equal((await after).get('f1').name, 'archived');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await cache.getFestivalMap()).get('f1').name, 'archived', 'the raced refresh did not pin old data');
    assert.equal(src.reads, 3);
  });

  it('drops the cache when a peer worker invalidates festivals', async () => {
    const published: string[] = [];
    let onMessage: ((channel: string, message: string) => void) | undefined;
    const redis = {
      duplicate: () => ({ on: (_event: string, handler: any) => { onMessage = handler; }, subscribe() {} }),
      publish: async (channel: string) => { published.push(channel); return 1; },
    };
    const src = makeGatedStores();
    const cache = createCacheHelpers({ stores: src.stores, redis, log: noopLog });
    await cache.getFestivalMap();
    src.setRows([{ id: 'f1', name: 'edited lineup' }]);
    onMessage?.('cache:invalidate:festivals', '1');
    assert.equal((await cache.getFestivalMap()).get('f1').name, 'edited lineup');
    cache.invalidateFestivalCache();
    assert.deepEqual(published, ['cache:invalidate:festivals']);
  });

  it('keeps serving the old map when the background refresh fails, and retries on the next read', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    const src = makeGatedStores();
    const warnings: string[] = [];
    const cache = createCacheHelpers({ stores: src.stores, redis: null, log: { ...noopLog, warn: (msg: string) => warnings.push(msg) } });
    const first = await cache.getFestivalMap();
    mock.timers.tick(TTL_MS + 1);
    src.failNext();
    assert.equal(await cache.getFestivalMap(), first);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(warnings, ['festival cache refresh failed']);
    src.setRows([{ id: 'f1', name: 'v2' }]);
    assert.equal(await cache.getFestivalMap(), first);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await cache.getFestivalMap()).get('f1').name, 'v2');
  });
});

// ─── cacheBus ────────────────────────────────────────────────────────────────

describe('cache: cacheBus', () => {
  it('cacheBus is null when redis is null', () => {
    const cache = createCacheHelpers({ stores: makeStores(), redis: null, log: noopLog });
    assert.equal(cache.cacheBus, null);
  });
});

// ─── getUserFestivalProfile fallback path (no readByUserAndFestival) ────────

describe('cache: getUserFestivalProfile fallback', () => {
  it('falls back to scanning all profiles when store lacks readByUserAndFestival', async () => {
    const stores = makeStores();
    delete (stores.profiles as any).readByUserAndFestival;
    delete (stores.profiles as any).getById;
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });
    const profile = await cache.getUserFestivalProfile('u1', 'f1');
    assert.equal(profile.id, 'p1');
  });
});

// ─── Rebuild that races an invalidation ──────────────────────────────────────

describe('cache: festival rebuild that races an invalidation', () => {
  it('is returned to its caller but not kept, so the next read sees the new data', async () => {
    let rows = [{ id: 'f1', name: 'Old name' }];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    const stores: any = {
      ...makeStores(),
      festivals: {
        readAll: async () => {
          reads += 1;
          const snapshot = [...rows];
          // The first read started before an artist edit committed and returns the old rows late.
          if (reads === 1) await gate;
          return snapshot;
        },
      },
    };
    const cache = createCacheHelpers({ stores, redis: null, log: noopLog });

    const slow = cache.getFestivalById('f1');
    rows = [{ id: 'f1', name: 'New name' }];
    cache.invalidateFestivalCache();
    release();
    assert.equal((await slow)?.name, 'Old name');

    assert.equal((await cache.getFestivalById('f1'))?.name, 'New name');
    assert.equal(reads, 2, 'the raced result was not cached');
  });
});

describe('cache: role cache bus', () => {
  function makeBusRedis() {
    const published: string[] = [];
    let onMessage: ((channel: string, message: string) => void) | undefined;
    const sub = {
      on(event: string, handler: any) {
        if (event === 'message') onMessage = handler;
      },
      subscribe() {},
    };
    const redis = {
      duplicate: () => sub,
      publish: async (channel: string) => {
        published.push(channel);
        return 1;
      },
    };
    return { redis, published, emit: (channel: string) => onMessage?.(channel, '1') };
  }

  it('publishes a user invalidation when a role changes', async () => {
    const { redis, published } = makeBusRedis();
    const roles = createRolesStore({ query: async () => ({ rows: [] }) } as any, { nodeEnv: 'production' });
    createCacheHelpers({ stores: { ...makeStores(), roles }, redis, log: noopLog });
    await roles.grantRole('u1', 'admin');
    assert.deepEqual(published, ['cache:invalidate:users']);
  });

  it('clears the role cache when a peer worker invalidates users', async () => {
    const { redis, emit } = makeBusRedis();
    let rows = [{ name: 'admin' }];
    const pool = { query: async () => ({ rows }) } as any;
    const roles = createRolesStore(pool, { nodeEnv: 'production' });
    createCacheHelpers({ stores: { ...makeStores(), roles }, redis, log: noopLog });
    assert.deepEqual(await roles.getUserRoles('u1'), ['admin']);
    rows = [];
    assert.deepEqual(await roles.getUserRoles('u1'), ['admin'], 'served from cache');
    emit('cache:invalidate:users');
    assert.deepEqual(await roles.getUserRoles('u1'), []);
  });
});
