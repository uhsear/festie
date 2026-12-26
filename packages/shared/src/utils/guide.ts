/**
 * guide.ts: where to point, how sure the arrow is, when the user has arrived, and what the hand feels.
 * Pure: no platform import, no clock, no React. Import it by its own path (`@festie/shared/utils/guide`); it is not in
 * the barrel, so the start of the web app never loads it.
 */
import { LIVE_LOCATION } from '../constants/config';
import type { HapticKind } from './haptics';
import { bearing, haversineDistance, WALK_SPEED_M_PER_S, type Coord } from './geo';

export type GuideKind = 'meeting-point' | 'peer' | 'sos' | 'amenity' | 'gate' | 'stage' | 'zone';

export interface GuideTarget {
  kind: GuideKind;
  /** The pin. For a zone its centroid, used only when `rings` has no usable edge. */
  coord: Coord;
  /** A zone's polygon in GeoJSON [lng, lat] order, outer ring first (MapZone.rings). */
  rings?: [number, number][][];
}

export interface Aim {
  /** The point the arrow aims at. */
  coord: Coord;
  distanceM: number;
  /** Degrees clockwise from true north, NaN when inside a zone. */
  bearingDeg: number;
  /** Only a zone can contain the user. */
  inside: boolean;
}

/**
 * Closer than this counts as "here". A stage pin stands on the stage and the crowd stops people well before it.
 * An SOS stays small: the arrow must keep helping until the person is in sight.
 */
export const ARRIVE_M: Record<GuideKind, number> = {
  'meeting-point': 15,
  amenity: 15,
  peer: 15,
  sos: 10,
  gate: 20,
  stage: 40,
  zone: 0,
};

/** The flag plants at places. Never for a person or an SOS. */
export function plantsFlag(kind: GuideKind): boolean {
  return kind !== 'peer' && kind !== 'sos';
}

const M_PER_DEG = 111_195;
const DEG = 180 / Math.PI;

/** A longitude, or the short way between two of them across the date line, in [-180, 180). */
const wrapLng = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180;

/** Metres east and north of `from`. Flat-earth: the error is under 0.1% inside a festival. */
function toLocal(from: Coord, [lng, lat]: [number, number]): [number, number] {
  const k = Math.cos(from.latitude / DEG);
  return [wrapLng(lng - from.longitude) * M_PER_DEG * k, (lat - from.latitude) * M_PER_DEG];
}

function nearestOnSegment(a: [number, number], b: [number, number]): [number, number] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, -(a[0] * dx + a[1] * dy) / len2));
  return [a[0] + t * dx, a[1] + t * dy];
}

/** Aim at the pin, or at the nearest edge of a zone. Inside a hole of a zone the user is outside it. */
export function aimAt(target: GuideTarget, self: Coord): Aim {
  let best: [number, number] | null = null;
  let bestD = Infinity;
  let inside = false;
  for (const ring of target.rings ?? []) {
    const pts = ring.map((p) => toLocal(self, p));
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if (a[1] > 0 !== b[1] > 0 && 0 < a[0] - (a[1] * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside;
      const p = nearestOnSegment(a, b);
      const d = Math.hypot(p[0], p[1]);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
  }
  if (!best) {
    return { coord: target.coord, distanceM: haversineDistance(self, target.coord), bearingDeg: bearing(self, target.coord), inside: false };
  }
  const coord = {
    latitude: self.latitude + best[1] / M_PER_DEG,
    longitude: wrapLng(self.longitude + best[0] / (M_PER_DEG * Math.cos(self.latitude / DEG))),
  };
  return inside
    ? { coord: self, distanceM: 0, bearingDeg: NaN, inside: true }
    // Measured on the sphere like every other target: "You’re 60 mi away" is far outside the flat part.
    : { coord, distanceM: haversineDistance(self, coord), bearingDeg: bearing(self, coord), inside: false };
}

/** What an unknown accuracy counts as. */
const UNKNOWN_ACCURACY_M = 100;

/** A person can have walked this far from an old position: all of LIVE_LOCATION.STALE_MS at walking speed. */
const MAX_DRIFT_M = 150;

/**
 * How far wrong the distance to the target can be, in metres. An old position is worth less: people move.
 * `targetAccuracyM` and `targetDriftMs` are GuidePlace.accuracyM and GuidePlace.driftMs. A fixed place has neither; null
 * is a person whose phone sent no accuracy. Leave the drift out for stepArrival() and nextCue(): you can still reach the
 * spot when the person has left it.
 */
export function positionErrorM(selfAccuracyM: number | null, selfAgeMs: number, targetAccuracyM: number | null = 0, targetDriftMs = 0): number {
  const walkedM = (ms: number) => (Math.max(0, ms) / 1000) * WALK_SPEED_M_PER_S;
  const self = (selfAccuracyM ?? UNKNOWN_ACCURACY_M) + walkedM(selfAgeMs - 5000);
  // From the first second: a friend who went silent while walking is that far from the spot.
  const other = (targetAccuracyM ?? UNKNOWN_ACCURACY_M) + Math.min(MAX_DRIFT_M, walkedM(targetDriftMs));
  return Math.hypot(self, other);
}

/** A position that is off by more than this is an area, not a spot. Nobody is "close" to it. */
export const MAX_CLOSE_ERROR_M = 100;

/** A person whose position is only an area, or can be one because their phone sent no accuracy. A place has none: undefined or 0. */
export const isRoughSpot = (targetAccuracyM: number | null | undefined): boolean =>
  targetAccuracyM === null || (targetAccuracyM ?? 0) > MAX_CLOSE_ERROR_M;

/** sure: a solid arrow. rough: a hollow arrow in a wide fan. none: no direction at all, only words and the distance. */
export type Trust = 'sure' | 'rough' | 'none';

const SURE_DEG = 25;
const ROUGH_DEG = 55;
/** Your own fix is old after this: the arrow goes hollow, the distance says "about", the arrival time goes away. */
export const OLD_FIX_MS = 10_000;
/** After this the user can be anywhere: no arrow. */
export const DEAD_FIX_MS = 90_000;

/** A fix wider than this never makes an arrival, whatever the radius: bad data must not make it easier. */
const MAX_ARRIVE_ERROR_M = 25;
/** As close as a usable fix can tell. The direction ends here, and at the edge of an area the arrival is a few steps away. */
const atTheSpot = (distanceM: number, errorM: number): boolean => distanceM <= errorM && errorM <= MAX_ARRIVE_ERROR_M;

/**
 * Trust from the heading error and from what the GPS error does to the bearing at this distance. `targetDriftMs` and
 * `targetAccuracyM` are GuidePlace.driftMs and GuidePlace.accuracyM. `cause` is null when nothing is wrong: you stand at
 * the target, so there is no direction to it.
 */
export function arrowTrust(
  prev: Trust,
  headingErrDeg: number | null,
  distanceM: number,
  errorM: number,
  selfAgeMs = 0,
  targetDriftMs = 0,
  targetAccuracyM: number | null = 0,
): { trust: Trust; errDeg: number; cause: 'gps' | 'compass' | null } {
  if (!Number.isFinite(distanceM) || selfAgeMs > DEAD_FIX_MS) return { trust: 'none', errDeg: 180, cause: headingErrDeg === null ? 'compass' : 'gps' };
  if (distanceM <= 0) return { trust: 'none', errDeg: 180, cause: atTheSpot(distanceM, errorM) ? null : 'gps' };
  if (headingErrDeg === null) return { trust: 'none', errDeg: 180, cause: 'compass' };
  // The app drops a friend who is silent for this long. An SOS keeps its old position, but no arrow to it is sure.
  // The same for a person whose position is only an area, however far away: the words must say so.
  const neverSure = selfAgeMs > OLD_FIX_MS || targetDriftMs > LIVE_LOCATION.STALE_MS || isRoughSpot(targetAccuracyM);
  const gpsDeg = Math.atan2(errorM, distanceM) * DEG;
  const errDeg = Math.hypot(headingErrDeg, gpsDeg);
  const cause = gpsDeg > headingErrDeg || neverSure ? 'gps' : 'compass';
  // A step up needs 5 degrees more than a step down, so the arrow does not flicker at the limit.
  if (!neverSure && errDeg <= (prev === 'sure' ? SURE_DEG + 5 : SURE_DEG)) return { trust: 'sure', errDeg, cause };
  if (errDeg <= (prev === 'none' ? ROUGH_DEG : ROUGH_DEG + 5)) return { trust: 'rough', errDeg, cause };
  return { trust: 'none', errDeg, cause: cause === 'gps' && !neverSure && atTheSpot(distanceM, errorM) ? null : cause };
}

/** near: the GPS error is as big as the distance. Show the circle and say "look around", because no arrow is honest there. */
export type Phase = 'far' | 'near' | 'here';

export interface Arrival {
  phase: Phase;
  /** Since when every fix was inside the radius, or null. */
  insideSince: number | null;
  /** Since when every fix was clearly outside after an arrival, or null. */
  outsideSince: number | null;
}

export const START_ARRIVAL: Arrival = { phase: 'far', insideSince: null, outsideSince: null };

const DWELL_MS = 2_000;
const LEAVE_MS = 4_000;
/** A circle that already shows stays up to this error. */
const KEEP_CLOSE_ERROR_M = 115;

/**
 * One step per fix. In: inside the radius for 2 s, with a fix that is good enough to know it.
 * Out: clearly outside for 4 s, so GPS noise at the edge does not switch it off and on.
 */
export function stepArrival(prev: Arrival, kind: GuideKind, aim: Aim, errorM: number, t: number): Arrival {
  const radius = ARRIVE_M[kind];
  const d = aim.distanceM;
  if (!Number.isFinite(d)) return prev;
  // A clock that was set back must not hold the arrival until it has caught up.
  const since = (at: number | null) => Math.min(at ?? t, t);
  if (prev.phase === 'here') {
    const out = d > Math.max(radius * 1.6, radius + 10) + Math.min(errorM, 30);
    const outsideSince = out ? since(prev.outsideSince) : null;
    return outsideSince !== null && t - outsideSince >= LEAVE_MS
      ? START_ARRIVAL
      : { ...prev, outsideSince };
  }
  // GPS error wanders too slowly to wait it out, so a wider fix must be closer instead.
  const enterM = Math.max(radius / 2, radius - Math.max(0, errorM - 10) / 2);
  const inside = (aim.inside || (radius > 0 && d <= enterM)) && errorM <= MAX_ARRIVE_ERROR_M;
  if (inside) {
    const insideSince = since(prev.insideSince);
    return { phase: t - insideSince >= DWELL_MS ? 'here' : prev.phase, insideSince, outsideSince: null };
  }
  // With a good fix the arrow leads all the way in, so there is no circle. An SOS from a phone with approximate location
  // is off by kilometres: that circle would say "You’re close" to someone who is far away.
  // Once it shows, every limit is wider: the accuracy that a phone reports changes with each fix, and the word must not.
  const was = prev.phase === 'near';
  const circle = errorM > (was ? 10 : 12) && errorM <= (was ? KEEP_CLOSE_ERROR_M : MAX_CLOSE_ERROR_M);
  const nearM = circle ? Math.max(radius, errorM) * (was ? 1.3 : 1) : 0;
  return { phase: d <= nearM ? 'near' : 'far', insideSince: null, outsideSince: null };
}

/**
 * On course: the arrow points at the target. A wide target has a wide door, and so has a rough arrow, because the
 * door may never be narrower than what the phone can know. A sure arrow has 12 to 16 degrees, so a full disc never
 * holds an arrow that clearly leans.
 */
export function courseDoor(errDeg: number, distanceM: number, kind: GuideKind): number {
  const width = Math.atan2(ARRIVE_M[kind], Math.max(1, distanceM)) * DEG;
  return Math.max(Math.min(16, Math.max(12, width)), Math.min(30, errDeg * 0.5));
}

/** Off course needs this much more than on course. */
const LEAVE_DEG = 6;

export function onCourse(prev: boolean, offDeg: number, door: number): boolean {
  return Number.isFinite(offDeg) && Math.abs(offDeg) <= (prev ? door + LEAVE_DEG : door);
}

/**
 * face: the phone now points at the target. Then silence.
 * drift: you were on course and are not any more.
 * beat: on course and close; the beats come closer together.
 * look: the hand cannot guide any more, so look at the screen.
 * arrive: one time per guide, after a walk in from outside.
 */
export type Cue = 'face' | 'drift' | 'beat' | 'look' | 'arrive';

/** The kinds of useHaptics each cue plays, and the wait before each. `heavy` stays for SOS. */
export const CUE_HAPTICS: Record<Cue, { kind: Exclude<HapticKind, 'heavy'>; atMs: number }[]> = {
  face: [{ kind: 'light', atMs: 0 }],
  drift: [{ kind: 'light', atMs: 0 }, { kind: 'light', atMs: 140 }],
  beat: [{ kind: 'selection', atMs: 0 }],
  look: [{ kind: 'warning', atMs: 0 }],
  arrive: [{ kind: 'success', atMs: 0 }],
};

export interface CueState {
  on: boolean;
  onSince: number;
  offSince: number;
  lastCue: number;
  faceAt: number;
  lookAt: number;
  /** The user has been on course for a while, so losing it is news. */
  held: boolean;
  /** The hand has guided at least once, so the end of that is news. */
  guided: boolean;
  noneSince: number | null;
  /** The first known distance could not tell you from the spot. Null before it. */
  onSpot: boolean | null;
  /** A fix was clearly outside the radius: only a walk in is an arrival. */
  outside: boolean;
  /** The arrival pulse played. */
  arrived: boolean;
}

export const START_CUES: CueState = {
  on: false, onSince: 0, offSince: 0, lastCue: -1e9, faceAt: -1e9, lookAt: -1e9, held: false, guided: false, noneSince: null, onSpot: null, outside: false, arrived: false,
};

const BEAT_FROM_M = 60;
const BEAT_FAR_MS = 4_000;
const BEAT_NEAR_MS = 700;

/** Time between two beats: nothing beyond 60 m from the radius, then 4 s down to 0.7 s at the radius. */
export function beatEveryMs(distanceM: number, kind: GuideKind): number | null {
  const radius = ARRIVE_M[kind];
  if (!(distanceM <= radius + BEAT_FROM_M)) return null;
  const f = Math.min(1, Math.max(0, (distanceM - radius) / BEAT_FROM_M));
  return Math.round(BEAT_NEAR_MS + (BEAT_FAR_MS - BEAT_NEAR_MS) * f);
}

/** Without a direction for this long, the hand says so. */
const LOOK_AFTER_MS = 1_500;
/** At the edge of an area the direction ends a few steps before the arrival. That is no news, unless you stay there. */
const LOOK_AT_EDGE_MS = 10_000;

/** At most one cue per step. `errorM` is the one that stepArrival() got. */
export function nextCue(
  prev: CueState,
  now: { t: number; onCourse: boolean; distanceM: number; errorM: number; kind: GuideKind; trust: Trust; phase: Phase },
): { state: CueState; cue: Cue | null } {
  const { t, trust, phase, distanceM, errorM } = now;
  // As in nextLine(): a clock that was set back must not silence the hand until it has caught up.
  const s: CueState = {
    ...prev,
    onSince: Math.min(prev.onSince, t),
    offSince: Math.min(prev.offSince, t),
    lastCue: Math.min(prev.lastCue, t),
    faceAt: Math.min(prev.faceAt, t),
    lookAt: Math.min(prev.lookAt, t),
    noneSince: prev.noneSince === null ? null : Math.min(prev.noneSince, t),
  };
  // The circle has no direction either, so the hand is quiet there.
  const blind = trust === 'none' || phase === 'near';
  const noneSince = blind && phase !== 'here' ? (s.noneSince ?? t) : null;
  // In a pocket each step can hide the direction for a moment. That is no news, so what the hand said stays.
  const blink = noneSince !== null && t - noneSince < LOOK_AFTER_MS;
  const on = blink ? s.on : now.onCourse && !blind;
  // One fix in three is worse than the accuracy it reports. So a guide that starts on the spot needs twice the error to
  // count as a walk away from it. A guide that starts outside does not: there the pulse is all that eyes up can get.
  const spotM = ARRIVE_M[now.kind] + errorM;
  const onSpot = s.onSpot ?? (Number.isFinite(distanceM) ? distanceM <= spotM : null);
  const next: CueState = {
    ...s,
    onSpot,
    on,
    onSince: on && !s.on ? t : s.onSince,
    offSince: !on && s.on ? t : s.offSince,
    noneSince,
    outside: s.outside || (phase !== 'here' && distanceM > (onSpot ? spotM + errorM : spotM)),
  };
  const play = (cue: Cue) => ({ state: { ...next, lastCue: t }, cue });
  if (phase === 'here') {
    next.held = false;
    const first = next.outside && !s.arrived;
    next.arrived = s.arrived || first;
    return first ? play('arrive') : { state: next, cue: null };
  }
  if (on && t - next.onSince >= 2_000) next.held = true;
  if (next.noneSince !== null) {
    if (!blink) next.held = false;
    const arriving = phase === 'far' && atTheSpot(distanceM, errorM);
    if (next.guided && t - next.noneSince >= (arriving ? LOOK_AT_EDGE_MS : LOOK_AFTER_MS) && t - s.lookAt >= 20_000) {
      next.guided = false;
      next.lookAt = t;
      return play('look');
    }
    return { state: next, cue: null };
  }
  if (!on && next.held && t - next.offSince >= 1_500) {
    next.held = false;
    return play('drift');
  }
  if (on && !s.on && !next.held && t - s.faceAt >= 1_000) {
    next.faceAt = t;
    next.guided = true;
    return play('face');
  }
  const every = on ? beatEveryMs(distanceM, now.kind) : null;
  if (every !== null && t - s.lastCue >= every) return play('beat');
  return { state: next, cue: null };
}

export interface GuidePower {
  /** expo-location watchPositionAsync options. `highest` and `high` are Location.Accuracy names. */
  accuracy: 'highest' | 'high';
  timeInterval: number;
  distanceInterval: number;
  /** useAnimatedSensor interval in ms. */
  attitudeMs: number;
  keepAwake: boolean;
}

export const NEAR_POWER_M = 300;
/** The screen may sleep after this long without a turn or a step. */
export const IDLE_SLEEP_MS = 60_000;

/**
 * What to switch on. Null means everything off: app in the background or guiding ended.
 * Never `balanced`: on iOS that is a 100 m class and guides to the wrong place.
 * distanceInterval 0 near the target: otherwise a user who stands still gets no fix and looks lost.
 */
export function guidePower(now: { active: boolean; distanceM: number; lowPower: boolean; phase: Phase; idleMs: number }): GuidePower | null {
  if (!now.active) return null;
  const keepAwake = now.idleMs < (now.phase === 'here' ? 20_000 : IDLE_SLEEP_MS);
  const attitudeMs = now.lowPower ? 30 : 10;
  if (now.distanceM > NEAR_POWER_M) {
    return { accuracy: 'high', timeInterval: now.lowPower ? 5000 : 3000, distanceInterval: 5, attitudeMs, keepAwake };
  }
  return { accuracy: now.lowPower ? 'high' : 'highest', timeInterval: now.lowPower ? 2000 : 1000, distanceInterval: 0, attitudeMs, keepAwake };
}

/** False for a fix that cannot be used: too wide, no position in it, or a jump that nobody can walk. */
export function acceptFix(
  prev: { coord: Coord; accuracyM: number; t: number } | null,
  next: { coord: Coord; accuracyM: number | null; t: number },
): boolean {
  if (next.accuracyM === null || !(next.accuracyM >= 0 && next.accuracyM <= 100)) return false;
  if (!Number.isFinite(next.coord.latitude) || !Number.isFinite(next.coord.longitude)) return false;
  // Also when the clock was set back: then nobody knows how long the walk was.
  if (!prev || Math.abs(next.t - prev.t) > 15_000) return true;
  const canMoveM = 8 * Math.max(1, (next.t - prev.t) / 1000) + prev.accuracyM + next.accuracyM;
  return haversineDistance(prev.coord, next.coord) <= canMoveM;
}

/**
 * The angle to draw. On course the arrow stands dead straight, and it leaves that rest without a step, so it neither
 * trembles nor jumps. `door` is courseDoor(). Beyond the door the drawn angle is the real angle.
 */
export function settle(offDeg: number, door: number): number {
  'worklet';
  const a = Math.abs(offDeg);
  const from = door * 0.55;
  const to = door + LEAVE_DEG;
  if (a <= from) return 0;
  if (a >= to) return offDeg;
  return Math.sign(offDeg) * ((a - from) / (to - from)) * to;
}
