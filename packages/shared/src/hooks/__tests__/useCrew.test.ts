import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCrew } from '../useCrew';
import { useCrewStore } from '../../stores/crewStore';
import { useFestivalStore } from '../../stores/festivalStore';
import { useModerationStore } from '../../stores/moderationStore';

vi.mock('../../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));

vi.mock('../../stores/resetStores', () => ({
  resetAllStores: vi.fn(),
}));

function resetStores() {
  useModerationStore.setState({ blockedUserIds: [], loaded: false });
  useCrewStore.setState({
    crews: [],
    activeCrew: null,
    crewMembers: [],
    error: null,
  });
  useFestivalStore.setState({
    currentFestivalId: null,
    currentFestival: null,
    festivals: [],
    stages: [],
    sets: [],
    days: [],
    currentProfile: null,
    allProfiles: [],
    error: null,
  });
}

describe('useCrew hook', () => {
  beforeEach(() => {
    resetStores();
  });

  describe('getCrewScopedProfiles', () => {
    it('returns empty array when no crew members', () => {
      const { result } = renderHook(() => useCrew());
      expect(result.current.getCrewScopedProfiles()).toEqual([]);
    });

    it('returns profiles that match crew member userIds', () => {
      useCrewStore.setState({
        crewMembers: [
          { userId: 'u1', name: 'Alice' },
          { userId: 'u2', name: 'Bob' },
        ],
      });
      useFestivalStore.setState({
        allProfiles: [
          {
            id: 'p1', userId: 'u1', festivalId: 'f1', picks: {}, notes: {},
            updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            id: 'p2', userId: 'u2', festivalId: 'f1', picks: {}, notes: {},
            updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            id: 'p3', userId: 'u3', festivalId: 'f1', picks: {}, notes: {},
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      });
      const { result } = renderHook(() => useCrew());
      const profiles = result.current.getCrewScopedProfiles();
      expect(profiles).toHaveLength(2);
      expect(profiles.map((p) => p.userId)).toEqual(['u1', 'u2']);
    });

    it('builds the list once and follows a change of crew', () => {
      const profile = (id: string, userId: string) => ({ id, userId, festivalId: 'f1', picks: { 'set-1': 'must' as const }, notes: {} });
      useCrewStore.setState({ crewMembers: [{ userId: 'u1' }] } as never);
      useFestivalStore.setState({ allProfiles: [profile('p1', 'u1'), profile('p2', 'u2')] } as never);
      const { result } = renderHook(() => useCrew());
      expect(result.current.getCrewScopedProfiles()).toBe(result.current.getCrewScopedProfiles());
      act(() => useCrewStore.setState({ crewMembers: [{ userId: 'u2' }] } as never));
      expect(result.current.getCrewScopedOtherPicks('set-1')).toEqual([{ profileId: 'p2', priority: 'must' }]);
    });
  });

  describe('getCrewScopedOtherPicks', () => {
    it('returns empty array when no current profile', () => {
      const { result } = renderHook(() => useCrew());
      expect(result.current.getCrewScopedOtherPicks('set-1')).toEqual([]);
    });

    it('returns picks from crew members excluding current user', () => {
      useCrewStore.setState({
        crewMembers: [
          { userId: 'u1' },
          { userId: 'u2' },
        ],
      });
      useFestivalStore.setState({
        currentProfile: {
          id: 'p1', userId: 'u1', festivalId: 'f1', picks: { 'set-1': 'must' },
          notes: {}, updatedAt: '2026-01-01T00:00:00Z',
        },
        allProfiles: [
          {
            id: 'p1', userId: 'u1', festivalId: 'f1', picks: { 'set-1': 'must' },
            notes: {}, updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            id: 'p2', userId: 'u2', festivalId: 'f1', picks: { 'set-1': 'maybe' },
            notes: {}, updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      });
      const { result } = renderHook(() => useCrew());
      const others = result.current.getCrewScopedOtherPicks('set-1');
      expect(others).toHaveLength(1);
      expect(others[0]).toEqual({ profileId: 'p2', priority: 'maybe' });
    });

    it('leaves out the picks of a member the user blocked (owner decision 6)', () => {
      const profile = (id: string, userId: string) => ({
        id, userId, festivalId: 'f1', picks: { 'set-1': 'must' as const }, notes: {}, updatedAt: '2026-01-01T00:00:00Z',
      });
      useCrewStore.setState({ crewMembers: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }] } as never);
      useFestivalStore.setState({
        currentProfile: profile('p1', 'u1'),
        allProfiles: [profile('p1', 'u1'), profile('p2', 'u2'), profile('p3', 'u3')],
      } as never);
      useModerationStore.setState({ blockedUserIds: ['u2'] });
      const { result } = renderHook(() => useCrew());
      expect(result.current.getCrewScopedOtherPicks('set-1').map((p) => p.profileId)).toEqual(['p3']);
      expect(result.current.getCrewScopedProfiles().map((p) => p.userId)).toEqual(['u1', 'u3']);
    });

    it('returns empty when crew member has no pick for the set', () => {
      useCrewStore.setState({
        crewMembers: [
          { userId: 'u1' },
          { userId: 'u2' },
        ],
      });
      useFestivalStore.setState({
        currentProfile: {
          id: 'p1', userId: 'u1', festivalId: 'f1', picks: { 'set-1': 'must' },
          notes: {}, updatedAt: '2026-01-01T00:00:00Z',
        },
        allProfiles: [
          {
            id: 'p1', userId: 'u1', festivalId: 'f1', picks: { 'set-1': 'must' },
            notes: {}, updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            id: 'p2', userId: 'u2', festivalId: 'f1', picks: {},
            notes: {}, updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      });
      const { result } = renderHook(() => useCrew());
      expect(result.current.getCrewScopedOtherPicks('set-1')).toEqual([]);
    });

    it('only includes picks from crew members, not all profiles', () => {
      useCrewStore.setState({
        crewMembers: [{ userId: 'u1' }],
      });
      useFestivalStore.setState({
        currentProfile: {
          id: 'p1', userId: 'u1', festivalId: 'f1', picks: {},
          notes: {}, updatedAt: '2026-01-01T00:00:00Z',
        },
        allProfiles: [
          {
            id: 'p1', userId: 'u1', festivalId: 'f1', picks: {},
            notes: {}, updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            id: 'p2', userId: 'u2', festivalId: 'f1', picks: { 'set-1': 'must' },
            notes: {}, updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      });
      const { result } = renderHook(() => useCrew());
      // u2 is not in the crew, so their pick should be excluded
      expect(result.current.getCrewScopedOtherPicks('set-1')).toEqual([]);
    });
  });
});
