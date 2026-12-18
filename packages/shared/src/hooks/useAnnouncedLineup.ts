import { useMemo } from 'react';
import { useFestivalStore, selectMyInterests } from '../stores';
import type { FestivalSet, LineupEntry } from '../types';
import {
  buildAnnouncedLineupModel,
  lineupEntryCardSet,
  lineupIsOver,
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
  // The clock only decides whether the festival is over. Depending on that boolean, not on `nowMs`,
  // keeps the model (and the cards built from it) the same object across the minute ticks.
  const over = lineupIsOver(festival, days, nowMs);
  return useMemo(
    () => buildAnnouncedLineupModel(festival, days, sets, selectedDay, over),
    [festival, days, sets, selectedDay, over],
  );
}

/** One act with no set, with the placeholder set its card renders. */
interface UnscheduledCard {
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
  const marks = useFestivalStore(selectMyInterests);
  // A pick changes the picks map but rarely this answer, so subscribe to the answer.
  const hasPicks = useFestivalStore((s) => hasAnyPickOrMark(s.currentProfile?.picks, selectMyInterests(s)));
  const { target } = useViewAs();
  return useMemo(
    () =>
      unscheduledCardEntries(model, {
        query: searchQuery,
        narrowed: isStageFilterActive(activeStages, stages.length) || activeGenres.length > 0 || target !== null,
        onlyMine,
        hasPicks,
        marks,
      }).map((entry) => ({ entry, set: lineupEntryCardSet(entry, model.cover[entry.id], festivalId) })),
    [model, searchQuery, activeStages, stages.length, activeGenres.length, target, onlyMine, hasPicks, marks, festivalId],
  );
}
