// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapFind.ts — the small rules behind the map's dock: tiles, the one line and the opening view.
 * Pure: no clock, no store, no React. `mapDock.ts` feeds it. Import it by its own path; it is not in the barrel.
 */

import { LINE_COPY, TILE_LABEL, TILE_VALUE, isolate, type TileKey } from '../constants/mapCopy';
import type { Coord } from './geo';
import { formatCountdown } from './liveLocation';

export interface Tile {
  key: TileKey;
  label: string;
  value: string;
  /** First aid that nobody mapped: the tile stays and says whom to ask. */
  missing?: boolean;
}

/** The tiles between Crew and List, most needed first. */
export const PLACE_TILES = ['water', 'toilet', 'medical', 'exit', 'food', 'charging', 'info', 'atm'] as const;
export type PlaceTileKey = (typeof PLACE_TILES)[number];

/**
 * Whole minutes on foot, honest about the fix: null with no fresh fix, "~" when the fix is wide. Walk times are
 * straight lines, so the words never promise more than "min walk".
 */
export function walkValue(minutes: number | null, accuracyM: number | null, fresh: boolean): string | null {
  if (minutes === null || !fresh) return null;
  return accuracyM !== null && accuracyM > 50 ? `~${minutes} min` : `${minutes} min`;
}

export interface TileInput {
  /** Mapped places per tile. For `exit` pass exits only, and entrances only when no exit is mapped. */
  counts: Partial<Record<PlaceTileKey, number>>;
  /** Walk value of the closest one, or null. */
  nearest: Partial<Record<PlaceTileKey, string | null>>;
  crew: 'guest' | 'none' | { live: number; sharing: boolean };
  /** Festival over: the tiles stay only while somebody is live. */
  over: boolean;
  /** Tiles the dock can hold in one block: 4 compact, 5 normal, 6 in two rows of three. */
  room: number;
  /** Stages with or without a spot. */
  stages: number;
}

function crewValue(crew: TileInput['crew']): string {
  if (crew === 'guest') return TILE_VALUE.guest;
  if (crew === 'none') return TILE_VALUE.noCrew;
  return crew.sharing ? TILE_VALUE.sharing : TILE_VALUE.live(crew.live);
}

export function dockTiles(i: TileInput): Tile[] {
  const crew: Tile = { key: 'crew', label: TILE_LABEL.crew, value: crewValue(i.crew) };
  const stages = (value: string): Tile => ({ key: 'list', label: TILE_VALUE.stages, value });
  if (i.over) {
    const live = typeof i.crew === 'object' && i.crew.live > 0;
    return live ? [crew, stages(TILE_VALUE.stageCount(i.stages))] : [];
  }
  const count = (key: PlaceTileKey) => i.counts[key] ?? 0;
  // Nothing mapped yet: two wide tiles. First aid still answers, inside the list.
  if (!PLACE_TILES.some((key) => count(key) > 0)) return [crew, stages(TILE_VALUE.named(i.stages))];
  const places = PLACE_TILES.filter((key) => key === 'medical' || count(key) > 0).map((key): Tile => {
    const label = TILE_LABEL[key];
    if (count(key) === 0) return { key, label, value: TILE_VALUE.askStaff, missing: true };
    return { key, label, value: i.nearest[key] ?? TILE_VALUE.spots(count(key)) };
  });
  if (i.room < 6) return [crew, ...places.slice(0, i.room - 1)];
  return [crew, ...places.slice(0, 4), { key: 'list', label: TILE_LABEL.list, value: TILE_VALUE.all }];
}

export interface Line {
  kind: 'sos' | 'placing' | 'location' | 'meeting' | 'far' | 'next' | 'over' | 'save' | 'no-spots' | 'now';
  /** Small words over the title. `lead` follows them in bold. */
  cap: string;
  lead?: string;
  title: string;
  sub: string;
  urgent?: boolean;
}

export interface LineInput {
  /** Open SOS calls of the crew. Nothing stands above this. `placed` is false when no position came with it. */
  sos?: { title: string; near: string; walk: string | null; placed: boolean } | null;
  placing?: boolean;
  /** Only after the person asked for their position. */
  location?: 'denied' | 'unavailable' | 'rough' | null;
  /** `place` stands in for the walk when there is none: the words of a spot that is not on the map. */
  meeting?: { label: string; inMin: number; walk: string | null; place?: string | null } | null;
  /** Distance words, only on a festival day or after a tap on Locate. */
  far?: string | null;
  /** `walkMin` is null with no position, and when the person already stands at the stage. */
  next?: { artist: string; stage: string; inMin: number; clock: string; walkMin: number | null; walk: string | null } | null;
  overName?: string | null;
  /** Size of the map that is not saved yet, or null when it is saved or cannot be. */
  save?: { mb: number | null } | null;
  /** True when no stage has a spot. */
  noSpots?: boolean;
  /** The festival's dates, over the last two lines while nobody plays. */
  dates?: string | null;
  /** Stages with a spot. */
  stages: number;
  playing?: boolean;
  located?: boolean;
}

/** A meeting leads from this many minutes before. */
const MEETING_LEADS_MIN = 60;
const minutes = (n: number) => formatCountdown(n * 60_000);

function meetingLine(m: NonNullable<LineInput['meeting']>): Line {
  const lead =
    m.inMin > 0 ? LINE_COPY.meetIn(minutes(m.inMin)) : m.inMin === 0 ? LINE_COPY.meetNow : LINE_COPY.metAgo(-m.inMin);
  const sub = m.walk ? `${m.walk} walk` : (m.place ?? LINE_COPY.meetTap);
  return { kind: 'meeting', cap: '', lead, title: m.label, sub, urgent: m.inMin <= 15 };
}

function nextLine(n: NonNullable<LineInput['next']>): Line {
  const line = { kind: 'next' as const, title: n.artist, sub: `${isolate(n.stage)}, ${n.walk ? `${n.walk} walk` : n.clock}` };
  const slack = n.walkMin === null ? null : n.inMin - n.walkMin;
  if (slack !== null && slack <= 0) return { ...line, cap: '', lead: LINE_COPY.leaveNow, urgent: true };
  if (slack !== null && slack <= 10) return { ...line, cap: LINE_COPY.next, lead: LINE_COPY.leaveIn(slack), urgent: true };
  return { ...line, cap: LINE_COPY.next, lead: n.inMin > 0 ? LINE_COPY.startsIn(minutes(n.inMin)) : LINE_COPY.startsNow };
}

function sosLine(s: NonNullable<LineInput['sos']>): Line {
  const where = [s.near, s.walk && `${s.walk} walk`].filter(Boolean).join(', ');
  const sub = s.placed ? where || LINE_COPY.sosTap : LINE_COPY.sosNoPlace;
  return { kind: 'sos', cap: '', lead: LINE_COPY.sos, title: s.title, sub, urgent: true };
}

/** The one line under the tiles: the first thing that is true. */
export function dockLine(i: LineInput): Line {
  if (i.sos) return sosLine(i.sos);
  if (i.placing) return { kind: 'placing', cap: LINE_COPY.placing, title: LINE_COPY.placingHow, sub: '' };
  if (i.location === 'denied') {
    return { kind: 'location', cap: LINE_COPY.denied, title: LINE_COPY.openSettings, sub: LINE_COPY.deniedWhy };
  }
  if (i.location === 'rough') return { kind: 'location', cap: LINE_COPY.rough, title: LINE_COPY.tryAgain, sub: LINE_COPY.roughHow };
  if (i.location) return { kind: 'location', cap: LINE_COPY.noFix, title: LINE_COPY.tryAgain, sub: LINE_COPY.noFixHow };
  if (i.meeting && i.meeting.inMin <= MEETING_LEADS_MIN) return meetingLine(i.meeting);
  // Sixty miles away, the way there matters more than the next set.
  if (i.far) return { kind: 'far', cap: LINE_COPY.far(i.far), title: LINE_COPY.directions, sub: LINE_COPY.directionsHow };
  if (i.next) return nextLine(i.next);
  if (i.overName) return { kind: 'over', cap: LINE_COPY.over(i.overName), title: LINE_COPY.wrap, sub: LINE_COPY.wrapWhat };
  if (i.save) return { kind: 'save', cap: LINE_COPY.save, title: LINE_COPY.saveTitle, sub: LINE_COPY.saveSize(i.save.mb) };
  if (i.noSpots) return { kind: 'no-spots', cap: i.dates ?? '', title: LINE_COPY.noSpots, sub: LINE_COPY.noSpotsWhen };
  const title = TILE_VALUE.stageCount(i.stages);
  // "On now" is a promise, so it needs somebody who plays.
  if (!i.playing) return { kind: 'now', cap: i.dates ?? '', title, sub: LINE_COPY.quietHow };
  return { kind: 'now', cap: LINE_COPY.now, title, sub: i.located ? LINE_COPY.nowHow : LINE_COPY.nowHowNoFix };
}

export type Bounds = [[west: number, south: number], [east: number, north: number]];

/**
 * The view the map opens on: the stages, first aid and meeting spots, with air round them, never wider than the
 * organizer's own rectangle. An organizer's rectangle often holds car parks, and then every stage is small.
 */
export function homeBounds(festival: Bounds | null, pins: readonly Coord[]): Bounds | null {
  if (pins.length < 2) return festival;
  const lngs = pins.map((p) => p.longitude);
  const lats = pins.map((p) => p.latitude);
  const [w, e, s, n] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
  // At least about 250 m across, so two tents side by side do not fill the screen.
  const minLat = 250 / 111_320;
  const minLng = minLat / Math.cos((s * Math.PI) / 180);
  const dx = Math.max((e - w) * 0.06, (minLng - (e - w)) / 2);
  const dy = Math.max((n - s) * 0.06, (minLat - (n - s)) / 2);
  const open: Bounds = [[w - dx, s - dy], [e + dx, n + dy]];
  if (!festival) return open;
  const [[fw, fs], [fe, fn]] = festival;
  // Pins outside the rectangle: the rectangle is out of date, so show the pins.
  if (w < fw || e > fe || s < fs || n > fn) return open;
  const cut: Bounds = [
    [Math.max(open[0][0], fw), Math.max(open[0][1], fs)],
    [Math.min(open[1][0], fe), Math.min(open[1][1], fn)],
  ];
  return cut[0][0] < cut[1][0] && cut[0][1] < cut[1][1] ? cut : open;
}
