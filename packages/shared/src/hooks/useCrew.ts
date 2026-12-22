import { useCallback, useMemo } from 'react';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import { useModerationStore } from '../stores/moderationStore';
import { Profile, Priority } from '../types';

interface UseCrewReturn {
  getCrewScopedProfiles: () => Profile[];
  getCrewScopedOtherPicks: (setId: string) => Array<{ profileId: string; priority: Priority }>;
}

/**
 * The festival's profiles minus the members the signed-in user blocked. Every crew pick and note surface reads
 * profiles through this (the grid, the crew plan, compare, crew nudges, crew notes), so a block hides a member's
 * picks everywhere at once (owner decision 6).
 */
export function useUnblockedProfiles(): Profile[] {
  const allProfiles = useFestivalStore((state) => state.allProfiles);
  const blockedUserIds = useModerationStore((state) => state.blockedUserIds);
  return useMemo(() => {
    if (!blockedUserIds.length) return allProfiles;
    const blocked = new Set(blockedUserIds);
    return allProfiles.filter((p) => !blocked.has(p.userId));
  }, [allProfiles, blockedUserIds]);
}

export function useCrew(): UseCrewReturn {
  const crewMembers = useCrewStore((state) => state.crewMembers);
  const allProfiles = useUnblockedProfiles();
  const currentProfile = useFestivalStore((state) => state.currentProfile);

  // Built once, not per call: the grids ask for the picks of every set in one pass.
  const scopedProfiles = useMemo(() => {
    const crewMemberIds = new Set(crewMembers.map((m) => m.userId));
    return allProfiles.filter((p) => crewMemberIds.has(p.userId));
  }, [crewMembers, allProfiles]);

  const getCrewScopedProfiles = useCallback(() => scopedProfiles, [scopedProfiles]);

  const getCrewScopedOtherPicks = useCallback(
    (setId: string): Array<{ profileId: string; priority: Priority }> =>
      scopedProfiles
        .filter((p) => p.id !== currentProfile?.id && (p.picks || {})[setId])
        .map((p) => ({
          profileId: p.id,
          priority: (p.picks || {})[setId] as Priority,
        })),
    [scopedProfiles, currentProfile?.id],
  );

  return {
    getCrewScopedProfiles,
    getCrewScopedOtherPicks,
  };
}
