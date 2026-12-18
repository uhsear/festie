import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startTabPrefetch } from './prefetchTabs';

const IDS = ['dashboard', 'users', 'audit'];

function sidebar() {
  document.body.innerHTML = `<nav aria-label="Admin sections"><div>${IDS.map((id) => `<button id="${id}">${id}</button>`).join('')}</div></nav><button id="outside">x</button>`;
}
const loaders = () => Object.fromEntries(IDS.map((id) => [id, vi.fn(async () => ({}))]));
const pointerOver = (id: string) => document.getElementById(id)!.dispatchEvent(new Event('pointerover', { bubbles: true }));

describe('startTabPrefetch', () => {
  let idleRuns: Array<() => void>;
  beforeEach(() => {
    sidebar();
    idleRuns = [];
    vi.stubGlobal('requestIdleCallback', (run: () => void) => idleRuns.push(run));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loads the section of a hovered or focused sidebar button, by its place in the list', () => {
    const l = loaders();
    const stop = startTabPrefetch(l, { current: IDS });
    pointerOver('users');
    expect(l.users).toHaveBeenCalledTimes(1);
    expect(l.audit).not.toHaveBeenCalled();
    document.getElementById('audit')!.dispatchEvent(new Event('focusin', { bubbles: true }));
    expect(l.audit).toHaveBeenCalledTimes(1);
    stop();
  });

  it('ignores anything outside the sidebar and a place that names no section', () => {
    const l = loaders();
    const stop = startTabPrefetch(l, { current: ['dashboard'] });
    pointerOver('outside');
    pointerOver('audit');
    expect(Object.values(l).some((f) => f.mock.calls.length > 0)).toBe(false);
    stop();
  });

  it('follows the current list of buttons, so a hidden tab shifts the places', () => {
    const l = loaders();
    const tabIds = { current: IDS as readonly string[] };
    const stop = startTabPrefetch(l, tabIds);
    tabIds.current = ['dashboard', 'audit', 'users'];
    pointerOver('users');
    expect(l.audit).toHaveBeenCalledTimes(1);
    expect(l.users).not.toHaveBeenCalled();
    stop();
  });

  it('loads one section per idle slot, in order, until all are loaded', () => {
    const l = loaders();
    const stop = startTabPrefetch(l, { current: IDS });
    expect(idleRuns).toHaveLength(1);
    idleRuns.shift()!();
    expect(l.dashboard).toHaveBeenCalledTimes(1);
    expect(l.users).not.toHaveBeenCalled();
    idleRuns.shift()!();
    idleRuns.shift()!();
    expect(IDS.map((id) => l[id]!.mock.calls.length)).toEqual([1, 1, 1]);
    expect(idleRuns).toHaveLength(1);
    idleRuns.shift()!();
    expect(idleRuns).toHaveLength(0);
    stop();
  });

  it('a failed load does not stop the others or raise an unhandled rejection', async () => {
    const l = loaders();
    l.dashboard = vi.fn(async () => {
      throw new Error('offline');
    });
    const stop = startTabPrefetch(l, { current: IDS });
    idleRuns.shift()!();
    idleRuns.shift()!();
    await Promise.resolve();
    expect(l.users).toHaveBeenCalledTimes(1);
    stop();
  });

  it('stops: no more idle loads and no listeners', () => {
    const l = loaders();
    const stop = startTabPrefetch(l, { current: IDS });
    stop();
    idleRuns.shift()!();
    pointerOver('users');
    expect(Object.values(l).some((f) => f.mock.calls.length > 0)).toBe(false);
  });

  it('falls back to a timer where requestIdleCallback does not exist', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('requestIdleCallback', undefined);
    vi.useFakeTimers();
    const l = loaders();
    const stop = startTabPrefetch(l, { current: IDS });
    vi.advanceTimersByTime(2000);
    expect(l.dashboard).toHaveBeenCalledTimes(1);
    stop();
    vi.useRealTimers();
  });
});
