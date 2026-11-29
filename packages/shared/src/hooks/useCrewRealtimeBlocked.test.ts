// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCrewRealtime } from './useCrewRealtime';
import { useModerationStore } from '../stores/moderationStore';
import type { Socket } from '../services/socket';
import type { CrewRealtimeSink } from '../realtime/crewRealtimeSink';

function mountWithSink() {
  const handlers: Record<string, (data?: unknown) => void> = {};
  const socket = {
    connected: true,
    on: (event: string, fn: (data?: unknown) => void) => {
      handlers[event] = fn;
    },
    off: vi.fn(),
    emit: vi.fn(),
  } as unknown as Socket;
  const sink = {
    onLocationPeerUpdate: vi.fn(),
    onPollCreated: vi.fn(),
    onSosRaised: vi.fn(),
    onMeetingPointUpsert: vi.fn(),
  } as unknown as CrewRealtimeSink;
  renderHook(() => useCrewRealtime({ socket, getActiveCrewId: () => 'c1', sink }));
  const fire = (event: string, data?: unknown) => handlers[event]?.(data);
  return { fire, sink };
}

describe('useCrewRealtime blocked users', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useModerationStore.setState({ blockedUserIds: ['bad'] });
  });
  afterEach(() => {
    useModerationStore.setState({ blockedUserIds: [] });
    vi.useRealTimers();
  });

  it('drops location and poll events from a blocked user and keeps others', () => {
    const { fire, sink } = mountWithSink();
    fire('location:peer-update', { crewId: 'c1', userId: 'bad', username: 'b', lat: 1, lng: 2, ts: 1 });
    fire('crew:poll-created', { crewId: 'c1', pollId: 'p1', question: 'q', options: ['a'], createdBy: 'bad' });
    act(() => void vi.advanceTimersByTime(300));
    expect(sink.onLocationPeerUpdate).not.toHaveBeenCalled();
    expect(sink.onPollCreated).not.toHaveBeenCalled();

    fire('crew:poll-created', { crewId: 'c1', pollId: 'p2', question: 'q', options: ['a'], createdBy: 'ok' });
    act(() => void vi.advanceTimersByTime(300));
    expect(sink.onPollCreated).toHaveBeenCalledTimes(1);
  });

  it('never drops SOS or meeting points from a blocked user', () => {
    const { fire, sink } = mountWithSink();
    fire('sos:raised', { crewId: 'c1', userId: 'bad', username: 'b', lat: 1, lng: 2, raisedAt: 1 });
    fire('crew:meeting-point-created', { crewId: 'c1', id: 'm1', name: 'Gate', lat: 1, lng: 2, createdBy: 'bad' });
    expect(sink.onSosRaised).toHaveBeenCalledTimes(1);
    expect(sink.onMeetingPointUpsert).toHaveBeenCalledTimes(1);
  });
});
