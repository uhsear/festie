import type { QueryClient } from '@tanstack/react-query';
import {
  beginInFlight,
  endInFlight,
  inFlightListKey,
  mergeInFlight,
  placeFirst,
  placeMeetingPoint,
  removeRow,
  settleRow,
  type Placer,
} from '@festie/shared/utils/inFlightRows';

export * from './savedCrewData';

type CrewListKind = 'polls' | 'expenses' | 'meeting-points';
type Row = { id: string };

// Where a new row sits in each list, matching the server's ORDER BY.
const PLACERS: Record<CrewListKind, Placer<never>> = {
  polls: placeFirst,
  expenses: placeFirst,
  'meeting-points': placeMeetingPoint,
};
const placerFor = <T extends Row>(kind: CrewListKind) => PLACERS[kind] as unknown as Placer<T>;

const isCrewListKind = (root: unknown): root is CrewListKind => typeof root === 'string' && root in PLACERS;

/**
 * A refetch that lands while a create's POST is open replaces the cache with a
 * list that lacks the placeholder. Put it back, so the row never blinks out.
 * One listener per QueryClient; it sees every fetch whichever queryFn ran it.
 */
const guarded = new WeakSet<QueryClient>();
function guardInFlightRows(qc: QueryClient): void {
  if (guarded.has(qc)) return;
  guarded.add(qc);
  qc.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    const [root, crewId] = event.query.queryKey;
    const data = event.query.state.data;
    if (!isCrewListKind(root) || typeof crewId !== 'string' || !Array.isArray(data)) return;
    const merged = mergeInFlight(inFlightListKey(root, crewId), data as Row[], placerFor<Row>(root));
    if (merged !== data) qc.setQueryData(event.query.queryKey, merged);
  });
}

/** Show a create at once: add a placeholder row (with a client id) to the crew list and return it. */
export function insertInFlightRow<T extends Row>(
  qc: QueryClient,
  kind: CrewListKind,
  crewId: string,
  build: (id: string) => T,
): T {
  guardInFlightRows(qc);
  const row = beginInFlight(inFlightListKey(kind, crewId), build);
  qc.setQueryData<T[]>([kind, crewId], (old = []) => placerFor<T>(kind)(old, row));
  return row;
}

/** The POST answered: the real (or queued) row takes the placeholder's place, under the same React key. */
export function settleInFlightRow<T extends Row>(qc: QueryClient, kind: CrewListKind, crewId: string, placeholderId: string, next: T): void {
  endInFlight(inFlightListKey(kind, crewId), placeholderId);
  qc.setQueryData<T[]>([kind, crewId], (old) => settleRow(old, placeholderId, next, placerFor<T>(kind)));
}

/** The POST failed: take the placeholder out again. */
export function dropInFlightRow(qc: QueryClient, kind: CrewListKind, crewId: string, placeholderId: string): void {
  endInFlight(inFlightListKey(kind, crewId), placeholderId);
  qc.setQueryData<Row[]>([kind, crewId], (old) => removeRow(old, placeholderId));
}
