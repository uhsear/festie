// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useRevocationRealtime } from './useRevocationRealtime';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import type { Socket } from '../services/socket';

vi.mock('../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

function makeFakeSocket() {
  const handlers: Record<string, (data?: unknown) => void> = {};
  const socket = {
    on: (event: string, fn: (data?: unknown) => void) => {
      handlers[event] = fn;
    },
    off: (event: string) => {
      delete handlers[event];
    },
  } as unknown as Socket;
  return { socket, handlers, fire: (event: string, data?: unknown) => handlers[event]?.(data) };
}

beforeEach(() => {
  useFestivalDataStore.setState({
    festivals: [{ id: 'f1', name: 'Fest' }],
    currentFestivalId: 'f1',
    currentFestival: { id: 'f1', name: 'Fest' },
    currentProfile: { id: 'p1' },
    allProfiles: [{ id: 'p1' }],
    sets: [],
  } as never);
});

describe('useRevocationRealtime festival events', () => {
  it('a festival delete (server order) shows one notice and clears the festival', () => {
    const fake = makeFakeSocket();
    const onCrewNotice = vi.fn();
    renderHook(() => useRevocationRealtime({ socket: fake.socket, onCrewNotice }));

    fake.fire('festival:access-revoked', { festivalId: 'f1' });
    fake.fire('festival:deleted', { id: 'f1' });

    expect(onCrewNotice).toHaveBeenCalledTimes(1);
    expect(onCrewNotice).toHaveBeenCalledWith({ title: 'Festival deleted', message: 'Fest was deleted.' });
    const state = useFestivalDataStore.getState();
    expect(state.currentFestivalId).toBeNull();
    expect(state.festivals).toEqual([]);
  });

  it('a profile removal clears the profile, keeps the festival and shows one notice', () => {
    const fake = makeFakeSocket();
    const onCrewNotice = vi.fn();
    renderHook(() => useRevocationRealtime({ socket: fake.socket, onCrewNotice }));

    fake.fire('festival:access-revoked', { festivalId: 'f1', profileId: 'p1' });

    expect(onCrewNotice).toHaveBeenCalledTimes(1);
    const state = useFestivalDataStore.getState();
    expect(state.currentProfile).toBeNull();
    expect(state.currentFestivalId).toBe('f1');
  });

  it('removes both festival listeners on unmount', () => {
    const fake = makeFakeSocket();
    const { unmount } = renderHook(() => useRevocationRealtime({ socket: fake.socket }));
    expect(fake.handlers['festival:deleted']).toBeDefined();
    expect(fake.handlers['festival:access-revoked']).toBeDefined();
    unmount();
    expect(fake.handlers['festival:deleted']).toBeUndefined();
    expect(fake.handlers['festival:access-revoked']).toBeUndefined();
  });
});
