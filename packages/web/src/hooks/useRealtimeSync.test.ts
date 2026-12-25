import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const { revocation, navigate, toast, storeSync, crewRealtime, removeToast } = vi.hoisted(() => ({
  removeToast: vi.fn(),
  crewRealtime: vi.fn(),
  revocation: vi.fn(),
  navigate: vi.fn(),
  toast: vi.fn(),
  storeSync: vi.fn(),
}));
const fakeSocket = { connected: true, on: vi.fn(), off: vi.fn(), emit: vi.fn() };

vi.mock('@festie/shared/hooks/useSocket', () => ({ useSocket: () => ({ socket: fakeSocket }) }));
vi.mock('@festie/shared/hooks/useCrewRealtime', () => ({ useCrewRealtime: crewRealtime }));
vi.mock('@festie/shared/hooks/useRealtimeSync', () => ({ useRealtimeStoreSync: storeSync }));
vi.mock('@festie/shared/hooks', () => ({ useRevocationRealtime: revocation }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast, removeToast }) }));
vi.mock('./useCrewQuerySink', () => ({ useCrewQuerySink: () => ({}) }));

import { useAuthStore } from '@festie/shared/stores/authStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useRealtimeSync } from './useRealtimeSync';

describe('useRealtimeSync (T58)', () => {
  beforeEach(() => storeSync.mockClear());

  it('binds the shared store sync to the useSocket socket and leaves the festival room to useSocket', () => {
    renderHook(() => useRealtimeSync());
    expect(storeSync).toHaveBeenCalledWith({ socket: fakeSocket });
  });

  it('does not re-render when onlineUsers changes', () => {
    let renders = 0;
    renderHook(() => {
      renders++;
      return useRealtimeSync();
    });
    const before = renders;
    act(() => useUIStore.setState({ onlineUsers: [{ id: 'u1', name: 'a', status: 'online' }] } as never));
    expect(renders).toBe(before);
  });

  it('does not re-render when the socket connects or drops', () => {
    let renders = 0;
    renderHook(() => {
      renders++;
      return useRealtimeSync();
    });
    const before = renders;
    act(() => useUIStore.getState().setConnected(true));
    act(() => useUIStore.getState().setConnected(false));
    expect(renders).toBe(before);
  });

  it('keeps the notice that a crewmate ended my SOS until I dismiss it or my new SOS is up', () => {
    toast.mockReturnValueOnce('notice');
    renderHook(() => useRealtimeSync());
    const { onSosNotice } = crewRealtime.mock.calls.at(-1)![0];
    onSosNotice('Riley marked your SOS resolved.');
    expect(toast).toHaveBeenCalledWith('Riley marked your SOS resolved.', 'warning', 0);
    expect(removeToast).not.toHaveBeenCalled();
    onSosNotice(null);
    expect(removeToast).toHaveBeenCalledWith('notice');
  });

  it.each([
    ['signs out', null],
    ['changes account', { id: 'u2' }],
  ])('takes the notice of an ended SOS away when the user %s', (_how, next) => {
    useAuthStore.setState({ user: { id: 'u1' } } as never);
    onTestFinished(() => void useAuthStore.setState({ user: null }));
    removeToast.mockClear();
    toast.mockReturnValueOnce('notice');
    renderHook(() => useRealtimeSync());
    crewRealtime.mock.calls.at(-1)![0].onSosNotice('Riley marked your SOS resolved.');
    // The same account with new details keeps it.
    act(() => void useAuthStore.setState({ user: { id: 'u1', username: 'new' } } as never));
    expect(removeToast).not.toHaveBeenCalled();
    act(() => void useAuthStore.setState({ user: next } as never));
    expect(removeToast).toHaveBeenCalledExactlyOnceWith('notice');
  });

  it('wires revocation to the socket: session revoke goes to /login, crew notice shows an info toast', () => {
    revocation.mockClear();
    renderHook(() => useRealtimeSync());
    const opts = revocation.mock.calls.at(-1)![0];
    expect(opts.socket).toBe(fakeSocket);
    opts.onSessionRevoked();
    expect(navigate).toHaveBeenCalledWith({ to: '/login' });
    opts.onCrewNotice({ message: 'You were removed' });
    expect(toast).toHaveBeenCalledWith('You were removed', 'info');
  });
});
