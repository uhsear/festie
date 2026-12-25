import { api } from './api';
import { isApiClientError, mapErrorToUserMessage } from './errors';
import { CHECKIN_COPY } from '../constants/pageCopy';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import type { SosViewer } from '../types';
import type { SosPosition } from './sos';

export interface CheckinState {
  dueAt: string;
  minutes: number;
}

/** The timers this device last heard of, by person and crew: a sign-out without signal still knows them. In memory only. */
const known = new Map<string, CheckinState>();
const keyOf = (crewId: string) => `${useAuthStore.getState().user?.id}:${crewId}`;

/** Start a check-in timer. Online-only: never queued offline. */
export async function startCheckin(crewId: string, body: { minutes: number; position?: SosPosition }): Promise<CheckinState> {
  const key = keyOf(crewId);
  const timer = await api.post<CheckinState>(`/crews/${crewId}/checkin`, body);
  known.set(key, timer);
  return timer;
}

/** Stop the timer ("I'm OK"). Online-only. */
export async function finishCheckin(crewId: string): Promise<{ cleared: boolean }> {
  const key = keyOf(crewId);
  const res = await api.post<{ cleared: boolean }>(`/crews/${crewId}/checkin/done`);
  known.delete(key);
  return res;
}

export async function getCheckin(crewId: string): Promise<CheckinState | null> {
  const key = keyOf(crewId);
  const { checkin } = await api.get<{ checkin: CheckinState | null }>(`/crews/${crewId}/checkin`);
  if (checkin) known.set(key, checkin);
  else known.delete(key);
  return checkin;
}

/** How long a sign-out waits for the server. */
const SIGN_OUT_WAIT_MS = 1_500;

/** The crews in which my check-in timer runs, asked before a sign-out. A read that fails or is slow leaves what this device knows. */
export async function runningCheckins(): Promise<string[]> {
  const { crews, activeCrew } = useCrewStore.getState();
  const ids = [...new Set([...crews, ...(activeCrew ? [activeCrew] : [])].map((c) => c.id))];
  if (ids.length === 0) return [];
  await Promise.race([
    Promise.all(ids.map((id) => getCheckin(id).catch((err) => console.warn('[checkin] read before sign-out failed', err)))),
    new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS)),
  ]);
  return ids.filter((id) => Date.parse(known.get(keyOf(id))?.dueAt ?? '') > Date.now());
}

/** Ends these timers. Resolves to null, or to why the person must stay signed in and look. */
export async function endCheckins(crewIds: string[]): Promise<string | null> {
  const results = await Promise.allSettled(crewIds.filter((id) => known.has(keyOf(id))).map(finishCheckin));
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) return checkinErrorMessage(failed.reason, 'done');
  return results.every((r) => r.status === 'fulfilled' && r.value.cleared) ? null : CHECKIN_COPY.ended;
}

/** Tell the crew you have seen a raiser's SOS, then merge the returned viewer list into the store. */
export async function markSosSeen(crewId: string, raiserId: string): Promise<void> {
  const data = await api.post<{ seenBy: SosViewer[] }>(`/crews/${crewId}/sos/seen`, { raiserId });
  useLiveLocationStore.getState().applySosSeen(raiserId, data.seenBy);
}

export function checkinErrorMessage(err: unknown, action: 'start' | 'done'): string {
  const start = action === 'start';
  if (isApiClientError(err)) {
    if (err.isNetworkError || err.status === 0) {
      return start
        ? 'No signal — the timer did not start. Tell your crew where you are going another way.'
        : 'No signal — your timer is still running. Try again, or your crew gets an SOS when it ends.';
    }
    if (err.status === 503) {
      return start
        ? 'Check-in timers are not available right now. Tell your crew where you are going.'
        : 'Check-in timers are not available right now.';
    }
    if (err.status === 403) return "You're not in this crew any more.";
  }
  return mapErrorToUserMessage(err, start ? 'Could not start the timer. Try again.' : 'Could not stop the timer. Try again.');
}
