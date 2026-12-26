// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapPlace.ts — pure place-card, location-state and walk-time logic shared by the
 * web PlainMap and the mobile OfflineMap, so both show the same copy and math.
 */

import { ARRIVED_LABEL, RECENT_FIX_MS, buildPursuit, etaMinutes, formatDistance, haversineMeters, nearestPin } from './geo';
import type { Coord, Pursuit } from './geo';
import { humanizeAmenityType } from './mapPins';
import type { FestivalCamera, MapPin } from './mapPins';
import type { MeetingPointPrefillSearch } from './meetingPointSearch';
import type { AmenityType, FestivalSet, PeerLocation, SosEntry, Stage } from '../types/domain';

/** Location state shared by web and mobile maps. */
export type GeoState = 'idle' | 'locating' | 'denied' | 'unavailable' | 'on';

/** Browser/expo error code to state: 1 = denied; anything else = unavailable. */
export function geoStateFromErrorCode(code: number | undefined): 'denied' | 'unavailable' {
  return code === 1 ? 'denied' : 'unavailable';
}

/** One line of copy for a location state. Empty string for 'on'. */
export function locationPromptCopy(state: GeoState, targetName?: string): string {
  switch (state) {
    case 'idle':
      return targetName ? `Turn on location to show the way to ${targetName}` : 'Turn on location to see how far it is';
    case 'locating':
      return 'Finding you…';
    case 'denied':
      return 'Location is off or blocked. Turn it on for Festie in your device or browser settings, then try again.';
    case 'unavailable':
      return "Can't get a GPS fix. Move into the open and try again.";
    case 'on':
      return '';
  }
}

/** Amenity categories in chip order. */
export const MAP_AMENITY_CATEGORIES: AmenityType[] = [
  'water',
  'medical',
  'toilet',
  'food',
  'atm',
  'entrance',
  'exit',
  'info',
  'charging',
];

/** The "Nearest" quick targets, in order. */
export const NEAREST_AMENITY_TYPES: AmenityType[] = ['medical', 'water', 'toilet'];

/**
 * The types on the map's chip row, in order: the three Nearest types always, so a miss can
 * say so, then the other mapped types. Read-only has no Nearest, so it lists mapped types only, and
 * no first aid: that is always drawn, so without a route its chip would do nothing.
 */
export function amenityChipTypes(amenityPins: readonly MapPin[], { readOnly }: { readOnly: boolean }): AmenityType[] {
  if (amenityPins.length === 0) return [];
  const mapped = (type: AmenityType) => amenityPins.some((p) => p.amenityType === type);
  return [
    ...NEAREST_AMENITY_TYPES.filter((type) => !readOnly || (type !== 'medical' && mapped(type))),
    ...MAP_AMENITY_CATEGORIES.filter((type) => !NEAREST_AMENITY_TYPES.includes(type) && mapped(type)),
  ];
}

/**
 * The amenity pins to draw: first aid always, the chosen type, and the pin of the open card or
 * the way bar (`keepId`). `all` draws every pin, for the map editors.
 */
export function amenitiesToDraw(
  amenityPins: readonly MapPin[],
  { chosen, keepId, all }: { chosen: AmenityType | null; keepId?: string | null; all: boolean },
): MapPin[] {
  return amenityPins.filter(
    (p) => all || p.amenityType === 'medical' || p.amenityType === chosen || p.id === keepId,
  );
}

/** An amenity disc's width in px on both maps: closer centres than this overlap. */
export const AMENITY_DISC_PX = 24;

/**
 * Which drawn discs to show at this zoom: of those that would sit on each other, one per type stays, and
 * the selected place takes its spot. First aid always shows. The mobile map document holds a copy, because
 * it cannot import this; change both.
 */
export function amenityDiscsToKeep<T extends Pick<MapPin, 'id' | 'amenityType'>>(
  discs: readonly T[],
  selectedId: string | null,
  distancePx: (a: T, b: T) => number,
): boolean[] {
  const keep: boolean[] = [];
  discs.forEach((disc, i) => {
    keep[i] =
      disc.id === selectedId ||
      disc.amenityType === 'medical' ||
      !discs.some(
        (other, j) =>
          (other.id === selectedId || (j < i && keep[j])) &&
          other.amenityType === disc.amenityType &&
          distancePx(other, disc) < AMENITY_DISC_PX,
      );
  });
  return keep;
}

/**
 * The chosen type after a chip tap. A second tap clears it unless `keep`: pass true while a route or a
 * location request runs, and for a chip that starts a Nearest route, so one tap always starts it.
 */
export function nextAmenityType(current: AmenityType | null, tapped: AmenityType, keep: boolean): AmenityType | null {
  return current === tapped && !keep ? null : tapped;
}

/** Copy when no pin of the type is mapped. */
export function nearestMissingCopy(type: AmenityType): string {
  switch (type) {
    case 'medical':
      return 'No medical tent is mapped. Ask any staff member.';
    case 'water':
      return 'No water point is mapped. Ask any staff member.';
    case 'toilet':
      return 'No restrooms are mapped. Ask any staff member.';
    default:
      return 'None is mapped. Ask any staff member.';
  }
}

type MapPlaceKind = MapPin['kind'];

export interface MapPlace {
  /** The pin id (stage id, meeting-point id, amenity pin id). */
  id: string;
  kind: MapPlaceKind;
  /** pin.label, or a group's stage names */
  name: string;
  /** 'Stage' | 'Meeting point' | humanizeAmenityType(type), or that a group has no locations yet */
  kindLabel: string;
  coord: Coord;
  amenityType?: AmenityType;
  /** Stages with no spot yet: `coord` is a placeholder, so nothing may lead to it. */
  isGroup?: true;
  /** The stage ids of a group. */
  memberIds?: string[];
}

export function placeFromPin(pin: MapPin): MapPlace {
  const kindLabel = pin.memberNames
    ? 'Exact locations not announced yet'
    : pin.kind === 'stage' ? 'Stage' : pin.kind === 'meeting-point' ? 'Meeting point' : humanizeAmenityType(pin.amenityType ?? '');
  return {
    id: pin.id,
    kind: pin.kind,
    name: pin.memberNames?.join(', ') ?? pin.label,
    kindLabel,
    coord: { latitude: pin.latitude, longitude: pin.longitude },
    ...(pin.amenityType ? { amenityType: pin.amenityType } : {}),
    ...(pin.memberIds ? { isGroup: true as const, memberIds: pin.memberIds } : {}),
  };
}

/** Pursue-target id for a place: `place:<kind>:<id>`. Static coord, like amenities today. */
export function placeTargetId(place: MapPlace): string {
  return `place:${place.kind}:${place.id}`;
}

/**
 * The pin the map is about: the open card's, else the one the way bar points at (`place:<kind>:<id>`
 * or `amenity:<id>`, where the id may hold a colon). Null for a peer, an SOS or nothing.
 */
export function mapPlaceRef(
  place: Pick<MapPlace, 'kind' | 'id'> | null,
  pursueId: string | null | undefined,
): Pick<MapPlace, 'kind' | 'id'> | null {
  if (place) return { kind: place.kind, id: place.id };
  const m = /^(?:place:(stage|meeting-point|amenity)|amenity):(.+)$/.exec(pursueId ?? '');
  return m ? { kind: (m[1] as MapPlaceKind | undefined) ?? 'amenity', id: m[2]! } : null;
}

// toFixed(6) rounds the binary value (28.5383355 -> 28.538335); round half away from zero on the decimal instead.
function round6(n: number): string {
  return `${n < 0 ? '-' : ''}${(Math.round(Math.abs(n) * 1e6) / 1e6).toFixed(6)}`;
}

/** `https://maps.google.com/?q=<lat>,<lng>` with 6 decimals. */
function externalMapUrl(coord: Coord): string {
  return `https://maps.google.com/?q=${round6(coord.latitude)},${round6(coord.longitude)}`;
}

/** The kind line, or null when the name already says it in whole words ("Water station" is Water, "Mainstage" is not Stage). */
export function placeKindLine(place: Pick<MapPlace, 'name' | 'kindLabel'>): string | null {
  const words = (text: string) => ` ${text.toLowerCase().split(/[^a-z0-9]+/).join(' ').trim()} `;
  return words(place.name).includes(words(place.kindLabel)) ? null : place.kindLabel;
}

/** `${name} (${kindLabel}): ${externalMapUrl(coord)}`, without the bracket when the name already says the kind. */
export function placeShareText(place: MapPlace): string {
  const kind = placeKindLine(place);
  return `${place.name}${kind ? ` (${kind})` : ''}: ${externalMapUrl(place.coord)}`;
}

/**
 * The day to open the lineup on for the sets of one stage, or of a group: the chosen day when it has a set
 * then, else its first day with one. Null when it has no set, or is every stage: the lineup ignores that filter.
 */
export function stageLineupDay(
  stageId: string | readonly string[],
  stageCount: number,
  sets: readonly Pick<FestivalSet, 'stageId' | 'dayIndex'>[],
  selectedDay: number,
): number | null {
  const ids = [stageId].flat();
  if (stageCount <= ids.length) return null;
  const days = sets.flatMap((s) => (ids.includes(s.stageId) && s.dayIndex !== undefined ? [s.dayIndex] : []));
  if (days.length === 0) return null;
  return days.includes(selectedDay) ? selectedDay : Math.min(...days);
}

/** The place's walking line, `4 min walk · 310 m`, or null when there is no fix. */
export function placeWalkLine(self: Coord | null | undefined, place: MapPlace): string | null {
  const pursuit = buildPursuit(self, place.coord);
  if (pursuit.arrived) return ARRIVED_LABEL;
  if (pursuit.etaLabel !== '—') return `${pursuit.etaLabel} walk · ${pursuit.distanceLabel}`;
  // Far away there is no walk time, but the fix is real: say how far.
  return pursuit.distanceLabel === '—' ? null : `${pursuit.distanceLabel} away`;
}

/** The stage's coord when both numbers are finite, else null. */
export function stageCoord(
  stages: readonly Pick<Stage, 'id' | 'latitude' | 'longitude'>[] | null | undefined,
  stageId: string | null | undefined,
): Coord | null {
  if (!stages || !stageId) return null;
  const s = stages.find((st) => st.id === stageId);
  if (!s || !Number.isFinite(s.latitude) || !Number.isFinite(s.longitude)) return null;
  return { latitude: s.latitude as number, longitude: s.longitude as number };
}

export function isFixRecent(fixAtMs: number | null | undefined, nowMs: number): boolean {
  return typeof fixAtMs === 'number' && Number.isFinite(fixAtMs) && nowMs - fixAtMs <= RECENT_FIX_MS;
}

/** A fix this far (metres) from the festival grounds gets the "you are far away" notice. */
const FAR_FROM_FESTIVAL_M = 3000;
/** A notice that shows already stays until the fix is this much nearer, because GPS noise moves a fix over the limit and back. */
const FAR_SLACK_M = 200;

/** Slack around the camera bounds before a fix counts as away from the grounds. */
const FESTIVAL_BOUNDS_MARGIN_M = 2000;

/**
 * Metres from a fix to the festival camera centre, or 0 when the fix is inside the
 * camera bounds plus a margin. Null when there is no camera centre or fix to compare.
 */
export function distanceFromFestivalM(self: Coord | null | undefined, camera: FestivalCamera): number | null {
  if (!camera.center) return null;
  const distanceM = haversineMeters(self, camera.center);
  if (!Number.isFinite(distanceM)) return null;
  if (camera.bounds) {
    const [[west, south], [east, north]] = camera.bounds;
    const clamped = {
      latitude: Math.min(Math.max(self!.latitude, south), north),
      longitude: Math.min(Math.max(self!.longitude, west), east),
    };
    if (haversineMeters(self, clamped) <= FESTIVAL_BOUNDS_MARGIN_M) return 0;
  }
  return distanceM;
}

/**
 * Metres to show in the "you are far away" notice, or null for no notice. A coarse fix whose
 * error radius exceeds its distance cannot say the user is away; an unknown radius can.
 * `shown` is true while the notice shows already.
 */
export function farNoticeDistanceM(
  fix: Coord,
  camera: FestivalCamera,
  accuracyM: number | null | undefined,
  shown = false,
): number | null {
  const distanceM = distanceFromFestivalM(fix, camera);
  if (distanceM === null || distanceM <= FAR_FROM_FESTIVAL_M - (shown ? FAR_SLACK_M : 0)) return null;
  return accuracyM != null && accuracyM > distanceM ? null : distanceM;
}

/** Notice for a fix outside the festival map, e.g. "You're 120.4 km from EDC Orlando, ..." */
export function farFromFestivalCopy(distanceM: number, festivalName?: string | null): string {
  return `You're ${formatDistance(distanceM)} from ${festivalName || 'the festival'}, so the map stays there.`;
}

/** Walk from origin to a stage, against the time left before startMs. */
export interface StageWalk {
  minutes: number;
  late: boolean;
  label: string;
}

export function walkToStage(
  origin: Coord | null,
  stage: Coord | null,
  startMs: number,
  nowMs: number,
): StageWalk | null {
  const minutes = etaMinutes(origin, stage);
  if (minutes === null) return null;
  const minutesLeft = Math.max(0, Math.floor((startMs - nowMs) / 60_000));
  return { minutes, late: minutes > minutesLeft, label: `${minutes} min walk` };
}

/** Metres per screen pixel at a latitude and MapLibre zoom (512 px tiles). */
export function metersPerPixel(latitude: number, zoom: number): number {
  return (40075016.686 * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** zoom);
}

/** What a Nearest tap should do next. */
export type NearestStep =
  | { kind: 'missing'; type: AmenityType }
  | { kind: 'need-fix'; type: AmenityType }
  | { kind: 'go'; type: AmenityType; pin: MapPin };

export function nearestStep(type: AmenityType, amenityPins: readonly MapPin[], self: Coord | null): NearestStep {
  if (!amenityPins.some((p) => p.amenityType === type)) return { kind: 'missing', type };
  if (!self) return { kind: 'need-fix', type };
  const hit = nearestPin(self, amenityPins, (p) => p.amenityType === type);
  return hit ? { kind: 'go', type, pin: hit.pin } : { kind: 'need-fix', type };
}

/** What the map shows the way to: a live peer (`peer:<userId>`), an SOS (`sos:<userId>`) or a fixed place. */
export interface PursueTarget {
  id: string;
  label: string;
  coord: Coord;
}

/**
 * The pursue target at its live position: a peer or SOS follows its latest fix, a fixed place
 * is returned as is. Null when the peer or SOS has no position any more.
 */
export function resolvePursueTarget(
  pursue: PursueTarget | null,
  peers: readonly PeerLocation[],
  sosList: readonly SosEntry[],
): PursueTarget | null {
  if (!pursue) return null;
  if (pursue.id.startsWith('peer:')) {
    const uid = pursue.id.slice('peer:'.length);
    const p = peers.find((x) => x.userId === uid);
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null;
    return { id: pursue.id, label: p.username || pursue.label, coord: { latitude: p.lat, longitude: p.lng } };
  }
  if (pursue.id.startsWith('sos:')) {
    const uid = pursue.id.slice('sos:'.length);
    const s = sosList.find((x) => x.userId === uid);
    if (!s?.position) return null;
    return {
      id: pursue.id,
      label: `${s.username} — SOS`,
      coord: { latitude: s.position.lat, longitude: s.position.lng },
    };
  }
  return pursue;
}

/** Pursue target for a Nearest result. */
export function nearestTarget(step: Extract<NearestStep, { kind: 'go' }>): PursueTarget {
  const { pin, type } = step;
  return {
    id: `amenity:${pin.id}`,
    label: pin.label || humanizeAmenityType(type),
    coord: { latitude: pin.latitude, longitude: pin.longitude },
  };
}

/** Pursue target for a place card's "Show the way". */
export function placeTarget(place: MapPlace): PursueTarget {
  return { id: placeTargetId(place), label: place.name, coord: place.coord };
}

/** Values to prefill the meeting-point form, clamped to meetingPointCreateSchema (label 100, location 200, stageReference 100). */
export function meetingPointPrefill(place: MapPlace): { label: string; location: string; stageReference: string } {
  return {
    label: `Meet at ${place.name}`.slice(0, 100),
    location: place.name.slice(0, 200),
    stageReference: place.kind === 'stage' ? place.name.slice(0, 100) : '',
  };
}

export function meetingPointPrefillSearch(place: MapPlace): MeetingPointPrefillSearch {
  const { label, location, stageReference } = meetingPointPrefill(place);
  return {
    mpLat: place.coord.latitude,
    mpLng: place.coord.longitude,
    mpLabel: label,
    mpLocation: location,
    ...(stageReference ? { mpStage: stageReference } : {}),
  };
}

/** The place a prefill search describes; a stage when it names one, so the form fills the stage reference too. */
export function placeFromMeetingPointPrefill(prefill: MeetingPointPrefillSearch): MapPlace {
  const isStage = !!prefill.mpStage;
  return {
    id: 'prefill',
    kind: isStage ? 'stage' : 'amenity',
    name: prefill.mpLocation,
    kindLabel: isStage ? 'Stage' : 'Place',
    coord: { latitude: prefill.mpLat, longitude: prefill.mpLng },
  };
}

/** The pin behind a place-select or an open card, or null when it is no longer mapped. */
export function findMapPin(kind: MapPlaceKind, id: string, pins: readonly MapPin[]): MapPin | null {
  return pins.find((p) => p.kind === kind && p.id === id) ?? null;
}

/** Pursue bar line for a screen reader, with a fix. */
export function showingWayLabel(label: string, p: Pursuit): string {
  if (p.arrived) return `${ARRIVED_LABEL} at ${label}`;
  return `Showing the way to ${label}, ${p.distanceLabel}${p.compass ? ' ' + p.compass : ''}${p.etaLabel !== '—' ? ', about ' + p.etaLabel + ' walk' : ''}`;
}

/** Compass screen and component copy, so the three states that repeat read the same everywhere. */
export const COMPASS_COPY = {
  title: 'Compass',
  calibrate: 'Move your phone in a figure 8 to calibrate the compass.',
  defaultNote: 'Straight-line direction to a point you saved. Works without signal.',
  gettingBearings: 'Getting your bearings…',
  noCoordsTitle: 'No saved coordinates',
  noCoordsBody: (label: string) =>
    `“${label}” is a text-only meeting point. Re-save it with a captured location to use the compass.`,
  locationOffTitle: 'Location is off',
  permissionTitle: 'Location permission needed',
  servicesOffBody: (label: string, android: boolean) =>
    `Turn on ${android ? 'location' : 'Location Services'} so the compass can point toward “${label}”, then try again.`,
  permissionBody: (label: string) =>
    `The compass needs your location to point toward “${label}”. Enable location access in Settings, then come back and try again.`,
  turnOnLocation: 'Turn on location',
  noFixTitle: 'Can’t get a GPS fix',
  noFixBody: 'Move into the open and try again.',
  noSensorTitle: 'No compass on this device',
  noSensorBody:
    'This device has no compass, so the arrow can’t show which way you’re facing. The distance below is still accurate.',
  arrivedBody: (label: string) => `You’re at “${label}”. The arrow comes back if you walk away.`,
  pointingTo: (label: string) => `Pointing to ${label}`,
  setMeetingPoint: 'Set a meeting point',
  fallbackPeerName: 'your crewmate',
} as const;

export const MAP_COPY = {
  showWay: 'Show the way',
  setMeetingPoint: 'Set as meeting point',
  stageSets: "See this stage's sets",
  groupSets: "See these stages' sets",
  share: 'Share',
  copied: 'Copied',
  copyFailed: 'Could not copy the link.',
  close: 'Close',
  stopShowingWay: 'Stop showing the way',
  showMyLocation: 'Show my location',
  mapCredits: 'Map credits',
  nearest: 'Nearest',
  call911: 'Call 911',
  tryAgain: 'Try again',
  showFestival: 'Show festival',
  showStageOnMap: 'Show stage on map',
  pointMeThere: 'Point me there',
  arrived: ARRIVED_LABEL,
  loading: 'Loading map…',
  loadError: 'The map couldn’t load. Check your connection and try again.',
  unmappedTitle: "This festival isn't mapped yet",
  skipMarkers: 'Skip map markers',
  filterAmenities: 'Filter amenities by category',
  dismiss: 'Dismiss',
  /** "Restrooms" is the only plural type name; the nearest one is a single restroom. */
  nearestWayLabel: (name: string) =>
    `Show the way to the nearest ${name.toLowerCase().replace(/^restrooms$/, 'restroom')}`,
  noMappedMeetingPoints: 'No mapped meeting points yet',
  addLocationToMeetingPoint: 'Add a location to a meeting point to see it here.',
  organizersAddStages: 'Stages and amenities show here once the organizers add them.',
  authoringHint: 'Tap Set location, then tap the map.',
  festivalMapLabel: 'Festival map',
  festivalMapWithPlaces: (festivalName: string) => `${festivalName} map with stages and amenities`,
  crewMapLabel: (liveLocations: boolean, lastSeenLocations: boolean) =>
    `Crew map with meeting points${liveLocations ? ' and live locations' : lastSeenLocations ? ' and last seen locations' : ''}`,
  zonesHeading: 'Zones',
} as const;
