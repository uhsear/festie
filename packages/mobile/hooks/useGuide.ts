/**
 * useGuide.ts: "Guide me". It joins the sensors, the places and the words: ten times a second it takes one step of
 * guideWalk.ts, moves the drawings on the UI thread, plays the pulses and speaks. React renders only when a word, a
 * number or a state changed.
 */
import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState, Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import { Easing, ReduceMotion, useAnimatedReaction, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useActiveSos, useFestivalReadOnly, useNudge } from '@festie/shared/hooks';
import { useAuthStore, useCrewStore, useFestivalDataStore, useLiveLocationStore, useModerationStore, useUIStore } from '@festie/shared/stores';
import { easing } from '@festie/shared/tokens';
import {
  extractAmenityPins, extractStagePins, extractZones, formatClock, isNoGo, logicalDayEndAt, meetingPointDirectionsUrl, resolveFestivalTimeZone,
} from '@festie/shared/utils';
import { CUE_HAPTICS, plantsFlag, type Cue } from '@festie/shared/utils/guide';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import {
  distanceSpoken, nextLine, setLine, START_VOICE, unitsForRegion, type GuideSet, type Units, type VoiceState,
} from '@festie/shared/utils/guideWords';
import { panelText, type GuideNudge, type GuidePanelAction, type GuidePanelView } from '../components/guide/GuidePanel';
import type { GuideSelf } from '../components/guide/WhereToSheet';
import type { GuideStart } from '../lib/guideRoute';
import { listPlaces, locate, type GuideWorld } from '../lib/guidePlaces';
import { placeAt, startWalk, stepGuide, type GuideWalk, type Lost } from '../lib/guideWalk';
import { wrap180, type Heading } from '../lib/heading';
import { positionAt, useGuideSensors } from './useGuideSensors';
import { haptic } from './useHaptics';

const TICK_MS = 100;
/** A number alone may change the screen three times a second. A new state shows at once. */
const SHOW_MS = 333;
/** While "Where to?" is open. */
const SHEET_MS = 500;
/** The ages and the meeting times in the list. New live data comes at once. */
const LIST_MS = 5_000;
/** A new fix slides in. A new place is a jump, and the arrow swings over to it. */
const SLIDE_MS = 400;
const SWING_MS = 160;
const SWING_DEG = 15;

/** Which one of the open guides may use the sensors: two compass watches on one Android phone stop each other. */
const openGuides: string[] = [];
const guideListeners = new Set<() => void>();
const tellGuides = () => guideListeners.forEach((tell) => tell());
function subscribeGuides(tell: () => void) {
  guideListeners.add(tell);
  return () => {
    guideListeners.delete(tell);
  };
}

function useOnlyGuide(focused: boolean): boolean {
  const id = useId();
  useEffect(() => {
    if (!focused) return;
    openGuides.push(id);
    tellGuides();
    return () => {
      openGuides.splice(openGuides.indexOf(id), 1);
      tellGuides();
    };
  }, [focused, id]);
  return useSyncExternalStore(subscribeGuides, () => openGuides.at(-1) === id, () => false);
}

/** "Where to?" shows distances only to someone who has allowed the location before: the question waits for a target. */
function useLocationAllowed(): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    Location.getForegroundPermissionsAsync().then(
      ({ status }) => setAllowed(status === 'granted'),
      (err: unknown) => console.warn('Guide me: the location permission failed', err),
    );
  }, []);
  return allowed;
}

// Regex, not Intl.Locale: Hermes support is not certain.
export function deviceUnits(locale = Intl.DateTimeFormat().resolvedOptions().locale): Units {
  return unitsForRegion(/-([a-z]{2})\b/i.exec(locale)?.[1]);
}

/** Everything a person can be guided to, from the stores. Crew data only for a member. */
function useWorld(): { world: GuideWorld; colors: Record<string, string | undefined> } {
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const stages = useFestivalDataStore((s) => s.stages);
  const sets = useFestivalDataStore((s) => s.sets);
  const days = useFestivalDataStore((s) => s.days);
  const selfUserId = useAuthStore((s) => s.user?.id ?? null);
  const members = useCrewStore((s) => s.crewMembers);
  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  const peers = useLiveLocationStore((s) => s.peers);
  const lostContact = useLiveLocationStore((s) => s.lostContact);
  const sos = useActiveSos();
  const blockedUserIds = useModerationStore((s) => s.blockedUserIds);
  const readOnly = useFestivalReadOnly();
  const map = useMemo(() => {
    const stagePins = extractStagePins(festival && { ...festival, stages });
    const zones = extractZones(festival?.mapConfig);
    const colors = Object.fromEntries([...stagePins.map((p) => [`stage:${p.id}`, p.color]), ...zones.map((z) => [`zone:${z.id}`, z.color])]);
    return { stagePins, amenityPins: extractAmenityPins(festival?.mapConfig), zones, colors };
  }, [festival, stages]);
  const world = useMemo<GuideWorld>(
    () => ({
      stagePins: map.stagePins,
      amenityPins: map.amenityPins,
      zones: map.zones,
      isNoGo,
      sets,
      days,
      timeZone: resolveFestivalTimeZone(festival),
      b2bSeparator: festival?.b2bSeparator,
      selfUserId,
      members: selfUserId ? members : [],
      meetingPoints: selfUserId ? meetingPoints : [],
      peers: selfUserId ? peers : {},
      lostContact,
      sos,
      blockedUserIds,
      readOnly,
    }),
    [map, sets, days, festival, selfUserId, members, meetingPoints, peers, lostContact, sos, blockedUserIds, readOnly],
  );
  return { world, colors: map.colors };
}

/** Another crew, festival or account: nobody knows any more whether a friend stopped or an SOS ended, so the guide closes. */
function useCloseOnSwitch(close: () => void) {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const crewId = useCrewStore((s) => s.activeCrew?.id ?? null);
  const festivalId = useFestivalDataStore((s) => s.currentFestival?.id ?? null);
  const before = useRef([userId, crewId, festivalId]);
  const onSwitch = useEffectEvent(close);
  useEffect(() => {
    const now = [userId, crewId, festivalId];
    const switched = before.current.some((id, i) => id !== null && id !== now[i]);
    before.current = now;
    if (switched) onSwitch();
  }, [userId, crewId, festivalId]);
}

/** What the drawings read on the UI thread. Degrees and metres, NaN while unknown. */
export interface GuideAims {
  bearing: SharedValue<number>;
  heading: SharedValue<number>;
  door: SharedValue<number>;
  spread: SharedValue<number>;
  distanceM: SharedValue<number>;
}

/** The newest facing for the steps, ten times a second at most. The end of a rest reads it again, so the last one counts. */
function useHeard(heading: SharedValue<Heading | null>) {
  const heard = useRef<Heading | null>(null);
  const hear = useCallback((now: Heading | null) => {
    heard.current = now;
  }, []);
  const rest = useSharedValue(0);
  const sent = useSharedValue<Heading | null>(null);
  useAnimatedReaction(
    () => (rest.value === 0 ? { now: heading.value } : null),
    (next) => {
      if (!next || (next.now?.deg === sent.value?.deg && next.now?.errDeg === sent.value?.errDeg)) return;
      sent.value = next.now;
      rest.value = 1;
      rest.value = withTiming(0, { duration: TICK_MS, reduceMotion: ReduceMotion.Never });
      scheduleOnRN(hear, next.now);
    },
    [heading, hear],
  );
  return heard;
}

/** Moves the shared values toward a step. A bearing turns the short way and starts without a turn. */
function useAims(heading: SharedValue<Heading | null>): [GuideAims, (walk: GuideWalk) => void] {
  const bearing = useSharedValue(NaN);
  const door = useSharedValue(12);
  const spread = useSharedValue(180);
  const distanceM = useSharedValue(NaN);
  // The arrow stays where the last step had it while the step holds its direction through a short loss.
  const held = useSharedValue(NaN);
  const north = useDerivedValue(() => heading.value?.deg ?? held.value);
  const goal = useRef({ bearing: NaN, distanceM: NaN });
  const move = useCallback(
    (walk: GuideWalk) => {
      held.set(walk.seen?.headingDeg ?? NaN);
      if (walk.view.state !== 'go' && walk.view.state !== 'near') return;
      const was = goal.current;
      const turn = wrap180(walk.bearingDeg - was.bearing);
      const slide = (ms: number) => ({ duration: ms, easing: Easing.bezier(...easing.out.bezier) });
      if (!Number.isFinite(turn)) {
        goal.current.bearing = walk.bearingDeg;
        bearing.set(walk.bearingDeg);
      } else if (Math.abs(turn) > 0.3) {
        // Not wrapped, so the value itself never runs the long way round.
        goal.current.bearing = was.bearing + turn;
        bearing.set(withTiming(goal.current.bearing, slide(Math.abs(turn) > SWING_DEG ? SWING_MS : SLIDE_MS)));
      }
      if (Number.isFinite(was.distanceM) && Math.abs(walk.distanceM - was.distanceM) > 0.1) distanceM.set(withTiming(walk.distanceM, slide(SLIDE_MS)));
      else if (!Number.isFinite(was.distanceM)) distanceM.set(walk.distanceM);
      goal.current.distanceM = walk.distanceM;
      door.set(walk.doorDeg);
      spread.set(walk.spreadDeg);
    },
    [bearing, distanceM, door, held, spread],
  );
  const aims = useMemo(() => ({ bearing, heading: north, door, spread, distanceM }), [bearing, north, door, spread, distanceM]);
  return [aims, move];
}

function feel(cue: Cue | null, place: GuidePlace) {
  // The flag plays its own pulse when it lands (GuideArrival.onLand).
  if (!cue || (cue === 'arrive' && plantsFlag(place.kind))) return;
  for (const { kind, atMs } of CUE_HAPTICS[cue]) {
    if (atMs) setTimeout(() => haptic(kind), atMs);
    else haptic(kind);
  }
}

const say = (line: string) => AccessibilityInfo.announceForAccessibility(line);

/** The one line of a view, without a layout: the map face and large text change only what the eye reads. */
const textOf = (view: GuidePanelView) => panelText(view, { northUp: false, tight: false, canNudge: true });

function speak(run: Run, view: GuidePanelView, t: number) {
  const { voice, warned } = run;
  const noGo = 'facts' in view && !!view.facts.noGo;
  // The warning is part of one line only. On the screen it stays.
  const { title, spoken, go } = textOf(noGo && warned ? { ...view, facts: { ...view.facts, noGo: false } } : view);
  const facts = view.state === 'go' ? view.facts : null;
  // A lost GPS and a no-go area are news. Other trouble comes and goes with each fix, so it is only part of the line.
  const key = `${title}${facts?.trouble === 'old-fix' ? ' old' : ''}${noGo || warned ? ' no-go' : ''}`;
  // The panel gives its words the focus when a guide starts, so the reader has said the first ones already.
  if (voice === START_VOICE) {
    Object.assign(run, { voice: { ...voice, said: key, pending: key, since: t, saidAt: t }, warned: noGo });
    return;
  }
  const { state, say: line } = nextLine(voice, {
    t,
    key,
    full: spoken,
    short: facts ? `${go?.about ? 'About ' : ''}${distanceSpoken(facts.distanceM, facts.units)} to ${facts.name}.` : '',
    distanceM: facts ? facts.distanceM : Infinity,
  });
  if (line) say(line);
  Object.assign(run, { voice: state, warned: warned || (noGo && line === spoken) });
}

/** What is on the screen now. */
export interface GuideShown {
  /** Null opens "Where to?": nobody knows the target of the link. */
  place: GuidePlace | null;
  walk: GuideWalk | null;
  /** Grows with each beat that the hand felt, so the ring swells with it. */
  beats: number;
  places: readonly GuidePlace[];
  /** For the list. Null without a position. */
  self: GuideSelf | null;
  /** When this was true. */
  atMs: number;
}

/** One guide to one place, between two steps. */
interface Run {
  start: GuideStart;
  located: { place: GuidePlace; atMs: number } | null;
  walk: GuideWalk | null;
  voice: VoiceState;
  /** The voice has said that the target is inside a no-go area. */
  warned: boolean;
  beats: number;
  list: { of: GuideWorld; atMs: number; places: GuidePlace[] } | null;
  urgent: string;
  words: string;
  shownAt: number;
}

const startRun = (start: GuideStart): Run => ({
  start, located: null, walk: null, voice: START_VOICE, warned: false, beats: 0, list: null, urgent: '', words: '', shownAt: 0,
});

function refreshList(run: Run, world: GuideWorld, t: number): GuidePlace[] {
  const { list } = run;
  if (list?.of === world && t >= list.atMs && t - list.atMs < LIST_MS) return list.places;
  const key = run.located?.place.key ?? (run.start && 'key' in run.start ? run.start.key : null);
  const places = listPlaces(world, key, t);
  run.list = { of: world, atMs: t, places };
  return places;
}

/** The target at `t`, or null. A new one starts a new walk. */
function findTarget(run: Run, world: GuideWorld, t: number, self: GuideSelf['coord'] | null): { place: GuidePlace; lost: Lost } | null {
  const places = refreshList(run, world, t);
  const before = run.located;
  const found = locate(world, places, run.start, before?.place ?? null, self, t);
  if (!found) {
    run.located = null;
    run.walk = null;
    return null;
  }
  const atMs = found.place === before?.place ? before.atMs : (run.list?.atMs ?? t);
  if (!before || before.place.key !== found.place.key) run.walk = startWalk(found.place);
  run.located = { place: found.place, atMs };
  return { place: placeAt(found.place, atMs, t), lost: found.lost };
}

/** True when this step is worth a render. */
function isNews(run: Run, place: GuidePlace | null, t: number, sheetOpen: boolean): boolean {
  const { walk } = run;
  const urgent = [place?.key, walk?.view.state, walk?.trust, walk?.onCourse, run.beats].join();
  const words = JSON.stringify([
    walk && textOf(walk.view),
    // What the drawings take from React: where the place and the stages stand, and the width of the circle.
    walk && [Math.round(walk.bearingDeg / 2), Math.round(walk.circleM / 2), place?.kind === 'zone' && Math.round(walk.distanceM)],
    sheetOpen && Math.floor(t / SHEET_MS),
  ]);
  // A clock that was set back must not hold the words until it has caught up.
  const early = t >= run.shownAt && t - run.shownAt < SHOW_MS;
  if (urgent === run.urgent && (words === run.words || early)) return false;
  Object.assign(run, { urgent, words, shownAt: t });
  return true;
}

export interface UseGuideInput {
  start: GuideStart;
  /** Changes when a button asks for the same start again. */
  visit?: string;
  /** False while another screen covers the guide. */
  focused: boolean;
  onClose: () => void;
}

export interface Guide extends GuideShown {
  aims: GuideAims;
  lowPower: boolean;
  units: Units;
  /** The colour of each stage and area, by place key. */
  colors: Readonly<Record<string, string | undefined>>;
  crewId: string | null;
  nudge: GuideNudge | null;
  sheetOpen: boolean;
  /** The place before this one, for "Go back to". */
  lastKey: string | null;
  setLineOf: (set: GuideSet) => string | null;
  pick: (key: string) => void;
  closeSheet: () => void;
  act: (action: GuidePanelAction) => void;
  say: (line: string) => void;
  /** The flag stands. */
  onLand: () => void;
}

const NOTHING: GuideShown = { place: null, walk: null, beats: 0, places: [], self: null, atMs: 0 };

function openDirections({ coord }: GuidePlace) {
  Linking.openURL(meetingPointDirectionsUrl({ ...coord, location: '' })).catch(() => {
    useUIStore.getState().showToast("Couldn't open directions. Try again.", { kind: 'error' });
  });
}

function callForHelp() {
  Linking.openURL('tel:911').catch(() => {
    useUIStore.getState().showToast("Couldn't start the call. Dial 911 in your phone app.", { kind: 'error' });
  });
}

export function useGuide({ start: opened, visit, focused, onClose }: UseGuideInput): Guide {
  const [start, setStart] = useState(opened);
  const [lastKey, setLastKey] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [asked, setAsked] = useState(visit);
  if (visit !== asked) {
    setAsked(visit);
    setChanging(false);
    // The walk to the same place goes on.
    if (JSON.stringify(start) !== JSON.stringify(opened)) setStart(opened);
  }
  const [shown, setShown] = useState<GuideShown | null>(null);
  const [units] = useState(() => deviceUnits());
  const enabled = useOnlyGuide(focused);
  const { world, colors } = useWorld();
  const { days, timeZone } = world;
  const { place, walk, atMs } = shown ?? NOTHING;
  const state = walk?.view.state;
  const phase = state === 'here' || state === 'near' ? state : 'far';
  const allowed = useLocationAllowed();
  const sensors = useGuideSensors({ enabled: enabled && (place !== null || allowed), distanceM: walk?.distanceM ?? null, phase });
  const heard = useHeard(sensors.heading);
  const [aims, move] = useAims(sensors.heading);
  const run = useRef<Run | null>(null);
  const closed = useRef(false);
  const close = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    onClose();
  }, [onClose]);
  useCloseOnSwitch(close);
  const sheetOpen = changing || (shown !== null && place === null);
  const clock = useCallback((ms: number) => formatClock(ms, timeZone), [timeZone]);

  const tick = useEffectEvent(() => {
    if (closed.current || AppState.currentState === 'background') return;
    if (run.current?.start !== start) run.current = startRun(start);
    const now = run.current;
    const t = Date.now();
    const { fix, location, facing } = sensors;
    const self = fix && location === 'ok' ? positionAt(fix, t) : null;
    const heading = heard.current;
    const target = findTarget(now, world, t, self);
    if (target && now.walk) {
      now.walk = stepGuide(now.walk, {
        t, ...target, location, fix, self, headingDeg: heading?.deg ?? null, facing, units, dayEndMs: logicalDayEndAt(days, t, timeZone), clock,
      });
      const { cue } = now.walk;
      if (cue === 'beat' || cue === 'face') now.beats += 1;
      move(now.walk);
      // Under the open list nobody walks by the hand, and the voice reads the list.
      if (!sheetOpen) {
        feel(cue, target.place);
        speak(now, now.walk.view, t);
      }
    }
    if (!isNews(now, target?.place ?? null, t, sheetOpen)) return;
    const list = now.list!;
    setShown({
      place: target?.place ?? null,
      walk: now.walk,
      beats: now.beats,
      atMs: t,
      places: list.places.map((p) => placeAt(p, list.atMs, t)),
      self: self && fix && { coord: self, accuracyM: fix.accuracyM, ageMs: Math.max(0, t - fix.t), headingDeg: heading?.deg ?? null, headingErrDeg: heading ? facing.errDeg : null },
    });
  });
  // The first step runs also under another screen, so there is something to come back to.
  useEffect(() => tick(), [start]);
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => tick(), TICK_MS);
    return () => clearInterval(timer);
  }, [enabled]);

  const crewId = useCrewStore((s) => s.activeCrew?.id ?? null);
  const blockedUserIds = useModerationStore((s) => s.blockedUserIds);
  const friendId = place?.kind === 'peer' ? place.key.slice('peer:'.length) : null;
  // The guide to a friend whom you just blocked stays on screen to say that it ended, without "Looking for you".
  const isFriend = friendId !== null && !blockedUserIds.includes(friendId);
  const { send, status, message } = useNudge(crewId, isFriend ? friendId : null, place?.name ?? '');
  useEffect(() => {
    if (status === 'sent') haptic('success');
  }, [status]);

  const { faceIt, retry } = sensors;
  const act = (action: GuidePanelAction) => {
    if (!place || !walk) return;
    switch (action) {
      case 'change':
        return setChanging(true);
      case 'end':
        return close();
      case 'face-it':
        return faceIt(walk.bearingDeg);
      case 'retry':
        return retry();
      case 'settings':
        return void Linking.openSettings();
      case 'turn-on-location':
        // iOS has no way to its location switch, and its app settings are the closest page.
        if (Platform.OS !== 'android') return void Linking.openSettings();
        return void Location.enableNetworkProviderAsync().then(retry, () => Linking.openSettings());
      case 'directions':
        return openDirections(place);
      case 'nudge':
        return void send();
      case 'call-911':
        return callForHelp();
      case 'face':
        // Only with the map face, which this guide does not have yet.
        return undefined;
    }
  };

  return {
    ...(shown ?? NOTHING),
    aims,
    lowPower: sensors.lowPower,
    units,
    colors,
    crewId,
    nudge: isFriend && crewId ? { status, message } : null,
    sheetOpen,
    lastKey,
    setLineOf: (set) => setLine(set, atMs, logicalDayEndAt(days, atMs, timeZone), clock),
    pick: (key) => {
      if (place) setLastKey(place.key);
      setChanging(false);
      setStart({ key });
      const name = shown?.places.find((p) => p.key === key)?.name;
      if (name) say(`Guiding you to ${name}`);
    },
    // Without a target there is nothing under the list to go back to.
    closeSheet: () => (place ? setChanging(false) : close()),
    act,
    say,
    onLand: () => haptic('success'),
  };
}
