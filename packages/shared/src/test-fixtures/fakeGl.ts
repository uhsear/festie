// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** A flat stand-in for MapLibre, for tests of the map page in jsdom. No drawing, no tiles, no motion. */

import { vi, type Mock } from 'vitest';
import type { GlCamera, GlEvent, GlLayer, GlLibrary, GlMap, GlMarker, GlTileId, LngLatBox, LngLatPair, Padding, XY } from '../map/mapGl';

type Listener = (event: GlEvent) => void;
type Layer = GlLayer & { paint?: Record<string, unknown>; layout?: Record<string, unknown> };
type Style = { sources: Record<string, object>; layers: Layer[] };

export const SCREEN = { w: 390, h: 844 };

export class FakeMap implements GlMap {
  listeners: { type: string; run: Listener; once: boolean }[] = [];
  center = { lng: -81.4, lat: 28.53 };
  zoom = 15;
  moving = false;
  removed = false;
  readonly eases: (GlCamera & { duration: number })[] = [];
  readonly markers = new Set<FakeMarker>();
  readonly sources = new Map<string, { data?: unknown; url?: string }>();
  layers: Layer[];
  readonly images = new Set<string>();
  readonly setUrl: Mock<(url: string) => void> = vi.fn();
  readonly setMinZoom: Mock<(zoom: number) => void> = vi.fn();
  readonly refreshTiles: Mock<(source: string, tiles: GlTileId[]) => void> = vi.fn();
  readonly touchZoomRotate = { disableRotation: () => {} };
  readonly keyboard = { disableRotation: () => {} };
  readonly root: HTMLElement;
  private readonly canvas = document.createElement('canvas');

  constructor(options: { container: HTMLElement; style?: Style }) {
    this.root = options.container;
    this.canvas.tabIndex = 0;
    this.root.append(this.canvas);
    this.layers = [...(options.style?.layers ?? [])];
    for (const [id, source] of Object.entries(options.style?.sources ?? {})) this.sources.set(id, source);
  }

  fire(type: string, event: GlEvent = {}): void {
    for (const l of [...this.listeners]) {
      if (l.type !== type) continue;
      if (l.once) this.listeners = this.listeners.filter((other) => other !== l);
      l.run(event);
    }
  }
  on(type: string, run: Listener): void {
    this.listeners.push({ type, run, once: false });
  }
  once(type: string, run: Listener): void {
    this.listeners.push({ type, run, once: true });
  }
  remove(): void {
    this.removed = true;
    this.canvas.remove();
  }
  addControl(): void {}

  getCanvas = () => this.canvas;
  getCenter = () => this.center;
  getZoom = () => this.zoom;
  isMoving = () => this.moving;
  getBounds() {
    const [a, b] = [this.unproject([0, SCREEN.h]), this.unproject([SCREEN.w, 0])];
    return { getWest: () => a.lng, getSouth: () => a.lat, getEast: () => b.lng, getNorth: () => b.lat };
  }
  /** Px per degree. */
  private scale = () => (512 * 2 ** this.zoom) / 360;
  project(at: LngLatPair | { lng: number; lat: number }): XY {
    const [lng, lat] = 'lng' in at ? [at.lng, at.lat] : at;
    return { x: SCREEN.w / 2 + (lng - this.center.lng) * this.scale(), y: SCREEN.h / 2 - (lat - this.center.lat) * this.scale() };
  }
  unproject([x, y]: [number, number]) {
    return { lng: this.center.lng + (x - SCREEN.w / 2) / this.scale(), lat: this.center.lat - (y - SCREEN.h / 2) / this.scale() };
  }
  cameraForBounds([[w, s], [e, n]]: LngLatBox, { padding, maxZoom = 19 }: { padding?: Padding; maxZoom?: number }) {
    const p = padding ?? { top: 0, bottom: 0, left: 0, right: 0 };
    const wide = Math.min((SCREEN.w - p.left - p.right) / (e - w || 1e-9), (SCREEN.h - p.top - p.bottom) / (n - s || 1e-9));
    const zoom = Math.min(maxZoom, Math.log2((wide * 360) / 512));
    const scale = (512 * 2 ** zoom) / 360;
    return { zoom, center: { lng: (w + e) / 2 + (p.right - p.left) / 2 / scale, lat: (s + n) / 2 + (p.top - p.bottom) / 2 / scale } };
  }
  jumpTo({ center, zoom }: GlCamera, eventData: GlEvent = {}): void {
    this.center = center;
    this.zoom = zoom;
    for (const type of ['movestart', 'move', 'zoom', 'moveend']) this.fire(type, eventData);
  }
  easeTo(camera: GlCamera & { duration: number }, eventData?: GlEvent): void {
    this.eases.push(camera);
    this.jumpTo(camera, eventData);
  }
  /** As MapLibre does when its box has a new size: also a move, but to the same place. */
  resize(): void {
    for (const type of ['movestart', 'move', 'resize', 'moveend']) this.fire(type);
  }

  getStyle = () => ({ layers: this.layers });
  getSource(id: string) {
    const source = this.sources.get(id);
    return source && { ...source, setUrl: this.setUrl, setData: (data: object) => (source.data = data) };
  }
  addSource = (id: string, source: object) => this.sources.set(id, source);
  removeSource = (id: string) => this.sources.delete(id);
  getLayer = (id: string) => this.layers.find((l) => l.id === id);
  addLayer(layer: Layer, before?: string): void {
    const at = this.layers.findIndex((l) => l.id === before);
    this.layers.splice(at < 0 ? this.layers.length : at, 0, layer);
  }
  removeLayer(id: string): void {
    this.layers = this.layers.filter((l) => l.id !== id);
  }
  setPaintProperty(id: string, name: string, value: unknown): void {
    const layer = this.getLayer(id);
    if (!layer) throw new Error(`No layer ${id}`);
    layer.paint = { ...layer.paint, [name]: value };
  }
  setLayoutProperty(id: string, name: string, value: unknown): void {
    const layer = this.getLayer(id);
    if (!layer) throw new Error(`No layer ${id}`);
    layer.layout = { ...layer.layout, [name]: value };
  }
  setFilter(id: string, filter: unknown): void {
    const layer = this.getLayer(id);
    if (layer) layer.filter = filter;
  }
  hasImage = (id: string) => this.images.has(id);
  addImage = (id: string) => this.images.add(id);
}

export class FakeMarker implements GlMarker {
  readonly element: HTMLElement;
  at: LngLatPair = [0, 0];
  private map: FakeMap | null = null;
  constructor({ element }: { element: HTMLElement }) {
    this.element = element;
  }
  setLngLat(at: LngLatPair): this {
    this.at = at;
    return this;
  }
  addTo(map: GlMap): this {
    this.map = map as FakeMap;
    this.map.markers.add(this);
    this.map.root.append(this.element);
    // As MapLibre does.
    this.element.setAttribute('aria-label', 'Map marker');
    return this;
  }
  remove(): void {
    this.map?.markers.delete(this);
    this.element.remove();
  }
}

export const fakeGl: GlLibrary = { Map: FakeMap, Marker: FakeMarker, AttributionControl: class {} };

export interface FakeAnimation {
  node: Element;
  steps: Keyframe[];
  options: KeyframeAnimationOptions;
  cancel(): void;
  onfinish: (() => void) | null;
}

/** What jsdom lacks: motion, media queries and the size of letters. Returns every animation that was started. */
export function stubBrowser(calm: { matches: boolean }): FakeAnimation[] {
  const started: FakeAnimation[] = [];
  vi.stubGlobal('matchMedia', () => calm);
  Object.defineProperty(document, 'fonts', { configurable: true, value: new EventTarget() });
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value(this: Element, steps: Keyframe[], options: KeyframeAnimationOptions) {
      const animation: FakeAnimation = { node: this, steps, options, cancel: vi.fn(), onfinish: null };
      started.push(animation);
      return animation;
    },
  });
  const rect = (text: string | null | undefined) => ({ width: Math.min(7 * (text ?? '').length, 118), height: 16 }) as DOMRect;
  Range.prototype.getBoundingClientRect = function (this: Range) {
    return rect(this.startContainer.textContent);
  };
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return rect(this.textContent);
  };
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 16 });
  return started;
}
