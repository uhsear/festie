import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useOffline } from '../useOffline';
import { useUIStore } from '../../stores/uiStore';

function resetStore() {
  useUIStore.setState({
    offlineMode: false,
    pendingSync: 0,
  });
}

describe('useOffline hook', () => {
  beforeEach(() => {
    resetStore();
    localStorage.clear();
    // Ensure navigator.onLine starts as true
    Object.defineProperty(navigator, 'onLine', { writable: true, value: true });
  });

  it('leaves the store online when online', () => {
    renderHook(() => useOffline());
    expect(useUIStore.getState().offlineMode).toBe(false);
  });

  it('does not re-render its host when pendingSync changes', () => {
    let renders = 0;
    renderHook(() => {
      renders += 1;
      useOffline();
    });
    const before = renders;
    act(() => useUIStore.setState({ pendingSync: 3 }));
    expect(renders).toBe(before);
  });

  it('responds to online event', () => {
    Object.defineProperty(navigator, 'onLine', { writable: true, value: false });
    renderHook(() => useOffline());
    expect(useUIStore.getState().offlineMode).toBe(true);

    act(() => {
      Object.defineProperty(navigator, 'onLine', { writable: true, value: true });
      window.dispatchEvent(new Event('online'));
    });
    expect(useUIStore.getState().offlineMode).toBe(false);
  });

  it('responds to offline event', () => {
    renderHook(() => useOffline());
    expect(useUIStore.getState().offlineMode).toBe(false);

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(useUIStore.getState().offlineMode).toBe(true);
  });

  it('seeds offlineMode from navigator.onLine on cold-start mount (no event)', () => {
    // Festival case: the page loads while already offline, so no 'offline' event
    // ever fires. The hook must still flip the store offline on mount.
    Object.defineProperty(navigator, 'onLine', { writable: true, value: false });
    expect(useUIStore.getState().offlineMode).toBe(false);
    renderHook(() => useOffline());
    expect(useUIStore.getState().offlineMode).toBe(true);
  });

  it('seeds offlineMode=false on cold-start mount when online', () => {
    useUIStore.setState({ offlineMode: true }); // stale from a previous session
    renderHook(() => useOffline());
    expect(useUIStore.getState().offlineMode).toBe(false);
  });

  it('sets offlineMode in store on offline event', () => {
    renderHook(() => useOffline());
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(useUIStore.getState().offlineMode).toBe(true);
  });

  it('clears offlineMode in store on online event', () => {
    useUIStore.setState({ offlineMode: true });
    renderHook(() => useOffline());
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(useUIStore.getState().offlineMode).toBe(false);
  });

  it('cleans up event listeners on unmount', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useOffline());
    unmount();
    const calls = removeSpy.mock.calls.map((c) => c[0]);
    expect(calls).toContain('online');
    expect(calls).toContain('offline');
    removeSpy.mockRestore();
  });
});
