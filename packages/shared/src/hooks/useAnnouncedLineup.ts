import { useMemo } from 'react';
import { useFestivalStore, selectMyInterests } from '../stores';
import type { FestivalSet, LineupEntry } from '../types';
import {
  buildAnnouncedLineupModel,
  hasSetOnStage,
  lineupEntryCardSet,
  lineupIsOver,
  unscheduledCardEntries,
  type AnnouncedLineupModel,
} from '../utils/lineup';
import { hasAnyPickOrMark, isStageFilterActive } from '../utils/scheduleFilters';
import { useViewAsTarget } from './useViewAs';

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
  /** The act has no announced day and the festival has several, so it is listed under each one: the card must say so. */
  dayTba: boolean;
}

/**
 * The cards for acts with no set yet, under the same day, search and filter state as the set cards
 * (see unscheduledCardEntries). Web and mobile render them with their normal set card.
 *
 * A stage or genre filter that no set can match counts as off, so a stored one does not hide the acts.
 * Pass `filtersNeedSets: false` on a screen that still shows such a filter as on. `query` replaces the store's
 * search text, as in useFestival.
 */
export function useUnscheduledCards(
  model: AnnouncedLineupModel,
  { filtersNeedSets = true, query }: { filtersNeedSets?: boolean; query?: string } = {},
): UnscheduledCard[] {
  const festivalId = useFestivalStore((s) => s.currentFestival?.id ?? '');
  const stageFilterOn = useFestivalStore(
    (s) => isStageFilterActive(s.activeStages, s.stages.length) && (!filtersNeedSets || hasSetOnStage(s.sets, s.stages)),
  );
  const genreFilterOn = useFestivalStore((s) => s.activeGenres.length > 0 && (!filtersNeedSets || s.sets.length > 0));
  const searchQuery = useFestivalStore((s) => query ?? s.searchQuery);
  const onlyMine = useFestivalStore((s) => s.onlyMine);
  const marks = useFestivalStore(selectMyInterests);
  // A pick changes the picks map but rarely this answer, so subscribe to the answer.
  const hasPicks = useFestivalStore((s) => hasAnyPickOrMark(s.currentProfile?.picks, selectMyInterests(s)));
  const target = useViewAsTarget();
  return useMemo(
    () =>
      unscheduledCardEntries(model, {
        query: searchQuery,
        narrowed: stageFilterOn || genreFilterOn || target !== null,
        onlyMine,
        hasPicks,
        marks,
      }).map((entry) => {
        const set = lineupEntryCardSet(entry, model.cover[entry.id], festivalId);
        return { entry, set, dayTba: set.dayIndex === undefined && model.days.length > 1 };
      }),
    [model, searchQuery, stageFilterOn, genreFilterOn, target, onlyMine, hasPicks, marks, festivalId],
  );
}
