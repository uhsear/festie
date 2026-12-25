// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * adminFestivalTools.ts: pure helpers for the admin per-set engagement labels, coordinate parsing, and the map editor's
 * load, save guard and save body. Shared by web and mobile so both apps show the same text and send the same map.
 */

import { colors } from '../tokens/colors';
import type { FestivalMapConfig } from '../types/domain';
import { sameValue } from './festivalAdmin';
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

type MapForm = Pick<ReturnType<typeof mapFormFrom>, 'stages' | 'mapConfig' | 'venue'>;

const MAP_PART_LABELS: Partial<Record<keyof FestivalMapConfig, string>> = {
  amenities: 'the amenities',
  zones: 'the zones',
  siteplan: 'the site plan',
  offlineBasemap: 'the offline map',
};

/** Removing the last amenity or zone leaves an empty collection, which is the same map as having none. */
const filled = (value: unknown) =>
  (value as { features?: unknown[] } | null | undefined)?.features?.length === 0 ? undefined : value;

/**
 * Puts the map edits (`mine` against `base`, the map as loaded or last saved) on the festival someone else saved in the
 * meantime. The stage list, names and colours are theirs. `conflicts` names each part both sides changed; there `mine` wins,
 * so ask first.
 */
export function rebaseMapForm(base: MapForm, mine: MapForm, theirs: MapForm): { form: MapForm; conflicts: string[] } {
  const conflicts = new Set<string>();
  const pick = <T>(label: string, b: T, m: T, t: T): T => {
    if (sameValue(filled(b), filled(m))) return t;
    if (!sameValue(filled(b), filled(t)) && !sameValue(filled(m), filled(t))) conflicts.add(label);
    return m;
  };
  const pinOf = ({ latitude, longitude }: MapStageRow) => ({ latitude, longitude });
  const stages = theirs.stages.map((t) => {
    const b = base.stages.find((s) => s.id === t.id);
    const m = mine.stages.find((s) => s.id === t.id);
    return b && m ? { ...t, ...pick(`the pin of ${t.name || 'a stage'}`, pinOf(b), pinOf(m), pinOf(t)) } : t;
  });
  const venue = pick('the venue', base.venue, mine.venue, theirs.venue);
  const parts = Object.keys({ ...base.mapConfig, ...mine.mapConfig, ...theirs.mapConfig }) as (keyof FestivalMapConfig)[];
  const kept = parts
    .map((key) => [key, pick(MAP_PART_LABELS[key] ?? 'the map view', base.mapConfig?.[key], mine.mapConfig?.[key], theirs.mapConfig?.[key])] as const)
    .filter(([, value]) => value !== undefined);
  const mapConfig = kept.length > 0 ? (Object.fromEntries(kept) as unknown as FestivalMapConfig) : null;
  return { form: { stages, mapConfig, venue }, conflicts: [...conflicts] };
}

/** What the map editors say when someone else saved the festival first. */
export const MAP_CONFLICT_COPY = {
  kept: 'Someone else saved this festival first. Your map changes are still here. Save the map again.',
  title: 'Someone else changed the map too',
  message: (conflicts: readonly string[]) =>
    `They also changed ${conflicts.join(', ')}. If you keep your version, your next save replaces theirs.`,
  confirm: 'Keep my version',
  loadFailed: "Someone else saved this festival first, and Festie couldn't load their version. Your map changes are still here. Try to save again.",
} as const;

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

/**
 * The festival as a map save left it: what `request` sent, at the version the answer names. A festival loaded again
 * after the save can hold a teammate's newer one. Naming that version would let the next map save undo theirs.
 */
export function mapDetailAfterSave(
  festival: MapFestivalDetail,
  request: ReturnType<typeof mapFormRequest>,
  updatedAt: string,
): MapFestivalDetail {
  const { expectedUpdatedAt: _expected, ...sent } = request;
  return { ...festival, ...sent, updatedAt };
}
