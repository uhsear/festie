import { useMemo } from 'react';
import { useFestivalStore } from '../stores/festivalStore';
import type { Crew, FestivalSet, Priority } from '../types';
import { NAMELESS_CREW_MEMBER } from '../utils/setDetailCopy';
import { useCurrentFestivalCrew } from './useActiveCrew';
import { useCrew, useUnblockedProfiles } from './useCrew';
import { useOtherPicks } from './usePicks';

export interface SetCrewPick {
  profileId: string;
  name: string;
  avatarUrl?: string | null;
  priority: Priority;
}

/** Who else picked a set, for the set sheet. */
export function useSetCrew(set: FestivalSet | null): {
  /** The crew of the selected festival. Another festival's crew has no say about this set. */
  activeCrew: Crew | null;
  others: SetCrewPick[];
} {
  const setId = set?.id ?? '';
  const activeCrew = useCurrentFestivalCrew();
  const currentProfileId = useFestivalStore((s) => s.currentProfile?.id);
  const allProfiles = useUnblockedProfiles();
  const { getCrewScopedOtherPicks } = useCrew();
  const otherPicks = useOtherPicks(setId);

  const others = useMemo(() => {
    if (!setId || !currentProfileId) return [];
    // Branch on the crew, not on the result: an empty crew must not fall back to other users' picks.
    const picks = activeCrew ? getCrewScopedOtherPicks(setId) : otherPicks;
    return picks.map(({ profileId, priority }) => {
      const profile = allProfiles.find((p) => p.id === profileId);
      return {
        profileId,
        priority,
        name: profile?.name || NAMELESS_CREW_MEMBER,
        avatarUrl: (profile as { avatarUrl?: string | null } | undefined)?.avatarUrl,
      };
    });
  }, [setId, currentProfileId, activeCrew, getCrewScopedOtherPicks, otherPicks, allProfiles]);

  return { activeCrew, others };
}
