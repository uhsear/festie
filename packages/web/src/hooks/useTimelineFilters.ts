import { useMemo } from 'react';
import { useFestivalStore } from '@festie/shared/stores';
import { usePicks, useFestival } from '@festie/shared/hooks';
import { Stage } from '@festie/shared/types';
import { splitDaySets, timelineBounds, getConflictingSetIds } from '@festie/shared/utils';

const SLOT_MINUTES = 15;

export interface TimeBounds {
  minMin: number;
  maxMin: number;
  totalSlots: number;
}

export function useTimelineFilters() {
  const currentFestival = useFestivalStore((state) => state.currentFestival);
  const stages = useFestivalStore((state) => state.stages);
  const selectedDay = useFestivalStore((state) => state.selectedDay);
  const activeStages = useFestivalStore((state) => state.activeStages);
  const { getMyPick } = usePicks();
  const { getFilteredSets } = useFestival();

  // Ensure all stages are active if none selected
  const effectiveActiveStages = useMemo(() => {
    if (!activeStages || activeStages.length === 0) {
      return stages.map((st: Stage) => st.id);
    }
    return activeStages;
  }, [activeStages, stages]);

  const visibleStages = useMemo(() => {
    return stages.filter((st: Stage) => effectiveActiveStages.includes(st.id));
  }, [stages, effectiveActiveStages]);

  // Day, stage chips, My picks and search come from the shared filter.
  const allDaySets = useMemo(() => getFilteredSets(), [getFilteredSets]);

  // Timed sets on a stage with no column join the TBA list, so they are not drawn nowhere or counted in the time range.
  const { timedSets, timelessSets } = useMemo(
    () => splitDaySets(allDaySets, stages, currentFestival?.b2bSeparator),
    [allDaySets, stages, currentFestival?.b2bSeparator],
  );

  // Conflict detection
  const conflictIds = useMemo(() => getConflictingSetIds(allDaySets, getMyPick), [allDaySets, getMyPick]);

  // Calculate time bounds
  const timeBounds = useMemo((): TimeBounds | null => {
    const range = timelineBounds(timedSets, SLOT_MINUTES);
    return range && { ...range, totalSlots: (range.maxMin - range.minMin) / SLOT_MINUTES };
  }, [timedSets]);

  return {
    currentFestival,
    stages,
    selectedDay,
    visibleStages,
    allDaySets,
    timedSets,
    timelessSets,
    conflictIds,
    timeBounds,
  };
}
