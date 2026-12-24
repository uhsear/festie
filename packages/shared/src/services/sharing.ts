import { api } from './api';
import { dropWaitingPositions } from './offlineQueue';
import { buildPicksShareUrl, buildCalendarLinks } from '../utils/links';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import type { User } from '../types';

export interface SharingStatus {
  publicSchedule: boolean;
  publicFestival: { id: string; name: string } | null;
  linksResetAt: string | null;
  /** Share my picks in Discord. Absent on an old server. */
  sharePicksDiscord?: boolean;
  /** Crews that can see where I was. Absent on an old server. */
  statusLocations?: Array<{ crewId: string; crewName: string; capturedAt: string | null }>;
}

/** Get (or create) the revocable picks-share token for a festival, with its public URL. */
export async function fetchShareLink(festivalId: string, origin?: string): Promise<{ token: string; url: string }> {
  const { token } = await api.post<{ token: string }>(`/account/share-link/${encodeURIComponent(festivalId)}`);
  return { token, url: buildPicksShareUrl(token, origin) };
}

/** Get (or create) the calendar subscription feed for a festival. */
export async function fetchCalendarLinks(festivalId: string) {
  const data = await api.post<{ url: string }>(`/calendar-sync/${encodeURIComponent(festivalId)}`);
  return buildCalendarLinks(data.url);
}

let sharingStatusThisTick: Promise<SharingStatus> | null = null;

/**
 * Calls in the same tick share one request: two phone cards load together. The promise is dropped
 * after the tick, not when it settles, so a reload after a change never gets the answer from before it.
 */
export function fetchSharingStatus(): Promise<SharingStatus> {
  if (!sharingStatusThisTick) {
    sharingStatusThisTick = api.get<SharingStatus>('/account/sharing');
    queueMicrotask(() => {
      sharingStatusThisTick = null;
    });
  }
  return sharingStatusThisTick;
}

/** Stop every picks link and calendar feed the user has sent. */
export function resetShareLinks(): Promise<{ linksResetAt: string }> {
  return api.post<{ linksResetAt: string }>('/account/sharing/reset');
}

/**
 * Stop live location on this device, turn off the public page and clear my status
 * locations. Live location and the positions that wait on this device go first: they are
 * local, so a server error never leaves GPS running or a position waiting to be sent.
 * Errors from the POST propagate (callers show PRIVACY_COPY.error).
 */
export async function stopAllSharing(): Promise<{ clearedStatusLocations: number }> {
  useLiveLocationStore.getState().endShare('user');
  await dropWaitingPositions();
  const res = await api.post<{ user: User; clearedStatusLocations: number }>('/account/stop-sharing', {});
  // Loaded lazily: a static import pulls the whole store graph into the services barrel.
  const [{ useAuthStore }, { useCrewStore }] = await Promise.all([
    import('../stores/authStore'),
    import('../stores/crewStore'),
  ]);
  const current = useAuthStore.getState().user;
  if (current) useAuthStore.getState().setUser({ ...current, ...res.user });
  const myId = res.user?.id ?? current?.id;
  useCrewStore.setState((state) => ({
    crewStatuses: state.crewStatuses.map((s) =>
      s.user_id === myId ? { ...s, latitude: null, longitude: null, location_captured_at: null } : s,
    ),
  }));
  return { clearedStatusLocations: res.clearedStatusLocations };
}

/** The server's printable HTML export, as text. */
export function fetchPrintableSchedule(festivalId: string, profileId: string): Promise<string> {
  return api.get<string>(`/export/${festivalId}/${profileId}`, { asText: true });
}
