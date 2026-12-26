/**
 * guidePlaces.ts: which place the guide leads to now, from the live data. A target can move, go quiet, end or come back
 * while you walk, and an old link can name one that nobody knows. Pure: the clock comes in.
 */
import { TILE_LABEL, type TileKey } from '@festie/shared/constants/mapCopy';
import { humanizeAmenityType, type Coord } from '@festie/shared/utils';
import { isPerson } from '@festie/shared/utils/guideWords';
import { guideTargets, inNoGoArea, nearestOfType, type GuidePlace, type GuideTargetsInput } from '@festie/shared/utils/guideTargets';
import { nearType, type GuideStart } from './guideRoute';
import type { Lost } from './guideWalk';

export type GuideWorld = Omit<GuideTargetsInput, 'nowMs'> & {
  /** useLiveLocationStore: friends whose position only got too old. */
  lostContact: Readonly<Record<string, string>>;
  /** A finished, archived festival: nothing is left on site, so only people can be new targets. */
  readOnly: boolean;
};

export interface Located {
  place: GuidePlace;
  lost: Lost;
}

/** The key of a point that no place stands on. It is not in the list, so nobody can go back to it. */
export const POINT_KEY = 'point';

/** The words of the map: "First aid" and "Way out". */
export const placeTypeName = (type: string): string => TILE_LABEL[type as TileKey] ?? humanizeAmenityType(type);

const idOf = (key: string): string => key.slice(key.indexOf(':') + 1);

/** The place that you walk to stays a target: a meeting spot does not vanish because its time ran out on the way. */
export function listPlaces({ lostContact: _lostContact, readOnly, ...world }: GuideWorld, currentKey: string | null, nowMs: number): GuidePlace[] {
  const meetingPoints = world.meetingPoints.map((m) => (`mp:${m.id}` === currentKey ? { ...m, expires_at: null } : m));
  const places = guideTargets({ ...world, meetingPoints, nowMs });
  return readOnly ? places.filter((p) => isPerson(p.kind) || p.key === currentKey) : places;
}

/**
 * A friend who still shares, but whose position is too old or missing. Nobody ended that, so nobody may say so. The store
 * moves such a friend from `peers` to `lostContact` a while later.
 */
function isQuiet(world: GuideWorld, id: string, nowMs: number): boolean {
  if (world.blockedUserIds.includes(id)) return false;
  const peer = world.peers[id];
  return id in world.lostContact || (!!peer && !(peer.expiresAt && Date.parse(peer.expiresAt) <= nowMs));
}

function whyLost(world: GuideWorld, key: string, nowMs: number): Lost {
  const id = idOf(key);
  const stillThere =
    (key.startsWith('peer:') && isQuiet(world, id, nowMs))
    || (key.startsWith('sos:') && world.sos.some((s) => s.userId === id))
    || (key.startsWith('mp:') && world.meetingPoints.some((m) => m.id === id));
  return stillThere ? 'no-position' : 'ended';
}

/** Nobody may be led to a place without a position, so nothing reads this one. */
const NOWHERE: Coord = { latitude: NaN, longitude: NaN };

/** A target that has had no position since the guide opened. Null when nobody can say what it is. */
function neverSeen(world: GuideWorld, key: string): GuidePlace | null {
  const id = idOf(key);
  if (key.startsWith('mp:')) {
    const spot = world.meetingPoints.find((m) => m.id === id);
    return spot ? { key, kind: 'meeting-point', name: spot.label.trim() || 'Meeting point', coord: NOWHERE } : null;
  }
  if (!world.selfUserId || id === world.selfUserId) return null;
  const member = world.members.find((m) => m.userId === id);
  const name = member?.name?.trim() || member?.username?.trim();
  if (key.startsWith('sos:')) {
    const call = world.sos.find((s) => s.userId === id);
    return call || name ? { key, kind: 'sos', name: name || call?.username || 'Crew member', coord: NOWHERE } : null;
  }
  return key.startsWith('peer:') ? { key, kind: 'peer', name: name || 'Crew member', coord: NOWHERE } : null;
}

const samePoint = (a: Coord, b: Coord): boolean => a.latitude === b.latitude && a.longitude === b.longitude;

/** The middle of an area with a bay can lie outside it, and old links to an area lead to its middle. */
const isClosedPoint = (world: GuideWorld, coord: Coord): boolean =>
  inNoGoArea(world, coord) || world.zones.some((z) => z.centroid && samePoint(z.centroid, coord) && world.isNoGo?.(z));

/**
 * The target of `start` among `places`. `last` is the answer of the step before, so a target that went away keeps its
 * name and its last spot. Null opens "Where to?".
 */
export function locate(world: GuideWorld, places: readonly GuidePlace[], start: GuideStart, last: GuidePlace | null, self: Coord | null, nowMs: number): Located | null {
  if (!start) return null;
  // The friend whom you walk to sends an SOS: the way leads to the call.
  const friend = last?.key ?? ('key' in start ? start.key : '');
  const call = friend.startsWith('peer:') && places.find((p) => p.key === `sos:${idOf(friend)}`);
  if (call) return { place: call, lost: null };
  // A bare point is looked up again in each step: the link can open before the places and the areas have loaded.
  if (last && last.coord !== NOWHERE && last.key !== POINT_KEY) {
    const now = places.find((p) => p.key === last.key);
    return now ? { place: now, lost: null } : { place: last, lost: whyLost(world, last.key, nowMs) };
  }
  if ('coord' in start) {
    // The old links know only the point. The place on it has the right sign, circle and set.
    const place = places.find((p) => p.kind !== 'peer' && samePoint(p.coord, start.coord));
    if (!place && isClosedPoint(world, start.coord)) return null;
    return { place: place ?? { key: POINT_KEY, kind: 'meeting-point', name: start.name, coord: start.coord }, lost: null };
  }
  const { key } = start;
  const type = nearType(key);
  if (type) {
    const of = places.filter((p) => p.amenityType === type);
    if (!of[0]) return null;
    const nearest = self && nearestOfType(of, type, self);
    return { place: nearest ?? { key, kind: of[0].kind, name: placeTypeName(type), amenityType: type, coord: NOWHERE }, lost: null };
  }
  const place = places.find((p) => p.key === key);
  if (place) return { place, lost: null };
  const unknown = neverSeen(world, key);
  return unknown && { place: unknown, lost: whyLost(world, key, nowMs) };
}
