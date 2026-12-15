import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const buildCrewNudges = vi.fn(() => [{ set: { id: 's1' } }]);
let readOnly = false;

vi.mock('../utils/crewNudges', () => ({ buildCrewNudges: (...a: unknown[]) => (buildCrewNudges as (...x: unknown[]) => unknown)(...a) }));
vi.mock('./useCrew', () => ({ useUnblockedProfiles: () => [] }));
vi.mock('./useFestivalReadOnly', () => ({ useFestivalReadOnly: () => readOnly }));

import { useCrewNudges } from './useCrewNudges';
import { useFestivalStore } from '../stores/festivalStore';
import { useCrewStore } from '../stores/crewStore';

describe('useCrewNudges', () => {
  beforeEach(() => {
    buildCrewNudges.mockClear();
    readOnly = false;
    useFestivalStore.setState({ currentProfile: { id: 'p1', userId: 'u1', picks: {} } as never, currentFestival: { id: 'f1' } as never });
    useCrewStore.setState({ activeCrew: { id: 'c1' } as never, crewMembers: [] });
  });

  it('suggests sets for an active crew', () => {
    const { result } = renderHook(() => useCrewNudges());
    expect(result.current).toHaveLength(1);
  });

  it('returns nothing on an archived festival, where Add would be rejected', () => {
    readOnly = true;
    const { result } = renderHook(() => useCrewNudges());
    expect(result.current).toEqual([]);
    expect(buildCrewNudges).not.toHaveBeenCalled();
  });
});
