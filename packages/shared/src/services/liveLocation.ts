import { api } from './api';
import { isApiClientError } from './errors';
import { useAuthStore } from '../stores/authStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';

interface LiveLocationFixBody {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
  battery?: number;
  lowPower?: boolean;
  capturedAt: string;
  expiresAt: string;
}

const path = (crewId: string) => `/crews/${encodeURIComponent(crewId)}/live-location`;

/** Relay one background fix over HTTP. Never queued offline: a stale fix is worse than none. */
export function postLiveFix(crewId: string, body: LiveLocationFixBody): Promise<void> {
  return api.post<void>(path(crewId), body, { timeoutMs: 8000 });
}

/** Stops the server may not have heard, by crew, with the person who stopped. In memory only. */
const unsentStops = new Map<string, string>();

/** Keeps a stop until the line is back: without it the crew reads a person who chose to stop as one who lost contact. */
export function noteUnsentStop(crewId: string): void {
  const me = useAuthStore.getState().user?.id;
  if (me) unsentStops.set(crewId, me);
}

/** Runs on each connect. It uses HTTP, because the socket may be in the room of another crew by now. */
export function sendUnsentStops(): void {
  const me = useAuthStore.getState().user?.id;
  const { shareIntent: share } = useLiveLocationStore.getState();
  for (const [crewId, userId] of [...unsentStops]) {
    if (userId !== me) continue;
    unsentStops.delete(crewId);
    // A new share took the place of the one that ended.
    if (share?.crewId === crewId && !share.paused) continue;
    stopLiveFix(crewId).catch((err) => console.warn('[liveLocation] late stop failed', err));
  }
}

/** A stop that fails for want of signal goes out again on the next connect. */
export async function stopLiveFix(crewId: string): Promise<void> {
  try {
    await api.delete<void>(path(crewId), { timeoutMs: 8000 });
  } catch (err) {
    if (!isTerminalLiveFixError(err)) noteUnsentStop(crewId);
    throw err;
  }
}

/** True when retrying cannot help, so the background task should end the share. */
export function isTerminalLiveFixError(err: unknown): boolean {
  return isApiClientError(err) && [400, 401, 403, 404, 503].includes(err.status);
}
