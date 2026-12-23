import Redis from 'ioredis';
import { loadConfig } from './config.js';

// Config centralized — all values flow through lib/config.js DEFAULTS
let _loaded: ReturnType<typeof loadConfig> | undefined;
const cfg = () => (_loaded ??= loadConfig());

// ─── Connection tuning ───────────────────────────────────────────────────────

/**
 * Hard ceiling on how long any single Redis command may stay unsettled.
 * Healthy p99 for this deployment is single-digit milliseconds, so 1.5s is
 * ~200x headroom while still covering several reconnect attempts.
 */
const COMMAND_TIMEOUT_MS = 1500;

/**
 * Reconnect backoff: linear ramp capped at 5s that NEVER gives up.
 * The previous strategy returned null after 10 attempts, which puts the client
 * in the terminal "end" state — a 15-second Redis restart would then disable
 * rate limiting, presence and the Socket.IO adapter until the worker itself was
 * restarted. A backend worker outlives any Redis restart, so it must keep
 * trying. Always non-negative, always <= 5000, never null.
 */
function redisRetryDelay(times: number): number {
  return Math.min(Math.max(1, times) * 200, 5000);
}

/**
 * Reconnect — but never resend — when the server answers READONLY, i.e. this
 * connection now points at a replica after a failover.
 * Returning 2 (reconnect AND resend) is unsafe here: our Redis traffic is
 * INCR/HSET, not idempotent reads, so a resent rate-limit INCR double-counts.
 */
function shouldReconnectOnError(err: Error): boolean {
  return /READONLY/i.test(err?.message ?? '');
}

/**
 * Connection-level failures expected during a Redis restart or failover.
 * retryStrategy is already handling these, so they are warn-worthy, not
 * error-worthy — logging every reconnect attempt at error level buries the
 * real bugs (this is what produced the repeated prod noise).
 */
const TRANSIENT_REDIS_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

function isTransientRedisError(err: any): boolean {
  if (!err) return false;
  if (err.code && TRANSIENT_REDIS_ERROR_CODES.has(err.code)) return true;
  return /Connection is closed|Command timed out|READONLY/i.test(err.message ?? '');
}

/**
 * Create a Redis client (or null if disabled).
 * SECURITY: every Redis-backed subsystem must still fail OPEN when this client
 * cannot reach the server — see createRedisRateLimiter, redisRateCheck and
 * createRedisCircuitBreaker. The options below are chosen so those catch blocks
 * are reachable in bounded time rather than being bypassed by a hung promise.
 */
function createRedisClient(opts: any = {}): Redis | null {
  const enabled = opts.enabled !== undefined ? opts.enabled : cfg().REDIS_ENABLED;
  if (!enabled) return null;

  const log = opts.log || { info() {}, warn() {}, error() {} };
  const client = new Redis(cfg().REDIS_URL, {
    // WHY THESE OPTIONS — single-worker backend where Redis backs rate
    // limiting, sessions, the Socket.IO adapter, presence and the
    // live-location cache:
    //
    // maxRetriesPerRequest: null — the ioredis default of 3 makes ioredis flush
    //   the entire command queue with MaxRetriesPerRequestError from its own
    //   `close` handler on every 4th reconnect attempt. Those rejections land
    //   on callers that do not all have a catch (presence writes, adapter
    //   publishes) and surfaced in production as unhandled rejections. null
    //   hands reconnect ownership to retryStrategy; commandTimeout below is
    //   what guarantees a command still settles.
    // enableOfflineQueue: FALSE — deliberately off, and it must stay off while
    //   maxRetriesPerRequest is null. Buffering looks attractive (a short blip
    //   becomes invisible) but the two options interact badly:
    //     * commandTimeout rejects the CALLER after 1.5s, but ioredis never
    //       splices the timed-out command out of offlineQueue
    //       (Command.js only calls this.reject()).
    //     * the periodic flushQueue(MaxRetriesPerRequestError) that used to
    //       drain that queue is guarded by
    //       `typeof maxRetriesPerRequest === "number"`, so null disables it.
    //   Together those make the queue grow unbounded for the length of an
    //   outage and then REPLAY the whole backlog on reconnect — stale rate-limit
    //   INCRs and stale presence writes applied minutes late. Failing fast is
    //   strictly better here because every consumer already fails open:
    //   lib/redis.ts:171-173/:349-351/:388-389 return { limited:false,
    //   fallback:true } and lib/presence.ts:15/32/42 all catch. A dropped
    //   presence tick self-heals on the next one; a replayed one lies.
    // commandTimeout — still the backstop for the connected-but-wedged case, so
    //   a command always settles and the fail-open catches engage.
    // retryStrategy / reconnectOnError — see the functions above.
    maxRetriesPerRequest: null,
    enableOfflineQueue: false,
    commandTimeout: COMMAND_TIMEOUT_MS,
    retryStrategy: redisRetryDelay,
    reconnectOnError: shouldReconnectOnError,
    lazyConnect: false,
    enableReadyCheck: true,
    keyPrefix: opts.keyPrefix ?? cfg().REDIS_PREFIX,
  });

  client.on('connect', () => log.info('redis connected', { url: cfg().REDIS_URL.replace(/\/\/.*@/, '//***@') }));
  client.on('error', (err: any) => {
    // Expected reconnect churn is a warn; anything else is a real error.
    const level = isTransientRedisError(err) ? 'warn' : 'error';
    log[level]('redis error', { error: err.message, code: err.code });
  });
  client.on('close', () => log.warn('redis connection closed'));

  return client;
}

/**
 * Create a duplicate Redis client for Socket.IO adapter (needs two connections).
 */
/**
 * Connection options for every pub/sub duplicate (Socket.IO adapter, cache bus).
 *
 * Single source of truth ON PURPOSE: this policy was previously spelled out at
 * each duplicate() call site, one of them drifted, and the result was a silent
 * boot failure. Add new pub/sub connections by spreading this, never by hand.
 *
 * maxRetriesPerRequest: null — a pub/sub client must never throw
 *   MaxRetriesPerRequestError; inside the adapter that becomes an unhandled
 *   rejection and crash-loops the worker.
 *
 * enableOfflineQueue: TRUE — deliberately the OPPOSITE of the parent client,
 *   which keeps it off so an outage fails fast rather than replaying a stale
 *   backlog. Pub/sub has the inverse requirement: @socket.io/redis-adapter calls
 *   psubscribe inside its CONSTRUCTOR, synchronously, while the duplicate is
 *   still opening, and the cache bus subscribes at boot the same way. With the
 *   queue off those throw
 *     "Stream isn't writeable and enableOfflineQueue options is false"
 *   — fatal for the adapter (unhandled rejection at boot; this took production
 *   down for ~90s on 2026-08-19) and silent for the cache bus (logged, never
 *   subscribed). Buffering is safe here because these connections carry
 *   SUBSCRIBE control commands, not data writes: a replay re-establishes
 *   subscriptions rather than applying stale state, so there is no equivalent of
 *   a stale rate-limit INCR.
 *
 * NOTE FOR TESTS: no local suite catches regressions here — the harness builds
 * the app without attaching the adapter to a real connecting client. Verify
 * changes against a real boot (staging), not the test suite.
 */
const PUBSUB_CLIENT_OPTIONS = {
  maxRetriesPerRequest: null,
  enableOfflineQueue: true,
  // commandTimeout MUST be cleared here, and this is not optional.
  // ioredis's duplicate() MERGES rather than replaces —
  //   duplicate(override) { return new Redis({ ...this.options, ...override }); }
  // so without this the dup inherits the parent's COMMAND_TIMEOUT_MS (1500).
  // ioredis arms that timer BEFORE it checks writability (Redis.js:352 vs :375),
  // so a psubscribe buffered by enableOfflineQueue sits in the offline queue with
  // a live 1500ms fuse and then rejects with "Command timed out" — unhandled,
  // which this app turns into a shutdown. Enabling the offline queue without
  // clearing the timeout merely moves the boot crash from 0ms to 1500ms; a Redis
  // restart takes longer than that, which is exactly the outage scenario.
  //
  // Use undefined, NEVER 0: Command.setTimeout(ms) calls setTimeout(fn, ms), and
  // 0 still satisfies the `typeof === "number"` gate, so it would fire on the very
  // next tick — strictly worse. undefined fails the gate and arms no timer.
  //
  // A SUBSCRIBE control command has no request-path deadline to honour anyway.
  commandTimeout: undefined,
} as const;

/**
 * Duplicate a client for pub/sub use.
 *
 * `onError` exists for the adapter's PUBLISH connection. The default swallow
 * below is defensible for a subscriber that shadows the parent (the parent's own
 * handler already logs the same connectivity failure), but the publish
 * connection carries every outbound broadcast, so losing its errors silently is
 * not acceptable — pass a logger for that one.
 */
function duplicateClient(client: Redis, onError?: (err: any) => void): Redis {
  // Options intentionally differ from the parent client — see
  // PUBSUB_CLIENT_OPTIONS above for the full reasoning.
  const dup = client.duplicate({ ...PUBSUB_CLIENT_OPTIONS });
  // A listener is REQUIRED either way — an ioredis client with no `error`
  // listener throws on emit. Without onError it is swallowed on purpose: a
  // subscriber targets the same server as the parent, whose own handler already
  // logs every connectivity failure, so logging here just duplicates it.
  dup.on('error', onError ?? (() => {}));
  return dup;
}

// ─── Rate Limiter (Redis-backed) ──────────────────────────────────────────────

/**
 * Create a Redis-backed rate limiter that shares state across processes.
 * SECURITY: Graceful fallback to no rate limiting (returns "not limited") when Redis is unavailable.
 * Callers must implement in-memory rate limiting as secondary defense.
 * Falls back to the provided in-memory Map when Redis is unavailable.
 */
function createRedisRateLimiter(redis: Redis | null, { windowMs, maxRequests, prefix = 'rl' }: any) {
  if (!redis) return null;

  return {
    /**
     * Check if a key is rate-limited.
     */
    async check(key: string) {
      const redisKey = `${prefix}:${key}`;
      try {
        const pipeline = redis.pipeline();
        pipeline.incr(redisKey);
        pipeline.pttl(redisKey);
        const results = await pipeline.exec();
        const count = results![0]![1] as number;
        let ttl = results![1]![1] as number;

        // First request — set expiry
        if (count === 1 || ttl < 0) {
          await redis.pexpire(redisKey, windowMs);
          ttl = windowMs;
        }

        const remaining = Math.max(0, maxRequests - count);
        return {
          limited: count > maxRequests,
          remaining,
          resetMs: ttl > 0 ? ttl : windowMs,
        };
      } catch {
        // Redis down — return not limited (fail open, fall through to in-memory or global rate limit)
        return { limited: false, remaining: maxRequests, resetMs: windowMs, fallback: true };
      }
    },
  };
}

// ─── Presence Store (Redis-backed) ────────────────────────────────────────────

function createRedisPresenceStore(redis: Redis | null) {
  if (!redis) return null;

  const PRESENCE_TTL = 120; // seconds — auto-expire if not refreshed

  return {
    async setOnline(festivalId: any, userId: any, username: any, socketId: any) {
      const key = `presence:${festivalId}`;
      const value = JSON.stringify({ userId, username, socketId, ts: Date.now() });
      await redis.hset(key, socketId, value);
      await redis.expire(key, PRESENCE_TTL);
    },

    async setOffline(festivalId: any, socketId: any) {
      const key = `presence:${festivalId}`;
      await redis.hdel(key, socketId);
    },

    async getOnline(festivalId: any) {
      const key = `presence:${festivalId}`;
      const entries = await redis.hgetall(key);
      const users = new Map();
      const cutoff = Date.now() - PRESENCE_TTL * 1000;
      for (const [, val] of Object.entries(entries)) {
        try {
          const { userId, username, socketId, ts } = JSON.parse(val);
          // Entries a live worker stopped heartbeating (crashed worker) age out individually.
          if (typeof ts === 'number' && ts < cutoff) continue;
          if (!users.has(userId)) {
            users.set(userId, { userId, username, socketId });
          }
        } catch {
          /* skip corrupt entries */
        }
      }
      return [...users.values()];
    },

    async removeBySocketId(socketId: any, festivalIds: any[]) {
      const pipeline = redis.pipeline();
      for (const fid of festivalIds) {
        pipeline.hdel(`presence:${fid}`, socketId);
      }
      await pipeline.exec();
    },

    async refresh(festivalId: any) {
      await redis.expire(`presence:${festivalId}`, PRESENCE_TTL);
    },

    // Re-stamp this worker's own live sockets so they outlive the TTL while still connected.
    async heartbeat(festivalId: any, sockets: { socketId: any; userId: any; username: any }[]) {
      if (sockets.length === 0) return;
      const key = `presence:${festivalId}`;
      const pipeline = redis.pipeline();
      for (const { socketId, userId, username } of sockets) {
        pipeline.hset(key, socketId, JSON.stringify({ userId, username, socketId, ts: Date.now() }));
      }
      pipeline.expire(key, PRESENCE_TTL);
      await pipeline.exec();
    },
  };
}

// ─── Cache Invalidation (Redis Pub/Sub) ─────────────────────────────────────

/**
 * Pub/sub ignores the Redis db index, so environments sharing one server need
 * distinct channel names. Db 0 (production) keeps the legacy name; others get a `-db<N>` suffix.
 */
function pubsubName(base: string, db?: number): string {
  return db ? `${base}-db${db}` : base;
}

/**
 * Create a Redis-backed cache invalidation bus for cross-worker cache sync.
 * When a worker mutates users or festivals, it publishes an invalidation event.
 * All workers (including the publisher) subscribe and bump their local version.
 */
function createCacheInvalidationBus(redis: Redis | null, { log, onInvalidateUsers, onInvalidateFestivals }: any) {
  if (!redis) return null;

  const db = redis.options?.db;
  const CHANNEL_USERS = pubsubName('cache:invalidate:users', db);
  const CHANNEL_FESTIVALS = pubsubName('cache:invalidate:festivals', db);

  // Need a dedicated subscriber connection (ioredis in subscribe mode can't do commands).
  // PUBSUB_CLIENT_OPTIONS — same policy as every other pub/sub duplicate; see the
  // constant for why the offline queue must be ON here even though the parent
  // client has it OFF. This call site previously spelled the options out by hand,
  // missed enableOfflineQueue, and so logged "cache-bus subscribe failed" on every
  // boot — the bus silently never subscribed.
  const sub = redis.duplicate({ ...PUBSUB_CLIENT_OPTIONS });
  sub.on('error', (err: any) => {
    // Same rule as the primary client: reconnect churn is warn, not error.
    const level = isTransientRedisError(err) ? 'warn' : 'error';
    log[level]('cache-bus subscriber error', { error: err.message, code: err.code });
  });

  sub.subscribe(CHANNEL_USERS, CHANNEL_FESTIVALS, (err: any) => {
    if (err) {
      log.error('cache-bus subscribe failed', { error: err.message });
    } else {
      log.info('cache-bus subscribed', { channels: [CHANNEL_USERS, CHANNEL_FESTIVALS] });
    }
  });

  sub.on('message', (channel: string, _message: string) => {
    if (channel === CHANNEL_USERS && typeof onInvalidateUsers === 'function') {
      onInvalidateUsers();
    } else if (channel === CHANNEL_FESTIVALS && typeof onInvalidateFestivals === 'function') {
      onInvalidateFestivals();
    }
  });

  return {
    publishUserInvalidation() {
      redis
        .publish(CHANNEL_USERS, String(Date.now()))
        .catch((err) => log.warn('cache-bus invalidation publish failed', { error: err.message }));
    },
    publishFestivalInvalidation() {
      redis
        .publish(CHANNEL_FESTIVALS, String(Date.now()))
        .catch((err) => log.warn('cache-bus invalidation publish failed', { error: err.message }));
    },
    async close() {
      try {
        await sub.unsubscribe();
      } catch {
        /* ignore */
      }
      try {
        sub.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}

// ─── Circuit Breaker ─────────────────────────────────────────────────────────

/**
 * Wraps a Redis client with a circuit breaker that fails open after consecutive errors.
 * When the circuit is open, all operations silently return null/defaults instead of
 * hitting Redis, preventing cascade failures when Redis is down.
 */
function createRedisCircuitBreaker(redis: Redis | null, { maxFailures = 3, resetTimeMs = 30000, log }: any = {}) {
  if (!redis) return null;

  let failures = 0;
  let circuitOpen = false;
  let lastFailure = 0;

  function recordSuccess() {
    if (failures > 0) {
      failures = 0;
      if (circuitOpen) {
        circuitOpen = false;
        log?.info('redis circuit breaker closed — connection restored');
      }
    }
  }

  function recordFailure(_err: any) {
    failures++;
    lastFailure = Date.now();
    if (!circuitOpen && failures >= maxFailures) {
      circuitOpen = true;
      log?.warn('redis circuit breaker OPEN — failing open after consecutive errors', { failures, resetTimeMs });
    }
  }

  function isOpen() {
    if (!circuitOpen) return false;
    // Auto-reset after resetTimeMs to allow a probe
    if (Date.now() - lastFailure >= resetTimeMs) {
      circuitOpen = false;
      failures = 0;
      log?.info('redis circuit breaker half-open — allowing probe');
      return false;
    }
    return true;
  }

  /**
   * Execute a Redis operation with circuit breaker protection.
   */
  async function exec(fn: () => Promise<any>, fallback: any = null) {
    if (isOpen()) return fallback;
    try {
      const result = await fn();
      recordSuccess();
      return result;
    } catch (err) {
      recordFailure(err);
      return fallback;
    }
  }

  return {
    exec,
    isOpen,
    getState: () => ({ failures, circuitOpen, lastFailure }),
  };
}

// ─── Generic Rate Check (Redis-backed, per-call max) ─────────────────────────

/**
 * Atomic rate limit check using Redis INCR + PEXPIRE.
 * Unlike createRedisRateLimiter (fixed max), this accepts max per-call —
 * needed for scoped route limits where each scope has a different cap.
 */
async function redisRateCheck(redis: Redis | null, key: string, max: number, windowMs: number) {
  if (!redis) return { limited: false, count: 0, remaining: max, resetMs: windowMs, fallback: true };
  try {
    const pipeline = redis.pipeline();
    pipeline.incr(key);
    pipeline.pttl(key);
    const results = await pipeline.exec();
    // A disconnected ioredis does NOT throw here: pipeline.exec() RESOLVES with
    // a per-command error tuple, e.g. [[Error("Stream isn't writeable and
    // enableOfflineQueue options is false"), null], ...]. Reading [1] then gives
    // undefined, and `undefined > max` is false — so every caller was told "not
    // limited" with no fallback flag, and each Redis-backed limiter failed fully
    // OPEN for the whole outage. Treat any command error, or a non-numeric
    // count, as no answer so callers use their in-memory path, which still
    // enforces (divided by CLUSTER_SIZE).
    const incrErr = results?.[0]?.[0];
    const ttlErr = results?.[1]?.[0];
    const rawCount = results?.[0]?.[1];
    if (!results || incrErr || ttlErr || typeof rawCount !== 'number') {
      return { limited: false, count: 0, remaining: max, resetMs: windowMs, fallback: true };
    }
    const count = rawCount;
    let ttl = results[1]![1] as number;
    if (count === 1 || ttl < 0) {
      await redis.pexpire(key, windowMs);
      ttl = windowMs;
    }
    return {
      limited: count > max,
      count,
      remaining: Math.max(0, max - count),
      resetMs: ttl > 0 ? ttl : windowMs,
    };
  } catch {
    return { limited: false, count: 0, remaining: max, resetMs: windowMs, fallback: true };
  }
}

export {
  createRedisClient,
  duplicateClient,
  createRedisRateLimiter,
  createRedisPresenceStore,
  createCacheInvalidationBus,
  pubsubName,
  createRedisCircuitBreaker,
  redisRateCheck,
  // Exported for tests — pure connection-tuning helpers, no Redis required.
  redisRetryDelay,
  shouldReconnectOnError,
  isTransientRedisError,
  COMMAND_TIMEOUT_MS,
};
