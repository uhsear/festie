import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useEffect } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useAccountDeletion } from './useAccountDeletion';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';

const crew = {
  id: 'c1',
  name: 'Night Owls',
  role: 'owner',
  members: [
    { userId: 'me', username: 'me' },
    { userId: 'u2', username: 'bea', joinedAt: '2026-01-02T00:00:00Z' },
    { userId: 'u3', username: 'cal', joinedAt: '2026-01-01T00:00:00Z' },
  ],
};
const soloCrew = { id: 'c2', name: 'Just Me', role: 'owner', members: [{ userId: 'me', username: 'me' }] };

const loadCrews = vi.fn();

function setup(crews: unknown[], open = true) {
  useCrewStore.setState({ crews, loadCrews } as never);
  return renderHook((props: { open: boolean }) => useAccountDeletion(props.open), { initialProps: { open } });
}

describe('useAccountDeletion', () => {
  beforeEach(() => {
    loadCrews.mockReset().mockResolvedValue(undefined);
    useAuthStore.setState({ user: { id: 'me' } } as never);
  });

  it('hands each crew to its first joiner by default and counts solo crews', () => {
    const { result } = setup([crew, soloCrew]);
    expect(result.current.crewHandover).toEqual([{ crewId: 'c1', newOwnerId: 'u3' }]);
    expect(result.current.soloCount).toBe(1);
    expect(result.current.crewsBlocked).toBe(false);
    expect(loadCrews).not.toHaveBeenCalled();
  });

  it('sends the chosen owner, and forgets it when the form reopens', () => {
    const { result, rerender } = setup([crew]);
    act(() => result.current.chooseOwner('c1', 'u2'));
    expect(result.current.ownerFor(result.current.handover[0]!)).toBe('u2');
    expect(result.current.crewHandover).toEqual([{ crewId: 'c1', newOwnerId: 'u2' }]);

    rerender({ open: false });
    rerender({ open: true });
    expect(result.current.crewHandover).toEqual([{ crewId: 'c1', newOwnerId: 'u3' }]);
  });

  it('blocks while the crew list loads, and loads it once per open for a user with no crews', async () => {
    let finish!: () => void;
    loadCrews.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const { result, rerender } = setup([], false);
    expect(loadCrews).not.toHaveBeenCalled();

    rerender({ open: true });
    expect(result.current).toMatchObject({ crewsLoading: true, crewsFailed: false, crewsBlocked: true });

    finish();
    await waitFor(() => expect(result.current.crewsBlocked).toBe(false));
    act(() => useCrewStore.setState({ crews: [] }));
    expect(loadCrews).toHaveBeenCalledTimes(1);
  });

  it('stays blocked after a failed load until a retry works', async () => {
    loadCrews.mockRejectedValueOnce(new Error('offline'));
    const { result } = setup([]);
    await waitFor(() => expect(result.current).toMatchObject({ crewsLoading: false, crewsFailed: true, crewsBlocked: true }));

    act(() => result.current.fetchCrews());
    expect(result.current).toMatchObject({ crewsLoading: true, crewsFailed: false, crewsBlocked: true });
    await waitFor(() => expect(result.current.crewsBlocked).toBe(false));
  });

  it('drops an old failure when the form reopens with crews loaded elsewhere', async () => {
    loadCrews.mockRejectedValueOnce(new Error('offline'));
    const { result, rerender } = setup([]);
    await waitFor(() => expect(result.current.crewsFailed).toBe(true));

    rerender({ open: false });
    act(() => useCrewStore.setState({ crews: [crew] } as never));
    rerender({ open: true });
    expect(result.current.crewsBlocked).toBe(false);
    expect(loadCrews).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['with crews loaded elsewhere', [crew]],
    ['and loads again', []],
  ])('never commits an old failure when the form reopens %s', async (_case, crewsAtReopen) => {
    loadCrews.mockRejectedValueOnce(new Error('offline'));
    useCrewStore.setState({ crews: [], loadCrews } as never);
    // One entry per commit: a screen reader announces the failure even if the next commit removes it.
    const commits: boolean[] = [];
    const { result, rerender } = renderHook(
      (props: { open: boolean }) => {
        const form = useAccountDeletion(props.open);
        useEffect(() => {
          commits.push(props.open && form.crewsFailed);
        });
        return form;
      },
      { initialProps: { open: true } },
    );
    await waitFor(() => expect(result.current.crewsFailed).toBe(true));

    rerender({ open: false });
    act(() => useCrewStore.setState({ crews: crewsAtReopen } as never));
    commits.length = 0;
    rerender({ open: true });
    await waitFor(() => expect(result.current.crewsBlocked).toBe(false));
    expect(commits.length).toBeGreaterThan(0);
    expect(commits).not.toContain(true);
  });
});
