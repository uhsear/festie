import type { Query, QueryClient } from '@tanstack/react-query';
import type { MeetingPointPayload } from '@festie/shared/services';
import type { CreateCrewPollPayload } from '@festie/shared/services/crewPolls';
import { onRowsDiscarded, unsentWrites } from '@festie/shared/services/offlineQueue';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import type { CreateCrewExpenseRequest, CrewExpense, CrewMeetingPoint, CrewMember, CrewPoll } from '@festie/shared/types';
import {
  beginInFlight,
  endInFlight,
  inFlightListKey,
  isSaved,
  keepUnsent,
  mergeInFlight,
  placeFirst,
  placeMeetingPoint,
  removeRow,
  settleRow,
  type Placer,
} from '@festie/shared/utils/inFlightRows';
import { updatePendingCount } from '../hooks/useOfflineQueue';
import { downloadedMeetingPoints } from './savedCrewData';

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

export const crewMemberName = (members: readonly CrewMember[], userId: string): string => {
  const m = members.find((x) => x.userId === userId);
  return (m && (m.name || m.username)) || 'Someone';
};

/** The row a create shows until the server's row takes its place, from the body it sends. */
export const createdRow = {
  polls: (id: string, crewId: string, me: string, p: CreateCrewPollPayload): CrewPoll => ({
    id,
    crew_id: crewId,
    created_by: me,
    question: p.question,
    options: p.options,
    votes: [],
    closes_at: p.closesAt ?? null,
    closed: false,
    multi_answer: p.multiAnswer,
    created_at: new Date().toISOString(),
    set_refs: p.setRefs ?? null,
  }),
  'meeting-points': (id: string, crewId: string, me: string, p: MeetingPointPayload): CrewMeetingPoint => ({
    id,
    crew_id: crewId,
    created_by: me,
    label: p.label,
    location: p.location,
    type: p.type || 'during',
    meet_at: p.meetAt ?? null,
    stage_reference: p.stageReference ?? null,
    latitude: p.latitude ?? null,
    longitude: p.longitude ?? null,
    recurs_daily: p.recursDaily ?? false,
    active: true,
    created_at: new Date().toISOString(),
  }),
  expenses: (id: string, crewId: string, me: string, p: CreateCrewExpenseRequest, members: readonly CrewMember[]): CrewExpense => ({
    id,
    crew_id: crewId,
    paid_by: p.paidBy ?? me,
    created_by: me,
    split_amounts: p.shares ? Object.fromEntries(p.shares.map((sh) => [sh.userId, sh.cents])) : null,
    // A queued row has no server-resolved payer name, so read it from the crew members.
    paid_by_name: crewMemberName(members, p.paidBy ?? me),
    description: p.description,
    amount: p.amount,
    split_with: p.splitWith,
    category: p.category,
    planned: p.planned === true,
    created_at: new Date().toISOString(),
  }),
};

/**
 * Show the creates that wait in the queue. The saved lists can lack them: a page can close before its lists are saved.
 * Call it once the saved lists are restored, or it would keep them out.
 */
export async function showWaitingRows(qc: QueryClient): Promise<void> {
  const waitingWrites = await updatePendingCount();
  const me = useAuthStore.getState().user?.id;
  for (const { url, clientId, body, createdAt } of waitingWrites) {
    const [, crewId, kind] = /^\/crews\/([^/]+)\/([^/]+)$/.exec(url ?? '') ?? [];
    if (!crewId || !isCrewListKind(kind)) continue;
    const queryKey = [kind, crewId];
    // Without a saved list, the points of "Download for offline" would stay hidden behind this row.
    const rows = qc.getQueryData<Row[]>(queryKey) ?? (kind === 'meeting-points' ? downloadedMeetingPoints(crewId) : undefined) ?? [];
    if (rows.some((row) => row.id === clientId)) continue;
    const build = createdRow[kind] as (id: string, crewId: string, me: string, body: unknown, members: readonly CrewMember[]) => Row;
    const row = build(clientId, crewId, me ?? '', body, useCrewStore.getState().crewMembers);
    if (isSaved(row, rows, waitingWrites, me)) continue;
    const waiting = { ...row, created_at: new Date(createdAt).toISOString(), _optimistic: true };
    // This is no read, so the list stays due for one.
    qc.setQueryData(queryKey, placerFor<Row>(kind)(rows, waiting), { updatedAt: 0 });
  }
  const { unsentPayments } = useCrewStore.getState();
  if (unsentPayments.some((p) => isSaved(p, qc.getQueryData<Row[]>(['expenses', p.crew_id]) ?? [], waitingWrites, me))) {
    // The money tab compares the lists by rowKey while it renders, so it must render again.
    useCrewStore.setState({ unsentPayments: [...unsentPayments] });
  }
}

/**
 * A refetch replaces the cache with a list that lacks the rows only this device
 * has: a create whose POST is open, and one that waits or that the server refused. Put them back,
 * so the first never blinks out and the others stay until they are sent or dismissed.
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
    const writes = unsentWrites();
    const me = useAuthStore.getState().user?.id;
    const kept = keepUnsent(list.data, unsent.get(query) ?? [], writes, me, refusedPlace);
    // The money tab reads the pair from rowKey. The guard runs before the tab renders the new list.
    if (list.root === 'expenses') useCrewStore.getState().unsentPayments.forEach((p) => isSaved(p, list.data, writes, me));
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
