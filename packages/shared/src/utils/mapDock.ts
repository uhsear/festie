// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapDock.ts — turns store data into everything the festival map shows: the marks on it, and the dock's tiles, line,
 * card, crew view, list and status. The phone and the web both render this model, so their words cannot differ.
 *
 * Pure: the clock comes in as `nowMs`. Call it again on every data change and at least every 15 seconds, because
 * walk times, countdowns and "last seen" age with the clock. Import it by its own path
 * (`@festie/shared/utils/mapDock`); it is not in the barrel, so the start of the apps never loads it.
 *
 * PRIVACY: a friend shows only while the caller passes their position in `peers`, and never past the end of their
 * share. The model keeps no position of its own. All names are typed by strangers: render them as text.
 */

import { FIND_FRIEND_COPY, LIVE_SHARE_COPY, PRIORITY_LABEL } from '../constants/config';
import {
  CARD_COPY,
  CREW_COPY,
  LINE_COPY,
  LIST_COPY,
  MAP_NOTE,
  MARK_COPY,
  PLACE_WORDS,
  isolate,
} from '../constants/mapCopy';
import { OFFLINE_MAP_COPY } from '../constants/offlineMapCopy';
import type {
  AmenityType,
  CrewMeetingPoint,
  CrewMember,
  Festival,
  FestivalDay,
  FestivalSet,
  PeerLocation,
  Priority,
  SosEntry,
  Stage,
} from '../types/domain';
import { PRIORITY_RANK } from './crewNudges';
import { fmtZonedWeekday, startsInIsRelative } from './dayOf';
import { festivalStatus, resolveFestivalTimeZone } from './festivalTime';
import { nearStageName } from './findFriends';
import { artistDisplayName, festivalVenue, formatClock, formatFestivalDateRange } from './format';
import { ARRIVED_LABEL, bearing, compass8, etaMinutes, formatDistance, haversineMeters, nearestPin, type Coord } from './geo';
import { goneMessage } from '../constants/guideCopy';
import { isRoughSpot } from './guide';
import { inNoGoArea } from './guideTargets';
import { NO_GO_LINE } from './guideWords';
import { LOW_BATTERY_THRESHOLD, formatCountdown, formatShareWindow, isPeerStale } from './liveLocation';
import { liveCaller } from './sosSpot';
import { PLACE_TILES, dockLine, dockTiles, homeBounds, walkValue, type Bounds, type Line, type PlaceTileKey, type Tile } from './mapFind';
import { extractAmenityPins, extractStagePins, FAR_POINT_M, groupStagePins, humanizeAmenityType, pickFestivalCamera, type MapPin } from './mapPins';
import {
  farNoticeDistanceM,
  isFixRecent,
  placeTarget,
  type GeoState,
  type MapPlace,
  type PursueTarget,
} from './mapPlace';
import { extractSiteplan, siteplanImageSource } from './mapSiteplan';
import { extractZones, isHexColor, isNoGo } from './mapZones';
import { nextMeetingOccurrence } from './meetingTime';
import { getSetTimeBounds } from './setStatus';

// ---------- what goes in

/** What the person opened. The owner keeps it and passes it back; `model.view` is the one that really shows. */
export type MapView =
  | { kind: 'rest' }
  | { kind: 'list' }
  /** `ids`: the user ids of a tapped group, else the whole crew. */
  | { kind: 'crew'; ids?: string[] }
  | { kind: 'stage'; id: string }
  /** A tile: the closest place of a kind. */
  | { kind: 'near'; key: PlaceTileKey }
  /** One place that the person tapped. */
  | { kind: 'place'; id: string }
  | { kind: 'friend'; id: string }
  | { kind: 'meet'; id: string }
  | { kind: 'placing' };

export interface MapScreen {
  width: number;
  height: number;
  /** System text scale, 1 is normal. */
  textScale: number;
  /** True when the SOS button stands beside the dock (the phone app), false when it is in the web's tab bar. */
  sosInDock: boolean;
}

export type MapFestival = Pick<
  Festival,
  'name' | 'startDate' | 'endDate' | 'location' | 'latitude' | 'longitude' | 'timeZone' | 'archivedAt' | 'b2bSeparator' | 'mapConfig'
> & { id: string };

export interface MapDockInput {
  nowMs: number;
  festival: MapFestival;
  days: readonly FestivalDay[];
  stages: readonly Stage[];
  sets: readonly FestivalSet[];
  picks: Readonly<Record<string, Priority>>;
  who: 'guest' | 'no-crew' | 'crew';
  selfUserId?: string | null;
  members?: readonly CrewMember[];
  /** `liveLocationStore.peers`, as values. Whoever is not in it is not on the map. */
  peers: readonly PeerLocation[];
  sos: readonly SosEntry[];
  /** `liveLocationStore.lostContact`: friends whose position only got too old. */
  lostContact?: Readonly<Record<string, string>>;
  /** `moderationStore.blockedUserIds`. */
  blockedUserIds?: readonly string[];
  meetingPoints: readonly CrewMeetingPoint[];
  /** `liveLocationStore.shareIntent` of this crew. */
  share: { expiresAt: string; paused: boolean } | null;
  fix: (Coord & { accuracyM: number | null; atMs: number }) | null;
  location: GeoState;
  /** True after the person asked for their position in this visit. Without it no notice about location shows. */
  asked: boolean;
  offline: boolean;
  /** The festival's map can be read without signal. */
  mapSaved: boolean;
  /** Set when the map can be saved and is not. */
  save: { bytes: number | null } | null;
  view: MapView;
  screen: MapScreen;
}

// ---------- what comes out

/** What a tap does. The owner has one switch over `do`. */
export type DockAction =
  | { do: 'view'; view: MapView }
  | { do: 'set'; setId: string }
  | { do: 'guide'; target: PursueTarget }
  | { do: 'directions'; coord: Coord }
  | { do: 'meet-here'; place: MapPlace }
  | { do: 'nudge'; userId: string; name: string }
  | { do: 'locate' | 'open-settings' | 'use-my-spot' | 'share-spot' | 'stop-sharing' | 'sign-in' | 'add-crew' | 'wrap' | 'save-map' | 'call-911' };

/** The picture at the left of a row or a title. */
export type DockMark =
  | { kind: 'stage'; color: string | null }
  | { kind: 'place'; type: AmenityType }
  | { kind: 'face'; id: string; name: string; old: boolean }
  | { kind: 'zone'; color: string; noGo: boolean }
  | { kind: 'sos' | 'meet' | 'live' };

export interface DockRow {
  key: string;
  mark?: DockMark;
  /** "Now", "Next", or the small words over the title. */
  lead?: string;
  title: string;
  detail?: string;
  /** At the right end. */
  value?: string;
  /** Null for a row that only tells. */
  act: DockAction | null;
  /** A button inside the row: "Stop". */
  button?: DockButton;
}
export interface DockButton {
  label: string;
  /** Full name for a screen reader, when the label is short. */
  name?: string;
  /** Null while it cannot do anything yet: "Finding you…". */
  act: DockAction | null;
}
export interface DockCard {
  /** Changes with what the card is about, so focus moves only then. */
  key: string;
  mark?: DockMark;
  title: string;
  /** Bold: "3 min walk". */
  walk?: string;
  sub?: string;
  share?: MapPlace;
  rows: DockRow[];
  /** The last row: one main button, and a small one beside it. */
  main: DockButton | null;
  side: DockButton | null;
}
export interface DockTile extends Tile {
  /** The icon of a place tile. "Way out" shows a gate when no exit is mapped. */
  type?: AmenityType;
  act: DockAction;
}
export interface DockLine extends Line {
  /** The colour of the rail for the next set. Null when the stage has none, absent for other lines. */
  color?: string | null;
  act: DockAction | null;
}
export interface DockSection {
  key: 'sos' | 'stages' | 'friends' | 'meets' | 'zones' | 'places';
  title: string;
  rows: DockRow[];
}

export interface StageMark extends Coord {
  id: string;
  label: string;
  /** Null when the organizer chose none. */
  color: string | null;
  now?: { artist: string; until: string };
  next?: { artist: string; at: string };
}
export interface PlaceMark extends Coord {
  id: string;
  type: AmenityType;
  /** Its own name, or the name of its kind. */
  label: string;
  typeName: string;
}
export interface FriendMark extends Coord {
  id: string;
  name: string;
  /** The word under the face. */
  first: string;
  /** "12 min" when the last fix is old: a white face with a dashed ring. */
  age: string | null;
}
export interface SosMark extends Coord {
  id: string;
  name: string;
  /** Your own call. It has a mark, and it never opens by itself or moves the camera. */
  own?: true;
}
export interface MeetMark extends Coord {
  id: string;
  label: string;
  time?: string;
}
export interface ZoneMark {
  id: string;
  label: string;
  /** As stored. Shade it for Daylight. */
  color: string;
  rings: [number, number][][];
  noGo: boolean;
}
/** Everything the page draws. `friends`, `sos` and `self` change live, the rest with the festival. */
export interface MapMarks {
  stages: StageMark[];
  places: PlaceMark[];
  friends: FriendMark[];
  meets: MeetMark[];
  zones: ZoneMark[];
  sos: SosMark[];
  self: (Coord & { accuracy: number }) | null;
  /** The kind of place whose marks show in full. */
  chosen: AmenityType | null;
  /** The mark id of the open card: `stage:`, `place:`, `peer:`, `sos:` or `meet:` and the id. */
  selected: string | null;
  plan: { url: string; coordinates: [number, number][]; opacity: number } | null;
  /** The festival's address while no stage has a spot. */
  venue: (Coord & { label: string }) | null;
}

/** Where the camera goes for a view: into the free part of the screen, `target` first when not all points fit. */
export type MapFrame = { points: Coord[]; target?: Coord; maxZoom?: number } | 'home' | null;

export interface DockShape {
  form: 'phone' | 'compact' | 'panel';
  /** Width of the panel at the left, else null. */
  panelWidth: number | null;
  /** Tiles in the dock. 6 means two rows of three. */
  room: number;
  /** Text is so large that "Meet here" becomes a row. */
  large: boolean;
}

export interface MapDockModel {
  /** The view that shows. It is `rest` when what was open is gone, so the owner can close it. */
  view: MapView;
  shape: DockShape;
  tiles: DockTile[];
  line: DockLine;
  /** The open card, or null. */
  card: DockCard | null;
  /** The crew view, or null. */
  crew: DockCard | null;
  /** The list. */
  sections: DockSection[];
  status: { kind: 'offline' | 'sharing'; text: string } | null;
  /** "Sharing your spot, 40 min left" for the header. A share runs on without signal, so this stays while `status` says "Offline". */
  sharing: string | null;
  marks: MapMarks;
  frame: MapFrame;
  /** The opening view. `center` is null only when nothing is known about where the festival is. */
  home: { bounds: Bounds | null; center: Coord | null };
}

// ---------- rules with a number

/** Without an update for this long a friend looks old. The store still drops them after its own limit. */
export const FRIEND_OLD_MS = 45_000;
/** A fix wider than this says nothing about what is close, so it counts as no fix. */
const USABLE_FIX_M = 1000;
/** A friend this close to a stage is "here", and a person this close need not leave for it. */
const AT_STAGE_M = 90;
/** Meeting spots farther than this from the festival (a hotel, a car park in town) do not widen the opening view. */
const HOME_REACH_M = 1000;
/** A meeting stays "the" meeting this long after its time, for a crew that arrives late. */
const MEET_GRACE_MS = 30 * 60_000;

/** The form of the dock for a screen: compact for the smallest phones, a panel at the left for wide ones. */
export function dockShape({ width, height, textScale, sosInDock }: MapScreen): DockShape {
  const large = textScale >= 1.3;
  const shape = (form: DockShape['form'], panelWidth: number | null, room: number) => ({ form, panelWidth, large, room: large ? 6 : room });
  if (width > height && height < 480) return shape('panel', 320, 5);
  if (width >= 700) return shape('panel', 360, 5);
  return width < 360 || height < 640 ? shape('compact', null, sosInDock ? 4 : 5) : shape('phone', null, 5);
}

// ---------- facts: the input, cleaned and joined

interface TimedSet {
  id: string;
  stageId: string;
  artist: string;
  start: number;
  end: number;
}
interface StageFact {
  id: string;
  label: string;
  color: string | null;
  coord: Coord | null;
  now: TimedSet | null;
  next: TimedSet | null;
  timed: boolean;
}
interface PlaceFact extends Coord {
  id: string;
  type: AmenityType;
  own: string | null;
}
interface FriendFact extends Coord {
  id: string;
  name: string;
  age: string | null;
  peer: PeerLocation;
}
interface SosFact {
  id: string;
  name: string;
  coord: Coord | null;
  message: string | null;
  age: string | null;
  /** "40 min" when the position is older than the call: a phone sends an SOS at once, with the last place it knows. */
  seen: string | null;
  /** The position is old, or an area and not a spot: no walk time to it, and the distance says "about". */
  about: boolean;
}
interface MeetFact {
  id: string;
  label: string;
  coord: Coord | null;
  where: string | null;
  at: number | null;
}
interface Facts {
  i: MapDockInput;
  zone: string | undefined;
  shape: DockShape;
  over: boolean;
  archived: boolean;
  /** In a crew, and the festival is not over: meeting spots can be made and shared. */
  active: boolean;
  dates: string | null;
  /** The person's position when it is good enough to say what is close, else null. */
  me: Coord | null;
  /** There is a position, but it is good for a whole city: approximate location, or a computer without GPS. */
  rough: boolean;
  farM: number | null;
  center: Coord | null;
  stages: StageFact[];
  /** Stages with a spot, for "by Forest Stage". */
  spots: MapPin[];
  /** The point that several stages share: a placeholder from before the layout is known. */
  placeholder: Coord | null;
  places: PlaceFact[];
  friends: FriendFact[];
  /** Other people's calls, newest first. */
  sos: SosFact[];
  ownSos: SosFact | null;
  meets: MeetFact[];
  zones: ZoneMark[];
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const point = (latitude: unknown, longitude: unknown): Coord | null =>
  finite(latitude) && finite(longitude) ? { latitude, longitude } : null;
const at = ({ latitude, longitude }: Coord): Coord => ({ latitude, longitude });
const msOf = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : NaN);
const joined = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(', ');
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "1 min", "12 min", "2 h": how long ago, never less than a minute. */
function ageWords(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
}

/** "10:30": the clock on a mark, where AM or PM is plain to everybody there. */
const shortClock = (ms: number, zone?: string) => formatClock(ms, zone).replace(/\s?[AP]M$/i, '');
/** "8 PM" and "7:50 PM", as formatTimeCompact() has it for a wall-clock time. */
const compactClock = (ms: number, zone?: string) => formatClock(ms, zone).replace(/:00(?= [AP]M$)/i, '');

let timedMemo: { key: readonly unknown[]; sets: TimedSet[] } | null = null;
/** Sets with a time, by start. Kept for the last festival, because live positions ask again every second. */
function timedSets({ sets, days, festival }: MapDockInput, zone: string | undefined): TimedSet[] {
  const key = [sets, days, zone, festival.b2bSeparator];
  if (timedMemo && key.every((part, n) => part === timedMemo?.key[n])) return timedMemo.sets;
  const timed = sets.flatMap((s): TimedSet[] => {
    const bounds = getSetTimeBounds(s, days, zone);
    if (!bounds) return [];
    const artist = artistDisplayName(s, festival.b2bSeparator);
    return [{ id: s.id, stageId: s.stageId, artist, start: bounds.startMs, end: bounds.endMs }];
  });
  timed.sort((a, b) => a.start - b.start);
  timedMemo = { key, sets: timed };
  return timed;
}

function stageFacts(i: MapDockInput, placed: readonly MapPin[], timed: readonly TimedSet[], over: boolean): StageFact[] {
  const spot = new Map(placed.map((p) => [p.id, at(p)]));
  return i.stages.map((s) => {
    const own = timed.filter((t) => t.stageId === s.id);
    return {
      id: s.id,
      label: s.name?.trim() || 'Stage',
      color: isHexColor(s.color) ? s.color : null,
      coord: spot.get(s.id) ?? null,
      // The one that started last: a late start must not hide behind the set before it.
      now: (!over && own.filter((t) => t.start <= i.nowMs && t.end > i.nowMs).pop()) || null,
      next: (!over && own.find((t) => t.start > i.nowMs)) || null,
      timed: own.length > 0,
    };
  });
}

/** A place's own name, or null when it only repeats its kind ("Water", or "Medical" from the organizer's default). */
function ownName(pin: MapPin, type: AmenityType): string | null {
  const label = pin.label.trim();
  const plain = [PLACE_WORDS[type].type, humanizeAmenityType(type), 'Amenity'].map((w) => w.toLowerCase());
  return !label || plain.includes(label.toLowerCase()) ? null : label;
}

function placeFacts(i: MapDockInput): PlaceFact[] {
  return extractAmenityPins(i.festival.mapConfig).map((pin) => {
    // A kind that this version does not know yet still shows, as an info point under its own name.
    const type = pin.amenityType && Object.prototype.hasOwnProperty.call(PLACE_WORDS, pin.amenityType) ? pin.amenityType : 'info';
    return { ...at(pin), id: pin.id, type, own: ownName(pin, type) };
  });
}

/** Everybody who shares now. A share that has reached its end is over, even when no stop message came. */
function friendFacts(i: MapDockInput): FriendFact[] {
  if (i.who !== 'crew') return [];
  return i.peers.flatMap((peer): FriendFact[] => {
    const coord = point(peer.lat, peer.lng);
    if (!coord || peer.userId === i.selfUserId || msOf(peer.expiresAt) <= i.nowMs) return [];
    const old = isPeerStale(peer.serverAt, i.nowMs, FRIEND_OLD_MS);
    const age = old ? ageWords(i.nowMs - msOf(peer.serverAt)) : null;
    return [{ ...coord, id: peer.userId, name: peer.username?.trim() || 'Crew member', age, peer }];
  });
}

/** The calls, newest first. A call stands at its newest known point: a live friend's SOS moves with them. */
function sosFacts(i: MapDockInput): SosFact[] {
  if (i.who !== 'crew') return [];
  return [...i.sos]
    .sort((a, b) => msOf(b.raisedAt) - msOf(a.raisedAt))
    .map((s) => {
      // As guideTargets(): never the live position of a person whom you blocked.
      const spot = (i.blockedUserIds?.includes(s.userId) ? null : liveCaller(s, i.peers, i.nowMs)) ?? s.position;
      const ago = i.nowMs - msOf(s.raisedAt);
      const seenAt = msOf(spot?.capturedAt);
      const seen = msOf(s.raisedAt) - seenAt >= 60_000 ? ageWords(i.nowMs - seenAt) : null;
      return {
        id: s.userId,
        name: s.username?.trim() || 'A crew member',
        coord: point(spot?.lat, spot?.lng),
        message: s.message?.trim() || null,
        age: ago >= 60_000 ? ageWords(ago) : null,
        seen,
        about: seen !== null || isRoughSpot(spot?.accuracy),
      };
    });
}

function meetFacts(i: MapDockInput, zone: string | undefined): MeetFact[] {
  const graceStart = new Date(i.nowMs - MEET_GRACE_MS);
  return i.meetingPoints
    .filter((m) => m.active !== false && !(msOf(m.expires_at) <= i.nowMs))
    .map((m) => ({
      id: m.id,
      label: m.label?.trim() || LIST_COPY.meetNoTime,
      coord: point(m.latitude, m.longitude),
      where: m.location?.trim() || null,
      at: nextMeetingOccurrence(m.meet_at, m.recurs_daily, i.days, graceStart, zone)?.ms ?? null,
    }));
}

function zoneMarks(i: MapDockInput): ZoneMark[] {
  return extractZones(i.festival.mapConfig).map(({ id, label, color, rings }) => {
    const noGo = isNoGo({ label, color });
    // A no-go area always says so, even when nobody named it.
    return { id, label: label.trim() || (noGo ? LIST_COPY.noGo : ''), color, rings, noGo };
  });
}

function readFacts(i: MapDockInput): Facts {
  const { festival, nowMs, fix } = i;
  const zone = resolveFestivalTimeZone(festival);
  const archived = !!festival.archivedAt;
  const over = archived || festivalStatus(festival as Festival, i.days, new Date(nowMs)) === 'past';
  const pins = extractStagePins({ ...(festival as Festival), stages: [...i.stages] });
  // Stages on exactly one point share a placeholder: none of them may claim it.
  const { placed: spots, groups } = groupStagePins(pins);
  const amenities = extractAmenityPins(festival.mapConfig);
  const camera = pickFestivalCamera(festival as Festival, [...pins, ...amenities]);
  const fresh = !!fix && i.location !== 'denied' && isFixRecent(fix.atMs, nowMs);
  const farM = fresh ? farNoticeDistanceM(fix, camera, fix.accuracyM) : null;
  const usable = fresh && farM === null && (fix.accuracyM ?? 0) <= USABLE_FIX_M;
  const friends = friendFacts(i);
  const calls = sosFacts(i);
  const active = i.who === 'crew' && !over;
  return {
    i,
    zone,
    shape: dockShape(i.screen),
    over,
    archived,
    active,
    dates: formatFestivalDateRange(festival.startDate, festival.endDate),
    me: usable ? at(fix) : null,
    rough: fresh && farM === null && !usable,
    farM,
    center: camera.center,
    stages: stageFacts(i, spots, timedSets(i, zone), over),
    spots,
    placeholder: groups[0] ? at(groups[0]) : null,
    places: placeFacts(i),
    friends,
    sos: calls.filter((s) => s.id !== i.selfUserId),
    ownSos: calls.find((s) => s.id === i.selfUserId) ?? null,
    meets: active ? meetFacts(i, zone) : [],
    zones: zoneMarks(i),
  };
}

// ---------- words that several parts share

const walkTo = (f: Facts, coord: Coord | null): string | null =>
  f.me && coord ? walkValue(etaMinutes(f.me, coord), f.i.fix?.accuracyM ?? null, true) : null;
const walkToCall = (f: Facts, s: SosFact): string | null => (s.about ? null : walkTo(f, s.coord));
const byStage = (f: Facts, coord: Coord | null): string => {
  const stage = nearStageName(coord, f.spots);
  return stage ? CARD_COPY.by(isolate(stage)) : '';
};
const closestFirst = <T>(f: Facts, list: readonly T[], coord: (item: T) => Coord | null): T[] => {
  const { me } = f;
  if (!me) return [...list];
  const far = (item: T) => {
    const c = coord(item);
    return c ? haversineMeters(me, c) : Infinity;
  };
  return list.map((item) => ({ item, m: far(item) })).sort((a, b) => (a.m === b.m ? 0 : a.m - b.m)).map(({ item }) => item);
};
const placesOf = (f: Facts, type: AmenityType) => closestFirst(f, f.places.filter((p) => p.type === type), at);
/** "Way out" means the exits, and the gates only when no exit is mapped. */
const typeOf = (f: Facts, key: PlaceTileKey): AmenityType =>
  key === 'exit' && !f.places.some((p) => p.type === 'exit') ? 'entrance' : key;

/** What a place is called. A name that is not its own alone gets the stage beside it. */
function placeTitle(f: Facts, p: PlaceFact): string {
  const name = p.own ?? PLACE_WORDS[p.type].type;
  const alone = p.own && !f.places.some((o) => o.id !== p.id && o.type === p.type && o.own?.toLowerCase() === p.own?.toLowerCase());
  // This title is also shared and saved, so the stage stays exactly as it was typed.
  const stage = nearStageName(p, f.spots);
  return alone || !stage ? name : `${name} ${CARD_COPY.by(stage)}`;
}

/** When a set starts, for a list or a card: "10:30 PM" within half a day, else "Sat 3 PM". */
const whenOf = (f: Facts, ms: number) =>
  startsInIsRelative(ms, f.i.nowMs) ? compactClock(ms, f.zone) : `${fmtZonedWeekday(ms, f.zone)} ${compactClock(ms, f.zone)}`;

/** "Seen 12 min ago, by Forest Stage" for an old position, else the stage and `live`. */
const friendDetail = (f: Facts, p: FriendFact, live: string | null) =>
  p.age ? joined(CARD_COPY.lastSeen(p.age), byStage(f, p)) : joined(byStage(f, p), live);

/** Under a card's title: "3 min walk" and "700 ft NE", or why there is no walk time. */
function whereLine(f: Facts, coord: Coord | null, about = false): Pick<DockCard, 'walk' | 'sub'> {
  if (!coord) return { sub: CARD_COPY.noSpotYet };
  if (f.farM !== null && f.i.fix) return { sub: CARD_COPY.away(farWords(haversineMeters(f.i.fix, coord))) };
  // An archived festival has no button that turns location on.
  if (!f.me && f.archived) return {};
  if (!f.me) return { sub: f.rough ? LINE_COPY.rough : f.i.location === 'locating' ? CARD_COPY.finding : CARD_COPY.howFar };
  const meters = haversineMeters(f.me, coord);
  if (meters < 15 && !about) return { sub: ARRIVED_LABEL };
  const sub = `${formatDistance(meters)} ${compass8(bearing(f.me, coord)) ?? ''}`.trim();
  if (about) return { sub: CARD_COPY.about(sub) };
  const walk = walkTo(f, coord);
  return walk ? { walk: CARD_COPY.walk(walk), sub } : { sub };
}

/** "60 mi" and not "60.3 mi": from far away a tenth says nothing. */
const farWords = (meters: number) => formatDistance(meters).replace(/\d{2,}\.\d/, (n) => String(Math.round(Number(n))));

const go = (view: MapView): DockAction => ({ do: 'view', view });
/** A tap that does nothing while the list is open. */
export const opensList = (act: DockAction | null) => act?.do === 'view' && act.view.kind === 'list';

function mapPlace(kind: MapPlace['kind'], id: string, name: string, coord: Coord, kindLabel: string, type?: AmenityType): MapPlace {
  return { id, kind, name, kindLabel, coord: at(coord), ...(type ? { amenityType: type } : {}) };
}

/** The main button of a card about a place on the map. */
function guideButton(f: Facts, target: PursueTarget | null): DockButton | null {
  if (!target || f.archived) return null;
  if (f.me) return { label: CARD_COPY.guide, act: { do: 'guide', target } };
  if (f.farM !== null) return f.center && { label: LINE_COPY.directions, act: { do: 'directions', coord: f.center } };
  if (f.i.location === 'denied') return { label: LINE_COPY.openSettings, act: { do: 'open-settings' } };
  if (f.i.location === 'locating') return { label: CARD_COPY.finding, act: null };
  return { label: f.rough ? LINE_COPY.tryAgain : CARD_COPY.turnOn, act: { do: 'locate' } };
}

/** "Meet here" as the small button, or as a row when the text is large. */
function meetHere(f: Facts, place: MapPlace | null): Pick<DockCard, 'rows' | 'side'> {
  if (!place || !f.active) return { rows: [], side: null };
  const act: DockAction = { do: 'meet-here', place };
  if (!f.shape.large) return { rows: [], side: { label: CARD_COPY.meetHere, name: CARD_COPY.meetHereFull, act } };
  return { rows: [{ key: 'meet-here', mark: { kind: 'meet' }, title: CARD_COPY.meetHereFull, act }], side: null };
}

// ---------- cards

function stageCard(f: Facts, s: StageFact): DockCard {
  const place = s.coord && mapPlace('stage', s.id, s.label, s.coord, 'Stage');
  const rows: DockRow[] = [];
  if (s.now) {
    const value = CARD_COPY.until(compactClock(s.now.end, f.zone));
    rows.push({ key: 'now', lead: CARD_COPY.nowLead, title: s.now.artist, value, act: { do: 'set', setId: s.now.id } });
  }
  if (s.next) {
    const priority = f.i.picks[s.next.id];
    const value = joined(priority && PRIORITY_LABEL[priority], whenOf(f, s.next.start));
    rows.push({ key: 'next', lead: CARD_COPY.nextLead, title: s.next.artist, value, act: { do: 'set', setId: s.next.id } });
  }
  if (!rows.length && !f.over) rows.push({ key: 'none', title: s.timed ? CARD_COPY.noMore : CARD_COPY.noTimes, act: null });
  const here = f.friends.filter((p) => {
    // The closest stage only: between two stages a friend is not at both.
    const near = nearStageName(p, f.spots, AT_STAGE_M);
    return !p.age && near === s.label && !!s.coord && haversineMeters(p, s.coord) < AT_STAGE_M;
  });
  if (here.length) {
    const ids = here.map((p) => p.id);
    const title = CARD_COPY.here(here.map((p) => firstName(p.name)));
    rows.push({ key: 'here', title, act: here.length > 1 ? go({ kind: 'crew', ids }) : go({ kind: 'friend', id: ids[0]! }) });
  }
  const meet = meetHere(f, place);
  return {
    key: `stage:${s.id}`,
    mark: { kind: 'stage', color: s.color },
    title: s.label,
    ...(s.coord ? whereLine(f, s.coord) : { sub: LIST_COPY.noSpotYet }),
    ...(place ? { share: place } : {}),
    rows: [...rows, ...meet.rows],
    main: guideButton(f, place && placeTarget(place)),
    side: meet.side,
  };
}

function placeCard(f: Facts, p: PlaceFact): DockCard {
  const words = PLACE_WORDS[p.type];
  const title = placeTitle(f, p);
  const place = mapPlace('amenity', p.id, title, p, words.type, p.type);
  const all = placesOf(f, p.type);
  const other = all[(all.findIndex((o) => o.id === p.id) + 1) % all.length]!;
  const meet = meetHere(f, place);
  const rows: DockRow[] = [];
  if (f.me && other.id !== p.id) {
    rows.push({
      key: 'other',
      lead: other === all[0] ? words.closest : words.next,
      title: placeTitle(f, other),
      value: walkTo(f, other) ?? undefined,
      act: go({ kind: 'place', id: other.id }),
    });
  }
  return {
    key: `place:${p.id}`,
    mark: { kind: 'place', type: p.type },
    title,
    ...whereLine(f, p),
    share: place,
    rows: [...rows, ...meet.rows],
    main: guideButton(f, placeTarget(place)),
    side: meet.side,
  };
}

/** A tile's card: the closest one, or how many there are while nobody knows where the person is. */
function nearCard(f: Facts, key: PlaceTileKey): DockCard | null {
  const type = typeOf(f, key);
  const all = placesOf(f, type);
  const first = all[0];
  if (first && f.me) return placeCard(f, first);
  const card = { key: `near:${key}`, mark: { kind: 'place' as const, type }, rows: [], side: null };
  if (first) {
    const main = guideButton({ ...f, archived: false }, placeTarget(mapPlace('amenity', first.id, '', first, '')));
    const sub = f.farM === null ? CARD_COPY.findClosest : LINE_COPY.far(farWords(f.farM));
    return { ...card, title: CARD_COPY.onTheMap(all.length, PLACE_WORDS[type]), sub, main };
  }
  if (key !== 'medical') return null;
  return { ...card, title: CARD_COPY.noAid, sub: CARD_COPY.askStaff, main: { label: CARD_COPY.call911, act: { do: 'call-911' } } };
}

const nudgeRow = (id: string, name: string): DockRow => ({
  key: 'nudge',
  title: FIND_FRIEND_COPY.nudge,
  act: { do: 'nudge', userId: id, name },
});

/** Battery, low power and the end of the share, as today: only for a live friend. */
function phoneWords(f: Facts, { age, peer }: FriendFact): string {
  if (age) return '';
  const low = finite(peer.battery) && peer.battery >= 0 && peer.battery <= LOW_BATTERY_THRESHOLD;
  return joined(
    low && CARD_COPY.battery(Math.round(peer.battery!)),
    peer.lowPower && CARD_COPY.lowPower,
    formatShareWindow(peer.expiresAt, f.i.nowMs),
  );
}

/** "Meet here" on a friend's card means the stage beside them: a saved spot must not record where a person stood. */
function stageBeside(f: Facts, coord: Coord | null): MapPlace | null {
  const label = nearStageName(coord, f.spots);
  const [stage] = closestSpot(f, coord);
  return label && stage ? mapPlace('stage', stage.id, stage.label, stage, 'Stage') : null;
}
const closestSpot = (f: Facts, coord: Coord | null) =>
  coord ? [...f.spots].sort((a, b) => haversineMeters(coord, a) - haversineMeters(coord, b)) : [];

/** Your own call: what the crew sees of it. No way to it and no push, because it is you. */
const ownCallCard = (f: Facts, s: SosFact): DockCard => ({
  key: `peer:${s.id}`,
  mark: { kind: 'sos' },
  title: CARD_COPY.yourSos,
  sub: byStage(f, s.coord),
  rows: [{ key: 'sos', title: CARD_COPY.sentSos(s.age), detail: s.message ?? undefined, act: null }],
  main: null,
  side: null,
});

/**
 * Still there, only without a position that can be used: an SOS, a meeting spot, or a friend who went quiet. The store
 * moves a quiet friend from `peers` to `lostContact` a while later. Nobody ended that, so nobody may say so.
 */
export function stillThere({ peers, sos, meetingPoints, lostContact = {}, nowMs }: MapDockInput, key: string): boolean {
  const id = key.slice(key.indexOf(':') + 1);
  if (key.startsWith('sos:')) return sos.some((s) => s.userId === id);
  if (key.startsWith('mp:')) return meetingPoints.some((m) => m.id === id);
  return key.startsWith('peer:') && (id in lostContact || peers.some((p) => p.userId === id && !(msOf(p.expiresAt) <= nowMs)));
}

/** Why a target of guideTargets() went away. Of a person whom you blocked it says only that they are not on the map. */
export function goneTitle(i: MapDockInput, key: string, name: string): string {
  const id = key.slice(key.indexOf(':') + 1);
  if (key.startsWith('sos:')) return goneMessage('sos', name, stillThere(i, key)).title;
  if (key.startsWith('peer:') && !i.blockedUserIds?.includes(id)) return goneMessage('peer', name, stillThere(i, key)).title;
  return goneMessage('amenity', name, false).title;
}

function friendCard(f: Facts, id: string): DockCard | null {
  if (f.ownSos?.id === id && f.ownSos.coord) return ownCallCard(f, f.ownSos);
  // Your own call ended. You are not a friend to look for.
  if (id === f.i.selfUserId) return null;
  const call = f.sos.find((s) => s.id === id);
  const friend = f.friends.find((p) => p.id === id);
  const blocked = !!f.i.blockedUserIds?.includes(id);
  // Nobody sends a push to a person whom they blocked.
  const nudge = (name: string) => (blocked ? [] : [nudgeRow(id, name)]);
  const member = f.i.members?.find((m) => m.userId === id);
  const name = call?.name ?? friend?.name ?? member?.name ?? member?.username;
  if (!name) return null;
  const coord = call ? call.coord : (friend ?? null);
  if (!call && !friend) {
    // They stopped sharing while their card was open. The card says so and holds no trace of where they were.
    return { key: `peer:${id}`, title: goneTitle(f.i, `peer:${id}`, name), rows: nudge(name), main: null, side: null };
  }
  const rows: DockRow[] = [];
  if (call) rows.push({ key: 'sos', mark: { kind: 'sos' }, title: CARD_COPY.sentSos(call.age), detail: call.message ?? undefined, act: null });
  const near = call?.seen
    ? joined(CARD_COPY.lastSeen(call.seen), byStage(f, coord))
    : friend ? friendDetail(f, friend, CARD_COPY.liveNow) : byStage(f, coord);
  if (near) rows.push({ key: 'near', title: near, act: null });
  const phone = friend && phoneWords(f, friend);
  if (phone) rows.push({ key: 'phone', title: phone, act: null });
  rows.push(...nudge(name));
  const meet = meetHere(f, stageBeside(f, coord));
  const target = coord && { id: `${call ? 'sos' : 'peer'}:${id}`, label: name, coord: at(coord) };
  return {
    key: `peer:${id}`,
    mark: call ? { kind: 'sos' } : { kind: 'face', id, name, old: !!friend?.age },
    title: name,
    ...(coord ? whereLine(f, coord, call?.about) : { sub: LINE_COPY.sosNoPlace }),
    rows: [...rows, ...meet.rows],
    main: blocked && !call ? null : guideButton(f, target),
    side: meet.side,
  };
}

function meetWhen(f: Facts, m: MeetFact): Pick<DockRow, 'title' | 'detail'> {
  if (m.at === null) return { title: CARD_COPY.meetNoTime };
  const { nowMs } = f.i;
  const clock = whenOf(f, m.at);
  if (m.at > nowMs) {
    const detail = startsInIsRelative(m.at, nowMs) ? LINE_COPY.startsIn(formatCountdown(m.at - nowMs)) : undefined;
    return { title: CARD_COPY.meetAt(clock), detail };
  }
  const minutes = Math.floor((nowMs - m.at) / 60_000);
  return m.at >= nowMs - MEET_GRACE_MS && minutes < 1
    ? { title: CARD_COPY.meetAt(clock), detail: LINE_COPY.meetNow }
    : { title: CARD_COPY.metAt(clock), detail: `${ageWords(nowMs - m.at)} ago` };
}

function meetCard(f: Facts, m: MeetFact): DockCard {
  const place = m.coord && mapPlace('meeting-point', m.id, m.label, m.coord, LIST_COPY.meetNoTime);
  const rows: DockRow[] = [{ key: 'when', ...meetWhen(f, m), act: null }];
  if (m.where && m.where !== m.label) rows.push({ key: 'where', title: m.where, act: null });
  return {
    key: `meet:${m.id}`,
    mark: { kind: 'meet' },
    title: m.label,
    ...whereLine(f, m.coord),
    ...(place ? { share: place } : {}),
    rows,
    main: guideButton(f, place && placeTarget(place)),
    side: null,
  };
}

/** "Use my spot" asks for the position when there is none, so the card also says how that goes. The map takes taps all the while. */
function placingCard(f: Facts): DockCard {
  const notice = locationNotice(f);
  const finding = !f.me && f.farM === null && f.i.asked && f.i.location === 'locating';
  const button: DockButton =
    notice === 'denied' ? { label: LINE_COPY.openSettings, act: { do: 'open-settings' } }
    : finding ? { label: CARD_COPY.finding, act: null }
    : { label: CARD_COPY.useMySpot, act: { do: 'use-my-spot' } };
  const rows: DockRow[] = [];
  if (notice === 'denied') rows.push({ key: 'location', title: LINE_COPY.denied, act: null });
  if (notice === 'unavailable') rows.push({ key: 'location', title: LINE_COPY.noFix, detail: LINE_COPY.noFixHow, act: null });
  if (notice === 'rough') rows.push({ key: 'location', title: LINE_COPY.rough, detail: LINE_COPY.roughHow, act: null });
  return { key: 'placing', mark: { kind: 'meet' }, title: LINE_COPY.placing, sub: LINE_COPY.placingHow, rows, main: button, side: null };
}

function openCard(f: Facts): DockCard | null {
  const { view } = f.i;
  if (view.kind === 'stage') {
    const stage = f.stages.find((s) => s.id === view.id);
    return stage ? stageCard(f, stage) : null;
  }
  if (view.kind === 'near') return nearCard(f, view.key);
  if (view.kind === 'place') {
    const place = f.places.find((p) => p.id === view.id);
    return place ? placeCard(f, place) : null;
  }
  if (view.kind === 'friend') return f.i.who === 'crew' ? friendCard(f, view.id) : null;
  if (view.kind === 'meet') {
    const meet = f.meets.find((m) => m.id === view.id);
    return meet ? meetCard(f, meet) : null;
  }
  return view.kind === 'placing' && f.active ? placingCard(f) : null;
}

// ---------- rows of the crew view and the list

/** As "Guide me" warns about the same person or spot. */
const noGoAt = (f: Facts, coord: Coord | null) =>
  !!coord && inNoGoArea({ zones: f.zones.map((z) => ({ ...z, centroid: null })), isNoGo }, coord) && NO_GO_LINE;

const sosRow = (f: Facts, s: SosFact): DockRow => ({
  key: `sos:${s.id}`,
  mark: { kind: 'sos' },
  title: CREW_COPY.needsHelp(s.name),
  detail: joined(s.coord ? byStage(f, s.coord) : LINE_COPY.sosNoPlace, noGoAt(f, s.coord)) || undefined,
  value: walkToCall(f, s) ?? undefined,
  act: go({ kind: 'friend', id: s.id }),
});

const friendRow = (f: Facts, p: FriendFact): DockRow => ({
  key: `peer:${p.id}`,
  mark: { kind: 'face', id: p.id, name: p.name, old: !!p.age },
  title: p.name,
  // A live friend is where the row says. Only without a stage beside them the row has to say that they are live.
  detail: joined(friendDetail(f, p, null) || CARD_COPY.liveNow, noGoAt(f, p)),
  value: walkTo(f, p) ?? undefined,
  act: go({ kind: 'friend', id: p.id }),
});

const meetRow = (f: Facts, m: MeetFact): DockRow => ({
  key: `meet:${m.id}`,
  mark: { kind: 'meet' },
  title: m.label,
  detail: joined(m.at === null ? LIST_COPY.meetNoTime : meetWhen(f, m).title, !m.coord && CARD_COPY.noSpotYet, noGoAt(f, m.coord)),
  value: walkTo(f, m.coord) ?? undefined,
  act: go({ kind: 'meet', id: m.id }),
});

/** Friends without the ones who sent an SOS: those have their own row and their own mark. */
const calmFriends = (f: Facts) => {
  const calls = new Set(f.sos.map((s) => s.id));
  const names = f.friends.filter((p) => !calls.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  return closestFirst(f, names, at);
};

function shareRow(f: Facts): DockRow | null {
  const { share, nowMs } = f.i;
  const leftMs = msOf(share?.expiresAt) - nowMs;
  if (!share || !(leftMs > 0) || !f.active) return null;
  return {
    key: 'share',
    mark: { kind: 'live' },
    title: share.paused ? CREW_COPY.paused : CREW_COPY.sharing,
    value: CREW_COPY.left(formatCountdown(leftMs)),
    act: null,
    button: { label: CREW_COPY.stop, name: LIVE_SHARE_COPY.stopA11y, act: { do: 'stop-sharing' } },
  };
}

function crewCard(f: Facts): DockCard | null {
  const { view, who } = f.i;
  if (view.kind !== 'crew' || who !== 'crew') return null;
  const friends = calmFriends(f);
  if (view.ids) {
    const { ids } = view;
    const calls = f.sos.filter((s) => ids.includes(s.id));
    const group = friends.filter((p) => ids.includes(p.id));
    const first = calls[0]?.coord ?? group[0] ?? null;
    if (!calls.length && !group.length) return null;
    const rows = [...calls.map((s) => sosRow(f, s)), ...group.map((p) => friendRow(f, p))];
    return { key: `crew:${ids.join()}`, title: CREW_COPY.group(rows.length, byStage(f, first)), rows, main: null, side: null };
  }
  const share = shareRow(f);
  const placing = go({ kind: 'placing' });
  const rows = [...f.sos.map((s) => sosRow(f, s)), ...(share ? [share] : []), ...friends.map((p) => friendRow(f, p))];
  if (!f.sos.length && !friends.length) rows.push({ key: 'none', title: CREW_COPY.noneLive, act: null });
  rows.push(...closestFirst(f, f.meets, (m) => m.coord).map((m) => meetRow(f, m)));
  const card = { key: 'crew', title: CREW_COPY.title, rows };
  if (!f.active) return { ...card, main: null, side: null };
  if (share) return { ...card, main: { label: CREW_COPY.newSpotFull, act: placing }, side: null };
  return {
    ...card,
    main: { label: CREW_COPY.share, act: { do: 'share-spot' } },
    side: { label: CREW_COPY.newSpot, name: CREW_COPY.newSpotFull, act: placing },
  };
}

function stageRow(f: Facts, s: StageFact): DockRow {
  const plays = s.now ? LIST_COPY.now(s.now.artist) : s.next ? LIST_COPY.next(whenOf(f, s.next.start), s.next.artist) : '';
  return {
    key: `stage:${s.id}`,
    mark: { kind: 'stage', color: s.color },
    title: s.label,
    detail: (s.coord ? plays : LIST_COPY.noSpotYet) || undefined,
    value: walkTo(f, s.coord) ?? undefined,
    act: go({ kind: 'stage', id: s.id }),
  };
}

/** "300 ft NE of Forest Stage": tells two places with the same title apart. */
function fromStage(f: Facts, p: PlaceFact): string | null {
  const near = nearestPin(p, f.spots);
  return near && LIST_COPY.from(`${formatDistance(near.distanceM)} ${compass8(bearing(near.pin, p)) ?? ''}`.trim(), isolate(near.pin.label));
}

function placeRows(f: Facts): DockRow[] {
  const types = [...new Set<AmenityType>(['water', 'toilet', 'medical', 'exit', 'entrance', ...PLACE_TILES])];
  const rows = types.flatMap((type) => {
    const named = placesOf(f, type).map((p) => ({ p, title: placeTitle(f, p) }));
    const titles = named.map(({ title }) => title);
    return named.map(({ p, title }, n): DockRow => {
      const twin = titles.indexOf(title) !== n || titles.includes(title, n + 1);
      return {
        key: `place:${p.id}`,
        mark: { kind: 'place', type },
        title,
        detail: joined(p.own && PLACE_WORDS[type].type, twin && fromStage(f, p)) || undefined,
        value: walkTo(f, p) ?? undefined,
        act: go({ kind: 'place', id: p.id }),
      };
    });
  });
  if (f.over || f.places.some((p) => p.type === 'medical')) return rows;
  // Nobody mapped first aid. The question still gets an answer.
  const aid = { key: 'near:medical', mark: { kind: 'place' as const, type: 'medical' as const }, title: PLACE_WORDS.medical.type };
  return [{ ...aid, detail: CARD_COPY.askStaff, act: go({ kind: 'near', key: 'medical' }) }, ...rows];
}

/** Everything on the map, as rows. */
function listSections(f: Facts): DockSection[] {
  const zones = f.zones.map((z): DockRow => ({
    key: `zone:${z.id}`,
    mark: { kind: 'zone', color: z.color, noGo: z.noGo },
    title: z.label || LIST_COPY.area,
    act: null,
  }));
  const sections: DockSection[] = [
    { key: 'sos', title: LIST_COPY.sos, rows: f.sos.map((s) => sosRow(f, s)) },
    { key: 'stages', title: LIST_COPY.stages, rows: closestFirst(f, f.stages, (s) => s.coord).map((s) => stageRow(f, s)) },
    { key: 'friends', title: LIST_COPY.friends, rows: calmFriends(f).map((p) => friendRow(f, p)) },
    { key: 'meets', title: LIST_COPY.meets, rows: closestFirst(f, f.meets, (m) => m.coord).map((m) => meetRow(f, m)) },
    { key: 'zones', title: LIST_COPY.zones, rows: zones },
    { key: 'places', title: LIST_COPY.places, rows: placeRows(f) },
  ];
  return sections.filter((s) => s.rows.length > 0);
}

// ---------- tiles, line, status

function tiles(f: Facts): DockTile[] {
  const { who } = f.i;
  const lists = PLACE_TILES.map((key) => [key, placesOf(f, typeOf(f, key))] as const);
  const live = f.friends.filter((p) => !p.age).length;
  const share = shareRow(f);
  const crew: DockAction = who === 'guest' ? { do: 'sign-in' } : who === 'no-crew' ? { do: 'add-crew' } : go({ kind: 'crew' });
  return dockTiles({
    counts: Object.fromEntries(lists.map(([key, l]) => [key, l.length])),
    nearest: Object.fromEntries(lists.map(([key, l]) => [key, walkTo(f, l[0] ?? null)])),
    crew: who === 'guest' ? 'guest' : who === 'no-crew' ? 'none' : { live, sharing: !!share && !f.i.share?.paused },
    over: f.over,
    room: f.shape.room,
    stages: f.stages.length,
  }).map((tile): DockTile => {
    if (tile.key === 'crew') return { ...tile, act: crew };
    if (tile.key === 'list') return { ...tile, act: go({ kind: 'list' }) };
    return { ...tile, type: typeOf(f, tile.key), act: go({ kind: 'near', key: tile.key }) };
  });
}

/** The next picked set that starts within half a day. At the same minute a Must goes first. */
function nextPick(f: Facts): { set: TimedSet; stage: StageFact | undefined } | null {
  const { nowMs, picks, who } = f.i;
  if (f.over || who === 'guest') return null;
  const rank = (s: TimedSet) => PRIORITY_RANK[picks[s.id]!];
  const [set] = timedSets(f.i, f.zone)
    .filter((s) => picks[s.id] && s.start > nowMs && startsInIsRelative(s.start, nowMs))
    .sort((a, b) => a.start - b.start || rank(a) - rank(b));
  return set ? { set, stage: f.stages.find((s) => s.id === set.stageId) } : null;
}

/** The timed meeting that is closest in time, from an hour before it until half an hour after. */
function nextMeet(f: Facts): (MeetFact & { at: number }) | null {
  const timed = f.meets.filter((m): m is MeetFact & { at: number } => m.at !== null && m.at >= f.i.nowMs - MEET_GRACE_MS);
  return timed.sort((a, b) => a.at - b.at)[0] ?? null;
}

const sosNames = (names: readonly string[]) =>
  names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and ');

/** A notice about location, only after the person asked for theirs and only while there is none. */
function locationNotice(f: Facts): 'denied' | 'unavailable' | 'rough' | null {
  const { asked, location } = f.i;
  if (!asked || f.me || f.farM !== null) return null;
  if (location === 'denied' || location === 'unavailable') return location;
  return location === 'on' && f.rough ? 'rough' : null;
}

function line(f: Facts, view: MapView): DockLine {
  const { nowMs, festival, asked, days, save, offline } = f.i;
  const pick = nextPick(f);
  const meet = nextMeet(f);
  const today = festivalStatus(festival as Festival, days, new Date(nowMs)) === 'ongoing';
  const atStage = !!pick?.stage?.coord && haversineMeters(f.me, pick.stage.coord) < AT_STAGE_M;
  const placed = f.stages.filter((s) => s.coord);
  const firstCall = f.sos.find((s) => s.coord) ?? f.sos[0];
  const text = dockLine({
    sos: firstCall && {
      title: CREW_COPY.needsHelp(sosNames(f.sos.map((s) => s.name)), f.sos.length),
      near: byStage(f, firstCall.coord),
      walk: walkToCall(f, firstCall),
      placed: !!firstCall.coord,
    },
    placing: view.kind === 'placing',
    location: locationNotice(f),
    meeting: meet && {
      label: meet.label,
      inMin: meet.at > nowMs ? Math.ceil((meet.at - nowMs) / 60_000) : -Math.floor((nowMs - meet.at) / 60_000) || 0,
      walk: walkTo(f, meet.coord),
      place: meet.coord ? null : (meet.where ?? CARD_COPY.noSpotYet),
    },
    far: f.farM !== null && !f.over && (today || asked) ? farWords(f.farM) : null,
    next: pick && {
      artist: pick.set.artist,
      stage: pick.stage?.label ?? 'Stage',
      inMin: Math.floor((pick.set.start - nowMs) / 60_000),
      clock: compactClock(pick.set.start, f.zone),
      walkMin: atStage || !f.me ? null : etaMinutes(f.me, pick.stage?.coord),
      walk: atStage ? null : walkTo(f, pick.stage?.coord ?? null),
    },
    overName: f.over ? festival.name : null,
    save: save && !offline ? { mb: save.bytes === null ? null : OFFLINE_MAP_COPY.sizeMb(save.bytes) } : null,
    noSpots: placed.length === 0,
    dates: f.dates,
    stages: placed.length,
    playing: f.stages.some((s) => s.now),
    located: !!f.me,
  });
  const onePerson = f.sos.length === 1;
  const acts: Record<Line['kind'], DockAction | null> = {
    sos: onePerson ? go({ kind: 'friend', id: firstCall!.id }) : go({ kind: 'crew' }),
    placing: null,
    location: { do: f.i.location === 'denied' ? 'open-settings' : 'locate' },
    meeting: meet && go({ kind: 'meet', id: meet.id }),
    far: f.center && { do: 'directions', coord: f.center },
    next: pick && (pick.stage ? go({ kind: 'stage', id: pick.stage.id }) : { do: 'set', setId: pick.set.id }),
    over: { do: 'wrap' },
    save: { do: 'save-map' },
    'no-spots': go({ kind: 'list' }),
    now: go({ kind: 'list' }),
  };
  return { ...text, act: acts[text.kind], ...(text.kind === 'next' ? { color: pick?.stage?.color ?? null } : {}) };
}

function sharing(f: Facts): string | null {
  const share = shareRow(f);
  return share && `${share.title}, ${share.value}`;
}

function status(f: Facts): MapDockModel['status'] {
  if (f.i.offline) return { kind: 'offline', text: f.i.mapSaved ? MAP_NOTE.offlineSaved : MAP_NOTE.offline };
  const text = sharing(f);
  return text ? { kind: 'sharing', text } : null;
}

// ---------- marks and camera

function marks(f: Facts, view: MapView): MapMarks {
  const { nowMs, fix, festival } = f.i;
  const near = view.kind === 'near' ? typeOf(f, view.key) : null;
  const placed = f.stages.filter((s): s is StageFact & { coord: Coord } => !!s.coord);
  const calls = f.sos.flatMap((s): SosMark[] => (s.coord ? [{ ...at(s.coord), id: s.id, name: s.name }] : []));
  if (f.ownSos?.coord) calls.push({ ...at(f.ownSos.coord), id: f.ownSos.id, name: MARK_COPY.you, own: true });
  const venueAt = f.placeholder ?? f.center;
  const venueLabel = festival.location ? festivalVenue(festival.location) : festival.name;
  return {
    stages: placed.map(({ id, label, color, coord, now, next }) => ({
      ...at(coord),
      id,
      label,
      color,
      ...(now ? { now: { artist: now.artist, until: shortClock(now.end, f.zone) } } : {}),
      // Days before a set its clock alone would read as tonight.
      ...(next && startsInIsRelative(next.start, nowMs) ? { next: { artist: next.artist, at: shortClock(next.start, f.zone) } } : {}),
    })),
    places: f.places.map((p) => ({
      ...at(p),
      id: p.id,
      type: p.type,
      label: p.own ?? PLACE_WORDS[p.type].type,
      typeName: PLACE_WORDS[p.type].type,
    })),
    friends: calmFriends(f).map((p) => ({ ...at(p), id: p.id, name: p.name, first: firstName(p.name), age: p.age })),
    meets: f.meets.flatMap((m) => {
      const soon = m.at !== null && m.at >= nowMs - MEET_GRACE_MS && startsInIsRelative(m.at, nowMs);
      return m.coord ? [{ ...at(m.coord), id: m.id, label: m.label, ...(soon ? { time: shortClock(m.at!, f.zone) } : {}) }] : [];
    }),
    zones: f.zones,
    sos: calls,
    self: fix && (f.me || f.farM !== null) ? { ...at(fix), accuracy: fix.accuracyM ?? 0 } : null,
    chosen: near ?? f.places.find((p) => view.kind === 'place' && p.id === view.id)?.type ?? null,
    selected: selectedMark(f, view),
    plan: siteplanImageSource(extractSiteplan(festival.mapConfig)),
    venue: placed.length === 0 && venueAt ? { ...at(venueAt), label: venueLabel } : null,
  };
}

/** Somebody's call, your own too. */
const callOf = (f: Facts, id: string) => (f.ownSos?.id === id ? f.ownSos : f.sos.find((s) => s.id === id));

function selectedMark(f: Facts, view: MapView): string | null {
  if (view.kind === 'near') {
    const closest = f.me && placesOf(f, typeOf(f, view.key))[0];
    return closest ? `place:${closest.id}` : null;
  }
  if (view.kind === 'friend') return `${callOf(f, view.id) ? 'sos' : 'peer'}:${view.id}`;
  return view.kind === 'stage' || view.kind === 'place' || view.kind === 'meet' ? `${view.kind}:${view.id}` : null;
}

/** Zoomed in further than this, a place loses the ground round it that says where it is. */
const PLACE_MAX_ZOOM = 16.6;

function frame(f: Facts, view: MapView): MapFrame {
  const me = f.me ? [f.me] : [];
  const one = (coord: Coord | null | undefined, maxZoom?: number): MapFrame =>
    coord ? { points: [...me, at(coord)], target: at(coord), ...(maxZoom ? { maxZoom } : {}) } : null;
  switch (view.kind) {
    // The finger needs the festival as large as it gets.
    case 'placing':
      return 'home';
    case 'stage':
      return one(f.stages.find((s) => s.id === view.id)?.coord);
    case 'place':
      return one(f.places.find((p) => p.id === view.id), PLACE_MAX_ZOOM);
    case 'near': {
      const all = placesOf(f, typeOf(f, view.key));
      return f.me ? one(all[0], PLACE_MAX_ZOOM) : all.length ? { points: all.map(at) } : null;
    }
    case 'friend':
      return one((callOf(f, view.id) ?? { coord: f.friends.find((p) => p.id === view.id) }).coord);
    case 'meet':
      return one(f.meets.find((m) => m.id === view.id)?.coord);
    case 'crew': {
      const { ids } = view;
      const people = [...f.sos.map((s) => ({ id: s.id, coord: s.coord })), ...calmFriends(f).map((p) => ({ id: p.id, coord: at(p) }))];
      const shown = people.filter((p) => !ids || ids.includes(p.id)).map((p) => p.coord);
      const points = [...shown, ...(ids ? [] : f.meets.map((m) => m.coord))].filter((c): c is Coord => !!c);
      return points.length ? { points: [...me, ...points] } : null;
    }
    default:
      return null;
  }
}

function home(f: Facts): MapDockModel['home'] {
  // A stage or a tent far from the site is a typing error, and must not zoom the map out to the whole world.
  const onSite = (c: Coord) => !f.center || haversineMeters(f.center, c) <= FAR_POINT_M;
  const fixed = [...f.spots, ...f.places.filter((p) => p.type === 'medical')].map(at).filter(onSite);
  const close = (c: Coord) => !fixed.length || fixed.some((p) => haversineMeters(p, c) < HOME_REACH_M);
  const meets = f.meets.flatMap((m) => (m.coord && close(m.coord) ? [m.coord] : []));
  const own = f.i.festival.mapConfig?.bounds ?? null;
  return { bounds: homeBounds(own, [...fixed, ...meets]), center: f.center ?? meets[0] ?? null };
}

/** Everything the map and its dock show, from one set of facts. */
export function buildMapDock(input: MapDockInput): MapDockModel {
  const f = readFacts(input);
  const card = openCard(f);
  const crew = crewCard(f);
  const view: MapView = card || crew || input.view.kind === 'list' ? input.view : { kind: 'rest' };
  return {
    view,
    shape: f.shape,
    tiles: tiles(f),
    line: line(f, view),
    card,
    crew,
    sections: listSections(f),
    status: status(f),
    sharing: sharing(f),
    marks: marks(f, view),
    frame: frame(f, view),
    home: home(f),
  };
}

/** The view that a tap on the map opens. `ids` and `kind` come from the page: `peer:u1`, `stage:main`, `place:w3`. */
export function viewForPick(ids: readonly string[], kind: string): MapView | null {
  const [first] = ids;
  if (!first) return null;
  const id = first.slice(first.indexOf(':') + 1);
  if (kind === 'sos' || kind === 'face') {
    return ids.length > 1 ? { kind: 'crew', ids: ids.map((p) => p.slice(p.indexOf(':') + 1)) } : { kind: 'friend', id };
  }
  if (kind === 'stage' || kind === 'meet') return { kind, id };
  return kind === 'place' || kind === 'aid' || kind === 'quiet' ? { kind: 'place', id } : null;
}
