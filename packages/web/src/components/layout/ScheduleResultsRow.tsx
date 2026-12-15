import { useLocation } from '@tanstack/react-router';
import { useFestivalStore } from '@festie/shared/stores';
import { useFestival, useViewAs } from '@festie/shared/hooks';
import { useAnnouncedLineup, useUnscheduledCards } from '@festie/shared/hooks/useAnnouncedLineup';
import { hasAnyPickOrMark, isStageFilterActive, scheduleResultsSummary } from '@festie/shared/utils';
import { useNow } from '../../hooks/useSetStatus';
import { cn } from '../../lib/utils';

/** One line under the filter bar: how many sets the filters leave, with a way to undo them. */
export default function ScheduleResultsRow() {
  const { pathname } = useLocation();
  const stages = useFestivalStore((s) => s.stages);
  const activeStages = useFestivalStore((s) => s.activeStages);
  const activeGenres = useFestivalStore((s) => s.activeGenres);
  const searchQuery = useFestivalStore((s) => s.searchQuery);
  const onlyMine = useFestivalStore((s) => s.onlyMine);
  const picks = useFestivalStore((s) => s.currentProfile?.picks);
  const marks = useFestivalStore((s) => s.currentProfile?.interests);
  const setSearchQuery = useFestivalStore((s) => s.setSearchQuery);
  const setOnlyMine = useFestivalStore((s) => s.setOnlyMine);
  const setActiveStages = useFestivalStore((s) => s.setActiveStages);
  const setActiveGenres = useFestivalStore((s) => s.setActiveGenres);
  const { getFilteredSets } = useFestival();
  const { target, clear } = useViewAs();
  // Cards also lists the acts with no set yet, each as a set card, so the count includes them.
  const entryCards = useUnscheduledCards(useAnnouncedLineup(useNow()));

  const mineActive = onlyMine && hasAnyPickOrMark(picks, marks);
  const stageActive = isStageFilterActive(activeStages, stages.length);
  if (searchQuery.trim() === '' && !mineActive && !stageActive && activeGenres.length === 0 && !target) return null;

  const sets = getFilteredSets();
  const timedView = pathname === '/timeline' || pathname === '/grid';
  const tbaCount = timedView ? sets.filter((s) => !s.startTime || !s.endTime).length : undefined;
  const summary = scheduleResultsSummary({
    count: sets.length + (timedView ? 0 : entryCards.length),
    onlyMine: mineActive,
    activeStageCount: stageActive ? activeStages.length : 0,
    activeGenreCount: activeGenres.length,
    tbaCount,
    viewAsName: target?.name,
  });

  return (
    <div className="flex items-center gap-[var(--space-3)] px-6 type-caption text-text-muted">
      <span aria-live="polite">{summary}</span>
      <button
        type="button"
        aria-label="Clear all filters"
        onClick={() => {
          setSearchQuery('');
          setOnlyMine(false);
          setActiveStages([]);
          setActiveGenres([]);
          clear();
        }}
        className={cn(
          'min-h-[44px] px-2 cursor-pointer font-semibold text-accent-aqua',
          'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
        )}
      >
        Clear all
      </button>
    </div>
  );
}
