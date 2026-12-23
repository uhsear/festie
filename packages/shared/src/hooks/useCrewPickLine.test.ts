import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useCrewPickLine } from './useCrewPickLine';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';

const profiles = [
  { id: 'me', userId: 'u-me', name: 'Me', picks: { s1: 'must' } },
  { id: 'p2', userId: 'u2', name: 'Amy', picks: { s1: 'must' } },
  { id: 'p3', userId: 'u3', name: 'Outsider', picks: { s1: 'must' } },
];

function setup(over: { user?: unknown; crew?: unknown } = {}) {
  useAuthStore.setState({ user: ('user' in over ? over.user : { id: 'u-me' }) as never });
  useCrewStore.setState({
    activeCrew: ('crew' in over ? over.crew : { id: 'c1' }) as never,
    crewMembers: [{ userId: 'u-me' }, { userId: 'u2' }] as never,
  });
  useFestivalStore.setState({ allProfiles: profiles as never, currentProfile: profiles[0] as never });
}

describe('useCrewPickLine', () => {
  beforeEach(() => setup());

  it('names crewmates who picked the set, without outsiders or yourself', () => {
    const { result } = renderHook(() => useCrewPickLine());
    expect(result.current('s1')).toBe('Amy picked this');
    expect(result.current('s2')).toBeNull();
  });

  it('is null when signed out or without an active crew', () => {
    setup({ user: null });
    expect(renderHook(() => useCrewPickLine()).result.current('s1')).toBeNull();
    setup({ crew: null });
    expect(renderHook(() => useCrewPickLine()).result.current('s1')).toBeNull();
  });

  it('is null while the open crew belongs to another festival', () => {
    useFestivalStore.setState({ currentFestivalId: 'f1' });
    setup({ crew: { id: 'c1', festivalId: 'f1' } });
    expect(renderHook(() => useCrewPickLine()).result.current('s1')).toBe('Amy picked this');
    setup({ crew: { id: 'c2', festivalId: 'f2' } });
    expect(renderHook(() => useCrewPickLine()).result.current('s1')).toBeNull();
    useFestivalStore.setState({ currentFestivalId: null });
  });
});
