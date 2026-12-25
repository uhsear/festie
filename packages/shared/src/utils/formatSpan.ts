import { fmtDurationMinutes } from './scheduleFormat';

/** A length of time in whole minutes: "19 min", "1 h 20 min", "2 h". `short` is for a narrow tile: "40m", "1h 20m". */
export function formatSpan(minutes: number, { short = false }: { short?: boolean } = {}): string {
  const span = fmtDurationMinutes(minutes);
  return short ? span.replace(/ (h|m)(?:in)?\b/g, '$1') : span;
}
