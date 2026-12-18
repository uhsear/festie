// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Boot-time warming for the first requests after a restart and after a quiet spell:
 * the festival map cache and the PostgreSQL pool. Neither changes what a request may
 * see: the map keeps its TTL plus grace (lib/app-context/cache.ts) and the pool keeps
 * its limits. Failures are logged and never thrown, so warming cannot stop a boot.
 */

type WarnLog = { warn: (msg: string, meta?: Record<string, unknown>) => void };

/** One tick per TTL. A tick inside the TTL is a no-op; the next one rebuilds in the background. */
export const FESTIVAL_MAP_WARM_INTERVAL_MS = 60_000;

/**
 * Builds the festival map once migrations finish, then keeps it from going cold. The timer is
 * unref'd and pushed to `timers`, which shutdown clears. Every tick waits for `migrationsReady`
 * so a boot whose migrations failed never queries a missing table.
 */
export function startFestivalMapWarmer({
  getFestivalMap,
  migrationsReady,
  timers,
  log,
  intervalMs = FESTIVAL_MAP_WARM_INTERVAL_MS,
}: {
  getFestivalMap: () => Promise<unknown>;
  migrationsReady: unknown;
  timers: NodeJS.Timeout[];
  log: WarnLog;
  intervalMs?: number;
}): Promise<void> {
  const warm = () =>
    Promise.resolve(migrationsReady)
      .then(() => getFestivalMap())
      .then(
        () => undefined,
        (err: any) => log.warn('festival map warm failed', { error: err?.message }),
      );
  const timer = setInterval(warm, intervalMs);
  timer.unref();
  timers.push(timer);
  return warm();
}

/** Opens `count` pool connections at once so the first burst of requests does not pay the connect cost. */
export function prewarmPool(pool: { query: (sql: string) => Promise<unknown> }, count: number, log: WarnLog): Promise<void> {
  return Promise.all(Array.from({ length: count }, () => pool.query('SELECT 1'))).then(
    () => undefined,
    (err: any) => log.warn('pool prewarm failed', { error: err?.message }),
  );
}
