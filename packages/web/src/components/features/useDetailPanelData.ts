import { useMemo } from 'react';
import { FestivalSet, Priority } from '@festie/shared/types';
import { usePicks, useFestival, useSetCrew, useFestivalReadOnly } from '@festie/shared/hooks';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useNotificationPrefsStore } from '@festie/shared/stores';
import {
  artistDisplayName,
  artistSubtitle,
  clashingSets,
  getSetLinks,
  resolveStageColor,
  reminderLeadForSet,
  setDetailStageName,
  whoGoingTitle,
} from '@festie/shared/utils';

export function useDetailPanelData(set: FestivalSet) {
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const festivalDays = useFestivalStore((s) => s.days);
  const currentProfile = useFestivalStore((s) => s.currentProfile);
  const sets = useFestivalStore((s) => s.sets);
  const { activeCrew, others, crewNotes } = useSetCrew(set);

  const { getMyPick, savePick, getPickCount, saveReminder } = usePicks();
  const { getStageColor: getStageColorRaw, getStageName } = useFestival();
  // Map shared's platform-neutral fallback sentinel to the web muted CSS var.
  const getStageColor = (stageId: string) => resolveStageColor(getStageColorRaw(stageId), 'var(--color-text-muted)');

  const b2bSeparator = currentFestival?.b2bSeparator;
  const stageColor = getStageColor(set.stageId);
  const stageName = setDetailStageName(getStageName(set.stageId));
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
    return [...new Set((set.artists || []).flatMap((a) => a.genres || []))];
  }, [set.artists]);

  const myPicks = currentProfile?.picks;
  const conflicts = useMemo(() => clashingSets(sets, myPicks, set.id), [sets, myPicks, set.id]);

  // Non-crew picks arrive only as an anonymous count, so the title shows the number without names.
  // A crew view lists named members, so the anonymous count only applies outside a crew.
  const whoTotal = activeCrew ? 0 : getPickCount(set.id);
  const whoTitle = whoGoingTitle({ crewName: activeCrew?.name, going: others.length, total: whoTotal, over: useFestivalReadOnly() });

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
    whoTotal,
    savePick,
    getMyPick,
  };
}
