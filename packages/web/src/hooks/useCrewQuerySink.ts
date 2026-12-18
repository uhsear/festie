import { useMemo } from 'react';
import { isCancelledError, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { CrewMeetingPoint, CrewPoll } from '@festie/shared';
import { hasInFlight, inFlightListKey, settledHere, whenInFlightSettled, type ListKind } from '@festie/shared/utils/inFlightRows';
import { invalidateCrewMoney, meetingPointsQuery } from '../lib/queryPersist';
import { pollsQueryOptions } from './useCrewAttention';
import type { CrewRealtimeSink } from '@festie/shared/realtime/crewRealtimeSink';

/**
 * Web adapter for the shared CrewRealtimeSink.
 *
 * Web crew sub-features (polls, meeting points, expenses) are TanStack-Query
 * backed — they live in PollsTab / MeetingPointsTab / ExpensesTab. So the
 * sink's job is to invalidate the matching query keys and let TanStack Query
 * refetch. Meeting points and polls are also read from the crewStore by the
 * crew plan, so the sink copies the fetched query result into the store (no second request). Home base is the exception: the
 * web crew route reads activeCrew.homeBaseLocation/Time straight from the
 * crewStore, so that intent applies to the store instead.
 *
 * Event -> query-key mapping (keys confirmed against the *Tab components):
 *   onMeetingPointUpsert / onMeetingPointRemoved -> ['meeting-points', crewId]
 *   onPollCreated / onPollVoted / onPollClosed   -> ['polls', crewId]
 *   onExpensesChanged   -> ['expenses', crewId] + ['expense-balances', crewId]
 *   onPackingChanged / onRidesChanged -> crewStore.loadPacking / loadRides (store, not Query)
 *   onActivityLogged    -> ['crew-activity', crewId]
 *   onHomeBaseUpdated   -> crewStore.applyHomeBaseUpdate (store, not Query)
 *   onReconnectResync   -> all of the above lists, skipped while writes are queued
 *   onDaysUpdated       -> crewStore.applyCrewDays (store; Compare and Members read it)
 *
 * The crewId passed to each method is the already-guarded active crew id
 * (the shared router scopes poll/expense events to the active crew), so
 * invalidating ['<key>', crewId] always targets the open crew's data.
 */
export function buildCrewQuerySink(queryClient: QueryClient): CrewRealtimeSink {
  // A newer invalidate cancels the older in-flight fetch; that is routine, not a failure worth a console warning.
  const warnUnlessCancelled = (message: string) => (err: unknown) => {
    if (!isCancelledError(err)) console.warn(message, err);
  };
  const pollsIntoStore = (list: CrewPoll[]) =>
    useCrewStore.setState({
      polls: list.map((p) => ({
        ...p,
        votes: (p.votes || []).filter((v) => v && v.user_id && typeof v.option === 'number'),
      })),
    });
  // The author's own create echoes back. When the cache already holds what the event names, a reload only
  // repeats the POST response, so skip it. Held ids decide, never the author: another member's concurrent
  // change names an id the cache lacks (or differs on), and that still reloads. An echo that beats the POST
  // response waits for it, so it sees the settled row.
  const unlessHeld = (kind: ListKind, crewId: string, isHeld: (rows: Record<string, unknown>[]) => boolean, onHeld: () => void, reload: () => void) => {
    const decide = () => {
      const rows = queryClient.getQueryData<Record<string, unknown>[]>([kind, crewId]);
      if (rows && isHeld(rows)) onHeld();
      else reload();
    };
    const listKey = inFlightListKey(kind, crewId);
    if (hasInFlight(listKey)) void whenInFlightSettled(listKey).then(decide);
    else decide();
  };
  // One fetch per event: invalidate (an active observer refetches), then fetchQuery
  // joins that in-flight request or starts it. The result is written into the store.
  const reloadMeetingPoints = (crewId: string) => {
    void queryClient.invalidateQueries({ queryKey: ['meeting-points', crewId] });
    queryClient
      .fetchQuery({ ...meetingPointsQuery(crewId), staleTime: 0 })
      .then((meetingPoints) => useCrewStore.setState({ meetingPoints }))
      .catch(warnUnlessCancelled('Crew meeting points reload failed'));
  };
  const reloadPolls = (crewId: string) => {
    void queryClient.invalidateQueries({ queryKey: ['polls', crewId] });
    queryClient
      .fetchQuery({ ...pollsQueryOptions(crewId), staleTime: 0 })
      .then((list) => pollsIntoStore(list as unknown as CrewPoll[]))
      .catch(warnUnlessCancelled('Crew polls reload failed'));
  };
  const sink: CrewRealtimeSink = {
    onHomeBaseUpdated: (crewId, payload) => {
      useCrewStore.getState().applyHomeBaseUpdate(crewId, payload);
    },
    onDaysUpdated: (_crewId, payload) => {
      useCrewStore.getState().applyCrewDays(payload);
    },
    // An upsert event carries the whole row; when the cache already holds every field it names, the echo is repeating our own write.
    onMeetingPointUpsert: (crewId, meetingPoint) =>
      unlessHeld(
        'meeting-points',
        crewId,
        (rows) => {
          const held = rows.find((r) => r.id === meetingPoint.id);
          const fields = Object.entries(meetingPoint as unknown as Record<string, unknown>).filter(([k]) => k !== 'crewId');
          return !!held && fields.every(([k, v]) => JSON.stringify(held[k]) === JSON.stringify(v));
        },
        () => useCrewStore.setState({ meetingPoints: queryClient.getQueryData<CrewMeetingPoint[]>(['meeting-points', crewId]) ?? [] }),
        () => reloadMeetingPoints(crewId),
      ),
    onMeetingPointRemoved: reloadMeetingPoints,
    onPollCreated: (crewId, _partial, pollIds) =>
      unlessHeld(
        'polls',
        crewId,
        (rows) => !!pollIds?.length && pollIds.every((id) => rows.some((r) => r.id === id)),
        () => pollsIntoStore(queryClient.getQueryData<CrewPoll[]>(['polls', crewId]) ?? []),
        () => reloadPolls(crewId),
      ),
    onPollVoted: reloadPolls,
    onPollClosed: reloadPolls,
    // Nothing to reload when every added expense is one this client created and the cache holds: its own mutation already refetched
    // the balances and plan. A row that reached the cache another way (a refetch) may predate its balances, so that echo reloads.
    onExpensesChanged: (crewId, addedIds) =>
      unlessHeld(
        'expenses',
        crewId,
        (rows) => !!addedIds?.length && addedIds.every((id) => settledHere(id) && rows.some((r) => r.id === id)),
        () => undefined,
        () => invalidateCrewMoney(queryClient, crewId),
      ),
    onPackingChanged: (crewId) => {
      if (useCrewStore.getState().activeCrew?.id !== crewId) return;
      void useCrewStore
        .getState()
        .loadPacking(crewId)
        .catch((err) => console.warn('Crew packing reload failed', err));
    },
    onRidesChanged: (crewId) => {
      if (useCrewStore.getState().activeCrew?.id !== crewId) return;
      void useCrewStore
        .getState()
        .loadRides(crewId)
        .catch((err) => console.warn('Crew rides reload failed', err));
    },
    onActivityLogged: (crewId) => {
      void queryClient.invalidateQueries({ queryKey: ['crew-activity', crewId] });
    },
    // ── Live Location + SOS → the ephemeral, non-persisted liveLocationStore ──
    // Unlike the crew sub-features above, live location is NOT TanStack-Query
    // backed: coordinates are deliberately never written to disk or to the query
    // cache. They flow straight into useLiveLocationStore (in-memory only), which
    // the CrewMap + LiveLocationControls subscribe to. The shared router has
    // already guarded each payload to the active crew before calling these.
    onLocationPeerUpdate: (_crewId, peer) => {
      useLiveLocationStore.getState().applyPeerUpdate(peer);
    },
    onLocationPeerStopped: (_crewId, userId) => {
      useLiveLocationStore.getState().removePeer(userId);
    },
    onSosRaised: (_crewId, sos) => {
      useLiveLocationStore.getState().applySos(sos);
    },
    onSosResync: (crewId) => {
      void useLiveLocationStore.getState().loadActiveSos(crewId);
    },
    onSosCleared: (_crewId, userId) => {
      // Only the named raiser — a bare clearSos() drops every SOS in the store.
      useLiveLocationStore.getState().clearSos(userId);
    },
    onReconnectResync: (crewId) => {
      // Mid-drain the queue refreshes these lists itself; a reload now could drop optimistic rows.
      if (useUIStore.getState().pendingSync > 0) return;
      reloadMeetingPoints(crewId);
      reloadPolls(crewId);
      sink.onExpensesChanged(crewId);
      sink.onActivityLogged(crewId);
      sink.onPackingChanged(crewId);
      sink.onRidesChanged(crewId);
      // Statuses live in the zustand store, not TanStack Query, so refetchOnReconnect misses them.
      if (useCrewStore.getState().activeCrew?.id !== crewId) return;
      void useCrewStore
        .getState()
        .loadStatuses(crewId)
        .catch((err) => console.warn('Crew statuses reload failed', err));
    },
  };
  return sink;
}

/** Hook wrapper: memoizes the sink against the queryClient identity. */
export function useCrewQuerySink(): CrewRealtimeSink {
  const queryClient = useQueryClient();
  return useMemo(() => buildCrewQuerySink(queryClient), [queryClient]);
}
