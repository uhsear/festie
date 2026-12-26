// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useEffectEvent, useReducer, useRef, useState, type ReactNode } from 'react';
import type { GeoJSONSource, Map as GlMap, PaddingOptions } from 'maplibre-gl';
import { ArrowUpRight, CircleAlert, Clock, Footprints, TriangleAlert } from 'lucide-react';
import { FIND_FRIEND_COPY } from '@festie/shared/constants';
import { GUIDE_BUTTON, GUIDE_MESSAGE, goneMessage } from '@festie/shared/constants/guideCopy';
import { CARD_COPY } from '@festie/shared/constants/mapCopy';
import { useNudge } from '@festie/shared/hooks';
import { useFestivalModeStore } from '@festie/shared/stores/festivalModeStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import type { SosEntry } from '@festie/shared/types';
import { farNoticeDistanceM, formatClock, haversineDistance, locationPromptCopy, type Coord, type GeoState } from '@festie/shared/utils';
import {
  acceptFix, aimAt, arrowTrust, plantsFlag, positionErrorM, START_ARRIVAL, stepArrival, type Arrival, type Trust,
} from '@festie/shared/utils/guide';
import { isMoving, type GuidePlace } from '@festie/shared/utils/guideTargets';
import {
  ageWords, cardinalFor, distanceSpoken, guideWords, hereWords, holdDistance, isPerson, nearWords, nextLine, NO_GO_LINE, setLine, setTiming, spokenLine,
  START_VOICE, timingLine, troubleFor, troubleLine, type GuideFacts, type GuideWords, type Units, type VoiceState,
} from '@festie/shared/utils/guideWords';
import { useVisibleInterval } from '../../../hooks/useVisibleInterval';
import { installPlatform } from '../../../lib/installAnalytics';
import BrandMark from '../../brand/BrandMark';
import Button, { buttonClasses } from '../../ui/Button';
import { cameraDuration } from './mapMotion';
import { deviceUnits } from './useMapGuide';

/** What only the website says: it draws a line where the phone app shows an arrow. The rest comes from the shared copy. */
const WEB_COPY = {
  guidingTo: (name: string) => `Guiding you to ${name}`,
  far: 'The line helps once you are at the festival.',
  inZone: 'Walk out and the line comes back.',
  /** A computer has no setting for a precise location. "Device", because an iPad calls itself a computer. */
  rough: { title: 'Only a rough position', body: 'This device knows only your rough area. A phone does better.' },
  app: 'The Festie app has the arrow',
  directions: `${GUIDE_BUTTON.directions} (opens in a new tab)`,
};

const TICK_MS = 1_000;
/** Only wide fixes for this long: the device gives no better one, so say so. */
const ROUGH_WAIT_MS = 20_000;
/** A browser can stay silent while the device lies still. Ask before the fix counts as old, and sooner at the target. */
const ASK_AFTER_MS = 8_000;
const ASK_TO_ARRIVE_MS = 2_000;

/** "North-east" stands for a slice of 45 degrees, so the word alone is off by this much on average (45 / √12). */
const WORD_ERR_DEG = 13;

export interface GuideFix {
  coord: Coord;
  accuracyM: number | null;
  /** When the position was taken (`GeolocationPosition.timestamp`), not when it was drawn. */
  t: number;
}

export interface GuideLineProps {
  /** From guideTargets(). Keep the last one when the target goes away, and set `lost`. */
  place: GuidePlace;
  /** The clock that guideTargets() got, so the age of a position keeps counting between two calls. */
  atMs: number;
  /**
   * The target went away: `no-position` while the friend, the SOS or the meeting spot is still there without one, else
   * `ended`. After a crew switch or a sign-out call onEnd instead, because then nobody knows whether an SOS is over.
   */
  lost?: 'ended' | 'no-position' | null;
  /** The call of the person to whom the way leads. */
  sos?: SosEntry;
  fix: GuideFix | null;
  geoState: GeoState;
  /** Starts the location, or starts it again. It may show the browser's question, so it runs only on a tap. */
  onLocate: () => void;
  /** logicalDayEndAt(), null outside a festival day. */
  dayEndMs: number | null;
  timeZone?: string;
  /** For "Looking for you". */
  crewId?: string | null;
  /** A loaded map: the straight line is drawn on it, and you and the place stay in view. */
  map?: GlMap | null;
  /** What the header and the dock cover, in px. */
  mapPadding?: Required<PaddingOptions>;
  onChangePlace: () => void;
  /** End and Done. The caller gives the focus back. */
  onEnd: () => void;
}

/** You and the place: both stay in view. */
interface Way {
  from: Coord;
  to: Coord;
  /** False close to the place: no direction is honest there, so nothing is drawn. */
  drawn: boolean;
  sure: boolean;
  sos: boolean;
}

type Stage = 'gone' | 'location' | 'finding' | 'far' | 'here' | 'near' | 'way';

interface View {
  stage: Stage;
  title: string;
  body?: string;
  /** The set of the stage you stand at. */
  set?: string | null;
  words?: GuideWords;
  /** What is wrong with the position. */
  trouble?: string | null;
  /** The distance as the voice says it. */
  spoken?: string;
  /** The first button of a message, when it asks for the location. */
  retry?: string;
  /** Where "Get directions" leads. */
  to?: Coord;
  way: Way | null;
}

interface Walk {
  now: number;
  fix: { coord: Coord; accuracyM: number; t: number } | null;
  /** The time that `fix` came with. One position must not count as two. */
  seenT: number | null;
  /** Since when there are only fixes that are too wide to use. */
  roughSince: number | null;
  target: Coord;
  arrival: Arrival;
  trust: Trust;
  shownM: number | null;
  cardinal: string | null;
  voice: VoiceState;
  said: string;
  view: View;
}

type Facts = Pick<GuideLineProps, 'place' | 'atMs' | 'lost' | 'fix' | 'geoState' | 'dayEndMs' | 'timeZone'> & { units: Units };

const isComputer = (): boolean => installPlatform(navigator.userAgent) === 'desktop';

function goneView({ place, lost }: Facts): View {
  const { title, body } =
    lost === 'no-position' && place.kind === 'meeting-point'
      ? GUIDE_MESSAGE.noSpot(place.name)
      : goneMessage(place.kind, place.name, lost === 'no-position');
  return { stage: 'gone', title, body, way: null };
}

/** Every state without a position that can be used. Null when there is one. */
function noFixView(w: Pick<Walk, 'now' | 'fix' | 'roughSince'>, { place, geoState }: Facts): View | null {
  // A browser has no button for its settings, so the line itself says where to turn the location on.
  if (geoState === 'denied') {
    const { title } = GUIDE_MESSAGE.noPermission(place.kind, place.name);
    return { stage: 'location', title, body: locationPromptCopy('denied'), retry: GUIDE_BUTTON.tryAgain, way: null };
  }
  if (w.fix) return null;
  if (geoState === 'idle') {
    const { title, button } = GUIDE_MESSAGE.locationOff(place.kind, place.name);
    return { stage: 'location', title, body: locationPromptCopy('idle', place.name), retry: button, way: null };
  }
  const onlyRough = w.roughSince !== null && w.now - w.roughSince >= ROUGH_WAIT_MS;
  if (onlyRough || geoState === 'unavailable') {
    const rough = isComputer() ? WEB_COPY.rough : GUIDE_MESSAGE.preciseOff();
    const { title, body } = w.roughSince === null ? GUIDE_MESSAGE.noFix() : rough;
    return { stage: 'location', title, body, retry: GUIDE_BUTTON.tryAgain, way: null };
  }
  const { title, body } = GUIDE_MESSAGE.finding(place.kind, place.name);
  return { stage: 'finding', title, body, way: null };
}

/** Farther than a walk to the festival. A wide fix is good enough to know that, when it is not wider than the way. */
function farView({ place, fix: raw, units }: Facts, fix: Walk['fix'], shown: boolean): View | null {
  const own = fix ?? raw;
  if (!own) return null;
  const to = aimAt(place, own.coord).coord;
  const farM = farNoticeDistanceM(own.coord, { center: to, bounds: null }, own.accuracyM, shown);
  if (farM === null) return null;
  return { stage: 'far', title: GUIDE_MESSAGE.far(farM, units).title, body: WEB_COPY.far, to, way: null };
}

function hereView({ place, dayEndMs, timeZone }: Facts, facts: GuideFacts, now: number, way: Way): View {
  const { title, body } = hereWords(facts);
  const set = place.set ? setLine(place.set, now, dayEndMs, (ms) => formatClock(ms, timeZone)) : null;
  return { stage: 'here', title, body: place.kind === 'zone' ? WEB_COPY.inZone : body, set, way };
}

/** The circle already says how wide the GPS is. That the GPS is lost is another thing: the circle is round your last spot. */
function nearView(facts: GuideFacts, way: Way): View {
  const trouble = facts.trouble === 'old-fix' ? troubleLine(facts.trouble, facts) : null;
  return { stage: 'near', ...nearWords(facts), trouble, way };
}

/**
 * The way itself. The map has north at the top, so the compass word needs no compass and no word here is about one: only
 * the GPS and the other person's position can make the way rough.
 */
function wayView({ units }: Facts, facts: GuideFacts, way: Way): View {
  const words = { ...guideWords(facts), about: !way.sure };
  return {
    stage: 'way',
    title: words.word,
    words,
    trouble: words.trouble,
    spoken: distanceSpoken(facts.distanceM, units),
    way: { ...way, drawn: true },
  };
}

/** The place, with its ages at `now`. Who moves can have walked on since. Another SOS keeps the spot of the call. */
function placeAt({ place, atMs }: Facts, now: number): GuidePlace {
  const since = Math.max(0, now - atMs);
  return {
    ...place,
    ...(place.ageMs === undefined ? {} : { ageMs: place.ageMs + since }),
    ...(isMoving(place) && place.driftMs !== undefined ? { driftMs: place.driftMs + since } : {}),
  };
}

/** Says a new state once it held, and the distance at a few points on the way. */
function speak(w: Omit<Walk, 'view'>, view: View, facts: GuideFacts | null): Pick<Walk, 'voice' | 'said'> {
  const { words, title, body, spoken } = view;
  const full = words && facts ? spokenLine(facts, words) : `${[title, body, view.set, view.trouble].filter(Boolean).join('. ')}.`.replace(/\.{2,}/g, '.');
  const { state, say } = nextLine(w.voice, {
    t: w.now,
    // A lost GPS is news. Other trouble comes and goes with each fix, so it is only part of the line.
    key: `${title}${facts?.trouble === 'old-fix' ? ' old' : ''}`,
    full,
    short: words && facts ? `${words.about ? 'About ' : ''}${spoken} to ${facts.name}.` : '',
    distanceM: words && facts ? facts.distanceM : Infinity,
  });
  return { voice: state, said: say ?? w.said };
}

const START = { fix: null, seenT: null, roughSince: null, arrival: START_ARRIVAL, trust: 'none' as Trust, shownM: null, cardinal: null, voice: START_VOICE, said: '' };

/** One step for each new position and each second. The words, the line on the map and the voice all come from here. */
function step(prev: Omit<Walk, 'view' | 'now'> & { view?: View }, now: number, f: Facts): Walk {
  const place = placeAt(f, now);
  // A last fix from the future: the clock was set back. It counts as taken now, and any other fix is newer.
  const setBack = prev.fix !== null && prev.fix.t > now;
  const last = setBack ? { ...prev.fix!, t: now } : prev.fix;
  const raw = f.fix && f.fix.t !== prev.seenT && (setBack || f.fix.t > (last?.t ?? -Infinity)) ? f.fix : null;
  const fresh = raw && raw.accuracyM !== null && acceptFix(prev.fix, raw) ? { ...raw, accuracyM: raw.accuracyM } : null;
  const fix = fresh ?? last;
  const roughSince = fix || !f.fix ? null : Math.min(prev.roughSince ?? now, now);
  const base = { ...prev, now, fix, seenT: fresh?.t ?? prev.seenT, roughSince };
  const wasFar = prev.view?.stage === 'far';

  const done = (view: View, walk: Omit<Walk, 'view'> = base, facts: GuideFacts | null = null): Walk => ({
    ...walk, ...speak(walk, view, facts), view,
  });
  if (f.lost) return done(goneView(f));
  const none = noFixView(base, f);
  if (none || !fix) return done((f.geoState !== 'denied' && farView(f, fix, wasFar)) || (none as View));

  const aim = aimAt(place, fix.coord);
  const fixAgeMs = Math.max(0, now - fix.t);
  const errorM = positionErrorM(fix.accuracyM, fixAgeMs, place.accuracyM);
  const targetErrorM = positionErrorM(fix.accuracyM, fixAgeMs, place.accuracyM, place.driftMs);
  // `target` is the spot of the last step that got this far, so a jump while there was no position still counts.
  const shiftM = haversineDistance(prev.target, place.coord);
  // An SOS or a place at a new spot is a new walk. Who shares moves all the time.
  const from = !isMoving(place) && shiftM > errorM ? START_ARRIVAL : prev.arrival;
  const next = stepArrival(from, place.kind, aim, errorM, now);
  // Only a new position, of you or of the place, makes an arrival. Time alone can end one, because a browser stays silent
  // while you stand still: the friend has walked on, or your own position got too old.
  const ended = from.phase !== 'far' && next.phase === 'far';
  const arrival = fresh || shiftM > 0 || ended ? next : from;
  const { trust, cause } = arrowTrust(prev.trust, WORD_ERR_DEG, aim.distanceM, targetErrorM, fixAgeMs, place.driftMs, place.accuracyM);
  const shownM = holdDistance(prev.shownM ?? Infinity, aim.distanceM);
  const cardinal = cardinalFor(prev.cardinal, aim.bearingDeg);
  const walk = { ...base, target: place.coord, arrival, trust, shownM, cardinal };

  const timing = place.set ? setTiming(aim.distanceM, now, place.set, f.dayEndMs) : null;
  const facts: GuideFacts = {
    kind: place.kind, name: place.name, units: f.units, trust: 'none', turn: 'ahead', cardinal, distanceM: shownM, errorM, fixAgeMs,
    trouble: troubleFor({
      trust, cause, fixAgeMs, usable: true, source: 'compass', hasCompass: true, level: 3,
      selfErrorM: errorM, targetErrorM, targetAccuracyM: place.accuracyM,
    }),
    targetAgeMs: place.ageMs, targetDriftMs: place.driftMs, targetLive: place.live, targetAccuracyM: place.accuracyM, noGo: place.noGo,
    timing: timing && place.set ? timingLine(place.set, timing, (ms) => formatClock(ms, f.timeZone)) : null,
    timingWarn: timing?.state === 'tight' || timing?.state === 'late',
  };
  const far = farView(f, fix, wasFar);
  if (far) return done(far, walk);
  const way = { from: fix.coord, to: aim.coord, drawn: false, sure: trust === 'sure', sos: place.kind === 'sos' };
  if (arrival.phase === 'here') return done(hereView(f, facts, now, way), walk);
  if (arrival.phase === 'near') return done(nearView(facts, way), walk, facts);
  return done(wayView(f, facts, way), walk, facts);
}

/** The newest position: the one from the map, or one that the guide asked for while the browser was silent. */
function useNewestFix(fix: GuideFix | null): [GuideFix | null, () => void] {
  /** `over`: the time of a fix from the future, which came before the clock was set back. This one is newer. */
  const [asked, setAsked] = useState<(GuideFix & { over: number | null }) | null>(null);
  const lowPower = useFestivalModeStore((s) => s.lowPowerMode);
  const ask = () =>
    navigator.geolocation?.getCurrentPosition(
      // Its own time, not now: a browser can answer with an old position, and that must not hide a lost GPS.
      ({ coords: { latitude, longitude, accuracy }, timestamp }) =>
        setAsked({ coord: { latitude, longitude }, accuracyM: accuracy, t: timestamp, over: fix && fix.t > Date.now() ? fix.t : null }),
      () => {}, // no answer (Chromium gives none while its own watch is silent): the fix gets old, and the words say so
      { enableHighAccuracy: !lowPower, maximumAge: 0, timeout: ASK_AFTER_MS },
    );
  return [asked && (asked.t > (fix?.t ?? 0) || asked.over === fix?.t) ? asked : fix, ask];
}

const WAY_SOURCE = 'festie-guide-way';
const WAY_BED = 'festie-guide-bed';
const WAY_LINE = 'festie-guide-line';
/** The map's own last layer, which keeps street names away from its marks. */
const ROOM_LAYER = 'festie-room';
/** Room round you and the place, on top of what the page covers. */
const VIEW_MARGIN = 48;

const NOTHING_COVERED: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };

const lngLat = ({ longitude, latitude }: Coord): [number, number] => [longitude, latitude];

function drawWay(map: GlMap, way: Way | null, palette: typeof colors | typeof colorsDaylight): void {
  const data = {
    type: 'FeatureCollection' as const,
    features: way?.drawn
      ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: [lngLat(way.from), lngLat(way.to)] } }]
      : [],
  };
  const source = map.getSource(WAY_SOURCE) as GeoJSONSource | undefined;
  if (source) source.setData(data);
  else {
    map.addSource(WAY_SOURCE, { type: 'geojson', data });
    const before = map.getLayer(ROOM_LAYER) ? ROOM_LAYER : undefined;
    const layout = { 'line-cap': 'round' as const };
    map.addLayer({ id: WAY_BED, type: 'line', source: WAY_SOURCE, layout, paint: { 'line-width': 10 } }, before);
    map.addLayer({ id: WAY_LINE, type: 'line', source: WAY_SOURCE, layout, paint: { 'line-width': 5 } }, before);
  }
  map.setPaintProperty(WAY_BED, 'line-color', palette.bg.primary);
  map.setPaintProperty(WAY_LINE, 'line-color', way?.sos ? palette.accent.coral : palette.accent.aqua);
  // Dots when the direction is only roughly right, so the line never looks surer than the words.
  map.setPaintProperty(WAY_LINE, 'line-dasharray', way && !way.sure ? [0, 2] : undefined);
}

/** True when both ends are in the free part of the map and the line is long enough to read. */
function isFramed(map: GlMap, way: Way, free: Required<PaddingOptions>): boolean {
  const { clientWidth, clientHeight } = map.getContainer();
  const right = clientWidth - free.right;
  const bottom = clientHeight - free.bottom;
  const [a, b] = [map.project(lngLat(way.from)), map.project(lngLat(way.to))];
  const inside = [a, b].every((p) => p.x >= free.left && p.x <= right && p.y >= free.top && p.y <= bottom);
  const part = Math.max(Math.abs(a.x - b.x) / (right - free.left), Math.abs(a.y - b.y) / (bottom - free.top));
  return inside && (part > 0.3 || map.getZoom() >= 16);
}

/** Draws the line and keeps both ends in view, until the person moves the map: then the view is theirs. */
function useWayOnMap(map: GlMap | null, way: Way | null, { top, right, bottom, left }: Required<PaddingOptions>): void {
  const theme = useUIStore((s) => s.theme);
  const palette = theme === 'daylight' ? colorsDaylight : colors;
  // A new way object comes every second. Only another line is news.
  const wayKey = way && JSON.stringify(way);
  const handsRef = useRef(false);
  const framedRef = useRef(false);
  /** A map that its owner removed, as a theme change does while this guide still has it. MapLibre allows no call on it. */
  const removedRef = useRef<GlMap | null>(null);
  const draw = useEffectEvent(() => {
    // No style: a new one is loading, or the browser took the graphics memory. Then 'style.load' draws.
    if (map && removedRef.current !== map && map.getStyle()) drawWay(map, way, palette);
  });

  useEffect(() => {
    if (!map) return;
    // Nobody has moved a new map yet.
    handsRef.current = false;
    framedRef.current = false;
    const onRemove = () => {
      removedRef.current = map;
    };
    const onStyle = () => draw();
    // Only a move by the person has an original event. A wheel zoom has none, so the wheel is heard directly.
    const onHands = (e: { type: string; originalEvent?: unknown }) => {
      if (e.originalEvent) handsRef.current = true;
    };
    map.on('remove', onRemove);
    map.on('style.load', onStyle);
    map.on('movestart', onHands);
    map.on('wheel', onHands);
    return () => {
      map.off('remove', onRemove);
      map.off('style.load', onStyle);
      map.off('movestart', onHands);
      map.off('wheel', onHands);
      if (removedRef.current === map) return;
      for (const id of [WAY_LINE, WAY_BED]) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(WAY_SOURCE)) map.removeSource(WAY_SOURCE);
    };
  }, [map]);

  useEffect(() => {
    draw();
  }, [map, wayKey, palette]);

  useEffect(() => {
    if (!map || removedRef.current === map || !wayKey || handsRef.current) return;
    const line = JSON.parse(wayKey) as Way;
    const covered = { top, right, bottom, left };
    const { clientWidth, clientHeight } = map.getContainer();
    const [freeWidth, freeHeight] = [clientWidth - left - right, clientHeight - top - bottom];
    // MapLibre throws when the padding fills the map, as while the dock covers all of it.
    if (freeWidth <= 0 || freeHeight <= 0) return;
    // While the camera is still on its way, for the card or for the old size of the dock, what is in view now says nothing.
    if (framedRef.current && !map.isMoving() && isFramed(map, line, covered)) return;
    framedRef.current = true;
    const margin = Math.min(VIEW_MARGIN, freeWidth / 4, freeHeight / 4);
    const { from, to } = line;
    map.fitBounds(
      [
        [Math.min(from.longitude, to.longitude), Math.min(from.latitude, to.latitude)],
        [Math.max(from.longitude, to.longitude), Math.max(from.latitude, to.latitude)],
      ],
      {
        padding: { top: top + margin, right: right + margin, bottom: bottom + margin, left: left + margin },
        maxZoom: 17,
        duration: cameraDuration(),
      },
    );
  }, [map, wayKey, top, right, bottom, left]);
}

/** The flag stands still on its ground, with the foot of its pole in the middle. In px, as the mark is. */
function PlantedFlag() {
  return (
    <span className="relative block h-[56px] w-[64px] shrink-0 transition-opacity duration-(--duration-med) starting:opacity-0" data-testid="planted-flag">
      <svg viewBox="0 0 64 56" className="absolute inset-0 text-accent-aqua" aria-hidden="true">
        <ellipse cx="20" cy="47" rx="19" ry="7" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      <BrandMark size={48} className="absolute left-[10px] top-[2px]" />
    </span>
  );
}

/** One push to a friend. It never shares where you are, and the line under the button says so. */
function NudgeRow({ crewId, place, children }: { crewId: string; place: GuidePlace; children: ReactNode }) {
  const { send, status, message } = useNudge(crewId, place.key.slice('peer:'.length), place.name);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button size="lg" isLoading={status === 'sending'} disabled={status === 'sent'} onClick={() => void send()} aria-label={FIND_FRIEND_COPY.nudgeA11y(place.name)}>
          {GUIDE_BUTTON.lookingForYou}
        </Button>
        {children}
      </div>
      {/* One line that is always there, so a screen reader hears the answer. */}
      <p role="status" className="break-words text-sm text-text-secondary">
        {message ?? FIND_FRIEND_COPY.nudgeHint(place.name)}
      </p>
    </>
  );
}

function Line({ icon: Icon, warn = false, children }: { icon: typeof Clock; warn?: boolean; children: ReactNode }) {
  const Sign = warn ? TriangleAlert : Icon;
  return (
    <p className="flex items-start gap-1.5 text-sm text-text-secondary">
      <Sign className={`mt-[0.125em] size-[1em] shrink-0 ${warn ? 'text-accent-amber' : ''}`} aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** Half of the number, up to the same largest text. */
const UNIT_SIZE = 'text-[min(1rem,20.8px)]';

function WayWords({ words, spoken, place, timed }: { words: GuideWords; spoken?: string; place: GuidePlace; timed: boolean }) {
  return (
    <>
      <p className="type-display-lg text-[min(2rem,41.6px)] tabular-nums text-text-primary">
        <span className="sr-only">{`${words.about ? 'About ' : ''}${spoken}`}</span>
        <span aria-hidden="true">
          {words.about && <span className={UNIT_SIZE}>about </span>}
          {words.value}
          <span className={UNIT_SIZE}>{` ${words.unit}`}</span>
        </span>
      </p>
      <p className="flex items-start gap-1.5 text-base font-semibold text-text-primary">
        {place.kind === 'sos' && <CircleAlert className="mt-[0.2em] size-[1em] shrink-0 text-accent-coral" aria-hidden="true" />}
        <bdi className="line-clamp-2 min-w-0 break-words" title={place.name}>{place.name}</bdi>
      </p>
      {words.info && <Line icon={timed ? Clock : Footprints} warn={words.info.warn}>{words.info.text}</Line>}
    </>
  );
}

interface ActionsProps extends Pick<GuideLineProps, 'place' | 'crewId' | 'onChangePlace' | 'onEnd'> {
  view: View;
  onRetry: () => void;
}

/** The last row: main, second, quiet. */
function Actions({ view, place, crewId, onRetry, onChangePlace, onEnd }: ActionsProps) {
  const { stage, retry, to } = view;
  const here = stage === 'here';
  const person = isPerson(place.kind);
  const nudge = place.kind === 'peer' && (here || stage === 'gone') ? crewId : null;
  const end = (
    <Button key="end" size="lg" variant={here && !person ? 'primary' : 'ghost'} onClick={onEnd}>
      {here ? GUIDE_BUTTON.done : GUIDE_BUTTON.end}
    </Button>
  );
  const change = (
    // Another key in each stage: a button that moves loses the focus without a trace.
    <Button key={`change-${stage}`} size="lg" variant={stage === 'gone' && !nudge ? 'primary' : 'secondary'} onClick={onChangePlace}>
      {GUIDE_BUTTON.change}
    </Button>
  );
  if (nudge) return <NudgeRow crewId={nudge} place={place}>{here ? end : [change, end]}</NudgeRow>;
  return (
    <div className="flex flex-wrap gap-2">
      {retry && <Button key="retry" size="lg" onClick={onRetry}>{retry}</Button>}
      {to && (
        <a
          key="directions"
          href={`https://maps.google.com/?q=${to.latitude.toFixed(6)},${to.longitude.toFixed(6)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={WEB_COPY.directions}
          // The sides do not grow with the text: at 200% on 320 px the word and its sign need that room.
          className={buttonClasses({ size: 'lg', className: 'px-[min(1.125rem,18px)]' })}
        >
          {GUIDE_BUTTON.directions}
          <ArrowUpRight className="size-5" aria-hidden="true" />
        </a>
      )}
      {here && place.kind === 'sos' && (
        <a key="call" href="tel:911" className={buttonClasses({ size: 'lg', variant: 'danger' })}>{GUIDE_BUTTON.call911}</a>
      )}
      {here && !person ? [end, change] : [!here && !retry && !to && change, end]}
    </div>
  );
}

function Guiding({ onLocate, onChangePlace, onEnd, map = null, mapPadding = NOTHING_COVERED, crewId, sos, ...given }: GuideLineProps) {
  const { place, atMs, lost, geoState, dayEndMs, timeZone } = given;
  const [units] = useState(deviceUnits);
  const [fix, ask] = useNewestFix(given.fix);
  const facts: Facts = { place, atMs, lost, fix, geoState, dayEndMs, timeZone, units };
  const [walk, tick] = useReducer(
    (w: Walk, now: number) => step(w, now, facts),
    null,
    () => step({ ...START, target: place.coord }, Date.now(), facts),
  );
  const { view, arrival } = walk;

  useEffect(() => tick(Date.now()), [place, atMs, lost, geoState, fix, dayEndMs, timeZone]);
  const askedAtRef = useRef(0);
  useVisibleInterval(() => {
    const now = Date.now();
    tick(now);
    const wait = arrival.insideSince !== null && arrival.phase !== 'here' ? ASK_TO_ARRIVE_MS : ASK_AFTER_MS;
    // Only after a first position: the browser's question belongs to a tap.
    // The walk has the age that is right also after the clock was set back.
    askedAtRef.current = Math.min(askedAtRef.current, now);
    if (!fix || lost || geoState !== 'on' || now - Math.max(walk.fix?.t ?? fix.t, askedAtRef.current) < wait) return;
    askedAtRef.current = now;
    ask();
  }, TICK_MS);
  useWayOnMap(map, view.way, mapPadding);

  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusedRef = useRef<Element | null>(null);
  const focusTitle = () => titleRef.current?.focus({ preventScroll: true });
  useEffect(focusTitle, []);
  // A new state can take the button away that had the focus. Then the focus goes to the words, not to the page.
  useEffect(() => {
    if (focusedRef.current && !focusedRef.current.isConnected && document.activeElement === document.body) focusTitle();
  }, [view.stage]);

  const sosAgeMs = sos ? walk.now - Date.parse(sos.raisedAt) : 0;
  const flag = view.stage === 'here' && plantsFlag(place.kind);
  return (
    <section
      aria-label={WEB_COPY.guidingTo(place.name)}
      className="flex flex-col gap-3 p-2"
      onFocus={(e) => {
        focusedRef.current = e.target;
      }}
    >
      <div className="flex items-center gap-3">
        {view.stage === 'way' && (
          <span className={`w-1 shrink-0 self-stretch rounded-full ${place.kind === 'sos' ? 'bg-accent-coral' : 'bg-current text-accent-aqua'}`} aria-hidden="true" />
        )}
        {flag && <PlantedFlag />}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 ref={titleRef} tabIndex={-1} data-focus-sink className="type-display-sm text-wrap break-words text-[min(1.25rem,28px)] text-text-primary">
            {view.title}
          </h2>
          {view.body && <p className="break-words text-sm text-text-secondary">{view.body}</p>}
          {view.set && <Line icon={Clock}>{view.set}</Line>}
          {view.words && <WayWords words={view.words} spoken={view.spoken} place={place} timed={isPerson(place.kind) || !!place.set} />}
          {sos && (
            <p className="break-words text-sm text-text-primary">
              <span className="font-semibold">{CARD_COPY.sentSos(sosAgeMs >= 60_000 ? ageWords(sosAgeMs) : null)}</span>
              {sos.message && <span className="block">{sos.message}</span>}
            </p>
          )}
          {view.trouble && <Line icon={TriangleAlert} warn>{view.trouble}</Line>}
          {view.way && place.noGo && <Line icon={TriangleAlert} warn>{NO_GO_LINE}</Line>}
        </div>
      </div>
      <Actions
        view={view}
        place={place}
        crewId={crewId}
        onRetry={() => {
          onLocate();
          focusTitle();
        }}
        onChangePlace={onChangePlace}
        onEnd={onEnd}
      />
      {view.stage === 'way' && !isComputer() && (
        <p className="text-xs text-text-secondary">{WEB_COPY.app}</p>
      )}
      {/* The distance changes with every step, so it is no live region. This line says what is news. */}
      <p role="status" className="sr-only">{walk.said}</p>
    </section>
  );
}

/**
 * Guide me on the web: which way, how far and how long, and the straight line on the map. It draws no ground of its own,
 * because it stands in the dock. Another place is another guide, so it can arrive again.
 */
export default function GuideLine(props: GuideLineProps) {
  return <Guiding key={props.place.key} {...props} />;
}
