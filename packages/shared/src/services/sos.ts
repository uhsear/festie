import { api } from './api';
import { isApiClientError, isEdgeUnavailable, mapErrorToUserMessage, parseRetryAfterMs } from './errors';
import { sosClearsInFlight, useLiveLocationStore } from '../stores/liveLocationStore';
import type { SosEntry } from '../types';

export type SosPosition = NonNullable<SosEntry['position']>;

/** Maps a browser or expo-location fix to the SOS wire position. */
export function toSosPosition(pos: {
  coords: { latitude: number; longitude: number; accuracy?: number | null };
  timestamp: number;
}): SosPosition {
  return {
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    accuracy: pos.coords.accuracy ?? undefined,
    capturedAt: new Date(pos.timestamp).toISOString(),
  };
}

/**
 * Raise an SOS for the crew. Online-only: never queued offline.
 * 'active' means the server refused this one because the user's earlier SOS is still showing.
 * When only the answer is lost, the crew's SOS list decides if it was sent. When that fails too,
 * this throws a network error, and nobody may claim that the SOS was or was not sent.
 */
export async function raiseSos(crewId: string, body: { message?: string; position?: SosPosition }): Promise<'sent' | 'active'> {
  try {
    await api.post(`/crews/${crewId}/sos`, body);
    return 'sent';
  } catch (err) {
    if (!isApiClientError(err)) throw err;
    // No answer, an unreadable answer, or the edge answered for the server.
    const answerLost = err.status < 400 || isEdgeUnavailable(err.status);
    if (!answerLost && err.status !== 429) throw err;
    // Loaded lazily: a static import pulls the whole store graph into the services barrel.
    const { useAuthStore } = await import('../stores/authStore');
    const isOwn = (e: SosEntry) => e.userId === useAuthStore.getState().user?.id;
    const live = useLiveLocationStore.getState();
    let own = live.activeSosList.find(isOwn);
    if (!own) {
      try {
        own = (await api.get<{ sos: SosEntry[] }>(`/crews/${crewId}/sos`, { timeoutMs: 5000 })).sos.find(isOwn);
      } catch (checkErr) {
        console.warn('SOS check failed', checkErr);
        if (answerLost) err.isNetworkError = true;
        throw err;
      }
      if (own) live.applySos(own);
    }
    if (own) return answerLost ? 'sent' : 'active';
    throw err.status < 400 ? new Error('SOS not sent') : err;
  }
}

/** Add the late fix to the caller's own active SOS. Online-only; a 409 means the SOS was already cleared. */
export function updateSosLocation(crewId: string, position: SosPosition): Promise<unknown> {
  return api.post(`/crews/${crewId}/sos/location`, { position });
}

/**
 * Clear one raiser's SOS for everyone. A 409 means it is already cleared, which is the goal.
 * So does an SOS that left the crew's list while we waited, even when our own answer is lost.
 */
export async function clearCrewSos(crewId: string, raiserId: string): Promise<void> {
  const inFlight = `${crewId}:${raiserId}`;
  const isShown = () => raiserId in useLiveLocationStore.getState().sosByUser;
  const shownBefore = isShown();
  sosClearsInFlight.add(inFlight);
  try {
    await api.post(`/crews/${crewId}/sos/clear`, { raiserId });
  } catch (err) {
    const ended = shownBefore && !isShown() && useLiveLocationStore.getState().crewId === crewId;
    if (!ended && !(isApiClientError(err) && err.status === 409)) throw err;
  } finally {
    sosClearsInFlight.delete(inFlight);
  }
  useLiveLocationStore.getState().clearSos(raiserId);
}

export function sosErrorMessage(err: unknown, action: 'send' | 'clear'): string {
  const send = action === 'send';
  if (isApiClientError(err)) {
    if (err.isNetworkError || err.status === 0) {
      return send
        ? 'No signal — we cannot tell if your SOS was sent. Use your phone or radio to reach your crew directly.'
        : 'No signal — the SOS is still showing. Try again when you have signal.';
    }
    if (send && err.status === 429) {
      if (err.message.startsWith('Too many')) {
        return 'Too many tries. This SOS was NOT sent. Call or message your crew directly.';
      }
      const secs = Math.ceil((parseRetryAfterMs(err.retryAfter) ?? 0) / 1000);
      const wait = secs ? `${secs} ${secs === 1 ? 'second' : 'seconds'}` : 'a moment';
      return `This SOS was NOT sent. Wait ${wait}, then send it again.`;
    }
    if (err.status === 503) {
      return send ? 'SOS is turned off right now. Call or message your crew directly.' : 'SOS is turned off right now.';
    }
    if (err.status === 403) {
      return send ? "You're not in this crew any more, so your SOS was not sent." : "You're not in this crew any more.";
    }
  }
  // The crew comes first: a server that just failed can fail again.
  if (send) return 'Your SOS was NOT sent. Call or message your crew directly, then try again.';
  return mapErrorToUserMessage(err, 'Could not clear the SOS. Try again.');
}
