import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createTestQueryClient, queryClientWrapper } from '../test-utils';
import { useAuthStore, useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { useCrewAttention } from './useCrewAttention';

function setup(balances: unknown[] = []) {
  const client = createTestQueryClient({ queries: { retry: false, staleTime: Infinity } });
  client.setQueryData(['polls', 'c1'], [{ id: 'p1', closed: false, votes: [] }]);
  client.setQueryData(['expense-balances', 'c1'], balances);
  return renderHook(() => useCrewAttention(), { wrapper: queryClientWrapper(client) });
}

describe('useCrewAttention', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'u1', username: 'a' } } as never);
    useCrewStore.setState({ activeCrew: { id: 'c1' } } as never);
    useUIStore.setState({ crewBadgeSeen: {} });
  });

  it('counts an unvoted open poll, then clears after markCrewBadgeSeen', async () => {
    const { result } = setup();
    expect(result.current.count).toBe(1);
    useUIStore.getState().markCrewBadgeSeen('c1', { pollIds: ['p1'] });
    await waitFor(() => expect(result.current.count).toBe(0));
  });

  it('counts no poll once the festival is over, and still shows the dot for a changed balance', () => {
    useFestivalStore.setState({
      currentFestival: { id: 'f1', timeZone: 'UTC' },
      days: [{ id: 'd0', festivalId: 'f1', date: '2020-06-10' }],
    } as never);
    useCrewStore.setState({ activeCrew: { id: 'c1', festivalId: 'f1' } } as never);
    try {
      expect(setup().result.current).toEqual({ count: 0, dot: false, label: null });
      expect(setup([{ userId: 'u1', balance: 12 }]).result.current).toMatchObject({ count: 0, dot: true });
    } finally {
      useFestivalStore.setState({ currentFestival: null, days: [] } as never);
    }
  });

  it('shows no badge without an active crew', () => {
    useCrewStore.setState({ activeCrew: null } as never);
    const { result } = setup();
    expect(result.current).toEqual({ count: 0, dot: false, label: null });
  });
});
