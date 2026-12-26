import type { Query, QueryClient } from '@tanstack/react-query';
import { onRowsDiscarded } from '@festie/shared/services/offlineQueue';
import { useUIStore } from '@festie/shared/stores/uiStore';
import {
  beginInFlight,
  endInFlight,
  inFlightListKey,
  keepRefused,
  mergeInFlight,
  placeFirst,
  placeMeetingPoint,
  removeRow,
  settleRow,
  type Placer,
} from '@festie/shared/utils/inFlightRows';

export * from './savedCrewData';

type CrewListKind = 'polls' | 'expenses' | 'meeting-points';
type Row = { id: string; _optimistic?: boolean };

// Where a new row sits in each list, matching the server's ORDER BY.
const PLACERS: Record<CrewListKind, Placer<never>> = {
  polls: placeFirst,
  expenses: placeFirst,
  'meeting-points': placeMeetingPoint,
};
const placerFor = <T extends Row>(kind: CrewListKind) => PLACERS[kind] as unknown as Placer<T>;

const isCrewListKind = (root: unknown): root is CrewListKind => typeof root === 'string' && root in PLACERS;

/**
 * A refetch replaces the cache with a list that lacks the rows only this device
 * has: a create whose POST is open, and one the server refused. Put them back,
 * so the first never blinks out and the second stays until it is dismissed.
 * One listener per QueryClient; it sees every fetch whichever queryFn ran it.
 */
const guarded = new WeakSet<QueryClient>();
export function guardCrewRows(qc: QueryClient): void {
  if (guarded.has(qc)) return;
  guarded.add(qc);
  // The unsent rows each list held last, because a 'success' event only has the new list.
  const unsent = new WeakMap<Query, Row[]>();
  const remember = (query: Query, rows: Row[]) => unsent.set(query, rows.filter((r) => r._optimistic));
  const listOf = ({ queryKey: [root, crewId], state: { data } }: Query) =>
    isCrewListKind(root) && typeof crewId === 'string' && Array.isArray(data) ? { root, crewId, data: data as Row[] } : null;
  // This is no read, so a list that was due for one stays due.
  const replace = ({ queryKey, state }: Query, rows: Row[]) =>
    qc.setQueryData(queryKey, rows, { updatedAt: state.isInvalidated ? 0 : state.dataUpdatedAt });
  const cache = qc.getQueryCache();
  for (const query of cache.getAll()) {
    const list = listOf(query);
    if (list) remember(query, list.data);
  }
  cache.subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    const { query } = event;
    const list = listOf(query);
    if (!list) return;
    const place = placerFor<Row>(list.root);
    const refusedPlace = list.root === 'meeting-points' ? place : undefined;
    const kept = keepRefused(list.data, unsent.get(query) ?? [], useUIStore.getState().failedSync, refusedPlace);
    const rows = mergeInFlight(inFlightListKey(list.root, list.crewId), kept, place);
    if (rows !== list.data) replace(query, rows);
    remember(query, rows);
  });
  onRowsDiscarded((isDiscarded) => {
    for (const query of cache.getAll()) {
      const list = listOf(query);
      if (list?.data.some(isDiscarded)) replace(query, list.data.filter((r) => !isDiscarded(r)));
    }
  });
}

/** Show a create at once: add a placeholder row (with a client id) to the crew list and return it. */
export function insertInFlightRow<T extends Row>(
  qc: QueryClient,
  kind: CrewListKind,
  crewId: string,
  build: (id: string) => T,
): T {
  guardCrewRows(qc);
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
