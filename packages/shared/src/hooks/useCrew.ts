import { useCallback } from 'react';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import { useModerationStore } from '../stores/moderationStore';
import { Profile, Priority } from '../types';

export interface UseCrewReturn {
  getCrewScopedProfiles: () => Profile[];
  getCrewScopedOtherPicks: (setId: string) => Array<{ profileId: string; priority: Priority }>;
}

export function useCrew(): UseCrewReturn {
  const crewMembers = useCrewStore((state) => state.crewMembers);
  const allProfiles = useFestivalStore((state) => state.allProfiles);
  const currentProfile = useFestivalStore((state) => state.currentProfile);
  const blockedUserIds = useModerationStore((state) => state.blockedUserIds);

  // A member the user blocked drops out of every crew pick surface (the grid, the crew plan, Now & Next) here,
  // once, so no screen can forget it (owner decision 6).
  const getCrewScopedProfiles = useCallback(() => {
    const blocked = new Set(blockedUserIds);
    const crewMemberIds = new Set(crewMembers.map((m) => m.userId).filter((id) => !blocked.has(id)));
    return allProfiles.filter((p) => crewMemberIds.has(p.userId));
  }, [crewMembers, allProfiles, blockedUserIds]);

  const getCrewScopedOtherPicks = useCallback(
    (setId: string): Array<{ profileId: string; priority: Priority }> => {
      const scopedProfiles = getCrewScopedProfiles();
      return scopedProfiles
        .filter((p) => p.id !== currentProfile?.id && (p.picks || {})[setId])
        .map((p) => ({
          profileId: p.id,
          priority: (p.picks || {})[setId] as Priority,
        }));
    },
    [getCrewScopedProfiles, currentProfile?.id],
  );

  return {
    getCrewScopedProfiles,
    getCrewScopedOtherPicks,
  };
}
