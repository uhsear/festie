// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * When a meeting point expires: 30 minutes after a one-shot point's meet time.
 * A recurring point repeats every festival day, so it must never expire, or the
 * expireStale() sweep deactivates it after its first occurrence (055).
 * Clients keep showing a passed point by their own rule: MEET_GRACE_MS in
 * packages/shared/src/utils/dayOf.ts.
 */
export function meetingPointExpiry(meetAt: string | Date | null | undefined, recursDaily: unknown): string | null {
  if (!meetAt || recursDaily) return null;
  return new Date(new Date(meetAt).getTime() + 30 * 60_000).toISOString();
}
