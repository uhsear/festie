import { api } from './api';
import { liveLocationPath } from './liveStop';

export { isTerminalLiveFixError, stopLiveFix } from './liveStop';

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

/** Relay one background fix over HTTP. Never queued offline: a stale fix is worse than none. */
export function postLiveFix(crewId: string, body: LiveLocationFixBody): Promise<void> {
  return api.post<void>(liveLocationPath(crewId), body, { timeoutMs: 8000 });
}
