// Workbox's own install loop awaits each precache entry in turn, so install time is entries x round trip.
// sw.ts runs the same per-entry fetch through this pool instead, a few entries at a time.

export const INSTALL_CONCURRENCY = 6;

/**
 * Run every task with at most `limit` in flight. The first failure stops new tasks from starting and rejects the
 * result, as the sequential loop did: a precache entry that fails fails the install, and the browser retries it.
 */
export async function runLimited(tasks: ReadonlyArray<() => Promise<unknown>>, limit: number = INSTALL_CONCURRENCY): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) await tasks[next++]!();
  };
  const stopOnError = (error: unknown): never => {
    next = tasks.length;
    throw error;
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, () => worker().catch(stopOnError)));
}
