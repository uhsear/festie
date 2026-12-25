// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapGround.ts — the ground under the marks: the festival's own layers (zones, drawn plan, edge of the saved map) and
 * the streets, which come when they can.
 */

import { MAP_NOTE } from '../constants/mapCopy';
import type { ThemePreference } from '../stores/uiStore';
import type { MapMarks } from '../utils/mapDock';
import type { Box, Kind, Placed } from '../utils/mapLayout';
import { shadeForDaylight } from '../utils/mapPins';
import { MAP_INK, SITEPLAN_LOOK, groundStyle, type GroundOptions, type GroundStyle } from '../utils/mapStyle';
import type { GlEvent, GlMap, GlTileId } from './mapGl';

type Position = [number, number];
type Feature = { type: 'Feature'; geometry: { type: string; coordinates: unknown }; properties: Record<string, unknown> };

const BASE = 'base';
const ROOM = 'festie-room';
const ZONES = 'festie-zones';
const PLAN = 'festie-plan';
const EDGE = 'festie-edge';
/** The first layer of names: our ground goes under it. */
const NAMES = 'name-street';

const feature = (type: string, coordinates: unknown, properties: Record<string, unknown>): Feature => ({
  type: 'Feature',
  geometry: { type, coordinates },
  properties,
});
const collection = (features: Feature[]) => ({ type: 'FeatureCollection', features });

// Web Mercator: which tile a place is in, and where a tile starts.
const tileX = (lng: number, z: number) => ((lng + 180) / 360) * 2 ** z;
const tileY = (lat: number, z: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;
const tileLng = (x: number, z: number) => (x / 2 ** z) * 360 - 180;
const tileLat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

/** GeoJSON wants the last point of a ring to be the first one. The editor may leave it out. */
const closed = (ring: readonly Position[]): Position[] => {
  const [first, last] = [ring[0], ring[ring.length - 1]];
  return !first || !last || (first[0] === last[0] && first[1] === last[1]) ? [...ring] : [...ring, first];
};

export interface Look {
  theme: ThemePreference;
  textScale: number;
}

export type GroundInput = Pick<GroundOptions, 'base' | 'url' | 'attribution' | 'face'> & {
  /** The ground is a saved map: past its edge the words say so. */
  saved: boolean;
};

/** This far in px somebody may walk before their room comes along. */
const ROOM_WALK = 40;
const leftRoom = (now: Placed, was: Placed | undefined) =>
  !was || now.stand !== was.stand || now.side !== was.side || Math.hypot(now.box.l - was.box.l, now.box.t - was.box.t) > ROOM_WALK;

export class FestivalGround {
  private planUrl: string | null = null;
  private readonly baseFilters = new Map<string, unknown>();
  private roomKey = '';
  /** Who the room for people was made for, and that room. */
  private people: ReadonlyMap<string, Placed> = new Map();
  private peopleRoom: Feature[] = [];

  constructor(
    private readonly map: GlMap,
    private readonly input: GroundInput,
    private readonly look: Look,
  ) {}

  static style({ base, url, attribution, face }: GroundInput, { theme, textScale }: Look): GroundStyle {
    return groundStyle({ base, url, attribution, face, theme, textScale });
  }

  /** A theme or text size change: paint only, so no tile is built again. */
  restyle(): void {
    for (const layer of FestivalGround.style(this.input, this.look).layers) {
      for (const [name, value] of Object.entries(layer.paint ?? {})) this.map.setPaintProperty(layer.id, name, value);
      if (layer.type === 'symbol') this.map.setLayoutProperty(layer.id, 'text-size', layer.layout?.['text-size']);
    }
  }

  private setSource(id: string, features: Feature[], layers: { id: string }[], under?: string): void {
    const { map } = this;
    const source = map.getSource(id);
    if (source) {
      source.setData?.(collection(features));
      return;
    }
    map.addSource(id, { type: 'geojson', data: collection(features) });
    for (const layer of layers) map.addLayer({ source: id, ...layer }, under);
  }

  private pattern(name: string, size: number, draw: (g: CanvasRenderingContext2D) => void): string {
    if (this.map.hasImage(name)) return name;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * 2;
    const g = canvas.getContext('2d');
    if (!g) return name;
    g.scale(2, 2);
    draw(g);
    this.map.addImage(name, g.getImageData(0, 0, size * 2, size * 2), { pixelRatio: 2 });
    return name;
  }

  private bars(color: string): string {
    const size = 12;
    return this.pattern(`bars${color}`, size, (g) => {
      g.strokeStyle = color;
      g.lineWidth = 3;
      for (const x of [-size, 0, size]) {
        g.beginPath();
        g.moveTo(x - 1, size + 1);
        g.lineTo(x + size + 1, -1);
        g.stroke();
      }
    });
  }

  zones(zones: MapMarks['zones']): void {
    const { map, look } = this;
    if (!zones.length && !map.getSource(ZONES)) return;
    const light = look.theme === 'daylight';
    const features = zones.map((z) => {
      const color = light ? shadeForDaylight(z.color) : z.color;
      return feature('Polygon', z.rings.map(closed), { color, ...(z.noGo ? { bars: this.bars(color) } : {}) });
    });
    const line = { type: 'line', layout: { 'line-join': 'round' } };
    const layers = [
      { id: `${ZONES}-fill`, type: 'fill', filter: ['!', ['has', 'bars']], paint: { 'fill-color': ['get', 'color'] } },
      { id: `${ZONES}-bars`, type: 'fill', filter: ['has', 'bars'], paint: { 'fill-pattern': ['image', ['get', 'bars']], 'fill-opacity': 0.6 } },
      { id: `${ZONES}-bed`, ...line, paint: { 'line-width': 5, 'line-opacity': 0.7 } },
      { id: `${ZONES}-line`, ...line, paint: { 'line-color': ['get', 'color'], 'line-width': 2.5 } },
    ];
    this.setSource(ZONES, features, layers, NAMES);
    map.setPaintProperty(`${ZONES}-fill`, 'fill-opacity', light ? 0.2 : 0.22);
    map.setPaintProperty(`${ZONES}-bed`, 'line-color', MAP_INK[look.theme].halo);
  }

  /** The organizer's drawn plan. It prints its own names, so the base map's names stay off it. */
  plan(plan: MapMarks['plan'], again = false): void {
    const { map } = this;
    const url = plan?.url ?? null;
    if (url !== this.planUrl || again) {
      for (const id of [PLAN, `${PLAN}-bed`]) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(PLAN)) map.removeSource(PLAN);
      this.planUrl = url;
    }
    if (plan && !map.getSource(PLAN)) {
      map.addSource(PLAN, { type: 'image', url: plan.url, coordinates: plan.coordinates });
      const under = map.getLayer(`${ZONES}-fill`) ? `${ZONES}-fill` : NAMES;
      const layer = { type: 'raster', source: PLAN, paint: { 'raster-fade-duration': 0 } };
      // The plan's own outline in one flat tone first, so streets do not show through it.
      map.addLayer({ id: `${PLAN}-bed`, ...layer }, under);
      map.addLayer({ id: PLAN, ...layer }, under);
    }
    this.namesOffPlan(plan);
    if (!plan) return;
    const look = SITEPLAN_LOOK[this.look.theme];
    map.setPaintProperty(`${PLAN}-bed`, 'raster-brightness-min', look.bed);
    map.setPaintProperty(`${PLAN}-bed`, 'raster-brightness-max', look.bed);
    map.setPaintProperty(PLAN, 'raster-opacity', Math.max(plan.opacity, look.minOpacity));
    map.setPaintProperty(PLAN, 'raster-brightness-max', look.brightnessMax);
    map.setPaintProperty(PLAN, 'raster-saturation', look.saturation);
  }

  private namesOffPlan(plan: MapMarks['plan']): void {
    if (!plan && !this.baseFilters.size) return;
    for (const layer of this.map.getStyle().layers) {
      if (layer.source !== BASE || layer.type !== 'symbol') continue;
      if (!this.baseFilters.has(layer.id)) this.baseFilters.set(layer.id, layer.filter);
      const own = this.baseFilters.get(layer.id);
      const outside = plan && ['>', ['distance', { type: 'Polygon', coordinates: [closed(plan.coordinates)] }], 0];
      this.map.setFilter(layer.id, outside ? ['all', own, outside] : own);
    }
  }

  /** Past the last saved tile: dots, a dashed line and words. Farther tiles reach farther, so each zoom has its own edge. */
  edge(): void {
    const { map, look } = this;
    const source = map.getSource(BASE);
    if (this.input.base !== 'archive' || !source?.bounds) return;
    const [west, south, east, north] = source.bounds as [number, number, number, number];
    const { minzoom = 0, maxzoom = 15 } = source;
    const features: Feature[] = [];
    for (let z = Math.max(minzoom, maxzoom - 3); z <= maxzoom; z++) {
      const w = tileLng(Math.floor(tileX(west, z)), z);
      const e = tileLng(Math.ceil(tileX(east, z)), z);
      const n = tileLat(Math.floor(tileY(north, z)), z);
      const s = tileLat(Math.ceil(tileY(south, z)), z);
      const outer = [[w - 1, s - 1], [e + 1, s - 1], [e + 1, n + 1], [w - 1, n + 1], [w - 1, s - 1]];
      features.push(feature('Polygon', [outer, [[w, s], [w, n], [e, n], [e, s], [w, s]]], { z }));
      const sides = [[[w, n], [e, n]], [[w, s], [e, s]], [[w, s], [w, n]], [[e, n], [e, s]]];
      for (const side of sides) features.push(feature('LineString', side, { z }));
    }
    const ink = MAP_INK[look.theme];
    const size = 16;
    const dots = this.pattern(`dots-${look.theme}`, size, (g) => {
      g.fillStyle = ink.beyond;
      g.fillRect(0, 0, size, size);
      g.fillStyle = ink.beyondDot;
      g.beginPath();
      g.arc(size / 2, size / 2, 1.1, 0, 7);
      g.fill();
    });
    this.setSource(EDGE, features, this.edgeLayers(maxzoom), map.getLayer(ROOM) ? ROOM : undefined);
    map.setPaintProperty(`${EDGE}-dots`, 'fill-pattern', dots);
    map.setPaintProperty(`${EDGE}-line`, 'line-color', ink.edge);
    map.setPaintProperty(`${EDGE}-name`, 'text-color', ink.name);
    map.setPaintProperty(`${EDGE}-name`, 'text-halo-color', ink.beyond);
    map.setLayoutProperty(`${EDGE}-name`, 'text-size', 13 * look.textScale);
  }

  private edgeLayers(maxzoom: number) {
    const now = ['==', ['get', 'z'], ['min', maxzoom, ['floor', ['zoom']]]];
    const here = (type: string) => ['all', ['==', ['geometry-type'], type], now];
    const text = {
      'symbol-placement': 'line',
      'symbol-spacing': 260,
      'text-field': this.input.saved ? MAP_NOTE.savedEnds : MAP_NOTE.mapEnds,
      'text-font': ['Semibold', this.input.face ?? 'system-ui'],
    };
    return [
      { id: `${EDGE}-dots`, type: 'fill', filter: here('Polygon'), paint: {} },
      { id: `${EDGE}-line`, type: 'line', filter: here('LineString'), paint: { 'line-width': 2, 'line-dasharray': [3, 2] } },
      { id: `${EDGE}-name`, type: 'symbol', filter: here('LineString'), layout: text, paint: { 'text-halo-width': 5 } },
    ];
  }

  showNames(): void {
    for (const { id, type, source } of this.map.getStyle().layers) {
      if (type === 'symbol' && source === BASE) this.map.setLayoutProperty(id, 'visibility', 'visible');
    }
  }

  /**
   * The base map's names step aside for ours: a clear picture of the same size takes the room in MapLibre's own name
   * layout. In a `live` update people keep the room they had until somebody changes sides, comes, leaves or walks away
   * from it, because a crew that only stands there must not make the map draw again.
   */
  keepRoom(placed: ReadonlyMap<string, Placed>, kinds: ReadonlyMap<string, Kind>, live = false): void {
    const { map } = this;
    const features: Feature[] = [];
    // One order, however the layout lists them, or the same room would look like a new one.
    const all = [...placed].sort(([a], [b]) => (a < b ? -1 : 1));
    const people = all.filter(([id, p]) => kinds.get(id) === 'sos' || (kinds.get(id) === 'face' && p.name));
    if (!live || people.length !== this.people.size || people.some(([id, p]) => leftRoom(p, this.people.get(id)))) {
      this.people = new Map(people);
      this.peopleRoom = people.flatMap(([id, p]) => {
        const boxes = kinds.get(id) === 'sos' ? [p.box, p.name] : [p.name];
        return boxes.flatMap((b) => (b ? [this.clear(b)] : []));
      });
    }
    features.push(...this.peopleRoom);
    for (const [id, p] of all) {
      const kind = kinds.get(id);
      if (!p.show || !kind || kind === 'face' || kind === 'sos' || kind === 'quiet') continue;
      for (const b of kind === 'zone' ? [p.name] : [p.box, p.name]) if (b) features.push(this.clear(b));
    }
    const key = JSON.stringify(features) + map.getZoom().toFixed(2);
    if (key === this.roomKey) return;
    this.roomKey = key;
    // Last in the style, so MapLibre places it first and the street names give way.
    const layout = { 'icon-image': ['get', 'room'], 'icon-allow-overlap': true, 'icon-padding': 2 };
    this.setSource(ROOM, features, [{ id: ROOM, type: 'symbol', layout } as { id: string }]);
  }

  private clear(b: Box): Feature {
    const [width, height] = [b.r - b.l, b.b - b.t].map((px) => Math.max(8, Math.ceil(px / 8) * 8)) as [number, number];
    const room = `room-${width}x${height}`;
    if (!this.map.hasImage(room)) this.map.addImage(room, { width, height, data: new Uint8Array(width * height * 4) });
    const { lng, lat } = this.map.unproject([(b.l + b.r) / 2, (b.t + b.b) / 2]);
    // About 1 m: a pan must not look like a change.
    return feature('Point', [Number(lng.toFixed(5)), Number(lat.toFixed(5))], { room });
  }
}

/** With no street after this long, the note "Streets need signal" shows. */
const PATIENCE_MS = 4000;
/** While streets are missing, a move of the map asks for them again, but not more often than this. */
const RETRY_MS = 10_000;

/**
 * Tells when streets are on the screen and when some are missing, and asks for the missing ones again. MapLibre also
 * says "loaded" after failed tiles, and it never asks twice for a tile that failed, so this keeps its own list.
 */
export class Streets {
  private readonly lost = new Map<string, GlTileId>();
  private any = false;
  private on: boolean | null = null;
  private triedAt = performance.now();
  private readonly timer: number;

  constructor(
    private readonly map: GlMap,
    private readonly url: string,
    private readonly onChange: (on: boolean) => void,
  ) {
    map.on('data', (e) => {
      if (e.sourceId === BASE && e.tile) this.arrived(e);
    });
    map.on('error', (e) => {
      if (e.sourceId === BASE) this.failed(e);
    });
    this.timer = window.setTimeout(() => {
      if (this.on === null) this.set(false);
    }, PATIENCE_MS);
  }

  private set(on: boolean): void {
    if (this.on === on) return;
    this.on = on;
    this.onChange(on);
  }

  private arrived({ tile }: GlEvent): void {
    this.any = true;
    const id = tile?.tileID?.canonical;
    if (id) this.lost.delete(`${id.z}/${id.x}/${id.y}`);
    this.check();
  }

  private failed({ tile }: GlEvent): void {
    const id = tile?.tileID?.canonical;
    if (id) this.lost.set(`${id.z}/${id.x}/${id.y}`, id);
    this.check();
    if (!this.any) this.set(false);
  }

  private inView({ z, x, y }: GlTileId): boolean {
    // Tiles of another zoom are not on the screen now.
    if (z !== Math.min(this.map.getSource(BASE)?.maxzoom ?? z, Math.floor(this.map.getZoom()))) return false;
    const view = this.map.getBounds();
    return (
      tileLng(x, z) < view.getEast() &&
      tileLng(x + 1, z) > view.getWest() &&
      tileLat(y + 1, z) < view.getNorth() &&
      tileLat(y, z) > view.getSouth()
    );
  }

  private check(): void {
    if (this.any) this.set(![...this.lost.values()].some((id) => this.inView(id)));
  }

  /** The camera came to rest. */
  moved(): void {
    this.check();
    if (this.on === false && performance.now() - this.triedAt > RETRY_MS) this.retry();
  }

  /** Asks again for what is missing. Streets that are there stay on the screen. */
  retry(): void {
    this.triedAt = performance.now();
    if (!this.any) this.map.getSource(BASE)?.setUrl?.(this.url);
    else if (this.lost.size) this.map.refreshTiles(BASE, [...this.lost.values()]);
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}
