// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCrewRealtime } from './useCrewRealtime';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { useModerationStore } from '../stores/moderationStore';
import { useUIStore } from '../stores/uiStore';
import { api, ApiClientError } from '../services/api';
import { clearCrewSos } from '../services/sos';
import type { Socket } from '../services/socket';
import { createStoreSink, type CrewRealtimeSink } from '../realtime/crewRealtimeSink';
import type { PeerLocation } from '../types';

function makeFakeSocket(connected: boolean) {
  const handlers: Record<string, (data?: unknown) => void> = {};
  const socket = {
    connected,
    on: (event: string, fn: (data?: unknown) => void) => {
      handlers[event] = fn;
    },
    off: (event: string) => {
      delete handlers[event];
    },
    emit: vi.fn(),
  } as unknown as Socket;
  return { socket, handlers, fire: (event: string, data?: unknown) => handlers[event]?.(data) };
}

function render(connected: boolean) {
  const fake = makeFakeSocket(connected);
  const sink = { onSosResync: vi.fn(), onReconnectResync: vi.fn() } as unknown as CrewRealtimeSink;
  renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink }));
  return { fire: fake.fire, sink };
}

describe('useCrewRealtime reconnect resync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const settle = () => act(() => void vi.advanceTimersByTime(300));

  it('the first connect re-reads SOS only; a second connect also resyncs the crew', () => {
    const { fire, sink } = render(false);

    fire('connect');
    expect(sink.onSosResync).toHaveBeenCalledTimes(1);
    expect(sink.onReconnectResync).not.toHaveBeenCalled();

    fire('connect');
    settle();
    expect(sink.onSosResync).toHaveBeenCalledTimes(2);
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
    expect(sink.onReconnectResync).toHaveBeenCalledWith('c1');
  });

  it('a connect on a socket that was already connected when the hook mounted is a reconnect', () => {
    const { fire, sink } = render(true);
    fire('connect');
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledWith('c1');
  });
});

describe('useCrewRealtime hidden tab reconnect', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  const settle = () => act(() => void vi.advanceTimersByTime(300));
  const setVisibility = (state: 'visible' | 'hidden') => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
  };

  it('a hidden reconnect re-reads SOS and rejoins at once but defers the crew resync', () => {
    const { fire, sink } = render(true);
    setVisibility('hidden');
    fire('connect');
    settle();
    expect(sink.onSosResync).toHaveBeenCalledWith('c1');
    expect(sink.onReconnectResync).not.toHaveBeenCalled();

    setVisibility('visible');
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
    expect(sink.onReconnectResync).toHaveBeenCalledWith('c1');

    setVisibility('hidden');
    setVisibility('visible');
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
  });

  it('a visible reconnect resyncs without waiting', () => {
    const { fire, sink } = render(true);
    fire('connect');
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
  });
});

describe('useCrewRealtime reconnect resync cost', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const settle = () => act(() => void vi.advanceTimersByTime(300));

  it('one reconnect issues one SOS resync, one crew resync and one room join', () => {
    const fake = makeFakeSocket(true);
    const sink = { onSosResync: vi.fn(), onReconnectResync: vi.fn() } as unknown as CrewRealtimeSink;
    renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink }));
    vi.mocked(fake.socket.emit).mockClear();
    fake.fire('connect');
    settle();
    expect(sink.onSosResync).toHaveBeenCalledTimes(1);
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
    expect(sink.onReconnectResync).toHaveBeenCalledWith('c1');
    expect(fake.socket.emit).toHaveBeenCalledWith('join:crew', { _v: 1, crewId: 'c1', profileDelta: true }, expect.any(Function));
  });

  it('three flaps inside 300 ms resync the crew lists once, and still rejoin and re-read SOS each time', () => {
    const fake = makeFakeSocket(true);
    const sink = { onSosResync: vi.fn(), onReconnectResync: vi.fn() } as unknown as CrewRealtimeSink;
    renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink }));
    vi.mocked(fake.socket.emit).mockClear();
    for (let i = 0; i < 3; i++) {
      fake.fire('connect');
      act(() => void vi.advanceTimersByTime(50));
    }
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
    expect(sink.onSosResync).toHaveBeenCalledTimes(3);
    expect(vi.mocked(fake.socket.emit).mock.calls.filter((c) => c[0] === 'join:crew')).toHaveLength(3);
  });

  it('a second reconnect after the window resyncs again', () => {
    const { fire, sink } = render(true);
    fire('connect');
    settle();
    fire('connect');
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(2);
  });

  it('unmounting before the window ends drops the pending resync', () => {
    const fake = makeFakeSocket(true);
    const sink = { onSosResync: vi.fn(), onReconnectResync: vi.fn() } as unknown as CrewRealtimeSink;
    const { unmount } = renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink }));
    fake.fire('connect');
    unmount();
    settle();
    expect(sink.onReconnectResync).not.toHaveBeenCalled();
  });
});

describe('useCrewRealtime: the lists after offline changes', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    useUIStore.setState({ offlineMode: false, pendingSync: 0, failedSync: [] });
    vi.useRealTimers();
  });
  const settle = () => act(() => void vi.advanceTimersByTime(300));
  const ui = (state: Partial<ReturnType<typeof useUIStore.getState>>) => act(() => useUIStore.setState(state));
  const refused = (clientId: string) =>
    ({ clientId, label: 'Take a seat', method: 'POST', url: '/crews/c1/rides/r1/seat', error: 'This ride is full.', at: 1 });

  it('reads the lists once the queue is empty, when the socket came back while changes still waited', () => {
    const fake = makeFakeSocket(true);
    const loaders = Object.fromEntries(
      ['loadMeetingPoints', 'loadPolls', 'loadExpenses', 'loadPacking', 'loadRides', 'loadActivity', 'loadStatuses'].map((k) => [
        k,
        vi.fn().mockResolvedValue(undefined),
      ]),
    );
    const sink = createStoreSink({ getState: () => ({ activeCrew: { id: 'c1' }, ...loaders }) } as never);
    renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink }));
    ui({ pendingSync: 2 });
    fake.fire('connect');
    settle();
    ui({ pendingSync: 1 });
    settle();
    expect(loaders.loadRides).not.toHaveBeenCalled();
    ui({ pendingSync: 0 });
    settle();
    for (const load of Object.values(loaders)) expect(load).toHaveBeenCalledTimes(1);
  });

  it('reads the lists once after refused changes, with no socket reconnect', () => {
    const { sink } = render(true);
    ui({ pendingSync: 2 });
    // The phone empties the queue before it lists the refusal; the web does the opposite.
    ui({ pendingSync: 0 });
    ui({ failedSync: [refused('a')] });
    ui({ failedSync: [refused('a'), refused('b')] });
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
    expect(sink.onReconnectResync).toHaveBeenCalledWith('c1');
  });

  it('waits for signal when a change is given up while offline', () => {
    const { sink } = render(true);
    ui({ offlineMode: true, failedSync: [refused('a')] });
    settle();
    expect(sink.onReconnectResync).not.toHaveBeenCalled();
    ui({ offlineMode: false });
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
  });

  it('reads nothing when every change was sent, or when a refusal is dismissed', () => {
    const { sink } = render(true);
    ui({ pendingSync: 1 });
    ui({ pendingSync: 0 });
    settle();
    expect(sink.onReconnectResync).not.toHaveBeenCalled();
    ui({ failedSync: [refused('a')] });
    settle();
    ui({ failedSync: [] });
    settle();
    expect(sink.onReconnectResync).toHaveBeenCalledTimes(1);
  });
});

describe('useCrewRealtime: a crewmate ends my SOS', () => {
  const clear = (userId: string, clearedById?: string) => ({ _v: 1, crewId: 'c1', userId, clearedBy: 'Riley', clearedById, clearedAt: 'x' });
  let onSosNotice: ReturnType<typeof vi.fn<(message: string | null) => void>>;
  let fire: ReturnType<typeof makeFakeSocket>['fire'];

  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'me' } as never });
    useLiveLocationStore.getState().reset();
    for (const userId of ['me', 'friend']) {
      useLiveLocationStore.getState().applySos({ crewId: 'c1', userId, username: userId, raisedAt: '2026-06-06T12:00:00.000Z' });
    }
    const fake = makeFakeSocket(true);
    fire = fake.fire;
    onSosNotice = vi.fn();
    const sink = { onSosRaised: vi.fn(), onSosCleared: (_c: string, id: string) => useLiveLocationStore.getState().clearSos(id) } as unknown as CrewRealtimeSink;
    renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink, onSosNotice }));
  });
  afterEach(() => {
    useLiveLocationStore.getState().reset();
    useAuthStore.setState({ user: null });
  });

  it('tells me once, by name, and still clears the alert', () => {
    fire('sos:cleared', clear('me', 'riley'));
    fire('sos:cleared', clear('me', 'riley'));
    expect(onSosNotice).toHaveBeenCalledTimes(1);
    expect(onSosNotice.mock.calls[0]![0]).toBe('Riley marked your SOS resolved. If you still need help, send it again.');
    expect(Object.keys(useLiveLocationStore.getState().sosByUser)).toEqual(['friend']);
  });

  it('takes the notice away when my new SOS is up, not for a new SOS of someone else', () => {
    const raised = (userId: string) => ({ _v: 1, crewId: 'c1', userId, username: userId, activityId: '', raisedAt: '2026-06-06T12:05:00.000Z' });
    fire('sos:raised', raised('friend'));
    expect(onSosNotice).not.toHaveBeenCalled();
    fire('sos:raised', raised('me'));
    expect(onSosNotice.mock.calls).toEqual([[null]]);
  });

  it.each([
    ['I cleared it, here or on another device', clear('me', 'me')],
    ['it was the SOS of someone else', clear('friend', 'riley')],
    ['an older server does not say who cleared it', clear('me')],
  ])('stays silent when %s', (_name, payload) => {
    fire('sos:cleared', payload);
    expect(onSosNotice).not.toHaveBeenCalled();
    expect(useLiveLocationStore.getState().sosByUser).not.toHaveProperty(payload.userId);
  });
});

describe('useCrewRealtime: my SOS ended while I was away', () => {
  const own = (raisedAt = '2026-06-06T12:00:00.000Z') => ({ crewId: 'c1', userId: 'me', username: 'me', raisedAt });
  const clearedByRiley = { _v: 1, crewId: 'c1', userId: 'me', clearedBy: 'Riley', clearedById: 'riley', clearedAt: 'x' };
  const gone = ['Your SOS is no longer showing to your crew. If you still need help, send it again.', 'Your SOS has ended'];
  const store = () => useLiveLocationStore.getState();
  const flush = () => new Promise((resolve) => setTimeout(resolve));
  let onSosNotice: ReturnType<typeof vi.fn<(message: string | null, title?: string) => void>>;
  let fire: ReturnType<typeof makeFakeSocket>['fire'];
  let lists: { resolve: (sos: unknown[]) => void; reject: (err: Error) => void }[];

  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'me' } as never });
    store().reset();
    store().setActiveCrew('c1');
    store().applySos(own());
    lists = [];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(api, 'get').mockImplementation((url: string) =>
      url === '/crews/c1/sos'
        ? new Promise((resolve, reject) => lists.push({ resolve: (sos) => resolve({ sos } as never), reject }))
        : Promise.reject(new Error('not mocked')),
    );
    const fake = makeFakeSocket(false);
    fire = fake.fire;
    onSosNotice = vi.fn();
    const sink = createStoreSink(useCrewStore, useLiveLocationStore);
    renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink, onSosNotice }));
    fire('connect');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    store().reset();
    useAuthStore.setState({ user: null });
  });

  it('tells me once when the list no longer holds it, also when two loads run together', async () => {
    void store().loadActiveSos('c1');
    lists[0]!.resolve([]);
    lists[1]!.resolve([]);
    await flush();
    fire('sos:cleared', clearedByRiley);
    expect(onSosNotice.mock.calls).toEqual([gone]);
  });

  it('does not bring it back from an older list, so the next list gives no second notice', async () => {
    fire('sos:cleared', clearedByRiley);
    lists[0]!.resolve([own()]);
    await flush();
    expect(store().sosByUser).toEqual({});
    fire('connect');
    lists[1]!.resolve([]);
    await flush();
    expect(onSosNotice).toHaveBeenCalledTimes(1);
  });

  it('stays silent when the load fails', async () => {
    lists[0]!.reject(new Error('offline'));
    await flush();
    expect(onSosNotice).not.toHaveBeenCalled();
    expect(store().sosByUser).toHaveProperty('me');
  });

  it('stays silent after a crew switch during the load', async () => {
    store().setActiveCrew('c2');
    lists[0]!.resolve([]);
    await flush();
    expect(onSosNotice).not.toHaveBeenCalled();
  });

  it('stays silent when the list still holds it, or holds a newer one of mine', async () => {
    lists[0]!.resolve([own()]);
    await flush();
    fire('connect');
    lists[1]!.resolve([own('2026-06-06T12:30:00.000Z')]);
    await flush();
    expect(onSosNotice).not.toHaveBeenCalled();
  });

  // The fixture dates lie far behind this device's clock, as they do on a phone with a fast clock.
  it('keeps a new SOS of mine that went out during the load', async () => {
    store().applySos(own('2026-06-06T12:30:00.000Z'));
    lists[0]!.resolve([]);
    await flush();
    expect(onSosNotice).not.toHaveBeenCalled();
    expect(store().sosByUser['me']?.raisedAt).toBe('2026-06-06T12:30:00.000Z');
  });

  it.each([
    ['answered', () => Promise.resolve({})],
    ['lost its answer', () => Promise.reject(new ApiClientError('x', 0, undefined, undefined, true))],
  ])('stays silent for my own clear when the list lands first and the clear %s', async (_name, answer) => {
    let finish = () => {};
    vi.spyOn(api, 'post').mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)).then(answer) as never);
    const clearing = clearCrewSos('c1', 'me');
    lists[0]!.resolve([]);
    await flush();
    finish();
    await expect(clearing).resolves.toBeUndefined();
    expect(onSosNotice).not.toHaveBeenCalled();
    expect(store().sosByUser).toEqual({});
  });

  it('stays silent when my own clear was answered before the list', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({});
    await clearCrewSos('c1', 'me');
    lists[0]!.resolve([]);
    await flush();
    expect(onSosNotice).not.toHaveBeenCalled();
  });

  it('takes the notice away when only the list tells that my new SOS is up', async () => {
    lists[0]!.resolve([]);
    await flush();
    fire('connect');
    lists[1]!.resolve([own('2026-06-06T12:30:00.000Z')]);
    await flush();
    expect(onSosNotice.mock.calls).toEqual([gone, [null]]);
  });
});

describe('useCrewRealtime: a person I blocked', () => {
  const position = { lat: 41.88, lng: -87.62, accuracy: 11 };
  const located = { _v: 1, crewId: 'c1', userId: 'bad', position };

  function mount() {
    useModerationStore.setState({ blockedUserIds: ['bad'] });
    const fake = makeFakeSocket(true);
    const sink = createStoreSink(useCrewStore, useLiveLocationStore);
    renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink }));
    return fake.fire;
  }
  const store = () => useLiveLocationStore.getState();

  beforeEach(() => store().reset());
  afterEach(() => {
    store().reset();
    useModerationStore.setState({ blockedUserIds: [] });
  });

  it('shows where their SOS is while it runs, and no live position', () => {
    const fire = mount();
    fire('sos:raised', { _v: 1, crewId: 'c1', userId: 'bad', username: 'ben', raisedAt: '2026-06-06T12:00:00.000Z' });
    fire('sos:location', located);
    fire('location:peer-update', { _v: 1, crewId: 'c1', userId: 'bad', username: 'ben', lat: 1, lng: 2, capturedAt: '2026-06-06T12:00:00.000Z', serverAt: '2026-06-06T12:00:00.000Z' });
    expect(store().sosByUser.bad?.position).toEqual(position);
    expect(store().peers).toEqual({});
  });

  it('keeps nothing of a position that comes without a running SOS', () => {
    const fire = mount();
    fire('sos:location', located);
    fire('sos:raised', { _v: 1, crewId: 'c1', userId: 'bad', username: 'ben', raisedAt: '2026-06-06T12:00:00.000Z' });
    fire('sos:cleared', { _v: 1, crewId: 'c1', userId: 'bad', clearedBy: 'ben' });
    fire('sos:location', located);
    expect(store().sosByUser).toEqual({});
    expect(store().peers).toEqual({});
  });
});

describe('useCrewRealtime crew room join', () => {
  it('joins the room as soon as a crew opens, without waiting for another render', () => {
    useCrewStore.setState({ activeCrew: null });
    const fake = makeFakeSocket(true);
    const sink = { onSosResync: vi.fn(), onReconnectResync: vi.fn() } as unknown as CrewRealtimeSink;
    renderHook(() =>
      useCrewRealtime({
        socket: fake.socket,
        getActiveCrewId: () => useCrewStore.getState().activeCrew?.id ?? null,
        sink,
      }),
    );
    expect(fake.socket.emit).not.toHaveBeenCalledWith('join:crew', expect.anything(), expect.anything());

    act(() => {
      useCrewStore.setState({ activeCrew: { id: 'c2' } as never });
    });
    expect(fake.socket.emit).toHaveBeenCalledWith('join:crew', { _v: 1, crewId: 'c2', profileDelta: true }, expect.any(Function));
  });
});

describe('useCrewRealtime live-location snapshot', () => {
  type Ack = (res?: unknown) => void;
  const T1 = '2026-06-01T20:00:00.000Z';
  const T2 = '2026-06-01T20:00:10.000Z';
  const peer = (userId: string, serverAt = T1, crewId = 'c1') => ({
    _v: 1, crewId, userId, username: userId, lat: 1, lng: 2, capturedAt: serverAt, serverAt,
  });

  function mount() {
    const fake = makeFakeSocket(true);
    const live = useLiveLocationStore.getState();
    const sink = {
      onLocationPeerUpdate: vi.fn((_crewId: string, p: PeerLocation) => live.applyPeerUpdate(p)),
      onLocationPeerStopped: vi.fn((_crewId: string, userId: string) => live.removePeer(userId)),
    } as unknown as CrewRealtimeSink;
    let crewId = 'c1';
    const { unmount } = renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => crewId, sink }));
    const calls = (event: string) => vi.mocked(fake.socket.emit).mock.calls.filter((c) => c[0] === event);
    const ack = (event: string, res?: unknown) => (calls(event).at(-1)?.[2] as Ack)(res);
    return { fire: fake.fire, sink, unmount, calls, ack, switchCrew: (id: string) => void (crewId = id) };
  }
  const shown = () => Object.keys(useLiveLocationStore.getState().peers);

  beforeEach(() => useLiveLocationStore.getState().reset());
  afterEach(() => {
    useLiveLocationStore.getState().reset();
    useModerationStore.setState({ blockedUserIds: [] });
    useAuthStore.setState({ user: null });
  });

  it('asks for the snapshot once the room join succeeds and shows each peer', () => {
    const { ack, calls } = mount();
    expect(calls('location:sync')).toHaveLength(0);
    ack('join:crew', { ok: true, crewId: 'c1' });
    expect(calls('location:sync')).toEqual([['location:sync', { _v: 1, crewId: 'c1' }, expect.any(Function)]]);
    ack('location:sync', { ok: true, peers: [peer('u1'), peer('u2')] });
    expect(shown()).toEqual(['u1', 'u2']);
  });

  it('asks again after a reconnect', () => {
    const { fire, ack, calls } = mount();
    fire('connect');
    ack('join:crew', { ok: true, crewId: 'c1' });
    expect(calls('location:sync')).toHaveLength(1);
  });

  it('never replaces a live fix that is equal or newer, and replaces an older one', () => {
    const { fire, ack, sink } = mount();
    ack('join:crew', { ok: true });
    fire('location:peer-update', peer('newer', T2));
    fire('location:peer-update', peer('equal', T1));
    fire('location:peer-update', peer('older', T1));
    vi.mocked(sink.onLocationPeerUpdate).mockClear();
    ack('location:sync', { ok: true, peers: [peer('newer', T1), peer('equal', T1), peer('older', T2)] });
    expect(vi.mocked(sink.onLocationPeerUpdate).mock.calls.map(([, p]) => p.userId)).toEqual(['older']);
    expect(useLiveLocationStore.getState().peers.newer?.serverAt).toBe(T2);
  });

  it('skips a blocked peer, the user, and a peer of another crew', () => {
    useModerationStore.setState({ blockedUserIds: ['bad'] });
    const { ack } = mount();
    useAuthStore.setState({ user: { id: 'me' } as never });
    ack('join:crew', { ok: true });
    ack('location:sync', { ok: true, peers: [peer('bad'), peer('me'), peer('other', T1, 'c9'), peer('ok')] });
    expect(shown()).toEqual(['ok']);
  });

  it('skips a peer who stopped sharing while the request was pending', () => {
    const { fire, ack } = mount();
    // A stop before the request does not count: the server had already dropped that position.
    fire('location:peer-stopped', { _v: 1, crewId: 'c1', userId: 'back', reason: 'stop' });
    ack('join:crew', { ok: true });
    fire('location:peer-stopped', { _v: 1, crewId: 'c1', userId: 'gone', reason: 'stop' });
    ack('location:sync', { ok: true, peers: [peer('gone'), peer('back')] });
    expect(shown()).toEqual(['back']);
  });

  it.each([[undefined], [{}], [{ ok: false, code: 'NOT_A_MEMBER' }]])('sends no request after a failed join (%j)', (res) => {
    const { ack, calls } = mount();
    ack('join:crew', res);
    expect(calls('location:sync')).toHaveLength(0);
  });

  it.each([[undefined], [{}], [{ ok: true }], [{ ok: false, code: 'RATE_LIMITED', peers: [] }]])(
    'accepts an answer without peers and does not retry (%j)',
    (res) => {
      const { ack, calls } = mount();
      ack('join:crew', { ok: true });
      ack('location:sync', res);
      expect(shown()).toEqual([]);
      expect(calls('location:sync')).toHaveLength(1);
    },
  );

  it('ignores a join answer that arrives after unmount or after a crew switch', () => {
    const first = mount();
    first.unmount();
    first.ack('join:crew', { ok: true });
    expect(first.calls('location:sync')).toHaveLength(0);

    const second = mount();
    second.switchCrew('c2');
    second.ack('join:crew', { ok: true });
    expect(second.calls('location:sync')).toHaveLength(0);
  });

  it('ignores a snapshot that arrives after unmount', () => {
    const { ack, unmount } = mount();
    ack('join:crew', { ok: true });
    unmount();
    ack('location:sync', { ok: true, peers: [peer('u1')] });
    expect(shown()).toEqual([]);
  });
});

it('useCrewRealtime removes every socket handler when it unmounts', () => {
  const { socket, handlers } = makeFakeSocket(true);
  const { unmount } = renderHook(() =>
    useCrewRealtime({ socket, getActiveCrewId: () => 'c1', sink: {} as CrewRealtimeSink }),
  );
  expect(Object.keys(handlers)).toContain('crew:member-joined');
  unmount();
  expect(Object.keys(handlers)).toEqual([]);
});

describe('useCrewRealtime member removal', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function mount() {
    const fake = makeFakeSocket(true);
    const sink = { onRidesChanged: vi.fn(), onExpensesChanged: vi.fn() } as unknown as CrewRealtimeSink;
    renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => 'c1', sink }));
    return { fire: fake.fire, sink };
  }
  const settle = () => act(() => void vi.advanceTimersByTime(300));

  it.each(['crew:member-left', 'crew:member-kicked'])('%s reloads the rides and expenses of the open crew once', (event) => {
    const { fire, sink } = mount();
    fire(event, { crewId: 'c9', userId: 'u2' });
    settle();
    expect(sink.onRidesChanged).not.toHaveBeenCalled();
    expect(sink.onExpensesChanged).not.toHaveBeenCalled();

    fire(event, { crewId: 'c1', userId: 'u2' });
    settle();
    expect(vi.mocked(sink.onRidesChanged).mock.calls).toEqual([['c1']]);
    expect(vi.mocked(sink.onExpensesChanged).mock.calls).toEqual([['c1', undefined]]);
  });

  it('crew:member-joined reloads the expenses, since the open balance of someone who comes back counts again', () => {
    const { fire, sink } = mount();
    fire('crew:member-joined', { crewId: 'c1', userId: 'u2' });
    settle();
    expect(vi.mocked(sink.onExpensesChanged).mock.calls).toEqual([['c1', undefined]]);
    expect(sink.onRidesChanged).not.toHaveBeenCalled();
  });

  it.each([
    ['before', ['crew:expense-added', 'crew:member-left']],
    ['after', ['crew:member-left', 'crew:expense-added']],
  ])('an expense added just %s a removal does not vouch for the reload', (_when, events) => {
    const { fire, sink } = mount();
    for (const event of events) fire(event, { crewId: 'c1', userId: 'u2', expense: { id: 'e1' } });
    settle();
    expect(vi.mocked(sink.onExpensesChanged).mock.calls).toEqual([['c1', undefined]]);
  });
});

describe('useCrewRealtime photo album', () => {
  it('applies a crew:photo-album-updated event to the open crew', () => {
    useCrewStore.setState({ activeCrew: { id: 'c1', photoAlbumUrl: null } as never, crews: [] });
    const { fire } = render(true);
    act(() => fire('crew:photo-album-updated', { crewId: 'c1', photoAlbumUrl: 'https://photos.example/a' }));
    expect(useCrewStore.getState().activeCrew?.photoAlbumUrl).toBe('https://photos.example/a');
  });
});
