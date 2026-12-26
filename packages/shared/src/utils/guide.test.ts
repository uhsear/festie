import { describe, expect, it } from 'vitest';
import { haversineDistance, type Coord } from './geo';
import {
  aimAt, acceptFix, ARRIVE_M, arrowTrust, beatEveryMs, courseDoor, CUE_HAPTICS, guidePower, nextCue, onCourse, plantsFlag, positionErrorM, settle,
  stepArrival, START_ARRIVAL, START_CUES, type Arrival, type Cue, type CueState, type GuideKind, type GuideTarget, type Phase, type Trust,
} from './guide';
import { guideTargets } from './guideTargets';

const HERE = { latitude: 28.5, longitude: -81.4 };
const K = Math.cos((28.5 * Math.PI) / 180);
const at = (east: number, north: number) => ({ latitude: 28.5 + north / 111_195, longitude: -81.4 + east / (111_195 * K) });
const pt = (e: number, n: number): [number, number] => { const c = at(e, n); return [c.longitude, c.latitude]; };
const aimM = (d: number) => aimAt({ kind: 'meeting-point', coord: at(0, d) }, HERE);

describe('aimAt', () => {
  it('points at the pin', () => {
    const a = aimAt({ kind: 'stage', coord: at(100, 100) }, HERE);
    expect(a.distanceM).toBeCloseTo(141.4, 0);
    expect(a.bearingDeg).toBeCloseTo(45, 0);
  });
  it('points at the nearest edge of an area, not at its middle', () => {
    const a = aimAt({ kind: 'zone', coord: at(100, 0), rings: [[pt(50, -80), pt(150, -80), pt(150, 80), pt(50, 80)]] }, HERE);
    expect(a.distanceM).toBeCloseTo(50, 0);
    expect(a.bearingDeg).toBeCloseTo(90, 0);
    expect(a.inside).toBe(false);
  });
  it('knows inside, and that a hole is outside', () => {
    const outer = [pt(-50, -50), pt(50, -50), pt(50, 50), pt(-50, 50)];
    const hole = [pt(-10, -10), pt(10, -10), pt(10, 10), pt(-10, 10)];
    expect(aimAt({ kind: 'zone', coord: HERE, rings: [outer] }, HERE).inside).toBe(true);
    const a = aimAt({ kind: 'zone', coord: HERE, rings: [outer, hole] }, HERE);
    expect(a.inside).toBe(false);
    expect(a.distanceM).toBeCloseTo(10, 0);
  });
  it('falls back to the pin when an area has no edge', () => {
    expect(aimAt({ kind: 'zone', coord: at(0, 30), rings: [] }, HERE).distanceM).toBeCloseTo(30, 0);
  });
});

describe('arrowTrust', () => {
  it('is sure only with a good heading, a good fix and enough distance', () => {
    expect(arrowTrust('none', 10, 200, 10).trust).toBe('sure');
    expect(arrowTrust('none', 10, 20, 15)).toMatchObject({ trust: 'rough', cause: 'gps' });
    expect(arrowTrust('none', 35, 200, 10)).toMatchObject({ trust: 'rough', cause: 'compass' });
    expect(arrowTrust('sure', null, 200, 10).trust).toBe('none');
  });
  it('is never sure with a fix older than 10 s, and points nowhere after 90 s', () => {
    expect(arrowTrust('sure', 5, 500, 10, 11_000).trust).toBe('rough');
    expect(arrowTrust('sure', 5, 500, 10, 91_000).trust).toBe('none');
  });
  it('does not flicker at the limit', () => {
    expect(arrowTrust('sure', 27, 5000, 1).trust).toBe('sure');
    expect(arrowTrust('rough', 27, 5000, 1).trust).toBe('rough');
  });
  it('keeps the arrow until your own fix is 90 s old', () => {
    expect(arrowTrust('rough', 5, 500, 10, 89_000).trust).toBe('rough');
  });
  it('is never sure about a person whose position is older than the app calls live', () => {
    expect(arrowTrust('sure', 5, 5000, 10, 0, 119_000).trust).toBe('sure');
    expect(arrowTrust('sure', 5, 5000, 10, 0, 3_600_000)).toMatchObject({ trust: 'rough', cause: 'gps' });
  });
  it('blames nothing at 0 m, unless the fix is too wide to know that', () => {
    expect(arrowTrust('sure', 5, 0, 8)).toMatchObject({ trust: 'none', cause: null });
    expect(arrowTrust('sure', null, 0, 8).cause).toBeNull();
    expect(arrowTrust('sure', 5, 0, 26).cause).toBe('gps');
    // The same for the last step before the edge of an area, but not when the compass or the age is the trouble.
    expect(arrowTrust('rough', 5, 1, 3)).toMatchObject({ trust: 'none', cause: null });
    expect(arrowTrust('rough', 5, 10, 30).cause).toBe('gps');
    expect(arrowTrust('rough', 90, 1, 3).cause).toBe('compass');
    expect(arrowTrust('rough', 5, 1, 3, 11_000).cause).toBe('gps');
  });
});

/** One fix a second. */
function walk(kind: GuideKind, fixes: { d: number; err: number }[], start: Arrival = START_ARRIVAL) {
  let s = start;
  return fixes.map(({ d, err }, i) => (s = stepArrival(s, kind, aimM(d), err, i * 1000)).phase);
}
const stay = (d: number, err: number, n: number) => Array.from({ length: n }, () => ({ d, err }));

describe('stepArrival', () => {
  it('arrives after two seconds inside, not on one fix', () => {
    expect(walk('meeting-point', stay(8, 6, 4))).toEqual(['far', 'far', 'here', 'here']);
    expect(walk('meeting-point', [{ d: 8, err: 6 }, { d: 40, err: 6 }, { d: 8, err: 6 }])).not.toContain('here');
  });
  it('never arrives on a fix that is off by 30 m, however close it says you are', () => {
    expect(walk('meeting-point', stay(1, 30, 60))).not.toContain('here');
    expect(walk('stage', stay(1, 30, 60))).not.toContain('here');
  });
  it('needs you closer when the fix is wider', () => {
    expect(walk('meeting-point', stay(14, 8, 5)).at(-1)).toBe('here');
    expect(walk('meeting-point', stay(14, 20, 5)).at(-1)).not.toBe('here');
  });
  it('shows the circle when the GPS error is as big as the way, and not with a good fix', () => {
    expect(walk('amenity', stay(28, 30, 3)).at(-1)).toBe('near');
    expect(walk('amenity', stay(18, 6, 3)).at(-1)).toBe('far');
  });
  it('stays here while GPS wanders at the edge, and leaves after four clear seconds', () => {
    const here: Arrival = { phase: 'here', insideSince: 0, outsideSince: null };
    expect(walk('meeting-point', [18, 26, 19, 30, 22].map((d) => ({ d, err: 10 })), here).every((p) => p === 'here')).toBe(true);
    expect(walk('meeting-point', stay(60, 8, 6), here)).toEqual(['here', 'here', 'here', 'here', 'far', 'far']);
  });
  it.each([['meeting-point', 15], ['amenity', 15], ['peer', 15], ['sos', 10], ['gate', 20], ['stage', 40]] as const)('gives a %s a circle of %d m', (kind, radius) => {
    expect(walk(kind, stay(radius - 0.5, 5, 4)).at(-1)).toBe('here');
    expect(walk(kind, stay(radius + 0.5, 5, 4)).at(-1)).toBe('far');
  });
  it('shows the circle only when the error is over 12 m, and keeps it until you are clearly out of it', () => {
    expect(walk('amenity', stay(15.5, 12, 3)).at(-1)).toBe('far');
    expect(walk('amenity', stay(15.5, 16, 3)).at(-1)).toBe('near');
    expect(walk('amenity', [28, 38, 40].map((d) => ({ d, err: 30 })))).toEqual(['near', 'near', 'far']);
  });
  it.each(['peer', 'sos'] as const)('never calls a %s close from a phone that sent only approximate location', (kind) => {
    const errorM = positionErrorM(8, 0, 2000);
    for (const d of [1900, 1500, 500, 100, 20]) expect(walk(kind, stay(d, errorM, 5)).at(-1)).toBe('far');
    expect(arrowTrust('sure', 8, 1900, errorM, 0, 0, 2000).trust).not.toBe('sure');
  });
});

describe('course', () => {
  it('gives a near or wide target a wider door, and a rough arrow too', () => {
    expect(courseDoor(5, 500, 'meeting-point')).toBe(12);
    expect(courseDoor(5, 100, 'stage')).toBe(16);
    expect(courseDoor(45, 500, 'meeting-point')).toBeCloseTo(22.5);
    // errDeg is 180 without a direction, and a rough arrow can have up to 60.
    expect([60, 180].map((errDeg) => courseDoor(errDeg, 500, 'meeting-point'))).toEqual([30, 30]);
  });
  it('needs six degrees more to leave than to enter', () => {
    expect(onCourse(false, 15, 12)).toBe(false);
    expect(onCourse(true, 15, 12)).toBe(true);
    expect(onCourse(true, 19, 12)).toBe(false);
    expect(onCourse(true, NaN, 12)).toBe(false);
  });
  it('rests dead straight on course and leaves without a jump', () => {
    expect(settle(4, 12)).toBe(0);
    expect(settle(-35, 12)).toBe(-35);
    let last = settle(-180, 12);
    for (let a = -180; a <= 180; a += 0.5) {
      const d = settle(a, 12);
      expect(d - last).toBeGreaterThanOrEqual(0);
      expect(d - last).toBeLessThan(1);
      last = d;
    }
  });
});

const run = (steps: { ms: number; on?: boolean; d?: number; err?: number; trust?: Trust; phase?: Phase; kind?: GuideKind }[], state: CueState = START_CUES, from = 0) => {
  let s = state;
  let t = from;
  const cues: { cue: Cue; t: number }[] = [];
  for (const { ms, on = false, d = 300, err = 8, trust = 'sure', phase = 'far', kind = 'meeting-point' } of steps) {
    for (const end = t + ms; t < end; t += 100) {
      const r = nextCue(s, { t, onCourse: on, distanceM: d, errorM: err, kind, trust, phase });
      s = r.state;
      if (r.cue) cues.push({ cue: r.cue, t });
    }
  }
  return { names: cues.map((c) => c.cue), cues, state: s };
};

describe('nextCue', () => {
  it('ticks one time when you face it, then stays quiet', () => {
    expect(run([{ ms: 1000 }, { ms: 60_000, on: true }]).names).toEqual(['face']);
  });
  it('says off course only after you held it and lost it for 1.5 s', () => {
    expect(run([{ ms: 5000, on: true }, { ms: 1000 }, { ms: 5000, on: true }]).names).toEqual(['face']);
    const r = run([{ ms: 5000, on: true }, { ms: 5000 }]);
    expect(r.names).toEqual(['face', 'drift']);
    expect(r.cues[1]!.t).toBeGreaterThanOrEqual(6500);
  });
  it('beats faster as you come closer, only on course, and also with a rough arrow', () => {
    const far = run([{ ms: 20_000, on: true, d: 70 }]).names.filter((c) => c === 'beat').length;
    const near = run([{ ms: 20_000, on: true, d: 20, trust: 'rough' }]).names.filter((c) => c === 'beat').length;
    expect(near).toBeGreaterThan(far * 2);
    expect(run([{ ms: 20_000, d: 20 }]).names).toEqual([]);
    expect(beatEveryMs(200, 'meeting-point')).toBeNull();
  });
  it('tells the hand one time that it cannot guide any more', () => {
    expect(run([{ ms: 5000, on: true }, { ms: 60_000, trust: 'none' }]).names).toEqual(['face', 'look']);
    expect(run([{ ms: 60_000, trust: 'none' }]).names).toEqual([]);
  });
  it('celebrates one time, and only after a walk in from outside', () => {
    expect(run([{ ms: 3000, d: 5, phase: 'here' }]).names).toEqual([]);
    const loop = [{ ms: 3000, d: 60 }, { ms: 3000, d: 5, phase: 'here' as const }];
    expect(run([...loop, ...loop, ...loop]).names).toEqual(['arrive']);
  });
  it('celebrates a walk back in when the guide started at the spot, one time', () => {
    const back = [{ ms: 60_000, d: 200 }, { ms: 5000, d: 5, phase: 'here' as const }];
    expect(run([{ ms: 5000, d: 5, phase: 'here' }, ...back, ...back]).names).toEqual(['arrive']);
  });
  it('counts only a fix past the radius and the GPS error as outside, and twice the error for a guide that starts on the spot', () => {
    const from = (...ds: number[]) => run([...ds.map((d) => ({ ms: 3000, d, err: 14 })), { ms: 3000, d: 5, err: 14, phase: 'here' }]).names;
    expect(from(29)).toEqual([]);
    expect(from(29.5)).toEqual(['arrive']);
    expect(from(29, 43)).toEqual([]);
    expect(from(29, 43.5)).toEqual(['arrive']);
    // The time before the first position says nothing about the start.
    expect(from(NaN, 29.5)).toEqual(['arrive']);
    expect(from(NaN, 29, 43)).toEqual([]);
  });
  it('keeps the hand quiet in the circle, where the arrow has no direction', () => {
    expect(run([{ ms: 20_000, on: true, d: 20, err: 30, trust: 'rough', phase: 'near' }]).names).toEqual([]);
    expect(run([{ ms: 5000, on: true }, { ms: 20_000, on: true, d: 20, err: 30, trust: 'rough', phase: 'near' }]).names).toEqual(['face', 'look']);
  });
  it('says "look" at most one time in 20 s', () => {
    const lost = [{ ms: 1200, on: true }, { ms: 2000, trust: 'none' as const }];
    const looks = run(Array.from({ length: 20 }, () => lost).flat()).cues.filter((c) => c.cue === 'look').map((c) => c.t);
    expect(looks).toHaveLength(3);
    looks.slice(1).forEach((t, i) => expect(t - looks[i]!).toBeGreaterThanOrEqual(20_000));
  });
  it('gives no pulse storm when the course flickers', () => {
    const faces = run(Array.from({ length: 50 }, () => [{ ms: 100, on: true }, { ms: 100 }]).flat()).cues.map((c) => c.t);
    expect(faces.length).toBeGreaterThan(5);
    faces.slice(1).forEach((t, i) => expect(t - faces[i]!).toBeGreaterThanOrEqual(1000));
  });
  it('does not tick again for a short loss of a course that you held', () => {
    expect(run([{ ms: 5000, on: true }, { ms: 1400 }, { ms: 1400, on: true }, { ms: 1400 }, { ms: 5000, on: true }]).names).toEqual(['face']);
  });
  it('does not tick with each step when a pocket hides the direction for a moment', () => {
    const step = [{ ms: 500, on: true }, { ms: 500, trust: 'none' as const }];
    const steps = Array.from({ length: 30 }, () => step).flat();
    expect(run(steps).names).toEqual(['face']);
    // The way is still news: off course between the gaps, and on course again after a real loss.
    expect(run([...steps, ...Array.from({ length: 5 }, () => [{ ms: 500 }, { ms: 500, trust: 'none' as const }]).flat()]).names).toEqual(['face', 'drift']);
    expect(run([...steps, { ms: 2000, trust: 'none' }, { ms: 5000, on: true }]).names).toEqual(['face', 'look', 'face']);
  });
  it('says "look" when you stay at the edge of an area or the fixes stop inside it', () => {
    expect(run([{ ms: 5000, on: true }, { ms: 9000, d: 2, trust: 'none', kind: 'zone' }]).names).toEqual(['face']);
    expect(run([{ ms: 5000, on: true }, { ms: 11_000, d: 0, trust: 'none', kind: 'zone' }]).names).toEqual(['face', 'look']);
    // Too wide for an arrival, so there is nothing to wait for.
    expect(run([{ ms: 5000, on: true }, { ms: 2000, d: 0, err: 26, trust: 'none', kind: 'zone' }]).names).toEqual(['face', 'look']);
  });
});

describe('the rest', () => {
  it('plants a flag at places, never at a person', () => {
    expect((['meeting-point', 'amenity', 'gate', 'stage', 'zone'] as const).every(plantsFlag)).toBe(true);
    expect(plantsFlag('peer') || plantsFlag('sos')).toBe(false);
  });
  it('switches everything off in the background and always gets fixes near the target', () => {
    expect(guidePower({ active: false, distanceM: 50, lowPower: false, phase: 'far', idleMs: 0 })).toBeNull();
    expect(guidePower({ active: true, distanceM: 50, lowPower: false, phase: 'far', idleMs: 0 })).toMatchObject({ accuracy: 'highest', distanceInterval: 0, keepAwake: true });
    expect(guidePower({ active: true, distanceM: 900, lowPower: true, phase: 'far', idleMs: 61_000 })).toMatchObject({ accuracy: 'high', timeInterval: 5000, keepAwake: false });
  });
  it('drops a fix that nobody can walk to, and takes it after a long gap', () => {
    const prev = { coord: HERE, accuracyM: 8, t: 0 };
    expect(acceptFix(prev, { coord: at(0, 200), accuracyM: 8, t: 1000 })).toBe(false);
    expect(acceptFix(prev, { coord: at(0, 200), accuracyM: 8, t: 20_000 })).toBe(true);
    expect(acceptFix(prev, { coord: at(0, 5), accuracyM: 150, t: 1000 })).toBe(false);
  });
  it('trusts an old position less', () => {
    expect(positionErrorM(8, 0)).toBe(8);
    expect(positionErrorM(8, 30_000)).toBeGreaterThan(35);
    expect(positionErrorM(8, 0, 8, 60_000)).toBeGreaterThan(30);
    expect(positionErrorM(null, 0)).toBe(100);
  });
  it('trusts a person less when their phone sent no accuracy, and never adds more than 150 m for their steps', () => {
    expect(positionErrorM(0, 0, null)).toBe(100);
    expect(positionErrorM(0, 0, 0)).toBe(0);
    expect(positionErrorM(0, 0, 8, 1000)).toBeCloseTo(9.25);
    expect(positionErrorM(0, 0, 8, 60_000)).toBeCloseTo(83);
    // The limit is the walk of the 2 minutes for which the app keeps a friend.
    expect(positionErrorM(0, 0, 8, 119_000)).toBeCloseTo(156.75);
    expect(positionErrorM(0, 0, 8, 120_000)).toBe(158);
    expect(positionErrorM(0, 0, 8, 3_600_000)).toBe(158);
  });
  it('lets your own fix age at walking speed after 5 s', () => {
    expect([5000, 6000, 45_000].map((ms) => positionErrorM(8, ms))).toEqual([8, 9.25, 58]);
  });
  it('takes its sensor steps and its sleep from the power mode and the arrival', () => {
    const power = (over: Partial<Parameters<typeof guidePower>[0]>) => guidePower({ active: true, distanceM: 50, lowPower: false, phase: 'far', idleMs: 0, ...over });
    expect([power({}), power({ lowPower: true }), power({ distanceM: 900, lowPower: true })].map((p) => p?.attitudeMs)).toEqual([10, 30, 30]);
    const awake = (phase: Phase) => [19_000, 21_000, 59_000, 61_000].map((idleMs) => power({ phase, idleMs })?.keepAwake);
    expect(awake('far')).toEqual([true, true, true, false]);
    expect(awake('here')).toEqual([true, false, false, false]);
  });
  it('keeps the strong SOS pulse for an SOS', () => {
    expect(Object.values(CUE_HAPTICS).flat().map((h) => h.kind)).not.toContain('heavy');
    expect(CUE_HAPTICS.arrive).toEqual([{ kind: 'success', atMs: 0 }]);
  });
  it('asks for the best fixes before the first position is known', () => {
    expect(guidePower({ active: true, distanceM: NaN, lowPower: false, phase: 'far', idleMs: 0 })).toMatchObject({ accuracy: 'highest', distanceInterval: 0 });
  });
});

describe('a phone clock that was set back an hour', () => {
  const HOUR = 3_600_000;
  type Steps = Parameters<typeof run>[0];
  /** The first steps end an hour ahead, and the others go on from 0. */
  const over = (before: Steps, after: Steps) => run(after, run(before, START_CUES, HOUR).state).names;
  it('keeps the beats, so the ring swells on', () => {
    const near = { on: true, d: 20 };
    const beats = over([{ ms: 10_000, ...near }], [{ ms: 10_000, ...near }]);
    expect(beats.length).toBeGreaterThan(8);
    expect(new Set(beats)).toEqual(new Set(['beat']));
  });
  it('still says when you face it, lose it, and lose the direction', () => {
    expect(over([{ ms: 1000, on: true }], [{ ms: 1000 }, { ms: 1000, on: true }])).toEqual(['face']);
    // Held for a second before and a second after.
    expect(over([{ ms: 1000, on: true }], [{ ms: 3000, on: true }, { ms: 2000 }])).toEqual(['drift']);
    expect(over([{ ms: 5000, on: true }, { ms: 1000 }], [{ ms: 2000 }])).toEqual(['drift']);
    expect(over([{ ms: 5000, on: true }, { ms: 1000, trust: 'none' }], [{ ms: 2000, trust: 'none' }])).toEqual(['look']);
    // The 20 s between two of them start again.
    const lost: Steps = [{ ms: 1200, on: true }, { ms: 2000, trust: 'none' }];
    expect(over(lost, Array.from({ length: 10 }, () => lost).flat())).toContain('look');
  });
  it('still arrives, and still leaves', () => {
    const go = (d: number, start: Arrival) => {
      let s = stepArrival(start, 'meeting-point', aimM(d), 6, HOUR);
      return [0, 1000, 2000, 3000, 4000].map((t) => (s = stepArrival(s, 'meeting-point', aimM(d), 6, t)).phase);
    };
    expect(go(5, START_ARRIVAL)).toEqual(['far', 'far', 'here', 'here', 'here']);
    expect(go(80, { phase: 'here', insideSince: null, outsideSince: null })).toEqual(['here', 'here', 'here', 'here', 'far']);
  });
  it('takes a fix from the place where you are by now', () => {
    const last = { coord: HERE, accuracyM: 8, t: HOUR };
    expect(acceptFix(last, { coord: at(0, 200), accuracyM: 8, t: 0 })).toBe(true);
  });
});

/** Walks one step a second and runs the rules in the order the guide runs them. */
function journey(path: Coord[], targetAt: (second: number) => GuideTarget, errorM = 6) {
  let arrival = START_ARRIVAL;
  let cues = START_CUES;
  let on = false;
  const steps = path.map((self, second) => {
    const target = targetAt(second);
    const aim = aimAt(target, self);
    const next = path[second + 1] ?? self;
    const facing = aimAt({ kind: 'stage', coord: next }, self).bearingDeg;
    const { trust, errDeg } = arrowTrust('sure', 8, aim.distanceM, errorM);
    arrival = stepArrival(arrival, target.kind, aim, errorM, second * 1000);
    const off = ((aim.bearingDeg - facing + 540) % 360) - 180;
    on = trust !== 'none' && onCourse(on, off, courseDoor(errDeg, aim.distanceM, target.kind));
    const r = nextCue(cues, { t: second * 1000, onCourse: on, distanceM: aim.distanceM, errorM, kind: target.kind, trust, phase: arrival.phase });
    cues = r.state;
    return { aim, off, phase: arrival.phase, cue: r.cue };
  });
  return { steps, phases: steps.map((s) => s.phase), arrivals: steps.filter((s) => s.cue === 'arrive').length };
}
/** From one point to another at walking speed. */
const line = (e1: number, n1: number, e2: number, n2: number) => {
  const seconds = Math.ceil(Math.hypot(e2 - e1, n2 - n1) / 1.25);
  return Array.from({ length: seconds + 1 }, (_, i) => at(e1 + ((e2 - e1) * i) / seconds, n1 + ((n2 - n1) * i) / seconds));
};
const wait = (e: number, n: number, seconds: number) => Array.from({ length: seconds }, () => at(e, n));
const place = (kind: GuideKind, e: number, n: number) => (): GuideTarget => ({ kind, coord: at(e, n) });

describe('a whole walk', () => {
  it('leads to the spot, arrives one time, and lets you leave', () => {
    const { steps, phases, arrivals } = journey([...line(0, 0, 0, 98), ...wait(0, 98, 4), ...line(0, 98, 0, 20)], place('meeting-point', 0, 100));
    const first = phases.indexOf('here');
    expect(steps[first]!.aim.distanceM).toBeLessThanOrEqual(ARRIVE_M['meeting-point']);
    expect(steps[0]!.cue).toBe('face');
    expect(arrivals).toBe(1);
    expect(phases.at(-1)).toBe('far');
  });
  it('never arrives when you walk past, and ends with the target behind you', () => {
    const { steps, phases, arrivals } = journey(line(-100, 30, 100, 30), place('meeting-point', 0, 0));
    expect(phases).not.toContain('here');
    expect(arrivals).toBe(0);
    expect(Math.abs(steps.at(-2)!.off)).toBeGreaterThan(135);
  });
  it('follows a friend who walks on, and does not celebrate them twice', () => {
    const friend = (s: number): GuideTarget => ({ kind: 'peer', coord: at(0, s < 60 ? 50 : 50 + (s - 60) * 2) });
    const { phases, arrivals, steps } = journey([...line(0, 0, 0, 48), ...wait(0, 48, 120)], friend);
    expect(phases).toContain('here');
    expect(phases.at(-1)).toBe('far');
    expect(steps.at(-1)!.aim.distanceM).toBeGreaterThan(100);
    const back = journey([...line(0, 0, 0, 48), ...wait(0, 48, 60), ...line(0, 48, 0, 150), ...line(0, 150, 0, 48), ...wait(0, 48, 5)], place('peer', 0, 50));
    expect(back.phases).toContain('far');
    expect(back.phases.at(-1)).toBe('here');
    expect([arrivals, back.arrivals]).toEqual([1, 1]);
  });
  it('arrives at the chosen one of two stages whose circles overlap', () => {
    expect(journey(wait(30, 0, 4), place('stage', 0, 0)).phases.at(-1)).toBe('here');
    expect(journey(wait(30, 0, 4), place('stage', 60, 0)).phases.at(-1)).toBe('here');
    // From stage A to stage B: standing at A is not an arrival at B.
    const { steps, phases, arrivals } = journey(line(0, 0, 60, 0), place('stage', 60, 0));
    expect(phases[0]).toBe('far');
    expect(steps[phases.indexOf('here')]!.aim.distanceM).toBeLessThanOrEqual(ARRIVE_M.stage);
    expect(arrivals).toBe(1);
  });
  it('enters an area at its edge, not near it', () => {
    const rings = [[pt(50, -80), pt(150, -80), pt(150, 80), pt(50, 80)]];
    const area = (): GuideTarget => ({ kind: 'zone', coord: at(100, 0), rings });
    expect(journey(wait(49, 0, 30), area).phases).not.toContain('here');
    const { steps, phases, arrivals } = journey(line(0, 0, 60, 0), area);
    expect(steps[phases.indexOf('here')]!.aim).toMatchObject({ inside: true, distanceM: 0, bearingDeg: NaN });
    expect(arrivals).toBe(1);
  });
  it('shows the circle, not the flag, when GPS is poor all the way in', () => {
    const { phases, arrivals } = journey([...line(0, 0, 0, 100), ...wait(0, 100, 30)], place('amenity', 0, 100), 30);
    expect(phases.at(-1)).toBe('near');
    expect(phases).not.toContain('here');
    expect(arrivals).toBe(0);
  });
});

interface Noisy {
  kind: GuideKind;
  /** Start, in metres east of the target. */
  from: number;
  /** Real GPS error, and the one that the phone reports. */
  gps: number;
  reported?: number;
  rings?: GuideTarget['rings'];
  /** Accuracy that a friend's phone sent, and how far off their position really is. */
  accuracyM?: number | null;
  targetOffM?: number;
  still?: boolean;
}
function noise(seed: number) {
  let r = seed;
  // mulberry32
  const random = () => {
    r = (r + 0x6d2b79f5) | 0;
    let z = Math.imul(r ^ (r >>> 15), 1 | r);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4_294_967_296;
  };
  return { random, normal: () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()) };
}

/** A walk at 20 steps a second with one fix a second. The GPS error wanders, as a real one does, and so does the hand. */
function noisyWalk(seed: number, o: Noisy) {
  const { normal } = noise(seed);
  const errorM = positionErrorM(o.reported ?? o.gps, 0, o.accuracyM);
  const target: GuideTarget = { kind: o.kind, coord: at((o.targetOffM ?? 0) * Math.cos(seed), (o.targetOffM ?? 0) * Math.sin(seed)), rings: o.rings };
  let x = o.from;
  let drift = [normal() * o.gps * 0.7, normal() * o.gps * 0.7];
  let aim = aimAt(target, at(x, 0));
  let arrival = START_ARRIVAL;
  let cues = START_CUES;
  let trust: Trust = 'none';
  let on = false;
  let sure = 0;
  let wrong = 0;
  const played: { cue: Cue; t: number }[] = [];
  for (let t = 0; t < 150_000; t += 50) {
    if (!o.still && arrival.phase !== 'here' && x > 0) x -= 1.25 / 20;
    if (t % 1000 === 0) {
      drift = drift.map((d) => d * 0.97 + normal() * o.gps * 0.17);
      aim = aimAt(target, at(x + drift[0]!, drift[1]!));
      arrival = stepArrival(arrival, o.kind, aim, errorM, t);
    }
    const facing = 270 + 12 * Math.sin(t / 900);
    const off = ((aim.bearingDeg - facing + 540) % 360) - 180;
    const q = arrowTrust(trust, 12, aim.distanceM, errorM, 0, 0, o.accuracyM);
    trust = q.trust;
    on = trust !== 'none' && onCourse(on, off, courseDoor(q.errDeg, aim.distanceM, o.kind));
    const step = nextCue(cues, { t, onCourse: on, distanceM: aim.distanceM, errorM, kind: o.kind, trust, phase: arrival.phase });
    cues = step.state;
    if (step.cue) played.push({ cue: step.cue, t });
    if (trust === 'sure' && arrival.phase === 'far') {
      sure++;
      const real = ((270 - facing + 540) % 360) - 180;
      if (Math.abs(((off - real + 540) % 360) - 180) > 45) wrong++;
    }
  }
  return { played, sure, wrong, here: arrival.phase === 'here' };
}
const noisyWalks = (o: Noisy, count = 40) => Array.from({ length: count }, (_, seed) => noisyWalk(seed, o));

const turnOf = (deg: number) => ((deg + 540) % 360) - 180;
/** The drift that guideTargets() gives for an SOS whose position is `ms` older than the call. */
function sosDriftMs(ms: number) {
  const nowMs = Date.parse('2027-04-11T01:00:00Z');
  const position = { lat: 28.5, lng: -81.4, accuracy: 8, capturedAt: new Date(nowMs - ms).toISOString() };
  return guideTargets({
    stagePins: [], amenityPins: [], zones: [], meetingPoints: [], peers: {}, members: [], selfUserId: 'me', blockedUserIds: [], sets: [], days: [], nowMs,
    sos: [{ crewId: 'c1', userId: 'theo', username: 'Theo', raisedAt: new Date(nowMs).toISOString(), position }],
  })[0]!.driftMs;
}
/**
 * A friend walks on at 1.3 m/s, sends one position after 10 s and then no more. You walk to it, GPS 8 m, compass 10 degrees.
 * With `sosMs` it is an SOS instead: the person walked that long after the position, then called and stays there.
 */
function silentPerson(seed: number, from: number, sosMs?: number) {
  const { random, normal } = noise(seed + 1);
  const way = random() * 2 * Math.PI;
  const friendAt = (t: number): [number, number] => [Math.cos(way) * 1.3 * (t / 1000), Math.sin(way) * 1.3 * (t / 1000)];
  const degTo = (a: Coord, [e, n]: [number, number]) => aimAt({ kind: 'peer', coord: at(e, n) }, a).bearingDeg;
  let me: [number, number] = [from, 0];
  let gps = [normal() * 5.6, normal() * 5.6];
  let compass = normal() * 7;
  let trust: Trust = 'none';
  let sure = 0;
  let wrong = 0;
  for (let t = 0; t <= 130_000; t += 1000) {
    const sentAt = t < 10_000 || sosMs !== undefined ? 0 : 10_000;
    const driftMs = sosMs === undefined ? t - sentAt : sosDriftMs(sosMs);
    const spot = friendAt(sentAt);
    gps = gps.map((g) => g * 0.97 + normal() * 1.36);
    compass = compass * 0.95 + normal() * 2.2;
    const fix = at(me[0] + gps[0]!, me[1] + gps[1]!);
    const aim = aimAt({ kind: 'peer', coord: at(...spot) }, fix);
    trust = arrowTrust(trust, 10, aim.distanceM, positionErrorM(8, 0, 8, driftMs), 0, driftMs).trust;
    if (trust === 'sure') {
      sure++;
      if (Math.abs(turnOf(aim.bearingDeg + compass - degTo(at(...me), friendAt(sosMs ?? t)))) > 45) wrong++;
    }
    const left = Math.hypot(spot[0] - me[0], spot[1] - me[1]);
    const step = Math.min(1, 1.3 / left);
    me = [me[0] + (spot[0] - me[0]) * step, me[1] + (spot[1] - me[1]) * step];
  }
  return { sure, wrong };
}
const has = (w: ReturnType<typeof noisyWalk>, cue: Cue) => w.played.some((p) => p.cue === cue);

describe('a noisy walk at 20 steps a second', () => {
  const rings = [[pt(-40, -40), pt(40, -40), pt(40, 40), pt(-40, 40)]];
  it('walks into an area with the arrival pulse and no warning before it', () => {
    expect(noisyWalk(0, { kind: 'zone', from: 150, gps: 0, reported: 3, rings }).played.map((p) => p.cue).filter((c) => c !== 'beat')).toEqual(['face', 'arrive']);
    for (const gps of [1, 5]) {
      const walks = noisyWalks({ kind: 'zone', from: 150, gps, rings });
      expect(walks.every((w) => has(w, 'arrive'))).toBe(true);
      expect(walks.filter((w) => has(w, 'look'))).toHaveLength(0);
    }
  });
  it.each([6, 14])('plays no arrival for a person who never left the spot, GPS %d m', (gps) => {
    const walks = noisyWalks({ kind: 'meeting-point', from: 0, gps, still: true });
    expect(walks.filter((w) => w.here).length).toBeGreaterThan(30);
    expect(walks.filter((w) => has(w, 'arrive'))).toHaveLength(0);
  });
  it.each([
    // The first number is how many of 100 arrivals may miss the pulse.
    [4, 'meeting-point', 45, 14], [3, 'meeting-point', 35, 8], [3, 'stage', 60, 8], [3, 'stage', 75, 14],
  ] as const)('misses the pulse at most %d times in 100 on a walk to a %s from %d m, GPS %d m', (most, kind, from, gps) => {
    const arrived = noisyWalks({ kind, from, gps }, 100).filter((w) => w.here);
    expect(arrived.length).toBeGreaterThan(95);
    expect(arrived.filter((w) => !has(w, 'arrive')).length).toBeLessThanOrEqual(most);
  });
  it.each([
    [0, 'meeting-point', 0, 8], [3, 'meeting-point', 0, 14], [8, 'meeting-point', 10, 14], [0, 'stage', 10, 14], [3, 'stage', 30, 14],
  ] as const)('plays a false pulse at most %d times in 100 for a start on the spot of a %s, %d m from its pin, GPS %d m', (most, kind, from, gps) => {
    const walks = noisyWalks({ kind, from, gps, still: true }, 100);
    expect(walks.filter((w) => w.here).length).toBeGreaterThan(75);
    expect(walks.filter((w) => has(w, 'arrive')).length).toBeLessThanOrEqual(most);
  });
  it.each([150, 300])('gives no sure arrow that is far off to a friend who went silent while walking, from %d m', (from) => {
    const walks = Array.from({ length: 60 }, (_, seed) => silentPerson(seed, from));
    const sure = walks.reduce((n, w) => n + w.sure, 0);
    expect(sure).toBeGreaterThan(1000);
    // What is left is the rare fix and compass that are both far worse than they report.
    expect(walks.reduce((n, w) => n + w.wrong, 0) / sure).toBeLessThan(0.001);
  });
  it.each([15, 29, 31])('gives no sure arrow that is far off to a person who walked for %d s between their last position and the SOS', (seconds) => {
    const walks = Array.from({ length: 60 }, (_, seed) => silentPerson(seed, 150, seconds * 1000));
    const sure = walks.reduce((n, w) => n + w.sure, 0);
    expect(sure).toBeGreaterThan(1000);
    expect(walks.reduce((n, w) => n + w.wrong, 0) / sure).toBeLessThan(0.001);
  });
  it('shows no sure arrow to a friend whose phone sent no accuracy', () => {
    const friend = { kind: 'peer', from: 80, gps: 6, targetOffM: 60 } as const;
    expect(noisyWalks({ ...friend, accuracyM: null }).reduce((n, w) => n + w.sure, 0)).toBe(0);
    // The fault that this guards against: 0 says that the position is perfect.
    expect(noisyWalks({ ...friend, accuracyM: 0 }).reduce((n, w) => n + w.wrong, 0)).toBeGreaterThan(1000);
    // From far away too: without a number the position can be off by kilometres.
    expect(noisyWalks({ kind: 'sos', from: 1500, gps: 8, targetOffM: 2000, accuracyM: null }, 5).reduce((n, w) => n + w.sure, 0)).toBe(0);
  });
  it.each([[95, 25], [98, 15], [105, 8]])('keeps the word when their accuracy is %d m and your own GPS of %d m changes by a quarter each second', (accuracyM, gps) => {
    const { normal } = noise(1);
    let arrival = stepArrival(START_ARRIVAL, 'sos', aimM(50), 100, 0);
    let changes = 0;
    for (let s = 1; s <= 400; s++) {
      const next = stepArrival(arrival, 'sos', aimM(50), positionErrorM(gps * (1 + 0.25 * normal()), 0, accuracyM), s * 1000);
      if (next.phase !== arrival.phase) changes++;
      arrival = next;
    }
    expect(arrival.phase).toBe('near');
    expect(changes).toBe(0);
  });
});

/** The exact values of the design, each one at its border. */
describe('the numbers of the design', () => {
  const trustOf = (prev: Trust, headingErrDeg: number, selfAgeMs = 0) => arrowTrust(prev, headingErrDeg, 100_000, 0, selfAgeMs).trust;
  const here: Arrival = { phase: 'here', insideSince: 0, outsideSince: null };
  it('trust: sure to 25 degrees, rough to 55, and 5 more on the way down', () => {
    expect([25, 25.1, 55, 55.1].map((e) => trustOf('none', e))).toEqual(['sure', 'rough', 'rough', 'none']);
    expect([25, 25.1].map((e) => trustOf('rough', e))).toEqual(['sure', 'rough']);
    expect([30, 30.1, 60, 60.1].map((e) => trustOf('sure', e))).toEqual(['sure', 'rough', 'rough', 'none']);
    expect([60, 60.1].map((e) => trustOf('rough', e))).toEqual(['rough', 'none']);
  });
  it('trust: your own fix is good to 10 s and useful to 90 s, a person to 2 min', () => {
    expect([10_000, 10_001, 90_000, 90_001].map((age) => trustOf('sure', 5, age))).toEqual(['sure', 'rough', 'rough', 'none']);
    expect([120_000, 120_001].map((drift) => arrowTrust('sure', 5, 5000, 10, 0, drift).trust)).toEqual(['sure', 'rough']);
  });
  it('trust: a person whose position is off by more than 100 m, or by nobody knows how much, gets no sure arrow, from any distance', () => {
    expect([undefined, 0, 100, 101, 2000, null].map((m) => arrowTrust('sure', 5, 100_000, m ?? 100, 0, 0, m).trust)).toEqual(['sure', 'sure', 'sure', 'rough', 'rough', 'rough']);
  });
  it('course: a door of 12 to 16 degrees when sure, up to 30 when rough, and 6 more to leave', () => {
    expect([[10, 100_000], [10, 1], [24, 100_000], [25, 100_000], [59, 1], [60, 1]].map(([errDeg, d]) => courseDoor(errDeg!, d!, 'meeting-point'))).toEqual([12, 16, 12, 12.5, 29.5, 30]);
    expect([12, 12.1].map((off) => onCourse(false, off, 12))).toEqual([true, false]);
    expect([18, -18, 18.1].map((off) => onCourse(true, off, 12))).toEqual([true, true, false]);
  });
  it('arrival: 2 s inside, 4 s outside', () => {
    const steps = (start: Arrival, d: number, times: number[]) => { let s = start; return times.map((t) => (s = stepArrival(s, 'meeting-point', aimM(d), 5, t)).phase); };
    expect(steps(START_ARRIVAL, 5, [0, 1999, 2000])).toEqual(['far', 'far', 'here']);
    expect(steps(here, 100, [0, 3999, 4000])).toEqual(['here', 'here', 'far']);
  });
  it('arrival: no fix over 25 m, and half of the error over 10 m comes off the circle, down to half of it', () => {
    const last = (kind: GuideKind, d: number, err: number) => walk(kind, stay(d, err, 4)).at(-1);
    expect([[7, 25], [7, 25.1]].map(([d, err]) => last('meeting-point', d!, err!) === 'here')).toEqual([true, false]);
    expect([[14.9, 10], [9.9, 20], [10.1, 20], [7.4, 25], [7.6, 25]].map(([d, err]) => last('meeting-point', d!, err!) === 'here')).toEqual([true, true, false, true, false]);
    expect([[34.9, 20], [35.1, 20]].map(([d, err]) => last('stage', d!, err!) === 'here')).toEqual([true, false]);
    expect([[4.9, 25], [5.1, 25]].map(([d, err]) => last('sos', d!, err!) === 'here')).toEqual([true, false]);
  });
  it('arrival: leaving takes 1.6 times the circle or 10 m more, and the GPS error, of which 30 m count', () => {
    const left = (kind: GuideKind, d: number, err: number) => walk(kind, stay(d, err, 5), here).at(-1) === 'far';
    expect([left('meeting-point', 32.9, 8), left('meeting-point', 33.1, 8)]).toEqual([false, true]);
    expect([left('stage', 71.9, 8), left('stage', 72.1, 8)]).toEqual([false, true]);
    expect([left('meeting-point', 54.9, 90), left('meeting-point', 55.1, 90)]).toEqual([false, true]);
  });
  it('near: only between 12 and 100 m of error, kept from 10 to 115 m, and 1.3 times as far to leave', () => {
    const last = (d: number, err: number, start?: Arrival) => walk('peer', stay(d, err, 1), start)[0];
    expect([12, 12.1, 100, 100.1].map((err) => last(14.5, err))).toEqual(['far', 'near', 'near', 'far']);
    expect([[99.9, 100], [100.1, 100]].map(([d, err]) => last(d!, err!))).toEqual(['near', 'far']);
    const near: Arrival = { ...START_ARRIVAL, phase: 'near' };
    expect([last(129, 100, near), last(131, 100, near)]).toEqual(['near', 'far']);
    expect([10, 10.1, 115, 115.1].map((err) => last(16, err, near))).toEqual(['far', 'near', 'near', 'far']);
  });
  it('pulses: held for 2 s, lost for 1.5 s, the two beats of a drift 140 ms apart', () => {
    expect(run([{ ms: 2000, on: true }, { ms: 5000 }]).names).toEqual(['face']);
    expect(run([{ ms: 2100, on: true }, { ms: 5000 }]).names).toEqual(['face', 'drift']);
    expect(run([{ ms: 3000, on: true }, { ms: 1500 }, { ms: 3000, on: true }]).names).toEqual(['face']);
    expect(run([{ ms: 3000, on: true }, { ms: 1600 }, { ms: 500, on: true }]).cues[1]).toEqual({ cue: 'drift', t: 4500 });
    expect(CUE_HAPTICS).toMatchObject({ face: [{ kind: 'light', atMs: 0 }], drift: [{ kind: 'light', atMs: 0 }, { kind: 'light', atMs: 140 }], beat: [{ kind: 'selection' }], look: [{ kind: 'warning' }] });
  });
  it('pulses: one "look" after 1.5 s without a direction', () => {
    expect(run([{ ms: 3000, on: true }, { ms: 5000, trust: 'none' }]).cues[1]).toEqual({ cue: 'look', t: 4500 });
  });
  it('pulses: beats from 60 m outside the circle, every 4 s down to every 0.7 s', () => {
    expect([75.1, 75, 45, 15, 3].map((d) => beatEveryMs(d, 'meeting-point'))).toEqual([null, 4000, 2350, 700, 700]);
    expect([100.1, 100, 40].map((d) => beatEveryMs(d, 'stage'))).toEqual([null, 4000, 700]);
  });
  it('sensors: near is 300 m, with the steps of each mode and the sleep', () => {
    const power = (distanceM: number, lowPower: boolean, idleMs = 0, phase: Phase = 'far') => guidePower({ active: true, distanceM, lowPower, phase, idleMs })!;
    expect([300, 300.1].flatMap((d) => [power(d, false), power(d, true)]).map((p) => [p.accuracy, p.timeInterval, p.distanceInterval, p.attitudeMs])).toEqual([
      ['highest', 1000, 0, 10], ['high', 2000, 0, 30], ['high', 3000, 5, 10], ['high', 5000, 5, 30],
    ]);
    expect([59_999, 60_000].map((idle) => power(50, false, idle).keepAwake)).toEqual([true, false]);
    expect([19_999, 20_000].map((idle) => power(5, false, idle, 'here').keepAwake)).toEqual([true, false]);
  });
  it('fixes: up to 100 m wide, 8 m/s for the first 15 s, and at least one second of it', () => {
    const prev = { coord: HERE, accuracyM: 0, t: 0 };
    const ok = (d: number, t: number, accuracyM = 0) => acceptFix(prev, { coord: at(0, d), accuracyM, t });
    expect([ok(0, 1000, 100), ok(0, 1000, 100.1)]).toEqual([true, false]);
    expect([ok(79, 10_000), ok(81, 10_000), ok(7.9, 100), ok(8.1, 100)]).toEqual([true, false, true, false]);
    expect([ok(200, 15_000), ok(200, 15_001)]).toEqual([false, true]);
  });
});

describe('edges of the numbers', () => {
  const nowhere = { latitude: NaN, longitude: NaN };
  it('gives no arrow, no arrival and no pulse without a position', () => {
    const a = aimAt({ kind: 'zone', coord: at(0, 30), rings: [[pt(-9, -9), pt(9, -9), pt(0, 9)]] }, nowhere);
    expect(a).toMatchObject({ distanceM: NaN, inside: false });
    expect(arrowTrust('sure', 5, a.distanceM, 8).trust).toBe('none');
    expect(arrowTrust('sure', NaN, 100, 8).trust).toBe('none');
    expect(stepArrival(START_ARRIVAL, 'zone', a, 8, 0)).toBe(START_ARRIVAL);
    expect(nextCue(START_CUES, { t: 0, onCourse: false, distanceM: NaN, errorM: 8, kind: 'zone', trust: 'none', phase: 'far' })).toMatchObject({ cue: null, state: { outside: false } });
  });
  it('drops a fix without a position or without a real accuracy', () => {
    expect(acceptFix(null, { coord: nowhere, accuracyM: 8, t: 0 })).toBe(false);
    expect([null, NaN, -1].map((accuracyM) => acceptFix(null, { coord: HERE, accuracyM, t: 0 }))).toEqual([false, false, false]);
    expect(acceptFix(null, { coord: HERE, accuracyM: 0, t: 0 })).toBe(true);
  });
  it('points nowhere at 0 m, and is there without a celebration', () => {
    const { steps, phases, arrivals } = journey(wait(0, 0, 4), place('meeting-point', 0, 0));
    expect(steps[0]!.aim.distanceM).toBe(0);
    expect(arrowTrust('sure', 5, 0, 8).trust).toBe('none');
    expect(phases.at(-1)).toBe('here');
    expect(arrivals).toBe(0);
  });
  it('is right 20 km away, also for an area', () => {
    const rings = [[pt(0, 20_000), pt(200, 20_000), pt(200, 20_300), pt(0, 20_300)]];
    const a = aimAt({ kind: 'zone', coord: at(100, 20_150), rings }, HERE);
    expect(a.distanceM).toBeCloseTo(20_000, -1);
    expect(a.distanceM).toBeCloseTo(haversineDistance(HERE, a.coord), 6);
    expect(arrowTrust('none', 8, a.distanceM, 10).trust).toBe('sure');
    expect(stepArrival(START_ARRIVAL, 'zone', a, 10, 0).phase).toBe('far');
    expect(beatEveryMs(a.distanceM, 'zone')).toBeNull();
  });
  it('takes the short way across the date line, for a pin and for an area', () => {
    const self = { latitude: -17, longitude: 179.9995 };
    const pin = aimAt({ kind: 'stage', coord: { latitude: -17, longitude: -179.9995 } }, self);
    expect(pin.distanceM).toBeCloseTo(106.3, 0);
    expect(pin.bearingDeg).toBeCloseTo(90, 0);
    const west = 179.9999;
    const east = -179.999;
    const ring: [number, number][] = [[west, -17.001], [east, -17.001], [east, -16.999], [west, -16.999]];
    const area: GuideTarget = { kind: 'zone', coord: { latitude: -17, longitude: -179.9996 }, rings: [ring] };
    const edge = aimAt(area, self);
    expect(edge.distanceM).toBeCloseTo(42.5, 0);
    expect(edge.bearingDeg).toBeCloseTo(90, 0);
    const fromEast = aimAt(area, { latitude: -17, longitude: -179.998 });
    expect(fromEast.bearingDeg).toBeCloseTo(270, 0);
    expect(aimAt(area, { latitude: -17, longitude: -179.9996 }).inside).toBe(true);
    expect(aimAt(area, { latitude: -17, longitude: 179.99995 }).inside).toBe(true);
    const overLine = aimAt({ ...area, rings: [ring.map(([lng, lat]) => [lng === west ? -179.9999 : lng, lat])] }, self);
    expect(overLine.coord.longitude).toBeCloseTo(-179.9999, 5);
  });
  it('stays a real number at the poles', () => {
    const across = aimAt({ kind: 'stage', coord: { latitude: 89.999, longitude: 180 } }, { latitude: 89.999, longitude: 0 });
    expect(across.distanceM).toBeCloseTo(222.4, 0);
    expect(across.bearingDeg).toBeCloseTo(0, 0);
    for (const latitude of [90, -90]) {
      const near = latitude * 0.99999;
      const rings: [number, number][][] = [[[0, near], [90, near], [180, near], [-90, near]]];
      const a = aimAt({ kind: 'zone', coord: { latitude: near, longitude: 0 }, rings }, { latitude, longitude: 0 });
      expect(a.distanceM).toBeCloseTo(100.1, 0);
      expect(Math.abs(a.coord.longitude)).toBeLessThanOrEqual(180);
      expect(Number.isFinite(a.coord.latitude)).toBe(true);
    }
  });
});
