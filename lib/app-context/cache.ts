/**
 * Cache management — user/festival in-memory caches + invalidation bus.
 *
 * Extracted from `lib/app-context/index.js`. These functions close over
 * the version counters (`_userDataVersion`, `_festivalDataVersion`) and
 * the data-access stores. The cache invalidation bus (Redis pub/sub) is
 * also wired here because its callbacks mutate the same counters.
 *
 * Data-access helpers (`getFestivals`, `getProfiles`, `getUsers`,
 * `getProfileById`, `getUserFestivalProfile`) are included because they
 * are the building blocks of the cache population logic and the map
 * lookups that consume it.
 *
 * Per-process state inventory (PM2 runs one fork instance; a second instance
 * needs each of these moved to Redis or a lock, see the shortcut: comment at
 * each site): lib/emitter.ts digest timers, lib/lineup.ts in-flight map,
 * lib/notifications/crew-notify.ts buffer, lib/metrics.ts last metrics,
 * lib/presence.ts onlineUsers, lib/spotify.ts token, routes/export.ts
 * cooldowns and worker pool, routes/account.ts export fallback,
 * routes/weather.ts, routes/spotify.ts and routes/pages.ts caches,
 * routes/health-core.ts client metrics, and the caches in this file.
 */

import { createCacheInvalidationBus } from '../redis';

const CACHE_TTL_MS = 60_000;
// How long past the TTL the festival map may still be served while a background rebuild runs.
const FESTIVAL_STALE_GRACE_MS = 60_000;
// MAX_USERS defaults to 2000; clearing at this cap bounds memory.
const MAX_USER_BY_ID_ENTRIES = 5000;

/**
 * Build cache helpers + data-access helpers bound to the supplied deps.
 */
export function createCacheHelpers({ stores, redis, log }: { stores: any; redis: any; log: any }) {
  // ── Version counters ───────────────────────────────────────────────
  // shortcut: version counters and the user and festival caches are per process; the Redis bus below keeps them coherent across instances.
  let _userDataVersion = 0;
  let _festivalDataVersion = 0;

  // ── Cache invalidation bus ─────────────────────────────────────────
  let _festivalMapCache: Map<any, any> | null = null;
  // The cached map as a string, kept from the last compare; null until a refresh compares, and whenever the map
  // is dropped. It describes the map as built, so nothing may mutate a cached record: the next refresh would
  // not see the difference and would keep the mutated map until the next write.
  let _festivalMapJson: string | null = null;

  const cacheBus = redis ? createCacheInvalidationBus(redis, {
    log,
    onInvalidateUsers() {
      _userDataVersion += 1;
      stores.roles?.invalidateAllCaches();
      log.debug('cache-bus: user cache invalidated by peer worker');
    },
    onInvalidateFestivals() {
      _festivalDataVersion += 1;
      _festivalMapCache = null;
      _festivalMapJson = null;
      log.debug('cache-bus: festival cache invalidated by peer worker');
    },
  }) : null;

  if (cacheBus) stores.roles?.setOnRolesChanged(() => cacheBus.publishUserInvalidation());

  // ── Data access helpers ────────────────────────────────────────────
  async function getFestivals() {
    return (await stores.festivals.readAll()) || [];
  }

  async function getProfiles() {
    return (await stores.profiles.readAll()) || [];
  }

  async function getUsers() {
    return (await stores.users.readAll()) || [];
  }

  async function getProfileById(id: any) {
    if (stores.profiles.getById) return stores.profiles.getById(id);
    const profiles = await getProfiles();
    return profiles.find((profile: any) => profile.id === id) || null;
  }

  async function getUserFestivalProfile(userId: any, festivalId: any) {
    if (!userId || !festivalId) return null;
    if (stores.profiles.readByUserAndFestival) {
      const row = await stores.profiles.readByUserAndFestival(userId, festivalId);
      if (!row) return null;
      return stores.profiles.getById(row.id);
    }
    const profiles = await getProfiles();
    return profiles.find((profile: any) => profile.userId === userId && profile.festivalId === festivalId) || null;
  }

  // ── User cache ─────────────────────────────────────────────────────
  let _userMapCache: Map<any, any> | null = null;
  let _userMapCacheVersion = 0;
  let _userMapCacheAt = 0;

  async function getUserMap() {
    if (_userMapCache && (Date.now() - _userMapCacheAt > CACHE_TTL_MS)) {
      _userDataVersion += 1;
    }
    if (_userMapCache && _userMapCacheVersion === _userDataVersion) return _userMapCache;
    const users = await getUsers();
    // eslint-disable-next-line require-atomic-updates -- module-level cache, not shared across requests
    _userMapCache = new Map(users.map((user: any) => [user.id, user]));
    // eslint-disable-next-line require-atomic-updates -- module-level cache, not shared across requests
    _userMapCacheVersion = _userDataVersion;
    // eslint-disable-next-line require-atomic-updates -- module-level cache, not shared across requests
    _userMapCacheAt = Date.now();
    return _userMapCache;
  }

  // Per-id cache: a sign-in bumps the version on every worker, so a full
  // users.readAll() here would rescan the table after each sign-in.
  const _userById = new Map<any, any>();
  let _userByIdVersion = 0;
  let _userByIdAt = 0;

  async function getUserById(userId: any) {
    if (Date.now() - _userByIdAt > CACHE_TTL_MS || _userByIdVersion !== _userDataVersion) {
      _userById.clear();
      _userByIdVersion = _userDataVersion;
      _userByIdAt = Date.now();
    }
    const cached = _userById.get(userId);
    if (cached) return cached;
    const version = _userDataVersion;
    const user = await stores.users.getById(userId);
    // Null is not cached, so a new account is found at once. A read that
    // raced an invalidation is dropped, so it cannot pin a stale row.
    if (!user || version !== _userDataVersion) return user || null;
    if (_userById.size >= MAX_USER_BY_ID_ENTRIES) _userById.clear();
    _userById.set(userId, user);
    return user;
  }

  function invalidateUserCache() {
    _userDataVersion += 1;
    if (cacheBus) cacheBus.publishUserInvalidation();
  }

  // ── Festival cache ─────────────────────────────────────────────────
  let _festivalMapCacheVersion = 0;
  let _festivalMapCacheAt = 0;

  // One rebuild at a time per version: callers that arrive during a rebuild share its promise. A rebuild that
  // started before an invalidation is never shared with a caller after it, because the data may predate the write.
  let _festivalRebuild: { version: number; promise: Promise<Map<any, any>> } | null = null;

  const serialiseFestivals = (map: Map<any, any>) => JSON.stringify([...map.values()]);

  async function buildFestivalMap(version: number) {
    const festivals = await getFestivals();
    const built = new Map<any, any>(festivals.map((festival: any) => [festival.id, festival]));
    // A rebuild that raced an invalidation (an artist edit that committed meanwhile) is returned to its
    // callers but not kept, so it cannot pin stale data.
    if (version !== _festivalDataVersion) return built;
    // Unchanged data keeps the old Map object: routes/festival-reads.ts compares the Map by identity and
    // would otherwise rebuild its list on the first request after every refresh.
    let builtJson: string | null = null;
    if (_festivalMapCache && _festivalMapCacheVersion === version) {
      builtJson = serialiseFestivals(built);
      _festivalMapJson ??= serialiseFestivals(_festivalMapCache);
      if (_festivalMapJson === builtJson) {
        _festivalMapCacheAt = Date.now();
        return _festivalMapCache;
      }
    }
    _festivalMapCache = built;
    _festivalMapJson = builtJson;
    _festivalMapCacheVersion = version;
    _festivalMapCacheAt = Date.now();
    return built;
  }

  function rebuildFestivalMap(): Promise<Map<any, any>> {
    const version = _festivalDataVersion;
    if (_festivalRebuild?.version === version) return _festivalRebuild.promise;
    const entry: { version: number; promise: Promise<Map<any, any>> } = {
      version,
      promise: buildFestivalMap(version).finally(() => {
        if (_festivalRebuild === entry) _festivalRebuild = null;
      }),
    };
    _festivalRebuild = entry;
    return entry.promise;
  }

  // Past the TTL the old map is served at once and one background rebuild replaces it, so no request pays the
  // rebuild. An invalidation (a write, a peer worker) clears the map, so the next read rebuilds and never sees
  // stale data. The grace stops a map that nobody read for a long time from being served once more.
  async function getFestivalMap() {
    if (_festivalMapCache && _festivalMapCacheVersion === _festivalDataVersion) {
      const age = Date.now() - _festivalMapCacheAt;
      if (age <= CACHE_TTL_MS) return _festivalMapCache;
      if (age <= CACHE_TTL_MS + FESTIVAL_STALE_GRACE_MS) {
        rebuildFestivalMap().catch((error: any) => {
          log.warn('festival cache refresh failed', { error: error?.message });
        });
        return _festivalMapCache;
      }
    }
    return rebuildFestivalMap();
  }

  async function getFestivalById(id: any) {
    const festivalMap = await getFestivalMap();
    return festivalMap.get(id) || null;
  }

  function invalidateFestivalCache() {
    _festivalDataVersion += 1;
    _festivalMapCache = null;
    _festivalMapJson = null;
    if (cacheBus) cacheBus.publishFestivalInvalidation();
  }

  return {
    cacheBus,
    getUserMap,
    getUserById,
    invalidateUserCache,
    getFestivalMap,
    getFestivalById,
    invalidateFestivalCache,
    getFestivals,
    getProfiles,
    getUsers,
    getProfileById,
    getUserFestivalProfile,
  };
}
