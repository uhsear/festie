// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapPage.ts — the festival map itself: it draws the marks of `buildMapDock`, moves the camera and answers taps. The
 * same code runs in the web app and in the phone's WebView, so it imports no React, no store and no map library: the
 * caller passes MapLibre and owns all state. Import it by its own path, and only from lazy map code.
 *
 * The page does no work at rest: people glide on a compositor animation, and nothing pulses for ever.
 *
 * PRIVACY: the page keeps a person only while they are in the last data. Whoever is gone from it leaves at once.
 * SECURITY: every name is typed by a stranger and is set as text, never as HTML.
 */

import { MAP_NOTE, MARK_COPY } from '../constants/mapCopy';
import type { ThemePreference } from '../stores/uiStore';
import { formatDistance, type Coord } from '../utils/geo';
import type { MapFrame, MapMarks } from '../utils/mapDock';
import { exactStand, layout, markScale, pick, type Box, type Item, type Kind, type Placed, type Size } from '../utils/mapLayout';
import { MapCamera, homeView, type MapHome } from './mapCamera';
import type { GlEvent, GlLibrary, GlMap, GlMarker, LngLatPair, XY } from './mapGl';
import { FestivalGround, Streets, type GroundInput } from './mapGround';
import { collectMarks, drawing, el, type Draw } from './mapMarks';
import { MARKS_CSS } from './marksCss';

export type { GlLibrary, GlMap } from './mapGl';
export type { MapHome } from './mapCamera';

export interface MapPageOptions {
  /** An empty element. The map fills it. */
  root: HTMLElement;
  gl: GlLibrary;
  /** `groundSource(mapConfig)`, the face for names, and whether the ground is saved on this device. */
  ground: GroundInput;
  theme: ThemePreference;
  textScale: number;
  marks: MapMarks;
  /** `model.home`. */
  home: MapHome;
  /** Header, dock, buttons and notes in px of the root. Nothing is placed under them. */
  covers: readonly Box[];
  /** Editor, preview and read-only maps: every pin on its exact point, and no groups. */
  exact?: boolean;
  /** First refusal of a tap: return true to take it, for a new meeting spot or a new pin. */
  onTap?(at: Coord): boolean;
  /** A tap on a mark: pass both to `viewForPick`. */
  onPick(ids: string[], kind: Kind): void;
  /** A tap on empty ground. */
  onEmpty(): void;
  /** The camera left the opening view, or came back to it. */
  onAway(away: boolean): void;
  /** False when streets are missing ("Streets need signal"), true when they are there. */
  onStreets(on: boolean): void;
  /** The first picture is on the screen. */
  onDrawn(): void;
}

/** People-only data, for live positions. */
export type LiveMarks = Partial<Pick<MapMarks, 'friends' | 'sos' | 'self'>>;

/** A mark on the map: its MapLibre marker and its nodes. */
interface Live {
  marker: GlMarker;
  node: HTMLElement;
  art: HTMLElement;
  /** The button over the art. Zones and the venue have none. */
  hit: HTMLElement;
  names: HTMLElement[];
  draw: Draw;
  sig: string;
  placed?: Placed;
  /** What `show` wrote last. */
  shown?: string;
  glide?: Animation;
}

const EASE = 'cubic-bezier(.16,1,.3,1)';
const LIVE_MS = 1000;
/** Friends closer than this in px after a zoom still stand together. */
const PARTS_AT = 40;
const CLOSEST_ZOOM = 17.4;
/** The folded credit, and its words: the widest they get, and two lines of them. */
const CREDIT_PX = 24;
const CREDIT_WORDS_PX = 300;
const CREDIT_WORDS_HIGH = 54;
const PEOPLE = new Set(['friends', 'sos', 'self']);
/** Marks that only tell: a tap on them is a tap on the ground. */
const isLabel = (kind: Kind | undefined) => kind === 'zone' || kind === 'venue';
const bare = (id: string) => id.slice(id.indexOf(':') + 1);
const metersPerPx = (map: GlMap) =>
  (40_075_016.686 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());

export class FestivalMapPage {
  /** For the caller's own layers and drafts. */
  readonly map: GlMap;
  private readonly root: HTMLElement;
  private readonly sheet = el('style', '', MARKS_CSS);
  private readonly look: { theme: ThemePreference; textScale: number };
  private readonly ground: FestivalGround;
  private readonly streets: Streets;
  private readonly camera: MapCamera;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly range = document.createRange();

  private marks: MapMarks;
  private boxes: readonly Box[];
  private creditAt: { x: number; y: number } | null = null;
  private readonly nodes = new Map<string, Live>();
  private readonly sizes = new Map<string, Size>();
  private last: Map<string, Placed> | null = null;
  private groups: ReadonlyMap<string, string> | null = null;
  private kinds = new Map<string, Kind>();
  /** Calls that already had their three beats. */
  private readonly beaten = new Set<string>();
  private readonly self: Pick<Live, 'marker' | 'node' | 'glide'> & { doubt: HTMLElement; nose: HTMLElement; at: LngLatPair | null };

  /** The style is there, so layers can be changed. False again while the phone has taken the graphics away. */
  private up = false;
  /** Marks may be laid out: from the first style on, also while the graphics are away. */
  private started = false;
  /** A view asked for before the style was there. It wins over the opening view. */
  private asked: MapFrame = null;
  private drawn = false;
  private dead = false;
  private gesture = false;
  private streetsCame = false;
  private lettersOn = false;
  private lowPowerOn = false;
  private planFailed = false;
  private folded = false;
  private resizedAt = -Infinity;
  private zoomAt = 0;
  private liveAt = -LIVE_MS;
  private liveTimer = 0;

  constructor(private readonly o: MapPageOptions) {
    this.root = o.root;
    this.marks = o.marks;
    this.boxes = o.covers;
    this.look = { theme: o.theme, textScale: o.textScale };
    this.map = this.createMap();
    this.dress();
    this.root.append(this.sheet);
    this.self = this.createSelf();
    this.ground = new FestivalGround(this.map, o.ground, this.look);
    this.streets = new Streets(this.map, o.ground.url, (on) => {
      if (on) this.letters();
      o.onStreets(on);
    });
    this.camera = new MapCamera(
      {
        map: this.map,
        size: () => this.size(),
        covers: () => this.boxes,
        calm: () => this.calm.matches,
        nameWidth: (at) => this.nameWidth(at),
        onAway: o.onAway,
      },
      o.home,
    );
    this.listen();
  }

  // ---------- start and end

  private createMap(): GlMap {
    const { gl, ground, home } = this.o;
    const view = homeView(home, this.size(), this.boxes);
    const options = {
      container: this.root,
      style: FestivalGround.style(ground, this.look),
      ...(view ? { bounds: view.box, fitBoundsOptions: { padding: view.padding, maxZoom: view.maxZoom } } : {}),
      maxZoom: 19,
      // North stays up, and the ground stays flat: the layout counts in flat px.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,
      locale: { 'AttributionControl.ToggleAttribution': MAP_NOTE.credits },
      // A third screen pixel per point costs a phone more than twice the fill of two, and nobody sees it on a map.
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    };
    const map = new gl.Map(options);
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new gl.AttributionControl({ compact: true }), 'bottom-left');
    return map;
  }

  private listen(): void {
    const { map } = this;
    map.on('style.load', () => this.ready());
    for (const type of ['sourcedata', 'styledata']) map.on(type, this.foldCredit);
    // Phones take the graphics away from an app in the background. MapLibre has no style until they come back.
    map.on('webglcontextlost', () => {
      this.up = false;
    });
    map.on('error', (e) => {
      if (e.sourceId === 'base') return;
      if (e.sourceId === 'festie-plan') this.planFailed = true;
      console.warn('Festival map:', e.error?.message ?? 'unknown error');
    });
    map.on('movestart', (e) => {
      if (!e.originalEvent) return;
      this.gesture = true;
      this.camera.touched();
    });
    map.on('move', (e) => this.camera.step(!!e.own));
    // A wheel zoom has no original event on its move.
    map.on('wheel', () => this.camera.touched());
    map.on('zoom', () => {
      if (Math.abs(map.getZoom() - this.zoomAt) < 0.5) return;
      this.zoomAt = map.getZoom();
      this.run(false);
    });
    map.on('moveend', () => {
      this.gesture = false;
      this.zoomAt = map.getZoom();
      this.run();
      if (!this.drawn) return;
      this.camera.rested();
      this.streets.moved();
    });
    map.on('resize', () => {
      this.resizedAt = performance.now();
      if (this.drawn) this.camera.resized();
    });
    map.on('touchstart', (e) => {
      const [finger, second] = e.points ?? [];
      this.press(finger && !second ? this.at(finger) : null);
    });
    for (const type of ['touchend', 'touchcancel', 'dragstart', 'zoomstart']) map.on(type, () => this.press(null));
    map.on('click', (e) => this.tapped(e));
    window.addEventListener('online', this.retry);
    document.fonts?.addEventListener('loadingdone', this.measureAgain);
  }

  /** First our own ground and marks. Streets fill in under them when they come. */
  private ready(): void {
    const again = this.drawn;
    this.up = true;
    if (again) this.ground.restyle();
    this.ground.zones(this.marks.zones);
    this.ground.plan(this.marks.plan);
    if (!again) this.camera.goHome(undefined, true);
    this.started = true;
    this.run();
    // After the first run, because the camera keeps room for a name that is measured there.
    if (this.asked) this.camera.show(this.asked, true);
    this.asked = null;
    if (this.streetsCame) this.letters();
    if (again) return;
    requestAnimationFrame(() => {
      if (this.dead) return;
      this.drawn = true;
      this.camera.rested();
      this.root.classList.add('fm-in');
      this.o.onDrawn();
    });
  }

  /** Letters take a slow phone about half a second, so names on the ground come after the first streets. */
  private letters(): void {
    this.streetsCame = true;
    if (this.lettersOn) return;
    this.map.once('idle', () => {
      if (!this.up || this.lettersOn) return;
      this.lettersOn = true;
      this.ground.edge();
      this.keepRoom();
      this.ground.showNames();
    });
  }

  /** MapLibre opens the credit when the first source tells it, which is late without signal. It starts folded instead. */
  private readonly foldCredit = (): void => {
    const credit = this.root.querySelector('.maplibregl-ctrl-attrib');
    if (this.folded || !credit?.classList.contains('maplibregl-compact')) return;
    credit.classList.remove('maplibregl-compact-show');
    this.folded = true;
  };

  /** Takes everything off the element again. No call after this one does anything. */
  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.up = false;
    clearTimeout(this.liveTimer);
    this.streets.stop();
    window.removeEventListener('online', this.retry);
    document.fonts?.removeEventListener('loadingdone', this.measureAgain);
    for (const e of this.nodes.values()) e.marker.remove();
    this.nodes.clear();
    this.self.marker.remove();
    this.map.remove();
    this.sheet.remove();
    this.root.classList.remove('fm', 'fm-day', 'fm-in', 'fm-plan', 'fm-nocredit');
    for (const name of ['--fs', '--face', '--k', '--fc', '--credit-x', '--credit-y', '--credit-up', '--credit-w', '--credit-fs']) this.root.style.removeProperty(name);
  }

  // ---------- what the caller changes

  /** All marks, or only the ones that changed. When only people moved, the layout runs at most once a second. */
  set(change: Partial<MapMarks>, covers?: readonly Box[]): void {
    if (this.dead) return;
    const before = this.marks;
    const changed = (Object.keys(change) as (keyof MapMarks)[]).filter(
      (key) => JSON.stringify(change[key]) !== JSON.stringify(before[key]),
    );
    if (covers) this.boxes = covers;
    if (!changed.length && !covers) return;
    this.marks = { ...before, ...change };
    if (this.up && changed.includes('zones')) this.ground.zones(this.marks.zones);
    if (this.up && changed.includes('plan')) this.ground.plan(this.marks.plan);
    const onlyPeople = !covers && changed.every((key) => PEOPLE.has(key));
    const cannotWait = this.somebodyLeft(before);
    // Under a moving finger only that cannot wait. The rest comes when the map rests.
    if (this.gesture) {
      if (cannotWait) this.run(false);
    } else if (onlyPeople && !cannotWait) {
      this.soon();
    } else {
      this.run(true, onlyPeople);
    }
    if (covers) this.camera.covered();
  }

  /** Live positions, for a caller that does not want to send all marks each time. */
  live(people: LiveMarks): void {
    this.set(people);
  }

  /** Who stopped sharing or was blocked goes now, and a new call shows now, even under a moving finger. */
  private somebodyLeft(before: MapMarks): boolean {
    const now = new Set(this.marks.friends.map((p) => p.id));
    const calls = (list: MapMarks['sos']) => list.map((s) => s.id).join();
    return before.friends.some((p) => !now.has(p.id)) || calls(before.sos) !== calls(this.marks.sos) || !this.marks.self !== !before.self;
  }

  private soon(): void {
    if (this.liveTimer) return;
    const go = () => {
      this.liveTimer = 0;
      // After a gesture the map lays out anyway.
      if (this.gesture) return;
      this.liveAt = performance.now();
      this.run(true, true);
    };
    const wait = this.liveAt + LIVE_MS - performance.now();
    if (wait <= 0) go();
    else this.liveTimer = window.setTimeout(go, wait);
  }

  /** Header, dock, buttons and notes in px of the root. */
  covers(boxes: readonly Box[]): void {
    if (this.dead) return;
    this.boxes = boxes;
    // The header and the dock follow a new screen size a moment later: frame the festival once more.
    if (this.drawn && performance.now() - this.resizedAt < 1000) this.camera.resized();
    if (!this.gesture) this.run();
    this.camera.covered();
  }

  setLook(theme: ThemePreference, textScale: number): void {
    if (this.dead) return;
    this.look.theme = theme;
    this.look.textScale = textScale;
    this.dress();
    this.sizes.clear();
    if (this.up) {
      this.ground.restyle();
      this.ground.zones(this.marks.zones);
      this.ground.plan(this.marks.plan);
      if (this.lettersOn) this.ground.edge();
    }
    this.run();
  }

  /** Where the person looks, in degrees from north. Null hides the nose: no compass, or one that needs calibration. */
  heading(degrees: number | null): void {
    const { nose } = this.self;
    nose.style.display = degrees === null ? 'none' : '';
    if (degrees !== null) nose.style.transform = `rotate(${degrees}deg)`;
  }

  /** Low power mode: friends jump to their new place. */
  lowPower(on: boolean): void {
    this.lowPowerOn = on;
  }

  /** Where the map credit stands, from the left and the bottom. Null hides it, while the list covers the map. */
  credit(at: { x: number; y: number } | null): void {
    if (this.dead) return;
    this.root.classList.toggle('fm-nocredit', !at);
    this.creditAt = at;
    // The height of the list is not for the view before it.
    if (!at) return this.camera.letGo();
    this.root.style.setProperty('--credit-x', `${at.x}px`);
    this.root.style.setProperty('--credit-y', `${at.y}px`);
    this.liftCredit(this.size());
  }

  /** The words of the open credit stand over the buttons and notes that share its row, so none of them covers it. */
  private liftCredit({ w, h }: Size): void {
    const at = this.creditAt;
    if (!at) return;
    const { style } = this.root;
    const foot = h - at.y;
    const row = foot - CREDIT_PX;
    let [top, roof, right] = [row, 0, w - at.x];
    // From the lowest up, because a note can stand over a button. What starts at the top is the header.
    for (const { l, t, r, b } of [...this.boxes].sort((one, other) => other.b - one.b)) {
      if (t >= foot || r <= at.x || l >= at.x + CREDIT_WORDS_PX) continue;
      if (t <= 16) roof = Math.max(roof, b);
      else if (b > top - CREDIT_PX) {
        top = Math.min(top, t);
        if (b > row && l > at.x) right = Math.min(right, l - 6);
      }
    }
    // Large text on a small phone leaves no room under the header: then small words stand left of the button.
    const beside = top - 6 - CREDIT_WORDS_HIGH < roof && right - at.x >= 120;
    style.setProperty('--credit-up', `${beside ? CREDIT_PX + 6 : foot - top + 6}px`);
    style.setProperty('--credit-w', `${Math.min(CREDIT_WORDS_PX, (beside ? right : w - at.x) - at.x)}px`);
    style.setProperty('--credit-fs', beside ? '1' : 'var(--fs)');
  }

  /**
   * Moves the camera to `model.frame`, and again when a header or a dock changes its height within a second. Null: the
   * caller moves the map itself now. Before the first picture, the map opens there.
   */
  show(frame: MapFrame): void {
    if (this.started) {
      if (!this.dead) this.camera.aimAt(() => this.camera.show(frame));
    } else if (frame) {
      this.asked = frame;
    }
  }
  goHome(home?: MapHome): void {
    this.asked = null;
    if (!this.dead) this.camera.aimAt(() => this.camera.goHome(home));
  }
  /** Call it when a card opens from the map or the dock, and `back` when it closes. */
  keepView(): void {
    if (!this.dead) this.camera.keep();
  }
  back(): void {
    this.asked = null;
    if (!this.dead) this.camera.back();
  }

  /** Signal is back: ask for missing streets and a missing plan again. */
  retry = (): void => {
    if (!this.up) return;
    this.streets.retry();
    if (this.planFailed) this.ground.plan(this.marks.plan, true);
    this.planFailed = false;
  };

  /** Keyboard focus back to a mark after its card closed. False when it is not on the map. */
  focus(id: string): boolean {
    const e = this.holderOf(id);
    if (!e?.placed?.show) return false;
    e.hit.focus({ preventScroll: true });
    return true;
  }

  /** Where everything stands now, for checks. */
  placed(): ReadonlyMap<string, Placed> {
    return this.last ?? new Map();
  }

  // ---------- drawing

  private size(): Size {
    return { w: this.root.clientWidth, h: this.root.clientHeight };
  }

  private dress(): void {
    const { classList, style } = this.root;
    classList.add('fm');
    classList.toggle('fm-day', this.look.theme === 'daylight');
    style.setProperty('--fs', String(Math.min(this.look.textScale, 1.4)));
    style.setProperty('--face', `${this.o.ground.face ?? 'system-ui'}, -apple-system, Roboto, sans-serif`);
  }

  private readonly measureAgain = (): void => {
    // A web font that comes late changes every width. Without this, names break inside a word.
    this.sizes.clear();
    this.run();
  };

  private holderOf(id: string): Live | undefined {
    return [...this.nodes.values()].find((e) => e.draw.ids.includes(id));
  }

  private nameWidth(at: Coord): number {
    const e = [...this.nodes.values()].find(({ draw }) => draw.lngLat[0] === at.longitude && draw.lngLat[1] === at.latitude);
    return e?.draw.item.names[0]?.w ?? 0;
  }

  /** One picture: collect, write all nodes, measure all names, lay out, show. */
  private run(quiet = !this.gesture, onlyPeople = false): void {
    if (!this.started || this.dead) return;
    const { map, root } = this;
    // Once, before the marks are written: a read after that makes the browser lay the page out in the middle of a pan.
    const size = this.size();
    this.liftCredit(size);
    root.classList.toggle('fm-plan', !!this.marks.plan);
    const { draws, groups } = collectMarks({
      marks: this.marks,
      ...this.look,
      exact: !!this.o.exact,
      quiet,
      size,
      metersPerPx: metersPerPx(map),
      project: (at) => map.project(at),
      groups: this.groups,
    });
    this.groups = groups;
    const focused = this.write(draws);
    this.measure(draws);
    const items = draws.map((d) => d.item);
    const you = this.selfItem();
    const view = { ...size, covers: this.boxes, metersPerPx: metersPerPx(map) };
    this.last = layout(you ? [...items, you] : items, view, this.last, onlyPeople);
    this.kinds = new Map(items.map((i) => [i.id, i.kind]));
    for (const d of draws) this.place(this.nodes.get(d.item.id)!, this.last.get(d.item.id)!);
    if (focused) this.refocus(focused);
    this.drawSelf();
    this.keepRoom(onlyPeople);
  }

  /** Writes first and measures later. Mixing the two costs a reflow for each mark. Returns the id that lost focus. */
  private write(draws: readonly Draw[]): string | null {
    const { map } = this;
    const scale = markScale(metersPerPx(map), this.look.textScale);
    this.root.style.setProperty('--k', String(scale.mark));
    this.root.style.setProperty('--fc', String(scale.text));
    // Where each person stands now, so one who joins or leaves a group moves from there.
    const stood = new Map<string, XY>();
    for (const { draw } of this.nodes.values()) {
      if (this.isPerson(draw)) for (const id of draw.ids) stood.set(bare(id), map.project(draw.lngLat));
    }
    for (const d of draws) {
      const old = this.nodes.get(d.item.id);
      const e = old ?? this.create(d);
      const from = this.isPerson(d) ? stood.get(bare(d.ids[0]!)) : undefined;
      if (from && this.drawn) this.glide(e, from, d.item, old ? 900 : 240);
      e.marker.setLngLat(d.lngLat);
      if (e.sig !== d.sig) this.paint(e, d);
      e.draw = d;
      e.node.classList.toggle('fm-sel', d.selected);
      e.hit.setAttribute('aria-label', d.aria);
      if (!old && d.item.kind === 'meet' && this.drawn) this.plant(e);
    }
    this.beat(draws);
    return this.drop(new Set(draws.map((d) => d.item.id)));
  }

  private isPerson({ item }: Draw): boolean {
    return item.kind === 'face' || item.kind === 'sos';
  }

  private create(d: Draw): Live {
    const { id, kind } = d.item;
    const node = el('div', `fm-i fm-${kind}`);
    const art = el('div', 'fm-art');
    art.setAttribute('aria-hidden', 'true');
    const label = isLabel(kind);
    const hit = el(label ? 'div' : 'button', 'fm-hit');
    if (label) {
      hit.setAttribute('role', 'img');
    } else {
      (hit as HTMLButtonElement).type = 'button';
      // A keyboard or a screen reader opens the mark that it is on. Only a finger gets the nearest one.
      hit.addEventListener('click', (event) => {
        if (event.detail !== 0) return;
        event.stopPropagation();
        this.open(id);
      });
    }
    node.append(art, hit);
    const marker = new this.o.gl.Marker({ element: node, anchor: 'center' }).setLngLat(d.lngLat).addTo(this.map);
    // The button carries the name. MapLibre may name the node around it "Map marker".
    for (const name of ['aria-label', 'role', 'tabindex']) node.removeAttribute(name);
    const e: Live = { marker, node, art, hit, names: [], draw: d, sig: '' };
    this.nodes.set(id, e);
    return e;
  }

  private paint(e: Live, d: Draw): void {
    e.art.replaceChildren();
    d.paint(e.art);
    for (const name of e.names) name.remove();
    e.names = d.forms.map((rows) => {
      const name = el('div', 'fm-name');
      // The button already says it.
      name.setAttribute('aria-hidden', 'true');
      for (const { cls, parts } of rows) {
        const row = el('div', cls);
        row.dir = 'auto';
        for (const [text, look] of parts) row.append(el('span', look, text));
        name.append(row);
      }
      return name;
    });
    e.hit.before(...e.names);
    e.sig = d.sig;
    e.shown = undefined;
  }

  private drop(keep: ReadonlySet<string>): string | null {
    let focused: string | null = null;
    for (const [id, e] of this.nodes) {
      if (keep.has(id)) continue;
      if (e.hit === document.activeElement) focused = e.draw.ids[0]!;
      e.marker.remove();
      this.nodes.delete(id);
    }
    return focused;
  }

  /** The focused mark went into a group, became an SOS or left. Focus stays on the map in each case. */
  private refocus(id: string): void {
    const heir = [...this.nodes.values()].find((e) => this.isPerson(e.draw) && e.draw.ids.some((other) => bare(other) === bare(id)));
    (heir ?? this.holderOf(id))?.hit.focus({ preventScroll: true });
    if (document.activeElement === document.body) this.map.getCanvas().focus({ preventScroll: true });
  }

  private measure(draws: readonly Draw[]): void {
    const plan = !!this.marks.plan;
    const key = (d: Draw, form: number) =>
      JSON.stringify([this.look.textScale, plan, d.selected, d.item.kind, d.forms[form]]);
    // The width from the last run goes first, or a name is measured inside its own old box.
    for (const d of draws) {
      const e = this.nodes.get(d.item.id)!;
      e.names.forEach((name, form) => {
        if (this.sizes.has(key(d, form))) return;
        name.style.width = '';
        e.shown = undefined;
      });
    }
    for (const d of draws) {
      const air = d.item.kind === 'sos' ? 18 : d.selected ? 14 : plan ? 8 : 0;
      d.item.names = this.nodes.get(d.item.id)!.names.map((name, form) => {
        const known = this.sizes.get(key(d, form));
        if (known) return known;
        const size = this.nameSize(name, air);
        if (size.w > 1) this.sizes.set(key(d, form), size);
        return size;
      });
    }
  }

  private nameSize(name: HTMLElement, air: number): Size {
    // A wrapped line keeps its full box, so measure the letters: a name that looks 90 wide must not block 118.
    let ink = 0;
    for (const row of name.children) {
      this.range.selectNodeContents(row);
      ink = Math.max(ink, this.range.getBoundingClientRect().width);
    }
    // One px more: half a px less than the letters need breaks a word.
    return { w: Math.ceil(Math.min(name.getBoundingClientRect().width, ink + air)) + 1, h: Math.ceil(name.offsetHeight) };
  }

  /** Puts a mark and its name where the layout wants them. Writes nothing when nothing changed. */
  private place(e: Live, p: Placed): void {
    const { item, z, k } = e.draw;
    const { x, y } = item;
    const box = p.box ?? { l: x, t: y, r: x, b: y };
    const rect = (b: Box) => [b.l - x, b.t - y, b.r - b.l, b.b - b.t].map(Math.round);
    const name = p.name && rect(p.name);
    const mid = { x: (box.l + box.r) / 2 - x, y: (box.t + box.b) / 2 - y };
    const covered = this.boxes.some((c) => x + mid.x > c.l && x + mid.x < c.r && y + mid.y > c.t && y + mid.y < c.b);
    const shown = JSON.stringify([z, p.show, p.stand, p.form, rect(box), name, covered]);
    const before = e.placed;
    e.placed = p;
    if (shown === e.shown) return;
    e.shown = shown;
    e.node.style.zIndex = String(z);
    e.node.classList.toggle('fm-off', !p.show);
    // A mark under the list or a card is not to be seen, so the keyboard does not stop at it.
    e.hit.tabIndex = p.show && !covered && !isLabel(item.kind) ? 0 : -1;
    this.frame(e.hit, rect(item.kind === 'zone' && p.name ? p.name : box));
    e.art.dataset.stand = p.stand;
    e.art.style.setProperty('--x', `${(mid.x / k).toFixed(1)}px`);
    e.art.style.setProperty('--y', `${(mid.y / k).toFixed(1)}px`);
    const line = e.art.querySelector<HTMLElement>('.fm-line');
    if (line) {
      line.style.width = `${Math.hypot(mid.x, mid.y) / k}px`;
      line.style.transform = `rotate(${Math.atan2(mid.y, mid.x)}rad)`;
    }
    if (before && before.stand !== p.stand) this.fade(e.art, 0.2);
    e.names.forEach((node, form) => {
      node.classList.toggle('fm-on', form === p.form);
      if (form !== p.form || !name) return;
      this.frame(node, name, false);
      node.dataset.side = p.side ?? '';
      if (before?.name && before.form === form && before.side !== p.side) this.fade(node, 0);
    });
  }

  private frame(node: HTMLElement, [left, top, width, height]: number[], tall = true): void {
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    node.style.width = `${width}px`;
    if (tall) node.style.height = `${height}px`;
  }

  private keepRoom(live = false): void {
    if (this.up && this.lettersOn && this.last) this.ground.keepRoom(this.last, this.kinds, live);
  }

  // ---------- motion

  /** In a camera move the ground already carries the eye; a fade on top of it reads as a flicker. */
  private fade(node: HTMLElement, from: number): void {
    if (this.calm.matches || !this.drawn || this.map.isMoving()) return;
    node.animate([{ opacity: from }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }

  /**
   * The marker is at its new point at once. The way there is an animation of `translate`, which MapLibre does not use:
   * a pan in the middle of it stays exact, and the page does no work for each frame.
   */
  private glide(e: Pick<Live, 'node' | 'glide'>, from: XY, to: XY, ms: number): void {
    if (this.calm.matches || this.lowPowerOn || this.gesture) return;
    let dx = from.x - to.x;
    let dy = from.y - to.y;
    if (e.glide) {
      // Start where the mark is drawn, not where its last glide was going.
      const [x = 0, y = 0] = getComputedStyle(e.node).translate.split(' ').map((px) => parseFloat(px) || 0);
      dx += x;
      dy += y;
    }
    const far = Math.hypot(dx, dy);
    if (far < 1 || far > 260) return;
    e.glide?.cancel();
    const glide = e.node.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], { duration: ms, easing: EASE });
    glide.onfinish = () => {
      if (e.glide === glide) e.glide = undefined;
    };
    e.glide = glide;
  }

  private plant(e: Live): void {
    if (this.calm.matches) return;
    const steps = [
      { transform: 'rotate(-38deg) scaleY(.2)', opacity: 0 },
      { transform: 'rotate(5deg) scaleY(1.04)', opacity: 1, offset: 0.65 },
      { transform: 'none' },
    ];
    e.art.firstElementChild?.animate(steps, { duration: 480, easing: EASE });
  }

  /** Three beats for each new call, then still. A zoom, a tap or a move never starts them again. */
  private beat(draws: readonly Draw[]): void {
    const calls = new Set(this.marks.sos.map((s) => s.id));
    for (const id of this.beaten) if (!calls.has(id)) this.beaten.delete(id);
    for (const { item, ids } of draws) {
      if (item.kind !== 'sos' || ids.every((id) => this.beaten.has(bare(id)))) continue;
      for (const id of ids) this.beaten.add(bare(id));
      if (this.calm.matches) continue;
      const steps = [{ opacity: 0.9, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.9)' }];
      this.nodes.get(item.id)?.art.querySelector('.fm-beat')?.animate(steps, { duration: 1200, iterations: 3, easing: EASE });
    }
  }

  // ---------- you: a dot, a ring as wide as the doubt, and a nose for the heading

  private createSelf(): FestivalMapPage['self'] {
    const node = el('div', 'fm-i fm-self');
    node.setAttribute('role', 'img');
    const you = el('div', 'fm-you');
    const doubt = el('i', 'fm-doubt');
    const nose = el('i', 'fm-nose');
    nose.style.display = 'none';
    nose.append(drawing(22, 13, '0 0 22 13', [{ d: 'M11 1L20 11.5C17 9.5 14 8.6 11 8.6S5 9.5 2 11.5Z' }]));
    you.append(doubt, nose, el('i', 'fm-dot'));
    node.append(you);
    return { marker: new this.o.gl.Marker({ element: node, anchor: 'center' }), node, doubt, nose, at: null };
  }

  private selfItem(): Item | null {
    const { self } = this.marks;
    if (!self) return null;
    const { x, y } = this.map.project([self.longitude, self.latitude]);
    return { id: 'you', kind: 'you', x, y, rank: 1, stands: exactStand(20, 20), names: [] };
  }

  private drawSelf(): void {
    const { self, map } = this;
    const fix = this.marks.self;
    if (!fix) {
      if (self.at) self.marker.remove();
      self.at = null;
      return;
    }
    const from = self.at && map.project(self.at);
    const at: LngLatPair = [fix.longitude, fix.latitude];
    self.marker.setLngLat(at);
    if (!from) self.marker.addTo(map);
    self.at = at;
    self.node.style.zIndex = '7';
    self.node.setAttribute('aria-label', MARK_COPY.selfName(fix.accuracy > 0 ? formatDistance(fix.accuracy) : null));
    const wide = (2 * fix.accuracy) / metersPerPx(map);
    self.doubt.style.display = wide < 34 ? 'none' : '';
    self.doubt.style.width = self.doubt.style.height = `${Math.min(wide, 900)}px`;
    if (from) this.glide(self, from, map.project(at), 900);
  }

  // ---------- one tap rule

  private at({ x, y }: XY): string | null {
    const id = this.last && pick(x, y, this.last, this.kinds);
    return id && !isLabel(this.kinds.get(id)) ? id : null;
  }

  private press(id: string | null): void {
    for (const [other, e] of this.nodes) e.node.classList.toggle('fm-press', other === id);
  }

  private tapped({ point, lngLat, originalEvent }: GlEvent): void {
    // Enter on a caller's own marker also reaches the map. It has no finger.
    if (!point || (originalEvent as MouseEvent | undefined)?.detail === 0) return;
    if (lngLat && this.o.onTap?.({ latitude: lngLat.lat, longitude: lngLat.lng })) return;
    const id = this.at(point);
    if (id) this.open(id);
    else this.o.onEmpty();
  }

  private open(id: string): void {
    const e = this.nodes.get(id);
    if (!e) return;
    const { ids, item } = e.draw;
    const people = item.kind === 'face';
    if (ids.length > 1 && item.kind !== 'sos') {
      const members = new Set(ids);
      const points = [
        ...this.marks.friends.filter((f) => members.has(`peer:${f.id}`)),
        ...this.marks.places.filter((p) => members.has(`place:${p.id}`)),
      ].map(({ latitude, longitude }) => ({ latitude, longitude }));
      const at = points.map((p) => this.map.project([p.longitude, p.latitude]));
      const spread = Math.max(...at.flatMap((a) => at.map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
      // Zoom in only when that parts them. People at one stage never part: their card lists them.
      const parts = spread * 2 ** (CLOSEST_ZOOM - this.map.getZoom()) > PARTS_AT * (people ? ids.length : 1);
      if (parts && this.map.getZoom() < CLOSEST_ZOOM - 0.1) {
        this.camera.show({ points, maxZoom: CLOSEST_ZOOM });
        return;
      }
    }
    this.o.onPick(people || item.kind === 'sos' ? ids : ids.slice(0, 1), item.kind);
  }
}

/** Puts the festival map into an empty element. Call `destroy` before the element goes. */
export const mountMap = (options: MapPageOptions): FestivalMapPage => new FestivalMapPage(options);
