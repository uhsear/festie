// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * The part of liveLocation.ts that runs app-wide: when to publish a fix, and the lines of the sharing and SOS banners.
 * The first page load of the web app holds this file; liveLocation.ts re-exports it.
 */

import { haversineDistance } from './haversine';
import { LIVE_LOCATION } from '../constants/config';
import type { LiveShareEndReason } from '../stores/liveLocationStore';
import type { SosEntry } from '../types/domain';

export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * Decide whether a freshly-read GPS fix should be published to the crew.
 *
 * Returns true when EITHER:
 *   • this is the first fix (no prior coord / no last-sent time), OR
 *   • at least UPDATE_INTERVAL_MS has elapsed since the last publish, OR
 *   • the device has moved more than MIN_MOVE_METERS since the last publish.
 *
 * This keeps a stationary phone quiet (battery + data) while still relaying
 * meaningful movement promptly. `now` and `lastSentAt` are epoch ms.
 */
export function shouldPublishLocation(
  prev: LatLng | null | undefined,
  next: LatLng,
  lastSentAt: number | null | undefined,
  now: number,
): boolean {
  if (!prev || lastSentAt == null) return true;
  if (now - lastSentAt >= LIVE_LOCATION.UPDATE_INTERVAL_MS) return true;
  const moved = haversineDistance(
    { latitude: prev.lat, longitude: prev.lng },
    { latitude: next.lat, longitude: next.lng },
  );
  return Number.isFinite(moved) && moved > LIVE_LOCATION.MIN_MOVE_METERS;
}

/**
 * Whether a peer's last fix is "stale" — older than the freshness window but not
 * yet swept (peers are removed entirely past STALE_MS). Drives the Snap Map-style
 * desaturated avatar + "last seen N ago" chip vs the pulsing "live" treatment.
 *
 * `serverAt` is the authoritative server-receive time (epoch ms or ISO string).
 * An unknown/invalid timestamp is treated as fresh so we never spuriously grey
 * out a marker we can't age. `now` is epoch ms.
 */
export function isPeerStale(
  serverAt: string | number | null | undefined,
  now: number,
  freshMs: number = LIVE_LOCATION.FRESH_MS,
): boolean {
  let ms: number;
  if (typeof serverAt === 'number') ms = serverAt;
  else if (typeof serverAt === 'string') ms = new Date(serverAt).getTime();
  else return false;
  if (!Number.isFinite(ms)) return false;
  return now - ms > freshMs;
}

/** "42 min", "1 h 5 min" or "2 h". Rounds up to whole minutes, at least 1. */
export function formatCountdown(remainingMs: number): string {
  const total = Math.max(1, Math.ceil(remainingMs / 60_000));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

const LIVE_SHARE_ENDED_TEXT: Record<LiveShareEndReason, string> = {
  expired: 'Live location stopped at the time you picked.',
  background: 'Live location stopped when you left the app. Turn it on again to keep sharing.',
  'low-power': 'Live location stopped because Save battery is on.',
  error: "Couldn't read your location, so sharing stopped. Check that location is on and try again.",
  denied: 'Location permission is off. Turn it on in your settings to share.',
  disabled: 'Live location is turned off right now.',
  rejected: "Couldn't share your location with this crew. Try again.",
  user: '',
};

/** One-line notice for why sharing ended. Empty when the user stopped it. */
export function liveShareEndedText(reason: LiveShareEndReason): string {
  return LIVE_SHARE_ENDED_TEXT[reason];
}

/** "Not seen yet", "Seen by Sam", "Seen by Sam and Alex", "Seen by Sam, Alex and 2 more". */
export function sosSeenLabel(entry: Pick<SosEntry, 'seenBy'>): string {
  const names = (entry.seenBy ?? []).map((v) => v.username);
  if (names.length === 0) return 'Not seen yet';
  if (names.length === 1) return `Seen by ${names[0]}`;
  if (names.length === 2) return `Seen by ${names[0]} and ${names[1]}`;
  return `Seen by ${names[0]}, ${names[1]} and ${names.length - 2} more`;
}
