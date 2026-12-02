/**
 * The memory-usage cache timer belongs to the socket setup factory: importing
 * routes/socket.ts starts nothing, and the shutdown path (which clears
 * state.timers) stops the factory's timer.
 */
import assert from 'node:assert/strict';
import { describe, test, mock } from 'node:test';

const noop = () => {};

describe('routes/socket memory timer', () => {
  test('importing the module starts no interval; the factory starts one and registers it for shutdown', async () => {
    const created: any[] = [];
    const cleared: any[] = [];
    const realSet = globalThis.setInterval;
    const realClear = globalThis.clearInterval;
    mock.method(globalThis, 'setInterval', (...args: any[]) => {
      const timer = (realSet as any)(...args);
      created.push({ timer, ms: args[1] });
      return timer;
    });
    mock.method(globalThis, 'clearInterval', (timer: any) => {
      cleared.push(timer);
      return (realClear as any)(timer);
    });
    try {
      const { default: setupSocketHandlers } = await import('../routes/socket.js');
      assert.equal(created.length, 0, 'import must not start a timer');

      const state: any = { metrics: {}, timers: [] };
      setupSocketHandlers({ config: {}, log: {}, state, io: { on: noop } } as any);
      assert.equal(created.length, 1);
      assert.equal(created[0].ms, 5_000);
      assert.equal(created[0].timer.hasRef(), false, 'timer is unref()d');
      assert.deepEqual(state.timers, [created[0].timer]);

      // What lib/shutdown.ts does on close.
      for (const timer of state.timers) clearInterval(timer);
      assert.deepEqual(cleared, [created[0].timer]);
    } finally {
      mock.restoreAll();
      for (const { timer } of created) realClear(timer);
    }
  });
});
