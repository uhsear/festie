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

/**
 * First aid is a green plate with a white cross on every screen. Both greens hold white at 4.5:1.
 * Red on the map means an SOS or a no-go zone, nothing else.
 */
export const MAP_AID = { stage: '#0a7d4b', daylight: '#0a6b40' } as const;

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

/** The colours of the festival's ground, the same for the saved archive and the online tiles. */
export const MAP_INK = {
  stage: {
    beyond: '#0a0a0a',
    beyondDot: '#33333f',
    edge: '#8787a8',
    ground: '#131318',
    green: '#1a3023',
    paved: '#262630',
    water: '#143550',
    shore: '#4180a8',
    building: '#2a2a36',
    wall: '#626279',
    motorway: '#4c4c5d',
    main: '#6c6c85',
    street: '#61617a',
    lane: '#565669',
    path: '#7c7c94',
    rail: '#4a4a58',
    casing: '#0a0a0a',
    bigCasing: '#0a0a0a',
    name: '#c9c9da',
    waterName: '#9cc8e6',
    placeName: '#dcdcea',
    halo: '#0a0a0a',
  },
  daylight: {
    beyond: '#dcdce4',
    beyondDot: '#a9a9b8',
    edge: '#45455c',
    ground: '#ececf1',
    green: '#cbe0c3',
    paved: '#e3e0d6',
    water: '#a3cbe6',
    shore: '#2f6f9b',
    building: '#d3d3de',
    wall: '#7e7e92',
    motorway: '#f8f8fb',
    main: '#ffffff',
    street: '#ffffff',
    lane: '#ffffff',
    path: '#76768a',
    rail: '#9a9aaa',
    casing: '#7b7b8c',
    bigCasing: '#a4a4b2',
    name: '#2e2e44',
    waterName: '#12496f',
    placeName: '#0b0b12',
    halo: '#ffffff',
  },
} as const;

/** How the drawn site plan sits on the ground in each theme. The phone and the web read the same numbers. */
export const SITEPLAN_LOOK = {
  stage: { bed: 0.08, brightnessMax: 0.78, saturation: -0.2, minOpacity: 0.85 },
  daylight: { bed: 0.93, brightnessMax: 1, saturation: 0, minOpacity: 0.6 },
} as const;

/** `archive` is the festival's saved Protomaps file, `online` is OpenFreeMap (OpenMapTiles schema). */
export type MapBase = 'archive' | 'online';

/** A MapLibre expression: nested arrays of strings, numbers and booleans. */
type Expr = readonly unknown[];
type RoadRank = 'motorway' | 'main' | 'street' | 'lane';

const get = (key: string): Expr => ['get', key];
const isIn = (key: Expr, list: readonly string[]): Expr => ['in', key, ['literal', list]];
const LINE: Expr = ['==', ['geometry-type'], 'LineString'];
const POLYGON: Expr = ['==', ['geometry-type'], 'Polygon'];

// Pavements beside a road and crossings double every street, so they stay out.
const WAYS: Record<MapBase, Record<RoadRank | 'path' | 'rail', Expr>> = {
  archive: {
    motorway: ['==', get('kind'), 'highway'],
    main: ['==', get('kind'), 'major_road'],
    street: ['all', ['==', get('kind'), 'minor_road'], ['!=', get('kind_detail'), 'service']],
    lane: ['all', ['==', get('kind'), 'minor_road'], ['==', get('kind_detail'), 'service']],
    path: [
      'all',
      ['==', get('kind'), 'path'],
      ['!', ['has', 'is_tunnel']],
      ['!', isIn(get('kind_detail'), ['sidewalk', 'crossing'])],
    ],
    rail: ['all', ['==', get('kind'), 'rail'], ['!', ['has', 'is_tunnel']]],
  },
  // The online tiles also hold squares and wide walks as areas. Without LINE a line layer traces round them.
  online: {
    motorway: ['all', LINE, isIn(get('class'), ['motorway', 'trunk'])],
    main: ['all', LINE, isIn(get('class'), ['primary', 'secondary', 'tertiary'])],
    street: ['all', LINE, ['==', get('class'), 'minor']],
    lane: ['all', LINE, isIn(get('class'), ['service', 'track', 'raceway'])],
    path: ['all', LINE, ['==', get('class'), 'path'], ['!=', get('brunnel'), 'tunnel'], ['!', ['has', 'indoor']]],
    rail: ['all', LINE, ['==', get('class'), 'rail'], ['!=', get('brunnel'), 'tunnel']],
  },
};

// The online green layers hold the same places, so a festival looks the same with and without a saved map.
const GREEN = [
  'park', 'garden', 'grass', 'grassland', 'meadow', 'forest', 'wood', 'scrub', 'golf_course', 'recreation_ground',
  'village_green', 'nature_reserve', 'national_park', 'pitch', 'playground', 'cemetery', 'farmland', 'orchard', 'stadium',
];

/** Widths in px at these zooms. They grow, so a road looks like ground and not like a wire. */
const WIDTH_ZOOMS = [12, 14, 14.8, 15.5, 17, 19];
const WIDTH = {
  motorway: [1.2, 2.4, 3.4, 5.5, 13, 36],
  main: [1.4, 3, 4.2, 6, 13, 36],
  street: [0.6, 1.6, 2.6, 4, 9, 26],
  lane: [0, 1.1, 1.7, 2.6, 5, 14],
  path: [0, 1.2, 1.5, 1.8, 2.6, 5],
};
/** `near` px are added from zoom 14.8 on, `far` px before it. */
const grow = (widths: readonly number[], near = 0, far = 0): Expr => [
  'interpolate',
  ['exponential', 1.4],
  ['zoom'],
  ...WIDTH_ZOOMS.flatMap((zoom, i) => [zoom, widths[i]! + (zoom >= 14.8 ? near : far)]),
];
const linear = (...stops: number[]): Expr => ['interpolate', ['linear'], ['zoom'], ...stops];

export interface GroundLayer {
  id: string;
  type: 'background' | 'fill' | 'line' | 'circle' | 'symbol';
  source?: 'base';
  'source-layer'?: string;
  filter?: Expr;
  minzoom?: number;
  maxzoom?: number;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
}

export interface GroundStyle {
  version: 8;
  transition: { duration: number; delay: number };
  sources: { base: { type: 'vector'; url: string; attribution?: string } };
  layers: GroundLayer[];
}

export interface GroundOptions {
  base: MapBase;
  theme: ThemePreference;
  /** The source URL: `pmtiles://...` for an archive, a TileJSON URL online. See `groundSource`. */
  url: string;
  attribution?: string;
  /** System text scale (1 to 2). Names grow with it. */
  textScale?: number;
  /** The web passes the app's body face, the phone page the system face. */
  face?: string;
}

/** Where a festival's ground comes from: its own archive when it has a valid one, else the online tiles. */
export function groundSource(
  mapConfig: FestivalMapConfig | null | undefined,
): Pick<GroundOptions, 'base' | 'url' | 'attribution'> {
  // The online source credits OpenStreetMap in its own TileJSON; an archive needs the credit from us.
  if (!hasOfflineBasemap(mapConfig)) return { base: 'online', url: `https://${OPENFREEMAP_HOST}/planet` };
  const { pmtilesUrl, attribution } = mapConfig.offlineBasemap;
  return { base: 'archive', url: `pmtiles://${pmtilesUrl}`, attribution: attribution || '© OpenStreetMap' };
}

type LayerRest = Omit<GroundLayer, 'id' | 'type' | 'source' | 'source-layer'>;

function baseLayer(id: string, type: GroundLayer['type'], sourceLayer: string, rest: LayerRest): GroundLayer {
  const layer: GroundLayer = { id, type, source: 'base', 'source-layer': sourceLayer, ...rest };
  // Letters take a slow phone about half a second, so names start hidden and come after the first draw.
  return type === 'symbol' ? { ...layer, layout: { ...rest.layout, visibility: 'none' } } : layer;
}

function areaLayers({ base, theme }: GroundOptions): GroundLayer[] {
  const c = MAP_INK[theme];
  if (base === 'archive') {
    const kinds = (list: readonly string[]): Expr => ['all', POLYGON, isIn(get('kind'), list)];
    return [
      baseLayer('green', 'fill', 'landuse', { filter: kinds(GREEN), paint: { 'fill-color': c.green } }),
      baseLayer('paved', 'fill', 'landuse', { filter: kinds(['pedestrian', 'runway']), minzoom: 14, paint: { 'fill-color': c.paved } }),
    ];
  }
  const classes = (list: readonly string[]) => ({ filter: isIn(get('class'), list), paint: { 'fill-color': c.green } });
  return [
    baseLayer('green', 'fill', 'park', { filter: POLYGON, paint: { 'fill-color': c.green } }),
    baseLayer('green-cover', 'fill', 'landcover', classes(['wood', 'grass', 'farmland'])),
    baseLayer('green-use', 'fill', 'landuse', classes(['pitch', 'playground', 'cemetery', 'stadium'])),
    baseLayer('paved', 'fill', 'transportation', {
      filter: ['all', POLYGON, ['!=', get('brunnel'), 'tunnel']],
      minzoom: 14,
      paint: { 'fill-color': c.paved },
    }),
  ];
}

function waterAndBuildingLayers({ base, theme }: GroundOptions): GroundLayer[] {
  const c = MAP_INK[theme];
  const online = base === 'online';
  const buildings = online ? 'building' : 'buildings';
  return [
    baseLayer('water', 'fill', 'water', { filter: POLYGON, paint: { 'fill-color': c.water } }),
    baseLayer('stream', 'line', online ? 'waterway' : 'water', {
      filter: LINE,
      minzoom: 13,
      paint: { 'line-color': c.water, 'line-width': linear(13, 1, 17, 4) },
    }),
    baseLayer('shore', 'line', 'water', {
      filter: POLYGON,
      minzoom: 13,
      paint: { 'line-color': c.shore, 'line-width': linear(13, 0.6, 17, 1.6) },
    }),
    baseLayer('building', 'fill', buildings, {
      filter: POLYGON,
      minzoom: 13,
      paint: { 'fill-color': c.building, 'fill-opacity': linear(13, 0.6, 15, 1) },
    }),
    baseLayer('wall', 'line', buildings, {
      filter: POLYGON,
      minzoom: 15,
      paint: { 'line-color': c.wall, 'line-width': linear(15, 0.4, 18, 1.4) },
    }),
  ];
}

function wayLayers({ base, theme }: GroundOptions): GroundLayer[] {
  const c = MAP_INK[theme];
  const ways = WAYS[base];
  const source = base === 'online' ? 'transportation' : 'roads';
  const layout = { 'line-cap': 'round', 'line-join': 'round' };
  const light = theme === 'daylight';
  // One layer and one plain colour per road rank: a theme change is then paint only, with no tile rebuilt.
  const road = (rank: RoadRank, minzoom: number) => {
    // From far away a street has no edge, so on the light map its fill must carry it.
    const small = light && (rank === 'lane' || rank === 'street');
    const edge = small ? grow(WIDTH[rank], 1.6, 0.9) : grow(WIDTH[rank], light ? 2 : 1.6);
    return {
      edge: baseLayer(`${rank}-edge`, 'line', source, {
        filter: ways[rank],
        minzoom,
        layout,
        paint: { 'line-color': rank === 'motorway' ? c.bigCasing : c.casing, 'line-width': edge },
      }),
      fill: baseLayer(rank, 'line', source, {
        filter: ways[rank],
        minzoom,
        layout,
        paint: { 'line-color': c[rank], 'line-width': grow(WIDTH[rank]) },
      }),
    };
  };
  const lane = road('lane', 13.5);
  const street = road('street', 12);
  const main = road('main', 12);
  const motorway = road('motorway', 12);
  const rail = { 'line-color': c.rail, 'line-width': linear(13, 1, 18, 4) };
  const path = { 'line-color': c.path, 'line-width': grow(WIDTH.path) };
  return [
    baseLayer('rail', 'line', source, { filter: ways.rail, minzoom: 13, paint: rail }),
    motorway.edge,
    motorway.fill,
    lane.edge,
    street.edge,
    main.edge,
    // People at a festival walk: paths are full from the opening view on, and above the motorway.
    baseLayer('path', 'line', source, { filter: ways.path, minzoom: 13.8, layout, paint: path }),
    lane.fill,
    street.fill,
    main.fill,
  ];
}

/** Names, from the first to give way to the last. */
function nameLayers({ base, theme, textScale = 1, face = 'system-ui' }: GroundOptions): GroundLayer[] {
  const c = MAP_INK[theme];
  const online = base === 'online';
  const kind = get(online ? 'class' : 'kind');
  const named = (filter: Expr): Expr => ['all', ['has', 'name'], filter];
  const size = (z1: number, px1: number, z2: number, px2: number) =>
    linear(z1, Math.round(px1 * textScale * 10) / 10, z2, Math.round(px2 * textScale * 10) / 10);
  const text = (cut: string, textSize: Expr, rest: Record<string, unknown>) => ({
    ...rest,
    'text-field': get('name'),
    'text-font': [cut, face],
    'text-size': textSize,
  });
  const ink = (color: string) => ({
    'text-color': color,
    'text-halo-color': c.halo,
    'text-halo-width': theme === 'daylight' ? 2 : 1.6,
  });
  const roads = online ? 'transportation_name' : 'roads';
  return [
    baseLayer('name-street', 'symbol', roads, {
      minzoom: 15.5,
      filter: named(online ? isIn(kind, ['minor', 'service']) : ['==', kind, 'minor_road']),
      layout: text('Semibold', size(15.5, 12, 18, 14), { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-padding': 6, 'text-max-angle': 30 }),
      paint: ink(c.name),
    }),
    baseLayer('name-road', 'symbol', roads, {
      minzoom: 14.2,
      filter: named(isIn(kind, online ? ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'] : ['highway', 'major_road'])),
      layout: text('Semibold', size(14, 12, 18, 15), { 'symbol-placement': 'line', 'symbol-spacing': 380, 'text-padding': 10, 'text-max-angle': 30 }),
      paint: ink(c.name),
    }),
    baseLayer('name-place', 'symbol', online ? 'place' : 'places', {
      maxzoom: 14,
      filter: online ? isIn(kind, ['city', 'town', 'village', 'suburb']) : ['==', kind, 'locality'],
      layout: text('Semibold', size(10, 13, 14, 16), { 'text-padding': 20, 'text-max-width': 8 }),
      paint: ink(c.placeName),
    }),
    baseLayer('name-water', 'symbol', online ? 'water_name' : 'pois', {
      minzoom: 13.5,
      filter: named(online ? ['==', ['geometry-type'], 'Point'] : ['==', kind, 'water']),
      layout: text('Medium Italic', size(13, 12, 17, 15), { 'text-max-width': 7, 'text-padding': 8 }),
      paint: { 'text-color': c.waterName, 'text-halo-color': c.water, 'text-halo-width': 1.6 },
    }),
    baseLayer('name-landmark', 'symbol', online ? 'poi' : 'pois', {
      minzoom: 14.6,
      filter: named(isIn(kind, online ? ['stadium', 'park', 'railway'] : ['stadium', 'station', 'park', 'fairground', 'theme_park'])),
      layout: text('Semibold', size(14, 12, 18, 15), { 'text-max-width': 8, 'text-padding': 8 }),
      paint: ink(c.name),
    }),
  ];
}

/**
 * The festival's ground as one MapLibre style, for either tile source. It has no `glyphs` URL: MapLibre then draws
 * letters with the device's own fonts, so names need no signal. Name layers start with `visibility: 'none'`.
 */
export function groundStyle(options: GroundOptions): GroundStyle {
  const { base, theme, url, attribution } = options;
  // Empty layers. Past the source's closest zoom MapLibre cuts tiles itself and keeps only what a visible layer
  // uses, so without them names switched on after the first draw stay missing while the camera stands still.
  const keep = (base === 'online' ? ['transportation_name', 'water_name', 'poi'] : ['pois']).map((layer) =>
    baseLayer(`keep-${layer}`, 'circle', layer, { filter: ['==', ['geometry-type'], 'None'] }),
  );
  return {
    version: 8,
    // Colours change at once: a theme change must not show half of each.
    transition: { duration: 0, delay: 0 },
    sources: { base: { type: 'vector', url, ...(attribution ? { attribution } : {}) } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': MAP_INK[theme].ground } },
      ...areaLayers(options),
      ...waterAndBuildingLayers(options),
      ...wayLayers(options),
      ...keep,
      ...nameLayers(options),
    ],
  };
}
