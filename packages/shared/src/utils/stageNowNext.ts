import type { FestivalDay, FestivalSet } from '../types/domain';
import { selectNowNext, type DayOfSet } from './nowNext';

interface StageNowNextInput {
  stageId: string;
  sets: FestivalSet[];
  days: ReadonlyArray<Pick<FestivalDay, 'date'>>;
  nowMs: number;
  timeZone?: string;
}

/** Who is on one stage now and who follows, from the whole lineup. */
export function stageNowNext({ stageId, sets, days, nowMs, timeZone }: StageNowNextInput): {
  now: DayOfSet | null;
  next: DayOfSet | null;
} {
  // `phase` is ignored: worked out from one stage's sets, it does not describe the festival.
  const { current, upcoming } = selectNowNext({
    sets: sets.filter((s) => s.stageId === stageId),
    days,
    nowMs,
    timeZone,
    upcomingLimit: 1,
  });
  return { now: current[0] ?? null, next: upcoming[0] ?? null };
}
