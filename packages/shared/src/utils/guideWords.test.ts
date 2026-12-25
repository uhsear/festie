import { describe, expect, it } from 'vitest';
import { formatClock } from './format';
import { etaMinutes, haversineDistance } from './geo';
import { aimAt, arrowTrust, courseDoor, onCourse, positionErrorM, type GuideKind, type Trust } from './guide';
import {
  agoWords, cardinalFor, distanceLabel, distanceSpoken, guideWords, hereWords, holdDistance, nearWords, nextLine, setLine, setTiming, spokenLine,
  START_VOICE, timingLine, troubleFor, turnFor, turnWord, unitsForRegion, walkMin, type GuideFacts, type GuideWords, type Turn,
} from './guideWords';

const FACTS: GuideFacts = { kind: 'meeting-point', name: 'The big cactus', trust: 'sure', turn: 'ahead', cardinal: 'North', distanceM: 300, errorM: 8, trouble: null, fixAgeMs: 500, units: 'imperial' };
const clock = (ms: number) => `${Math.floor(ms / 3_600_000)}:${String(Math.floor(ms / 60_000) % 60).padStart(2, '0')}`;
const T = (h: number, m: number) => (h * 60 + m) * 60_000;

describe('distance', () => {
  it.each([[2, '10 ft', '10 m'], [36, '120 ft', '40 m'], [303, '990 ft', '300 m'], [310, '1,000 ft', '310 m'], [472, '1,550 ft', '470 m'], [900, '0.6 mi', '900 m'], [1500, '0.9 mi', '1.5 km'], [96_560, '60 mi', '97 km']])('%d m', (m, ft, metric) => {
    expect(distanceLabel(m, 'imperial')).toBe(ft);
    expect(distanceLabel(m, 'metric')).toBe(metric);
  });
  it('has words for the voice and nothing for no number', () => {
    expect(distanceSpoken(472, 'imperial')).toBe('1,550 feet');
    expect(distanceLabel(NaN, 'metric')).toBe('—');
  });
  it('holds still for less than 3 m', () => {
    expect(holdDistance(100, 102)).toBe(100);
    expect(holdDistance(100, 104)).toBe(104);
    expect(holdDistance(NaN, 104)).toBe(104);
  });
  it.each([
    // The last value of each step and the first of the next, in feet then in metres.
    [0, '10 ft', '10 m'], [303.2, '990 ft', '300 m'], [303.3, '1,000 ft', '300 m'], [754.3, '2,450 ft', '750 m'], [754.4, '0.5 mi', '750 m'],
    [994.9, '0.6 mi', '990 m'], [995, '0.6 mi', '1.0 km'], [9949, '6.2 mi', '9.9 km'], [9960, '6.2 mi', '10 km'],
    [16_030, '10 mi', '16 km'], [20_000, '12 mi', '20 km'], [2_000_000, '1,243 mi', '2,000 km'],
  ])('changes its step at %d m', (m, ft, metric) => {
    expect(distanceLabel(m, 'imperial')).toBe(ft);
    expect(distanceLabel(m, 'metric')).toBe(metric);
  });
  it('picks one unit for the whole app from the region of the phone', () => {
    expect(['US', 'LR', 'MM', 'us'].map(unitsForRegion)).toEqual(Array(4).fill('imperial'));
    expect(['GB', 'DE', 'CA', 'MX', '', null, undefined].map(unitsForRegion)).toEqual(Array(7).fill('metric'));
  });
});

describe('turn words', () => {
  it('says the same side as the arrow, and "ahead" only on course', () => {
    expect(turnFor(null, 5, true)).toBe('ahead');
    expect(turnFor(null, -30, false)).toBe('bear-left');
    expect(turnFor(null, 90, false)).toBe('right');
    expect(turnFor(null, -170, false)).toBe('behind');
    expect(turnWord('bear-left', 'rough')).toBe('Bear left');
  });
  it('does not change while a hand sways 6 degrees at any border', () => {
    for (const border of [0, 50, 135, -50, -135]) {
      let turn: Turn | null = null;
      const seen = new Set<Turn>();
      for (let i = 0; i < 40; i++) {
        turn = turnFor(turn, border + 3 * Math.sin(i), false);
        if (i > 3) seen.add(turn);
      }
      expect(seen.size).toBe(1);
    }
  });
  it('keeps the compass word past its border', () => {
    expect(cardinalFor(null, 20)).toBe('North');
    expect(cardinalFor('North', 27)).toBe('North');
    expect(cardinalFor('North', 40)).toBe('North-east');
    expect(cardinalFor(null, -10)).toBe('North');
    expect([0, 45, 90, 135, 180, 225, 270, 315, 359].map((deg) => cardinalFor(null, deg))).toEqual([
      'North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west', 'North',
    ]);
  });
  it('keeps the compass word while there is no bearing, and never makes one up', () => {
    expect(cardinalFor('East', NaN)).toBe('East');
    expect(cardinalFor(null, NaN)).toBeNull();
  });
});

/** A set of an hour, and the end of its festival day. */
const kestrel = (startMs: number) => ({ artist: 'Kestrel', startMs, endMs: startMs + 3_600_000 });
const DAY_END = T(30, 0);

describe('timing', () => {
  it('gives the walk more than the straight line', () => {
    expect(walkMin(472)).toBe(7);
    const t = setTiming(472, T(9, 33), kestrel(T(9, 45)), DAY_END)!;
    expect(clock(t.thereMs)).toBe('9:42');
    expect(t.state).toBe('ok');
    expect(timingLine(kestrel(T(9, 45)), t, clock)).toBe('There by about 9:42. Kestrel starts 9:45');
  });
  it('is tight below three minutes, then late, then on', () => {
    expect(setTiming(472, T(9, 34), kestrel(T(9, 45)), DAY_END)!.state).toBe('tight');
    const late = setTiming(472, T(9, 40), kestrel(T(9, 45)), DAY_END)!;
    expect(timingLine(kestrel(T(9, 45)), late, clock)).toBe('About 4 min late. Kestrel starts 9:45');
    expect(setTiming(472, T(9, 46), kestrel(T(9, 45)), DAY_END)!.state).toBe('on');
  });
  it('gives no line once the set is over', () => {
    const set = kestrel(T(9, 45));
    const states = [T(10, 44), T(10, 45), T(35, 45)].map((nowMs) => [setTiming(300, nowMs, set, DAY_END)?.state, setLine(set, nowMs, DAY_END, clock)]);
    expect(states).toEqual([['on', 'Kestrel is on now'], [undefined, null], [undefined, null]]);
  });
  it('gives no line for a set of another festival day, because the line names no day', () => {
    const tomorrow = kestrel(T(33, 0));
    const past = { ...kestrel(T(9, 45)), endMs: T(31, 0) };
    for (const dayEndMs of [DAY_END, null]) {
      expect(setTiming(300, T(9, 0), tomorrow, dayEndMs)).toBeNull();
      expect(setLine(tomorrow, T(9, 0), dayEndMs, clock)).toBeNull();
    }
    // After midnight is still this festival day, and a set that plays now needs no day.
    expect(setTiming(300, T(23, 0), kestrel(T(25, 0)), DAY_END)?.state).toBe('ok');
    expect(setTiming(300, T(30, 30), past, null)?.state).toBe('on');
  });
  it('says how old a position is', () => {
    expect([1, 4000, 34_000, 74_000].map(agoWords)).toEqual(['1 s ago', '4 s ago', '30 s ago', '1 min ago']);
    expect([-5000, 59_900, 3_599_000, 3_600_000, 9_000_000].map(agoWords)).toEqual(['1 s ago', '1 min ago', '59 min ago', '1 h ago', '2 h ago']);
  });
  it('changes the line when the set starts while you walk, and at the stage', () => {
    const set = kestrel(T(9, 45));
    const said = (m: number, nowMs: number) => timingLine(set, setTiming(m, nowMs, set, DAY_END)!, clock);
    expect(said(200, T(9, 38))).toBe('There by about 9:42. Kestrel starts 9:45');
    expect(said(150, T(9, 41))).toBe('Tight: there by about 9:44. Kestrel starts 9:45');
    expect(said(100, T(9, 44))).toBe('About 1 min late. Kestrel starts 9:45');
    expect(said(50, T(9, 45))).toBe('Kestrel is on now. There by about 9:46');
    expect(setLine(set, T(9, 44), DAY_END, clock)).toBe('Kestrel starts 9:45');
    expect(setLine(set, T(9, 45), DAY_END, clock)).toBe('Kestrel is on now');
  });
  it('counts across midnight, in the time zone of the festival', () => {
    const nowMs = Date.parse('2027-04-11T03:52:00Z'); // 11:52 PM in New York
    const set = kestrel(Date.parse('2027-04-11T04:10:00Z'));
    const t = setTiming(472, nowMs, set, Date.parse('2027-04-11T10:00:00Z'))!;
    expect(t.state).toBe('ok');
    expect(timingLine(set, t, (ms) => formatClock(ms, 'America/New_York', 'en-US'))).toBe('There by about 12:01 AM. Kestrel starts 12:10 AM');
  });
  it('gives no arrival time without a distance or beyond a walk', () => {
    expect(setTiming(NaN, 0, kestrel(1), DAY_END)).toBeNull();
    expect(setTiming(20_000, 0, kestrel(1), DAY_END)).toBeNull();
    expect(setTiming(10_000, 0, kestrel(1), DAY_END)).not.toBeNull();
  });
  it('gives the same minutes as the cards', () => {
    const from = { latitude: 28.5, longitude: -81.4 };
    for (const north of [0.0004, 0.0007, 0.004, 0.03, 0.089]) {
      const to = { latitude: 28.5 + north, longitude: -81.4 };
      expect(walkMin(haversineDistance(from, to))).toBe(etaMinutes(from, to));
    }
  });
});

interface Now {
  kind?: GuideKind;
  name?: string;
  distanceM?: number;
  offDeg?: number;
  accuracyM?: number;
  fixAgeMs?: number;
  headingErrDeg?: number | null;
  source?: 'compass' | 'walk' | 'none';
  hasCompass?: boolean;
  usable?: boolean;
  level?: number;
  bearingDeg?: number;
  targetAgeMs?: number;
  /** An SOS from before the call. A friend's drift is their age. */
  targetDriftMs?: number;
  timing?: string;
}

/** From sensor facts to the words, through the same rules in the same order as the guide. */
function panel(now: Now): GuideWords & { trust: Trust } {
  const {
    kind = 'meeting-point', name = 'The big cactus', distanceM = 300, offDeg = 0, accuracyM = 7, fixAgeMs = 500, headingErrDeg = 8,
    source = 'compass', hasCompass = true, usable = true, level = 3, bearingDeg = 0, targetAgeMs, targetDriftMs = kind === 'peer' ? targetAgeMs : undefined, timing,
  } = now;
  const person = kind === 'peer' || kind === 'sos';
  const errorM = positionErrorM(accuracyM, fixAgeMs, person ? 8 : 0);
  const targetErrorM = positionErrorM(accuracyM, fixAgeMs, person ? 8 : 0, targetDriftMs);
  const { trust, errDeg, cause } = arrowTrust('none', headingErrDeg, distanceM, targetErrorM, fixAgeMs, targetDriftMs);
  const on = trust !== 'none' && onCourse(false, offDeg, courseDoor(errDeg, distanceM, kind));
  const trouble = troubleFor({ trust, cause, fixAgeMs, usable, source, hasCompass, level, selfErrorM: errorM, targetErrorM });
  const words = guideWords({
    kind, name, trust, turn: turnFor(null, offDeg, on), cardinal: cardinalFor(null, bearingDeg), distanceM, errorM, trouble, fixAgeMs,
    units: 'imperial', targetAgeMs, targetDriftMs, timing,
  });
  return { ...words, trust };
}

/** One row of the state table for each case. The states without an arrow are in constants/guideCopy.test.ts. */
describe('every state with an arrow or a direction', () => {
  it('sure, on course', () => {
    expect(panel({})).toEqual({
      trust: 'sure', word: 'Straight ahead', about: false, value: '980', unit: 'ft', info: { text: '4 min walk, straight line', warn: false }, trouble: null,
    });
  });
  it.each([[-30, 'Bear left'], [30, 'Bear right'], [-90, 'Turn left'], [90, 'Turn right'], [180, 'Turn around'], [-170, 'Turn around']])('sure, %d degrees off course', (offDeg, word) => {
    expect(panel({ offDeg })).toMatchObject({ trust: 'sure', word, about: false, trouble: null });
  });
  it.each([[0, 'Roughly ahead'], [-40, 'Bear left'], [-90, 'Roughly left'], [90, 'Roughly right'], [180, 'Roughly behind you']])('rough, %d degrees off course', (offDeg, word) => {
    expect(panel({ offDeg, headingErrDeg: 35, level: 2 })).toMatchObject({
      trust: 'rough', word, about: true, trouble: 'Direction unsure. Keep walking, it gets better',
    });
  });
  it('own position older than 10 s: no arrival time', () => {
    expect(panel({ kind: 'stage', distanceM: 472, fixAgeMs: 30_000, timing: 'There by about 9:42' })).toMatchObject({
      trust: 'rough', word: 'Roughly ahead', about: true, info: null, trouble: 'No GPS for 30 s. This is from your last spot',
    });
    expect(panel({ fixAgeMs: 10_000 }).trust).toBe('sure');
  });
  it('own position older than 90 s: no arrow', () => {
    expect(panel({ fixAgeMs: 91_000 })).toMatchObject({ trust: 'none', word: 'North of you', trouble: 'No GPS for 1 min. This is from your last spot' });
  });
  it('GPS is wide', () => {
    expect(panel({ accuracyM: 21, distanceM: 40 })).toMatchObject({ trust: 'rough', word: 'Roughly ahead', trouble: 'GPS is off by about 70 ft here' });
  });
  it('the position of a friend is old', () => {
    const maya = { kind: 'peer', name: 'Maya', targetAgeMs: 74_000 } as const;
    expect(panel({ ...maya, distanceM: 400 })).toMatchObject({ trust: 'sure', info: { text: 'Was here 1 min ago', warn: true }, trouble: null });
    expect(panel({ ...maya, distanceM: 80 })).toMatchObject({ trust: 'rough', info: { text: 'Was here 1 min ago', warn: true }, trouble: 'Maya may have moved since then' });
    expect(panel({ ...maya, targetAgeMs: 4000 }).info).toEqual({ text: 'Was here 4 s ago', warn: false });
  });
  it('the age of an SOS does not bend the arrow: it is the spot, not the person', () => {
    expect(panel({ kind: 'sos', name: 'Theo', targetAgeMs: 600_000, distanceM: 80 })).toMatchObject({ trust: 'sure', info: { text: 'Sent the SOS from here 10 min ago', warn: false }, trouble: null });
  });
  it('compass not calibrated', () => {
    expect(panel({ headingErrDeg: 90, level: 0, bearingDeg: 45 })).toMatchObject({ trust: 'none', word: 'North-east of you', trouble: 'Direction unsure. Move the phone in a figure 8' });
    expect(panel({ headingErrDeg: null, source: 'none', bearingDeg: 45 }).trouble).toBe('Direction unsure. Move the phone in a figure 8');
  });
  it('phone face down or on its side', () => {
    expect(panel({ headingErrDeg: null, usable: false, bearingDeg: 45 })).toMatchObject({ trust: 'none', word: 'North-east of you', trouble: 'Hold the phone flat, screen up' });
  });
  it('no compass, standing and walking', () => {
    const none = { hasCompass: false, level: 0 };
    expect(panel({ ...none, headingErrDeg: null, source: 'none' })).toMatchObject({ trust: 'none', word: 'North of you', trouble: 'No compass yet. Walk a little for an arrow' });
    expect(panel({ ...none, headingErrDeg: 25, source: 'walk' })).toMatchObject({ trust: 'rough', word: 'Roughly ahead', trouble: 'No compass. Arrow follows the way you walk' });
  });
  it('an area gives the way to its edge, and a stage the time of its set', () => {
    expect(panel({ kind: 'zone', name: 'Vendors', distanceM: 73 }).info?.text).toBe('1 min walk, straight line to the edge');
    expect(panel({ kind: 'stage', timing: 'There by about 9:42. Kestrel starts 9:45' }).info?.text).toBe('There by about 9:42. Kestrel starts 9:45');
  });
  it('has no walking time for 20 km, and no number without a position', () => {
    expect(panel({ distanceM: 20_000 })).toMatchObject({ value: '12', unit: 'mi', info: null });
    expect(panel({ distanceM: NaN })).toMatchObject({ trust: 'none', value: '—', unit: '', info: null });
  });
  it('says close, not a broken direction, in the first moments inside an area', () => {
    const f: GuideFacts = { ...FACTS, kind: 'zone', name: 'Vendors', trust: 'none', cardinal: null, distanceM: 0 };
    expect(guideWords(f).word).toBe('You’re close');
    expect(spokenLine(f, guideWords(f))).toBe('You’re close. About 10 feet to Vendors. 1 min walk, straight line to the edge.');
  });
  it('names no old direction and no GPS trouble while you walk into an area', () => {
    const at = (east: number) => ({ latitude: 28.5, longitude: -81.4 + east / 97_718 });
    const rings: [number, number][][] = [[[-81.4, 28.4996], [at(-80).longitude, 28.4996], [at(-80).longitude, 28.5004], [-81.4, 28.5004]]];
    const target = { kind: 'zone', coord: at(-40), rings } as const;
    const walkIn = (accuracyM: number) => {
      let cardinal: string | null = null;
      let trust: Trust = 'none';
      return [20, 10, 1, -1, -2].map((east) => {
        const aim = aimAt(target, at(east));
        const errorM = positionErrorM(accuracyM, 0);
        const q = arrowTrust(trust, 5, aim.distanceM, errorM);
        trust = q.trust;
        cardinal = cardinalFor(cardinal, aim.bearingDeg);
        const trouble = troubleFor({ ...q, fixAgeMs: 0, usable: true, source: 'compass', hasCompass: true, level: 3, selfErrorM: errorM, targetErrorM: errorM });
        const f: GuideFacts = { ...FACTS, kind: 'zone', name: 'Vendors', trust, cardinal, distanceM: aim.distanceM, errorM, trouble };
        const w = guideWords(f);
        return [aim.inside, w.word, w.trouble, spokenLine(f, w).startsWith('You’re close. ')];
      });
    };
    const good = walkIn(3);
    expect(good[0]).toEqual([false, 'Straight ahead', null, false]);
    expect(good[2]).toEqual([false, 'West of you', null, false]);
    expect(good.slice(3)).toEqual([[true, 'You’re close', null, true], [true, 'You’re close', null, true]]);
    expect(walkIn(30).at(-1)).toEqual([true, 'You’re close', 'GPS is off by about 100 ft here', true]);
  });
  it('says that the position of an SOS is from before the call, and points less surely', () => {
    const old = { kind: 'sos', name: 'Theo', targetAgeMs: 60_000, targetDriftMs: 3_540_000 } as const;
    expect(panel({ ...old, distanceM: 1000 })).toMatchObject({
      trust: 'rough', about: true, info: { text: 'Last known spot, 1 h old', warn: true }, trouble: 'Theo may have moved since then',
    });
    expect(hereWords(old)).toEqual({ title: 'Look for them', body: 'Last known spot of Theo, 1 h old.' });
  });
  it('gives no age that it does not know', () => {
    expect(guideWords({ ...FACTS, kind: 'sos', name: 'Theo' }).info).toEqual({ text: 'Sent the SOS from here', warn: false });
    expect(hereWords({ kind: 'sos', name: 'Theo' }).body).toBe('Theo sent the SOS from here.');
  });
  it('keeps a long, Arabic, Chinese or emoji name whole', () => {
    for (const name of ['المسرح الكبير', '沙漠舞台', '🌵🔥 Oasis', 'The Extremely Long Name Of A Stage That Nobody Can Read While Walking '.repeat(3).trim()]) {
      const f = { ...FACTS, name, errorM: 30 };
      expect(spokenLine(f, guideWords(f))).toBe(`Straight ahead, north. 980 feet to ${name}. 4 min walk, straight line.`);
      expect(hereWords(f)).toEqual({ title: 'You’re here', body: name });
      expect(nearWords(f).body).toBe(`${name} is somewhere in this circle, within 100 ft. Look around.`);
    }
  });
});

describe('the panel', () => {
  it('never gives an arrival time from an old spot', () => {
    const w = guideWords({ ...FACTS, kind: 'stage', trust: 'rough', trouble: 'old-fix', fixAgeMs: 38_000, timing: 'There by about 9:42' });
    expect(w).toMatchObject({ about: true, info: null, trouble: 'No GPS for 30 s. This is from your last spot' });
  });
  it('always shows the age of a person, and warns when it is old', () => {
    expect(guideWords({ ...FACTS, kind: 'peer', name: 'Maya', targetAgeMs: 4000 }).info).toEqual({ text: 'Was here 4 s ago', warn: false });
    expect(guideWords({ ...FACTS, kind: 'peer', name: 'Jonas', targetAgeMs: 74_000, trouble: 'moved' })).toMatchObject({ info: { warn: true }, trouble: 'Jonas may have moved since then' });
  });
  it('has a compass word when there is no arrow', () => {
    expect(guideWords({ ...FACTS, trust: 'none', trouble: 'no-compass' }).word).toBe('North of you');
  });
  it('names the cure for each trouble, and a phone on its side needs no figure 8', () => {
    const line = (trouble: GuideFacts['trouble']) => guideWords({ ...FACTS, trust: 'none', trouble }).trouble;
    expect(line('hold')).toBe('Hold the phone flat, screen up');
    expect(line('calibrate')).toContain('figure 8');
    expect(line(null)).toBeNull();
  });
  it('promises no person at the end, only their spot', () => {
    expect(hereWords({ kind: 'peer', name: 'Maya', targetAgeMs: 4000 }).body).toBe('Maya was here 4 s ago.');
    expect(hereWords({ kind: 'zone', name: 'Vendors' }).title).toBe('You’re in Vendors');
    expect(nearWords({ kind: 'amenity', name: 'Water', errorM: 30, units: 'imperial' }).body).toContain('within 100 ft');
  });
  it('has the words for each arrival and for the circle', () => {
    expect(nearWords({ kind: 'amenity', name: 'Water', errorM: 30, units: 'imperial' })).toEqual({ title: 'You’re close', body: 'Water is somewhere in this circle, within 100 ft. Look around.' });
    expect(nearWords({ kind: 'peer', name: 'Maya', errorM: 30, units: 'metric' }).body).toBe('Maya is somewhere in this circle, within 30 m. Look up and call out.');
    expect(hereWords({ kind: 'stage', name: 'Mesa' })).toEqual({ title: 'You’re here', body: 'Mesa' });
    expect(hereWords({ kind: 'zone', name: 'Vendors' }).body).toBe('Walk out and the arrow comes back.');
    expect(hereWords({ kind: 'peer', name: 'Maya', targetAgeMs: 4000 }).title).toBe('Look up');
    expect(hereWords({ kind: 'sos', name: 'Theo', targetAgeMs: 95_000 })).toEqual({ title: 'Look for them', body: 'Theo sent the SOS from here 1 min ago.' });
  });
});

describe('the voice', () => {
  it('says trouble and "about" too', () => {
    const f: GuideFacts = { ...FACTS, trust: 'rough', trouble: 'gps-wide', errorM: 21 };
    expect(spokenLine(f, guideWords(f))).toBe('Roughly ahead, north. About 980 feet to The big cactus. GPS is off by about 70 ft here. 4 min walk, straight line.');
  });
  it('waits a second for a new word, keeps 3 s between lines, and says each distance point one time', () => {
    let s = START_VOICE;
    const said: [number, string][] = [];
    for (let t = 0; t < 200_000; t += 100) {
      const key = t % 7000 < 600 ? 'Turn left' : 'Straight ahead'; // a flicker of 0.6 s
      const r = nextLine(s, { t, key, full: `full ${key}`, short: 'short', distanceM: 260 - t / 1000 });
      s = r.state;
      if (r.say) said.push([t, r.say]);
    }
    expect(said.map(([, x]) => x)).toEqual(['full Straight ahead', 'short', 'short']);
    said.slice(1).forEach(([t], i) => expect(t - said[i]![0]).toBeGreaterThanOrEqual(3000));
    let q = START_VOICE;
    const fast: number[] = [];
    for (let t = 0; t < 30_000; t += 100) {
      const r = nextLine(q, { t, key: t % 3000 < 1500 ? 'a' : 'b', full: 'x', short: 'y', distanceM: 260 });
      q = r.state;
      if (r.say) fast.push(t);
    }
    fast.slice(1).forEach((t, i) => expect(t - fast[i]!).toBeGreaterThanOrEqual(3000));
  });
});
