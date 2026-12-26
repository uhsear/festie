/**
 * guideWords.ts: every word the guide shows or speaks. The panel, the voice, the web line and the place card use the
 * same functions, so they cannot disagree. Pure: numbers in, words out. Import it by its own path
 * (`@festie/shared/utils/guideWords`); it is not in the barrel, so the start of the web app never loads it.
 */
import { LIVE_LOCATION } from '../constants/config';
import { FEET_PER_METER, MAX_WALK_ETA_M, METERS_PER_MILE, WALK_SPEED_M_PER_S } from './geo';
import { isRoughSpot, OLD_FIX_MS, positionErrorM, type GuideKind, type Trust } from './guide';

export type Units = 'imperial' | 'metric';

/**
 * The countries that walk in feet and miles. The United Kingdom drives in miles but reads a map in metres. Keep it the
 * same as MILES_RE in geo.ts, or a card and the guide give one distance in two units.
 */
const FEET_REGIONS = ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'LR', 'MM'];
/** One setting for the whole app, from the phone's region (ISO 3166 code). An unknown region reads metres. */
export function unitsForRegion(region: string | null | undefined): Units {
  return region && FEET_REGIONS.includes(region.toUpperCase()) ? 'imperial' : 'metric';
}

const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
/** One decimal below ten, then whole numbers. 9.96 is "10", never "10.0". */
const longWay = (n: number): string => (n < 9.95 ? n.toFixed(1) : grouped(Math.round(n)));

/**
 * Feet in tens below 1000 ft, in fifties up to 2500 ft, then miles. A tenth of a mile is seven minutes on a crowded
 * field, so miles would stand still while you walk. Metres in tens below 1 km, then kilometres.
 */
export function distanceParts(m: number, units: Units): [value: string, unit: string] {
  if (!Number.isFinite(m) || m < 0) return ['—', ''];
  if (units === 'imperial') {
    const raw = m * FEET_PER_METER;
    const ft = Math.max(10, raw < 995 ? Math.round(raw / 10) * 10 : Math.round(raw / 50) * 50);
    return ft < 2500 ? [grouped(ft), 'ft'] : [longWay(m / METERS_PER_MILE), 'mi'];
  }
  const r = Math.max(10, Math.round(m / 10) * 10);
  return r < 1000 ? [String(r), 'm'] : [longWay(m / 1000), 'km'];
}

export const distanceLabel = (m: number, units: Units): string => distanceParts(m, units).filter(Boolean).join(' ');

const UNIT_WORDS: Record<string, string> = { ft: 'feet', mi: 'miles', m: 'metres', km: 'kilometres' };
/** For the voice: "910 feet", never "910 f t". */
export function distanceSpoken(m: number, units: Units): string {
  const [v, u] = distanceParts(m, units);
  return u ? `${v} ${UNIT_WORDS[u]}` : '';
}

/** The number on screen moves only when it moved more than this, so it does not flicker between two values. */
export const holdDistance = (shown: number, now: number): number => (Math.abs(now - shown) < 3 ? shown : now);

/* ---------- which way ---------- */
export type Turn = 'ahead' | 'bear-left' | 'bear-right' | 'left' | 'right' | 'behind';

const SLACK = 8;
/** The way to turn, with 8 degrees of slack at every border, so a hand that sways does not change the word. */
export function turnFor(prev: Turn | null, offDeg: number, on: boolean): Turn {
  if (on) return 'ahead';
  const a = Math.abs(offDeg);
  const right = offDeg >= 0;
  const kept =
    (prev === 'behind' && a > 135 - SLACK) ||
    (prev === 'right' && right && a > 50 - SLACK && a < 135 + SLACK) ||
    (prev === 'left' && !right && a > 50 - SLACK && a < 135 + SLACK) ||
    (prev === 'bear-right' && offDeg > -4 && a < 50 + SLACK) ||
    (prev === 'bear-left' && offDeg < 4 && a < 50 + SLACK);
  if (kept && prev) return prev;
  if (a > 135) return 'behind';
  if (a > 50) return right ? 'right' : 'left';
  return right ? 'bear-right' : 'bear-left';
}

const SURE: Record<Turn, string> = {
  ahead: 'Straight ahead', 'bear-left': 'Bear left', 'bear-right': 'Bear right', left: 'Turn left', right: 'Turn right', behind: 'Turn around',
};
const ROUGH: Record<Turn, string> = {
  ahead: 'Roughly ahead', 'bear-left': 'Bear left', 'bear-right': 'Bear right', left: 'Roughly left', right: 'Roughly right', behind: 'Roughly behind you',
};
export const turnWord = (turn: Turn, trust: Trust): string => (trust === 'rough' ? ROUGH : SURE)[turn];

const CARDINALS = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'];
/** The compass word for a bearing. Keeps the last word for 8 degrees past the border, and while there is no bearing. */
export function cardinalFor(prev: string | null, bearingDeg: number): string | null {
  if (!Number.isFinite(bearingDeg)) return prev;
  const i = prev ? CARDINALS.indexOf(prev) : -1;
  if (i >= 0) {
    const off = Math.abs(((bearingDeg - i * 45 + 540) % 360) - 180);
    if (off < 22.5 + SLACK) return prev;
  }
  return CARDINALS[Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8]!;
}

/* ---------- when ---------- */
/** Fences, paths and people: an arrival time gets this much more than the straight line. */
const DETOUR = 1.3;

/** Whole minutes on foot in a straight line. The same rule as etaMinutes() in geo.ts, so card and guide agree. */
export const walkMin = (m: number): number => Math.max(1, Math.ceil(m / WALK_SPEED_M_PER_S / 60));

export interface GuideSet {
  artist: string;
  startMs: number;
  endMs: number;
}

/**
 * Only a set that plays now or later in this festival day gets a line, because the line gives a clock time without a
 * day. `dayEndMs` is logicalDayEndAt(), null outside a festival day.
 */
export const playsToday = (set: Pick<GuideSet, 'startMs' | 'endMs'>, nowMs: number, dayEndMs: number | null): boolean =>
  nowMs < set.endMs && (set.startMs <= nowMs || (dayEndMs !== null && set.startMs < dayEndMs));

export interface Timing {
  state: 'ok' | 'tight' | 'late' | 'on';
  thereMs: number;
  lateMin: number;
}

/**
 * "There by about 9:42". ok only with 3 minutes or more to spare, because the walk is never a straight line.
 * Null without a distance, beyond the range in which the app gives a walking time at all, and when playsToday() is false.
 */
export function setTiming(m: number, nowMs: number, set: Pick<GuideSet, 'startMs' | 'endMs'>, dayEndMs: number | null): Timing | null {
  if (!(m <= MAX_WALK_ETA_M) || !playsToday(set, nowMs, dayEndMs)) return null;
  const { startMs } = set;
  // Rounded up to a whole minute of the clock, so the words and the rule see the same time.
  const thereMs = Math.ceil((nowMs + ((m * DETOUR) / WALK_SPEED_M_PER_S) * 1000) / 60_000) * 60_000;
  const spare = (startMs - thereMs) / 60_000;
  const lateMin = Math.max(0, Math.ceil(-spare));
  if (startMs <= nowMs) return { state: 'on', thereMs, lateMin };
  return { state: spare >= 3 ? 'ok' : spare >= 0 ? 'tight' : 'late', thereMs, lateMin };
}

const startsLine = (set: GuideSet, on: boolean, clock: (ms: number) => string): string =>
  on ? `${set.artist} is on now` : `${set.artist} starts ${clock(set.startMs)}`;

/** The line under the flag at a stage. The set can start, or end, while you walk. */
export const setLine = (set: GuideSet, nowMs: number, dayEndMs: number | null, clock: (ms: number) => string): string | null =>
  playsToday(set, nowMs, dayEndMs) ? startsLine(set, set.startMs <= nowMs, clock) : null;

/** "5:10 p.m." in Canada and Puerto Rico ends in a full stop of its own. */
const noStop = (text: string): string => text.replace(/\.$/, '');

export function timingLine(set: GuideSet, t: Timing, clock: (ms: number) => string): string {
  const starts = startsLine(set, t.state === 'on', clock);
  if (t.state === 'on') return `${starts}. There by about ${clock(t.thereMs)}`;
  if (t.state === 'late') return `About ${t.lateMin} min late. ${starts}`;
  const there = noStop(clock(t.thereMs));
  return t.state === 'tight' ? `Tight: there by about ${there}. ${starts}` : `There by about ${there}. ${starts}`;
}

export function ageWords(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s < 10 ? s : Math.floor(s / 10) * 10} s`;
  return s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`;
}

export const agoWords = (ms: number): string => `${ageWords(ms)} ago`;

/* ---------- the panel ---------- */
/** What is wrong with the direction, most important first. It never names a cause that the phone cannot know. */
export type Trouble = 'old-fix' | 'hold' | 'no-compass' | 'walk-only' | 'calibrate' | 'compass-unsure' | 'gps-wide' | 'target-rough' | 'moved' | null;

export interface TroubleFacts {
  trust: Trust;
  /** From arrowTrust(). */
  cause: 'gps' | 'compass' | null;
  fixAgeMs: number;
  /** False while the screen faces down or the phone is on its side. */
  usable: boolean;
  /** Where the heading comes from now. */
  source: 'compass' | 'walk' | 'none';
  hasCompass: boolean;
  /** Compass accuracy, 0 (none) to 3 (high). */
  level: number;
  /** positionErrorM() without and with GuidePlace.driftMs. */
  selfErrorM: number;
  targetErrorM: number;
  /** GuidePlace.accuracyM. A place has none. */
  targetAccuracyM?: number | null;
}

/** The accuracy of the other person's phone, and what is left of positionErrorM() for your own GPS. */
function errorParts(errorM: number, targetAccuracyM: number | null | undefined): { ownM: number; theirsM: number } {
  const theirsM = positionErrorM(0, 0, targetAccuracyM);
  return { ownM: Math.sqrt(Math.max(0, errorM ** 2 - theirsM ** 2)), theirsM };
}

/** The one trouble to name. A friend's old position counts only when it makes the error clearly wider than your own GPS. */
export function troubleFor(f: TroubleFacts): Trouble {
  if (f.fixAgeMs > OLD_FIX_MS) return 'old-fix';
  if (f.cause === null) return null;
  if (!f.usable) return 'hold';
  if (f.source === 'none') return f.hasCompass ? 'calibrate' : 'no-compass';
  if (f.trust === 'sure') return null;
  if (f.cause === 'gps') {
    if (isRoughSpot(f.targetAccuracyM)) return 'target-rough';
    const { ownM, theirsM } = errorParts(f.selfErrorM, f.targetAccuracyM);
    if (f.targetErrorM > f.selfErrorM * 1.5) return 'moved';
    return theirsM > ownM ? 'target-rough' : 'gps-wide';
  }
  if (f.source === 'walk') return 'walk-only';
  return f.level <= 1 ? 'calibrate' : 'compass-unsure';
}

export interface GuideFacts {
  kind: GuideKind;
  name: string;
  trust: Trust;
  turn: Turn;
  /** From cardinalFor(). Null while no bearing was known yet, for example when a guide starts inside an area. */
  cardinal: string | null;
  distanceM: number;
  errorM: number;
  trouble: Trouble;
  fixAgeMs: number;
  units: Units;
  /** GuidePlace.ageMs. Without it the words give no age. */
  targetAgeMs?: number;
  /** GuidePlace.driftMs. */
  targetDriftMs?: number;
  /** GuidePlace.live. Without it the words say that an SOS was sent from the spot. */
  targetLive?: boolean;
  /** GuidePlace.accuracyM. */
  targetAccuracyM?: number | null;
  /** GuidePlace.noGo. */
  noGo?: boolean;
  timing?: string | null;
  timingWarn?: boolean;
}

export interface GuideWords {
  /** The big line. "about" is its own part, so the voice says it too. */
  word: string;
  about: boolean;
  value: string;
  unit: string;
  /** One line about time or age. */
  info: { text: string; warn: boolean } | null;
  /** One line about trouble, with the way out in it. */
  trouble: string | null;
}

const CLOSE = 'You’re close';
export const FINDING_YOU = 'Finding you';
/** For a person or a meeting spot. The arrow stays: somebody there can need help. */
export const NO_GO_LINE = 'Inside a no-go area';
export const isPerson = (kind: GuideKind) => kind === 'peer' || kind === 'sos';
const within = (errorM: number, units: Units) => distanceLabel(Math.max(15, errorM), units);
const spot = (what: string, ageMs: number | undefined) => (ageMs === undefined ? what : `${what} ${agoWords(ageMs)}`);
/**
 * An SOS can go out with a position from long before it. Then nobody may say that it came from there. Null otherwise: a
 * position from seconds before the call is the place of the call.
 */
const oldSosSpot = (what: string, { targetAgeMs = 0, targetDriftMs = 0 }: Pick<GuideFacts, 'targetAgeMs' | 'targetDriftMs'>) =>
  targetDriftMs > LIVE_LOCATION.FRESH_MS ? `${what}, ${ageWords(targetAgeMs + targetDriftMs)} old` : null;
/** Empty when their phone sent no number. */
const offBy = (f: Pick<GuideFacts, 'targetAccuracyM' | 'units'>) => (f.targetAccuracyM ? `, off by about ${within(f.targetAccuracyM, f.units)}` : '');

export function troubleLine(trouble: Trouble, f: Pick<GuideFacts, 'fixAgeMs' | 'errorM' | 'targetAccuracyM' | 'units' | 'name'>): string | null {
  switch (trouble) {
    case 'moved': return `${f.name} may have moved since then`;
    case 'old-fix': return `No GPS for ${ageWords(f.fixAgeMs)}. This is from your last spot`;
    case 'hold': return 'Hold the phone flat, screen up';
    case 'no-compass': return 'No compass yet. Walk a little for an arrow';
    case 'walk-only': return 'No compass. Arrow follows the way you walk';
    case 'calibrate': return 'Direction unsure. Move the phone in a figure 8';
    case 'compass-unsure': return 'Direction unsure. Keep walking, it gets better';
    case 'gps-wide': return `GPS is off by about ${within(errorParts(f.errorM, f.targetAccuracyM).ownM, f.units)} here`;
    case 'target-rough': return `${f.name}’s position is rough${offBy(f)}`;
    default: return null;
  }
}

function infoLine(f: GuideFacts): GuideWords['info'] {
  // The trouble line names one cause, and the cure for the compass or your own GPS goes first. Then this line must say
  // that the spot is rough, or "from here" would be off by kilometres without a word.
  const rough = isRoughSpot(f.targetAccuracyM) && f.trouble !== 'target-rough' ? offBy(f) || ', exact spot unknown' : '';
  if (f.kind === 'sos' && !f.targetLive) {
    const old = oldSosSpot('Last known spot', f);
    return { text: (old ?? spot('Sent the SOS from here', f.targetAgeMs)) + rough, warn: old !== null || rough !== '' };
  }
  if (isPerson(f.kind)) return { text: spot('Was here', f.targetAgeMs) + rough, warn: (f.targetAgeMs ?? 0) > LIVE_LOCATION.FRESH_MS || rough !== '' };
  // An arrival time from an old spot would be a guess, so it goes away with the fix.
  if (f.trouble === 'old-fix') return null;
  if (f.timing) return { text: f.timing, warn: !!f.timingWarn };
  if (!(f.distanceM <= MAX_WALK_ETA_M)) return null;
  return { text: `${walkMin(f.distanceM)} min walk, straight line${f.kind === 'zone' ? ' to the edge' : ''}`, warn: false };
}

function wayWord(f: GuideFacts): string {
  // Without a distance nobody knows where you are, so neither "close" nor an old direction is true.
  if (!Number.isFinite(f.distanceM)) return FINDING_YOU;
  if (f.trust !== 'none') return turnWord(f.turn, f.trust);
  // At 0 m, as inside an area, the last compass word points back at the edge.
  return f.cardinal && f.distanceM !== 0 ? `${f.cardinal} of you` : CLOSE;
}

export function guideWords(f: GuideFacts): GuideWords {
  const [value, unit] = distanceParts(f.distanceM, f.units);
  return { word: wayWord(f), about: f.trust !== 'sure' && unit !== '', value, unit, info: infoLine(f), trouble: troubleLine(f.trouble, f) };
}

export function hereWords(f: Pick<GuideFacts, 'kind' | 'name' | 'targetAgeMs' | 'targetDriftMs' | 'targetLive'>): { title: string; body: string } {
  if (f.kind === 'zone') return { title: `You’re in ${f.name}`, body: 'Walk out and the arrow comes back.' };
  // You are at the spot. Whether the person still is, only your eyes can tell.
  if (f.kind === 'sos') {
    const body = f.targetLive
      ? spot(`${f.name} was here`, f.targetAgeMs)
      : (oldSosSpot(`Last known spot of ${f.name}`, f) ?? spot(`${f.name} sent the SOS from here`, f.targetAgeMs));
    return { title: 'Look for them', body: `${body}.` };
  }
  if (f.kind === 'peer') return { title: 'Look up', body: `${spot(`${f.name} was here`, f.targetAgeMs)}.` };
  return { title: 'You’re here', body: f.name };
}

/** `errorM` is the one that stepArrival() got, so it has no drift in it. This adds what the person can have walked. */
export function nearWords(
  f: Pick<GuideFacts, 'kind' | 'name' | 'errorM' | 'units' | 'targetAccuracyM' | 'targetDriftMs'>,
): { title: string; body: string } {
  const look = isPerson(f.kind) ? 'Look up and call out.' : 'Look around.';
  const driftMs = f.targetDriftMs ?? 0;
  // A person can have left an old spot. Only the spot is in the circle then, and a spot does not walk.
  const old = driftMs > LIVE_LOCATION.FRESH_MS;
  const errorM = old ? f.errorM : Math.hypot(errorParts(f.errorM, f.targetAccuracyM).ownM, positionErrorM(0, 0, f.targetAccuracyM, driftMs));
  return { title: CLOSE, body: `${old ? `The last known spot of ${f.name}` : f.name} is somewhere in this circle, within ${within(errorM, f.units)}. ${look}` };
}

/* ---------- the voice ---------- */
/** Spoken when you pass them, in metres. */
export const SPOKEN_AT_M = [2000, 1000, 500, 400, 300, 200, 100, 50, 25, 10];

export interface VoiceState {
  /** What was said last, without the distance. */
  said: string;
  saidAt: number;
  pending: string;
  since: number;
  /** The closest distance point already spoken. */
  passed: number;
}
export const START_VOICE: VoiceState = { said: '', saidAt: -1e9, pending: '', since: 0, passed: Infinity };

const HOLD_MS = 1_000;
const GAP_MS = 3_000;

/**
 * At most one line per call. `key` is the state without numbers ("Turn left", "You’re close"). A new key is said once it
 * held for a second and not within 3 s of the last line. Between them, each distance point is said one time.
 */
export function nextLine(
  s: VoiceState,
  now: { t: number; key: string; full: string; short: string; distanceM: number },
): { state: VoiceState; say: string | null } {
  // A clock that was set back must not silence the voice until it has caught up.
  const n = { ...s, saidAt: Math.min(s.saidAt, now.t), since: Math.min(s.since, now.t) };
  if (now.key !== s.pending) {
    n.pending = now.key;
    n.since = now.t;
  }
  const point = SPOKEN_AT_M.filter((m) => now.distanceM <= m).at(-1) ?? Infinity;
  if (s.passed === Infinity) n.passed = Math.min(point, 1e6);
  if (now.t - n.saidAt < GAP_MS) return { state: n, say: null };
  if (now.key !== s.said && now.t - n.since >= HOLD_MS) {
    return { state: { ...n, said: now.key, saidAt: now.t, passed: Math.min(n.passed, point) }, say: now.full };
  }
  if (point < n.passed) return { state: { ...n, passed: point, saidAt: now.t }, say: now.short };
  return { state: n, say: null };
}

/** "Turn left, north-west. About 910 feet to The big cactus. No GPS for 30 s." The one line a tap on the panel reads. */
export function spokenLine(f: GuideFacts, w: GuideWords): string {
  const way = f.trust === 'none' || !f.cardinal ? w.word : `${w.word}, ${f.cardinal.toLowerCase()}`;
  const distance = distanceSpoken(f.distanceM, f.units);
  const parts = [distance ? `${way}. ${w.about ? 'About ' : ''}${distance} to ${f.name}` : way];
  if (w.trouble) parts.push(w.trouble);
  if (w.info) parts.push(w.info.text);
  if (f.noGo) parts.push(NO_GO_LINE);
  return `${parts.map(noStop).join('. ')}.`;
}
