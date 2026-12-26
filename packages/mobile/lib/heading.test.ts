import { describe, expect, it } from 'vitest';
import {
  alignHeading, attitudeFacing, chase, dropFutureHand, headingSource, initHeading, loseCompass, readHeading, readTrueHeading, stepCompass, stepCourse, stepFacing, stepField,
  stepWalk, wrap180, wrap360, type HeadingState,
} from './heading';

const rad = (d: number) => (d * Math.PI) / 180;
const near = (a: number, b: number, tol = 0.01) => expect(Math.abs(wrap180(a - b))).toBeLessThan(tol);

describe('readTrueHeading', () => {
  it('reads a negative Android true heading as true north, not as unknown', () => {
    // Orlando, west declination: mag 3 gives (3 - 7) % 360 = -4 in Kotlin.
    expect(readTrueHeading({ trueHeading: -4, magHeading: 3, accuracy: 3 }, null)).toEqual({ deg: 356, declination: -7 });
  });
  it('uses the known declination while true north is unknown', () => {
    expect(readTrueHeading({ trueHeading: -1, magHeading: 10, accuracy: 3 }, -7).deg).toBe(3);
    expect(readTrueHeading({ trueHeading: -1, magHeading: 10, accuracy: 3 }, null).deg).toBe(10);
  });
  it('has no jump anywhere on the circle', () => {
    let last: number | null = null;
    for (let mag = 0; mag < 720; mag += 1) {
      const m = mag % 360;
      const { deg } = readTrueHeading({ magHeading: m, trueHeading: (m - 7.3) % 360, accuracy: 3 }, null);
      if (last !== null) expect(Math.abs(wrap180(deg - last))).toBeLessThan(1.5);
      last = deg;
    }
  });
});

describe('attitudeFacing', () => {
  it('keeps one direction from flat to upright and a little beyond', () => {
    for (let p = -30; p <= 90; p += 5) {
      const f = attitudeFacing({ yaw: rad(-40), pitch: rad(p), roll: 0 });
      near(f.deg, 40);
      expect(f.usable).toBe(true);
    }
    // 105 degrees up, as the ZXY angles write it.
    near(attitudeFacing({ yaw: rad(-40 + 180), pitch: rad(75), roll: rad(180) }).deg, 40);
  });
  it('turns with the body when the phone is upright', () => {
    near(attitudeFacing({ yaw: rad(-40), pitch: rad(89), roll: rad(-30) }).deg, 70, 1);
  });
  it('ignores a hand that rolls a flat phone', () => {
    near(attitudeFacing({ yaw: rad(-40), pitch: rad(10), roll: rad(25) }).deg, 40);
  });
  it('has no arrow face down or on its side', () => {
    expect(attitudeFacing({ yaw: 0, pitch: 0, roll: rad(180) }).usable).toBe(false);
    expect(attitudeFacing({ yaw: 0, pitch: rad(5), roll: rad(80) }).usable).toBe(false);
  });
  it('has no arrow with the top end down, on both sides of straight down', () => {
    for (let down = 35; down <= 90; down += 5) {
      expect(attitudeFacing({ yaw: rad(-40), pitch: rad(-down), roll: 0 }).usable).toBe(false);
      // Past straight down the ZXY angles turn round: this one jumped from 40 to 220 degrees.
      expect(attitudeFacing({ yaw: rad(-40 + 180), pitch: rad(-down), roll: rad(180) }).usable).toBe(false);
    }
  });
  it('needs a few degrees more for the way back at each limit', () => {
    const at = (pitch: number, roll: number) => [true, false].map((was) => attitudeFacing({ yaw: 0, pitch: rad(pitch), roll: rad(roll) }, was).usable);
    // Top end down, on its side, and leaning past upright.
    for (const [near_, far] of [[[-28, 0], [-24, 0]], [[0, 55], [0, 48]], [[72, 180], [77, 180]]] as const) {
      expect(at(near_[0], near_[1])).toEqual([true, false]);
      expect(at(far[0], far[1])).toEqual([true, true]);
    }
  });
  it('has no arrow anywhere between upright on its side and top end down', () => {
    // Upright and turned on its own screen by `spin`.
    for (let spin = 60; spin <= 180; spin += 1) {
      expect(attitudeFacing({ yaw: 0, pitch: rad(90 - spin), roll: rad(-90) }).usable).toBe(false);
    }
  });
});

/** Phone at rest or turning, compass at 10 Hz, rotation sensor at 50 Hz. */
function run(s: HeadingState, from: number, to: number, facing: (t: number) => number, compass?: (t: number) => number, level = 3): HeadingState {
  for (let t = from; t <= to; t += 20) {
    s = stepFacing(s, { deg: wrap360(facing(t)), usable: true }, t);
    if (compass && t % 100 === 0) s = stepCompass(s, { trueHeading: wrap360(compass(t)), magHeading: 0, accuracy: level }, t);
  }
  return s;
}

describe('fused heading', () => {
  it('has no heading before a compass or a course gave north', () => {
    expect(readHeading(run(initHeading(false), 1000, 3000, () => 10), 3000)).toBeNull();
  });
  it('gives no confident heading when the compass level is 0', () => {
    const s = run(initHeading(false), 1000, 3000, () => 10, () => 100, 0);
    expect(readHeading(s, 3000)!.errDeg).toBeGreaterThan(60);
  });
  it('learns north again after a gap, because the iOS frame can start at a new zero', () => {
    let s = run(initHeading(false), 1000, 6000, () => 10, () => 100);
    near(readHeading(s, 6000)!.deg, 100);
    s = stepFacing(s, { deg: 200, usable: true }, 9000);
    expect(readHeading(s, 9000)).toBeNull();
    s = run(s, 9020, 9200, () => 200, () => 100);
    near(readHeading(s, 9200)!.deg, 100);
  });
  it('keeps north through a pose without an arrow, but not through a gap between the samples in it', () => {
    const start = run(initHeading(false), 1000, 6000, () => 10, () => 100);
    const down = (s: HeadingState, from: number, to: number) => {
      for (let t = from; t <= to; t += 20) s = stepFacing(s, { deg: 190, usable: false }, t);
      return s;
    };
    const raised = (s: HeadingState, t: number) => readHeading(stepFacing(s, { deg: 20, usable: true }, t), t);
    near(raised(down(start, 6020, 10_000), 10_020)!.deg, 110);
    expect(raised(down(down(start, 6020, 7000), 9000, 10_000), 10_020)).toBeNull();
  });
  it('holds north while the user passes a speaker that bends the field 50 degrees', () => {
    const bend = (t: number) => 50 * Math.exp(-(((t - 20_000) / 3000) ** 2));
    let s = initHeading(false);
    let worst = 0;
    for (let t = 1000; t <= 30_000; t += 100) {
      s = run(s, t, t + 80, () => 0, (x) => 90 + bend(x));
      worst = Math.max(worst, Math.abs(wrap180(readHeading(s, t)!.deg - 90)));
    }
    expect(worst).toBeLessThan(15);
  });
  it('widens the error during the bend', () => {
    let s = run(initHeading(false), 1000, 10_000, () => 0, () => 90);
    expect(readHeading(s, 10_000)!.errDeg).toBeLessThan(14);
    s = run(s, 10_020, 13_000, () => 0, () => 140);
    expect(readHeading(s, 13_000)!.errDeg).toBeGreaterThan(30);
  });
  it('drops a poor first reading as soon as the compass gets better', () => {
    let s = run(initHeading(false), 1000, 5000, () => 0, () => 150, 1);
    s = run(s, 5020, 5500, () => 0, () => 90, 3);
    near(readHeading(s, 5500)!.deg, 90, 1);
  });
  it('gives a heading on Android before any compass event, but not a sure one', () => {
    const h = readHeading(run(initHeading(true), 1000, 2000, () => 1), 2000)!;
    near(h.deg, 1);
    expect(h.errDeg).toBeGreaterThanOrEqual(25);
  });
  it('stays in doubt for a while after a new north', () => {
    let s = run(initHeading(false), 1000, 10_000, () => 0, () => 150);
    s = run(s, 10_020, 23_000, () => 0, () => 90);
    expect(readHeading(s, 23_000)!.errDeg).toBeGreaterThan(30);
    expect(readHeading(run(s, 23_020, 45_000, () => 0, () => 90), 45_000)!.errDeg).toBeLessThan(20);
  });
  it('accepts a new north that stays: the user started next to a speaker', () => {
    let s = run(initHeading(false), 1000, 10_000, () => 0, () => 150);
    s = run(s, 10_020, 26_000, () => 0, () => 90);
    near(readHeading(s, 26_000)!.deg, 90, 2);
  });
  it('lets the walking course pull a bad compass, and hardly moves a good one', () => {
    const walk = (level: number, compass: number) => {
      let s = initHeading(false);
      for (let t = 1000; t <= 20_000; t += 1000) {
        s = run(s, t, t + 980, () => 0, () => compass, level);
        s = stepCourse(s, { course: 90, speed: 1.3, accuracyM: 8 }, t + 990);
      }
      return readHeading(s, 21_000)!;
    };
    expect(Math.abs(wrap180(walk(0, 150).deg - 90))).toBeLessThan(10);
    expect(Math.abs(wrap180(walk(3, 100).deg - 100))).toBeLessThan(5);
    // Good level, but 60 degrees apart: somebody is wrong, so it may not look sure.
    expect(walk(3, 150).errDeg).toBeGreaterThan(25);
    expect(walk(3, 95).errDeg).toBeLessThan(12);
  });
  it('takes no course from a phone that stands still, on Android or on iOS', () => {
    const s = run(initHeading(false), 1000, 3000, () => 0, () => 90);
    expect(stepCourse(s, { course: 0, speed: 0, accuracyM: 5 }, 3000)).toBe(s);
    expect(stepCourse(s, { course: -1, speed: -1, accuracyM: 5 }, 3000)).toBe(s);
    expect(stepCourse(s, { course: null, speed: null, accuracyM: 5 }, 3000)).toBe(s);
  });
  it('uses only the declination of the compass when the sensor is absolute', () => {
    let s = run(initHeading(true), 1000, 2000, () => 40);
    s = stepCompass(s, { trueHeading: 200, magHeading: 207, accuracy: 3 }, 2000);
    near(readHeading(s, 2000)!.deg, 33);
  });
  it('distrusts a field that the Earth cannot have', () => {
    let s = run(initHeading(true), 1000, 2000, () => 40, () => 353);
    const good = readHeading(s, 2000)!.errDeg;
    s = stepField(s, 80, 40, 30);
    expect(readHeading(s, 2000)!.errDeg).toBeGreaterThan(50);
    expect(readHeading(stepField(s, 20, 10, 35), 2000)!.errDeg).toBe(good);
  });
});

describe('when the arrow may look sure', () => {
  const walkEast = { course: 90, speed: 1.3, accuracyM: 8 };

  it('never trusts the best level of Android as much as that of an iPhone', () => {
    const errAt = (absolute: boolean) => readHeading(run(initHeading(absolute), 1000, 3000, () => 40, () => 40), 3000)!.errDeg;
    expect(errAt(false)).toBeCloseTo(12);
    expect(errAt(true)).toBeCloseTo(15);
  });
  it('learns nothing in a fast turn, because the compass is late', () => {
    // 90 degrees a second after 5 s of rest. The compass says where the phone was 300 ms ago.
    const facing = (t: number) => (Math.max(0, t - 6000) * 90) / 1000;
    const s = run(initHeading(false), 1000, 10_000, facing, (t) => facing(t - 300));
    near(readHeading(s, 10_000)!.deg, facing(10_000), 1);
    expect(readHeading(s, 10_000)!.errDeg).toBeLessThan(14);
  });
  it('learns no north from a compass reading without a gyro sample of the same time', () => {
    const s = run(initHeading(false), 1000, 2000, () => 10);
    const north = { trueHeading: 100, magHeading: 100, accuracy: 3 };
    expect(readHeading(stepCompass(s, north, 2300), 2300)).toBeNull();
    near(readHeading(stepCompass(s, north, 2100), 2100)!.deg, 100);
  });
  it('takes a course only from a fix of 25 m or better', () => {
    const s = run(initHeading(false), 1000, 3000, () => 0);
    expect(stepCourse(s, { ...walkEast, accuracyM: 25 }, 3000).courseN).toBe(1);
    expect(stepCourse(s, { ...walkEast, accuracyM: 26 }, 3000)).toBe(s);
    expect(stepCourse(s, { ...walkEast, accuracyM: null }, 3000)).toBe(s);
  });
  it('takes no course while the phone turns away from the walk', () => {
    const s = run(run(initHeading(false), 1000, 3000, () => 0), 3020, 3200, () => 40);
    expect(stepCourse(s, walkEast, 3200)).toBe(s);
    expect(stepCourse(run(s, 3220, 6000, () => 40), walkEast, 6000).courseN).toBe(1);
  });
  it.each([false, true])('doubts the north of a compass that failed, and more with time (absolute: %s)', (absolute) => {
    let s = run(initHeading(absolute), 1000, 10_000, () => 0, () => 0);
    s = loseCompass(s, 10_000);
    near(readHeading(s, 10_000)!.deg, 0);
    // arrowTrust() calls up to 30 sure and up to 60 rough.
    expect(readHeading(s, 10_000)!.errDeg).toBeGreaterThan(30);
    s = loseCompass(run(s, 10_020, 311_000, () => 0), 311_000);
    expect(readHeading(s, 311_000)!.errDeg).toBeGreaterThan(60);
    s = run(s, 311_020, 312_000, () => 0, () => 0);
    expect(readHeading(s, 312_000)!.errDeg).toBeLessThan(16);
  });
  it('keeps the doubt after a failure while the new readings cannot be used', () => {
    const s = loseCompass(run(initHeading(false), 1000, 10_000, () => 0, () => 90), 10_000);
    const turning = run(s, 10_020, 11_000, (t) => ((t - 10_000) * 90) / 1000, (t) => 90 + ((t - 10_300) * 90) / 1000);
    expect(readHeading(turning, 11_000)!.errDeg).toBeGreaterThan(30);
  });
  it('is not sure when a compass comes back with another north', () => {
    let s = loseCompass(run(initHeading(false), 1000, 10_000, () => 0, () => 90), 10_000);
    s = run(s, 10_020, 21_000, () => 0);
    expect(readHeading(run(s, 21_020, 22_000, () => 0, () => 140), 22_000)!.errDeg).toBeGreaterThan(30);
  });
  it('takes the middle of the sway out of a walk before it compares the course', () => {
    // The phone swings 12 degrees to each side once a second, and each fix comes at the same end of the swing.
    const facing = (t: number) => 12 * Math.cos((2 * Math.PI * t) / 1000);
    let s = initHeading(false);
    for (let t = 1000; t <= 10_000; t += 1000) s = stepCourse(run(s, t - 980, t, facing), walkEast, t);
    near(s.course!, 90, 3);
  });
  it('learns north again when the clock was set back in the middle of a turn', () => {
    const s = run(initHeading(false), 1000, 6000, () => 10, () => 100);
    const after = stepFacing(s, { deg: 50, usable: true }, 5500);
    expect(after).toMatchObject({ rel: 50, relSlow: 50, relAt: 5500, rate: 0, compass: null });
    near(readHeading(run(after, 5520, 5700, () => 50, () => 140), 5700)!.deg, 140);
  });
  it('gives a course from the future no weight of its own, after the clock was set back', () => {
    let s = initHeading(true);
    for (let i = 1; i <= 4; i++) s = stepCourse(run(s, 60_000 + i * 1000, 60_980 + i * 1000, () => 90, () => 0), walkEast, 60_990 + i * 1000);
    // 50 s back, where 25 degrees of doubt minus 25 for the age would be none.
    s = run(s, 14_990, 14_990, () => 90);
    const heading = readHeading(s, 14_990)!;
    near(heading.deg, 90, 1);
    expect(heading.errDeg).toBeGreaterThan(10);
  });
});

describe('a phone without a compass', () => {
  const walkEast = { course: 90, speed: 1.3, accuracyM: 8 };

  it('takes four fixes of a straight walk before the course is a direction', () => {
    let s = initHeading(false);
    for (let i = 1; i <= 4; i++) {
      s = run(s, i * 1000, i * 1000 + 980, () => 10);
      s = stepCourse(s, walkEast, i * 1000 + 990);
      expect(headingSource(s, i * 1000 + 990)).toBe(i < 4 ? 'none' : 'walk');
    }
    near(readHeading(s, 5000)!.deg, 90, 1);
  });

  it('follows the last course when no sensor sees a turn, and is never sure', () => {
    let s = stepWalk(initHeading(true), walkEast, 1000);
    near(readHeading(s, 1000)!.deg, 90);
    s = stepWalk(s, { ...walkEast, course: 180 }, 2000);
    near(readHeading(s, 2000)!.deg, 180);
    expect(readHeading(s, 2000)!.errDeg).toBeGreaterThanOrEqual(25);
    expect(headingSource(s, 2000)).toBe('walk');
  });

  it('has no direction from a phone that stands, and none after a minute of standing', () => {
    const still = initHeading(true);
    expect(stepWalk(still, { course: 0, speed: 0, accuracyM: 8 }, 1000)).toBe(still);
    const s = stepWalk(still, walkEast, 1000);
    expect(readHeading(s, 62_000)).toBeNull();
    expect(headingSource(s, 62_000)).toBe('none');
  });
});

describe('"Face it and tap"', () => {
  it('sets the direction, turns with the phone, and ends after three minutes', () => {
    let s = alignHeading(run(initHeading(false), 1000, 2000, () => 10), 200, 2000);
    near(readHeading(s, 2000)!.deg, 200);
    expect(headingSource(s, 2000)).toBe('compass');
    s = stepFacing(s, { deg: 40, usable: true }, 2020);
    near(readHeading(s, 2020)!.deg, 230);
    expect(readHeading(run(s, 2040, 182_100, () => 40), 182_100)).toBeNull();
  });

  it('ends when the clock was set back, because nobody knows how old the answer is', () => {
    const s = alignHeading(run(initHeading(false), 1000, 200_000, () => 10), 200, 200_000);
    expect(readHeading(s, 20_000)).toBeNull();
    expect(headingSource(s, 20_000)).toBe('none');
    // Without this the answer would be back when the clock is.
    expect(dropFutureHand(s, 20_000).hand).toBeNull();
    expect(dropFutureHand(s, 200_000)).toBe(s);
  });

  it('does nothing while the phone faces down', () => {
    const s = stepFacing(run(initHeading(false), 1000, 2000, () => 10), { deg: 10, usable: false }, 2020);
    expect(alignHeading(s, 200, 2020)).toBe(s);
  });
});

describe('chase', () => {
  it('arrives without a new target, and goes the short way over north', () => {
    let v: number | null = 350;
    for (let i = 0; i < 200; i++) v = chase(v, 20, 16);
    near(v, 20, 0.1);
    expect(wrap180(chase(350, 20, 16) - 350)).toBeGreaterThan(0);
  });
});
