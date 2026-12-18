import { describe, expect, it, vi } from 'vitest';
import { INSTALL_CONCURRENCY, runLimited } from './installPool';

const tick = () => new Promise((resolve) => setTimeout(resolve, 3));

describe('runLimited', () => {
  it('never has more than the limit in flight and runs every task once', async () => {
    let inFlight = 0;
    let peak = 0;
    const ran: number[] = [];
    const tasks = Array.from({ length: 20 }, (_, i) => async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await tick();
      ran.push(i);
      inFlight--;
    });
    await runLimited(tasks, 4);
    expect(peak).toBe(4);
    expect([...ran].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it('defaults to a cap of four to six', () => {
    expect(INSTALL_CONCURRENCY).toBeGreaterThanOrEqual(4);
    expect(INSTALL_CONCURRENCY).toBeLessThanOrEqual(6);
  });

  it('rejects with the first failure and starts no further task, so a bad entry fails the install', async () => {
    const started = vi.fn();
    const tasks = Array.from({ length: 30 }, (_, i) => async () => {
      started(i);
      await tick();
      if (i === 2) throw new Error('bad-entry');
    });
    await expect(runLimited(tasks, 3)).rejects.toThrow('bad-entry');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(started.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('resolves at once for an empty list', async () => {
    await expect(runLimited([])).resolves.toBeUndefined();
  });
});
