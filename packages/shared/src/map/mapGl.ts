// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapGl.ts — the parts of MapLibre that the shared map page uses. The page never imports the library: the web passes
 * its own copy, the phone's WebView passes the vendored one. Types only.
 */

export interface XY {
  x: number;
  y: number;
}
export interface GlLngLat {
  lng: number;
  lat: number;
}
export type LngLatPair = [lng: number, lat: number];
export type LngLatBox = [southWest: LngLatPair, northEast: LngLatPair];
export interface Padding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface GlTileId {
  z: number;
  x: number;
  y: number;
}

/** The fields the page reads. Which ones are set depends on the event. */
export interface GlEvent {
  /** Set when a person caused it. A move that the page starts has none. */
  originalEvent?: Event;
  /** Set by the camera of the page on its own moves. */
  own?: boolean;
  point?: XY;
  points?: XY[];
  lngLat?: GlLngLat;
  sourceId?: string;
  tile?: { tileID?: { canonical: GlTileId } };
  error?: { message?: string };
}

export interface GlSource {
  setData?(data: object): unknown;
  setUrl?(url: string): unknown;
  /** West, south, east, north: known once the source has loaded its header. */
  bounds?: number[];
  minzoom?: number;
  maxzoom?: number;
}

export interface GlLayer {
  id: string;
  type: string;
  source?: string;
  filter?: unknown;
}

export interface GlCamera {
  center: GlLngLat;
  zoom: number;
}

interface GlImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

export interface GlMap {
  on(type: string, listener: (event: GlEvent) => void): unknown;
  once(type: string, listener: (event: GlEvent) => void): unknown;
  remove(): void;
  addControl(control: object, position: 'bottom-left'): unknown;
  touchZoomRotate: { disableRotation(): void };
  keyboard: { disableRotation(): void };

  getCanvas(): HTMLCanvasElement;
  getCenter(): GlLngLat;
  getZoom(): number;
  getBounds(): { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
  isMoving(): boolean;
  project(at: LngLatPair | GlLngLat): XY;
  unproject(at: [number, number]): GlLngLat;
  /** In fact the centre is always a `LngLat`; the type of MapLibre also allows its other forms. */
  cameraForBounds(
    box: LngLatBox,
    options: { padding?: Padding; maxZoom?: number },
  ): { center?: GlLngLat | { lon: number; lat: number } | [number, number]; zoom?: number } | undefined;
  easeTo(camera: GlCamera & { duration: number; easing(t: number): number }, eventData?: Pick<GlEvent, 'own'>): unknown;
  jumpTo(camera: GlCamera): unknown;

  getStyle(): { layers: GlLayer[] };
  getSource(id: string): GlSource | undefined;
  addSource(id: string, source: object): unknown;
  removeSource(id: string): unknown;
  refreshTiles(source: string, tiles: GlTileId[]): void;
  getLayer(id: string): unknown;
  addLayer(layer: object, before?: string): unknown;
  removeLayer(id: string): unknown;
  setPaintProperty(layer: string, name: string, value: unknown): unknown;
  setLayoutProperty(layer: string, name: string, value: unknown): unknown;
  setFilter(layer: string, filter: unknown): unknown;
  hasImage(id: string): boolean;
  addImage(id: string, image: GlImage | ImageData, options?: { pixelRatio: number }): unknown;
}

export interface GlMarker {
  setLngLat(at: LngLatPair): GlMarker;
  addTo(map: GlMap): GlMarker;
  remove(): unknown;
}

/** `import * as maplibregl from 'maplibre-gl'` on the web, the `maplibregl` global in the phone's WebView. */
export interface GlLibrary {
  /** Takes MapLibre's `MapOptions`. Only the field that it requires is named here. */
  Map: new (options: { container: HTMLElement }) => GlMap;
  Marker: new (options: { element: HTMLElement; anchor: 'center' }) => GlMarker;
  AttributionControl: new (options: { compact: boolean }) => object;
}
