// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useUIStore } from '../stores/uiStore';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useCrewStore } from '../stores/crewStore';
import { useModerationStore } from '../stores/moderationStore';
import { useNotificationPrefsStore, DEFAULT_NOTIFICATION_PREFS } from '../stores/notificationPrefsStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { createStoreSink } from '../realtime/crewRealtimeSink';
import type { Socket } from '../services/socket';
import { useCrewRealtime } from './useCrewRealtime';
import { useLiveLocationCrewSync } from './useDayOf';
import { useLiveShareSession } from './useLiveShareSession';
import { useRealtimeStoreSync } from './useRealtimeSync';
import { api } from '../services/api';

type Handler = (...args: never[]) => void;

class FakeSocket {
  connected = false;
  handlers = new Map<string, Handler>();
  emit = vi.fn();
  on = vi.fn((event: string, fn: Handler) => void this.handlers.set(event, fn));
  off = vi.fn();
  fire(event: string, ...args: unknown[]) {
    act(() => (this.handlers.get(event) as unknown as (...a: unknown[]) => void)(...args));
  }
}

const loadProfiles = vi.fn();
const loadFestivals = vi.fn();
const selectFestival = vi.fn();
const applyProfilePatch = vi.fn();
const loadCrews = vi.fn();
const refreshCrews = vi.fn();
const applyStatusUpdate = vi.fn();
const setConnected = vi.fn();
const setOnlineUsers = vi.fn();

let socket: FakeSocket;
const mount = (joinFestival?: boolean, s: FakeSocket | null = socket) =>
  renderHook(() => useRealtimeStoreSync({ socket: s as unknown as Socket | null, joinFestival }));
const flush = () => act(() => void vi.advanceTimersByTime(300));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  for (const fn of [loadFestivals, loadProfiles, selectFestival, loadCrews, refreshCrews]) fn.mockResolvedValue(undefined);
  applyProfilePatch.mockReturnValue(true);
  useFestivalDataStore.setState({ currentFestivalId: 'f1', allProfiles: [{ id: 'p1' }], loadFestivals, loadProfiles, selectFestival, applyProfilePatch } as never);
  useCrewStore.setState({ activeCrew: { id: 'c1' }, loadCrews, refreshCrews, applyStatusUpdate } as never);
  useUIStore.setState({ setConnected, setOnlineUsers } as never);
  socket = new FakeSocket();
});

afterEach(() => vi.useRealTimers());

describe('useRealtimeStoreSync: connect and reconnect', () => {
  it('does nothing without a socket', () => {
    mount(true, null);
    expect(socket.on).not.toHaveBeenCalled();
  });

  it('flips the connected flag and does not join the festival room unless asked', () => {
    mount();
    socket.fire('connect');
    expect(setConnected).toHaveBeenCalledWith(true);
    expect(socket.emit).not.toHaveBeenCalled();
    socket.fire('disconnect');
    expect(setConnected).toHaveBeenLastCalledWith(false);
  });

  it('joins the festival room on connect when joinFestival is set', () => {
    mount(true);
    socket.fire('connect');
    expect(socket.emit).toHaveBeenCalledWith('join:festival', 'f1', { _v: 1, presenceDelta: true }, expect.any(Function));
  });

  it('joins at once when the socket is already connected', () => {
    socket.connected = true;
    mount(true);
    expect(socket.emit).toHaveBeenCalledWith('join:festival', 'f1', { _v: 1, presenceDelta: true }, expect.any(Function));
  });

  it('does not reload on the first connect', () => {
    mount();
    socket.fire('connect');
    flush();
    expect(loadProfiles).not.toHaveBeenCalled();
    expect(refreshCrews).not.toHaveBeenCalled();
  });

  it('reloads picks and crews, not the festival, after a short outage', () => {
    mount();
    socket.fire('connect');
    socket.fire('disconnect');
    act(() => void vi.advanceTimersByTime(10_000));
    socket.fire('connect');
    flush();
    expect(loadProfiles).toHaveBeenCalledWith('f1');
    expect(refreshCrews).toHaveBeenCalledTimes(1);
    expect(selectFestival).not.toHaveBeenCalled();
  });

  it('also reloads the festival after an outage of 60 seconds or more', () => {
    mount();
    socket.fire('connect');
    socket.fire('disconnect');
    act(() => void vi.advanceTimersByTime(60_000));
    socket.fire('connect');
    flush();
    expect(selectFestival).toHaveBeenCalledWith('f1');
  });

  it('one reconnect reads each data set once: profiles, and the crews with the open one', () => {
    mount();
    socket.fire('connect');
    socket.fire('disconnect');
    act(() => void vi.advanceTimersByTime(10_000));
    socket.fire('connect');
    flush();
    expect([loadProfiles, refreshCrews, loadCrews, selectFestival, loadFestivals].map((f) => f.mock.calls.length)).toEqual([1, 1, 0, 0, 0]);
  });

  it('three flaps inside 300 ms still read each data set once', () => {
    mount();
    socket.fire('connect');
    for (let i = 0; i < 3; i++) {
      socket.fire('disconnect');
      act(() => void vi.advanceTimersByTime(50));
      socket.fire('connect');
      act(() => void vi.advanceTimersByTime(50));
    }
    flush();
    expect([loadProfiles, refreshCrews, loadCrews, selectFestival].map((f) => f.mock.calls.length)).toEqual([1, 1, 0, 0]);
  });

  it('a flap that straddles the 300 ms window reads again, so no event is lost', () => {
    mount();
    socket.fire('connect');
    socket.fire('disconnect');
    socket.fire('connect');
    flush();
    socket.fire('disconnect');
    socket.fire('connect');
    flush();
    expect(loadProfiles).toHaveBeenCalledTimes(2);
    expect(refreshCrews).toHaveBeenCalledTimes(2);
  });

  it('reloads on the first connect when the socket was already connected', () => {
    socket.connected = true;
    mount();
    socket.fire('connect');
    flush();
    expect(loadProfiles).toHaveBeenCalledTimes(1);
  });
});

describe('useRealtimeStoreSync: hidden tab reconnect', () => {
  const setVisibility = (state: 'visible' | 'hidden') => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
  };
  const counts = () => [loadProfiles, refreshCrews, loadCrews, selectFestival].map((f) => f.mock.calls.length);
  afterEach(() => vi.restoreAllMocks());

  it('a visible reconnect reads at once', () => {
    mount();
    socket.fire('connect');
    socket.fire('disconnect');
    act(() => void vi.advanceTimersByTime(10_000));
    socket.fire('connect');
    flush();
    expect(counts()).toEqual([1, 1, 0, 0]);
  });

  it('a hidden reconnect defers the read to the next return to visible', () => {
    mount();
    socket.fire('connect');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    socket.fire('disconnect');
    act(() => void vi.advanceTimersByTime(10_000));
    socket.connected = true;
    socket.fire('connect');
    flush();
    expect(counts()).toEqual([0, 0, 0, 0]);
    expect(setConnected).toHaveBeenLastCalledWith(true);

    setVisibility('visible');
    flush();
    expect(counts()).toEqual([1, 1, 0, 0]);

    setVisibility('hidden');
    setVisibility('visible');
    flush();
    expect(counts()).toEqual([1, 1, 0, 0]);
  });

  it('a hidden reconnect after a long outage reloads the festival on resume', () => {
    mount();
    socket.fire('connect');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    socket.fire('disconnect');
    act(() => void vi.advanceTimersByTime(60_000));
    socket.connected = true;
    socket.fire('connect');
    flush();
    expect(selectFestival).not.toHaveBeenCalled();
    setVisibility('visible');
    flush();
    expect(counts()).toEqual([1, 1, 0, 1]);
  });

  it('a resume while the socket is down waits for the reconnect', () => {
    mount();
    socket.fire('connect');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    socket.fire('disconnect');
    socket.connected = true;
    socket.fire('connect');
    socket.connected = false;
    socket.fire('disconnect');
    setVisibility('visible');
    flush();
    expect(counts()).toEqual([0, 0, 0, 0]);
    socket.connected = true;
    socket.fire('connect');
    flush();
    expect(counts()).toEqual([1, 1, 0, 0]);
  });

  it('stops listening for visibility after unmount', () => {
    const { unmount } = mount();
    socket.fire('connect');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    socket.fire('disconnect');
    socket.connected = true;
    socket.fire('connect');
    unmount();
    setVisibility('visible');
    flush();
    expect(counts()).toEqual([0, 0, 0, 0]);
  });
});

describe('useRealtimeStoreSync: event handlers', () => {
  it('patches picks in place and does not reload when the profile is loaded', () => {
    mount();
    socket.fire('profile:updated', { profileId: 'p1', picks: { s1: 'must' }, interestsChanged: false });
    expect(applyProfilePatch).toHaveBeenCalledWith({ profileId: 'p1', picks: { s1: 'must' }, interestsChanged: false });
    flush();
    expect(loadProfiles).not.toHaveBeenCalled();
  });

  it("hands on the person's own notes, which only their own devices receive", () => {
    mount();
    socket.fire('profile:updated', { profileId: 'p1', picks: {}, notes: { s1: 'tent key' } });
    expect(applyProfilePatch).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'p1', notes: { s1: 'tent key' } }));
  });

  it('hands a delta payload to the store, which decides whether it applies', () => {
    mount();
    const delta = { profileId: 'p1', picksDelta: { set: { s2: 'maybe' }, remove: ['s1'] }, prevUpdatedAt: 'u1', picksCount: 1, updatedAt: 'u2', interestsChanged: false };
    socket.fire('profile:updated', delta);
    expect(applyProfilePatch).toHaveBeenCalledWith({ ...delta, picks: undefined });
    flush();
    expect(loadProfiles).not.toHaveBeenCalled();
  });

  it('reloads when the store refuses a delta, as for a count mismatch', () => {
    applyProfilePatch.mockReturnValue(false);
    mount();
    socket.fire('profile:updated', { profileId: 'p1', picksDelta: { set: {}, remove: [] }, picksCount: 9 });
    flush();
    expect(loadProfiles).toHaveBeenCalledTimes(1);
  });

  it('falls back to one debounced profile reload when the patch cannot apply', () => {
    applyProfilePatch.mockReturnValue(false);
    mount();
    socket.fire('profile:updated', { profileId: 'new' });
    socket.fire('profile:updated', { profileId: 'newer' });
    flush();
    expect(loadProfiles).toHaveBeenCalledTimes(1);
    expect(loadProfiles).toHaveBeenCalledWith('f1');
  });

  it('coalesces a burst of events into one reload', () => {
    applyProfilePatch.mockReturnValue(false);
    mount();
    for (const e of ['profile:updated', 'profile:identity', 'profile:deleted']) socket.fire(e, { festivalId: 'f1', profileId: 'p1' });
    flush();
    expect(loadProfiles).toHaveBeenCalledTimes(1);
  });

  it('re-reads profiles and the open crew when a crewmate changes name or avatar', () => {
    mount();
    socket.fire('profile:identity', { festivalId: 'f1', profileId: 'p1', username: 'ann', name: 'Ann' });
    flush();
    expect(loadProfiles).toHaveBeenCalledWith('f1');
    expect(refreshCrews).toHaveBeenCalledTimes(1);
  });

  it('re-reads profiles when a loaded profile is deleted, and not for one it never loaded', () => {
    mount();
    socket.fire('profile:deleted', { festivalId: 'f1', profileId: 'stranger' });
    flush();
    expect(loadProfiles).not.toHaveBeenCalled();
    socket.fire('profile:deleted', { festivalId: 'f1', profileId: 'p1' });
    flush();
    expect(loadProfiles).toHaveBeenCalledTimes(1);
  });

  it('loads the profile another device made, and only when this device has none for the open festival', () => {
    useFestivalDataStore.setState({ currentProfile: null } as never);
    mount();
    socket.fire('profile:created', { festivalId: 'other', profile: { id: 'p9' } });
    flush();
    expect(loadProfiles).not.toHaveBeenCalled();
    socket.fire('profile:created', { festivalId: 'f1', profile: { id: 'p9' } });
    flush();
    expect(loadProfiles).toHaveBeenCalledTimes(1);
    expect(loadProfiles).toHaveBeenCalledWith('f1');

    act(() => useFestivalDataStore.setState({ currentProfile: { id: 'p9' } } as never));
    socket.fire('profile:created', { festivalId: 'f1', profile: { id: 'mate' } });
    flush();
    expect(loadProfiles).toHaveBeenCalledTimes(1);
    act(() => useFestivalDataStore.setState({ currentProfile: null } as never));
  });

  it('ignores profile:identity and profile:deleted for another festival', () => {
    mount();
    for (const e of ['profile:identity', 'profile:deleted']) socket.fire(e, { festivalId: 'other', profileId: 'p1' });
    flush();
    expect(loadProfiles).not.toHaveBeenCalled();
    expect(refreshCrews).not.toHaveBeenCalled();
  });

  it('reloads the festival only when festival:updated names the current festival', () => {
    mount();
    socket.fire('festival:updated', { id: 'other' });
    socket.fire('festival:updated', {});
    flush();
    expect(selectFestival).not.toHaveBeenCalled();
    socket.fire('festival:updated', { id: 'f1' });
    flush();
    expect(selectFestival).toHaveBeenCalledWith('f1');
  });

  it('reloads the crew list, and refreshes the open crew only when the event names it', () => {
    mount();
    socket.fire('crew:updated', { crewId: 'other' });
    flush();
    expect(loadCrews).toHaveBeenCalledTimes(1);
    expect(refreshCrews).not.toHaveBeenCalled();
    socket.fire('crew:member-joined', { crewId: 'c1' });
    flush();
    expect(refreshCrews).toHaveBeenCalledTimes(1);
    expect(loadCrews).toHaveBeenCalledTimes(1);
  });

  it('refreshes the open crew when a member leaves or the crew is renamed', () => {
    mount();
    socket.fire('crew:member-left', { crewId: 'c1' });
    flush();
    expect(refreshCrews).toHaveBeenCalledTimes(1);
    socket.fire('crew:updated', { crewId: 'c1' });
    flush();
    expect(refreshCrews).toHaveBeenCalledTimes(2);
  });

  it('applies a crew status only for the open crew', () => {
    mount();
    socket.fire('crew:status-updated', { status: { crew_id: 'other' } });
    socket.fire('crew:status-updated', {});
    expect(applyStatusUpdate).not.toHaveBeenCalled();
    const row = { crew_id: 'c1' };
    socket.fire('crew:status-updated', { status: row });
    expect(applyStatusUpdate).toHaveBeenCalledWith(row);
  });

  it('drops a blocked user status and still applies another crewmate', () => {
    useModerationStore.setState({ blockedUserIds: ['bad'] });
    mount();
    socket.fire('crew:status-updated', { status: { crew_id: 'c1', user_id: 'bad' } });
    expect(applyStatusUpdate).not.toHaveBeenCalled();
    const row = { crew_id: 'c1', user_id: 'ok' };
    socket.fire('crew:status-updated', { status: row });
    expect(applyStatusUpdate).toHaveBeenCalledWith(row);
    useModerationStore.setState({ blockedUserIds: [] });
  });

  it('maps the server presence payload (online) to online users and ignores one without it', () => {
    mount();
    socket.fire('presence:update', {});
    expect(setOnlineUsers).not.toHaveBeenCalled();
    socket.fire('presence:update', { online: [{ userId: 'u1', username: 'Ann', avatarUrl: 'a.png' }] });
    expect(setOnlineUsers).toHaveBeenCalledWith([{ id: 'u1', name: 'Ann', avatar: 'a.png', status: 'online' }]);
  });

  it('drops a presence list that belongs to another festival than the current one', () => {
    mount();
    socket.fire('presence:update', { festivalId: 'other', online: [{ userId: 'u1', username: 'Ann' }] });
    expect(setOnlineUsers).not.toHaveBeenCalled();
    socket.fire('presence:update', { festivalId: 'f1', online: [{ userId: 'u1', username: 'Ann' }] });
    expect(setOnlineUsers).toHaveBeenCalledTimes(1);
  });

  it('applies a presence delta on top of the current list: upsert, remove, keep the rest', () => {
    useUIStore.setState({
      onlineUsers: [
        { id: 'u1', name: 'Ann', status: 'online' },
        { id: 'u2', name: 'Bo', status: 'online' },
        { id: 'u3', name: 'Cy', status: 'online' },
      ],
    } as never);
    mount();
    socket.fire('presence:delta', {
      festivalId: 'f1',
      online: [{ userId: 'u2', username: 'Bobby', avatarUrl: 'b.png' }, { userId: 'u4', username: 'Di' }],
      offline: ['u3'],
    });
    expect(useUIStore.getState().onlineUsers).toEqual([
      { id: 'u1', name: 'Ann', status: 'online' },
      { id: 'u2', name: 'Bobby', avatar: 'b.png', status: 'online' },
      { id: 'u4', name: 'Di', avatar: undefined, status: 'online' },
    ]);
    expect(setOnlineUsers).not.toHaveBeenCalled();
  });

  it('drops a presence delta for another festival', () => {
    mount();
    useUIStore.setState({ onlineUsers: [] } as never);
    socket.fire('presence:delta', { festivalId: 'other', online: [{ userId: 'u1', username: 'Ann' }], offline: [] });
    expect(useUIStore.getState().onlineUsers).toEqual([]);
  });
});

describe('useRealtimeStoreSync: quiet-hours time zone on foreground', () => {
  const real = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const savedZone = real === 'Pacific/Auckland' ? 'Europe/Paris' : 'Pacific/Auckland';

  beforeEach(() => {
    useNotificationPrefsStore.setState({
      loaded: true,
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, dndStart: '23:00', dndEnd: '08:00', dndTimeZone: savedZone },
    });
  });

  it('a zone change plus a backfill updates dndTimeZone', () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({});
    const { result } = mount();
    act(() => result.current.backfill());
    expect(put).toHaveBeenCalledWith('/notifications/prefs', { dndTimeZone: real });
  });

  it('a zone change plus a visibilitychange to visible updates dndTimeZone', () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({});
    mount();
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(put).toHaveBeenCalledWith('/notifications/prefs', { dndTimeZone: real });
  });

  it('does nothing when the zone is unchanged', () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({});
    useNotificationPrefsStore.setState({ prefs: { ...useNotificationPrefsStore.getState().prefs, dndTimeZone: real } });
    const { result } = mount();
    act(() => result.current.backfill());
    expect(put).not.toHaveBeenCalled();
  });
});

describe('useRealtimeStoreSync: backfill and teardown', () => {
  it('backfill reloads festival, profiles and crews once', () => {
    const { result } = mount();
    act(() => result.current.backfill());
    flush();
    expect(selectFestival).toHaveBeenCalledWith('f1');
    expect(loadProfiles).toHaveBeenCalledWith('f1');
    expect(refreshCrews).toHaveBeenCalledTimes(1);
  });

  it('removes every listener and cancels pending reloads on unmount', () => {
    const { unmount } = mount();
    socket.fire('profile:deleted', { festivalId: 'f1', profileId: 'p1' });
    unmount();
    expect(socket.off).toHaveBeenCalledTimes(socket.on.mock.calls.length);
    act(() => void vi.advanceTimersByTime(1000));
    expect(loadProfiles).not.toHaveBeenCalled();
  });
});

// The app-wide hooks a mobile crew switch relies on, now that it no longer replaces the socket.
describe('crew switch on a kept socket', () => {
  it('stops sharing to the old crew, swaps the crew room and rescopes the live-location store', () => {
    useLiveLocationStore.getState().reset();
    useLiveLocationStore.setState({ loadActiveSos: vi.fn().mockResolvedValue(undefined) });
    socket.connected = true;
    const s = socket as unknown as Socket;
    const getActiveCrewId = () => useCrewStore.getState().activeCrew?.id ?? null;
    const sink = createStoreSink(useCrewStore, useLiveLocationStore);
    const stopWatching = vi.fn();
    const watchPosition = () => stopWatching;
    renderHook(() => {
      useLiveShareSession({ socket: s, watchPosition });
      useLiveLocationCrewSync();
      useCrewRealtime({ socket: s, getActiveCrewId, sink, joinRoom: true });
    });
    act(() => useLiveLocationStore.getState().beginShare('c1', new Date(Date.now() + 600_000).toISOString(), false));
    expect(useLiveLocationStore.getState().sharingCrewId).toBe('c1');
    socket.emit.mockClear();

    act(() => useCrewStore.setState({ activeCrew: { id: 'c2' } } as never));

    expect(socket.emit).toHaveBeenCalledWith('location:stop', { _v: 1, crewId: 'c1' });
    expect(socket.emit).toHaveBeenCalledWith('leave:crew', { _v: 1, crewId: 'c1' });
    expect(socket.emit).toHaveBeenCalledWith('join:crew', { _v: 1, crewId: 'c2', profileDelta: true }, expect.any(Function));
    expect(socket.emit).not.toHaveBeenCalledWith('location:share', expect.anything(), expect.anything());
    expect(stopWatching).toHaveBeenCalledTimes(1);
    expect(useLiveLocationStore.getState()).toMatchObject({ crewId: 'c2', sharingCrewId: null, shareIntent: null });
  });
});

// A first pick, or creating or joining a crew, gives a new user the festival profile that join:festival needs.
describe('a crew opens or a profile appears after the festival join failed', () => {
  /** Keeps every listener per event, because the store sync and the crew hook share this socket. */
  class SharedSocket extends FakeSocket {
    connected = true;
    active = true;
    listeners: [string, Handler][] = [];
    on = vi.fn((event: string, fn: Handler) => void this.listeners.push([event, fn]));
    off = vi.fn((event: string, fn: Handler) => {
      this.listeners = this.listeners.filter(([e, f]) => e !== event || f !== fn);
    });
    connect = vi.fn(() => void (this.active = true));
    fire(event: string, ...args: unknown[]) {
      if (event === 'connect' || event === 'disconnect') this.connected = event === 'connect';
      act(() => this.listeners.filter(([e]) => e === event).forEach(([, fn]) => (fn as (...a: unknown[]) => void)(...args)));
    }
    serverDrop() {
      this.active = false;
      this.fire('disconnect', 'io server disconnect');
    }
    joins = () => this.emit.mock.calls.filter(([event]) => event === 'join:festival');
    ackJoin(ok: boolean) {
      act(() => this.joins().at(-1)![3](ok ? { ok } : { ok, code: 'NOT_A_MEMBER' }));
    }
  }

  const openCrew = (id: string | null) => act(() => useCrewStore.setState({ activeCrew: id && { id } } as never));
  const setProfile = (id: string | null) =>
    act(() => useFestivalDataStore.setState({ currentProfile: id && { id, festivalId: 'f1' } } as never));
  const mountShared = (joinFestival = true) => {
    const shared = new SharedSocket();
    const s = shared as unknown as Socket;
    const getActiveCrewId = () => useCrewStore.getState().activeCrew?.id ?? null;
    const sink = createStoreSink(useCrewStore, useLiveLocationStore);
    renderHook(() => {
      useCrewRealtime({ socket: s, getActiveCrewId, sink, joinRoom: true });
      useRealtimeStoreSync({ socket: s, joinFestival });
    });
    return shared;
  };

  beforeEach(() => {
    useLiveLocationStore.setState({ loadActiveSos: vi.fn().mockResolvedValue(undefined) });
    useCrewStore.setState({ activeCrew: null });
    useFestivalDataStore.setState({ currentProfile: null });
  });
  afterEach(() => useFestivalDataStore.setState({ currentProfile: null }));

  it('reconnects a dropped socket when a first pick makes the profile, with no crew open', () => {
    const shared = mountShared();
    shared.ackJoin(false);
    shared.serverDrop();
    setProfile('p1');
    expect(shared.connect).toHaveBeenCalledTimes(1);
    shared.fire('connect');
    expect(shared.joins()).toHaveLength(2);
  });

  it('joins again on the live socket when the profile appears before or after the refusal', () => {
    const before = mountShared();
    setProfile('p1');
    expect(before.joins()).toHaveLength(1);
    before.ackJoin(false);
    before.ackJoin(false);
    expect(before.joins()).toHaveLength(2);

    setProfile(null);
    const after = mountShared();
    after.ackJoin(false);
    setProfile('p1');
    expect(after.joins()).toHaveLength(2);
    expect(after.connect).not.toHaveBeenCalled();
  });

  it('tries again when the real profile replaces the placeholder of an offline join', () => {
    const shared = mountShared();
    setProfile('placeholder');
    shared.ackJoin(false);
    shared.ackJoin(false);
    shared.serverDrop();
    setProfile('p1');
    expect(shared.connect).toHaveBeenCalledTimes(1);
  });

  it('does not join again when a joined user gets a new copy of the same profile', () => {
    const shared = mountShared();
    setProfile('p1');
    shared.ackJoin(true);
    shared.serverDrop();
    setProfile('p1');
    expect(shared.joins()).toHaveLength(1);
    expect(shared.connect).not.toHaveBeenCalled();
  });

  it('reconnects a socket the server dropped, then joins the festival and crew rooms', () => {
    const shared = mountShared();
    shared.ackJoin(false);
    shared.serverDrop();
    openCrew('c1');
    expect(shared.connect).toHaveBeenCalledTimes(1);

    shared.emit.mockClear();
    shared.fire('connect');
    expect(shared.joins()).toHaveLength(1);
    expect(shared.emit).toHaveBeenCalledWith('join:crew', { _v: 1, crewId: 'c1', profileDelta: true }, expect.any(Function));
  });

  it('joins again on the live socket before the server drops it', () => {
    const shared = mountShared();
    shared.ackJoin(false);
    openCrew('c1');
    expect(shared.joins()).toHaveLength(2);
    expect(shared.connect).not.toHaveBeenCalled();
  });

  it('joins again once when the refusal arrives after the crew opened', () => {
    const shared = mountShared();
    openCrew('c1');
    expect(shared.joins()).toHaveLength(1);
    shared.ackJoin(false);
    shared.ackJoin(false);
    expect(shared.joins()).toHaveLength(2);
  });

  it('reconnects after the server ended a joined socket, as when the profile was deleted', () => {
    const shared = mountShared();
    shared.ackJoin(true);
    shared.serverDrop();
    openCrew('c1');
    expect(shared.connect).toHaveBeenCalledTimes(1);
  });

  it('does not join again on a normal crew switch, or while socket.io already retries', () => {
    const shared = mountShared();
    shared.ackJoin(true);
    openCrew('c1');
    openCrew('c2');
    shared.fire('disconnect', 'transport close');
    openCrew('c3');
    expect(shared.joins()).toHaveLength(1);
    expect(shared.connect).not.toHaveBeenCalled();
  });

  it('leaves the socket alone when another hook owns the festival room', () => {
    const shared = mountShared(false);
    shared.serverDrop();
    openCrew('c1');
    expect(shared.connect).not.toHaveBeenCalled();
  });
});

describe('useRealtimeStoreSync: festival:created', () => {
  it('reloads the festival picker list', () => {
    mount();
    socket.fire('festival:created', { id: 'f9', name: 'New' });
    socket.fire('festival:created', { id: 'f10', name: 'Newer' });
    expect(loadFestivals).not.toHaveBeenCalled();
    flush();
    expect(loadFestivals).toHaveBeenCalledTimes(1);
  });
});
