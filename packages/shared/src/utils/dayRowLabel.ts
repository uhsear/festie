import type { FestivalDay } from '../types';
import { formatDayChip } from './scheduleFormat';

/** "Sat, Jul 11" for a row detail line; never the raw ISO date, even when the day has no label. */
export function dayRowLabel(day: Pick<FestivalDay, 'date' | 'label'>): string {
  const chip = formatDayChip(day);
  return chip.date ? `${chip.short}, ${chip.date}` : chip.short;
}
