import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useUnscheduledCards } from '../useAnnouncedLineup';
import { useCrewStore } from '../../stores/crewStore';
import { useFestivalStore } from '../../stores/festivalStore';
import { useModerationStore } from '../../stores/moderationStore';
import type { Festival, LineupEntry, Profile } from '../../types';
import { buildAnnouncedLineupModel } from '../../utils/lineup';

vi.mock('../../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
  clearAuthToken: vi.fn(),
  getAuthToken: vi.fn(),
  getApiBase: vi.fn(() => '/api/v1'),
}));
vi.mock('../../stores/resetStores', () => ({ resetAllStores: vi.fn() }));

const profile = (id: string): Profile => ({ id, userId: `u-${id}`, festivalId: 'f1', name: id, picks: {}, notes: {}, updatedAt: '' });
const entry = { id: 'e1', artists: [{ name: 'Alpha' }], status: 'announced', linkedSetIds: [] } as unknown as LineupEntry;
const festival = { id: 'f1', lineup: [entry] } as unknown as Festival;
const model = buildAnnouncedLineupModel(festival, [], [], 0, false);

beforeEach(() => {
  useCrewStore.setState({ crewMembers: [{ userId: 'u-me' }, { userId: 'u-mo' }] });
  useModerationStore.setState({ blockedUserIds: [] });
  useFestivalStore.setState({
    currentFestivalId: 'f1',
    currentFestival: festival,
    currentProfile: profile('me'),
    allProfiles: [profile('me'), profile('mo')],
    viewAsProfileId: null,
  });
});

it('useUnscheduledCards searches by the query it is given, else by the store', () => {
  const cards = (query?: string) => renderHook(() => useUnscheduledCards(model, { query })).result.current.length;
  useFestivalStore.setState({ searchQuery: 'zzz' });
  expect([cards(), cards(''), cards('alp')]).toEqual([0, 1, 1]);
  useFestivalStore.setState({ searchQuery: '' });
  expect([cards(), cards('zzz')]).toEqual([1, 0]);
});

it('useUnscheduledCards ignores a crew mate pick while View as is off, and hides the acts while it is on', () => {
  let renders = 0;
  const { result } = renderHook(() => {
    renders++;
    return useUnscheduledCards(model);
  });
  expect(result.current.map((c) => c.entry.id)).toEqual(['e1']);
  act(() => {
    expect(useFestivalStore.getState().applyProfilePatch({ profileId: 'mo', picks: { s1: 'must' } })).toBe(true);
  });
  expect(renders).toBe(1);
  act(() => useFestivalStore.getState().setViewAs('mo'));
  expect(result.current).toEqual([]);
});
