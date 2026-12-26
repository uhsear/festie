/**
 * useGuideSensors.ts: position, facing and permission for "Guide me". It owns every start and stop: the GPS watch, the
 * compass, the rotation sensor and the screen lock run only while a guide is open with the app in front.
 *
 * The heading is a shared value that changes with each sensor sample. React state changes at most three times a second.
 * Mount it after the tap on "Guide me": the first start asks for the location permission.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import {
  IOSReferenceFrame, SensorType, useAnimatedReaction, useAnimatedSensor, useFrameCallback, useSharedValue, type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import * as Battery from 'expo-battery';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import { useFestivalModeStore } from '@festie/shared/stores';
import { haversineDistance, type Coord } from '@festie/shared/utils';
import { acceptFix, DEAD_FIX_MS, guidePower, NEAR_POWER_M, OLD_FIX_MS, type GuidePower, type Phase } from '@festie/shared/utils/guide';
import {
  alignHeading, attitudeFacing, chase, dropFutureHand, headingSource, initHeading, loseCompass, readHeading, stepCompass, stepCourse, stepFacing, stepField,
  stepWalk, wrap180, wrap360, type Attitude, type CompassReading, type CourseFix, type Heading, type HeadingSource, type HeadingState,
} from '../lib/heading';
import { appStateAction, canAttachWatch, foregroundPermission } from '../lib/mapGps';

const ANDROID = Platform.OS === 'android';
const KEEP_AWAKE_TAG = 'festie-guide';
/** The wait before "No GPS here". */
const NO_FIX_MS = 20_000;
/** How often a silent GPS and an idle person are looked at. */
const CHECK_MS = 5_000;
/** A compass that said nothing for this long is not there. */
const COMPASS_WAIT_MS = 5_000;
/** The wait before a compass that failed is started again. An iPhone ends the stream for good at a strong magnet. */
const COMPASS_RETRY_MS = 10_000;
const FACING_MS = 333;
const FIELD_MS = 200;
/** A turn this large means that somebody uses the phone. */
const TURN_DEG = 15;
const WALK_M_PER_S = 0.5;
/** This many fixes show how far the clock of the phone is from the GPS time. So a clock that changes is noticed soon. */
const CLOCK_FIXES = 5;
/** Fixes that come closer together than this can be old ones that the phone kept. New ones come a second apart. */
const KEPT_MS = 500;
/** An older fix says nothing about the way the user walks now. */
const COURSE_FRESH_MS = 3_000;

export interface GuideFix {
  coord: Coord;
  accuracyM: number;
  t: number;
  /** Null when the phone gives none. */
  speed: number | null;
  /** Degrees clockwise from true north, null when the phone gives none. */
  course: number | null;
}

/**
 * finding: no position yet. no-fix: still none after 20 s, but the search goes on. precise-off: only an approximate
 * location is allowed, which cannot point the way.
 */
export type GuideLocation = 'finding' | 'ok' | 'no-fix' | 'denied' | 'precise-off' | 'services-off';

/** What the words need to know about the direction. The names are those of TroubleFacts. */
export interface Facing {
  usable: boolean;
  source: HeadingSource;
  hasCompass: boolean;
  level: number;
  /** For arrowTrust(). Null without a heading. */
  errDeg: number | null;
}

export interface GuideSensors {
  /** Degrees clockwise from true north, or null when no arrow can be right. */
  heading: SharedValue<Heading | null>;
  facing: Facing;
  location: GuideLocation;
  /** The last good fix. It stays after the GPS goes quiet, so look at its age. */
  fix: GuideFix | null;
  /** The disc does not fill then. */
  lowPower: boolean;
  /** "Try again", and after the user turned location on. The only call that may show the permission prompt again. */
  retry: () => void;
  /** "Face it and tap", with the bearing to the place. */
  faceIt: (bearingDeg: number) => void;
}

/** Where the person is between two fixes: on along the course, for 3 s at most. */
export function positionAt(fix: GuideFix, t: number): Coord {
  const { coord, speed, course } = fix;
  if (speed === null || course === null || speed < WALK_M_PER_S) return coord;
  const m = (speed * Math.min(COURSE_FRESH_MS, Math.max(0, t - fix.t))) / 1000;
  const rad = Math.PI / 180;
  const latitude = coord.latitude + (m * Math.cos(course * rad)) / 111_195;
  return { latitude, longitude: coord.longitude + (m * Math.sin(course * rad)) / (111_195 * Math.cos(coord.latitude * rad)) };
}

function useForeground(): boolean {
  const [front, setFront] = useState(() => canAttachWatch({ focused: true, appState: AppState.currentState }));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const action = appStateAction(next);
      if (action !== 'keep') setFront(action === 'resume');
    });
    return () => sub.remove();
  }, []);
  return front;
}

/** True once `ms` have passed since `since`, and also when the clock of the phone was set back meanwhile. */
function isDue(since: number, t: number, ms: number): boolean {
  'worklet';
  return t < since || t - since >= ms;
}

/* ---------- position ---------- */
type Gate = 'ok' | 'denied' | 'precise-off' | 'services-off';

const warn = (what: string) => (err: unknown) => console.warn(`Guide me: ${what} failed`, err);

/** `mayAsk` is called only when the prompt can show, and true means that it shows. */
async function readGate(mayAsk: () => boolean): Promise<Gate> {
  try {
    const servicesOn = await Location.hasServicesEnabledAsync();
    // iOS calls the permission denied while location is off for the whole phone, and then it shows no prompt.
    const auto = !((servicesOn || ANDROID) && mayAsk());
    const p = (await foregroundPermission(auto, {
      get: Location.getForegroundPermissionsAsync,
      request: Location.requestForegroundPermissionsAsync,
    })) as Location.LocationPermissionResponse;
    if (p.status !== 'granted') return !servicesOn && !ANDROID ? 'services-off' : 'denied';
    if (!servicesOn) return 'services-off';
    return p.ios?.accuracy === 'reduced' || p.android?.accuracy === 'coarse' ? 'precise-off' : 'ok';
  } catch (err) {
    warn('the location permission')(err);
    return 'denied';
  }
}

/** Null for a fix without a usable accuracy or position. `clockMs`: how far the clock of the phone is ahead of the GPS time. */
function toFix({ coords, timestamp }: Location.LocationObject, clockMs: number): GuideFix | null {
  const { latitude, longitude, accuracy, speed, heading } = coords;
  const t = Math.min(timestamp + clockMs, Date.now());
  if (accuracy === null || !acceptFix(null, { coord: { latitude, longitude }, accuracyM: accuracy, t })) return null;
  const known = (v: number | null) => (v !== null && v >= 0 ? v : null);
  return { coord: { latitude, longitude }, accuracyM: accuracy, t, speed: known(speed), course: known(heading) };
}

function isNewer(prev: GuideFix | null, next: GuideFix): boolean {
  // A last fix from the future means that the clock of the phone was set back. Then the new one wins.
  if (prev && next.t <= prev.t && prev.t <= Date.now()) return false;
  return acceptFix(prev, next);
}

function useLocation(running: boolean, power: GuidePower | null) {
  const [gate, setGate] = useState<Gate | null>(null);
  const [fix, setFix] = useState<GuideFix | null>(null);
  const [noFix, setNoFix] = useState(false);
  const [restarts, restart] = useReducer((n: number) => n + 1, 0);
  const [retries, countRetry] = useReducer((n: number) => n + 1, 0);
  const askedRef = useRef(false);
  const failedRef = useRef(false);
  const lastRef = useRef<GuideFix | null>(null);
  const heardAtRef = useRef(0);
  /** How old the last live fixes were when they came. */
  const agesRef = useRef<number[]>([]);

  // Permission and the location switch: at each start, and again while the GPS is silent, because both can go away.
  useEffect(() => {
    if (!running) return;
    let live = true;
    let busy = false;
    const check = async (first = false) => {
      if (busy) return;
      busy = true;
      const next = await readGate(() => {
        if (!live || askedRef.current) return false;
        askedRef.current = true;
        return true;
      });
      busy = false;
      if (!live) return;
      setGate(next);
      // Back from the background: "No GPS for 1 h" would blame the GPS for the time the app was away.
      if (first && lastRef.current && Date.now() - lastRef.current.t > DEAD_FIX_MS) {
        lastRef.current = null;
        setFix(null);
      }
    };
    void check(true);
    const timer = setInterval(() => {
      if (failedRef.current) restart();
      else if (isDue(heardAtRef.current, Date.now(), OLD_FIX_MS)) void check();
    }, CHECK_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [running, restarts, retries]);

  const watching = running && gate === 'ok';
  const accuracy = power?.accuracy === 'highest' ? Location.Accuracy.Highest : Location.Accuracy.High;
  const timeInterval = power?.timeInterval;
  useEffect(() => {
    if (!watching) return;
    let live = true;
    // Infinity: the first fix can be a kept, old one, so it teaches nothing.
    let lastStamp = Infinity;
    let lastArrival = 0;
    let sub: Location.LocationSubscription | null = null;
    failedRef.current = false;
    const take = (pos: Location.LocationObject | null) => {
      const ages = agesRef.current;
      const next = live && pos ? toFix(pos, ages.length > 0 ? Math.min(...ages) : 0) : null;
      if (!next || !isNewer(lastRef.current, next)) return;
      lastRef.current = next;
      setFix(next);
    };
    const fail = (err: unknown) => {
      if (!live) return;
      failedRef.current = true;
      warn('the location watch')(err);
    };
    // Shown at once, because a cold GPS can take the full wait.
    Location.getLastKnownPositionAsync({ maxAge: DEAD_FIX_MS }).then(take).catch(warn('the last known position'));
    Location.watchPositionAsync(
      // No distance filter, also far away (guidePower() has one): a person who stands still would get no fix there, and
      // the guide would say "No GPS". No settings dialog: Android would show it again at every start of the watch.
      { accuracy, timeInterval, distanceInterval: 0, mayShowUserSettingsDialog: false },
      (pos) => {
        const now = Date.now();
        heardAtRef.current = now;
        // A live fix is new, so an age that all of them have is an error of the clock. Kept fixes come at once, one after
        // the other, and a position that the phone repeats has the same time again. Neither says anything about the clock.
        if (pos.timestamp > lastStamp && now - lastArrival >= KEPT_MS) agesRef.current = [...agesRef.current, now - pos.timestamp].slice(-CLOCK_FIXES);
        lastStamp = pos.timestamp;
        lastArrival = now;
        take(pos);
      },
      fail,
    ).then((s) => {
      if (live) sub = s;
      else s.remove();
    }, fail);
    return () => {
      live = false;
      sub?.remove();
    };
  }, [watching, accuracy, timeInterval, restarts, retries]);

  const searching = watching && !fix;
  useEffect(() => {
    if (!searching) return;
    const timer = setTimeout(() => setNoFix(true), NO_FIX_MS);
    return () => {
      clearTimeout(timer);
      setNoFix(false);
    };
  }, [searching, retries]);

  const retry = useCallback(() => {
    askedRef.current = false;
    countRetry();
  }, []);
  const waiting: GuideLocation = noFix ? 'no-fix' : 'finding';
  const location: GuideLocation = gate !== null && gate !== 'ok' ? gate : fix ? 'ok' : waiting;
  return { location, fix, watching, retry };
}

/* ---------- facing ---------- */
const START_FACING: Facing = { usable: true, source: 'none', hasCompass: true, level: 0, errDeg: null };

/** Lives on the UI thread. */
interface Core {
  s: HeadingState;
  startedAt: number;
  /** The compass spoke since the start. */
  heard: boolean;
  turnedFrom: number | null;
  turnedAt: number;
  sent: Facing | null;
  sentAt: number;
}

interface Out {
  core: SharedValue<Core>;
  heading: SharedValue<Heading | null>;
  setFacing: (facing: Facing) => void;
  onTurn: () => void;
}

const startCore = (s: HeadingState, startedAt: number): Core => {
  'worklet';
  return { s, startedAt, heard: false, turnedFrom: null, turnedAt: 0, sent: null, sentAt: 0 };
};

/** iOS can start at a new zero, and nobody knows how the phone turned meanwhile. Only the declination is still true. */
function begin(out: Out, absolute: boolean, t: number) {
  'worklet';
  const { declination } = out.core.value.s;
  // An absolute sensor needs it at once: Android is silent while the phone rests.
  out.core.value = startCore({ ...initHeading(absolute), declination, compass: absolute ? (declination ?? 0) : null }, t);
  out.heading.value = null;
}

function facingOf(c: Core, h: Heading | null, t: number): Facing {
  'worklet';
  const { s } = c;
  return {
    usable: s.usable,
    source: headingSource(s, t),
    // An absolute rotation sensor has a compass inside it.
    hasCompass: c.heard || (s.absolute && s.rel !== null) || !isDue(c.startedAt, t, COMPASS_WAIT_MS),
    level: s.level,
    errDeg: h && Math.ceil(h.errDeg),
  };
}

const same = (a: Facing, b: Facing): boolean => {
  'worklet';
  return a.usable === b.usable && a.source === b.source && a.hasCompass === b.hasCompass && a.level === b.level && a.errDeg === b.errDeg;
};

/** Gives the new heading to the screen, and to React only what changed. */
function show(out: Out, target: Heading | null, t: number) {
  'worklet';
  const c = { ...out.core.value };
  const { rel, usable } = c.s;
  if (rel !== null && usable && (c.turnedFrom === null || Math.abs(wrap180(rel - c.turnedFrom)) > TURN_DEG)) {
    if (c.turnedFrom !== null && isDue(c.turnedAt, t, 1_000)) {
      c.turnedAt = t;
      scheduleOnRN(out.onTurn);
    }
    c.turnedFrom = rel;
  }
  const facing = facingOf(c, target, t);
  if ((c.sent === null || !same(c.sent, facing)) && isDue(c.sentAt, t, FACING_MS)) {
    c.sent = facing;
    c.sentAt = t;
    scheduleOnRN(out.setFacing, facing);
  }
  out.core.value = c;
}

function takeAttitude(out: Out, now: Attitude) {
  'worklet';
  const t = Date.now();
  const before = out.core.value.s;
  const s = stepFacing(before, attitudeFacing(now, before.usable), t);
  out.core.value = { ...out.core.value, s };
  const target = readHeading(s, t);
  out.heading.value = target;
  show(out, target, t);
}

/** Without a rotation sensor each frame moves the arrow, because Android is silent while the phone rests. */
function takeFrame(out: Out, dtMs: number) {
  'worklet';
  const t = Date.now();
  const s = dropFutureHand(out.core.value.s, t);
  out.core.value = { ...out.core.value, s };
  const target = readHeading(s, t);
  const shown = out.heading.value;
  out.heading.value = target && { deg: chase(shown && shown.deg, target.deg, dtMs), errDeg: target.errDeg };
  show(out, target, t);
}

function takeField(out: Out, { x, y, z }: { x: number; y: number; z: number }) {
  'worklet';
  out.core.value = { ...out.core.value, s: stepField(out.core.value.s, x, y, z) };
}

function takeCompass(out: Out, fast: boolean, r: CompassReading, t: number) {
  'worklet';
  const c = out.core.value;
  let s = c.s;
  if (!fast) {
    // Without a rotation sensor the compass is the facing. A phone at rest sends nothing, which is no gap in the frame.
    const from = s.absolute ? s : initHeading(true);
    s = { ...stepFacing(from, { deg: wrap360(r.magHeading), usable: true }, t), hand: from.hand };
  }
  out.core.value = { ...c, s: stepCompass(s, r, t), heard: true };
}

/** Without a rotation sensor the arrow would stay where the compass left it, whatever way the phone turns. */
function takeLoss(out: Out, fast: boolean, t: number) {
  'worklet';
  const c = out.core.value;
  if (fast) out.core.value = { ...c, s: loseCompass(c.s, t) };
  else if (c.heard) begin(out, c.s.absolute, t);
}

function takeCourse(out: Out, fast: boolean, fix: CourseFix, t: number) {
  'worklet';
  const c = out.core.value;
  out.core.value = { ...c, s: fast || c.heard ? stepCourse(c.s, fix, t) : stepWalk(c.s, fix, t) };
}

function takeHand(out: Out, bearingDeg: number, t: number) {
  'worklet';
  const c = out.core.value;
  out.core.value = { ...c, s: alignHeading(c.s, bearingDeg, t) };
}

/**
 * useAnimatedSensor() runs from mount to unmount and has no switch. A changed interval starts it again, in an effect, and
 * the hook returns the new sensor only in the next render. So: change it by 1 ms, render again, then release it when off.
 * `run` is 0 until that render, and has another value for each interval.
 */
function useSensor(type: SensorType.ROTATION | SensorType.MAGNETIC_FIELD, on: boolean, intervalMs: number, frame: IOSReferenceFrame) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const interval = on ? intervalMs : intervalMs + 1;
  const handle = useAnimatedSensor(type as SensorType.ROTATION, { interval, iosReferenceFrame: frame });
  const current = handle.config.interval === interval;
  useEffect(() => {
    let live = true;
    queueMicrotask(() => live && refresh());
    return () => {
      live = false;
    };
  }, [interval]);
  useEffect(() => {
    if (!on && current) release(handle);
  }, [on, current, handle]);
  return { run: on && current ? interval : 0, available: handle.isAvailable, sensor: handle.sensor };
}

/** Once only: a second call would switch the sensor off for another screen that uses it. */
function release(handle: { unregister: () => void }) {
  const { unregister } = handle;
  handle.unregister = () => {};
  unregister();
}

function useHeading(on: boolean, power: GuidePower | null, lowPower: boolean, fix: GuideFix | null, onTurn: () => void) {
  const [facing, setFacing] = useState(START_FACING);
  const core = useSharedValue<Core>(() => startCore(initHeading(ANDROID), 0));
  const heading = useSharedValue<Heading | null>(null);
  const out = useMemo<Out>(() => ({ core, heading, setFacing, onTurn }), [core, heading, onTurn]);

  // Reanimated keeps the first interval of each frame for good, so low power needs a frame of its own. This one also
  // leaves the magnetometer of an iPhone out. Android ignores the frame.
  const frame = lowPower ? IOSReferenceFrame.XArbitraryZVertical : IOSReferenceFrame.Auto;
  const { run, available: fast, sensor } = useSensor(SensorType.ROTATION, on, power?.attitudeMs ?? 10, frame);
  const ready = run > 0;
  // The iOS value contains the magnets of the phone itself.
  const { run: fieldRun, sensor: field } = useSensor(SensorType.MAGNETIC_FIELD, on && ANDROID, FIELD_MS, IOSReferenceFrame.Auto);

  useEffect(() => {
    if (!ready) return;
    scheduleOnUI(begin, out, ANDROID, Date.now());
    return () => {
      heading.set(null);
      setFacing(START_FACING);
    };
  }, [ready, out, heading]);

  // The first value of a run is empty or left over from the last one, so it never counts.
  useAnimatedReaction(
    () => ({ run, v: sensor.value }),
    (now, before) => {
      if (run > 0 && before?.run === run && now.v !== before.v) takeAttitude(out, now.v);
    },
    [sensor, run, out],
  );
  useAnimatedReaction(
    () => ({ run: fieldRun, v: field.value as unknown as { x: number; y: number; z: number } }),
    (now, before) => {
      if (fieldRun > 0 && before?.run === fieldRun && now.v !== before.v) takeField(out, now.v);
    },
    [field, fieldRun, out],
  );

  const onFrame = useCallback(
    ({ timeSincePreviousFrame }: { timeSincePreviousFrame: number | null }) => {
      'worklet';
      takeFrame(out, timeSincePreviousFrame ?? 16);
    },
    [out],
  );
  const frames = useFrameCallback(onFrame, false);
  useEffect(() => {
    if (!ready || fast) return;
    frames.setActive(true);
    return () => frames.setActive(false);
  }, [ready, fast, frames]);

  useEffect(() => {
    if (!ready) return;
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let logged = false;
    const start = () => {
      let live = true;
      let sub: Location.LocationSubscription | null = null;
      stop = () => {
        live = false;
        sub?.remove();
      };
      const fail = (err: unknown) => {
        if (!live) return;
        stop();
        scheduleOnUI(takeLoss, out, fast, Date.now());
        timer = setTimeout(start, COMPASS_RETRY_MS);
        // Once: a phone without a compass fails at each try.
        if (!logged) warn('the compass')(err);
        logged = true;
      };
      Location.watchHeadingAsync(({ trueHeading, magHeading, accuracy }) => {
        if (live) scheduleOnUI(takeCompass, out, fast, { trueHeading, magHeading, accuracy }, Date.now());
      }, fail).then((s) => {
        if (live) sub = s;
        else s.remove();
      }, fail);
    };
    start();
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [ready, fast, out]);

  useEffect(() => {
    if (!ready || !fix || Date.now() - fix.t > COURSE_FRESH_MS) return;
    scheduleOnUI(takeCourse, out, fast, { course: fix.course, speed: fix.speed, accuracyM: fix.accuracyM }, Date.now());
  }, [ready, fast, fix, out]);

  const faceIt = useCallback((bearingDeg: number) => scheduleOnUI(takeHand, out, bearingDeg, Date.now()), [out]);
  return { heading, facing, faceIt };
}

/* ---------- the screen lock ---------- */
/** Two guides can be open, and they share the tag: only the last one lets the screen sleep. */
let holders = 0;

/** Holds the screen on while the user turns or walks. guidePower() says for how long after that. */
function useAwake(on: boolean, phase: Phase, fix: GuideFix | null): () => void {
  const movedAtRef = useRef(0);
  const spotRef = useRef<GuideFix | null>(null);
  const [awake, setAwake] = useState(true);
  const moved = useCallback(() => {
    movedAtRef.current = Date.now();
    setAwake(true);
  }, []);
  useEffect(() => {
    if (!fix) return;
    // A slow walk through a crowd, or one without a speed (Android says 0 then), is a move that the errors of the two
    // fixes cannot explain.
    const spot = spotRef.current;
    const walks = (fix.speed ?? 0) >= WALK_M_PER_S
      || (spot !== null && haversineDistance(spot.coord, fix.coord) > spot.accuracyM + fix.accuracyM);
    // The first fix of a cold GPS is so wide that it would hide the walk for minutes.
    if (!spot || walks || fix.accuracyM * 2 < spot.accuracyM) spotRef.current = fix;
    if (walks) movedAtRef.current = Math.max(movedAtRef.current, fix.t);
  }, [fix]);
  useEffect(() => {
    if (!on) return;
    movedAtRef.current = Date.now();
    const check = () => {
      // After the clock was set back, a time ahead of it would hold the screen until the clock is there again.
      movedAtRef.current = Math.min(movedAtRef.current, Date.now());
      const idleMs = Date.now() - movedAtRef.current;
      setAwake(guidePower({ active: true, distanceM: 0, lowPower: false, phase, idleMs })?.keepAwake === true);
    };
    const timer = setInterval(check, CHECK_MS);
    return () => {
      clearInterval(timer);
      // So the next start holds the screen at once.
      setAwake(true);
    };
  }, [on, phase]);

  const hold = on && awake;
  useEffect(() => {
    if (!hold) return;
    holders += 1;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(warn('keeping the screen on'));
    return () => {
      holders -= 1;
      if (holders === 0) deactivateKeepAwake(KEEP_AWAKE_TAG).catch(warn('letting the screen sleep'));
    };
  }, [hold]);
  return moved;
}

export interface GuideSensorsInput {
  /** False when the guide ended, or while another screen covers it. */
  enabled: boolean;
  /** To the target, null while it is unknown. */
  distanceM: number | null;
  phase: Phase;
}

export function useGuideSensors({ enabled, distanceM, phase }: GuideSensorsInput): GuideSensors {
  const front = useForeground();
  const osLowPower = Battery.useLowPowerMode();
  const lowPower = useFestivalModeStore((s) => s.lowPowerMode) || osLowPower;
  // 10% of slack, so a person on the border does not start the GPS again at each fix. Unknown counts as near.
  const [near, setNear] = useState(true);
  const isNear = !(distanceM !== null && distanceM > NEAR_POWER_M * (near ? 1.1 : 1));
  if (isNear !== near) setNear(isNear);
  // The plan is needed while everything is off too: a sensor keeps the first interval that it gets.
  const power = guidePower({ active: true, distanceM: isNear ? 0 : Infinity, lowPower, phase, idleMs: 0 });

  const { location, fix, watching, retry } = useLocation(enabled && front, power);
  const onTurn = useAwake(watching, phase, fix);
  const { heading, facing, faceIt } = useHeading(watching, power, lowPower, fix, onTurn);
  return { heading, facing, location, fix, lowPower, retry, faceIt };
}
