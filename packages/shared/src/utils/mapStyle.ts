// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapStyle.ts — pure MapLibre style selection for the festival map (Phase 3A),
 * shared by web (CrewMap, OfflineMap.web) and the native WebView document.
 *
 * A festival with NO `offlineBasemap.pmtilesUrl` renders the online OpenFreeMap
 * vector basemap (themed). Only when a festival carries a valid https PMTiles URL
 * do we switch to a minimal Protomaps-style VECTOR basemap reading
 * `pmtiles://<url>`.
 *
 * This module owns ONLY the style JSON (a plain object MapLibre accepts) + the
 * pmtiles-host extraction used by the security allowlists. It has no map/DOM
 * deps and registers no protocol — the renderer (which holds the maplibre +
 * pmtiles instances) does `addProtocol('pmtiles', new pmtiles.Protocol().tile)`.
 */

import type { FestivalMapConfig } from '../types/domain';
import type { ThemePreference } from '../stores/uiStore';

/** A MapLibre style object (`version` is the literal 8 MapLibre requires). */
interface MapStyleObject {
  version: 8;
  sources: Record<string, unknown>;
  layers: Array<Record<string, unknown>>;
}

/**
 * The single host behind every OpenFreeMap style: style JSON, TileJSON, vector
 * tiles, glyphs and sprites. The web CSP (lib/helpers.ts) and the native
 * WebView CSP + host allowlist must permit exactly this host.
 */
export const OPENFREEMAP_HOST = 'tiles.openfreemap.org';

/**
 * The online default basemap: OpenFreeMap vector styles (OpenStreetMap data, no
 * API key, no request limit). Dark for Stage, light for Daylight, so the map
 * matches the app theme and stays readable in sunlight. Attribution comes from
 * the style's TileJSON, so MapLibre's attribution control credits OpenFreeMap,
 * OpenMapTiles and OpenStreetMap without extra code.
 */
function openFreeMapStyleUrl(theme: ThemePreference = 'stage'): string {
  return `https://${OPENFREEMAP_HOST}/styles/${theme === 'daylight' ? 'positron' : 'dark'}`;
}

/** Stage-theme map colours, light enough to find your way at night and quieter than every marker. */
const STAGE_MAP = {
  water: '#1c3a5a',
  building: '#2a2a38',
  casing: '#3a3a4a',
  minorRoad: '#4a4a5e',
  majorRoad: '#5a5a70',
  roadName: '#8a8aa0',
  placeName: '#a8a8bc',
  nameHalo: '#0c0c0c',
} as const;

/** [layer id, paint property, value] */
type BasemapPaint = readonly [layer: string, property: string, value: string | number];

const PLACE_NAME_LAYERS = ['place_other', 'place_suburb', 'place_village', 'place_town', 'place_city', 'place_city_large'];

const STAGE_BASEMAP_PAINT: readonly BasemapPaint[] = [
  ['water', 'fill-color', STAGE_MAP.water],
  ['waterway', 'line-color', STAGE_MAP.water],
  ['building', 'fill-color', STAGE_MAP.building],
  ['building', 'fill-outline-color', STAGE_MAP.casing],
  ['highway_path', 'line-color', STAGE_MAP.minorRoad],
  ['highway_path', 'line-opacity', 1],
  ['highway_minor', 'line-color', STAGE_MAP.minorRoad],
  ['highway_minor', 'line-opacity', 1],
  ['highway_major_casing', 'line-color', STAGE_MAP.casing],
  ['highway_major_inner', 'line-color', STAGE_MAP.majorRoad],
  ['highway_major_subtle', 'line-color', STAGE_MAP.majorRoad],
  ['highway_motorway_casing', 'line-color', STAGE_MAP.casing],
  ['highway_motorway_inner', 'line-color', STAGE_MAP.majorRoad],
  ['highway_motorway_subtle', 'line-color', STAGE_MAP.majorRoad],
  // Served at half strength, the one-way arrows fade into the lighter roads.
  ['road_oneway', 'icon-opacity', 1],
  ['road_oneway_opposite', 'icon-opacity', 1],
  ['highway_name_other', 'text-color', STAGE_MAP.roadName],
  ['highway_name_motorway', 'text-color', STAGE_MAP.roadName],
  // The served style gives motorway names no halo, and they sit on the road that is now light.
  ['highway_name_motorway', 'text-halo-color', STAGE_MAP.nameHalo],
  ['highway_name_motorway', 'text-halo-width', 1],
  // Town names sit on the main roads, so they need a lighter text and a solid halo there.
  ...PLACE_NAME_LAYERS.flatMap((id): BasemapPaint[] => [
    [id, 'text-color', STAGE_MAP.placeName],
    [id, 'text-halo-color', STAGE_MAP.nameHalo],
    [id, 'text-halo-blur', 0],
  ]),
];

/**
 * The paint to set over a style from `pickMapStyle` once it loads. OpenFreeMap's dark style draws roads at
 * about 1.1:1 on its ground, too dark to read. Empty for Daylight and for a PMTiles style, which has its own
 * palette. The remote style can rename a layer, so the caller skips an id the map does not have.
 */
export function basemapPaint(style: object | string, theme: ThemePreference): readonly BasemapPaint[] {
  return typeof style === 'string' && theme !== 'daylight' ? STAGE_BASEMAP_PAINT : [];
}

const PMTILES_PALETTE = {
  stage: { background: '#0c0c14', earth: '#15151f', landuse: '#1a2a1f', water: STAGE_MAP.water, roads: STAGE_MAP.majorRoad, roadWidth: 1, buildings: STAGE_MAP.building },
  daylight: { background: '#f2f0eb', earth: '#ece9e2', landuse: '#dcebd5', water: '#b8d4ea', roads: '#c9c5bd', roadWidth: 1.5, buildings: '#ddd8cf' },
} as const;

/**
 * A minimal Protomaps-style VECTOR basemap reading the festival's PMTiles archive
 * via the `pmtiles://` protocol. Deliberately small + standard-layer-named (the
 * Protomaps "basemap" vector schema: `earth`, `water`, `landuse`, `roads`,
 * `buildings`) so a standard Protomaps `.pmtiles` extract renders land/water/
 * roads/buildings without bundling a fonts/sprite server. Layers a vector source
 * lacks simply draw nothing — safe + graceful.
 *
 * `pmtilesUrl` is templated into the source `url` as `pmtiles://<url>`; the
 * caller is responsible for having validated it (https) upstream (schema +
 * host allowlist). No labels (text) layers — those need a glyphs endpoint we
 * don't host; geometry-only keeps the basemap fully self-contained.
 */
export function pmtilesVectorStyle(
  pmtilesUrl: string,
  attribution?: string,
  theme: ThemePreference = 'stage',
): MapStyleObject {
  const c = PMTILES_PALETTE[theme === 'daylight' ? 'daylight' : 'stage'];
  return {
    version: 8,
    sources: {
      protomaps: {
        type: 'vector',
        url: `pmtiles://${pmtilesUrl}`,
        attribution: attribution || '',
      },
    },
    layers: [
      // Solid backdrop so gaps in coverage read as a neutral field, not black.
      { id: 'background', type: 'background', paint: { 'background-color': c.background } },
      {
        id: 'earth',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'earth',
        paint: { 'fill-color': c.earth },
      },
      {
        id: 'landuse',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'landuse',
        paint: { 'fill-color': c.landuse },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'water',
        paint: { 'fill-color': c.water },
      },
      {
        id: 'roads',
        type: 'line',
        source: 'protomaps',
        'source-layer': 'roads',
        paint: { 'line-color': c.roads, 'line-width': c.roadWidth },
      },
      {
        id: 'buildings',
        type: 'fill',
        source: 'protomaps',
        'source-layer': 'buildings',
        paint: { 'fill-color': c.buildings },
      },
    ],
  };
}

/**
 * True when the festival map-config carries a usable offline vector basemap: an
 * https PMTiles URL. Anything else (absent config, non-https, empty) is false so
 * the caller keeps the online basemap (graceful fallback).
 */
export function hasOfflineBasemap(
  mapConfig: FestivalMapConfig | null | undefined,
): mapConfig is FestivalMapConfig & { offlineBasemap: { pmtilesUrl: string; attribution?: string } } {
  const url = mapConfig?.offlineBasemap?.pmtilesUrl;
  return typeof url === 'string' && /^https:\/\//i.test(url);
}

/** A self-hosted archive path the admin may type: /tiles/<name>.pmtiles (mirrors lib/tiles.ts on the server). */
export const PMTILES_PATH_RE = /^\/tiles\/[a-z0-9][a-z0-9_-]{0,63}\.pmtiles$/;

/** True when the admin editor may save this value: an https URL or a /tiles/<name>.pmtiles path. */
export function isPmtilesInput(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (PMTILES_PATH_RE.test(value)) return true;
  if (value.length > 2048) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Return a new FestivalMapConfig with its offline basemap set, or removed when `pmtilesUrl` is null.
 * Everything else in the config is kept. A blank attribution is dropped. Pure: never mutates the input.
 */
export function setOfflineBasemap(
  config: FestivalMapConfig | null | undefined,
  pmtilesUrl: string | null,
  attribution?: string,
): FestivalMapConfig {
  const base: FestivalMapConfig = config ? { ...config, version: 1 } : { version: 1 };
  if (pmtilesUrl) {
    const credit = attribution?.trim();
    base.offlineBasemap = { pmtilesUrl, ...(credit ? { attribution: credit } : {}) };
  } else {
    delete base.offlineBasemap;
  }
  return base;
}

/**
 * Pick the MapLibre style for a festival: the PMTiles vector basemap when the
 * config carries a valid offline basemap, otherwise the themed OpenFreeMap style
 * URL. Pure + total — the renderer hands the result straight to
 * `new Map({ style })`, which accepts either a style object or a style URL.
 */
export function pickMapStyle(
  mapConfig: FestivalMapConfig | null | undefined,
  theme: ThemePreference = 'stage',
): MapStyleObject | string {
  if (hasOfflineBasemap(mapConfig)) {
    const { pmtilesUrl, attribution } = mapConfig.offlineBasemap;
    return pmtilesVectorStyle(pmtilesUrl, attribution, theme);
  }
  return openFreeMapStyleUrl(theme);
}

/**
 * The hostname of the festival's PMTiles URL, or null when there's no valid
 * offline basemap. Used by the native WebView's host allowlist + CSP to permit
 * EXACTLY the configured archive's origin (and nothing else) — preserving
 * default-deny. Returns null on any parse failure or non-https URL.
 */
export function pmtilesHost(mapConfig: FestivalMapConfig | null | undefined): string | null {
  if (!hasOfflineBasemap(mapConfig)) return null;
  try {
    const u = new URL(mapConfig.offlineBasemap.pmtilesUrl);
    return u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}
