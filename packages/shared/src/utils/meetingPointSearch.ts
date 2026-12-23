// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * meetingPointSearch.ts: reads a meeting point from the /crew URL.
 * The web router needs this on every page, so it stays apart from mapPlace.ts, which only the map screens load.
 */

/** The /crew search a web place card sends to the Find tab, so the meeting-point form opens with the spot filled in. */
export interface MeetingPointPrefillSearch {
  mpLat: number;
  mpLng: number;
  mpLabel: string;
  mpLocation: string;
  mpStage?: string;
}

// A router parses a bare "5" in the URL to a number, so a short stage name arrives as one.
function searchText(value: unknown, max: number): string {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  return typeof text === 'string' ? text.trim().slice(0, max) : '';
}

function searchCoord(value: unknown, limit: number): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

/** The prefill search, or null unless a finite in-range coordinate pair and a location are present. Lengths follow meetingPointPrefill. */
export function parseMeetingPointPrefillSearch(search: Record<string, unknown>): MeetingPointPrefillSearch | null {
  const mpLat = searchCoord(search.mpLat, 90);
  const mpLng = searchCoord(search.mpLng, 180);
  const mpLocation = searchText(search.mpLocation, 200);
  if (mpLat === null || mpLng === null || !mpLocation) return null;
  const mpStage = searchText(search.mpStage, 100);
  return {
    mpLat,
    mpLng,
    mpLabel: searchText(search.mpLabel, 100) || `Meet at ${mpLocation}`.slice(0, 100),
    mpLocation,
    ...(mpStage ? { mpStage } : {}),
  };
}

/** A meeting-point id from the URL (`/crew?mp=<id>`), or null when it is not a usable id. */
export function parseMeetingPointFocusId(value: unknown): string | null {
  return searchText(value, 100) || null;
}
