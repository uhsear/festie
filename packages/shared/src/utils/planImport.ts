import type { Priority } from '../types/domain';
import { PRIORITY_WEIGHT } from './crewNudges';
import { fromPickPriority, type PlanSnapshot } from './planSnapshot';

/** What scanning a friend's plan would change, computed before anything is written. */
export interface PlanImportPreview {
  festivalMismatch: boolean;
  /** New or upgraded picks. */
  toAdd: Array<{ setId: string; priority: Priority }>;
  /** Equal or stronger pick already in my plan. */
  alreadyHave: number;
  /** Set id not in the loaded lineup. */
  notInLineup: number;
  /** snapshot.picks.length */
  total: number;
  /** My old value for each toAdd set (undefined = unpicked), for undo via restorePicks. */
  previous: Record<string, Priority | undefined>;
}

// Same "never downgrade" order as bulkSavePicks: must > want-to-see > maybe.

/**
 * Preview a scanned plan against mine. Pure: writes nothing. Returns
 * `festivalMismatch: true` with nothing to add when the snapshot is for another
 * festival or there is no profile (`picks` undefined).
 */
export function previewPlanImport(
  snapshot: PlanSnapshot,
  mine: {
    currentFestivalId: string | null;
    picks: Record<string, Priority> | undefined;
    setIds: ReadonlySet<string>;
  },
): PlanImportPreview {
  const preview: PlanImportPreview = {
    festivalMismatch: false,
    toAdd: [],
    alreadyHave: 0,
    notInLineup: 0,
    total: snapshot.picks.length,
    previous: {},
  };
  const myPicks = mine.picks;
  if (!myPicks || snapshot.festivalId !== mine.currentFestivalId) {
    preview.festivalMismatch = true;
    return preview;
  }

  // Strongest wanted priority per set; the snapshot is untrusted and may repeat a set.
  const wanted = new Map<string, Priority>();
  for (const pick of snapshot.picks) {
    if (!mine.setIds.has(pick.setId)) {
      preview.notInLineup += 1;
      continue;
    }
    const priority = fromPickPriority(pick.priority);
    const best = wanted.get(pick.setId);
    if (!best || PRIORITY_WEIGHT[priority] > PRIORITY_WEIGHT[best]) wanted.set(pick.setId, priority);
  }

  for (const [setId, priority] of wanted) {
    const existing = myPicks[setId];
    if (existing && PRIORITY_WEIGHT[existing] >= PRIORITY_WEIGHT[priority]) {
      preview.alreadyHave += 1;
      continue;
    }
    preview.toAdd.push({ setId, priority });
    preview.previous[setId] = existing;
  }
  return preview;
}

type BulkSavePicks = (setIds: string[], priority: Priority) => Promise<number>;

/**
 * Write grouped picks through the store's offline-queued `bulkSavePicks`, one coalesced call per priority.
 * Returns the number of picks that really changed.
 */
export async function bulkSaveByPriority(
  byPriority: Partial<Record<Priority, string[]>>,
  bulkSavePicks: BulkSavePicks,
): Promise<number> {
  let added = 0;
  for (const [priority, setIds] of Object.entries(byPriority) as Array<[Priority, string[]]>) {
    added += await bulkSavePicks(setIds, priority);
  }
  return added;
}

/** Write a previewed import. Web and mobile both call this, so they write the same way. */
export async function applyPlanImport(preview: PlanImportPreview, bulkSavePicks: BulkSavePicks): Promise<number> {
  const byPriority: Partial<Record<Priority, string[]>> = {};
  for (const { setId, priority } of preview.toAdd) (byPriority[priority] ??= []).push(setId);
  return bulkSaveByPriority(byPriority, bulkSavePicks);
}
