import { api } from './api';
import { isApiClientError, mapErrorToUserMessage } from './errors';
import { useLiveLocationStore } from '../stores/liveLocationStore';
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

/** Raise an SOS for the crew. Online-only: never queued offline. */
export function raiseSos(crewId: string, body: { message?: string; position?: SosPosition }): Promise<unknown> {
  return api.post(`/crews/${crewId}/sos`, body);
}

/** Add the late fix to the caller's own active SOS. Online-only; a 409 means the SOS was already cleared. */
export function updateSosLocation(crewId: string, position: SosPosition): Promise<unknown> {
  return api.post(`/crews/${crewId}/sos/location`, { position });
}

/** Clear one raiser's SOS for everyone. A 409 means it is already cleared, which is the goal. */
export async function clearCrewSos(crewId: string, raiserId: string): Promise<void> {
  try {
    await api.post(`/crews/${crewId}/sos/clear`, { raiserId });
  } catch (err) {
    if (!(isApiClientError(err) && err.status === 409)) throw err;
  }
  useLiveLocationStore.getState().clearSos(raiserId);
}

export function sosErrorMessage(err: unknown, action: 'send' | 'clear'): string {
  const send = action === 'send';
  if (isApiClientError(err)) {
    if (err.isNetworkError || err.status === 0) {
      return send
        ? 'No signal — your SOS was NOT sent. Use your phone or radio to reach your crew directly.'
        : 'No signal — the SOS is still showing. Try again when you have signal.';
    }
    if (send && err.status === 429) {
      // The general request limit also counts tries that failed, so it says nothing about an SOS that went out.
      return err.message.startsWith('Too many')
        ? 'Too many tries. This SOS was NOT sent. Call or message your crew directly.'
        : 'You just sent an SOS. Wait a moment before sending another.';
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
