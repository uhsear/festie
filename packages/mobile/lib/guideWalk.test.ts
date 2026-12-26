import { describe, expect, it } from 'vitest';
import { LIVE_LOCATION } from '@festie/shared/constants';
import { positionErrorM } from '@festie/shared/utils/guide';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import { guideWords, hereWords } from '@festie/shared/utils/guideWords';
import { placeAt, startWalk, stepGuide, type GuideInput, type GuideWalk } from './guideWalk';

const T0 = 1_800_000_000_000;
const ORIGIN = { latitude: 35, longitude: -86 };
/** A point so many metres north of the start. */
const north = (m: number) => ({ latitude: ORIGIN.latitude + m / 111_195, longitude: ORIGIN.longitude });

const CACTUS: GuidePlace = { key: 'mp:1', kind: 'meeting-point', name: 'The big cactus', coord: north(320) };
const MAYA: GuidePlace = { key: 'peer:u2', kind: 'peer', name: 'Maya', coord: north(320), ageMs: 4_000, accuracyM: 5, driftMs: 4_000 };
const THEO: GuidePlace = { key: 'sos:u3', kind: 'sos', name: 'Theo', coord: north(320), ageMs: 4_000, accuracyM: 5 };

const COMPASS: GuideInput['facing'] = { usable: true, source: 'compass', hasCompass: true, level: 3, errDeg: 5 };
const NO_COMPASS: GuideInput['facing'] = { usable: true, source: 'none', hasCompass: false, level: 0, errDeg: null };

/** What the phone knows, `at` metres north of the start with a new fix. */
function now(place: GuidePlace, at: number, over: Partial<GuideInput> = {}): GuideInput {
  const t = over.t ?? T0;
  return {
    t, place, lost: null, location: 'ok', self: north(at), headingDeg: 0, facing: COMPASS, units: 'metric', dayEndMs: null,
    fix: { coord: north(at), accuracyM: 5, t, speed: 1, course: 0 },
    clock: (ms) => new Date(ms).toISOString().slice(11, 16),
    ...over,
  };
}

/** One new fix each second, at each of these spots. Gives the walk after each. */
function walkOver(place: GuidePlace, spots: number[], from = startWalk(place), startS = 0): GuideWalk[] {
  let walk = from;
  return spots.map((at, i) => (walk = stepGuide(walk, now(place, at, { t: T0 + (startS + i) * 1000 }))));
}
const standing = (at: number, s = 12) => Array<number>(s).fill(at);
const facts = ({ view }: GuideWalk) => {
  if (!('facts' in view)) throw new Error(`No words for the way in "${view.state}"`);
  return view.facts;
};

describe('the way', () => {
  it('leads straight ahead to a place in front of you, and says how far', () => {
    const walk = stepGuide(startWalk(CACTUS), now(CACTUS, 0));
    expect(walk.view.state).toBe('go');
    expect(facts(walk)).toMatchObject({ trust: 'sure', turn: 'ahead', name: 'The big cactus' });
    expect(facts(walk).distanceM).toBeCloseTo(320, 0);
    expect(walk.onCourse).toBe(true);
    expect(Math.abs(walk.bearingDeg % 360)).toBeLessThan(0.1);
  });

  it('turns the other way round north, not the long way', () => {
    const right = stepGuide(startWalk(CACTUS), now(CACTUS, 0, { headingDeg: 300 }));
    expect(right.onCourse).toBe(false);
    expect(facts(right).turn).toMatch(/right/);
    expect(right.drawnDeg).toBeGreaterThan(0);
    const left = stepGuide(startWalk(CACTUS), now(CACTUS, 0, { headingDeg: 60 }));
    expect(facts(left).turn).toMatch(/left/);
    expect(left.drawnDeg).toBeLessThan(0);
  });

  it('gives a compass word and never "ahead" on a phone without a compass', () => {
    const walk = stepGuide(startWalk(CACTUS), now(CACTUS, 0, { headingDeg: null, facing: NO_COMPASS }));
    expect(facts(walk)).toMatchObject({ trust: 'none', cardinal: 'North', trouble: 'no-compass' });
    expect(walk.onCourse).toBe(false);
    expect(walk.cue).toBeNull();
  });

  it('beats on course near the place, and is silent off course', () => {
    const cues = (headingDeg: number) => {
      let walk = startWalk(CACTUS);
      return Array.from({ length: 30 }, (_, i) => (walk = stepGuide(walk, now(CACTUS, 260 + i,{ t: T0 + i * 1000, headingDeg }))).cue).filter(Boolean);
    };
    expect(cues(0)).toContain('beat');
    expect(cues(90)).toEqual([]);
  });

  it('keeps the direction through a short loss, then says how to hold the phone', () => {
    const DOWN: GuideInput['facing'] = { ...COMPASS, usable: false, errDeg: null };
    const at = (from: GuideWalk, ms: number, over: Partial<GuideInput>) => stepGuide(from, now(CACTUS, 0, { t: T0 + ms, ...over }));
    // 15 degrees off keeps a course that it would not start.
    const before = at(at(startWalk(CACTUS), 0, {}), 100, { headingDeg: 15 });
    expect(before).toMatchObject({ onCourse: true, trust: 'sure' });
    // The heading is gone at once, and the facing says so a moment later.
    const short = at(at(before, 200, { headingDeg: null }), 1_500, { headingDeg: null, facing: DOWN });
    expect(short).toMatchObject({ onCourse: true, trust: 'sure', seen: { headingDeg: 15 } });
    expect(facts(short).trouble).toBeNull();
    expect(at(short, 1_550, { headingDeg: 15, facing: DOWN })).toMatchObject({ onCourse: true, trust: 'sure' });
    const long = at(short, 1_600, { headingDeg: null, facing: DOWN });
    expect(long).toMatchObject({ onCourse: false, trust: 'none', seen: null });
    expect(facts(long).trouble).toBe('hold');
  });

  it('holds no direction from before the app was away, and pulses again when you face the place', () => {
    const at = (from: GuideWalk, ms: number, over: Partial<GuideInput> = {}) => stepGuide(from, now(CACTUS, 0, { t: T0 + ms, ...over }));
    let walk = startWalk(CACTUS);
    for (let ms = 0; ms <= 3_000; ms += 100) walk = at(walk, ms);
    const back = at(walk, 600_000, { headingDeg: null });
    expect(back).toMatchObject({ onCourse: false, trust: 'none' });
    expect(at(back, 600_400).cue).toBe('face');
    // A clock that was set back makes the last direction just as old.
    expect(at(walk, -600_000, { headingDeg: null }).trust).toBe('none');
  });

  it('is never sure of the way to a person whose position is old, however good the compass is', () => {
    const to = (driftMs: number) => ({ ...THEO, coord: north(2_000), driftMs });
    const trust = (driftMs: number) => stepGuide(startWalk(to(driftMs)), now(to(driftMs), 0)).trust;
    expect(trust(LIVE_LOCATION.STALE_MS)).toBe('sure');
    expect(trust(LIVE_LOCATION.STALE_MS + 1)).toBe('rough');
  });

  it('draws the circle as wide as its words: with the walk of a friend, then round the last known spot', () => {
    const circle = (driftMs: number) => stepGuide(startWalk(MAYA), now({ ...MAYA, driftMs }, 0)).circleM;
    expect(circle(LIVE_LOCATION.FRESH_MS)).toBe(positionErrorM(5, 0, 5, LIVE_LOCATION.FRESH_MS));
    expect(circle(LIVE_LOCATION.FRESH_MS + 1)).toBe(positionErrorM(5, 0, 5));
    expect(circle(LIVE_LOCATION.FRESH_MS)).toBeGreaterThan(circle(LIVE_LOCATION.FRESH_MS + 1));
  });

  it('loses its trust when no new fix comes', () => {
    const fix = now(CACTUS, 0).fix;
    let walk = startWalk(CACTUS);
    for (let s = 0; s <= 100; s += 5) walk = stepGuide(walk, now(CACTUS, 0, { t: T0 + s * 1000, fix }));
    expect(facts(walk)).toMatchObject({ trust: 'none', trouble: 'old-fix', fixAgeMs: 100_000 });
  });

  it('names a friend who may have walked on as the reason for a rough way', () => {
    const quiet = { ...MAYA, coord: north(200), ageMs: 80_000, driftMs: 80_000 };
    expect(facts(stepGuide(startWalk(quiet), now(quiet, 0)))).toMatchObject({ trust: 'rough', trouble: 'moved' });
  });

  it('carries the warning of a no-go area, and still leads there', () => {
    const inside: GuidePlace = { ...THEO, noGo: true };
    const walk = stepGuide(startWalk(inside), now(inside, 0));
    expect(facts(walk)).toMatchObject({ noGo: true, trust: 'sure' });
    expect(walk.onCourse).toBe(true);
    expect(facts(stepGuide(startWalk(THEO), now(THEO, 0))).noGo).toBeFalsy();
  });

  it('warns under a set that you will not reach in time', () => {
    const stage: GuidePlace = { key: 'stage:s1', kind: 'stage', name: 'Mesa', coord: north(1200), set: { artist: 'Kestrel', startMs: T0 + 60_000, endMs: T0 + 3_600_000 } };
    const { timing, timingWarn } = facts(stepGuide(startWalk(stage), now(stage, 0, { dayEndMs: T0 + 8 * 3_600_000 })));
    expect(timing).toMatch(/^About \d+ min late\. Kestrel starts /);
    expect(timingWarn).toBe(true);
  });
});

describe('the arrival', () => {
  it('plays once when you walked there, and stays while you stand there', () => {
    const walks = walkOver(CACTUS, [...Array.from({ length: 50 }, (_, i) => 270 + i), ...standing(320)]);
    expect(walks[0]!.view.state).toBe('go');
    const first = walks.find((w) => w.view.state === 'here')!;
    expect(first).toMatchObject({ cue: 'arrive', arrived: { walkedIn: true } });
    expect(walks.filter((w) => w.cue === 'arrive')).toHaveLength(1);
    expect(walks.at(-1)!.view.state).toBe('here');
    // The same picture stays, so it does not play again.
    expect(walks.at(-1)!.arrived).toEqual(first.arrived);
  });

  it('shows the flag without the arrival when the guide opens at the place', () => {
    const walks = walkOver(CACTUS, standing(320));
    expect(walks.at(-1)!.view.state).toBe('here');
    expect(walks.some((w) => w.arrived?.walkedIn || w.cue === 'arrive')).toBe(false);
  });

  it('has no course any more once you are there', () => {
    const walks = walkOver(CACTUS, [...Array.from({ length: 30 }, (_, i) => 285 + i), ...standing(314)]);
    expect(walks.some((w) => w.view.state === 'go' && w.onCourse)).toBe(true);
    const there = walks.filter((w) => w.view.state === 'here');
    expect(there.length).toBeGreaterThan(5);
    expect(there.some((w) => w.onCourse)).toBe(false);
  });

  it('needs new fixes: one fix that is read again and again is no arrival', () => {
    const { fix } = now(CACTUS, 320);
    let walk = startWalk(CACTUS);
    for (let i = 0; i < 80; i++) walk = stepGuide(walk, now(CACTUS, 320, { t: T0 + i * 100, fix }));
    expect(walk.view.state).not.toBe('here');
  });

  it('ends when you leave, and leads back', () => {
    const there = walkOver(CACTUS, standing(320)).at(-1)!;
    expect(walkOver(CACTUS, standing(200), there, 20).at(-1)!.view.state).toBe('go');
  });

  it('ends by time alone, when your own position gets too old to say that you are close', () => {
    const fix = { ...now(CACTUS, 310).fix!, accuracyM: 30 };
    const at = (walk: GuideWalk, s: number) => stepGuide(walk, now(CACTUS, 310, { t: T0 + s * 1000, fix }));
    let walk = at(startWalk(CACTUS), 0);
    expect(walk.view.state).toBe('near');
    for (let s = 1; s <= 120; s++) walk = at(walk, s);
    expect(walk.view.state).toBe('go');
    expect(facts(walk).trouble).toBe('old-fix');
  });

  it('folds a filled disc only after a sure arrow', () => {
    const arrive = (facing: GuideInput['facing']) => {
      let walk = startWalk(CACTUS);
      for (let s = 0; s < 60 && walk.view.state !== 'here'; s++) walk = stepGuide(walk, now(CACTUS, Math.min(290 + s, 320), { t: T0 + s * 1000, facing }));
      return walk;
    };
    expect(arrive(COMPASS).arrived).toMatchObject({ walkedIn: true, wasOnCourse: true });
    expect(arrive({ ...COMPASS, level: 2, errDeg: 40 }).arrived).toMatchObject({ walkedIn: true, wasOnCourse: false });
  });

  it('starts again when an SOS jumps to a new spot, and arrives there too', () => {
    const there = walkOver(THEO, [...Array.from({ length: 30 }, (_, i) => 290 + i), ...standing(320)]).at(-1)!;
    expect(there.view.state).toBe('here');
    const moved = { ...THEO, coord: north(520) };
    const next = walkOver(moved, [320], there, 60)[0]!;
    expect(next.view.state).toBe('go');
    expect(next.arrived).toBeNull();
    const walks = walkOver(moved, [...Array.from({ length: 40 }, (_, i) => 320 + i * 5), ...standing(520)], next, 61);
    expect(walks.filter((w) => w.cue === 'arrive')).toHaveLength(1);
    expect(walks.at(-1)).toMatchObject({ view: { state: 'here' }, arrived: { walkedIn: true } });
  });

  it('stays with a friend who takes a step', () => {
    const there = walkOver(MAYA, standing(320)).at(-1)!;
    expect(there.view.state).toBe('here');
    expect(walkOver({ ...MAYA, coord: north(324) }, [321], there, 20)[0]!.view.state).toBe('here');
  });

  it('follows a friend who walks off, without a second arrival pulse', () => {
    const met = walkOver(MAYA, [...Array.from({ length: 30 }, (_, i) => 290 + i), ...standing(320)]);
    expect(met.filter((w) => w.cue === 'arrive')).toHaveLength(1);
    const walks = walkOver({ ...MAYA, coord: north(520) }, [...Array.from({ length: 40 }, (_, i) => 320 + i * 5), ...standing(520)], met.at(-1)!, 60);
    expect(walks.some((w) => w.view.state === 'go')).toBe(true);
    expect(walks.at(-1)!.view.state).toBe('here');
    expect(walks.some((w) => w.cue === 'arrive')).toBe(false);
  });
});

describe('the caller of an SOS who shares', () => {
  const LIVE: GuidePlace = { ...THEO, live: true, driftMs: 4_000 };

  it('was here a moment ago: nobody says that the SOS came from there', () => {
    const way = facts(stepGuide(startWalk(LIVE), now(LIVE, 0)));
    expect(guideWords(way).info?.text).toBe('Was here 4 s ago');
    const there = facts(walkOver(LIVE, standing(320)).at(-1)!);
    expect(hereWords(there)).toEqual({ title: 'Look for them', body: 'Theo was here 4 s ago.' });
    // Without a share the call keeps its spot and its words.
    expect(guideWords(facts(stepGuide(startWalk(THEO), now(THEO, 0)))).info?.text).toBe('Sent the SOS from here 4 s ago');
  });

  it('can have walked on since, like a friend', () => {
    expect(placeAt(LIVE, T0, T0 + 6_000)).toMatchObject({ ageMs: 10_000, driftMs: 10_000 });
  });

  it('walks: the arrival goes on, and its pulse plays once', () => {
    const met = walkOver(LIVE, [...Array.from({ length: 30 }, (_, i) => 290 + i), ...standing(320)]);
    expect(met.filter((w) => w.cue === 'arrive')).toHaveLength(1);
    const walks = walkOver({ ...LIVE, coord: north(520) }, [...Array.from({ length: 40 }, (_, i) => 320 + i * 5), ...standing(520)], met.at(-1)!, 60);
    expect(walks[0]!.view.state).toBe('here');
    expect(walks.at(-1)!.view.state).toBe('here');
    expect(walks.some((w) => w.cue === 'arrive')).toBe(false);
  });
});

describe('the states without a way', () => {
  const view = (over: Partial<GuideInput>, place = CACTUS) => stepGuide(startWalk(place), now(place, 0, over)).view;
  const { kind, name } = CACTUS;

  it.each<[string, Partial<GuideInput>, object]>([
    ['no permission', { location: 'denied', fix: null, self: null }, { state: 'no-permission', kind, name }],
    ['location off', { location: 'services-off', fix: null, self: null }, { state: 'location-off', kind, name }],
    ['approximate only', { location: 'precise-off', fix: null, self: null }, { state: 'precise-off' }],
    ['no fix', { location: 'no-fix', fix: null, self: null }, { state: 'no-fix' }],
    ['still looking', { location: 'finding', fix: null, self: null }, { state: 'finding', kind, name }],
    ['a spot without a position', { lost: 'no-position' }, { state: 'no-spot', name }],
    ['a spot that was removed', { lost: 'ended' }, { state: 'gone', kind, name, onlyPosition: false }],
  ])('%s', (_name, over, expected) => expect(view(over)).toEqual(expected));

  it.each<GuideInput['location']>(['no-fix', 'finding', 'denied', 'services-off'])('says that the target ended also while your own location is "%s"', (location) => {
    expect(view({ lost: 'ended', location, fix: null, self: null }, THEO)).toMatchObject({ state: 'gone', kind: 'sos' });
  });

  it('tells a friend who stopped sharing from one whose phone went quiet', () => {
    expect(view({ lost: 'ended' }, MAYA)).toMatchObject({ state: 'gone', onlyPosition: false });
    expect(view({ lost: 'no-position' }, MAYA)).toMatchObject({ state: 'gone', onlyPosition: true });
  });

  it('comes back from a taken permission without a second arrival', () => {
    const there = walkOver(CACTUS, [...Array.from({ length: 30 }, (_, i) => 290 + i), ...standing(320)]).at(-1)!;
    const denied = stepGuide(there, now(CACTUS, 320, { t: T0 + 60_000, location: 'denied', fix: null, self: null }));
    expect(denied.view.state).toBe('no-permission');
    const back = walkOver(CACTUS, standing(320), denied, 61);
    expect(back.at(-1)!.view.state).toBe('here');
    expect(back.some((w) => w.arrived?.walkedIn)).toBe(false);
  });

  it('says far away, and does not flicker at the edge', () => {
    const far = { ...CACTUS, coord: north(3_100) };
    const walks = walkOver(far, [0, 150, 0, 150, 300]);
    expect(walks.map((w) => w.view.state)).toEqual(['far', 'far', 'far', 'far', 'go']);
  });
});

it('keeps the ages of a friend and an SOS going, but an SOS keeps its spot', () => {
  expect(placeAt(MAYA, T0, T0 + 6_000)).toMatchObject({ ageMs: 10_000, driftMs: 10_000 });
  expect(placeAt({ ...THEO, driftMs: 0 }, T0, T0 + 6_000)).toMatchObject({ ageMs: 10_000, driftMs: 0 });
  expect(placeAt(CACTUS, T0, T0 + 6_000)).toEqual(CACTUS);
  // A clock that was set back makes nothing younger.
  expect(placeAt(MAYA, T0, T0 - 6_000)).toMatchObject({ ageMs: 4_000 });
});
