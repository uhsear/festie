import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import type { PersistedClient, PersistQueryClientOptions } from '@tanstack/react-query-persist-client';
import { flushSync } from 'react-dom';
import { notifyManager, type QueryClient } from '@tanstack/react-query';
import { fetchMeetingPoints, useAuthStore, type CrewMeetingPoint } from '@festie/shared';
import {
  beginInFlight,
  endInFlight,
  inFlightListKey,
  mergeInFlight,
  placeFirst,
  placeMeetingPoint,
  removeRow,
  settleRow,
  withoutInFlight,
  type Placer,
} from '@festie/shared/utils/inFlightRows';

/**
 * Offline-survival persistence for the TanStack Query cache (web).
 *
 * Why: crew sub-features (PollsTab / MeetingPointsTab / ExpensesTab and the
 * crew.tsx tab badges) read entirely from the in-memory react-query cache. On a
 * page reload with no network — e.g. standing in a field at a festival — those
 * queries refetch from scratch and fall straight to skeleton -> error. By
 * snapshotting the cache to localStorage we let the user reopen their crew's
 * data offline.
 *
 * Session safety (shared browsers): we only persist because
 *   1. `buster` is keyed to the current user id, so a different user's restore
 *      is rejected (the dehydrated cache is discarded), AND
 *   2. main.tsx already calls `queryClient.clear()` on every auth-state change,
 *      which empties the cache before a new user's first query can be written.
 * We additionally restrict what is dehydrated to a crew/profile whitelist via
 * `shouldDehydrateQuery`, so no auth tokens or other volatile/sensitive queries
 * ever touch localStorage.
 */

const STORAGE_KEY = 'festie-rq-cache';
const MAX_AGE = 1000 * 60 * 60 * 24; // 24h

/**
 * Query-key roots that are safe to persist for offline reads. These are the
 * crew sub-feature keys actually used by the *Tab components and the crew.tsx
 * badges (confirmed against the source — see useCrewQuerySink.ts):
 *   ['meeting-points', crewId]   — MeetingPointsTab
 *   ['polls', crewId]            — PollsTab + crew.tsx open-poll badge
 *   ['expenses', crewId]         — ExpensesTab
 *   ['expense-balances', crewId] — ExpensesTab + crew.tsx unsettled badge
 *   ['crew-activity', crewId]    — ActivityTab
 * Anything else (auth, lineup, ratings, …) is intentionally NOT persisted.
 */
const PERSISTED_KEY_ROOTS = new Set<string>([
  'meeting-points',
  'polls',
  'expenses',
  'expense-balances',
  'settlement-plan',
  'crew-activity',
]);

export const meetingPointsQuery = (crewId: string) => ({
  queryKey: ['meeting-points', crewId] as const,
  queryFn: (): Promise<CrewMeetingPoint[]> => fetchMeetingPoints(crewId),
});

/** What an expense write changes beyond the list: the settle-up plan and the balances. */
export function invalidateCrewBalances(qc: QueryClient, crewId: string): void {
  for (const root of ['settlement-plan', 'expense-balances']) {
    void qc.invalidateQueries({ queryKey: [root, crewId] });
  }
}

/** Everything an expense write changes: the list, the settle-up plan and the balances. */
export function invalidateCrewMoney(qc: QueryClient, crewId: string): void {
  void qc.invalidateQueries({ queryKey: ['expenses', crewId] });
  invalidateCrewBalances(qc, crewId);
}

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

/**
 * Show a create at once: add a placeholder row (with a client id) to the crew list and return it.
 * `withRow` (closing the form) renders in the same commit as the row, not one after the other.
 */
export function insertInFlightRow<T extends Row>(
  qc: QueryClient,
  kind: CrewListKind,
  crewId: string,
  build: (id: string) => T,
  withRow?: () => void,
): T {
  guardInFlightRows(qc);
  let row!: T;
  notifyManager.batch(() => {
    row = beginInFlight(inFlightListKey(kind, crewId), build);
    qc.setQueryData<T[]>([kind, crewId], (old = []) => placerFor<T>(kind)(old, row));
    // The cache notifies observers from a timer, where React renders a store change before an ordinary state
    // update. flushSync keeps the row and the form close in one commit.
    if (withRow) notifyManager.schedule(() => flushSync(withRow));
  });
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

// A placeholder id means nothing after a reload, so it never reaches storage.
function stripInFlightRows(client: PersistedClient): string {
  const queries = client.clientState.queries.map((q) =>
    Array.isArray(q.state.data) ? { ...q, state: { ...q.state, data: withoutInFlight(q.state.data) } } : q,
  );
  return JSON.stringify({ ...client, clientState: { ...client.clientState, queries } });
}

const queryPersister = createSyncStoragePersister({
  storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  key: STORAGE_KEY,
  serialize: stripInFlightRows,
});

/**
 * persistOptions for <PersistQueryClientProvider>.
 *
 * `buster` is the current user id (or '' when logged out). When the active user
 * changes, the buster changes and any cache persisted under the old user is
 * discarded on restore — defence-in-depth alongside the clear()-on-auth-change
 * subscription in main.tsx. Read lazily at provider mount; restore happens once
 * at startup, and the clear() subscription handles in-session user switches.
 */
export function buildPersistOptions(): Omit<PersistQueryClientOptions, 'queryClient'> {
  return {
    persister: queryPersister,
    maxAge: MAX_AGE,
    buster: useAuthStore.getState().user?.id ?? '',
    dehydrateOptions: {
      shouldDehydrateQuery: (query) => {
        const root = query.queryKey?.[0];
        return typeof root === 'string' && PERSISTED_KEY_ROOTS.has(root);
      },
    },
  };
}
