// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { FIND_FRIEND_COPY } from '@festie/shared/constants';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import type { Festival, PeerLocation, SosEntry } from '@festie/shared/types';
import {
  extractAmenityPins,
  extractMeetingPointPins,
  extractSiteplan,
  extractStagePins,
  extractZones,
  farFromFestivalCopy,
  farNoticeDistanceM,
  findMapPin,
  humanizeAmenityType,
  isNoGo,
  locationPromptCopy,
  MAP_COPY,
  placeFromPin,
  placeTarget,
  resolvePursueTarget,
  siteplanImageSource,
  type MapPin,
  type PursueTarget,
} from '@festie/shared/utils';
import type { MapDockModel, MapMarks, MapView } from '@festie/shared/utils/mapDock';
import { homeBounds } from '@festie/shared/utils/mapFind';
import type { Box } from '@festie/shared/utils/mapLayout';
import { mapHome } from '@festie/shared/utils/mapOwner';
import { useToast } from '../../../lib/toastContext';
import EmptyState from '../../ui/EmptyState';
import IconButton from '../../ui/IconButton';
import type { FestivalMapProps } from './FestivalMap';
import { Floating, MapState, ZoomButtons } from './MapControls';
import PlaceCard from './PlaceCard';
import WayBar from './WayBar';
import { useDraftMarkers } from './useDraftMarkers';
import { useGeolocationWatch } from './useGeolocationWatch';
import { useMapModel } from './useMapModel';
import { useMapPage } from './useMapPage';
import type { GlMarker } from './mapDom';

const REST: MapView = { kind: 'rest' };
const NO_PEERS: PeerLocation[] = [];
const NO_SOS: SosEntry[] = [];
const PIN_KIND = { stage: 'stage', place: 'amenity', meet: 'meeting-point' } as const;
const VENUE_ZOOM = 14;
const SOS_ZOOM = 15;

/** The editor draws every pin that can be moved: also stages that still share one spot, which the crew's map leaves out. */
function editorMarks(festival: Festival | null): MapMarks {
  const at = ({ latitude, longitude }: MapPin) => ({ latitude, longitude });
  const config = festival?.mapConfig;
  return {
    stages: extractStagePins(festival).map((p) => ({ ...at(p), id: p.id, label: p.label, color: p.color ?? null })),
    places: extractAmenityPins(config).map((p) => {
      const typeName = humanizeAmenityType(p.amenityType!);
      return { ...at(p), id: p.id, type: p.amenityType!, label: p.label || typeName, typeName };
    }),
    zones: extractZones(config).map((z) => ({ id: z.id, label: z.label, color: z.color, rings: z.rings, noGo: isNoGo(z) })),
    plan: siteplanImageSource(extractSiteplan(config)),
    friends: [], meets: [], sos: [], self: null, chosen: null, selected: null, venue: null,
  };
}

/** Where the map opens. Its crew or its areas say it when the festival has no address and no stage. */
function openingView(model: MapDockModel, meets: MapMarks['meets'], festival: Festival | null): MapDockModel['home'] | null {
  const known = mapHome(model);
  if (known) return known;
  const points = [...meets, ...extractZones(festival?.mapConfig).flatMap((z) => z.centroid ?? [])];
  return points[0] ? { bounds: homeBounds(null, points), center: points[0] } : null;
}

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
  const { model } = useMapModel({ festival, crewId, meetingPoints, peers, sosList: activeSosList, view: REST, geo, asked: false });

  // The mark that is open, and whether the bar shows the way to it instead of its card.
  const [selected, setSelected] = useState<string | null>(null);
  const [way, setWay] = useState(false);
  const show = (mark: string | null) => {
    setSelected(mark);
    setWay(false);
  };

  const meetPins = useMemo(() => extractMeetingPointPins(meetingPoints), [meetingPoints]);
  const marks = useMemo((): MapMarks => {
    if (editor) return editorMarks(festival);
    // After the festival the model drops the points, and the list beside this map keeps them.
    const kept = model.marks.meets.length ? model.marks.meets : meetPins.map(({ id, label, latitude, longitude }) => ({ id, label, latitude, longitude }));
    return { ...model.marks, meets: kept, selected };
  }, [editor, festival, model.marks, meetPins, selected]);
  const home = openingView(model, marks.meets, festival);

  const boxRef = useRef<HTMLDivElement>(null);
  const overRef = useRef<HTMLDivElement>(null);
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
    onPick: ([id]) => {
      if (!authoring && id) show(id === selected ? null : id);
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

  // ---------- one open mark
  const [kind, id] = selected ? [selected.slice(0, selected.indexOf(':')), selected.slice(selected.indexOf(':') + 1)] : ['', ''];
  const place = useMemo(() => {
    if (!(kind in PIN_KIND)) return null;
    const pin = findMapPin(PIN_KIND[kind as keyof typeof PIN_KIND], id, [...extractStagePins(festival), ...extractAmenityPins(festival?.mapConfig), ...meetPins]);
    return pin && placeFromPin(pin);
  }, [kind, id, festival, meetPins]);
  const { sos: sosMarks } = model.marks;
  const person = useMemo((): PursueTarget | null => {
    // The way leads to the mark, which stands where the caller is now.
    const call = kind === 'sos' && sosMarks.find((m) => m.id === id);
    if (call) return { id: `sos:${id}`, label: `${call.name} — SOS`, coord: { latitude: call.latitude, longitude: call.longitude } };
    return kind === 'peer' ? resolvePursueTarget({ id: `peer:${id}`, label: '', coord: { latitude: 0, longitude: 0 } }, peers, NO_SOS) : null;
  }, [kind, id, peers, sosMarks]);
  const target = person ?? (way && place ? placeTarget(place) : null);
  const friend = kind === 'peer' ? peers.find((p) => p.userId === id) : undefined;
  const close = () => {
    show(null);
    if (selected && !page?.focus(selected)) rootRef.current?.querySelector('canvas')?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (authoring) setSelected(null);
  }, [authoring]);
  // A friend who stops sharing takes the bar away. Say why.
  const friendName = useRef<string | null>(null);
  useEffect(() => {
    if (friend) friendName.current = friend.username;
    else if (kind === 'peer' && friendName.current) {
      toast(FIND_FRIEND_COPY.peerGoneTitle(friendName.current), 'info', 5000);
      setSelected(null);
    }
  }, [friend, kind, toast]);

  useEffect(() => {
    if (focusSosUserId) setSelected(`sos:${focusSosUserId}`);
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

  // ---------- where you are
  const waiting = useRef(false);
  const locate = () => (geoState === 'denied' || geoState === 'unavailable' ? geo.retryLocation() : geo.enableLocation());
  const showSelf = () => {
    waiting.current = false;
    if (!selfCoord) return;
    const farM = farNoticeDistanceM(selfCoord, home ?? model.home, accuracyM);
    if (farM === null) return page?.show({ points: [selfCoord], maxZoom: 16 });
    toast(farFromFestivalCopy(farM, festival?.name), 'info', 6000);
    goHome();
  };
  const onFix = useRef(showSelf);
  onFix.current = showSelf;
  useEffect(() => {
    if (!waiting.current) return;
    if (selfCoord) onFix.current();
    else if (geoState === 'denied' || geoState === 'unavailable') {
      waiting.current = false;
      toast(locationPromptCopy(geoState), 'error', 6000);
    }
  }, [selfCoord, geoState, toast]);

  if (!authoring && !home) {
    return (
      <EmptyState
        compact
        title={festival ? MAP_COPY.unmappedTitle : MAP_COPY.noMappedMeetingPoints}
        description={hasList || !festival ? MAP_COPY.addLocationToMeetingPoint : MAP_COPY.organizersAddStages}
      />
    );
  }

  const label = festival ? MAP_COPY.festivalMapWithPlaces(festival.name) : MAP_COPY.festivalMapLabel;
  const announcement = [
    status === 'pending' ? MAP_COPY.loading : '',
    target ? `Showing the way to ${target.label}` : '',
  ].filter(Boolean).join('. ');
  return (
    <div ref={boxRef} data-testid="festival-map" className={`relative isolate overflow-hidden rounded-xl border border-border bg-bg-secondary ${canvasClassName}`}>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="map-announcer">
        {announcement}
      </p>
      <div className="absolute inset-0 isolate" role="region" aria-label={label}>
        <div ref={rootRef} className="h-full w-full" />
      </div>
      <MapState status={status} onRetry={retry} />
      <div ref={overRef} className="contents">
        <ZoomButtons page={page} className="right-2 top-2" />
        {!authoring && status === 'ready' && (
          <Floating className="left-2 top-2">
            <IconButton
              floating
              icon={<LocateFixed aria-hidden="true" />}
              label={MAP_COPY.showMyLocation}
              aria-busy={waiting.current && geoState === 'locating'}
              onClick={() => {
                waiting.current = true;
                if (selfCoord) showSelf();
                else locate();
              }}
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
            selfCoord={selfCoord}
            geoState={geoState}
            peer={friend}
            sos={kind === 'sos' ? activeSosList.find((s) => s.userId === id) : undefined}
            onLocate={locate}
            onClose={close}
          />
        )}
      </div>
    </div>
  );
}
