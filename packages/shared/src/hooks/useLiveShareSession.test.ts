// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCrewRealtime } from './useCrewRealtime';
import { useLiveShareSession } from './useLiveShareSession';
import type { GeoFix, GeoWatcher } from './useLiveLocationPublisher';
import type { CrewRealtimeSink } from '../realtime/crewRealtimeSink';
import { api } from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { useFestivalModeStore } from '../stores/festivalModeStore';
import type { Socket } from '../services/socket';

function makeSocket() {
  const emit = vi.fn();
  const socket = { connected: true, emit, on: vi.fn(), off: vi.fn() } as unknown as Socket;
  return { socket, emit };
}

function makeWatcher() {
  const teardown = vi.fn();
  let fail: ((err: unknown) => void) | undefined;
  const watchPosition: GeoWatcher = (_onFix: (fix: GeoFix) => void, onError) => {
    fail = onError;
    return teardown;
  };
  return { watchPosition, teardown, fail: (err: unknown) => fail?.(err) };
}

const END = new Date(10 * 60_000).toISOString();

describe('useLiveShareSession', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    useLiveLocationStore.getState().reset();
    useFestivalModeStore.setState({ lowPowerMode: false });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits location:share for an intent, with the intent end time', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() => useLiveShareSession({ socket, watchPosition: w.watchPosition }));
    expect(emit).not.toHaveBeenCalled();
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    expect(emit).toHaveBeenCalledWith('location:share', { _v: 1, crewId: 'c1', expiresAt: END }, expect.any(Function));
  });

  it('pause stops the watcher and emits location:stop; resume re-shares with the same end time', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() => useLiveShareSession({ socket, watchPosition: w.watchPosition }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    act(() => useLiveLocationStore.getState().setSharePaused(true));
    expect(emit).toHaveBeenCalledWith('location:stop', { _v: 1, crewId: 'c1' });
    expect(w.teardown).toHaveBeenCalledTimes(1);
    act(() => useLiveLocationStore.getState().setSharePaused(false));
    const shares = emit.mock.calls.filter((c) => c[0] === 'location:share');
    expect(shares).toHaveLength(2);
    expect(shares[1]![1]).toEqual({ _v: 1, crewId: 'c1', expiresAt: END });
  });

  it('a foreground share runs to its end time, then stops the watcher, tells the crew and ends as expired', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() => useLiveShareSession({ socket, watchPosition: w.watchPosition }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    act(() => {
      vi.advanceTimersByTime(10 * 60_000 - 1);
    });
    expect(useLiveLocationStore.getState().sharingCrewId).toBe('c1');
    expect(w.teardown).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(emit.mock.calls.filter((c) => c[0] === 'location:stop')).toEqual([['location:stop', { _v: 1, crewId: 'c1' }]]);
    expect(w.teardown).toHaveBeenCalledTimes(1);
    expect(useLiveLocationStore.getState().sharingCrewId).toBeNull();
    expect(useLiveLocationStore.getState().shareIntent).toBeNull();
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('expired');
  });

  describe('a share that ends without signal', () => {
    /** One device with its share session and its crew room, on a line that can drop. */
    function onALine() {
      const handlers = new Map<string, Set<() => void>>();
      const socket = {
        connected: true,
        emit: vi.fn(),
        on: (event: string, fn: () => void) => void handlers.set(event, (handlers.get(event) ?? new Set()).add(fn)),
        off: (event: string, fn: () => void) => void handlers.get(event)?.delete(fn),
      };
      const line = (up: boolean) =>
        act(() => {
          socket.connected = up;
          [...(handlers.get(up ? 'connect' : 'disconnect') ?? [])].forEach((fn) => fn());
        });
      const typed = socket as unknown as Socket;
      const sink = {} as CrewRealtimeSink;
      const getActiveCrewId = () => 'another-crew';
      const { watchPosition } = makeWatcher();
      renderHook(() => {
        useCrewRealtime({ socket: typed, getActiveCrewId, sink });
        useLiveShareSession({ socket: typed, watchPosition });
      });
      act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
      return line;
    }
    const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    const stop = () => act(() => useLiveLocationStore.getState().endShare('user'));
    let sent: MockInstance<typeof api.delete>;
    beforeEach(() => {
      sent = vi.spyOn(api, 'delete').mockResolvedValue(undefined as never);
      vi.spyOn(api, 'get').mockResolvedValue([] as never);
      useAuthStore.setState({ user: { id: 'ana' } as never });
    });
    afterEach(() => {
      useAuthStore.setState({ user: null });
      vi.restoreAllMocks();
    });
    const told = () => sent.mock.calls.map(([url]) => url);

    it('a stop without signal reaches the crew once, when the line is back', () => {
      const line = onALine();
      line(false);
      stop();
      expect(told()).toEqual([]);
      line(true);
      line(false);
      line(true);
      expect(told()).toEqual(['/crews/c1/live-location']);
    });

    it('a share that ran to its end without signal does too', () => {
      const line = onALine();
      line(false);
      wait(10 * 60_000);
      expect(useLiveLocationStore.getState().shareEndedReason).toBe('expired');
      line(true);
      expect(told()).toEqual(['/crews/c1/live-location']);
    });

    it('a stop sent into a dead line, before this device noticed, does too', () => {
      const line = onALine();
      stop();
      wait(60_000);
      line(false);
      line(true);
      expect(told()).toEqual(['/crews/c1/live-location']);
    });

    it('a stop over a line that went on working is not sent again', () => {
      const line = onALine();
      stop();
      wait(5 * 60_000);
      line(false);
      line(true);
      expect(told()).toEqual([]);
    });

    it('a new share started before the line is back takes the place of the stop', () => {
      const line = onALine();
      line(false);
      stop();
      act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
      line(true);
      expect(told()).toEqual([]);
    });
  });

  it('an end time already in the past shares nothing and ends as expired', () => {
    vi.setSystemTime(10 * 60_000 + 1);
    const { socket, emit } = makeSocket();
    const watch = vi.fn(makeWatcher().watchPosition);
    renderHook(() => useLiveShareSession({ socket, watchPosition: watch }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(emit).not.toHaveBeenCalled();
    expect(watch).not.toHaveBeenCalled();
    expect(useLiveLocationStore.getState().shareIntent).toBeNull();
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('expired');
  });

  it('expiry while paused ends the session as expired', () => {
    const { socket } = makeSocket();
    const w = makeWatcher();
    renderHook(() => useLiveShareSession({ socket, watchPosition: w.watchPosition }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    act(() => useLiveLocationStore.getState().setSharePaused(true));
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(useLiveLocationStore.getState().shareIntent).toBeNull();
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('expired');
  });

  it('low-power mode ends the session as low-power', () => {
    const { socket } = makeSocket();
    const w = makeWatcher();
    renderHook(() => useLiveShareSession({ socket, watchPosition: w.watchPosition }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    act(() => useFestivalModeStore.setState({ lowPowerMode: true }));
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('low-power');
  });

  it('a watcher error with code 1 ends the session as denied', () => {
    const { socket } = makeSocket();
    const w = makeWatcher();
    renderHook(() => useLiveShareSession({ socket, watchPosition: w.watchPosition }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    act(() => w.fail({ code: 1 }));
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('denied');
  });

  it('a FEATURE_DISABLED rejection ends the session as disabled, any other as rejected', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() => useLiveShareSession({ socket, watchPosition: w.watchPosition }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    act(() => emit.mock.calls[0]![2]({ ok: false, code: 'FEATURE_DISABLED' }));
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('disabled');
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false));
    act(() => emit.mock.calls[1]![2]({ ok: false, code: 'NOT_A_MEMBER' }));
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('rejected');
  });

  it('a background intent emits no location:share and starts no watcher, but still expires', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    const watch = vi.fn(w.watchPosition);
    renderHook(() => useLiveShareSession({ socket, watchPosition: watch }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false, true));
    expect(emit).not.toHaveBeenCalled();
    expect(watch).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(useLiveLocationStore.getState().shareIntent).toBeNull();
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('expired');
  });

  it('low-power mode still ends a background intent', () => {
    const { socket } = makeSocket();
    const w = makeWatcher();
    renderHook(() => useLiveShareSession({ socket, watchPosition: w.watchPosition }));
    act(() => useLiveLocationStore.getState().beginShare('c1', END, false, true));
    act(() => useFestivalModeStore.setState({ lowPowerMode: true }));
    expect(useLiveLocationStore.getState().shareEndedReason).toBe('low-power');
  });
});
