import { useMemo } from 'react';
import { FestivalSet, Priority } from '@festie/shared/types';
import { usePicks, useFestival, useCrew, useCurrentFestivalCrew, useUnblockedProfiles } from '@festie/shared/hooks';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useNotificationPrefsStore } from '@festie/shared/stores';
import {
  artistDisplayName,
  artistSubtitle,
  getSetLinks,
  detectConflicts,
  resolveStageColor,
  reminderLeadForSet,
} from '@festie/shared/utils';

export interface CrewMemberPick {
  profileId: string;
  priority: string;
  name: string;
  avatar?: string;
}

export interface CrewNote {
  name: string;
  note: string;
}

export function useDetailPanelData(set: FestivalSet) {
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const festivalDays = useFestivalStore((s) => s.days);
  const currentProfile = useFestivalStore((s) => s.currentProfile);
  const allProfiles = useUnblockedProfiles();
  const sets = useFestivalStore((s) => s.sets);
  // Another festival's crew has no say about this set; its name must not head the list.
  const activeCrew = useCurrentFestivalCrew();

  const { getMyPick, savePick, saveNote, getOtherPicks, getPickCount, saveReminder } = usePicks();
  const { getStageColor: getStageColorRaw, getStageName } = useFestival();
  // Map shared's platform-neutral fallback sentinel to the web muted CSS var.
  const getStageColor = (stageId: string) => resolveStageColor(getStageColorRaw(stageId), 'var(--color-text-muted)');
  const { getCrewScopedOtherPicks } = useCrew();

  const b2bSeparator = currentFestival?.b2bSeparator;
  const stageColor = getStageColor(set.stageId);
  const stageName = getStageName(set.stageId) || 'Unknown';
  const myPick = getMyPick(set.id);
  const mustSeeLead = useNotificationPrefsStore((s) => s.prefs.mustSeeReminderMinutes);
  const { minutes: myReminder, isDefault: reminderIsDefault } = reminderLeadForSet(
    set.id,
    currentProfile?.reminders,
    currentProfile?.picks as Record<string, Priority> | undefined,
    mustSeeLead,
  );
  const artistName = artistDisplayName(set, b2bSeparator);
  const sub = artistSubtitle(set, b2bSeparator);
  const artistLinks = getSetLinks(set);
  const isB2B = (set.artists?.length || 0) > 1;
  const primaryArtist = set.artists?.[0];

  const allGenres = useMemo(() => {
    return [...new Set((set.artists || []).flatMap((a) => a.genres || []))].slice(0, 6);
  }, [set.artists]);

  const conflicts = useMemo(() => {
    if (!currentProfile) return [];
    const detected = detectConflicts(sets, (setId: string) => {
      const val = currentProfile.picks[setId];
      return (val as Priority) || null;
    });
    return detected
      .filter((c) => c.setA.id === set.id || c.setB.id === set.id)
      .map((c) => (c.setA.id === set.id ? c.setB : c.setA));
  }, [sets, currentProfile, set.id]);

  const others: CrewMemberPick[] = useMemo(() => {
    if (!currentProfile) return [];
    const raw = activeCrew ? getCrewScopedOtherPicks(set.id) : getOtherPicks(set.id);
    return raw.map((o) => {
      const profile = allProfiles.find((p) => p.id === o.profileId);
      const avatarUrl = (profile as { avatarUrl?: string | null } | undefined)?.avatarUrl;
      return {
        ...o,
        name: profile?.name || 'Unknown',
        avatar: (avatarUrl ?? undefined) as string | undefined,
      };
    });
  }, [currentProfile, activeCrew, set.id, getCrewScopedOtherPicks, getOtherPicks, allProfiles]);

  const crewNotes: CrewNote[] = useMemo(() => {
    return allProfiles
      .filter((p) => p.id !== currentProfile?.id && p.notes?.['crew:' + set.id])
      .map((p) => ({ name: p.name || 'Unknown', note: p.notes['crew:' + set.id]! }));
  }, [allProfiles, currentProfile?.id, set.id]);

  const whoTitle = useMemo(() => {
    if (activeCrew) {
      return others.length > 0
        ? `${activeCrew.name} (${others.length} going)`
        : `No one in ${activeCrew.name} going yet`;
    }
    if (others.length > 0) return `Who's Going (${others.length})`;
    // Non-crew picks arrive only as an anonymous count, so show the number without names.
    const total = getPickCount(set.id);
    return total > 0 ? `${total} going` : 'Nobody else going yet';
  }, [activeCrew, others.length, getPickCount, set.id]);

  return {
    currentFestival,
    festivalDays,
    currentProfile,
    b2bSeparator,
    stageColor,
    stageName,
    myPick,
    myReminder,
    reminderIsDefault,
    saveReminder,
    artistName,
    sub,
    artistLinks,
    isB2B,
    primaryArtist,
    allGenres,
    conflicts,
    others,
    crewNotes,
    whoTitle,
    savePick,
    saveNote,
    getOtherPicks,
    getStageName,
    getMyPick,
  };
}
