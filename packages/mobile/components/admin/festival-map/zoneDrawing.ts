/** Hint shown while the zone tool is armed; from 3 points the zone can be finished. */
export function zoneDrawHint(pointCount: number): string {
  return pointCount >= 3
    ? `Finish the zone, or tap the map to add more points (${pointCount} added)`
    : `Tap the map to add zone points (${pointCount} added — need 3+)`;
}

export const MAP_SAVED_REFRESH_FAILED_MESSAGE =
  "Map saved. Couldn't refresh. Close and reopen before you save again.";
