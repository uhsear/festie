// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Backend time-zone helper.
 *
 * The zone and festival-day math comes from packages/shared/src/utils/setStatus.ts, imported by
 * relative path: scripts/build.mjs bundles it into dist. Only import shared modules
 * whose own imports stay free of React and other bare packages, because the build
 * keeps bare imports external.
 */
import { zonedWallTimeToMs as sharedZonedWallTimeToMs } from '../packages/shared/src/utils/setStatus';

export { FESTIVAL_DAY_START_HOUR, festivalStartMinutes, setMinuteRange } from '../packages/shared/src/utils/setStatus';

/**
 * Shared `zonedWallTimeToMs` for numeric parts. Returns NaN for an unparseable date or
 * an unknown zone (shared throws), so the caller can fall back to bare-local behavior.
 * A day past the end of the month rolls into the next one.
 */
export function zonedWallTimeToMs(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  timeZone: string,
): number {
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return NaN;
  try {
    return sharedZonedWallTimeToMs(`${year}-${month}-${day}`, hours, minutes, timeZone);
  } catch {
    return NaN;
  }
}

// Keep in sync with packages/shared format.ts formatTime.
/** `21:30` to `9:30 PM`, `00:15` to `12:15 AM`. */
export function formatClock12(hhmm: string): string {
  const [h, m] = String(hhmm).split(':').map(Number);
  return `${h! % 12 || 12}:${String(m).padStart(2, '0')} ${h! < 12 ? 'AM' : 'PM'}`;
}
