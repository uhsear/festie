/**
 * heading.ts: which way the phone faces, and how far wrong that can be.
 *
 * Fast part: the gyro-fused rotation sensor of Reanimated (no lag, no jitter, but on iOS no north).
 * Slow part: an offset from that sensor to true north, learned from the compass and from the walking course.
 * So a bent magnetic field can only move the arrow slowly, and a fast turn never waits for a filter.
 *
 * Every function is pure and a worklet: the arrow runs on the UI thread. Angles are degrees clockwise.
 */

export interface CompassReading {
  trueHeading: number;
  magHeading: number;
  /** 0 (none) to 3 (high). */
  accuracy: number;
}

/** Euler angles in radians, as useAnimatedSensor(SensorType.ROTATION) gives them on both platforms. */
export interface Attitude {
  yaw: number;
  pitch: number;
  roll: number;
}

export interface HeadingState {
  /** True when the fast sensor already measures from magnetic north (Android, or the no-gyro fallback). */
  absolute: boolean;
  /** Facing in the frame of the fast sensor, null until the first usable sample. */
  rel: number | null;
  /** `rel` averaged over about 1 s: takes the sway of walking out before a comparison with the course. */
  relSlow: number | null;
  relAt: number;
  /** The last sample of the fast sensor, usable or not: only a gap between samples can move its zero. */
  seenAt: number;
  /** Turn rate, degrees per second. */
  rate: number;
  /** False while the screen or the top end faces down, or the phone is on its side: no arrow can be right then. */
  usable: boolean;
  declination: number | null;
  level: number;
  /** Offset to true north from the compass, how many samples made it, and how far samples miss it now. */
  compass: number | null;
  compassN: number;
  compassAt: number;
  miss: number;
  missSince: number | null;
  /** Since when the compass has failed, null while it works. */
  lostAt: number | null;
  /** Offset to true north from the walking course. */
  course: number | null;
  courseN: number;
  courseAt: number;
  /** The magnetic field has a strength that the Earth cannot have. */
  bent: boolean;
  /** Offset to true north from "I'm facing it". */
  hand: number | null;
  handAt: number;
}

export interface Heading {
  deg: number;
  /** Likely error in degrees, one sigma. */
  errDeg: number;
}

const DEG = 180 / Math.PI;

/** Likely compass error per accuracy level. iOS level 3 means 20 degrees or better, 2 means 35, 1 means 50. */
const LEVEL_ERR = [90, 40, 25, 12];
/** A person who follows an arrow holds the phone this close to the walking direction. */
const COURSE_ERR = 25;
const COURSE_MAX_AGE_MS = 60_000;
/** This many fixes in a row: one course can be a side step. */
const COURSE_MIN_N = 4;
const MIN_COURSE_SPEED = 0.8;
/** The strength of the Earth's field anywhere on the ground, in microtesla. */
const FIELD_MIN_UT = 22;
const FIELD_MAX_UT = 67;
const GAP_MS = 1_000;
const MISS_DEG = 20;
/** How well a person points a phone at something they see, and how long that answer is kept. */
const HAND_ERR = 12;
const HAND_MS = 180_000;
/** Nothing corrects the gyro then: one degree more doubt for each of these. */
const DRIFT_MS_PER_DEG = 15_000;
/** The north of a compass that failed: enough doubt for a hollow arrow. */
const LOST_ERR = 40;
/** A new north that stays this long is real. A speaker that the user walks past is shorter. */
const MISS_ACCEPT_MS = 12_000;

export function wrap360(deg: number): number {
  'worklet';
  return ((deg % 360) + 360) % 360;
}

/** The short way round, in (-180, 180]. */
export function wrap180(deg: number): number {
  'worklet';
  const d = wrap360(deg);
  return d > 180 ? d - 360 : d;
}

/** What a GPS fix says about the way the user walks. */
export interface CourseFix {
  course: number | null;
  speed: number | null;
  accuracyM: number | null;
}

/** Where the heading comes from now. The user's own answer counts as a compass, because it takes its place. */
export type HeadingSource = 'compass' | 'walk' | 'none';

function clamp(v: number, lo: number, hi: number): number {
  'worklet';
  return Math.min(hi, Math.max(lo, v));
}

/**
 * True heading of an expo-location reading. Only -1 means unknown: on Android a west declination makes
 * trueHeading negative when magHeading is close to 0, because Kotlin keeps the sign in `%`.
 * A known declination is kept for the readings that lack true north.
 */
export function readTrueHeading(r: CompassReading, declination: number | null): { deg: number; declination: number | null } {
  'worklet';
  if (Number.isFinite(r.trueHeading) && r.trueHeading !== -1) {
    return { deg: wrap360(r.trueHeading), declination: wrap180(r.trueHeading - r.magHeading) };
  }
  return { deg: wrap360(r.magHeading + (declination ?? 0)), declination };
}

/**
 * Facing from the attitude, for a phone held flat, tilted or upright.
 * Flat: the top edge of the phone. Upright: the direction the user looks through the phone.
 * The top edge alone is useless upright, because it points at the sky there.
 * `was`: the sample before was usable. The way back needs a few degrees more, so a hand that shakes at a limit changes nothing.
 */
export function attitudeFacing(a: Attitude, was = true): { deg: number; usable: boolean } {
  'worklet';
  const sinP = Math.sin(a.pitch);
  const cosP = Math.cos(a.pitch);
  const sinR = Math.sin(a.roll);
  const cosR = Math.cos(a.roll);
  const t = clamp((Math.asin(clamp(sinP, -1, 1)) * DEG - 30) / 30, 0, 1);
  const upright = t * t * (3 - 2 * t);
  const twist = Math.atan2(sinP * sinR, cosR) * DEG;
  const margin = was ? 0 : 0.1;
  const screenUp = cosP * cosR > -0.35 + margin;
  const onItsSide = Math.abs(cosP * sinR) > 0.85 - margin;
  // Top end down, as in a pocket: past straight down the top edge points backwards, and nobody says what the compass
  // measures from there. 31 degrees leaves no gap to "on its side": 0.52² + 0.85² is 1.
  const topDown = sinP < -0.52 + margin;
  return { deg: wrap360(-a.yaw * DEG - upright * twist), usable: screenUp && !onItsSide && !topDown };
}

export function initHeading(absolute: boolean): HeadingState {
  'worklet';
  return {
    absolute,
    rel: null,
    relSlow: null,
    relAt: 0,
    seenAt: 0,
    rate: 0,
    // Held well until a sample says otherwise. `rel` is what says that there is no heading yet.
    usable: true,
    declination: null,
    // Android sends no compass event while the phone faces magnetic north, so an absolute sensor counts from the start.
    level: absolute ? 2 : 0,
    compass: absolute ? 0 : null,
    compassN: 0,
    compassAt: 0,
    miss: 0,
    missSince: null,
    lostAt: null,
    course: null,
    courseN: 0,
    courseAt: 0,
    bent: false,
    hand: null,
    handAt: 0,
  };
}

/** A new facing from the fast sensor. A gap (background, sensor restart) can move the iOS zero, so north is learned again. */
export function stepFacing(s: HeadingState, facing: { deg: number; usable: boolean }, t: number): HeadingState {
  'worklet';
  const gap = t - s.seenAt > GAP_MS || t < s.seenAt;
  // After a gap `seenAt` stays, so the first usable sample still knows of it.
  if (!facing.usable) return { ...s, usable: false, seenAt: gap ? s.seenAt : t };
  const dt = t - s.relAt;
  if (s.rel === null || s.relSlow === null || gap) {
    const fresh = { ...s, rel: facing.deg, relSlow: facing.deg, relAt: t, seenAt: t, rate: 0, usable: true };
    return s.absolute ? { ...fresh, hand: null } : { ...fresh, compass: null, compassN: 0, miss: 0, missSince: null, course: null, courseN: 0, hand: null };
  }
  if (dt === 0) return { ...s, rel: facing.deg, usable: true };
  const speed = (Math.abs(wrap180(facing.deg - s.rel)) / dt) * 1000;
  return {
    ...s,
    rel: facing.deg,
    relSlow: wrap360(s.relSlow + wrap180(facing.deg - s.relSlow) * (1 - Math.exp(-dt / 1000))),
    relAt: t,
    seenAt: t,
    rate: s.rate + (speed - s.rate) * (1 - Math.exp(-dt / 100)),
    usable: true,
  };
}

/** A compass reading moves north slowly. A reading that suddenly disagrees moves it even slower, until it stays. */
export function stepCompass(s: HeadingState, r: CompassReading, t: number): HeadingState {
  'worklet';
  const { deg, declination } = readTrueHeading(r, s.declination);
  const heard = { ...s, declination, level: clamp(Math.round(r.accuracy) || 0, 0, 3) };
  const next = { ...heard, lostAt: null };
  // The Android rotation sensor has the compass inside it already, so only the declination is missing.
  if (s.absolute) return { ...next, compass: declination ?? 0, compassN: s.compassN + 1, compassAt: t };
  if (s.rel === null || t - s.relAt > 200) return heard;
  // The reading is older than the gyro sample, so in a turn the two do not belong together.
  if (s.compass !== null && s.rate > 45) return heard;
  const offset = wrap180(deg - s.rel);
  if (s.compass === null) return { ...next, compass: offset, compassN: 1, compassAt: t };

  const off = wrap180(offset - s.compass);
  const size = Math.abs(off);
  const settled = s.compassN >= 10;
  const missSince = settled && size > MISS_DEG ? (s.missSince ?? t) : null;
  // A better level replaces what a worse one taught. A new north that stays wins too, but the doubt stays a while.
  if (next.level > s.level) return { ...next, compass: offset, compassN: 1, compassAt: t, missSince: null };
  if (missSince !== null && t - missSince > MISS_ACCEPT_MS) {
    return { ...next, compass: offset, compassN: 1, compassAt: t, miss: size, missSince: null };
  }
  const dt = Math.min(t - s.compassAt, 500);
  const slow = settled ? (MISS_DEG / 2 / Math.max(MISS_DEG / 2, size)) ** 2 : 1;
  const gain = Math.max(1 - Math.exp(-dt / 3000), 1 / (s.compassN + 1)) * slow;
  return {
    ...next,
    compass: wrap180(s.compass + off * gain),
    compassN: s.compassN + 1,
    compassAt: t,
    miss: s.miss + (size - s.miss) * (1 - Math.exp(-dt / (size > s.miss ? 1000 : 10_000))),
    missSince,
  };
}

/** The compass failed. Its last north is still a hint, but no sure one until it speaks again. */
export function loseCompass(s: HeadingState, t: number): HeadingState {
  'worklet';
  return { ...s, lostAt: s.lostAt ?? t };
}

/** The course of a walking user, or null. Android gives course 0 and speed 0 when it has none, iOS gives -1 for both. */
function walkingCourse({ course, speed, accuracyM }: CourseFix): number | null {
  'worklet';
  if (course === null || course < 0 || speed === null || speed < MIN_COURSE_SPEED) return null;
  return accuracyM === null || accuracyM > 25 ? null : course;
}

/**
 * A GPS fix while the user walks straight with the phone in view. The course is true north and no speaker bends it.
 */
export function stepCourse(s: HeadingState, fix: CourseFix, t: number): HeadingState {
  'worklet';
  const course = walkingCourse(fix);
  if (course === null || !s.usable) return s;
  if (s.rel === null || s.relSlow === null || t - s.relAt > GAP_MS) return s;
  if (Math.abs(wrap180(s.rel - s.relSlow)) > 15) return s;
  const offset = wrap180(course - s.relSlow);
  if (s.course === null || t - s.courseAt > COURSE_MAX_AGE_MS) return { ...s, course: offset, courseN: 1, courseAt: t };
  const gain = Math.max(0.15, 1 / (s.courseN + 1));
  return {
    ...s,
    course: wrap180(s.course + wrap180(offset - s.course) * gain),
    courseN: s.courseN + 1,
    courseAt: t,
  };
}

/**
 * A GPS fix on a phone with neither a rotation sensor nor a compass, as many cheap ones are. Nothing sees a turn
 * between two fixes, so the last course is the facing. Its error keeps the arrow from ever looking sure.
 */
export function stepWalk(s: HeadingState, fix: CourseFix, t: number): HeadingState {
  'worklet';
  const course = walkingCourse(fix);
  if (course === null) return s;
  const facing = { rel: course, relSlow: course, relAt: t, seenAt: t, usable: true };
  return { ...s, ...facing, absolute: false, level: 0, compass: null, course: 0, courseN: COURSE_MIN_N, courseAt: t, hand: null };
}

/** Android only: the strength of the calibrated field. The iOS value contains the phone's own magnets. */
export function stepField(s: HeadingState, x: number, y: number, z: number): HeadingState {
  'worklet';
  const strength = Math.sqrt(x * x + y * y + z * z);
  if (strength === 0) return s;
  const bent = strength < FIELD_MIN_UT || strength > FIELD_MAX_UT;
  return bent === s.bent ? s : { ...s, bent };
}

function hasCourse(s: HeadingState, t: number): boolean {
  'worklet';
  return s.course !== null && s.courseN >= COURSE_MIN_N && t - s.courseAt < COURSE_MAX_AGE_MS;
}

/** False also for an answer from the future, after the clock of the phone was set back: its age is not known. */
function hasHand(s: HeadingState, t: number): boolean {
  'worklet';
  return s.hand !== null && t >= s.handAt && t - s.handAt < HAND_MS;
}

/** For a phone without a rotation sensor: stepFacing() does this for the others. Else the answer would come back later. */
export function dropFutureHand(s: HeadingState, t: number): HeadingState {
  'worklet';
  return s.hand !== null && t < s.handAt ? { ...s, hand: null } : s;
}

export function headingSource(s: HeadingState, t: number): HeadingSource {
  'worklet';
  if (s.rel === null) return 'none';
  if (s.compass !== null || hasHand(s, t)) return 'compass';
  return hasCourse(s, t) ? 'walk' : 'none';
}

/**
 * The heading now, and its likely error. Compass and course are weighed by how good each one is. When they
 * disagree, the error grows with the gap, so the screen can say so instead of showing a confident arrow.
 */
export function readHeading(s: HeadingState, t: number): Heading | null {
  'worklet';
  if (s.rel === null || !s.usable) return null;
  // The gyro drifts slowly, so the doubt grows until the hand's answer is no better than the compass.
  if (s.hand !== null && hasHand(s, t)) {
    return { deg: wrap360(s.rel + s.hand), errDeg: HAND_ERR + (t - s.handAt) / DRIFT_MS_PER_DEG };
  }
  // Android mixes the levels of the accelerometer and the compass, so its best level proves less.
  const lostErr = s.lostAt === null ? 0 : LOST_ERR + Math.max(0, t - s.lostAt) / DRIFT_MS_PER_DEG;
  const levelErr = Math.max(LEVEL_ERR[s.level] ?? 90, s.absolute ? 15 : 0, lostErr);
  const compassErr = Math.hypot(s.bent ? 60 : levelErr, s.miss);
  const wCompass = s.compass === null ? 0 : 1 / compassErr ** 2;
  const walked = hasCourse(s, t);
  // Never a negative age, after the clock of the phone was set back: 25 - 25 would be a perfect course.
  const wCourse = walked ? 1 / (COURSE_ERR + Math.max(0, t - s.courseAt) / 2000) ** 2 : 0;
  const w = wCompass + wCourse;
  if (w === 0) return null;
  if (s.compass === null || !walked || s.course === null) {
    return { deg: wrap360(s.rel + (s.compass ?? s.course ?? 0)), errDeg: Math.sqrt(1 / w) };
  }
  const gap = wrap180(s.course - s.compass);
  const share = wCourse / w;
  return {
    deg: wrap360(s.rel + s.compass + gap * share),
    errDeg: Math.hypot(Math.sqrt(1 / w), gap / 2),
  };
}

/**
 * "I'm facing it": the user looks at the target and taps. The best answer to a compass that nothing else can fix.
 * `trueDeg` is the bearing to the target. It counts as a fresh compass with a small error and lasts until the compass
 * itself says something better, because the gyro carries the turn from here on. No effect without a gyro sample.
 */
export function alignHeading(s: HeadingState, trueDeg: number, t: number): HeadingState {
  'worklet';
  if (s.rel === null || !s.usable) return s;
  return { ...s, hand: wrap180(trueDeg - s.rel), handAt: t };
}

/**
 * Turn `shown` toward `target`, once per frame. Far off: quick, so a turn has little lag. Close: slow, so noise
 * does not show. It runs on frame time, not per reading, so it also arrives when Android sends nothing more.
 * Used for the bearing after a GPS step, and for the heading of a phone without a gyro.
 */
export function chase(shown: number | null, target: number, dtMs: number, slowMs = 400, fastMs = 60): number {
  'worklet';
  if (shown === null) return wrap360(target);
  const off = wrap180(target - shown);
  const t = clamp((Math.abs(off) - 3) / 12, 0, 1);
  const tau = slowMs + (fastMs - slowMs) * t;
  return wrap360(shown + off * (1 - Math.exp(-dtMs / tau)));
}
