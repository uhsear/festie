import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLiveLocationPublisher, type GeoFix, type GeoWatcher } from './useLiveLocationPublisher';
import { LIVE_LOCATION } from '../constants/config';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import type { Socket } from '../services/socket';

/** An hour after the fake clock's start (0). */
const EXPIRES_AT = new Date(60 * 60_000).toISOString();

/** Minimal fake socket capturing emits and event listeners. */
function makeSocket(connected = true) {
  const emit = vi.fn();
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  const on = vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    handlers[event] = fn;
  });
  const off = vi.fn((event: string) => {
    delete handlers[event];
  });
  const fire = (event: string) => handlers[event]?.();
  return { socket: { connected, emit, on, off } as unknown as Socket, emit, on, off, fire };
}

/** Answer the newest location:share as the server does when it accepts it. */
function acceptShare(emit: ReturnType<typeof makeSocket>['emit']) {
  const share = emit.mock.calls.filter((c) => c[0] === 'location:share').at(-1)!;
  (share[2] as (res: { ok: boolean }) => void)({ ok: true });
}

const updates = (emit: ReturnType<typeof makeSocket>['emit']) =>
  emit.mock.calls.filter((c) => c[0] === 'location:update').map((c) => c[1]);

/**
 * A controllable injected geolocation watcher. `push` feeds fixes to the hook;
 * `teardown` is the spy returned by the watcher (cleanup).
 */
function makeWatcher() {
  const teardown = vi.fn();
  let emitFix: ((fix: GeoFix) => void) | undefined;
  let emitError: ((err: unknown) => void) | undefined;
  const watchPosition: GeoWatcher = (onFix, onError) => {
    emitFix = onFix;
    emitError = onError;
    return teardown;
  };
  return {
    watchPosition,
    teardown,
    push: (fix: GeoFix) => emitFix?.(fix),
    pushError: (err: unknown) => emitError?.(err),
    get started() {
      return emitFix !== undefined;
    },
  };
}

function resetStore() {
  useLiveLocationStore.setState({
    crewId: null,
    sharingCrewId: null,
    lastSentAt: null,
    lastSentCoord: null,
    peers: {},
  });
}

describe('useLiveLocationPublisher', () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does nothing when disabled', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: false, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );
    expect(w.started).toBe(false);
    expect(emit).not.toHaveBeenCalled();
    expect(useLiveLocationStore.getState().sharingCrewId).toBeNull();
  });

  it('does nothing without a socket or crewId', () => {
    const w1 = makeWatcher();
    renderHook(() =>
      useLiveLocationPublisher({ socket: null, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w1.watchPosition }),
    );
    expect(w1.started).toBe(false);

    const { socket } = makeSocket();
    const w2 = makeWatcher();
    renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: null, enabled: true, expiresAt: EXPIRES_AT, watchPosition: w2.watchPosition }),
    );
    expect(w2.started).toBe(false);
  });

  it('on enable: emits location:share, starts the watcher, sets sharing state', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );
    expect(emit).toHaveBeenCalledWith(
      'location:share',
      // Phase 4C: the share now carries the time-boxed expiry (sharing ends in Nm).
      expect.objectContaining({ _v: 1, crewId: 'crew-1', expiresAt: expect.any(String) }),
      expect.any(Function),
    );
    expect(w.started).toBe(true);
    const s = useLiveLocationStore.getState();
    expect(s.sharingCrewId).toBe('crew-1');
    expect(s.crewId).toBe('crew-1');
  });

  it('rolls back store + tears down watcher + notifies onShareRejected when the server rejects location:share', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    const onShareRejected = vi.fn();
    renderHook(() =>
      useLiveLocationPublisher({
        socket,
        crewId: 'crew-1',
        enabled: true,
        expiresAt: EXPIRES_AT,
        watchPosition: w.watchPosition,
        onShareRejected,
      }),
    );

    // Pull the real ack callback the hook handed to socket.emit and invoke it
    // exactly as socket.io would when the server rejects the share.
    const ack = emit.mock.calls.find((c) => c[0] === 'location:share')![2] as (res: {
      ok: boolean;
      code?: string;
    }) => void;
    ack({ ok: false, code: 'NOT_A_MEMBER' });

    expect(useLiveLocationStore.getState().sharingCrewId).toBeNull();
    expect(onShareRejected).toHaveBeenCalledWith('NOT_A_MEMBER');
    expect(w.teardown).toHaveBeenCalledTimes(1);
    // The server never granted this share, so there is nothing to tell it to
    // stop -- must NOT emit location:stop. The handler now refuses a stop for a
    // crew the socket was never admitted to, so the emit would be a wasted
    // round-trip rather than a false peer-stopped broadcast.
    expect(emit).not.toHaveBeenCalledWith('location:stop', expect.anything());
  });

  it('publishes the first fix and records it (location:update)', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );

    acceptShare(emit);
    vi.setSystemTime(5_000);
    w.push({ lat: 40.0, lng: -74.0, accuracy: 7 });

    expect(emit).toHaveBeenCalledWith(
      'location:update',
      expect.objectContaining({ _v: 1, crewId: 'crew-1', lat: 40.0, lng: -74.0, accuracy: 7 }),
    );
    const s = useLiveLocationStore.getState();
    expect(s.lastSentCoord).toEqual({ lat: 40.0, lng: -74.0 });
    expect(s.lastSentAt).toBe(5_000);
  });

  it('defaults capturedAt to now when the fix omits it', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );
    acceptShare(emit);
    vi.setSystemTime(8_000);
    w.push({ lat: 1, lng: 2 });
    const updateCall = emit.mock.calls.find((c) => c[0] === 'location:update');
    expect(updateCall![1].capturedAt).toBe(new Date(8_000).toISOString());
  });

  it('throttles a stationary follow-up fix within the interval', () => {
    const { socket, emit } = makeSocket();
    const w = makeWatcher();
    renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );
    acceptShare(emit);
    vi.setSystemTime(1_000);
    w.push({ lat: 40.0, lng: -74.0 });
    const after1 = emit.mock.calls.filter((c) => c[0] === 'location:update').length;
    expect(after1).toBe(1);

    // Same spot, well within UPDATE_INTERVAL_MS -> dropped.
    vi.setSystemTime(2_000);
    w.push({ lat: 40.0, lng: -74.0 });
    const after2 = emit.mock.calls.filter((c) => c[0] === 'location:update').length;
    expect(after2).toBe(after1);
  });

  it('forwards watcher errors to onError', () => {
    const { socket } = makeSocket();
    const w = makeWatcher();
    const onError = vi.fn();
    renderHook(() =>
      useLiveLocationPublisher({
        socket,
        crewId: 'crew-1',
        enabled: true,
        expiresAt: EXPIRES_AT,
        watchPosition: w.watchPosition,
        onError,
      }),
    );
    const boom = new Error('permission revoked');
    w.pushError(boom);
    expect(onError).toHaveBeenCalledWith(boom);
  });

  it('cleanup on unmount: tears down watcher, emits stop, clears sharing', () => {
    const { socket, emit } = makeSocket(true);
    const w = makeWatcher();
    const { unmount } = renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );

    unmount();

    expect(w.teardown).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('location:stop', { _v: 1, crewId: 'crew-1' });
    expect(useLiveLocationStore.getState().sharingCrewId).toBeNull();
  });

  it('does not emit location:stop when the socket is disconnected, but still clears state', () => {
    const { socket, emit } = makeSocket(false); // disconnected
    const w = makeWatcher();
    const { unmount } = renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );
    unmount();
    expect(emit).not.toHaveBeenCalledWith('location:stop', expect.anything());
    expect(w.teardown).toHaveBeenCalledTimes(1);
    expect(useLiveLocationStore.getState().sharingCrewId).toBeNull();
  });

  it('does not publish fixes after teardown (stopped guard)', () => {
    const { socket, emit } = makeSocket(true);
    const w = makeWatcher();
    const { unmount } = renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );
    unmount();
    const before = emit.mock.calls.length;
    w.push({ lat: 1, lng: 2 }); // late fix after stop
    expect(emit.mock.calls.length).toBe(before);
  });

  it('survives a watcher teardown that throws', () => {
    const { socket } = makeSocket(true);
    const w = makeWatcher();
    w.teardown.mockImplementation(() => {
      throw new Error('already torn down');
    });
    const { unmount } = renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );
    expect(() => unmount()).not.toThrow();
    expect(useLiveLocationStore.getState().sharingCrewId).toBeNull();
  });

  it('re-announces location:share on socket reconnect while the session is active', () => {
    const { socket, emit, fire } = makeSocket(true);
    const w = makeWatcher();
    const { unmount } = renderHook(() =>
      useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
    );
    const sharesBefore = emit.mock.calls.filter((c) => c[0] === 'location:share').length;
    expect(sharesBefore).toBe(1);

    // Simulate a socket.io reconnect — the server's per-connection share grant
    // is gone, so the publisher must re-declare intent, but only after the
    // join:crew ack (the share is refused until the socket is in the room).
    fire('connect');
    expect(emit.mock.calls.filter((c) => c[0] === 'location:share').length).toBe(1);
    const join = emit.mock.calls.find((c) => c[0] === 'join:crew')!;
    expect(join[1]).toEqual({ _v: 1, crewId: 'crew-1' });
    (join[2] as (r: { ok: boolean }) => void)({ ok: true });
    const sharesAfter = emit.mock.calls.filter((c) => c[0] === 'location:share').length;
    expect(sharesAfter).toBe(2);

    // After stop/unmount, a late reconnect must NOT re-share.
    unmount();
    fire('connect');
    expect(emit.mock.calls.filter((c) => c[0] === 'location:share').length).toBe(2);
  });

  describe('waits for the server to accept the share', () => {
    const start = () => {
      const s = makeSocket(true);
      const w = makeWatcher();
      const view = renderHook(() =>
        useLiveLocationPublisher({ socket: s.socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
      );
      return { ...s, w, ...view };
    };
    const reconnect = ({ emit, fire }: ReturnType<typeof start>) => {
      fire('connect');
      const join = emit.mock.calls.filter((c) => c[0] === 'join:crew').at(-1)!;
      (join[2] as () => void)();
    };

    it('holds the fixes until the ack, then sends only the newest with its own time', () => {
      const { emit, w } = start();
      vi.setSystemTime(1_000);
      w.push({ lat: 40, lng: -74 });
      vi.setSystemTime(2_000);
      w.push({ lat: 41, lng: -75 });
      expect(updates(emit)).toEqual([]);
      expect(useLiveLocationStore.getState().lastSentAt).toBeNull();

      vi.setSystemTime(3_000);
      acceptShare(emit);
      expect(updates(emit)).toEqual([
        expect.objectContaining({ lat: 41, lng: -75, capturedAt: new Date(2_000).toISOString() }),
      ]);
      expect(useLiveLocationStore.getState().lastSentAt).toBe(3_000);
    });

    it('sends the last fix again after a reconnect, also when the device reports no new one', () => {
      const s = start();
      acceptShare(s.emit);
      s.w.push({ lat: 40, lng: -74 });
      expect(updates(s.emit)).toHaveLength(1);

      s.fire('disconnect');
      reconnect(s);
      expect(updates(s.emit)).toHaveLength(1);
      acceptShare(s.emit);
      expect(updates(s.emit)).toHaveLength(2);
      expect(updates(s.emit)[1]).toMatchObject({ lat: 40, lng: -74 });
    });

    it('after a reconnect waits for a new fix when the stored one is older than STALE_MS', () => {
      const s = start();
      acceptShare(s.emit);
      s.w.push({ lat: 40, lng: -74 });
      s.fire('disconnect');
      vi.setSystemTime(LIVE_LOCATION.STALE_MS);
      reconnect(s);
      acceptShare(s.emit);
      expect(updates(s.emit)).toHaveLength(2);

      s.fire('disconnect');
      vi.setSystemTime(LIVE_LOCATION.STALE_MS + 1);
      reconnect(s);
      acceptShare(s.emit);
      expect(updates(s.emit)).toHaveLength(2);
      s.w.push({ lat: 41, lng: -75 });
      expect(updates(s.emit).at(-1)).toMatchObject({ lat: 41, lng: -75 });
    });

    it('emits no update while disconnected, because socket.io would send it before the new share', () => {
      const s = start();
      acceptShare(s.emit);
      s.fire('disconnect');
      s.w.push({ lat: 42, lng: -76 });
      expect(updates(s.emit)).toEqual([]);
      reconnect(s);
      acceptShare(s.emit);
      expect(updates(s.emit)).toEqual([expect.objectContaining({ lat: 42, lng: -76 })]);
    });

    it('drops both connection listeners on stop, and a late ack sends nothing', () => {
      const { emit, off, w, unmount } = start();
      w.push({ lat: 40, lng: -74 });
      unmount();
      expect(off.mock.calls.map((c) => c[0]).sort()).toEqual(['connect', 'disconnect']);
      acceptShare(emit);
      expect(updates(emit)).toEqual([]);
    });
  });

  describe('absolute end time and battery opt-in', () => {
    // The end itself (stop, teardown, 'expired') is covered in useLiveShareSession.test.ts, which owns the timer.
    it('sends the exact expiresAt with the share and with every update', () => {
      const { socket, emit } = makeSocket();
      const w = makeWatcher();
      renderHook(() =>
        useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition }),
      );
      acceptShare(emit);
      w.push({ lat: 40, lng: -74 });
      const withEnd = expect.objectContaining({ expiresAt: EXPIRES_AT });
      expect(emit).toHaveBeenCalledWith('location:share', withEnd, expect.any(Function));
      expect(emit).toHaveBeenCalledWith('location:update', withEnd);
    });

    it.each([
      ['past', new Date(-1).toISOString()],
      ['current', new Date(0).toISOString()],
      ['unreadable', 'not a date'],
      ['missing', undefined],
    ])('a %s end time shares nothing and starts no watcher', (_kind, expiresAt) => {
      const { socket, emit } = makeSocket();
      const w = makeWatcher();
      renderHook(() =>
        useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt, watchPosition: w.watchPosition }),
      );
      expect(emit).not.toHaveBeenCalled();
      expect(w.started).toBe(false);
      expect(useLiveLocationStore.getState().sharingCrewId).toBeNull();
    });

    it('shareBattery false strips battery and lowPower; undefined keeps them', () => {
      const fix = { lat: 40, lng: -74, battery: 80, lowPower: true };
      const run = (shareBattery: boolean | undefined) => {
        const { socket, emit } = makeSocket();
        const w = makeWatcher();
        renderHook(() =>
          useLiveLocationPublisher({ socket, crewId: 'crew-1', enabled: true, expiresAt: EXPIRES_AT, watchPosition: w.watchPosition, shareBattery }),
        );
        acceptShare(emit);
        w.push(fix);
        return emit.mock.calls.find((c) => c[0] === 'location:update')![1] as { battery?: number; lowPower?: boolean };
      };
      const off = run(false);
      expect(off.battery).toBeUndefined();
      expect(off.lowPower).toBeUndefined();
      const unset = run(undefined);
      expect(unset.battery).toBe(80);
      expect(unset.lowPower).toBe(true);
    });
  });
});
