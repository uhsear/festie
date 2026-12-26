// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** mapCamera.ts — where the festival map looks: always into the part of the screen that nothing covers. */

import type { Coord } from '../utils/geo';
import type { MapDockModel, MapFrame } from '../utils/mapDock';
import type { Box, Size } from '../utils/mapLayout';
import type { GlCamera, GlMap, LngLatBox, Padding } from './mapGl';

export type MapHome = MapDockModel['home'];

const HOME_MAX_ZOOM = 17;
/** The opening zoom when only the address is known. */
const AROUND_ZOOM = 14.8;
const FIT_MAX_ZOOM = 16.8;
/** The header and the dock tell their new height a moment after the camera moved for a card. */
const AIM_MS = 1000;

/** The dock of a wide screen is a panel at the left, 320 or 360 px wide. With a short list it is low, but still there. */
const PANEL_MIN_WIDTH = 300;

/** What covers leave free, as padding: full-width ones at the top and the bottom, a panel at the left. */
export function freePadding(size: Size, covers: readonly Box[], extra = { x: 0, top: 0, bottom: 0 }): Padding {
  const p = { top: 12, bottom: 12, left: 16, right: 16 };
  for (const c of covers) {
    if (c.r - c.l >= size.w * 0.7) {
      if (c.t <= 4) p.top = Math.max(p.top, c.b);
      else p.bottom = Math.max(p.bottom, size.h - c.t);
    } else if (c.r - c.l >= PANEL_MIN_WIDTH && c.l < 40) {
      p.left = Math.max(p.left, c.r + 8);
    }
  }
  return { top: p.top + extra.top, bottom: p.bottom + extra.bottom, left: p.left + extra.x, right: p.right + extra.x };
}

const boxOf = (points: readonly Coord[]): LngLatBox => {
  const lngs = points.map((p) => p.longitude);
  const lats = points.map((p) => p.latitude);
  return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
};

/** The opening view: with room for the marks and names at its edge. Null when nobody knows where the festival is. */
export function homeView(home: MapHome, size: Size, covers: readonly Box[]) {
  const box = home.bounds ?? (home.center && boxOf([home.center]));
  if (!box) return null;
  const padding = freePadding(size, covers, { x: 18, top: 24, bottom: 46 });
  return { box, padding, maxZoom: home.bounds ? HOME_MAX_ZOOM : AROUND_ZOOM };
}

export interface CameraHost {
  map: GlMap;
  size(): Size;
  covers(): readonly Box[];
  /** Reduce Motion: the camera jumps. */
  calm(): boolean;
  /** Width of the name of the mark at this point, so the name fits too. */
  nameWidth(at: Coord): number;
  onAway(away: boolean): void;
}

export class MapCamera {
  /** The person moved the map since the last time the page did. */
  private moved = false;
  private homeCamera: GlCamera | null = null;
  private backTo: GlCamera | null = null;
  private away = false;
  /** The last view that a caller asked for, and the free part that it was made for. Null once anything else moved the map. */
  private aim: { show(): void; free: string; until: number } | null = null;
  /** Where the map looked at its last step. */
  private at = '';

  constructor(
    private readonly host: CameraHost,
    private home: MapHome,
  ) {}

  private now(): GlCamera {
    return { center: this.host.map.getCenter(), zoom: this.host.map.getZoom() };
  }

  /** Moves at once. When the free part changes within a second, the same view is made again for the new one. */
  aimAt(show: () => void, until = performance.now() + AIM_MS): void {
    show();
    this.aim = { show, free: this.free(), until };
    this.at = JSON.stringify(this.now());
  }

  private free(): string {
    const size = this.host.size();
    return JSON.stringify([size, freePadding(size, this.host.covers())]);
  }

  private aiming() {
    return this.aim && performance.now() < this.aim.until ? this.aim : null;
  }

  /** The covers may be new. */
  covered(): void {
    const aim = this.aiming();
    if (aim && aim.free !== this.free()) this.aimAt(aim.show, aim.until);
  }

  letGo(): void {
    this.aim = null;
  }

  touched(): void {
    this.moved = true;
    this.letGo();
  }

  /** One step of the map. A resize is one too, but the map looks at the same place after it. */
  step(own: boolean): void {
    if (!this.aim) return;
    const at = JSON.stringify(this.now());
    if (!own && at !== this.at) this.letGo();
    this.at = at;
  }

  private go({ center, zoom }: GlCamera): void {
    this.letGo();
    const { map, size, calm } = this.host;
    const { w, h } = size();
    const p = map.project(center);
    const screens = Math.hypot(p.x - w / 2, p.y - h / 2) / Math.max(h, 1);
    const duration = calm() ? 0 : Math.min(900, 260 + 200 * screens + 110 * Math.abs(zoom - map.getZoom()));
    map.easeTo({ center, zoom, duration, easing: (t) => 1 - (1 - t) ** 3 }, { own: true });
  }

  /** MapLibre finds no camera when the padding leaves no ground, as on a very low screen: then the whole map counts. */
  private cameraFor(box: LngLatBox, padding: Padding, maxZoom: number): GlCamera | undefined {
    const { map, size } = this.host;
    const fits = padding.left + padding.right < size().w && padding.top + padding.bottom < size().h;
    const { center, zoom } = map.cameraForBounds(box, { maxZoom, ...(fits ? { padding } : {}) }) ?? {};
    return center && 'lng' in center && zoom !== undefined ? { center, zoom } : undefined;
  }

  /** To the opening view. Pass `home` when the festival's own data changed. */
  goHome(home: MapHome = this.home, jump = false): void {
    this.home = home;
    const view = homeView(home, this.host.size(), this.host.covers());
    const camera = view && this.cameraFor(view.box, view.padding, view.maxZoom);
    if (!camera) return;
    this.homeCamera = camera;
    if (jump) this.host.map.jumpTo(camera);
    else this.go(camera);
    this.moved = false;
  }

  /** Shows the points with room for their marks and names. When not all fit, the target stays. */
  show(frame: MapFrame, jump = false): void {
    if (frame === 'home') this.goHome(this.home, jump);
    if (!frame || frame === 'home' || !frame.points.length) return;
    const { points, target, maxZoom = FIT_MAX_ZOOM } = frame;
    const size = this.host.size();
    const covers = this.host.covers();
    const free = freePadding(size, covers);
    const room = size.h - free.top - free.bottom;
    const half = target ? Math.max(30, this.host.nameWidth(target) / 2 + 8) : 30;
    const air = { x: Math.min(half, size.w * 0.24), top: Math.min(48, room * 0.16), bottom: Math.min(52, room * 0.18) };
    const padding = freePadding(size, covers, air);
    let camera = this.cameraFor(boxOf(points), padding, maxZoom);
    const { homeCamera } = this;
    if (target && homeCamera && (!camera || camera.zoom < homeCamera.zoom - 0.6)) {
      camera = this.cameraFor(boxOf([target]), padding, Math.min(maxZoom, homeCamera.zoom + 1));
    }
    if (camera && jump) this.host.map.jumpTo(camera);
    else if (camera) this.go(camera);
  }

  /** Remembers this view when a card opens, so that closing it comes back here. */
  keep(): void {
    if (!this.backTo || this.moved) this.backTo = this.now();
    this.moved = false;
  }

  /** Back to the kept view, unless the person moved the map since. */
  back(): void {
    this.letGo();
    if (this.backTo && !this.moved) this.go(this.backTo);
    this.backTo = null;
  }

  /** The camera came to rest: does it still show the festival? */
  rested(): void {
    if (!this.homeCamera) return;
    const { map, onAway } = this.host;
    const at = map.project(this.homeCamera.center);
    const middle = map.project(map.getCenter());
    const away =
      Math.abs(map.getZoom() - this.homeCamera.zoom) > 0.4 || Math.hypot(at.x - middle.x, at.y - middle.y) > 90;
    if (away === this.away) return;
    this.away = away;
    onAway(away);
  }

  /** The screen changed its size. A person who looks at the whole festival keeps looking at it. */
  resized(): void {
    if (!this.away && !this.moved && !this.backTo && !this.aiming()) this.goHome(this.home, true);
  }
}
