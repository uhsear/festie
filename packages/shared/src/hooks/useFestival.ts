import { useCallback } from 'react';
import { useFestivalStore } from '../stores/festivalStore';
import { FestivalSet } from '../types';
import { STAGE_COLOR_FALLBACK } from '../utils/stageColor';
import { filterScheduleSets } from '../utils/scheduleFilters';
import { useViewAsTarget } from './useViewAs';

interface UseFestivalReturn {
  getDays: () => { index: number; date: string; label?: string }[];
  getCurrentDaySets: () => FestivalSet[];
  getFilteredSets: () => FestivalSet[];
  getStageColor: (stageId: string) => string;
  getStageName: (stageId: string) => string | undefined;
}

/** `query` replaces the store's search text, so a screen can filter by a deferred copy and let the typed letter paint first. */
export function useFestival(query?: string): UseFestivalReturn {
  const days = useFestivalStore((state) => state.days);
  const sets = useFestivalStore((state) => state.sets);
  const stages = useFestivalStore((state) => state.stages);
  const selectedDay = useFestivalStore((state) => state.selectedDay);
  const activeStages = useFestivalStore((state) => state.activeStages);
  const activeGenres = useFestivalStore((state) => state.activeGenres);
  const searchQuery = useFestivalStore((state) => query ?? state.searchQuery);
  const onlyMine = useFestivalStore((state) => state.onlyMine);
  // "My picks" is the only filter that reads the profile. Off, a pick or a mark must not make a new
  // getFilteredSets, which would resort the whole day.
  const myProfile = useFestivalStore((state) => (state.onlyMine ? state.currentProfile : undefined));
  const target = useViewAsTarget();

  const getDays = useCallback(() => {
    return days.map((day, index) => ({
      index,
      date: day.date,
      label: day.label || day.date,
    }));
  }, [days]);

  const getCurrentDaySets = useCallback(() => {
    if (selectedDay < 0 || selectedDay >= days.length) return [];
    // Filter by dayIndex (set by selectFestival when flattening)
    return sets.filter((s) => s.dayIndex === selectedDay);
  }, [selectedDay, days, sets]);

  const getFilteredSets = useCallback(
    () =>
      filterScheduleSets(getCurrentDaySets(), {
        activeStages,
        genres: activeGenres,
        stages,
        onlyMine,
        picks: myProfile?.picks,
        marks: myProfile?.interests,
        query: searchQuery,
        viewAsPicks: target?.picks,
      }),
    [getCurrentDaySets, activeStages, activeGenres, searchQuery, stages, onlyMine, myProfile, target],
  );

  // Use actual stage.color from API response. When a stage has no color we
  // return the platform-neutral STAGE_COLOR_FALLBACK sentinel (NOT a web CSS var
  // — shared must stay RN-safe); each platform maps it to its own muted value
  // via resolveStageColor (web → var(--text-muted), mobile → token).
  const getStageColor = useCallback(
    (stageId: string): string => {
      return stages.find((s) => s.id === stageId)?.color || STAGE_COLOR_FALLBACK;
    },
    [stages],
  );

  const getStageName = useCallback(
    (stageId: string): string | undefined => {
      return stages.find((s) => s.id === stageId)?.name;
    },
    [stages],
  );

  return {
    getDays,
    getCurrentDaySets,
    getFilteredSets,
    getStageColor,
    getStageName,
  };
}
