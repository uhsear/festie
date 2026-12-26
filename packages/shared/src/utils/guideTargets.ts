/**
 * guideTargets.ts: everything a person can be guided to, from data they may already see. Pure: the clock comes in.
 * Import it by its own path (`@festie/shared/utils/guideTargets`); it is not in the barrel, so the start of the web app
 * never loads it.
 *
 * PRIVACY: a friend is a target only while they share. The list keeps no position of its own, so a friend who stops,
 * or whom you block, is gone on the next call.
 */
import { LIVE_LOCATION } from '../constants/config';
import type { AmenityType, CrewMeetingPoint, CrewMember, FestivalDay, FestivalSet, PeerLocation, SosEntry } from '../types/domain';
import { logicalDayEndAt } from './dayOf';
import { artistDisplayName } from './format';
import { nearestPin, type Coord } from './geo';
import { aimAt, type GuideTarget } from './guide';
import { playsToday, type GuideSet } from './guideWords';
import { isPeerStale } from './liveLocation';
import { extractMeetingPointPins, groupStagePins, humanizeAmenityType, type MapPin } from './mapPins';
import type { MapZone } from './mapZones';
import { splitMeetingPoints } from './meetingPoints';
import { nextMeetingOccurrence } from './meetingTime';
import { liveCaller } from './sosSpot';
import { stageNowNext } from './stageNowNext';

export interface GuidePlace extends GuideTarget {
  /** `sos:<userId>`, `mp:<id>`, `peer:<userId>`, `amenity:<id>`, `stage:<id>` or `zone:<id>`. */
  key: string;
  name: string;
  amenityType?: AmenityType;
  /** Age of a live position, or of the SOS call. */
  ageMs?: number;
  /** Accuracy of a person's position, null when their phone sent none. A place has no such field. */
  accuracyM?: number | null;
  /**
   * How long the person can have walked on since the position was taken: give it to positionErrorM(), arrowTrust() and the
   * words. For a live position that is the age. An SOS has it else only when its position is older than the call.
   */
  driftMs?: number;
  /** An SOS whose caller shares: this is where they are now, not where the call came from. */
  live?: true;
  /** True for a person or a meeting spot inside a no-go area. They stay targets, with a warning. */
  noGo?: true;
  /** The set on a stage now, else the next one of this festival day. */
  set?: GuideSet;
}

export interface GuideTargetsInput {
  /** From extractStagePins(), extractAmenityPins() and extractZones(). */
  stagePins: readonly MapPin[];
  amenityPins: readonly MapPin[];
  zones: readonly MapZone[];
  /** True for an area that nobody may enter: it is never a target. */
  isNoGo?: (zone: MapZone) => boolean;
  /** Crew data: empty for a guest. */
  meetingPoints: readonly CrewMeetingPoint[];
  peers: Readonly<Record<string, PeerLocation>>;
  sos: readonly SosEntry[];
  members: readonly Pick<CrewMember, 'userId' | 'name' | 'username'>[];
  selfUserId: string | null;
  blockedUserIds: readonly string[];
  sets: readonly FestivalSet[];
  days: readonly Pick<FestivalDay, 'date'>[];
  timeZone?: string;
  b2bSeparator?: string;
  nowMs: number;
}

/** A meeting this long ago still counts as the next one: people come late. */
const MEET_GRACE_MS = 30 * 60_000;

/** Null for a position that is missing or broken: nothing may lead to it. */
function coordOf(latitude: number | null | undefined, longitude: number | null | undefined): Coord | null {
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude: latitude!, longitude: longitude! } : null;
}

const pinCoord = (p: MapPin): Coord | null => coordOf(p.latitude, p.longitude);

/** The crew's name for a person, as the compass shows it. */
function personName(i: GuideTargetsInput, userId: string, username: string): string {
  const member = i.members.find((m) => m.userId === userId);
  return member?.name?.trim() || member?.username?.trim() || username.trim() || 'Crew member';
}

function ageOf(iso: string | undefined, nowMs: number): number | undefined {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? Math.max(0, nowMs - ms) : undefined;
}

/**
 * The phone sends the SOS at once with its last known position, which can be hours old (useSosRaise). A person who walked
 * for only 15 s since then is already off the line of a sure arrow, so every second counts.
 */
function sosDrift(s: SosEntry): number | undefined {
  const drift = Date.parse(s.raisedAt) - Date.parse(s.position?.capturedAt ?? '');
  return drift > 0 ? drift : undefined;
}

/** From the older of its two times: a fix can be a minute old when it reaches the server. */
function liveAge(p: PeerLocation, nowMs: number): number | undefined {
  const ages = [p.serverAt, p.capturedAt].flatMap((iso) => ageOf(iso, nowMs) ?? []);
  return ages.length ? Math.max(...ages) : undefined;
}

/** Other people's calls, newest first. A block never hides an SOS (useCrewRealtime keeps the same rule). */
function sosTargets(i: GuideTargetsInput): GuidePlace[] {
  const friends = Object.values(i.peers).filter((p) => !i.blockedUserIds.includes(p.userId));
  return [...i.sos]
    .sort((a, b) => (ageOf(a.raisedAt, i.nowMs) ?? 0) - (ageOf(b.raisedAt, i.nowMs) ?? 0))
    .flatMap((s): GuidePlace[] => {
      const live = liveCaller(s, friends, i.nowMs);
      const spot = live ?? s.position;
      const coord = coordOf(spot?.lat, spot?.lng);
      if (!coord || s.userId === i.selfUserId) return [];
      const ageMs = live ? liveAge(live, i.nowMs) : ageOf(s.raisedAt, i.nowMs);
      return [{
        key: `sos:${s.userId}`,
        kind: 'sos',
        name: personName(i, s.userId, s.username),
        coord,
        ageMs,
        accuracyM: spot?.accuracy ?? null,
        driftMs: live ? ageMs : sosDrift(s),
        ...(live ? { live: true } : {}),
      }];
    });
}

/** Meeting spots with a place: the next one by time first, then the ones without a time or long over. */
function meetTargets(i: GuideTargetsInput): GuidePlace[] {
  const from = i.nowMs - MEET_GRACE_MS;
  const startOf = (m: CrewMeetingPoint) => {
    const ms = nextMeetingOccurrence(m.meet_at, m.recurs_daily, i.days, new Date(from), i.timeZone)?.ms ?? NaN;
    return ms >= from ? ms : Infinity;
  };
  const live = splitMeetingPoints(i.meetingPoints, [], i.nowMs)
    .current.map((m) => ({ m, at: startOf(m) }))
    // Infinity - Infinity is NaN, so compare instead of subtract.
    .sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? -1 : 1))
    .map(({ m }) => m);
  return extractMeetingPointPins(live).map((p) => ({
    key: `mp:${p.id}`,
    kind: 'meeting-point',
    name: p.label.trim() || 'Meeting point',
    coord: { latitude: p.latitude, longitude: p.longitude },
  }));
}

/** Friends who share now, by name. Without a readable time the words could not say how old the position is. */
function peerTargets(i: GuideTargetsInput): GuidePlace[] {
  return Object.values(i.peers)
    .flatMap((p): GuidePlace[] => {
      const coord = coordOf(p.lat, p.lng);
      const serverAgeMs = ageOf(p.serverAt, i.nowMs);
      const over = !!p.expiresAt && Date.parse(p.expiresAt) <= i.nowMs;
      if (!coord || serverAgeMs === undefined || over || isPeerStale(p.serverAt, i.nowMs, LIVE_LOCATION.STALE_MS)) return [];
      if (p.userId === i.selfUserId || i.blockedUserIds.includes(p.userId)) return [];
      const ageMs = liveAge(p, i.nowMs);
      const name = personName(i, p.userId, p.username);
      return [{ key: `peer:${p.userId}`, kind: 'peer', name, coord, ageMs, accuracyM: p.accuracy ?? null, driftMs: ageMs }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function placeTargets(i: GuideTargetsInput): GuidePlace[] {
  return i.amenityPins.flatMap((p): GuidePlace[] => {
    const coord = pinCoord(p);
    if (!coord) return [];
    const gate = p.amenityType === 'entrance' || p.amenityType === 'exit';
    return [{
      key: `amenity:${p.id}`,
      kind: gate ? 'gate' : 'amenity',
      name: p.label.trim() || humanizeAmenityType(p.amenityType ?? ''),
      coord,
      amenityType: p.amenityType,
    }];
  });
}

function stageSet(i: GuideTargetsInput, stageId: string, dayEndMs: number | null): GuideSet | undefined {
  const { now, next } = stageNowNext({ stageId, sets: [...i.sets], days: i.days, nowMs: i.nowMs, timeZone: i.timeZone });
  const hit = now ?? next;
  if (!hit || !(hit.set.displayName || hit.set.artist || hit.set.artists?.length)) return undefined;
  const set = { artist: artistDisplayName(hit.set, i.b2bSeparator), startMs: hit.start, endMs: hit.end };
  return playsToday(set, i.nowMs, dayEndMs) ? set : undefined;
}

/** Stages on exactly one point share a placeholder from before the site plan, so they have no position yet. */
function stageTargets(i: GuideTargetsInput): GuidePlace[] {
  const dayEndMs = logicalDayEndAt(i.days, i.nowMs, i.timeZone);
  return groupStagePins(i.stagePins.filter(pinCoord)).placed.map((p) => {
    const set = stageSet(i, p.id, dayEndMs);
    return {
      key: `stage:${p.id}`,
      kind: 'stage',
      name: p.label.trim() || 'Stage',
      coord: { latitude: p.latitude, longitude: p.longitude },
      ...(set ? { set } : {}),
    };
  });
}

function zoneTargets(i: GuideTargetsInput): GuidePlace[] {
  return i.zones.flatMap((z): GuidePlace[] =>
    z.centroid && !i.isNoGo?.(z) ? [{ key: `zone:${z.id}`, kind: 'zone', name: z.label.trim() || 'Area', coord: z.centroid, rings: z.rings }] : [],
  );
}

/** Someone whose position moves with them: a friend, or the caller of an SOS who shares. */
export const isMoving = (place: Pick<GuidePlace, 'kind' | 'live'>): boolean => place.kind === 'peer' || !!place.live;

/** The key of guideTargets() for the target of a "Guide me" button on the map: placeTarget() names places in its own way. */
export const guideKey = (targetId: string): string => targetId.replace(/^place:meeting-point:/, 'mp:').replace(/^place:/, '');

/** True for a point anywhere inside an area that nobody may enter. A hole in the area is outside it. */
export function inNoGoArea({ zones, isNoGo }: Pick<GuideTargetsInput, 'zones' | 'isNoGo'>, coord: Coord): boolean {
  return zones.some((z) => !!isNoGo?.(z) && aimAt({ kind: 'zone', coord, rings: z.rings }, coord).inside);
}

/** SOS first, then the crew, the places, the stages and the areas. Every target has a position. */
export function guideTargets(input: GuideTargetsInput): GuidePlace[] {
  const crew = [sosTargets, meetTargets, peerTargets]
    .flatMap((list) => list(input))
    .map((p): GuidePlace => (inNoGoArea(input, p.coord) ? { ...p, noGo: true } : p));
  return [...crew, ...[placeTargets, stageTargets, zoneTargets].flatMap((list) => list(input))];
}

/** The nearest mapped place of a type. Ask one time, at the tap: the target must not jump while you walk. */
export function nearestOfType(targets: readonly GuidePlace[], type: AmenityType, self: Coord | null): GuidePlace | null {
  const pins = targets.filter((t) => t.amenityType === type).map((target) => ({ ...target.coord, target }));
  return nearestPin(self, pins)?.pin.target ?? null;
}
