import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSetCrew } from '../useSetCrew';
import { useCrewStore } from '../../stores/crewStore';
import { useFestivalStore } from '../../stores/festivalStore';
import { useModerationStore } from '../../stores/moderationStore';
import { makeFestivalSet } from '../../test-fixtures/festivalSet';
import type { Profile } from '../../types';

vi.mock('../../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));
vi.mock('../../stores/resetStores', () => ({ resetAllStores: vi.fn() }));

const set = makeFestivalSet({ id: 's1' });
const profile = (id: string, over: Partial<Profile> & { avatarUrl?: string } = {}): Profile => ({
  id, userId: `u-${id}`, festivalId: 'f1', name: id, picks: { s1: 'must' }, notes: { 'crew:s1': `note ${id}` }, updatedAt: '', ...over,
});
const me = profile('me');
const mo = profile('mo', { avatarUrl: 'https://example.com/mo.png' });
const ana = profile('ana', { picks: { s1: 'maybe' }, notes: {} });

const openCrew = (memberIds: string[], festivalId = 'f1') =>
  useCrewStore.setState({
    activeCrew: { id: 'c1', name: 'Orchard Crew', festivalId } as never,
    crewMembers: memberIds.map((id) => ({ userId: `u-${id}` })) as never,
  });

beforeEach(() => {
  useCrewStore.setState({ activeCrew: null, crewMembers: [] });
  useModerationStore.setState({ blockedUserIds: [] });
  useFestivalStore.setState({ currentFestivalId: 'f1', currentFestival: null, currentProfile: me, allProfiles: [me, mo, ana] });
});

describe('useSetCrew', () => {
  it('lists everyone else who picked the set when no crew is open', () => {
    const { result } = renderHook(() => useSetCrew(set));
    expect(result.current.activeCrew).toBeNull();
    expect(result.current.others).toEqual([
      { profileId: 'mo', name: 'mo', priority: 'must', avatarUrl: 'https://example.com/mo.png' },
      { profileId: 'ana', name: 'ana', priority: 'maybe', avatarUrl: undefined },
    ]);
  });

  it('lists only crew members when a crew is open', () => {
    openCrew(['me', 'ana']);
    const { result } = renderHook(() => useSetCrew(set));
    expect(result.current.activeCrew?.id).toBe('c1');
    expect(result.current.others.map((o) => o.profileId)).toEqual(['ana']);
  });

  it('does not fall back to all picks when nobody in the crew picked the set', () => {
    openCrew(['me']);
    const { result } = renderHook(() => useSetCrew(set));
    expect(result.current.others).toEqual([]);
  });

  it('ignores a crew of another festival', () => {
    openCrew(['me'], 'f2');
    const { result } = renderHook(() => useSetCrew(set));
    expect(result.current.activeCrew).toBeNull();
    expect(result.current.others).toHaveLength(2);
  });

  it('lists crew notes of other profiles, without the own note', () => {
    const { result } = renderHook(() => useSetCrew(set));
    expect(result.current.crewNotes).toEqual([{ profileId: 'mo', name: 'mo', note: 'note mo' }]);
  });

  it('names a profile without a name', () => {
    useFestivalStore.setState({ allProfiles: [me, { ...mo, name: undefined }] });
    const { result } = renderHook(() => useSetCrew(set));
    expect(result.current.others[0]?.name).toBe('Crew member');
    expect(result.current.crewNotes[0]?.name).toBe('Crew member');
  });

  it('hides the picks and notes of a blocked member', () => {
    useModerationStore.setState({ blockedUserIds: ['u-mo'] });
    const { result } = renderHook(() => useSetCrew(set));
    expect(result.current.others.map((o) => o.profileId)).toEqual(['ana']);
    expect(result.current.crewNotes).toEqual([]);
  });

  it('lists nobody without an own profile, even with a crew open', () => {
    useFestivalStore.setState({ currentProfile: null });
    openCrew(['mo']);
    const { result } = renderHook(() => useSetCrew(set));
    expect(result.current.others).toEqual([]);
  });

  it('returns empty lists for a null set', () => {
    const { result } = renderHook(() => useSetCrew(null));
    expect(result.current.others).toEqual([]);
    expect(result.current.crewNotes).toEqual([]);
  });
});
