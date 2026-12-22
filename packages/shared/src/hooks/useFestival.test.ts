// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import type { Priority } from '../types/domain';
import { useFestival } from './useFestival';

describe('useFestival getStageName', () => {
  beforeEach(() => {
    useFestivalStore.setState({ stages: [{ id: 'st1', name: 'Main' }] as never });
  });

  it('returns the stage name for a known id', () => {
    const { result } = renderHook(() => useFestival());
    expect(result.current.getStageName('st1')).toBe('Main');
  });

  it('returns undefined for an unknown id so callers can apply their own fallback', () => {
    const { result } = renderHook(() => useFestival());
    expect(result.current.getStageName('nope')).toBeUndefined();
  });
});

describe('useFestival getFilteredSets identity', () => {
  const sets = [
    { id: 'a', stageId: 'st1', dayIndex: 0, artist: 'A', startTime: '20:00', endTime: '21:00' },
    { id: 'b', stageId: 'st1', dayIndex: 0, artist: 'B', startTime: '21:00', endTime: '22:00' },
  ];
  const profile = (picks: Record<string, string>) => ({ id: 'p1', picks, interests: {} }) as never;

  beforeEach(() => {
    useFestivalStore.setState({
      days: [{ date: '2027-02-05' }] as never,
      sets: sets as never,
      stages: [{ id: 'st1', name: 'Main' }] as never,
      selectedDay: 0,
      activeStages: [],
      activeGenres: [],
      searchQuery: '',
      onlyMine: false,
      currentProfile: profile({ a: 'must' }),
    });
  });

  it('keeps getFilteredSets when a pick changes and My picks is off', () => {
    const { result } = renderHook(() => useFestival());
    const before = result.current.getFilteredSets;
    act(() => useFestivalStore.setState({ currentProfile: profile({ a: 'must', b: 'maybe' }) }));
    expect(result.current.getFilteredSets).toBe(before);
    expect(result.current.getFilteredSets().map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('recomputes with the new picks when My picks is on', () => {
    useFestivalStore.setState({ onlyMine: true });
    const { result } = renderHook(() => useFestival());
    expect(result.current.getFilteredSets().map((s) => s.id)).toEqual(['a']);
    act(() => useFestivalStore.setState({ currentProfile: profile({ a: 'must', b: 'maybe' }) }));
    expect(result.current.getFilteredSets().map((s) => s.id)).toEqual(['a', 'b']);
  });

  it("reads a crew mate's pick update only while View as is on", () => {
    useFestivalStore.setState({
      viewAsProfileId: null,
      allProfiles: [{ id: 'p2', userId: 'u2', name: 'Ana', picks: { a: 'must' } }] as never,
    });
    useCrewStore.setState({ crewMembers: [{ userId: 'u2' }] });
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useFestival();
    });
    const patch = (picks: Record<string, Priority>) =>
      act(() => {
        expect(useFestivalStore.getState().applyProfilePatch({ profileId: 'p2', picks })).toBe(true);
      });

    patch({ b: 'must' });
    expect(renders).toBe(1);

    act(() => useFestivalStore.getState().setViewAs('p2'));
    expect(result.current.getFilteredSets().map((s) => s.id)).toEqual(['b']);
    patch({ a: 'must' });
    expect(result.current.getFilteredSets().map((s) => s.id)).toEqual(['a']);
  });
});
