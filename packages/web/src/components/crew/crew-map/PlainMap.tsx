// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { LocateFixed } from 'lucide-react';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import type { AmenityType, PeerLocation, SosEntry } from '@festie/shared/types';
import {
  amenityChipTypes,
  extractAmenityPins,
  extractMeetingPointPins,
  extractStagePins,
  farFromFestivalCopy,
  farNoticeDistanceM,
  findMapPin,
  groupStagePins,
  isPeerStale,
  locationPromptCopy,
  MAP_COPY,
  NEAREST_AMENITY_TYPES,
  nearestMissingCopy,
  nearestStep,
  nextAmenityType,
  placeFromPin,
  placeTarget,
  resolvePursueTarget,
  type PursueTarget,
} from '@festie/shared/utils';
import { OLD_FIX_MS } from '@festie/shared/utils/guide';
import { goneTitle, type MapView } from '@festie/shared/utils/mapDock';
import type { Box } from '@festie/shared/utils/mapLayout';
import { useVisibleInterval } from '../../../hooks/useVisibleInterval';
import { useToast } from '../../../lib/toastContext';
import Button from '../../ui/Button';
import EmptyState from '../../ui/EmptyState';
import IconButton from '../../ui/IconButton';
import AmenityChips from './AmenityChips';
import type { FestivalMapProps } from './FestivalMap';
import { Floating, MapState, ZoomButtons } from './MapControls';
import PlaceCard from './PlaceCard';
import WayBar from './WayBar';
import { countLine, crewMarks, editorMarks, friendLine, openingView } from './plainMapFacts';
import { useDraftMarkers } from './useDraftMarkers';
import { useGeolocationWatch } from './useGeolocationWatch';
import { useMapGuide } from './useMapGuide';
import { useMapModel } from './useMapModel';
import { useMapPage } from './useMapPage';
import type { GlMarker } from './mapDom';

const REST: MapView = { kind: 'rest' };
const NO_PEERS: PeerLocation[] = [];
const NO_SOS: SosEntry[] = [];
const PIN_KIND = { stage: 'stage', place: 'amenity', meet: 'meeting-point' } as const;
const VENUE_ZOOM = 14;
const SOS_ZOOM = 15;

/** The map without a dock: the organizer's editor, and the map beside the list of meeting points. */
export default function PlainMap({
  authoring = false,
  meetingPoints,
  peers = NO_PEERS,
  activeSosList = NO_SOS,
  festival = null,
  focusSosUserId,
  sosArrival,
  onMapClick,
  draftPoints,
  canvasClassName = 'h-72',
  onSetMeetingPoint,
  hasList = false,
}: FestivalMapProps) {
  const { toast } = useToast();
  const editor = authoring && !hasList;
  const crewId = useCrewStore((s) => s.activeCrew?.id);
  const geo = useGeolocationWatch();
  const { selfCoord, accuracyM, geoState } = geo;
  const { model, input } = useMapModel({ festival, crewId, meetingPoints, peers, sosList: activeSosList, view: REST, geo, asked: false });

  // The mark that is open, and whether the bar shows the way to it instead of its card.
  const [selected, setSelected] = useState<string | null>(null);
  const [way, setWay] = useState(false);
  /** The one kind of place that is drawn beside first aid. */
  const [chosen, setChosen] = useState<AmenityType | null>(null);
  /** The last tap that waits for a position: "Show my location", or the nearest place of a kind. */
  const [waits, setWaits] = useState<'self' | AmenityType | null>(null);
  const [asked, setAsked] = useState<AmenityType | null>(null);
  const show = (mark: string | null) => {
    setSelected(mark);
    setWay(false);
    setWaits(null);
  };
  const [kind, id] = selected ? [selected.slice(0, selected.indexOf(':')), selected.slice(selected.indexOf(':') + 1)] : ['', ''];

  const meetPins = useMemo(() => extractMeetingPointPins(meetingPoints), [meetingPoints]);
  const amenityPins = useMemo(() => extractAmenityPins(festival?.mapConfig), [festival]);
  const openPlace = kind === 'place' ? id : null;
  const marks = useMemo(
    () => (editor
      ? editorMarks(festival)
      : { ...crewMarks(model, festival, { meetPins, chosen, openPlace, all: authoring }), selected }),
    [editor, festival, model, meetPins, chosen, openPlace, authoring, selected],
  );
  const home = openingView(model, marks);

  const boxRef = useRef<HTMLDivElement>(null);
  const overRef = useRef<HTMLDivElement>(null);
  const locateRef = useRef<HTMLButtonElement>(null);
  const covers = (): Box[] => {
    const from = boxRef.current?.getBoundingClientRect();
    if (!from) return [];
    return [...(overRef.current?.children ?? [])].map((el) => {
      const b = el.getBoundingClientRect();
      return { l: b.left - from.left, t: b.top - from.top, r: b.right - from.left, b: b.bottom - from.top };
    });
  };
  const { rootRef, page, status, goHome, retry, mapRef, glRef } = useMapPage({
    festivalId: `${festival?.id ?? 'none'}${home || authoring ? '' : ':nowhere'}`,
    mapConfig: festival?.mapConfig,
    marks,
    home: home ?? model.home,
    follows: !authoring && !selected && home === model.home,
    exact: true,
    covers,
    onTap: onMapClick && ((at) => {
      onMapClick(at);
      return true;
    }),
    onPick: (ids) => {
      // A second tap closes it. People who call from one spot share a mark, so there it goes on to the next one.
      if (!authoring) show(ids[ids.indexOf(selected ?? '') + 1] ?? null);
    },
    onEmpty: () => show(null),
  });
  const draftKey = JSON.stringify(draftPoints ?? []);
  const draftMarkers = useRef<GlMarker[]>([]);
  useDraftMarkers(mapRef, glRef, status, draftPoints, draftKey, draftMarkers);

  // The editor follows a venue that changes, so the next tap lands near the site. A member keeps the view they chose.
  const { latitude, longitude } = festival ?? {};
  const shownVenue = useRef(`${latitude},${longitude}`);
  useEffect(() => {
    const key = `${latitude},${longitude}`;
    if (status !== 'ready' || !page || shownVenue.current === key) return;
    shownVenue.current = key;
    if (!editor || latitude == null || longitude == null) return;
    page.show({ points: [{ latitude, longitude }], maxZoom: Math.max(page.map.getZoom(), VENUE_ZOOM) });
  }, [editor, page, status, latitude, longitude]);

  // Past one step out of the festival's own view the names pile up on a thumbnail of the site. An editor has to find it.
  const hasBounds = !!festival?.mapConfig?.bounds;
  useEffect(() => {
    const map = mapRef.current;
    if (status === 'ready' && hasBounds && !editor) map?.setMinZoom(map.getZoom() - 1);
  }, [status, hasBounds, editor, mapRef]);

  // ---------- one open mark
  const place = useMemo(() => {
    if (!(kind in PIN_KIND)) return null;
    const { placed, groups } = groupStagePins(extractStagePins(festival));
    const pin = findMapPin(PIN_KIND[kind as keyof typeof PIN_KIND], id, [...placed, ...groups, ...amenityPins, ...meetPins]);
    return pin && placeFromPin(pin);
  }, [kind, id, festival, amenityPins, meetPins]);
  const { sos: sosMarks } = model.marks;
  const person = useMemo((): PursueTarget | null => {
    // The way leads to the mark, which stands where the caller is now.
    const call = kind === 'sos' && sosMarks.find((m) => m.id === id);
    if (call) return { id: `sos:${id}`, label: `${call.name} — SOS`, coord: { latitude: call.latitude, longitude: call.longitude } };
    if (kind !== 'peer' || input.blockedUserIds?.includes(id)) return null;
    return resolvePursueTarget({ id: `peer:${id}`, label: '', coord: { latitude: 0, longitude: 0 } }, peers, NO_SOS);
  }, [kind, id, peers, sosMarks, input.blockedUserIds]);
  const target = person ?? (way && place ? placeTarget(place) : null);
  const friend = person && kind === 'peer' ? peers.find((p) => p.userId === id) : undefined;
  const guide = useMapGuide(person && selected, input);
  // A browser can stay silent while you stand still. Ask again before the bar calls the position old.
  useVisibleInterval(() => {
    if (geo.fixAtMs !== null && Date.now() - geo.fixAtMs > OLD_FIX_MS / 2) geo.retryLocation();
  }, OLD_FIX_MS / 2, target !== null && geoState === 'on');
  const close = () => {
    // The kind of place that a chip chose goes together with the way to it.
    if (way && openPlace) setChosen(null);
    show(null);
    if (selected && !page?.focus(selected)) rootRef.current?.querySelector('canvas')?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!authoring) return;
    setSelected(null);
    setWaits(null);
  }, [authoring]);
  // The open mark went away, and its card or its way with it: a place was removed, a friend stopped sharing, an SOS ended.
  // Say so. Of another crew or another festival nobody knows what is over.
  const openName = place?.name ?? person?.label.replace(/ — SOS$/, '');
  const scope = `${crewId} ${festival?.id}`;
  const was = useRef<{ mark: string; name: string; scope: string } | null>(null);
  const onGone = useEffectEvent((mark: string, name: string) => {
    toast(goneTitle(input, mark, name), 'info', 5000);
    if (way && openPlace) setChosen(null);
  });
  useEffect(() => {
    const before = was.current?.mark === selected ? was.current : null;
    was.current = selected && openName ? { mark: selected, name: openName, scope } : null;
    if (!before || openName) return;
    if (before.scope === scope) onGone(before.mark, before.name);
    setSelected(null);
    setWay(false);
  }, [selected, openName, scope]);

  // A new call opens once by itself, so nobody misses it. It waits while somebody walks a way or places a point, except
  // when the call comes from the friend whose bar is open.
  const calls = useRef<{ seen: string[]; waiting: string[] }>({ seen: [], waiting: [] });
  const callIds = sosMarks.filter((m) => !m.own).map((m) => m.id).join();
  const busy = authoring || target !== null;
  const arrive = useEffectEvent(show);
  useEffect(() => {
    const ids = callIds ? callIds.split(',') : [];
    const { seen, waiting } = calls.current;
    const arrived = ids.filter((call) => !seen.includes(call));
    const queue = [
      ...waiting.filter((call) => ids.includes(call) && selected !== `sos:${call}`),
      // Of several that come at once, one opens. The others are marks beside it.
      ...(busy ? arrived : arrived.slice(0, 1)),
    ];
    const next = queue.find((call) => selected === `peer:${call}`) ?? (busy ? undefined : queue[0]);
    calls.current = { seen: ids, waiting: queue.filter((call) => call !== next) };
    if (next) arrive(`sos:${next}`);
  }, [callIds, busy, selected]);
  useEffect(() => {
    if (focusSosUserId) arrive(`sos:${focusSosUserId}`);
  }, [focusSosUserId, sosArrival]);
  // The open mark moves into the part that the card leaves free. Live positions do not pull the map along.
  const coord = place?.coord ?? person?.coord;
  const coordRef = useRef(coord);
  coordRef.current = coord;
  const hasCoord = coord !== undefined;
  const moved = useRef(false);
  useEffect(() => {
    if (!page || status !== 'ready') return;
    if (hasCoord) {
      if (!moved.current) page.keepView();
      const zoom = page.map.getZoom();
      page.show({ points: [coordRef.current!], maxZoom: kind === 'sos' ? Math.max(zoom, SOS_ZOOM) : zoom });
    } else if (moved.current) {
      page.back();
    }
    moved.current = hasCoord;
  }, [page, status, selected, kind, hasCoord, sosArrival]);

  // ---------- where you are, and what is closest to you
  const locate = () => (geoState === 'denied' || geoState === 'unavailable' ? geo.retryLocation() : geo.enableLocation());
  const waitFor = (what: 'self' | AmenityType) => {
    setWaits(what);
    toast(locationPromptCopy('locating'), 'info');
    locate();
  };
  const showSelf = () => {
    if (!selfCoord) return waitFor('self');
    setWaits(null);
    const farM = farNoticeDistanceM(selfCoord, home ?? model.home, accuracyM);
    if (farM === null) return page?.show({ points: [selfCoord], maxZoom: 16 });
    toast(farFromFestivalCopy(farM, festival?.name), 'info', 6000);
    goHome();
  };
  const showNearest = (type: AmenityType) => {
    const step = nearestStep(type, amenityPins, selfCoord);
    if (step.kind === 'need-fix' && !selfCoord) return waitFor(type);
    setWaits(null);
    if (step.kind !== 'go') return;
    setSelected(`place:${step.pin.id}`);
    setWay(true);
  };
  const onFix = useEffectEvent(() => (waits === 'self' ? showSelf() : waits && showNearest(waits)));
  useEffect(() => {
    if (!waits) return;
    if (selfCoord) onFix();
    else if (geoState === 'denied' || geoState === 'unavailable') {
      setWaits(null);
      toast(locationPromptCopy(geoState), 'error', 6000);
    }
  }, [waits, selfCoord, geoState, toast]);

  // ---------- one kind of place at a time
  const readOnly = useFestivalReadOnly();
  const isMapped = (type: AmenityType) => amenityPins.some((p) => p.amenityType === type);
  const choose = (type: AmenityType) => {
    const nearest = !readOnly && NEAREST_AMENITY_TYPES.includes(type);
    // A kind can stay chosen after its way ended, so a second tap starts the way again instead of clearing it.
    setChosen(isMapped(type) ? nextAmenityType(chosen, type, nearest || target !== null || waits !== null) : null);
    setAsked(nearest ? type : null);
    // The last tap wins over one that still waits for a position.
    if (nearest) showNearest(type);
    else setWaits(null);
  };
  const missing = asked && !isMapped(asked) ? asked : null;

  if (!authoring && !home) {
    return (
      <EmptyState
        compact
        title={festival ? MAP_COPY.unmappedTitle : MAP_COPY.noMappedMeetingPoints}
        description={hasList || !festival ? MAP_COPY.addLocationToMeetingPoint : MAP_COPY.organizersAddStages}
      />
    );
  }

  const { nowMs } = input;
  const live = peers.some((p) => !isPeerStale(p.serverAt, nowMs)) || sosMarks.length > 0;
  const label = meetPins.length || peers.length || live
    ? MAP_COPY.crewMapLabel(live, peers.length > 0)
    : festival ? MAP_COPY.festivalMapWithPlaces(festival.name) : MAP_COPY.festivalMapLabel;
  const announcement = [
    status === 'pending' ? MAP_COPY.loading : '',
    target ? `Showing the way to ${target.label}` : '',
    missing ? nearestMissingCopy(missing) : '',
  ].filter(Boolean).join('. ');
  return (
    <div className="space-y-2">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="map-announcer">
        {announcement}
      </p>
      {input.offline && input.save && (
        <p role="status" className="text-xs text-text-secondary">
          {OFFLINE_MAP_COPY.basemapNotSaved}{' '}
          {/* -my-3 keeps the 44px target from opening a 44px line box. */}
          <Link to="/picks" className="-my-3 inline-flex min-h-11 items-center text-accent-aqua underline">
            Open Picks
          </Link>
        </p>
      )}
      <div ref={boxRef} data-testid="festival-map" className={`relative isolate overflow-hidden rounded-xl border border-border bg-bg-secondary ${canvasClassName}`}>
        <p className="sr-only">
          Interactive map. Use Tab to reach map markers, then Enter or Space to open one.
          While the map is focused, use the arrow keys to pan and the plus and minus keys to zoom.
          {hasList ? ' The List view shows every meeting point.' : ''}
        </p>
        {/* The marks are buttons in the map, so Tab meets every one before the controls. */}
        {!authoring && status === 'ready' && (
          <Floating className="left-16 top-2 z-20 not-focus-within:sr-only">
            <Button variant="quiet" floating onClick={() => locateRef.current?.focus()}>
              {MAP_COPY.skipMarkers}
            </Button>
          </Floating>
        )}
        <div className="absolute inset-0 isolate" role="region" aria-label={label}>
          <div ref={rootRef} className="h-full w-full" />
        </div>
        <MapState status={status} onRetry={retry} />
        <div ref={overRef} className="contents">
          <ZoomButtons page={page} className="right-2 top-2" />
          {!authoring && status === 'ready' && (
            <Floating className="left-2 top-2">
              <IconButton
                ref={locateRef}
                floating
                icon={<LocateFixed aria-hidden="true" />}
                label={MAP_COPY.showMyLocation}
                aria-busy={waits === 'self'}
                onClick={showSelf}
              />
            </Floating>
          )}
          {status === 'ready' && place && !way && (
            <PlaceCard
              place={place}
              selfCoord={selfCoord}
              geoState={geoState}
              onShowWay={() => {
                setWay(true);
                if (selected) page?.focus(selected);
              }}
              onSetMeetingPoint={onSetMeetingPoint}
              onLocate={locate}
              onClose={close}
            />
          )}
          {status === 'ready' && target && (
            <WayBar
              target={target}
              place={guide && guide.place}
              fix={input.fix}
              nowMs={nowMs}
              geoState={geoState}
              peer={friend}
              detail={friend && friendLine(friend, festival, nowMs)}
              sos={kind === 'sos' ? activeSosList.find((s) => s.userId === id) : undefined}
              onLocate={locate}
              onClose={close}
            />
          )}
        </div>
      </div>
      {!authoring && (
        <AmenityChips types={amenityChipTypes(amenityPins, { readOnly })} chosen={chosen} readOnly={readOnly} missing={missing} onChoose={choose} />
      )}
      <p className="text-center text-xs text-text-muted">{countLine(festival, meetPins.length, peers, authoring, nowMs)}</p>
    </div>
  );
}
