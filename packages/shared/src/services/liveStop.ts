import { api } from './api';
import { isApiClientError } from './errors';
import { useAuthStore } from '../stores/authStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';

// Apart from liveLocation.ts, because the first page load needs only the stop.

export const liveLocationPath = (crewId: string) => `/crews/${encodeURIComponent(crewId)}/live-location`;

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
    await api.delete<void>(liveLocationPath(crewId), { timeoutMs: 8000 });
  } catch (err) {
    if (!isTerminalLiveFixError(err)) noteUnsentStop(crewId);
    throw err;
  }
}

/** True when retrying cannot help, so the background task should end the share. */
export function isTerminalLiveFixError(err: unknown): boolean {
  return isApiClientError(err) && [400, 401, 403, 404, 503].includes(err.status);
}
