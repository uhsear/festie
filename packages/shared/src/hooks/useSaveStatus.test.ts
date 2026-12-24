import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSaveStatus } from './useSaveStatus';
import { useAuthStore } from '../stores/authStore';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { SAVED_CHIP_MS } from '../utils/saveStatus';
import { useUIStore } from '../stores/uiStore';

vi.mock('../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

describe('useSaveStatus', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: null });
    useUIStore.setState({ offlineMode: false, pendingSync: 0, failedSync: [] });
    useFestivalDataStore.setState({ pickSync: {}, savesInFlight: 0, lastSavedAt: null });
  });

  it('renders nothing before any write', () => {
    const { result } = renderHook(() => useSaveStatus());
    expect(result.current).toBeNull();
  });

  it('counts only failed pick entries', () => {
    useFestivalDataStore.setState({ pickSync: { a: { state: 'queued', priority: 'must' } }, lastSavedAt: Date.now() });
    const { result, rerender } = renderHook(() => useSaveStatus());
    expect(result.current?.kind).toBe('saved');

    useFestivalDataStore.setState({ pickSync: { a: { state: 'failed', priority: 'must' } } });
    rerender();
    expect(result.current).toEqual({ kind: 'failed', label: 'Not saved' });
  });

  it('drops "Saved" after the chip window without another store change', () => {
    vi.useFakeTimers();
    try {
      useFestivalDataStore.setState({ lastSavedAt: Date.now() });
      const { result } = renderHook(() => useSaveStatus());
      expect(result.current?.kind).toBe('saved');
      act(() => {
        vi.advanceTimersByTime(SAVED_CHIP_MS + 1);
      });
      expect(result.current).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads offline and pending sync from the UI store', () => {
    useAuthStore.setState({ user: { id: 'u1' } } as never);
    useUIStore.setState({ offlineMode: true, pendingSync: 1 });
    const { result } = renderHook(() => useSaveStatus());
    expect(result.current).toEqual({ kind: 'offline', label: 'Offline, will sync' });
  });

  it.each([false, true])('claims no sync for changes that wait for a sign-in (offline: %s)', (offlineMode) => {
    useAuthStore.setState({ user: { id: 'u1' } } as never);
    useUIStore.setState({ offlineMode, pendingSync: 3 });
    const { result } = renderHook(() => useSaveStatus());
    expect(result.current?.kind).toBe(offlineMode ? 'offline' : 'syncing');

    act(() => void useAuthStore.setState({ user: null }));
    expect(result.current).toBeNull();
  });
});
