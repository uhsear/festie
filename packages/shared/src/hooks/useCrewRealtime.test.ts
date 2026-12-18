// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCrewRealtime } from './useCrewRealtime';
import { useCrewStore } from '../stores/crewStore';
import type { Socket } from '../services/socket';
import type { CrewRealtimeSink } from '../realtime/crewRealtimeSink';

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
  return { socket, fire: (event: string, data?: unknown) => handlers[event]?.(data) };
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

describe('useCrewRealtime photo album', () => {
  it('applies a crew:photo-album-updated event to the open crew', () => {
    useCrewStore.setState({ activeCrew: { id: 'c1', photoAlbumUrl: null } as never, crews: [] });
    const { fire } = render(true);
    act(() => fire('crew:photo-album-updated', { crewId: 'c1', photoAlbumUrl: 'https://photos.example/a' }));
    expect(useCrewStore.getState().activeCrew?.photoAlbumUrl).toBe('https://photos.example/a');
  });
});
