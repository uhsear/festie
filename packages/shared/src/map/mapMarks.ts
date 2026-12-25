// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapMarks.ts — what stands on the festival map for one camera: each mark with its stands, its words, its name for a
 * screen reader, and how to draw it. `mapLayout.ts` then decides where it stands.
 *
 * SECURITY: every name is typed by a stranger. All words go through `textContent`; nothing here builds HTML strings.
 */

import { FESTIE_ICONS } from '../brand/icons';
import { MARK_COPY, PLACE_WORDS, isolate } from '../constants/mapCopy';
import type { ThemePreference } from '../stores/uiStore';
import { AMENITY_ICON_STROKE, amenityIconPath } from '../utils/amenityIcons';
import { avatarInk, getAvatarColor, getInitials } from '../utils/colors';
import type { MapMarks, SosMark } from '../utils/mapDock';
import type { Coord } from '../utils/geo';
import {
  FACE_JOIN,
  NEAR_M_PER_PX,
  PLACE_JOIN,
  SOS_JOIN,
  SOS_SPLIT,
  exactStand,
  faceSplit,
  faceStands,
  flagStands,
  groupUp,
  markScale,
  nearStands,
  plateStands,
  type Box,
  type Item,
  type Kind,
  type Size,
  type Stand,
} from '../utils/mapLayout';
import { shadeForDaylight } from '../utils/mapPins';
import type { LngLatPair, XY } from './mapGl';

/** One row of a name: parts with their own class, such as a green "Now" before the artist. */
export interface LabelRow {
  cls: string;
  parts: [text: string, cls?: string][];
}

export interface Draw {
  /** `names` is empty until the page has measured them. */
  item: Item;
  lngLat: LngLatPair;
  z: number;
  /** The same string means the same picture: nothing is drawn again. */
  sig: string;
  /** Each form of the name, shortest first. */
  forms: LabelRow[][];
  aria: string;
  /** Size factor of the mark in this view. */
  k: number;
  /** What a tap on it means: more than one for a group. */
  ids: string[];
  selected: boolean;
  paint(art: HTMLElement): void;
}

export interface Scene {
  marks: MapMarks;
  theme: ThemePreference;
  textScale: number;
  /** Editor and preview: every place shows, on its exact point, and nothing joins. */
  exact: boolean;
  /** False while a finger moves the map: the quiet places wait. */
  quiet: boolean;
  size: Size;
  metersPerPx: number;
  project(at: LngLatPair): XY;
  /** The group of each friend and of each SOS (`sos:` and the id) in the last picture. */
  groups: ReadonlyMap<string, string> | null;
}

// ---------- drawing helpers

export function el(tag: string, cls = '', text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SVG = 'http://www.w3.org/2000/svg';
export function drawing(width: number, height: number, viewBox: string, paths: Record<string, string>[]): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  const size = { width: String(width), height: String(height), viewBox, 'aria-hidden': 'true' };
  for (const [name, value] of Object.entries(size)) svg.setAttribute(name, value);
  for (const attributes of paths) {
    const path = document.createElementNS(SVG, 'path');
    for (const [name, value] of Object.entries(attributes)) path.setAttribute(name, value);
    svg.append(path);
  }
  return svg;
}

const [POLE = '', CLOTH = ''] = FESTIE_ICONS.meet.line;
// An open stage: a truss in the stage's colour over a dark hall and a deck. While somebody plays, a performer stands in the light.
const TRUSS_OUTLINE = 'M2.5 26V8.5Q2.5 2.5 8.5 2.5H31.5Q37.5 2.5 37.5 8.5V26';
const HALL = 'M7 7h26v19H7z';
const LIGHT = 'M17.5 7h5L31 21.5H9z';
const PERFORMER =
  'M20 10a2.7 2.7 0 1 1 0 5.4a2.7 2.7 0 1 1 0-5.4zM14.8 21.5c0-3.6 2.2-5.3 5.2-5.3s5.2 1.7 5.2 5.3z';
const DECK = 'M7 21.5h26V26H7z';
/** For a stage whose organizer chose no colour. */
const NO_COLOR = '#8a8aa0';

const paintStage = (color: string, playing: boolean) => (art: HTMLElement) => {
  const act: Record<string, string>[] = [
    { d: LIGHT, class: 'fm-light', fill: color },
    { d: PERFORMER, class: 'fm-act' },
  ];
  art.append(
    drawing(40, 28, '0 0 40 28', [
      { d: `${TRUSS_OUTLINE}Z`, class: 'fm-halo' },
      { d: HALL, class: 'fm-hall' },
      ...(playing ? act : []),
      { d: DECK, class: 'fm-deck' },
      { d: `${TRUSS_OUTLINE}H33V9.5Q33 7 30.5 7H9.5Q7 7 7 9.5V26Z`, class: 'fm-truss', fill: color },
    ]),
  );
};

const paintFlag = (art: HTMLElement) => {
  art.append(
    drawing(34, 34, '0 0 24 24', [
      { d: POLE, class: 'fm-halo fm-pole' },
      { d: CLOTH, class: 'fm-halo fm-cloth' },
      { d: POLE, class: 'fm-pole' },
      { d: CLOTH, class: 'fm-cloth' },
    ]),
  );
};

/** What ties a mark that stands beside its point to that point. */
const paintTie = (art: HTMLElement) => art.append(el('i', 'fm-tip'), el('i', 'fm-line'), el('i', 'fm-foot'));

const paintSos = (count: number) => (art: HTMLElement) => {
  art.append(el('i', 'fm-beat'));
  paintTie(art);
  const disc = el('span', 'fm-disc', 'SOS');
  if (count > 1) disc.append(el('b', '', String(count)));
  art.append(disc);
};

const paintFaces = (friends: readonly { name: string; age: string | null }[]) => (art: HTMLElement) => {
  paintTie(art);
  const row = el('span', 'fm-faces');
  const many = friends.length > 3;
  for (const { name, age } of friends.slice(0, many ? 2 : 3)) {
    const face = el('span', age ? 'fm-old' : '', getInitials(name));
    if (!age) Object.assign(face.style, avatarInk(getAvatarColor(name)));
    row.append(face);
  }
  if (many) row.append(el('span', 'fm-more', `+${friends.length - 2}`));
  art.append(row);
};

const paintPlate = (type: string, look: string, icon: number, count: number) => (art: HTMLElement) => {
  art.append(el('i', 'fm-line'), el('i', 'fm-foot'));
  const plate = el('span', `fm-plate ${look}`);
  const path = {
    d: amenityIconPath(type),
    fill: look === 'fm-cross' ? 'currentColor' : 'none',
    stroke: 'currentColor',
    'stroke-width': String(AMENITY_ICON_STROKE),
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  };
  plate.append(drawing(icon, icon, '0 0 24 24', [path]));
  if (count > 1) plate.append(el('b', '', String(count)));
  art.append(plate);
};

// ---------- the list

const lngLat = ({ longitude, latitude }: Coord): LngLatPair => [longitude, latitude];
const row = (cls: string, ...parts: LabelRow['parts']): LabelRow => ({ cls, parts });
/** A stable order, so the same friend leads a group in each picture. Two people may have the same name. */
const byName = (a: { id: string; name: string }, b: { id: string; name: string }) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1;
/** An open mark is larger, and it stays on its point. */
const grown = ({ id, box: b }: Stand): Stand => ({ id, cost: 0, box: { l: b.l * 1.2, t: b.t * 1.2, r: b.r * 1.2, b: b.b * 1.2 } });

interface Spec {
  kind: Kind;
  id: string;
  at: Coord;
  z: number;
  rank: number;
  stands: Stand[];
  forms: LabelRow[][];
  aria: string;
  paint?(art: HTMLElement): void;
  /** What else the picture depends on. */
  look?: unknown;
  ids?: string[];
  sides?: Item['sides'];
  room?: Box;
  must?: boolean;
}

/** One picture in the making. */
class Collector {
  readonly draws: Draw[] = [];
  readonly groups = new Map<string, string>();
  readonly scale: { mark: number; text: number };
  readonly near: boolean;

  constructor(readonly scene: Scene) {
    this.scale = markScale(scene.metersPerPx, scene.textScale);
    this.near = scene.metersPerPx <= NEAR_M_PER_PX;
  }

  private add(spec: Spec): void {
    const { kind, id, at, rank, forms, room, sides, ids = [id] } = spec;
    const { scene, scale } = this;
    const { x, y } = scene.project(lngLat(at));
    const selected = !!scene.marks.selected && ids.includes(scene.marks.selected) && (ids.length === 1 || kind === 'sos');
    const beside = kind === 'face' || kind === 'sos';
    const first = spec.stands.slice(0, 1);
    const stands = beside ? spec.stands : selected ? first.map(grown) : scene.exact ? first : spec.stands;
    const must = spec.must || selected;
    this.draws.push({
      item: {
        id,
        kind,
        x,
        y,
        rank: selected ? 1 : rank,
        stands,
        names: [],
        ...(sides ? { sides } : {}),
        ...(room ? { room } : {}),
        ...(must ? { must } : {}),
      },
      lngLat: lngLat(at),
      z: selected ? 8 : spec.z,
      sig: JSON.stringify([kind, forms, spec.look, scale, scene.textScale, selected]),
      forms,
      aria: spec.aria,
      k: scale.mark,
      ids,
      selected,
      paint: spec.paint ?? (() => {}),
    });
  }

  private point = <T extends Coord>(p: T): T & XY => ({ ...p, ...this.scene.project(lngLat(p)) });
  /** The member that a group stands on. */
  private lead = <T extends XY>(g: XY & { members: T[] }): T =>
    g.members.find((m) => m.x === g.x && m.y === g.y) ?? g.members[0]!;

  /**
   * People who call from the same spot share one disc. Its plate names the open call first and then the newest one, as
   * the dock does, because it has room for two names.
   */
  sos(): void {
    const { marks, groups } = this.scene;
    const calls = marks.sos.map((s: SosMark, order) => ({ ...this.point(s), id: `sos:${s.id}`, order })).sort(byName);
    for (const g of groupUp(calls, SOS_JOIN, SOS_SPLIT, groups)) {
      const first = g.members[0]!.id;
      for (const m of g.members) this.groups.set(m.id, first);
      const isOpen = (m: { id: string }) => Number(m.id === marks.selected);
      const plate = [...g.members].sort((a, b) => isOpen(b) - isOpen(a) || a.order - b.order).map((m) => m.name);
      const names = g.members.map((m) => m.name);
      this.add({
        kind: 'sos',
        id: first,
        at: this.lead(g),
        z: 9,
        rank: 0,
        stands: nearStands(23, 23),
        forms: [[row('fm-n fm-solid', [MARK_COPY.sosPlate(plate.map(isolate))])]],
        aria: MARK_COPY.sosName(names),
        paint: paintSos(names.length),
        look: names,
        ids: g.members.map((m) => m.id),
        must: true,
      });
    }
  }

  meets(): void {
    for (const m of this.scene.marks.meets) {
      const name = row('fm-n', [m.label]);
      this.add({
        kind: 'meet',
        id: `meet:${m.id}`,
        at: m,
        z: 5,
        rank: 3,
        stands: flagStands(this.scale.mark),
        forms: m.time ? [[name], [name, row('fm-a', [`${MARK_COPY.meet} `, 'fm-when'], [m.time])]] : [[name]],
        aria: MARK_COPY.meetName(m.label, m.time),
        paint: paintFlag,
        sides: ['right', 'below', 'left', 'above'],
      });
    }
  }

  stages(): void {
    const { marks, theme } = this.scene;
    for (const s of marks.stages) {
      const name = row('fm-n', [s.label]);
      const act = s.now
        ? row('fm-a', [`${MARK_COPY.now} `, 'fm-now'], [s.now.artist])
        : s.next && row('fm-a', [`${s.next.at} `, 'fm-next'], [s.next.artist]);
      const stored = s.color ?? NO_COLOR;
      const color = theme === 'daylight' ? shadeForDaylight(stored) : stored;
      this.add({
        kind: 'stage',
        id: `stage:${s.id}`,
        at: s,
        z: 2,
        rank: 4,
        stands: exactStand(40 * this.scale.mark, 28 * this.scale.mark),
        forms: act ? [[name], [name, act]] : [[name]],
        aria: MARK_COPY.stageName(s),
        paint: paintStage(color, !!s.now),
        look: color,
      });
    }
  }

  friends(): void {
    const { marks, exact } = this.scene;
    const calling = new Set(marks.sos.map((s) => s.id));
    const k = this.scale.text * this.scale.mark;
    const people = marks.friends
      .filter((p) => !calling.has(p.id))
      .map((p) => ({ ...this.point(p), alone: exact || marks.selected === `peer:${p.id}` }))
      .sort((a, b) => Number(b.alone) - Number(a.alone) || byName(a, b));
    const split = faceSplit(this.scene.metersPerPx) * k;
    for (const g of groupUp(people, FACE_JOIN * k, split, this.scene.groups)) {
      const first = g.members[0]!;
      const count = g.members.length;
      for (const m of g.members) this.groups.set(m.id, first.id);
      const age: LabelRow['parts'] = first.age ? [[' '], [first.age, 'fm-age']] : [];
      this.add({
        kind: 'face',
        id: count === 1 ? `peer:${first.id}` : `crew:${first.id}`,
        at: this.lead(g),
        z: 4,
        rank: 6,
        stands: faceStands(count, this.scale),
        forms: count === 1 ? [[row('fm-n fm-small', [first.first], ...age)]] : [],
        aria: count === 1 ? MARK_COPY.friendName(first.name, first.age) : MARK_COPY.groupName(g.members.map((m) => m.name)),
        paint: paintFaces(g.members),
        look: g.members.map((m) => [m.id, m.name, !!m.age]),
        ids: g.members.map((m) => `peer:${m.id}`),
        sides: ['right', 'left', 'above', 'below'],
      });
    }
  }

  /** First aid always, the chosen kind in full, and all others as quiet plates when the view is near. */
  places(): void {
    const { marks, exact, quiet } = this.scene;
    const isOpen = (id: string) => marks.selected === `place:${id}`;
    const all = exact || (quiet && this.near && !marks.chosen);
    const shown = marks.places
      .filter((p) => all || p.type === 'medical' || p.type === marks.chosen || isOpen(p.id))
      .map((p) => ({ ...this.point(p), key: p.type, alone: exact || isOpen(p.id) }));
    const { mark, text } = this.scale;
    for (const g of groupUp(shown, PLACE_JOIN * text, PLACE_JOIN * text, null)) {
      const p = this.lead(g);
      const count = g.members.length;
      const aid = p.type === 'medical';
      const dim = !exact && !aid && p.type !== marks.chosen && !isOpen(p.id);
      const half = dim ? 11 : 12 * text * mark;
      const extra = count > 1 ? 10 * text * mark : 0;
      const stands = plateStands(half, extra);
      const own = this.near && count === 1 && p.label !== p.typeName;
      const name = isOpen(p.id) || own ? p.label : aid && this.near ? p.typeName : null;
      this.add({
        kind: aid ? 'aid' : dim ? 'quiet' : 'place',
        id: `place:${g.members[0]!.id}`,
        at: p,
        z: dim ? 1 : 3,
        rank: 8,
        stands: dim ? stands.slice(0, 1) : stands,
        forms: name ? [[row('fm-n fm-small', [name])]] : [],
        aria: count > 1 ? MARK_COPY.placesName(count, PLACE_WORDS[p.type].many) : MARK_COPY.placeName(p.typeName, p.label),
        paint: paintPlate(p.type, aid ? 'fm-cross' : dim ? 'fm-dim' : '', dim ? 14 : 15 * text, count),
        look: [p.type, count, dim],
        ids: g.members.map((m) => `place:${m.id}`),
      });
    }
  }

  /** Zones have a name only. It stays inside the part of the zone that is on the screen. */
  zones(): void {
    const { marks, size, project } = this.scene;
    for (const z of marks.zones) {
      const ring = z.rings[0] ?? [];
      const at = ring.map(project);
      const [xs, ys] = [at.map((p) => p.x), at.map((p) => p.y)];
      const room: Box = {
        l: Math.max(Math.min(...xs), 0),
        t: Math.max(Math.min(...ys), 0),
        r: Math.min(Math.max(...xs), size.w),
        b: Math.min(Math.max(...ys), size.h),
      };
      if (!z.label || room.l >= room.r || room.t >= room.b) continue;
      const [lngs, lats] = [ring.map((c) => c[0]), ring.map((c) => c[1])];
      const middle = (list: number[]) => (Math.min(...list) + Math.max(...list)) / 2;
      this.add({
        kind: 'zone',
        id: `zone:${z.id}`,
        at: { longitude: middle(lngs), latitude: middle(lats) },
        z: 0,
        rank: z.noGo ? 2 : 9,
        stands: [],
        forms: [[row(z.noGo ? 'fm-z fm-stop' : 'fm-z', [z.label])]],
        aria: z.label,
        room,
        must: z.noGo,
      });
    }
  }

  venue(): void {
    const { venue, stages } = this.scene.marks;
    if (!venue || stages.length) return;
    this.add({
      kind: 'venue',
      id: 'venue',
      at: venue,
      z: 2,
      rank: 4,
      stands: exactStand(44, 44),
      forms: [[row('fm-n', [venue.label]), row('fm-a', [MARK_COPY.aroundHere])]],
      aria: MARK_COPY.venueName(venue.label),
      paint: (art) => art.append(el('span', 'fm-around')),
    });
  }
}

/** Everything that stands on the map now, and who stands with whom: pass `groups` back in the next scene. */
export function collectMarks(scene: Scene): { draws: Draw[]; groups: Map<string, string> } {
  const c = new Collector(scene);
  c.sos();
  c.meets();
  c.stages();
  c.friends();
  c.places();
  c.zones();
  c.venue();
  return { draws: c.draws, groups: c.groups };
}
