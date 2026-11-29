import { useCallback, useEffect, useMemo, useState } from 'react';
import { mapErrorToUserMessage } from '../services/errors';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import type { FestivalDay, FestivalSet, Priority, Profile } from '../types';
import { PRIORITY_WEIGHT } from '../utils/crewNudges';
import { assignCrewColors, buildCrewMix, crewProfilesFor, findFreeTogether, type FreeSlot } from '../utils/crewPlan';
import { resolveFestivalTimeZone } from '../utils/festivalTime';
import { buildCrewSplits, type CrewSplit, type CrewTogether } from '../utils/pickConflicts';
import { isAttending } from '../utils/crewDays';
import { byStartTime } from '../utils/scheduleFormat';
import { useCrewDaysIndex } from './useCrewDaysIndex';
import { useUnblockedProfiles } from './useCrew';

export interface CrewCompareColumn {
  profileId: string;
  userId: string;
  name: string;
  isMe: boolean;
  color: string;
}

export interface CrewCompareRow {
  set: FestivalSet;
  picks: Record<string, Priority | undefined>;
  pickers: number;
  topPriority: Priority;
  mine: Priority | undefined;
}

export interface CrewCompare {
  columns: CrewCompareColumn[];
  rows: CrewCompareRow[];
  freeTogether: FreeSlot[];
  /** Where members split up and which sets they see together; both empty for a crew of one. */
  split: CrewSplit[];
  together: CrewTogether[];
  /** Others who said Not going on the selected day, in member order. */
  notThere: CrewCompareColumn[];
  timeZone: string | undefined;
  /** No crewmate is in the grid and none is marked Not going: nothing to compare yet. False while a load runs or after it failed. */
  alone: boolean;
  /** The first load of crew picks is running and no crewmate is cached yet. */
  loading: boolean;
  refreshing: boolean;
  /** Set when the last crew picks load failed; cleared when the next one starts. */
  error: string | null;
  refresh: () => Promise<void>;
}

/**
 * The compare grid: one column per crew member (you first), one row per picked set on the selected day.
 * It reloads the festival's profiles once `ready` is true (the crew and festival have settled), so the grid
 * never relies on a stale cache; `refresh` reloads on demand.
 */
export function useCrewCompare(sort: 'time' | 'mix', ready = false): CrewCompare {
  const crewMembers = useCrewStore((s) => s.crewMembers);
  const crew = useCrewStore((s) => s.activeCrew);
  const sets = useFestivalStore((s) => s.sets) as FestivalSet[];
  const days = useFestivalStore((s) => s.days) as FestivalDay[];
  const allProfiles = useUnblockedProfiles() as Profile[];
  const currentProfile = useFestivalStore((s) => s.currentProfile) as Profile | null;
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const timeZone = useFestivalStore((s) => resolveFestivalTimeZone(s.currentFestival));
  const daysIndex = useCrewDaysIndex();
  const festivalId = useFestivalStore((s) => s.currentFestival?.id);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!festivalId) return;
    setRefreshing(true);
    setError(null);
    try {
      await useFestivalStore.getState().loadProfiles(festivalId);
    } catch (err) {
      setError(mapErrorToUserMessage(err, "Couldn't load crew picks."));
    } finally {
      setRefreshing(false);
    }
  }, [festivalId]);

  useEffect(() => {
    if (ready) void refresh();
  }, [refresh, ready]);

  const profiles = useMemo(
    () =>
      crewProfilesFor(
        allProfiles,
        [...crewMembers.map((m) => m.userId), ...(crew?.members ?? []).map((m) => m.userId)],
        currentProfile,
      ),
    [allProfiles, crewMembers, crew, currentProfile],
  );

  const ordered = useMemo(() => {
    const others = profiles.filter((p) => p.id !== currentProfile?.id);
    return currentProfile ? [currentProfile, ...others] : others;
  }, [profiles, currentProfile]);

  // You plus every member not marked Not going on the selected day. Your own column always stays.
  const dayProfiles = useMemo(
    () => ordered.filter((p) => p.id === currentProfile?.id || isAttending(daysIndex, p.userId, selectedDay)),
    [ordered, currentProfile, daysIndex, selectedDay],
  );

  // Colours come from the full crew so a member keeps their colour from day to day.
  const allColumns = useMemo(() => {
    const colors = assignCrewColors(ordered.map((p) => p.id));
    return ordered.map((p) => ({
      profileId: p.id,
      userId: p.userId,
      name: p.name || 'Crew member',
      isMe: p.id === currentProfile?.id,
      color: colors[p.id]!,
    }));
  }, [ordered, currentProfile]);

  const columns = useMemo(
    () => allColumns.filter((c) => dayProfiles.some((p) => p.id === c.profileId)),
    [allColumns, dayProfiles],
  );

  const notThere = useMemo(
    () => allColumns.filter((c) => !dayProfiles.some((p) => p.id === c.profileId)),
    [allColumns, dayProfiles],
  );

  const rows = useMemo(() => {
    const built = sets
      .filter((s) => s.dayIndex === selectedDay)
      .map((set) => {
        const picks: Record<string, Priority | undefined> = {};
        let pickers = 0;
        let top: Priority | null = null;
        for (const p of dayProfiles) {
          const priority = p.picks?.[set.id] as Priority | undefined;
          picks[p.id] = priority;
          if (!priority) continue;
          pickers += 1;
          if (!top || PRIORITY_WEIGHT[priority] > PRIORITY_WEIGHT[top]) top = priority;
        }
        return {
          set,
          picks,
          pickers,
          topPriority: top as Priority,
          mine: currentProfile?.picks?.[set.id] as Priority | undefined,
        };
      })
      .filter((r) => r.pickers > 0);
    if (sort === 'time') return built.sort((a, b) => byStartTime(a.set, b.set));
    const rank = new Map(
      buildCrewMix({ sets, days, profiles: dayProfiles, dayIndex: selectedDay, minCount: 1, limit: Infinity }).map(
        (e, idx) => [e.set.id, idx] as const,
      ),
    );
    return built.sort((a, b) => (rank.get(a.set.id) ?? 0) - (rank.get(b.set.id) ?? 0));
  }, [sets, days, dayProfiles, selectedDay, currentProfile, sort]);

  const freeTogether = useMemo(
    () => findFreeTogether({ sets, days, profiles: dayProfiles, dayIndex: selectedDay, nowMs: Date.now(), timeZone }),
    [sets, days, dayProfiles, selectedDay, timeZone],
  );

  const { split, together } = useMemo(
    () => buildCrewSplits({ sets, days, profiles: dayProfiles, dayIndex: selectedDay, timeZone }),
    [sets, days, dayProfiles, selectedDay, timeZone],
  );

  // Nothing cached yet looks the same as a crew of one, so a running or failed load must not read as "alone".
  const noCrewmates = columns.length <= 1 && notThere.length === 0;
  const loading = noCrewmates && refreshing;
  const alone = noCrewmates && !refreshing && !error;

  return { columns, rows, freeTogether, split, together, notThere, timeZone, alone, loading, refreshing, error, refresh };
}
