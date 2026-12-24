import type { ReactNode } from 'react';
import { Music, SearchX, SlidersHorizontal } from 'lucide-react';
import { useFestivalStore } from '@festie/shared/stores';
import { useViewAs } from '@festie/shared/hooks';
import {
  hasAnyPickOrMark,
  isStageFilterActive,
  scheduleEmptyCopy,
  scheduleEmptyReason,
  searchEmptyCopy,
  searchHiddenByFilters,
} from '@festie/shared/utils';
import { useListQuery } from '../../hooks/useListQuery';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import EmptyState from '../ui/EmptyState';

interface ScheduleEmptyStateProps {
  dayLabel: string;
  otherDayMatches?: ReactNode;
  dayFallback: { title: string; description: string; illustration?: 'lineup' };
}

/** Empty list that blames the filter that caused it and offers the button that undoes it. */
export default function ScheduleEmptyState({ dayLabel, otherDayMatches, dayFallback }: ScheduleEmptyStateProps) {
  const searchQuery = useListQuery();
  const onlyMine = useFestivalStore((s) => s.onlyMine);
  const activeStages = useFestivalStore((s) => s.activeStages);
  const stages = useFestivalStore((s) => s.stages);
  const picks = useFestivalStore((s) => s.currentProfile?.picks);
  const marks = useFestivalStore((s) => s.currentProfile?.interests);
  const sets = useFestivalStore((s) => s.sets);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const setSearchQuery = useFestivalStore((s) => s.setSearchQuery);
  const activeGenres = useFestivalStore((s) => s.activeGenres);
  const clearScheduleFilters = useFestivalStore((s) => s.clearScheduleFilters);
  const undoScheduleFilter = useFestivalStore((s) => s.undoScheduleFilter);

  const { target } = useViewAs();

  const reason = scheduleEmptyReason({
    query: searchQuery,
    onlyMine,
    hasAnyPick: hasAnyPickOrMark(picks, marks),
    stageFilterActive: isStageFilterActive(activeStages, stages.length),
    genreFilterActive: (activeGenres?.length ?? 0) > 0,
    viewAsName: target?.name,
  });

  if (reason === 'search') {
    const daySets = sets.filter((s) => s.dayIndex === selectedDay);
    const hidden = searchHiddenByFilters(daySets, searchQuery, stages);
    const copy = searchEmptyCopy(searchQuery, dayLabel, !!otherDayMatches, hidden);
    return (
      <>
        <EmptyState
          icon={<SearchX className="w-12 h-12" aria-hidden="true" />}
          title={copy.title}
          description={copy.message}
          cta={{
            label: copy.actionLabel,
            onClick: () => (hidden ? clearScheduleFilters({ keepSearch: true }) : setSearchQuery('')),
          }}
        />
        {otherDayMatches}
      </>
    );
  }
  if (reason === 'day') {
    return (
      <EmptyState
        icon={<Music className="w-12 h-12" aria-hidden="true" />}
        illustration={dayFallback.illustration}
        title={dayFallback.title}
        description={dayFallback.description}
      />
    );
  }
  const copy = scheduleEmptyCopy(reason, dayLabel, target?.name);
  return (
    <EmptyState
      icon={
        reason === 'picks' || reason === 'viewAs' ? (
          <CONCEPT_ICON.picks className="w-12 h-12" aria-hidden="true" />
        ) : (
          <SlidersHorizontal className="w-12 h-12" aria-hidden="true" />
        )
      }
      title={copy.title}
      description={copy.message}
      cta={{
        label: copy.actionLabel ?? '',
        onClick: () => undoScheduleFilter(reason),
      }}
    />
  );
}
