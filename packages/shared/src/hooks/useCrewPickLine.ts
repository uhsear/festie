import { useCallback } from 'react';
import { useAuthStore } from '../stores/authStore';
import { useFestivalStore } from '../stores/festivalStore';
import { buildGridCrewAvatars, crewPickLine, type GridCrewProfile } from '../utils/gridCrewAvatars';
import { useCurrentFestivalCrew } from './useActiveCrew';
import { useCrew } from './useCrew';

/**
 * Crew line for a Now & Next row, from the cached crew picks, so it works offline.
 * Reads through useCrew, the one place crew picks are scoped (and where a block
 * filter belongs), and never sees the festival-wide pick counts. Returns null
 * when signed out or without an open crew in the selected festival.
 */
export function useCrewPickLine(): (setId: string) => string | null {
  const signedIn = useAuthStore((s) => !!s.user);
  const hasActiveCrew = !!useCurrentFestivalCrew();
  const allProfiles = useFestivalStore((s) => s.allProfiles);
  const { getCrewScopedOtherPicks } = useCrew();
  return useCallback(
    (setId: string) => {
      if (!signedIn || !hasActiveCrew) return null;
      const byId = new Map((allProfiles as GridCrewProfile[]).map((p) => [p.id, p]));
      return crewPickLine(buildGridCrewAvatars(getCrewScopedOtherPicks(setId), byId));
    },
    [signedIn, hasActiveCrew, allProfiles, getCrewScopedOtherPicks],
  );
}
