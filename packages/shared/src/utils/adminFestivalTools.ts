// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * adminFestivalTools.ts: pure helpers for the admin per-set engagement labels, coordinate parsing and the map save guard.
 * Shared by web and mobile so both apps show the same text.
 */

import { isValidLatLng } from './mapAuthoring';

export function setEngagementLabel(e: { picks: number; reminders: number } | undefined): string {
  if (!e) return '';
  if (e.picks === 0 && e.reminders === 0) return 'No picks or reminders yet';
  return `Picked by ${e.picks} · ${e.reminders} ${e.reminders === 1 ? 'reminder' : 'reminders'}`;
}

const LAT_LNG_RE = /^([+-]?\d+(?:\.\d+)?)\s*[,\s]\s*([+-]?\d+(?:\.\d+)?)$/;

/** Shown when typed coordinates fail `parseLatLng`. */
export const LAT_LNG_ERROR = 'Use latitude, longitude. For example: 28.53834, -81.37923';

/** Parses `lat, lng` or `lat lng`. Null for anything else or out of range. */
export function parseLatLng(text: string): { latitude: number; longitude: number } | null {
  const m = LAT_LNG_RE.exec((text ?? '').trim());
  if (!m) return null;
  const coord = { latitude: Number(m[1]), longitude: Number(m[2]) };
  return isValidLatLng(coord) ? coord : null;
}

/**
 * Why the festival map cannot be saved yet: the save would leave this started work out without a word.
 * Null when nothing waits. A map with a blocker also counts as unsaved.
 */
export function mapSaveBlocker(draft: {
  draftVertices: readonly unknown[];
  draftCorners: readonly unknown[];
  venueText: string;
  stageText: Readonly<Record<string, string>>;
}): string | null {
  if (draft.draftVertices.length > 0) return 'Finish or cancel the zone you are drawing, then save the map.';
  if (draft.draftCorners.length > 0) return 'Place and apply all 4 site-plan corners, or cancel them, then save the map.';
  if ([draft.venueText, ...Object.values(draft.stageText)].some((text) => text.trim() !== ''))
    return 'You typed coordinates that are not on the map yet. Apply them or clear the field, then save the map.';
  return null;
}
