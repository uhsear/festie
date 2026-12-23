// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * adminFestivalTools.ts: pure helpers for the admin per-set engagement labels, coordinate parsing, and the map editor's
 * load, save guard and save body. Shared by web and mobile so both apps show the same text and send the same map.
 */

import { colors } from '../tokens/colors';
import type { FestivalMapConfig } from '../types/domain';
import { isValidLatLng } from './mapAuthoring';
import { extractSiteplan, SITEPLAN_DEFAULT_OPACITY } from './mapSiteplan';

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

/** The festival detail response, as far as the map editors read it. */
export interface MapFestivalDetail {
  id: string;
  name?: string;
  location?: string;
  timeZone?: string | null;
  updatedAt?: string;
  latitude?: number | null;
  longitude?: number | null;
  mapConfig?: FestivalMapConfig | null;
  stages?: { id?: string; name?: string; color?: string; latitude?: number | null; longitude?: number | null }[];
}

/** One editable stage. Null coordinates mean the stage has no pin. */
export interface MapStageRow {
  id: string;
  name: string;
  color: string;
  latitude: number | null;
  longitude: number | null;
}

/** The editable stages of a loaded festival. `newId` names a stage that came without an id, from its index. */
export function stageRowsFrom(stages: MapFestivalDetail['stages'], newId: (index: number) => string): MapStageRow[] {
  return (stages || []).map((s, index) => ({
    id: s.id || newId(index),
    name: s.name || '',
    color: s.color || colors.stage.fallback,
    latitude: typeof s.latitude === 'number' ? s.latitude : null,
    longitude: typeof s.longitude === 'number' ? s.longitude : null,
  }));
}

/** The `stages` part of a festival save. */
export function stageRowsRequest(stages: readonly MapStageRow[]): MapStageRow[] {
  return stages.map((s) => ({
    id: s.id,
    name: s.name.trim(),
    color: s.color,
    latitude: s.latitude,
    longitude: s.longitude,
  }));
}

/** Fills the map editor from a loaded festival. */
export function mapFormFrom(festival: MapFestivalDetail, newId: (index: number) => string) {
  const { latitude, longitude } = festival;
  const mapConfig = festival.mapConfig ?? null;
  const siteplan = extractSiteplan(mapConfig);
  return {
    stages: stageRowsFrom(festival.stages, newId),
    mapConfig,
    venue: typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : null,
    siteplanUrl: siteplan?.imageUrl ?? '',
    siteplanOpacity: siteplan?.opacity ?? SITEPLAN_DEFAULT_OPACITY,
  };
}

/**
 * The body of a map save. It never holds `days`, so the server keeps the lineup, and it holds the venue
 * only when the editor changed it, so a save never overwrites a server geocode.
 */
export function mapFormRequest(
  festival: MapFestivalDetail,
  form: {
    stages: readonly MapStageRow[];
    mapConfig: FestivalMapConfig | null;
    venue: { latitude: number; longitude: number } | null;
    venueDirty: boolean;
  },
) {
  return {
    name: festival.name?.trim() || '',
    location: festival.location?.trim() || '',
    timeZone: festival.timeZone || null,
    stages: stageRowsRequest(form.stages),
    expectedUpdatedAt: festival.updatedAt,
    // An object replaces the stored config; null clears it.
    mapConfig: form.mapConfig,
    ...(form.venueDirty && form.venue ? { latitude: form.venue.latitude, longitude: form.venue.longitude } : {}),
  };
}
