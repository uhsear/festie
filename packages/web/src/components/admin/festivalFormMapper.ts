import { sortLineup } from '@festie/shared/utils';
import type { AdminFestivalDetail } from '@festie/shared/services/festivalAdmin';
import type { Day } from './DayEditor';
import type { Festival as FormFestival } from './FestivalEditForm';

/** Fields of the detail that live outside the form (the status panel reads them). */
type DetailOnly = 'checklist' | 'publishedAt' | 'updatedByUsername' | 'publishRequestedAt' | 'publishReviewNote';

/**
 * Saved festival to form state. Every day gets an id (the list endpoint omits them)
 * and each day's sets sort by stage, then start time.
 */
export function toFormFestival(full: Omit<AdminFestivalDetail, DetailOnly>): Partial<FormFestival> {
  const stages = full.stages ?? [];
  const days: Day[] = (full.days ?? []).map((d, i) => ({
    id: d.id ?? `day-${i}`,
    label: d.label ?? '',
    date: d.date ?? '',
    sets: sortLineup(d.sets ?? [], stages),
  }));
  return { ...full, stages, days };
}
