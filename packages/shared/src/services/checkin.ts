import { api } from './api';
import { isApiClientError, mapErrorToUserMessage } from './errors';
import { CHECKIN_COPY } from '../constants/pageCopy';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import type { Crew, SosViewer } from '../types';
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

export interface RunningCheckins {
  /** The crews in which my timer runs. */
  crewIds: string[];
  /** What the sign-out question says. 'unknown': no timer found, and not every crew gave an answer. */
  timer: boolean | 'unknown';
}

/** My running check-in timers, asked before a sign-out. Without an answer in time, a timer this device knows of still counts. */
export async function runningCheckins(): Promise<RunningCheckins> {
  const { crews, activeCrew } = useCrewStore.getState();
  const saved = [...new Set([...crews, ...(activeCrew ? [activeCrew] : [])].map((c) => c.id))];
  // Null while this device does not know its crews.
  let ids: string[] | null = null;
  const answered = new Set<string>();
  const warn = (err: unknown) => console.warn('[checkin] read before sign-out failed', err);
  const readOne = async (id: string) => {
    try {
      await getCheckin(id);
    } catch (err) {
      // No longer in this crew: no timer of mine runs there.
      if (!isApiClientError(err) || (err.status !== 403 && err.status !== 404)) return warn(err);
      known.delete(keyOf(id));
    }
    answered.add(id);
  };
  const readAll = async () => {
    const mine = saved.length > 0 ? saved : (await api.get<Crew[]>('/crews')).map((c) => c.id);
    ids = mine;
    await Promise.all(mine.map(readOne));
  };
  await Promise.race([readAll().catch(warn), new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS))]);

  // The server drops a timer that ran out, so its answer needs no look at the clock of this device, which can be wrong.
  const runs = (id: string) => {
    const timer = known.get(keyOf(id));
    return !!timer && (answered.has(id) || Date.parse(timer.dueAt) > Date.now());
  };
  const asked = ids as string[] | null;
  const crewIds = (asked ?? []).filter(runs);
  if (crewIds.length > 0) return { crewIds, timer: true };
  return { crewIds, timer: asked?.every((id) => answered.has(id)) ? false : 'unknown' };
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
