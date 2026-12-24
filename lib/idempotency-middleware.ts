import type { NextFunction, Request, Response } from 'express';
import type { Redis } from 'ioredis';

/**
 * Idempotency-Key middleware: caches the JSON response per
 * `${userId||ip}:${method}:${path}:${key}` and replays it for a repeat of the same key while the copy is kept (see below). The user id comes
 * from `resolveUserId` (the session), because this runs before any route's
 * userAuth sets req.user; the IP comes from `clientIp` (getRequestIp in the
 * mount), never a forgeable req.ip. A 5xx or 429 is never cached, so a retry
 * of a passing server error or rate limit re-executes. A 408 is cached: the
 * timed-out handler may still commit, so a retry must not run it twice.
 *
 * The cache slot is RESERVED synchronously, before next(). That reservation is
 * the whole point: the response body is only known at res.json time — i.e. after
 * the handler's mutation has already run — so without it, a retry arriving while
 * the first request is still in flight sees an empty cache and re-executes the
 * mutation (double-write). A concurrent duplicate now finds the pending
 * reservation, awaits the first request's outcome, and replays its response.
 *
 * With a Redis client, completed responses are also stored there, so a retry
 * that lands after a restart or on another process replays instead of
 * re-executing. A small 2xx POST reply with a random key stays for
 * CREATE_REPLAY_TTL_MS, any other response for `ttl`. Redis errors fall back to the in-process cache. The in-flight
 * reservation stays per-process.
 */

/**
 * A phone can lose the reply to a create and stay without signal for hours, and its queued replay
 * must not create a second row. Refusals keep the short `ttl`, so they never block a later retry.
 */
const CREATE_REPLAY_TTL_MS = 24 * 60 * 60 * 1000;
/** Larger replies keep the short `ttl`, so one account cannot fill Redis with day-long copies. */
const CREATE_REPLAY_MAX_CHARS = 8 * 1024;
/**
 * The two shapes of the clients' randomId(): a UUID, or time-random in base 36 where there is no crypto. Old app
 * versions send a fixed key per resource (`rate-<setId>`), and a day-long copy would swallow a real second write.
 */
const RANDOM_KEY = /^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-z]{8}-[0-9a-z]{1,8})$/i;
/** Routes outside /auth whose reply is a reset, share or calendar link. Matches any case and a trailing slash, as Express does. */
const TOKEN_REPLY_PATH =
  /^\/api\/v1\/(admin\/users\/[^/]+\/reset-link|account\/share-link\/[^/]+|calendar-sync\/[^/]+)\/?$/i;

/** The request and response members the idempotency middleware reads, so it runs on a bare double. */
type IdempotencyRequest = Pick<Request, 'method' | 'headers'> & Partial<Pick<Request, 'ip' | 'baseUrl' | 'path'>>;
type IdempotencyResponse = Pick<Response, 'json' | 'statusCode' | 'on' | 'setHeader' | 'status'>;

/** A finished response, kept for replay. */
interface IdempotencyRecord {
  pending?: false;
  status: number;
  body: unknown;
  ts: number;
}

/** A request still running: duplicates wait on `settled`, which resolves to its record or null. */
interface IdempotencyReservation {
  pending: true;
  ts: number;
  settled: Promise<IdempotencyRecord | null>;
}

function createIdempotencyMiddleware({
  ttl,
  maxEntries,
  resolveUserId,
  clientIp = (req: IdempotencyRequest) => req.ip as string,
  redis = null,
}: {
  ttl: number;
  maxEntries: number;
  redis?: Redis | null;
  resolveUserId?: (req: IdempotencyRequest) => Promise<string | null>;
  clientIp?: (req: IdempotencyRequest) => string;
}) {
  const cache = new Map<string, IdempotencyRecord | IdempotencyReservation>();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of cache) {
      if (now - entry.ts > ttl) cache.delete(key);
    }
  }, 60_000);
  timer.unref();

  function middleware(req: IdempotencyRequest, looseRes: Partial<IdempotencyResponse>, next: NextFunction) {
    const res = looseRes as IdempotencyResponse;
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    // Auth responses carry session and refresh tokens, and a few other replies carry a link that works
    // without signing in; never store them for replay.
    if (`${req.baseUrl ?? ''}${req.path ?? ''}`.toLowerCase().startsWith('/api/v1/auth')) return next();
    if (TOKEN_REPLY_PATH.test(`${req.baseUrl ?? ''}${req.path ?? ''}`)) return next();
    const key = req.headers['idempotency-key'];
    if (!key || typeof key !== 'string' || key.length > 128) return next();
    if (!resolveUserId) return handle(clientIp(req));
    // A resolver failure falls back to the IP; the route's own auth answers 401.
    return Promise.resolve()
      .then(() => resolveUserId(req))
      .catch(() => null)
      .then((userId) => handle(userId || clientIp(req)));

    // Runs synchronously from here on, so check-then-reserve stays atomic.
    function handle(principal: string) {
      const cacheKey = `${principal}:${req.method}:${req.baseUrl ?? ''}${req.path ?? ''}:${key}`;

      const run = () => {
        // Reserve the slot synchronously, before next(): a concurrent duplicate
        // that arrives while this request's handler is still running finds a
        // pending reservation and waits on `settled` instead of re-executing.
        let resolveSettled: (v: IdempotencyRecord | null) => void;
        const settled = new Promise<IdempotencyRecord | null>((r) => {
          resolveSettled = r;
        });
        const reservation: IdempotencyReservation = { pending: true, ts: Date.now(), settled };
        cache.set(cacheKey, reservation);

        let done = false;
        const release = (value: IdempotencyRecord | null) => {
          if (done) return;
          done = true;
          resolveSettled(value);
        };

        let replaying = false;
        const originalJson = res.json.bind(res);
        res.json = (body: unknown) => {
          if (res.statusCode >= 500 || res.statusCode === 429) {
            if (cache.get(cacheKey) === reservation) cache.delete(cacheKey);
            release(null);
            return originalJson(body);
          }
          if (cache.size >= maxEntries) {
            const oldestKey = cache.keys().next().value;
            if (oldestKey) cache.delete(oldestKey);
          }
          const record: IdempotencyRecord = { status: res.statusCode, body, ts: Date.now() };
          cache.set(cacheKey, record);
          // A replay must not renew the stored lifetime, or a repeated key would never expire.
          if (!replaying) {
            const created = req.method === 'POST' && record.status >= 200 && record.status < 300;
            const value = JSON.stringify(record);
            const keepLong = created && RANDOM_KEY.test(String(key)) && value.length <= CREATE_REPLAY_MAX_CHARS;
            redis?.set(`idem:${cacheKey}`, value, 'PX', keepLong ? CREATE_REPLAY_TTL_MS : ttl).catch(() => {});
          }
          release(record);
          return originalJson(body);
        };

        // The handler ended without producing a JSON body (client disconnect or
        // error mid-flight): drop the reservation so it neither blocks a later
        // retry nor leaves a waiter hanging past the request-timeout backstop.
        const onEnd = () => {
          if (done) return;
          if (cache.get(cacheKey) === reservation) cache.delete(cacheKey);
          release(null);
        };
        res.on('finish', onEnd);
        res.on('close', onEnd);

        if (!redis) return next();
        // Look for a response stored by an earlier process; the reservation
        // above already holds concurrent duplicates while this round trip runs.
        redis
          .get(`idem:${cacheKey}`)
          .catch(() => null)
          .then((raw) => {
            let stored: IdempotencyRecord | null = null;
            try {
              stored = raw ? JSON.parse(raw) : null;
            } catch {
              // A corrupt stored value is a cache miss: run the handler.
            }
            if (!stored || typeof stored.status !== 'number') return next();
            cache.set(cacheKey, stored);
            release(stored);
            replaying = true;
            res.setHeader('X-Idempotency-Replayed', 'true');
            return res.status(stored.status).json(stored.body);
          });
      };

      let cached = cache.get(cacheKey);
      if (cached && !cached.pending && Date.now() - cached.ts > ttl) {
        cache.delete(cacheKey);
        cached = undefined;
      }
      if (!cached) return run();

      // Re-insert so cap eviction drops the least recently used entry.
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);

      // Completed response already cached -> replay synchronously.
      if (!cached.pending) {
        res.setHeader('X-Idempotency-Replayed', 'true');
        return res.status(cached.status).json(cached.body);
      }

      // A same-key request is still in flight -> wait for its outcome, then
      // replay it. If it ended without a response, this request executes now.
      cached.settled.then((value) => {
        if (value) {
          res.setHeader('X-Idempotency-Replayed', 'true');
          return res.status(value.status).json(value.body);
        }
        return handle(principal);
      });
    }
  }

  return { middleware, cache, timer };
}

export { createIdempotencyMiddleware };
export type { IdempotencyRequest };
