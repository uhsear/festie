/**
 * guideWalk.ts: one step of "Guide me". It takes what the phone knows now and gives what to show, where to point and what
 * the hand feels. Pure: useGuide() has the clock, the sensors and the stores.
 */
import { LIVE_LOCATION } from '@festie/shared/constants';
import { farNoticeDistanceM, haversineDistance, type Coord } from '@festie/shared/utils';
import {
  aimAt, arrowTrust, courseDoor, nextCue, onCourse, positionErrorM, settle, START_ARRIVAL, START_CUES, stepArrival,
  type Aim, type Arrival, type Cue, type CueState, type Trust,
} from '@festie/shared/utils/guide';
import { isMoving, type GuidePlace } from '@festie/shared/utils/guideTargets';
import {
  cardinalFor, holdDistance, setLine, setTiming, timingLine, troubleFor, turnFor, type GuideFacts, type Turn, type Units,
} from '@festie/shared/utils/guideWords';
import type { GuidePanelView } from '../components/guide/GuidePanel';
import type { Facing, GuideFix, GuideLocation } from '../hooks/useGuideSensors';
import { wrap180 } from './heading';

/** Why the target has no position: it is over, or only the position is missing. */
export type Lost = 'ended' | 'no-position' | null;

export interface GuideInput {
  t: number;
  /** With its ages at `t`: see placeAt(). While it is lost, the last one. */
  place: GuidePlace;
  lost: Lost;
  location: GuideLocation;
  fix: GuideFix | null;
  /** positionAt(fix, t). */
  self: Coord | null;
  /** From true north, null when no arrow can be right. */
  headingDeg: number | null;
  facing: Facing;
  units: Units;
  /** logicalDayEndAt(). */
  dayEndMs: number | null;
  clock: (ms: number) => string;
}

export interface GuideWalk {
  view: GuidePanelView;
  /** Where the target stood in the last step that had a position. */
  target: Coord;
  self: Coord | null;
  fixT: number;
  arrival: Arrival;
  trust: Trust;
  onCourse: boolean;
  cues: CueState;
  turn: Turn;
  cardinal: string | null;
  shownM: number;
  /** For the drawings. The bearing is NaN without a direction. */
  bearingDeg: number;
  distanceM: number;
  doorDeg: number;
  spreadDeg: number;
  /** The angle at which the arrow stands. */
  drawnDeg: number;
  /** The last direction that the phone knew, null once it is too old to stand in for a new one. */
  seen: { headingDeg: number; facing: Facing; t: number } | null;
  /** The circle of "You're close" in metres, as wide as its words say. */
  circleM: number;
  /** Set while you are here. `walkedIn` plays the arrival. A message in between ends it, so the flag never lands twice. */
  arrived: { walkedIn: boolean; fromDeg: number; wasOnCourse: boolean } | null;
  /** The pulse of this step. */
  cue: Cue | null;
}

/** Another place is another guide: it starts here, so it can arrive again. */
export const startWalk = (place: GuidePlace): GuideWalk => ({
  view: { state: 'finding', kind: place.kind, name: place.name },
  target: place.coord,
  self: null,
  fixT: -Infinity,
  arrival: START_ARRIVAL,
  trust: 'none',
  onCourse: false,
  cues: START_CUES,
  turn: 'ahead',
  cardinal: null,
  shownM: Infinity,
  bearingDeg: NaN,
  distanceM: NaN,
  doorDeg: 12,
  spreadDeg: 180,
  drawnDeg: 0,
  seen: null,
  circleM: NaN,
  arrived: null,
  cue: null,
});

/** The ages of a target go on between two updates of the list. Who shares can have walked on since, another SOS keeps its spot. */
export function placeAt(place: GuidePlace, atMs: number, t: number): GuidePlace {
  const since = Math.max(0, t - atMs);
  return {
    ...place,
    ...(place.ageMs === undefined ? {} : { ageMs: place.ageMs + since }),
    ...(isMoving(place) && place.driftMs !== undefined ? { driftMs: place.driftMs + since } : {}),
  };
}

/** Every state without a position of the target or of the user, else null. */
function messageView({ place: { kind, name }, lost, location, self }: GuideInput): GuidePanelView | null {
  if (lost) return kind === 'meeting-point' && lost === 'no-position' ? { state: 'no-spot', name } : { state: 'gone', kind, name, onlyPosition: lost === 'no-position' };
  switch (location) {
    case 'denied':
      return { state: 'no-permission', kind, name };
    case 'services-off':
      return { state: 'location-off', kind, name };
    case 'precise-off':
    case 'no-fix':
      return { state: location };
    default:
      return self ? null : { state: 'finding', kind, name };
  }
}

/** Back below this, so the edge of "far away" does not flicker. */
const FAR_AGAIN_M = 2_900;

function farM(wasFar: boolean, self: Coord, aim: Aim, errorM: number): number | null {
  const away = farNoticeDistanceM(self, { center: aim.coord, bounds: null }, errorM);
  return away ?? (wasFar && aim.distanceM > FAR_AGAIN_M && errorM <= aim.distanceM ? aim.distanceM : null);
}

/** What the GPS knows in this step. `errorM` is about the spot, `driftedM` about the person, who can have left it. */
interface Position {
  aim: Aim;
  fixAgeMs: number;
  errorM: number;
  driftedM: number;
}

/**
 * Only a new position, of you or of the target, makes an arrival. Time alone can end one: your own position got too old.
 * A place or an SOS at a new spot is a new walk. Who shares moves all the time.
 */
function stepPosition(prev: GuideWalk, now: GuideInput, { aim, errorM }: Position): Pick<GuideWalk, 'arrival' | 'cues' | 'arrived'> {
  const { place, fix, t } = now;
  const shiftM = haversineDistance(prev.target, place.coord);
  const jumped = !isMoving(place) && shiftM > errorM;
  const from = jumped ? START_ARRIVAL : prev.arrival;
  const next = stepArrival(from, place.kind, aim, errorM, t);
  const ended = from.phase !== 'far' && next.phase === 'far';
  return {
    arrival: fix?.t !== prev.fixT || shiftM > 0 || ended ? next : from,
    cues: jumped ? START_CUES : prev.cues,
    arrived: jumped ? null : prev.arrived,
  };
}

/** A hip or a pocket can hide the direction at each step. The last one stands in for this long. */
const HOLD_MS = 1_500;

/** The direction of this step, or the last one through a short loss. So the words, the arrow and the hand stay calm. */
function holdDirection({ seen }: GuideWalk, { headingDeg, facing, t }: GuideInput): Pick<GuideInput, 'headingDeg' | 'facing'> & Pick<GuideWalk, 'seen'> {
  const last = seen && t >= seen.t && t - seen.t < HOLD_MS ? seen : null;
  if (headingDeg === null) return { headingDeg: last && last.headingDeg, facing: last?.facing ?? facing, seen: last };
  // React hears of the facing up to a third of a second after the heading.
  const known = facing.errDeg === null && last ? last.facing : facing;
  return { headingDeg, facing: known, seen: known.errDeg === null ? null : { headingDeg, facing: known, t } };
}

/** Which way, and how sure. */
function stepDirection(prev: GuideWalk, { place, headingDeg, facing }: GuideInput, { aim, fixAgeMs, driftedM }: Position, far: boolean) {
  const errDeg = headingDeg === null ? null : facing.errDeg;
  const { trust, errDeg: spreadDeg, cause } = arrowTrust(prev.trust, errDeg, aim.distanceM, driftedM, fixAgeMs, place.driftMs, place.accuracyM);
  const doorDeg = courseDoor(spreadDeg, aim.distanceM, place.kind);
  const offDeg = headingDeg === null ? NaN : wrap180(aim.bearingDeg - headingDeg);
  const known = Number.isFinite(offDeg);
  const on = known && far && trust !== 'none' && onCourse(prev.onCourse, offDeg, doorDeg);
  return {
    cause,
    trust,
    spreadDeg,
    doorDeg,
    onCourse: on,
    turn: known ? turnFor(prev.turn, offDeg, on) : prev.turn,
    cardinal: cardinalFor(prev.cardinal, aim.bearingDeg),
    bearingDeg: aim.bearingDeg,
    drawnDeg: known ? settle(offDeg, doorDeg) : 0,
  };
}

function factsOf(walk: Pick<GuideWalk, 'trust' | 'turn' | 'cardinal' | 'shownM'>, now: GuideInput, { aim, fixAgeMs, errorM, driftedM }: Position, cause: 'gps' | 'compass' | null): GuideFacts {
  const { place, facing, units, dayEndMs, clock, t } = now;
  const { trust, turn, cardinal, shownM } = walk;
  const timing = place.set ? setTiming(aim.distanceM, t, place.set, dayEndMs) : null;
  const trouble = troubleFor({
    trust, cause, fixAgeMs, usable: facing.usable, source: facing.source, hasCompass: facing.hasCompass, level: facing.level,
    selfErrorM: errorM, targetErrorM: driftedM, targetAccuracyM: place.accuracyM,
  });
  return {
    kind: place.kind, name: place.name, trust, turn, cardinal, distanceM: shownM, errorM, trouble, fixAgeMs, units,
    targetAgeMs: place.ageMs, targetDriftMs: place.driftMs, targetLive: place.live, targetAccuracyM: place.accuracyM, noGo: place.noGo,
    timing: timing && place.set ? timingLine(place.set, timing, clock) : null,
    timingWarn: timing?.state === 'tight' || timing?.state === 'late',
  };
}

export function stepGuide(prev: GuideWalk, now: GuideInput): GuideWalk {
  const { place, fix, self, t, units } = now;
  const quiet: GuideWalk = { ...prev, self, cue: null, onCourse: false, arrived: prev.arrived && { ...prev.arrived, walkedIn: false } };
  const message = messageView(now);
  if (message || !fix || !self) return { ...quiet, view: message ?? prev.view };

  const fixAgeMs = Math.max(0, t - fix.t);
  const position: Position = {
    aim: aimAt(place, self),
    fixAgeMs,
    errorM: positionErrorM(fix.accuracyM, fixAgeMs, place.accuracyM),
    driftedM: positionErrorM(fix.accuracyM, fixAgeMs, place.accuracyM, place.driftMs),
  };
  const { aim, errorM, driftedM } = position;
  const moved = stepPosition(prev, now, position);
  const spot = { fixT: fix.t, target: place.coord, distanceM: aim.distanceM, ...moved };
  const away = farM(prev.view.state === 'far', self, aim, errorM);
  if (away !== null) return { ...quiet, ...spot, view: { state: 'far', distanceM: away, units } };

  const { phase } = moved.arrival;
  const { seen, ...direction } = holdDirection(prev, now);
  const { cause, ...way } = stepDirection(prev, { ...now, ...direction }, position, phase === 'far');
  const { state: cues, cue } = nextCue(moved.cues, { t, onCourse: way.onCourse, distanceM: aim.distanceM, errorM, kind: place.kind, trust: way.trust, phase });
  const walk = { ...prev, ...spot, ...way, seen, self, cues, cue, shownM: holdDistance(prev.shownM, aim.distanceM) };
  const facts = factsOf(walk, { ...now, ...direction }, position, cause);
  if (phase !== 'here') return { ...walk, arrived: null, circleM: (place.driftMs ?? 0) > LIVE_LOCATION.FRESH_MS ? errorM : driftedM, view: { state: phase === 'near' ? 'near' : 'go', facts } };
  return {
    ...walk,
    // The arrow that folds is the one from the step before: this step has none any more.
    arrived: walk.arrived ?? { walkedIn: cue === 'arrive', fromDeg: prev.drawnDeg, wasOnCourse: prev.onCourse && prev.trust === 'sure' },
    view: { state: 'here', facts, setLine: place.set ? setLine(place.set, t, now.dayEndMs, now.clock) : null },
  };
}
