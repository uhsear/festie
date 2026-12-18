import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { startFestivalMapWarmer, prewarmPool } from '../lib/boot-warm.js';

function fakeLog() {
  const warnings: Array<[string, any]> = [];
  return { warnings, warn: (msg: string, meta?: any) => void warnings.push([msg, meta]) };
}

describe('startFestivalMapWarmer', () => {
  it('builds the map only after migrations finish', async () => {
    let release!: () => void;
    const migrationsReady = new Promise<void>((resolve) => (release = resolve));
    const timers: NodeJS.Timeout[] = [];
    let calls = 0;
    const done = startFestivalMapWarmer({
      getFestivalMap: async () => void calls++,
      migrationsReady,
      timers,
      log: fakeLog(),
    });
    await new Promise((r) => setImmediate(r));
    assert.equal(calls, 0);
    release();
    await done;
    assert.equal(calls, 1);
    timers.forEach(clearInterval);
  });

  it('repeats on an unref\'d timer that shutdown clears', async () => {
    const timers: NodeJS.Timeout[] = [];
    let calls = 0;
    await startFestivalMapWarmer({
      getFestivalMap: async () => void calls++,
      migrationsReady: Promise.resolve(),
      timers,
      log: fakeLog(),
      intervalMs: 10,
    });
    assert.equal(timers.length, 1);
    assert.equal(timers[0]?.hasRef(), false);
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(calls >= 3, `expected repeated warms, got ${calls}`);
    for (const timer of timers) clearInterval(timer);
    const after = calls;
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(calls, after);
  });

  it('logs a failed build and keeps ticking', async () => {
    const timers: NodeJS.Timeout[] = [];
    const log = fakeLog();
    let calls = 0;
    await startFestivalMapWarmer({
      getFestivalMap: async () => {
        calls++;
        throw new Error('db down');
      },
      migrationsReady: Promise.resolve(),
      timers,
      log,
      intervalMs: 10,
    });
    await new Promise((r) => setTimeout(r, 40));
    timers.forEach(clearInterval);
    assert.ok(calls >= 2);
    assert.deepEqual(log.warnings[0], ['festival map warm failed', { error: 'db down' }]);
  });

  it('logs a failed migration and never builds', async () => {
    const timers: NodeJS.Timeout[] = [];
    const log = fakeLog();
    let calls = 0;
    await startFestivalMapWarmer({
      getFestivalMap: async () => void calls++,
      migrationsReady: Promise.reject(new Error('migration failed')),
      timers,
      log,
    });
    timers.forEach(clearInterval);
    assert.equal(calls, 0);
    assert.deepEqual(log.warnings[0], ['festival map warm failed', { error: 'migration failed' }]);
  });
});

describe('prewarmPool', () => {
  it('opens the requested number of connections at once', async () => {
    let open = 0;
    let peak = 0;
    const pool = {
      query: async (sql: string) => {
        assert.equal(sql, 'SELECT 1');
        peak = Math.max(peak, ++open);
        await new Promise((r) => setTimeout(r, 5));
        open--;
      },
    };
    await prewarmPool(pool, 10, fakeLog());
    assert.equal(peak, 10);
  });

  it('logs a failure instead of throwing', async () => {
    const log = fakeLog();
    await prewarmPool({ query: async () => Promise.reject(new Error('refused')) }, 3, log);
    assert.deepEqual(log.warnings[0], ['pool prewarm failed', { error: 'refused' }]);
  });
});
