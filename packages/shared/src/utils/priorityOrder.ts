// Apart from crewNudges.ts, which re-exports both, because the festival store needs the weights on the first page load and not the nudges.
import type { Priority } from '../types/domain';

// Crew-overlap avatars cluster by priority: must first, then want, then maybe.
// Lower rank sorts earlier. Drives both the visible avatar order and the
// "N of your crew have this as a must" aria-label.
export const PRIORITY_RANK: Record<Priority, number> = {
  must: 0,
  'want-to-see': 1,
  maybe: 2,
};

// Weighted score per backer priority — drives the suggestion ranking so a set
// two crew-mates flagged as `must` outranks one three crew-mates merely
// `maybe`'d. Mirrors PRIORITY_RANK's must > want > maybe ordering.
// Re-exported from @festie/shared/constants so consumers that need "higher =
// more important" scoring (crew-plan digest, PlanQRShare sort) import once.
export const PRIORITY_WEIGHT: Record<Priority, number> = {
  must: 3,
  'want-to-see': 2,
  maybe: 1,
};
