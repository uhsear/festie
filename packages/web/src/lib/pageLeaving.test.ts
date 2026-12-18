import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A fresh module per test, so no watch from another test keeps the shared listener attached.
async function freshModule() {
  vi.resetModules();
  return import('./pageLeaving');
}

describe('watchLeaving', () => {
  let add: ReturnType<typeof vi.spyOn>;
  let remove: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    add = vi.spyOn(window, 'addEventListener');
    remove = vi.spyOn(window, 'removeEventListener');
  });
  afterEach(() => vi.restoreAllMocks());

  const beforeunloadCalls = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter((call) => call[0] === 'beforeunload');

  it('attaches one beforeunload listener while watched work runs and removes that same listener after', async () => {
    const { watchLeaving, isLeavingDuringWatchedWork } = await freshModule();
    const first = watchLeaving();
    const second = watchLeaving();
    expect(beforeunloadCalls(add)).toHaveLength(1);
    window.dispatchEvent(new Event('beforeunload'));
    expect(first.isLeaving()).toBe(true);
    expect(isLeavingDuringWatchedWork()).toBe(true);
    first.stop();
    expect(beforeunloadCalls(remove)).toHaveLength(0);
    second.stop();
    expect(beforeunloadCalls(remove)).toEqual([['beforeunload', beforeunloadCalls(add)[0]?.[1]]]);
    expect(isLeavingDuringWatchedWork()).toBe(false);
  });

  it('does not mark work that starts after the navigation began', async () => {
    const { watchLeaving } = await freshModule();
    const early = watchLeaving();
    window.dispatchEvent(new Event('beforeunload'));
    const late = watchLeaving();
    expect(late.isLeaving()).toBe(false);
    early.stop();
    late.stop();
  });
});
