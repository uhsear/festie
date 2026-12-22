import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import type { Socket } from 'socket.io-client';
import { createTestQueryClient } from '../test-utils';
import { useCrewRealtime } from '@festie/shared/hooks/useCrewRealtime';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { api } from '@festie/shared';
import { beginInFlight, endInFlight, inFlightListKey, placeFirst, rememberKey, settleRow } from '@festie/shared/utils/inFlightRows';
import { buildCrewQuerySink } from './useCrewQuerySink';

/**
 * The author's own create echoes back over the socket. When the cache already holds the row the event
 * names, the reload only repeats the POST response and is skipped. A concurrent change by another member
 * names a row the cache lacks (or differs on), so it still reloads: held ids decide, never the author.
 */
const CREW = 'crew-1';
const ME = 'me';

function makeFakeSocket() {
  const handlers: Record<string, (data: unknown) => void> = {};
  const socket = {
    connected: true,
    on: (event: string, fn: (data: unknown) => void) => {
      handlers[event] = fn;
    },
    off: (event: string) => {
      delete handlers[event];
    },
    emit: vi.fn(),
  } as unknown as Socket;
  return { socket, fire: (event: string, data: unknown) => handlers[event]?.(data) };
}

const poll = (id: string) => ({ id, crew_id: CREW, created_by: ME, question: 'q', options: ['a', 'b'], votes: [], closes_at: null, closed: false, created_at: 'x' });
const expense = (id: string) => ({ id, crew_id: CREW, paid_by: ME, description: 'd', amount: 1, split_with: [ME], category: 'other', planned: false, created_at: 'x' });
const point = (id: string, extra: Record<string, unknown> = {}) => ({ id, crew_id: CREW, label: 'Gate', location: 'N', type: 'during', coming: [], updated_at: 't1', ...extra });

let qc: QueryClient;
let invalidate: ReturnType<typeof vi.spyOn>;
let fake: ReturnType<typeof makeFakeSocket>;
let get: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  useCrewStore.setState({ activeCrew: { id: CREW } as never, polls: [], meetingPoints: [] });
  get = vi.spyOn(api, 'get').mockResolvedValue([] as never);
  qc = createTestQueryClient();
  invalidate = vi.spyOn(qc, 'invalidateQueries');
  fake = makeFakeSocket();
  renderHook(() =>
    useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => CREW, sink: buildCrewQuerySink(qc), joinRoom: true }),
  );
});
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  useCrewStore.setState({ activeCrew: null, polls: [], meetingPoints: [] });
});

describe('poll echo', () => {
  it('skips the reload when the cache already holds the polled id, and copies the cache into the store', () => {
    qc.setQueryData(['polls', CREW], [poll('p1')]);
    fake.fire('crew:poll-created', { pollId: 'p1', question: 'q', options: ['a', 'b'], createdBy: ME });
    vi.advanceTimersByTime(300);
    expect(invalidate).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(useCrewStore.getState().polls.map((p) => p.id)).toEqual(['p1']);
  });

  it('reloads for a poll the cache does not hold, even when the author is the current user', () => {
    qc.setQueryData(['polls', CREW], [poll('p1')]);
    fake.fire('crew:poll-created', { pollId: 'p2', question: 'q', options: ['a', 'b'], createdBy: ME });
    vi.advanceTimersByTime(300);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['polls', CREW] });
  });

  it('reloads when another member poll lands in the same debounce window as ours', () => {
    qc.setQueryData(['polls', CREW], [poll('mine')]);
    fake.fire('crew:poll-created', { pollId: 'theirs', question: 'q', options: ['a', 'b'], createdBy: 'sam' });
    fake.fire('crew:poll-created', { pollId: 'mine', question: 'q', options: ['a', 'b'], createdBy: ME });
    vi.advanceTimersByTime(300);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['polls', CREW] });
  });

  it('waits for our own POST before it decides', async () => {
    const placeholder = beginInFlight(inFlightListKey('polls', CREW), (id) => ({ ...poll(id) }));
    qc.setQueryData(['polls', CREW], [placeholder]);
    fake.fire('crew:poll-created', { pollId: 'p1', question: 'q', options: ['a', 'b'], createdBy: ME });
    vi.advanceTimersByTime(300);
    expect(invalidate).not.toHaveBeenCalled();

    // The POST answers: the real row replaces the placeholder, then the echo sees it held.
    endInFlight(inFlightListKey('polls', CREW), placeholder.id);
    qc.setQueryData(['polls', CREW], [poll('p1')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(invalidate).not.toHaveBeenCalled();
    expect(useCrewStore.getState().polls.map((p) => p.id)).toEqual(['p1']);
  });
});

describe('expense echo', () => {
  it('skips every invalidation when each added expense is one this client created and holds', () => {
    qc.setQueryData(['expenses', CREW], settleRow([], 'inflight-e1', expense('e1'), placeFirst));
    fake.fire('crew:expense-added', { _v: 1, crewId: CREW, expense: { id: 'e1' } });
    vi.advanceTimersByTime(300);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('skips every invalidation for a replayed offline expense the refetch after the drain already loaded', () => {
    rememberKey('e8', 'POST:/crews/crew-1/expenses:u1');
    qc.setQueryData(['expenses', CREW], [expense('e8')]);
    fake.fire('crew:expense-added', { _v: 1, crewId: CREW, expense: { id: 'e8' } });
    vi.advanceTimersByTime(300);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('reloads for a replayed offline expense when that refetch has not landed yet', () => {
    rememberKey('e9', 'POST:/crews/crew-1/expenses:u2');
    qc.setQueryData(['expenses', CREW], []);
    fake.fire('crew:expense-added', { _v: 1, crewId: CREW, expense: { id: 'e9' } });
    vi.advanceTimersByTime(300);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['settlement-plan', CREW] });
  });

  it('reloads for a held expense this client did not create, since its balances may predate it', () => {
    qc.setQueryData(['expenses', CREW], [expense('e7')]);
    fake.fire('crew:expense-added', { _v: 1, crewId: CREW, expense: { id: 'e7' } });
    vi.advanceTimersByTime(300);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['settlement-plan', CREW] });
  });

  it('reloads for an expense the cache does not hold', () => {
    qc.setQueryData(['expenses', CREW], [expense('e1')]);
    fake.fire('crew:expense-added', { _v: 1, crewId: CREW, expense: { id: 'e2' } });
    vi.advanceTimersByTime(300);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['expenses', CREW] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['settlement-plan', CREW] });
  });

  it('reloads when an edit or delete shares the window with an add we hold', () => {
    qc.setQueryData(['expenses', CREW], settleRow([], 'inflight-e2', expense('e1'), placeFirst));
    fake.fire('crew:expense-added', { _v: 1, crewId: CREW, expense: { id: 'e1' } });
    fake.fire('crew:expense-deleted', { _v: 1, crewId: CREW, expenseId: 'e9' });
    vi.advanceTimersByTime(300);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['expenses', CREW] });
  });

  it('reloads on an update of a row the cache holds, since its fields changed', () => {
    qc.setQueryData(['expenses', CREW], [expense('e1')]);
    fake.fire('crew:expense-updated', { _v: 1, crewId: CREW, expense: { id: 'e1' } });
    vi.advanceTimersByTime(300);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['expenses', CREW] });
  });
});

describe('meeting point echo', () => {
  it('skips the reload when the cache holds every field the event names', () => {
    qc.setQueryData(['meeting-points', CREW], [point('mp1')]);
    fake.fire('crew:meeting-point-created', { ...point('mp1'), crewId: CREW });
    expect(invalidate).not.toHaveBeenCalled();
    expect(useCrewStore.getState().meetingPoints.map((m) => m.id)).toEqual(['mp1']);
  });

  it('reloads for a point the cache does not hold', () => {
    qc.setQueryData(['meeting-points', CREW], [point('mp1')]);
    fake.fire('crew:meeting-point-created', { ...point('mp2'), crewId: CREW });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['meeting-points', CREW] });
  });

  it('reloads when a held point changed (someone else edited it or is coming)', () => {
    qc.setQueryData(['meeting-points', CREW], [point('mp1')]);
    fake.fire('crew:meeting-point-updated', { ...point('mp1', { coming: ['sam'] }), crewId: CREW });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['meeting-points', CREW] });
  });
});
