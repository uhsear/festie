import { useMemo } from 'react';
import { useFestivalStore, selectMyInterests } from '../stores';
import type { FestivalSet, LineupEntry } from '../types';
import {
  announcedLineupModel,
  lineupEntryCardSet,
  unscheduledCardEntries,
  type AnnouncedLineupModel,
} from '../utils/lineup';
import { hasAnyPickOrMark, isStageFilterActive } from '../utils/scheduleFilters';
import { useViewAs } from './useViewAs';

/**
 * The announced lineup for the selected day, computed from the festival in the store. A screen calls
 * this once, decides whether the lineup replaces its empty state, and passes the model on. `nowMs` comes
 * from each app's own clock hook (`useNow`), so the "New" and "Just announced" badges follow the clock.
 */
export function useAnnouncedLineup(nowMs: number): AnnouncedLineupModel {
  const festival = useFestivalStore((s) => s.currentFestival);
  const days = useFestivalStore((s) => s.days);
  const sets = useFestivalStore((s) => s.sets);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  return useMemo(
    () => announcedLineupModel(festival, days, sets, selectedDay, nowMs),
    [festival, days, sets, selectedDay, nowMs],
  );
}

/** One act with no set, with the placeholder set its card renders. */
export interface UnscheduledCard {
  entry: LineupEntry;
  set: FestivalSet;
}

/**
 * The cards for acts with no set yet, under the same day, search and filter state as the set cards
 * (see unscheduledCardEntries). Web and mobile render them with their normal set card.
 */
export function useUnscheduledCards(model: AnnouncedLineupModel): UnscheduledCard[] {
  const festivalId = useFestivalStore((s) => s.currentFestival?.id ?? '');
  const stages = useFestivalStore((s) => s.stages);
  const activeStages = useFestivalStore((s) => s.activeStages);
  const activeGenres = useFestivalStore((s) => s.activeGenres);
  const searchQuery = useFestivalStore((s) => s.searchQuery);
  const onlyMine = useFestivalStore((s) => s.onlyMine);
  const picks = useFestivalStore((s) => s.currentProfile?.picks);
  const marks = useFestivalStore(selectMyInterests);
  const { target } = useViewAs();
  return useMemo(
    () =>
      unscheduledCardEntries(model, {
        query: searchQuery,
        narrowed: isStageFilterActive(activeStages, stages.length) || activeGenres.length > 0 || target !== null,
        onlyMine,
        hasPicks: hasAnyPickOrMark(picks, marks),
        marks,
      }).map((entry) => ({ entry, set: lineupEntryCardSet(entry, model.cover[entry.id], festivalId) })),
    [model, searchQuery, activeStages, stages.length, activeGenres.length, target, onlyMine, picks, marks, festivalId],
  );
}
