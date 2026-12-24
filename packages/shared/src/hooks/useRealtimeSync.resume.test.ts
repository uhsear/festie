// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { api } from '../services/api';
import type { Socket } from '../services/socket';
import { createStoreSink } from '../realtime/crewRealtimeSink';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useModerationStore } from '../stores/moderationStore';
import { useCrewRealtime } from './useCrewRealtime';
import { useRealtimeStoreSync } from './useRealtimeSync';

/**
 * GET counts for one foreground resume, with the real stores and hooks wired as mobile wires them.
 * Tests that stub selectFestival or selectCrew cannot see the reads those actions make themselves.
 */
type Handler = () => void;
class FakeSocket {
  connected = true;
  handlers = new Map<string, Set<Handler>>();
  emit = vi.fn();
  on(event: string, fn: Handler) {
    this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(fn));
  }
  off(event: string, fn: Handler) {
    this.handlers.get(event)?.delete(fn);
  }
  fire(event: 'connect' | 'disconnect') {
    this.connected = event === 'connect';
    act(() => this.handlers.get(event)?.forEach((fn) => fn()));
  }
}

const RTT = 30;
let gets: string[];
// Paths whose next reads fail, one entry per failed read.
let failures: string[];
const answer = (path: string): unknown => {
  if (path === '/festivals/f1') return { id: 'f1', name: 'F', stages: [], days: [{ id: 'd1', sets: [{ id: 'set-1' }] }] };
  if (path === '/crews/c1') return { id: 'c1', name: 'C', members: [] };
  if (path === '/crews') return [answer('/crews/c1')];
  return path.endsWith('/days') ? { days: [] } : [];
};
const respond = <T,>(path: string, value: T) => {
  gets.push(path);
  const failure = failures.indexOf(path);
  if (failure >= 0) failures.splice(failure, 1);
  return new Promise<T>((resolve, reject) =>
    setTimeout(() => (failure >= 0 ? reject(new Error('bad body')) : resolve(value)), RTT),
  );
};
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const reads = () =>
  Object.fromEntries(
    Object.entries({ festival: '/festivals/f1', profiles: '/profiles/f1', crews: '/crews', crew: '/crews/c1', days: '/crews/c1/days' }).map(
      ([name, path]) => [name, gets.filter((g) => g === path).length],
    ),
  );
// The crew list holds the open crew with its members, so that crew is not read on its own.
const ONCE = { festival: 1, profiles: 1, crews: 1, crew: 0, days: 1 };

const mount = (first: FakeSocket) => {
  const sink = createStoreSink(useCrewStore);
  const getActiveCrewId = () => 'c1';
  return renderHook(
    ({ s }) => {
      const socket = s as unknown as Socket;
      useCrewRealtime({ socket, getActiveCrewId, sink, joinRoom: true });
      return useRealtimeStoreSync({ socket, joinFestival: true });
    },
    { initialProps: { s: first } },
  );
};

/** A socket that was connected and then dropped for `gapMs`, with the read log cleared. */
const backgrounded = async (gapMs = 6000) => {
  const socket = new FakeSocket();
  const hook = mount(socket);
  socket.fire('disconnect');
  await wait(gapMs);
  gets.length = 0;
  return { socket, ...hook };
};

beforeEach(() => {
  vi.useFakeTimers();
  gets = [];
  failures = [];
  vi.spyOn(api, 'get').mockImplementation(((path: string) => respond(path, answer(path))) as never);
  vi.spyOn(api, 'getEnvelope').mockImplementation(((path: string) => respond(path, { data: [], meta: {} })) as never);
  useAuthStore.setState({ user: { id: 'u1' }, userToken: 't' } as never);
  useModerationStore.setState({ loaded: true } as never);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  useFestivalDataStore.setState({ currentFestivalId: 'f1', _cachedFestivalId: 'f1', refreshFailed: false });
  useCrewStore.setState({ activeCrew: { id: 'c1' } } as never);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useAuthStore.setState({ user: null, userToken: null });
});

describe('foreground resume reads each data set once', () => {
  it.each([100, 250, 500, 1500])('when the socket reconnects after %i ms', async (connectAt) => {
    const { socket, result, unmount } = await backgrounded();
    act(() => result.current.backfill());
    await wait(connectAt);
    socket.fire('connect');
    // The one read follows the room join, so no event falls between the two.
    expect(gets.filter((g) => !g.endsWith('/sos'))).toEqual([]);
    await wait(3000);
    expect(reads()).toEqual(ONCE);
    unmount();
  });

  it('when the socket never reconnects', async () => {
    const { result, unmount } = await backgrounded();
    act(() => result.current.backfill());
    await wait(5000);
    expect(reads()).toEqual(ONCE);
    unmount();
  });

  it('when the outage was long enough to reload the festival on its own', async () => {
    const { socket, unmount } = await backgrounded(60_000);
    socket.fire('connect');
    await wait(3000);
    expect(reads()).toEqual(ONCE);
    unmount();
  });

  it('when a crew switch replaces the socket while the backfill still waits', async () => {
    const { result, rerender, unmount } = await backgrounded();
    act(() => result.current.backfill());
    await wait(500);
    const next = new FakeSocket();
    next.connected = false;
    rerender({ s: next });
    next.fire('connect');
    await wait(5000);
    expect(reads()).toEqual(ONCE);
    unmount();
  });
});

it('still reads the profiles when the festival read fails', async () => {
  failures = ['/festivals/f1'];
  const { result, unmount } = await backgrounded();
  act(() => result.current.backfill());
  await wait(5000);
  // One read left beside the festival read that failed; the retry after the failure asks for fresh ones.
  expect(reads()).toEqual({ ...ONCE, profiles: 2 });
  unmount();
});

it.each([
  ['clears the stale notice when that read works', ['/profiles/f1'], false],
  ['stops there and shows the stale notice when that read fails too', ['/profiles/f1', '/profiles/f1'], true],
])('reads the profiles once more when only the profile read fails, and %s', async (_name, failing, stale) => {
  const { result, unmount } = await backgrounded();
  failures = failing;
  act(() => result.current.backfill());
  await wait(10_000);
  expect(reads()).toEqual({ ...ONCE, profiles: 2 });
  expect(useFestivalDataStore.getState().refreshFailed).toBe(stale);
  unmount();
});
