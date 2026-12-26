// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useFestivalStore } from '../stores/festivalStore';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import { api } from '../services/api';
import { applyFestivalAccessRevoked } from '../realtime/revocationHandlers';

const createSocket = vi.fn();
vi.mock('../services/socket', () => ({
  createSocket: (...args: unknown[]) => createSocket(...args),
  createAuthErrorHandler: () => () => {},
}));

import { useSocket } from './useSocket';

// The socket module loads through a dynamic import, so a socket exists only after the import resolves.
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const socketCreated = (times = 1) => waitFor(() => expect(createSocket).toHaveBeenCalledTimes(times));

const fakeSocket = () => {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  return {
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => void (handlers[event] = fn)),
    off: vi.fn(),
    emit: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    connected: false,
    handlers,
  };
};

describe('useSocket', () => {
  beforeEach(() => {
    createSocket.mockReset();
    createSocket.mockImplementation(fakeSocket);
    useFestivalStore.setState({ currentFestivalId: null } as never);
  });

  it('does not open a socket without a festival to join (FND-068)', async () => {
    renderHook(() => useSocket());
    await flush();
    expect(createSocket).not.toHaveBeenCalled();
  });

  it('opens a socket once a festival is known', async () => {
    renderHook(() => useSocket('fest-1'));
    await socketCreated();
  });

  it('joins the festival room once per connect with the versioned payload and an ack', async () => {
    renderHook(() => useSocket('fest-1'));
    await socketCreated();
    const socket = createSocket.mock.results[0]!.value;
    socket.handlers.connect!();
    expect(socket.emit).toHaveBeenCalledTimes(1);
    expect(socket.emit).toHaveBeenCalledWith('join:festival', 'fest-1', { _v: 1, presenceDelta: true }, expect.any(Function));
    expect(socket.on).not.toHaveBeenCalledWith('presence:update', expect.anything());
  });

  it('opens no socket for a signed-in non-member, and one once a profile exists', async () => {
    useAuthStore.setState({ user: { id: 'u1' } } as never);
    useFestivalDataStore.setState({ currentProfile: null } as never);
    const { rerender } = renderHook(() => useSocket('fest-1'));
    await flush();
    expect(createSocket).not.toHaveBeenCalled();

    act(() => useFestivalDataStore.setState({ currentProfile: { id: 'p1' } } as never));
    rerender();
    await socketCreated();
    useAuthStore.setState({ user: null } as never);
  });

  describe('a signed-in person without a festival profile', () => {
    const joins = (socket: ReturnType<typeof fakeSocket>) => socket.emit.mock.calls.filter(([event]) => event === 'join:festival');
    const setProfile = (id: string) => act(() => useFestivalDataStore.setState({ currentProfile: { id } } as never));
    const mountLoaded = async () => {
      const { unmount } = renderHook(() => useSocket('fest-1'));
      // During a festival switch the store still holds the other festival.
      act(() => useFestivalDataStore.setState({ _cachedFestivalId: 'fest-0' } as never));
      await flush();
      expect(createSocket).not.toHaveBeenCalled();
      act(() => useFestivalDataStore.setState({ _cachedFestivalId: 'fest-1' } as never));
      await socketCreated();
      const socket = createSocket.mock.results[0]!.value as ReturnType<typeof fakeSocket>;
      socket.connected = true;
      act(() => socket.handlers.connect!());
      return { socket, unmount };
    };

    beforeEach(() => {
      useAuthStore.setState({ user: { id: 'u1' } } as never);
      useFestivalDataStore.setState({ currentProfile: null, _cachedFestivalId: null } as never);
    });
    afterEach(() => {
      cleanup();
      useAuthStore.setState({ user: null } as never);
      useFestivalDataStore.setState({ currentProfile: null, _cachedFestivalId: null } as never);
    });

    it('is connected once the festival has loaded, and joins on the same socket when the profile appears', async () => {
      const { socket } = await mountLoaded();
      act(() => joins(socket)[0]![3]({ ok: false, code: 'NOT_A_MEMBER' }));
      expect(joins(socket)).toHaveLength(1);

      setProfile('p1');
      expect(joins(socket)).toHaveLength(2);
      act(() => joins(socket)[1]![3]({ ok: true }));
      setProfile('p1');
      expect(joins(socket)).toHaveLength(2);
      expect(createSocket).toHaveBeenCalledTimes(1);
      expect(socket.disconnect).not.toHaveBeenCalled();
    });

    it('joins again when the profile appeared before the refusal arrived', async () => {
      const { socket } = await mountLoaded();
      setProfile('p1');
      expect(joins(socket)).toHaveLength(1);
      act(() => joins(socket)[0]![3]({ ok: false, code: 'NOT_A_MEMBER' }));
      expect(joins(socket)).toHaveLength(2);
      act(() => joins(socket)[1]![3]({ ok: false, code: 'NOT_A_MEMBER' }));
      expect(joins(socket)).toHaveLength(2);
    });

    it('joins again when a person removed from the festival gets a new profile', async () => {
      useFestivalDataStore.setState({ currentFestivalId: 'fest-1', currentProfile: { id: 'p1' }, _cachedFestivalId: 'fest-1' } as never);
      renderHook(() => useSocket('fest-1'));
      await socketCreated();
      const socket = createSocket.mock.results[0]!.value as ReturnType<typeof fakeSocket>;
      socket.connected = true;
      act(() => socket.handlers.connect!());
      act(() => joins(socket)[0]![3]({ ok: true }));

      // Access to another festival ended, so this socket is still in its room.
      act(() => socket.handlers['festival:access-revoked']!({ festivalId: 'fest-0', profileId: 'p0' }));
      setProfile('p1-reloaded');
      expect(joins(socket)).toHaveLength(1);

      act(() => {
        socket.handlers['festival:access-revoked']!({ festivalId: 'fest-1', profileId: 'p1' });
        applyFestivalAccessRevoked('fest-1');
      });
      expect(useFestivalDataStore.getState().currentProfile).toBeNull();
      expect(joins(socket)).toHaveLength(1);
      setProfile('p2');
      expect(joins(socket)).toHaveLength(2);
      expect(createSocket).toHaveBeenCalledTimes(1);
    });

    it('gets a socket of their own when they sign in, or in again, on a page that is already open', async () => {
      const setUser = (user: object | null) => act(async () => useAuthStore.setState({ user } as never));
      const socketAt = (i: number) => createSocket.mock.results[i]!.value as ReturnType<typeof fakeSocket>;
      useAuthStore.setState({ user: null } as never);
      useFestivalDataStore.setState({ _cachedFestivalId: 'fest-1' } as never);
      renderHook(() => useSocket('fest-1'));
      await socketCreated();
      // The server refuses a guest, and socket.io does not retry after that.
      act(() => socketAt(0).handlers.disconnect!('io server disconnect'));

      await setUser({ id: 'u1' });
      await socketCreated(2);
      expect(socketAt(0).disconnect).toHaveBeenCalledTimes(1);
      act(() => socketAt(1).handlers.connect!());
      expect(joins(socketAt(1))).toHaveLength(1);

      // An edit of the account keeps the socket.
      await setUser({ id: 'u1', name: 'New name' });
      await flush();
      expect(createSocket).toHaveBeenCalledTimes(2);

      await setUser(null);
      await socketCreated(3);
      await setUser({ id: 'u1' });
      await socketCreated(4);
      expect(socketAt(3).disconnect).not.toHaveBeenCalled();
    });

    it('sends nothing more after the hook is gone', async () => {
      const { socket, unmount } = await mountLoaded();
      act(() => joins(socket)[0]![3]({ ok: false, code: 'NOT_A_MEMBER' }));
      unmount();
      setProfile('p1');
      expect(joins(socket)).toHaveLength(1);
    });
  });

  it('returns the live socket to the caller so listeners can attach to it', async () => {
    const { result, unmount } = renderHook(() => useSocket('fest-1'));
    await waitFor(() => expect(result.current.socket).not.toBeNull());
    expect(result.current.socket).toBe(createSocket.mock.results[0]!.value);
    unmount();
  });

  it('returns null again after the socket is torn down', async () => {
    const { result, rerender } = renderHook(() => useSocket('fest-1'));
    await waitFor(() => expect(result.current.socket).not.toBeNull());
    act(() => {
      useFestivalDataStore.setState({ currentProfile: null } as never);
      useAuthStore.setState({ user: { id: 'u1' } } as never);
    });
    rerender();
    expect(result.current.socket).toBeNull();
    useAuthStore.setState({ user: null } as never);
  });

  it('clears connected on unmount after a connect', async () => {
    const { unmount } = renderHook(() => useSocket('fest-1'));
    await socketCreated();
    act(() => createSocket.mock.results[0]!.value.handlers.connect!());
    expect(useUIStore.getState().connected).toBe(true);
    unmount();
    expect(useUIStore.getState().connected).toBe(false);
  });

  it('clears connected when the hook falls back to the no-room early return', async () => {
    const { rerender } = renderHook(() => useSocket('fest-1'));
    await socketCreated();
    act(() => createSocket.mock.results[0]!.value.handlers.connect!());
    expect(useUIStore.getState().connected).toBe(true);
    act(() => {
      useFestivalDataStore.setState({ currentProfile: null } as never);
      useAuthStore.setState({ user: { id: 'u1' } } as never);
    });
    rerender();
    expect(useUIStore.getState().connected).toBe(false);
    useAuthStore.setState({ user: null } as never);
  });

  it('clears a stale connected flag when no room is available', () => {
    useUIStore.setState({ connected: true } as never);
    renderHook(() => useSocket());
    expect(useUIStore.getState().connected).toBe(false);
  });

  it.each([
    ['a cookie-mode password change, which leaves the token alone', {}],
    ['a bearer password change, once, from the new token', { token: 't2' }],
  ])('opens a new socket after %s', async (_name, answer) => {
    useAuthStore.setState({ userToken: null } as never);
    const { unmount } = renderHook(() => useSocket('fest-1'));
    await socketCreated();
    const post = vi.spyOn(api, 'post').mockResolvedValueOnce({ success: true, ...answer });
    await act(() => useAuthStore.getState().changePassword({ currentPassword: 'o', newPassword: 'n', confirmPassword: 'n' }));
    await socketCreated(2);
    await flush();
    expect(createSocket).toHaveBeenCalledTimes(2);
    expect(createSocket.mock.results[0]!.value.disconnect).toHaveBeenCalledTimes(1);
    unmount();
    post.mockRestore();
    useAuthStore.setState({ userToken: null } as never);
  });

  it('keeps the socket when the password change fails', async () => {
    const { unmount } = renderHook(() => useSocket('fest-1'));
    await socketCreated();
    const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new Error('Wrong password'));
    await act(() =>
      useAuthStore.getState().changePassword({ currentPassword: 'o', newPassword: 'n', confirmPassword: 'n' }).catch(() => {}),
    );
    await flush();
    expect(createSocket).toHaveBeenCalledTimes(1);
    unmount();
    post.mockRestore();
  });

  it('leaves no socket when it unmounts before the socket module has loaded', async () => {
    const { unmount } = renderHook(() => useSocket('fest-1'));
    unmount();
    await flush();
    expect(createSocket).not.toHaveBeenCalled();
    expect(useUIStore.getState().connected).toBe(false);
  });

  it('opens only the latest socket when the festival changes before the module has loaded', async () => {
    const { rerender, unmount } = renderHook(({ id }) => useSocket(id), { initialProps: { id: 'fest-1' } });
    rerender({ id: 'fest-2' });
    await socketCreated();
    await flush();
    expect(createSocket).toHaveBeenCalledTimes(1);
    const socket = createSocket.mock.results[0]!.value;
    act(() => socket.handlers.connect!());
    expect(socket.emit).toHaveBeenCalledWith('join:festival', 'fest-2', expect.anything(), expect.any(Function));
    unmount();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });

  describe('after the server ends the socket', () => {
    const setVisibility = (state: DocumentVisibilityState) => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const goOnline = () => window.dispatchEvent(new Event('online'));
    const mountSocket = async () => {
      const { unmount } = renderHook(() => useSocket('fest-1'));
      await socketCreated();
      return { unmount, socket: createSocket.mock.results[0]!.value as ReturnType<typeof fakeSocket> };
    };

    beforeEach(() => {
      useAuthStore.setState({ user: { id: 'u1' } } as never);
      useFestivalDataStore.setState({ currentProfile: { id: 'p1' } } as never);
    });
    afterEach(() => {
      cleanup();
      vi.restoreAllMocks();
      useAuthStore.setState({ user: null } as never);
      useFestivalDataStore.setState({ currentProfile: null } as never);
    });

    it('connects once on the next online event, and again only after another server disconnect', async () => {
      const { socket } = await mountSocket();
      act(() => socket.handlers.disconnect!('io server disconnect'));
      expect(socket.connect).not.toHaveBeenCalled();
      goOnline();
      goOnline();
      expect(socket.connect).toHaveBeenCalledTimes(1);
      act(() => socket.handlers.disconnect!('io server disconnect'));
      goOnline();
      expect(socket.connect).toHaveBeenCalledTimes(2);
    });

    it('waits for the tab to become visible', async () => {
      const { socket } = await mountSocket();
      act(() => socket.handlers.disconnect!('io server disconnect'));
      setVisibility('hidden');
      expect(socket.connect).not.toHaveBeenCalled();
      setVisibility('visible');
      expect(socket.connect).toHaveBeenCalledTimes(1);
    });

    it('leaves a lost connection to socket.io', async () => {
      const { socket } = await mountSocket();
      act(() => socket.handlers.disconnect!('transport close'));
      goOnline();
      expect(socket.connect).not.toHaveBeenCalled();
    });

    it('never revives a socket that was torn down', async () => {
      const { socket, unmount } = await mountSocket();
      act(() => socket.handlers.disconnect!('io server disconnect'));
      unmount();
      goOnline();
      setVisibility('visible');
      expect(socket.connect).not.toHaveBeenCalled();
    });

    it('does not retry for a signed-out guest, whom the server always refuses', async () => {
      useAuthStore.setState({ user: null } as never);
      const { socket } = await mountSocket();
      act(() => socket.handlers.disconnect!('io server disconnect'));
      goOnline();
      expect(socket.connect).not.toHaveBeenCalled();
    });
  });
});
