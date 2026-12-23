import { useCallback, useMemo } from 'react';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useFestivalUIStore } from '../stores/festivalUIStore';
import { useModerationStore } from '../stores/moderationStore';
import type { Priority, Profile } from '../types/domain';
import { viewAsTarget } from '../utils/scheduleFilters';

export interface UseViewAsReturn {
  target: { profileId: string; name: string; picks: Record<string, Priority> } | null;
  /** True when this profile can be viewed: in the active crew, not blocked and not me. */
  canView: (profileId: string) => boolean;
  start: (profileId: string) => void;
  clear: () => void;
}

/** Active crew members I have not blocked: a block hides their picks at once. */
function useViewableUserIds(): Set<string> {
  const crewMembers = useCrewStore((s) => s.crewMembers);
  const blockedUserIds = useModerationStore((s) => s.blockedUserIds);
  return useMemo(() => {
    const blocked = new Set(blockedUserIds);
    return new Set(crewMembers.map((m) => m.userId).filter((id) => !blocked.has(id)));
  }, [crewMembers, blockedUserIds]);
}

/**
 * "View as": filter the schedule to one crew mate's picks. Only members of the
 * active crew qualify, checked here and again in viewAsTarget, so a stale or
 * forged id filters nothing. Never persisted.
 */
export function useViewAs(): UseViewAsReturn {
  const viewAsProfileId = useFestivalUIStore((s) => s.viewAsProfileId);
  const setViewAs = useFestivalUIStore((s) => s.setViewAs);
  const allProfiles = useFestivalDataStore((s) => s.allProfiles);
  const myProfileId = useFestivalDataStore((s) => s.currentProfile?.id);
  const crewUserIds = useViewableUserIds();

  const target = useMemo(
    () => (viewAsProfileId === myProfileId ? null : viewAsTarget(allProfiles, viewAsProfileId, crewUserIds)),
    [allProfiles, viewAsProfileId, myProfileId, crewUserIds],
  );

  const canView = useCallback(
    (profileId: string) => profileId !== myProfileId && viewAsTarget(allProfiles, profileId, crewUserIds) !== null,
    [allProfiles, myProfileId, crewUserIds],
  );

  const start = useCallback(
    (profileId: string) => {
      if (canView(profileId)) setViewAs(profileId);
    },
    [canView, setViewAs],
  );

  const clear = useCallback(() => setViewAs(null), [setViewAs]);

  return { target, canView, start, clear };
}

const NO_PROFILES: Profile[] = [];

/**
 * Only the `target` of `useViewAs`. It reads the roster only while View as is on,
 * so a crew mate's pick update does not re-render a caller while it is off.
 */
export function useViewAsTarget(): UseViewAsReturn['target'] {
  const viewAsProfileId = useFestivalUIStore((s) => s.viewAsProfileId);
  const allProfiles = useFestivalDataStore((s) => (viewAsProfileId ? s.allProfiles : NO_PROFILES));
  const myProfileId = useFestivalDataStore((s) => s.currentProfile?.id);
  const crewUserIds = useViewableUserIds();

  return useMemo(
    () => (viewAsProfileId === myProfileId ? null : viewAsTarget(allProfiles, viewAsProfileId, crewUserIds)),
    [allProfiles, viewAsProfileId, myProfileId, crewUserIds],
  );
}
