// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * lastSynced.ts — pure "last-synced" labelling for offline-honest surfaces.
 *
 * Festivals = no signal, so every cached surface (crew, schedule) must tell the
 * user how fresh the data is. This composes the existing `timeAgo` bucketing
 * into a single honest line the surfaces render from a cache timestamp.
 *
 * Pure + platform-agnostic (no window/document/node): `Date.now()` behaves the
 * same on web and React Native. Keep it side-effect free so both consumers wire
 * their own re-render tick (the value advances from the device clock even with
 * no network — the cardinal offline-honesty requirement).
 */

import { timeAgo } from './timeAgo';

/**
 * Honest "Updated Xm ago" label from an **epoch-ms** cache timestamp.
 *
 * - `null`/`undefined`/non-finite timestamp → `null` (caller renders nothing —
 *   no timestamp, no claim).
 * - otherwise → `"Updated <timeAgo>"` (e.g. "Updated 4m ago", "Updated just now").
 */
export function formatLastSynced(cachedAt: number | null | undefined): string | null {
  if (typeof cachedAt !== 'number' || !Number.isFinite(cachedAt)) return null;
  return `Updated ${timeAgo(cachedAt)}`;
}

/**
 * Freshness line for chips that must say whether the device is offline.
 * Online: the same "Updated 4m ago" as `formatLastSynced`. Offline:
 * "Showing offline data · updated 4m ago". Null timestamp → null.
 */
export function formatFreshnessLabel(cachedAt: number | null | undefined, offline: boolean): string | null {
  const updated = formatLastSynced(cachedAt);
  if (!updated) return null;
  return offline ? `Showing offline data · ${updated.charAt(0).toLowerCase()}${updated.slice(1)}` : updated;
}
