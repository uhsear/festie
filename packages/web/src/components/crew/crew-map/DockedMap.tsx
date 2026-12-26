// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { LocateFixed, MapPin } from 'lucide-react';
import { MAP_NOTE } from '@festie/shared/constants/mapCopy';
import { useFestivalEnded } from '@festie/shared/hooks';
import { freePadding } from '@festie/shared/map/mapCamera';
import type { CrewMeetingPoint, PeerLocation, SosEntry } from '@festie/shared/types';
import { extractStagePins, farNoticeDistanceM, MAP_COPY, type Coord } from '@festie/shared/utils';
import { nearStageName } from '@festie/shared/utils/findFriends';
import { guideKey } from '@festie/shared/utils/guideTargets';
import { goneTitle, viewForPick, type MapView } from '@festie/shared/utils/mapDock';
import type { Box } from '@festie/shared/utils/mapLayout';
import { locateFits, mapHome } from '@festie/shared/utils/mapOwner';
import { useHaptics } from '../../../hooks/useHaptics';
import { useVisibleInterval } from '../../../hooks/useVisibleInterval';
import { useToast } from '../../../lib/toastContext';
import Button from '../../ui/Button';
import EmptyState from '../../ui/EmptyState';
import IconButton from '../../ui/IconButton';
import type { FestivalMapProps } from './FestivalMap';
import { Floating, MapState, ZoomButtons } from './MapControls';
import { useDockActions } from './useDockActions';
import { useGeolocationWatch } from './useGeolocationWatch';
import { useMapGuide } from './useMapGuide';
import { useMapModel } from './useMapModel';
import { useMapPage } from './useMapPage';

const REST: MapView = { kind: 'rest' };
const NO_PEERS: PeerLocation[] = [];
const NO_SOS: SosEntry[] = [];
const NO_POINTS: CrewMeetingPoint[] = [];
/** The open card of one thing, and how guideTargets() names it. */
const KEY_OF = { stage: 'stage', place: 'amenity', friend: 'peer', meet: 'mp' } as const;
/** The panel stands 12 from the edge, and the buttons over the map 12 above the dock. */
const GAP = 12;
const CREDIT_PX = 26;
/** The round button at the right edge, and a note of two lines, at the normal text size. */
const LOCATE_PX = 48;
const NOTE_PX = 48;
/** Narrower than this, a note is a column of single words. */
const NOTE_MIN_PX = 96;
/** A note, "Where am I?" as words, and the space beside both. */
const NOTE_AND_WORDS_PX = 360;
/** Both zoom buttons and the space between them. */
const ZOOM_PX = 104;
/** After "Where am I?" the position may use the precise, hungry way for this long. */
const PRECISE_MS = 30_000;
/** A browser can stay silent while the device lies still, and after five minutes a fix counts as none. */
const OLD_FIX_MS = 120_000;
const LOCATE_ZOOM = 17.2;
/** As on the phone. */
const SOS_ZOOM = 16;

interface Layout {
  width: number;
  height: number;
  /** What the header covers. */
  head: Box[];
}

/** The size of the map and of the header over it, in px. */
function useLayout() {
  const boxRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>({ width: 0, height: 0, head: [] });
  useLayoutEffect(() => {
    const [box, head] = [boxRef.current!, headRef.current!];
    const read = () => {
      const from = box.getBoundingClientRect();
      const parts = [...head.children].map((el) => el.getBoundingClientRect());
      const next = {
        width: box.clientWidth,
        height: box.clientHeight,
        head: parts.map((p) => ({ l: p.left - from.left, t: p.top - from.top, r: p.right - from.left, b: p.bottom - from.top })),
      };
      setLayout((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    read();
    const observer = new ResizeObserver(read);
    for (const el of [box, head]) observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { boxRef, headRef, layout };
}

/** Starts the position by itself only when the person allowed it before. A map never asks when it opens. */
function useAllowedLocation(start: () => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !navigator.permissions?.query) return;
    let live = true;
    navigator.permissions.query({ name: 'geolocation' }).then(
      ({ state }) => {
        if (live && state === 'granted') start();
      },
      (err: unknown) => console.warn('Location permission query failed', err),
    );
    return () => {
      live = false;
    };
  }, [enabled, start]);
}

/** The map page: the shared map, its dock, and the one place that holds what is open. */
export default function DockedMap({
  renderDock,
  header,
  crewId,
  festival = null,
  meetingPoints = NO_POINTS,
  peers = NO_PEERS,
  activeSosList = NO_SOS,
  focusSosUserId,
  focusPinId,
  onFocusHandled,
  onSetMeetingPoint,
}: FestivalMapProps & Required<Pick<FestivalMapProps, 'renderDock'>>) {
  const [view, setView] = useState<MapView>(REST);
  const [guideTo, setGuideTo] = useState<string | null>(null);
  /** How often the person asked for their position in this visit. */
  const [asks, setAsks] = useState(0);
  const [precise, setPrecise] = useState(false);
  const [dockTop, setDockTop] = useState(0);
  const { tap } = useHaptics();
  const { toast } = useToast();
  const { boxRef, headRef, layout } = useLayout();

  const over = useFestivalEnded();
  const wantsCard = view.kind !== 'rest' && view.kind !== 'list';
  const geo = useGeolocationWatch(wantsCard || precise || guideTo !== null);
  useAllowedLocation(geo.enableLocation, !over);
  useVisibleInterval(() => {
    if (geo.fixAtMs !== null && Date.now() - geo.fixAtMs > OLD_FIX_MS) geo.retryLocation();
  }, OLD_FIX_MS / 4, geo.geoState === 'on');

  const { model, input, saveMap } = useMapModel({ festival, crewId, meetingPoints, peers, sosList: activeSosList, view, geo, asked: asks > 0 });
  const { marks, shape } = model;
  const open = model.view.kind !== 'rest' && model.view.kind !== 'list';
  const panel = shape.panelWidth !== null;
  const listOver = model.view.kind === 'list' && !panel;
  const guide = useMapGuide(guideTo, input);
  const guideName = useRef('');

  // The place went away just before the tap on "Guide me". Without this the map would stay in a guide that nobody sees.
  useEffect(() => {
    if (!guideTo || guide) return;
    toast(goneTitle(input, guideTo, guideName.current), 'info', 5000);
    setGuideTo(null);
  }, [guideTo, guide, input, toast]);

  // Another crew: nobody knows whether an SOS of the old one is over, so its card and its way close without a word.
  const [shownCrew, setShownCrew] = useState(crewId);
  if (crewId !== shownCrew) {
    setShownCrew(crewId);
    if (shownCrew) {
      setGuideTo(null);
      setView(REST);
    }
  }

  // What was open is gone: a place was removed, an SOS ended. Say so, except when the guide in its place says it.
  const openKey = view.kind in KEY_OF ? `${KEY_OF[view.kind as keyof typeof KEY_OF]}:${(view as { id: string }).id}` : null;
  const openCall = view.kind === 'friend' && activeSosList.some((s) => s.userId === view.id);
  const openLive = view.kind === 'friend' && peers.some((p) => p.userId === view.id);
  const cardTitle = model.card?.title;
  const was = useRef<{ key: string; name: string; call: boolean } | null>(null);
  const sayGone = useEffectEvent((title: string) => {
    if (!guideTo) toast(title, 'info', 5000);
  });
  const goneWords = useEffectEvent((key: string, name: string) => goneTitle(input, key, name));
  useEffect(() => {
    const before = was.current?.key === openKey ? was.current : null;
    const gone = view.kind !== 'rest' && model.view.kind === 'rest';
    was.current = openKey && cardTitle && !gone ? { key: openKey, name: before?.name ?? cardTitle, call: openCall } : null;
    if (before?.call && !openCall) sayGone(goneWords(openKey!.replace('peer:', 'sos:'), before.name));
    else if (before && gone) sayGone(goneWords(before.key, before.name));
    // Without the call the card would go on about a friend who perhaps never shared. Who shares is a friend again.
    if (gone || (before?.call && !openCall && !openLive)) setView(REST);
  }, [view, model.view, openKey, openCall, openLive, cardTitle]);

  const placeAt = (at: Coord) => {
    const name = nearStageName(at, extractStagePins(festival)) ?? 'this spot';
    onSetMeetingPoint?.({ id: 'spot', kind: 'amenity', name, kindLabel: 'Place', coord: at });
  };
  /** "Use my spot" waits here for the first position. */
  const [spotWaits, setSpotWaits] = useState(false);
  // The person went on to something else, so a late position must not open the form.
  if (spotWaits && model.view.kind !== 'placing') setSpotWaits(false);
  const placeAtSelf = useEffectEvent(placeAt);
  const { self } = marks;
  useEffect(() => {
    if (!spotWaits || !self) return;
    setSpotWaits(false);
    placeAtSelf({ latitude: self.latitude, longitude: self.longitude });
  }, [spotWaits, self]);

  // ---------- what lies over the map
  const locateRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const { width, height, head } = layout;
  const headBottom = Math.max(0, ...head.map((b) => b.b));
  const dockRight = GAP + (shape.panelWidth ?? 0);
  const low = panel ? GAP : dockTop + GAP;
  const creditAt = panel ? { x: dockRight + 16, y: GAP } : { x: 14, y: dockTop + 14 };
  const noteLeft = creditAt.x + CREDIT_PX + GAP;
  /** Up to the round button and its margin, which both grow with the text. */
  const { textScale } = input.screen;
  const besideButton = width - noteLeft - (16 + LOCATE_PX) * textScale - GAP;
  // Beside the panel of a small screen, or with large text on a small phone, a note stands over the button.
  const overButton = width > 0 && besideButton < NOTE_MIN_PX * textScale;
  const noteLow = overButton ? low + LOCATE_PX * textScale + GAP : low;
  const bars: Box[] = [
    ...head,
    panel ? { l: GAP, t: height - dockTop, r: dockRight, b: height - GAP } : { l: 0, t: height - dockTop, r: width, b: height },
  ];
  const covers = (): Box[] => {
    const all = [...bars, { l: creditAt.x, t: height - creditAt.y - CREDIT_PX, r: creditAt.x + CREDIT_PX, b: height - creditAt.y }];
    // The place that they are going to: `bottom` eases with the dock.
    for (const [el, from] of [[locateRef.current, low], [noteRef.current, noteLow]] as const) {
      if (el) all.push({ l: el.offsetLeft, t: height - from - el.offsetHeight, r: el.offsetLeft + el.offsetWidth, b: height - from });
    }
    return all;
  };

  const home = mapHome(model);
  const { rootRef, page, status, streets, away, goHome, retry } = useMapPage({
    festivalId: `${input.festival.id}${home ? '' : ':nowhere'}`,
    mapConfig: festival?.mapConfig,
    marks,
    home: home ?? model.home,
    follows: model.view.kind === 'rest' && !guideTo && home === model.home,
    exact: false,
    covers,
    onTap: (at) => {
      if (model.view.kind !== 'placing') return false;
      placeAt(at);
      return true;
    },
    onPick: (ids, kind) => {
      const next = viewForPick(ids, kind);
      // While you are guided, only an SOS takes a tap. It is more urgent than any place, unless it is the place itself.
      if (!next || (guideTo && (kind !== 'sos' || ids.join() === guideTo))) return;
      setGuideTo(null);
      if (kind === 'face' || kind === 'sos') tap();
      setView(next);
    },
    onEmpty: () => {
      if (!guideTo) setView(REST);
    },
  });

  const { x, y } = creditAt;
  useEffect(() => page?.credit(listOver ? null : { x, y }), [page, listOver, x, y]);

  // ---------- the camera follows what is open
  const located = marks.self !== null;
  const viewKey = JSON.stringify(model.view);
  const frame = useRef(model.frame);
  frame.current = model.frame;
  const wasOpen = useRef(false);
  const guiding = guideTo !== null;
  useEffect(() => {
    if (!page || status !== 'ready' || guiding) return;
    if (open && !wasOpen.current) page.keepView();
    else if (!open && wasOpen.current) page.back();
    wasOpen.current = open;
    if (!open) return;
    // The dock tells the height of its new card after this commit, and the camera needs the part that stays free.
    // A meeting point is placed from the whole festival, as it is now.
    const id = requestAnimationFrame(() => (frame.current === 'home' ? goHome() : page.show(frame.current)));
    return () => cancelAnimationFrame(id);
  }, [page, status, viewKey, open, located, guiding, goHome]);

  // A new SOS brings its caller into view once. The camera stays with a call that is open or that the way leads to, and
  // with somebody who is about to tap a place: the others wait until that ends.
  const framed = useRef(new Set<string>());
  const callIds = marks.sos.filter((s) => !s.own).map((s) => s.id).join();
  const openId = model.view.kind === 'friend' && marks.selected === `sos:${model.view.id}` ? model.view.id : null;
  const held = guideTo?.startsWith('sos:') ? guideTo.slice(4) : model.view.kind === 'placing' ? 'placing' : openId;
  const showCaller = useEffectEvent((id: string) => {
    const caller = marks.sos.filter((s) => s.id === id);
    page?.show(id === openId ? model.frame : { points: caller, maxZoom: SOS_ZOOM });
  });
  useEffect(() => {
    if (!page || status !== 'ready') return;
    const ids = callIds ? callIds.split(',') : [];
    // A call that ended and comes again is a new call.
    framed.current = new Set(ids.filter((id) => framed.current.has(id)));
    const fresh = ids.filter((id) => !framed.current.has(id));
    const next = held ? fresh.find((id) => id === held) : fresh[0];
    if (!next) return;
    // After the camera of a card that closes, and with the new height of the dock.
    const id = requestAnimationFrame(() => {
      for (const seen of held ? [next] : ids) framed.current.add(seen);
      showCaller(next);
    });
    return () => cancelAnimationFrame(id);
  }, [page, status, callIds, held]);

  // ---------- where you are
  const flyToSelf = useRef(false);
  const showSelf = useCallback(() => {
    if (self) page?.show({ points: [self], maxZoom: LOCATE_ZOOM });
  }, [page, self]);
  const start = useRef(geo.enableLocation);
  start.current = geo.geoState === 'denied' || geo.geoState === 'unavailable' ? geo.retryLocation : geo.enableLocation;
  const ask = () => {
    setPrecise(true);
    setAsks((n) => n + 1);
  };
  // After the render that made the position precise, or it would start in the rough way and start again.
  useEffect(() => {
    if (asks > 0) start.current();
  }, [asks]);
  const locate = () => {
    flyToSelf.current = !self;
    ask();
    showSelf();
  };
  useEffect(() => {
    if (!precise) return;
    const id = setTimeout(() => setPrecise(false), PRECISE_MS);
    return () => clearTimeout(id);
  }, [precise]);
  useEffect(() => {
    if (!self || !flyToSelf.current) return;
    flyToSelf.current = false;
    showSelf();
  }, [self, showSelf]);
  const far = geo.selfCoord !== null && farNoticeDistanceM(geo.selfCoord, model.home, geo.accuracyM) !== null;

  // ---------- arrivals from other pages
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focusPinId) focused.current = null;
    if (!focusPinId || focused.current === focusPinId || !festival?.stages?.some((s) => s.id === focusPinId)) return;
    focused.current = focusPinId;
    setView({ kind: 'stage', id: focusPinId });
    onFocusHandled?.();
  }, [focusPinId, festival, onFocusHandled]);
  const sosHere = activeSosList.some((s) => s.userId === focusSosUserId);
  useEffect(() => {
    if (!focusSosUserId || !sosHere) return;
    setGuideTo((to) => (to === `sos:${focusSosUserId}` ? to : null));
    setView({ kind: 'friend', id: focusSosUserId });
    // The caller takes the name away again, so a second tap on the banner is a new arrival.
    onFocusHandled?.();
  }, [focusSosUserId, sosHere, onFocusHandled]);

  const act = useDockActions({
    sets: input.sets,
    open: setView,
    guide: (target) => {
      guideName.current = target.label;
      setGuideTo(guideKey(target.id));
    },
    ask,
    placeAt: () => {
      if (!self) ask();
      setSpotWaits(true);
    },
    meetHere: (place) => onSetMeetingPoint?.(place),
    saveMap: () => void saveMap(),
  });

  const locateShows = status === 'ready' && !over && !far && !guiding && !(marks.venue && !marks.places.length) && !listOver && (located || !open)
    && (!height || locateFits(height - low - headBottom, LOCATE_PX * textScale, open));
  const roomForNote = height - noteLow - NOTE_PX * textScale > headBottom;
  // The keyboard must not stop at a button that the dock or the guide covers. The map itself still zooms with plus and minus.
  const roomForZoom = !height || height - low - headBottom >= GAP + ZOOM_PX * textScale;
  // The guide frames you and the place in all the room there is, so no note may lie on them.
  const note = guiding ? null : away && !open && !listOver ? 'home' : !streets && !listOver && roomForNote ? 'streets' : null;
  const locating = flyToSelf.current && geo.geoState === 'locating';
  const announcement = [
    // A festival without a map loads none.
    home && status === 'pending' ? MAP_COPY.loading : '',
    status === 'ready' && !streets ? MAP_NOTE.streetsNeedSignal : '',
  ].filter(Boolean).join('. ');
  /** Over the dock, and along with it when it grows. */
  const overDock = { bottom: low, transition: 'bottom var(--duration-spatial-med) var(--ease-out)' };
  const noteBox = { ...overDock, bottom: noteLow, left: noteLeft, maxWidth: overButton ? width - noteLeft - 16 * textScale : besideButton };
  const roomForWords = width - noteLeft >= NOTE_AND_WORDS_PX * textScale;

  return (
    <div ref={boxRef} data-testid="festival-map" className="relative isolate min-h-0 flex-1 overflow-hidden bg-bg-secondary">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="map-announcer">
        {announcement}
      </p>
      <div ref={headRef} className="pointer-events-none absolute inset-x-0 top-0 z-[2] [&>*]:pointer-events-auto">
        {header?.(model, act)}
      </div>
      {renderDock(
        {
          model,
          crewId: crewId ?? '',
          top: headBottom,
          onAct: act,
          onFocusMark: (id) => void page?.focus(id),
          onHeight: setDockTop,
        },
        guide && {
          ...guide,
          crewId: crewId ?? null,
          map: status === 'ready' && page ? (page.map as unknown as import('maplibre-gl').Map) : null,
          mapPadding: freePadding({ w: width, h: height }, bars),
          onLocate: ask,
          onChangePlace: () => {
            setGuideTo(null);
            setView({ kind: 'list' });
          },
          onEnd: () => setGuideTo(null),
        },
      )}
      {locateShows && (
        <Floating ref={locateRef} className="right-4" style={overDock}>
          {located ? (
            <IconButton floating icon={<LocateFixed className="text-accent-aqua" aria-hidden="true" />} label={MAP_COPY.showMyLocation} onClick={locate} />
          ) : note && !roomForWords ? (
            // A phone has no room for a note beside the button with words, and neither has a small screen beside the panel.
            <IconButton floating icon={<LocateFixed aria-hidden="true" />} label={MAP_NOTE.whereAmI} aria-busy={locating} onClick={locate} />
          ) : (
            <Button variant="quiet" floating icon={<LocateFixed aria-hidden="true" />} isLoading={locating} onClick={locate}>
              {MAP_NOTE.whereAmI}
            </Button>
          )}
        </Floating>
      )}
      {note === 'home' && (
        <Floating ref={noteRef} style={noteBox}>
          <Button variant="quiet" floating onClick={goHome}>
            {MAP_NOTE.showFestival}
          </Button>
        </Floating>
      )}
      {note === 'streets' && status === 'ready' && (
        <div
          ref={noteRef}
          aria-hidden="true"
          style={noteBox}
          className="absolute z-[2] flex min-h-8 items-center gap-2 rounded-full border border-border-edge bg-bg-card px-3 text-sm font-medium text-text-primary"
        >
          <span className="h-2 w-2 shrink-0 rounded-full border-2 border-accent-amber" />
          {MAP_NOTE.streetsNeedSignal}
        </div>
      )}
      {roomForZoom && <ZoomButtons page={page} className="right-4 not-focus-within:sr-only" style={{ top: headBottom + GAP }} />}
      {home ? (
        <MapState status={status} onRetry={retry} />
      ) : (
        <div className="absolute inset-x-4 z-[1] mx-auto max-w-md" style={{ top: headBottom + 24 }}>
          <EmptyState
            icon={<MapPin className="h-12 w-12" aria-hidden="true" />}
            title={MAP_COPY.unmappedTitle}
            description={MAP_COPY.organizersAddStages}
          />
        </div>
      )}
      {/* The marks are buttons in here, so the keyboard meets the header and the dock before all of them. `isolate` keeps
          their own z order below the dock. */}
      {home && (
        <div className="absolute inset-0 isolate" role="region" aria-label={festival ? MAP_COPY.festivalMapWithPlaces(festival.name) : MAP_COPY.festivalMapLabel}>
          <div ref={rootRef} className="h-full w-full" />
        </div>
      )}
    </div>
  );
}
