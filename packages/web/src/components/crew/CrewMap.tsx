// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, AlertTriangle, Navigation, X, LocateFixed, Loader2 } from 'lucide-react';
import {
  extractMeetingPointPins,
  extractStagePins,
  extractAmenityPins,
  groupStagePins,
  extractZones,
  zoneCentroidPins,
  extractSiteplan,
  amenityGlyph,
  pickFestivalCamera,
  buildPursuit,
  basemapPaint,
  pickMapStyle,
  hasOfflineBasemap,
  NEAREST_AMENITY_TYPES,
  amenitiesToDraw,
  amenityChipTypes,
  mapPlaceRef,
  nextAmenityType,
  MAP_COPY,
  humanizeAmenityType,
  isPeerStale,
  formatStaleness,
  formatShareWindow,
  locationPromptCopy,
  type Coord,
  farNoticeDistanceM,
  farFromFestivalCopy,
  nearestMissingCopy,
  nearestStep,
  nearestTarget,
  placeFromPin,
  placeTarget,
  resolvePursueTarget,
  findMapPin,
  type MapPlace,
  type NearestStep,
  type MapPin as Pin,
  type PursueTarget,
} from '@festie/shared/utils';
import { Link } from '@tanstack/react-router';
import { FIND_FRIEND_COPY, OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { CrewMeetingPoint, PeerLocation, SosEntry, Festival, Stage, AmenityType } from '@festie/shared/types';
import EmptyState from '../ui/EmptyState';
import { basemapCacheInfo, basemapSupported } from '../../lib/basemapCache';
import { relAge, type MapLibre } from './crew-map/mapDom';
import { cameraDuration, unwrapAngle } from './crew-map/mapMotion';
import { useGeolocationWatch } from './crew-map/useGeolocationWatch';
import { useSelfMarker } from './crew-map/useSelfMarker';
import AmenityIcon from './crew-map/AmenityIcon';
import PlaceCard from './crew-map/PlaceCard';
import { useMeetingPointMarkers } from './crew-map/useMeetingPointMarkers';
import { useStageMarkers } from './crew-map/useStageMarkers';
import { useAmenityMarkers } from './crew-map/useAmenityMarkers';
import { usePeerMarkers } from './crew-map/usePeerMarkers';
import { useSosMarkers } from './crew-map/useSosMarkers';
import PeerNudgeButton from './crew-map/PeerNudgeButton';
import { useZoneLayer } from './crew-map/useZoneLayer';
import { useSiteplanLayer } from './crew-map/useSiteplanLayer';
import { useDraftMarkers } from './crew-map/useDraftMarkers';
import { useMapFraming } from './crew-map/useMapFraming';

/**
 * CrewMap — web crew map (MapLibre GL JS, no API key).
 *
 * Renders three marker kinds, all derived from props (never from internal fetch):
 *   1. meeting-point pins (F4 coords) — the original behaviour,
 *   2. live peer markers (ephemeral live-location, from the liveLocationStore),
 *   3. an emphasized SOS marker when a crew member raised one.
 *
 * MapLibre is HEAVY (~200 kB gzip) and is dynamically `import()`-ed inside an
 * effect (and the whole component is `lazy()`-loaded by its caller), so it never
 * lands in the main bundle and never touches the vitest/jsdom path (tests stub
 * the GL lib but its `load` callback never fires, so marker code is inert there).
 *
 * The GL map instance is created ONCE and kept across peer updates — peer/SOS
 * markers are rebuilt on their own effects (see crew-map/*) so a 10-second
 * position tick never tears down and rebuilds the whole map (which would churn
 * tiles + lose viewport). Each per-concern hook reads its live array through a
 * ref and keys its effect on a stable content string, so the deps are honest.
 *
 * HONESTY: peer freshness is rendered as "Live · N ago" from the server receive
 * time, and accuracy as a "±N m" radius note — we never imply a pinpoint fix.
 */

// Minimal structural shape this map needs — matches both @festie/shared's
// CrewMeetingPoint and MeetingPointsTab's local server row (snake_case).
interface MappableMeetingPoint {
  id: string;
  label: string;
  location?: string | null;
  active?: boolean;
  latitude?: number | null;
  longitude?: number | null;
}

interface Props {
  /** Admin map editor: always render the canvas, even with nothing to plot yet. */
  authoring?: boolean;
  meetingPoints: MappableMeetingPoint[];
  /** Pursue this SOS raiser (from an SOS banner). The live coordinate comes from the SOS list. */
  focusSosUserId?: string;
  /** Changes on each arrival from an SOS banner, so a second tap for the same raiser aims the map again. */
  sosArrival?: number;
  /** Live peer positions (ephemeral). Empty/omitted keeps the original behaviour. */
  peers?: PeerLocation[];
  /**
   * All currently-active crew SOS (newest first), from the liveLocationStore's
   * `activeSosList`. A marker is rendered for EACH entry (each framed once on
   * first appearance). The admin editor omits it.
   */
  activeSosList?: SosEntry[];
  /**
   * The current festival, carrying `mapConfig` (amenities + camera) and — when
   * the caller folds the store's separate `stages` array in — `stages[]` for
   * stage pins. Omitted/null keeps the original meeting-points-only behaviour and
   * the "not mapped yet" fallback. Backward-compatible: a festival with no map
   * data yields no stage/amenity pins and no map-config camera.
   */
  festival?: (Festival & { stages?: Stage[] }) | null;
  /**
   * Admin authoring hook (Phase D). When provided, a click anywhere on the map
   * reports its coordinate so the festival-map editor can place/move a stage pin
   * or drop an amenity. Omitted (the default) leaves the map read-only — exactly
   * the prior behaviour. Web uses maplibre's native `click` event directly; no
   * WebView bridge involved (that's mobile-only).
   */
  onMapClick?: (coord: { latitude: number; longitude: number }) => void;
  /**
   * In-progress authoring vertices/corners (web-parity with the native
   * OfflineMap). While an admin draws a zone or places the 4 site-plan corners,
   * each tapped point is pushed here so a small aqua dot renders at it — giving
   * per-tap feedback BELOW the threshold where the polygon/overlay can render.
   * Omitted/empty in normal crew use — no dots drawn. Backward-compatible.
   */
  draftPoints?: { latitude: number; longitude: number }[];
  /** Height classes for the map canvas. Defaults to the 288 px crew-tab size. */
  canvasClassName?: string;
  /** Fill the height the parent gives it (a flex column) instead of a fixed canvas height. */
  fill?: boolean;
  /** A stage pin id to fly to and open on arrival (from "Show stage on map"). */
  focusPinId?: string | null;
  /** Called once the focus was applied, so the caller can clear its search param. */
  onFocusHandled?: () => void;
  /** Offers "Set as meeting point" on a place card. Omit for guests. */
  onSetMeetingPoint?: (place: MapPlace) => void;
  /** True when the caller renders a meeting-point list next to the map (keyboard-accessible alternative). */
  hasList?: boolean;
}

const PEER_REFRESH_MS = 15_000;
/** One identity for "no SOS", so the memos and effects keyed on the list do not re-run each render. */
const NO_SOS: SosEntry[] = [];

/** Loads the map engine, its stylesheet and its worker ahead of the first map open. */
export function warmMapLibre() {
  return Promise.all([
    import('maplibre-gl'),
    import('maplibre-gl/dist/maplibre-gl.css'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url').then(({ default: workerUrl }) => fetch(workerUrl)),
  ]);
}

// One-shot guard for the process-global `maplibregl.addProtocol('pmtiles', …)`
// registration below (see the map-lifecycle effect). It holds the in-flight
// registration rather than a boolean so concurrent map mounts await the SAME
// attempt instead of racing past a not-yet-set flag, and so a failed attempt
// clears itself and the next mount can retry.
let pmtilesRegistration: Promise<void> | null = null;

// Basemap style is chosen by the shared `pickMapStyle` (Phase 3A): a festival
// with an `offlineBasemap.pmtilesUrl` gets a PMTiles VECTOR basemap; every other
// festival gets the online OpenFreeMap style for the current theme.

// Placeholder target: liveTarget swaps in the SOS's real coordinate from sosList.
function sosPursueTarget(userId: string): PursueTarget {
  return { id: 'sos:' + userId, label: '', coord: { latitude: 0, longitude: 0 } };
}

export default function CrewMap({
  meetingPoints,
  focusSosUserId,
  sosArrival,
  peers = [],
  activeSosList: sosList = NO_SOS,
  festival = null,
  onMapClick,
  draftPoints,
  authoring = false,
  canvasClassName = 'h-72',
  fill = false,
  focusPinId,
  onFocusHandled,
  onSetMeetingPoint,
  hasList = false,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const locateButtonRef = useRef<HTMLButtonElement | null>(null);
  // 'pending' until we know whether the GL library mounted; flips to 'error' on
  // a load/init failure so we never leave a blank canvas behind. 'ready' once the
  // map's `load` fired — marker effects gate on it.
  const [status, setStatus] = useState<'pending' | 'ready' | 'error'>('pending');
  // Bumped by "Try again" so the init effect below runs again after a failed load.
  const [initAttempt, setInitAttempt] = useState(0);

  // Live MapLibre handles, kept across re-renders. Markers are tracked per kind
  // so each effect only churns its own layer. The refs live here (not in the
  // per-layer hooks) so the map-teardown cleanup below can reset them all in one
  // place, preserving the exact recreate behaviour.
  const mapRef = useRef<import('maplibre-gl').Map | null>(null);
  const glRef = useRef<MapLibre | null>(null);
  const mpMarkersRef = useRef<import('maplibre-gl').Marker[]>([]);
  const stageMarkersRef = useRef<import('maplibre-gl').Marker[]>([]);
  const amenityMarkersRef = useRef<import('maplibre-gl').Marker[]>([]);
  const zoneLabelMarkersRef = useRef<import('maplibre-gl').Marker[]>([]);
  const peerMarkersRef = useRef<import('maplibre-gl').Marker[]>([]);
  // SOS markers keyed by raiser userId (one per active SOS) + a framed-once set
  // so each new SOS flies/opens exactly once on first appearance.
  const sosMarkersRef = useRef<Map<string, import('maplibre-gl').Marker>>(new Map());
  const sosFramedRef = useRef<Set<string>>(new Set());
  // Draft authoring dots (in-progress zone vertices / site-plan corners).
  const draftMarkersRef = useRef<import('maplibre-gl').Marker[]>([]);
  const fittedRef = useRef(false);

  // ── Pursue / filter / nearest state (Phase 2B) ─────────────────────────────
  // The current pursue target (a peer, the SOS, or a nearest-amenity pin) or null.
  const [pursue, setPursue] = useState<PursueTarget | null>(null);
  // The one amenity type drawn besides first aid, picked in the chip row. Component-local only.
  const [chosenAmenity, setChosenAmenity] = useState<AmenityType | null>(null);
  // Place card + Nearest state. The card and the pursue bar share one slot.
  const interactive = !authoring;
  const [place, setPlace] = useState<MapPlace | null>(null);
  const [pendingNearest, setPendingNearest] = useState<AmenityType | null>(null);
  const [nearestNotice, setNearestNotice] = useState<{ kind: 'missing'; type: AmenityType } | null>(null);

  // The card, the way bar and the location notice remove the button that was pressed. Remember the
  // marker that opened the first two, and hand focus back so it does not fall to the page body.
  // preventScroll: a marker panned out of view must not scroll the clipped map.
  const openerRef = useRef<HTMLElement | null>(null);
  const rememberOpener = useCallback(() => {
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);
  const focusBack = useCallback(() => {
    const opener = openerRef.current;
    (opener?.isConnected ? opener : containerRef.current)?.focus({ preventScroll: true });
  }, []);
  const focusLocate = useCallback(() => {
    (locateButtonRef.current ?? containerRef.current)?.focus({ preventScroll: true });
  }, []);

  // The raiser that an arrival or a pin tap chose, until the camera has moved there (see the effect after the layers).
  const flyToSosRef = useRef<string | null>(null);
  const wayBarRef = useRef<HTMLDivElement>(null);
  // Select (or toggle off) a pursue target. Stable identity so the marker
  // effects don't re-run just because this changed.
  const selectPursue = useCallback((next: PursueTarget) => {
    rememberOpener();
    if (next.id.startsWith('sos:')) flyToSosRef.current = next.id.slice('sos:'.length);
    setPursue((prev) => (prev && prev.id === next.id ? null : next));
    setPlace(null);
  }, [rememberOpener]);
  const pursueId = pursue?.id;
  const clearPursue = useCallback(() => {
    // A Nearest route ends together with the type its chip chose.
    if (pursueId?.startsWith('amenity:')) setChosenAmenity(null);
    setPursue(null);
    focusBack();
  }, [focusBack, pursueId]);

  // Browser geolocation watch — the user's own GPS fix for pursue / nearest-X.
  const { selfCoord, accuracyM, geoState, enableLocation, retryLocation } = useGeolocationWatch();
  // A weak signal or a blocked prompt needs a fresh watch; otherwise just start one.
  const locate = useCallback(() => {
    if (geoState === 'unavailable' || geoState === 'denied') retryLocation();
    else enableLocation();
  }, [geoState, retryLocation, enableLocation]);

  const pins = useMemo<Pin[]>(
    () => extractMeetingPointPins(meetingPoints as unknown as CrewMeetingPoint[]),
    [meetingPoints],
  );
  // Stage + amenity pins from the festival's map data (Phase A/B contract).
  // Empty for festivals that were never mapped — the "not mapped yet" note stays.
  // `placedStages` leaves out stages whose spot is not known yet: `stagePins` holds one group pin for those.
  const { stagePins, placedStages, stageCount } = useMemo(() => {
    const all: Pin[] = extractStagePins(festival);
    if (authoring) return { stagePins: all, placedStages: all, stageCount: all.length };
    const { placed, groups } = groupStagePins(all);
    const neutral = groups.map((g) => ({ ...g, color: 'var(--color-border)' }));
    return { stagePins: [...placed, ...neutral], placedStages: placed, stageCount: all.length };
  }, [festival, authoring]);
  const amenityPins = useMemo<Pin[]>(() => extractAmenityPins(festival?.mapConfig), [festival]);
  // Zone polygons (Phase 4A): filled translucent areas (camping/VIP/no-go) drawn
  // UNDER the pins. Empty for festivals with no zones — no zone layer is added.
  // The online basemap follows the theme, so a theme change rebuilds the map and
  // the per-concern hooks re-add their layers when it reports ready again. Zone
  // colours are shaded for the Daylight basemap here, so fill, line and label agree.
  const theme = useUIStore((s) => s.theme);
  const zones = useMemo(() => extractZones(festival?.mapConfig, theme), [festival, theme]);
  // Site-plan raster overlay (Phase 4B): the organizer's georeferenced paper map,
  // drawn UNDER zones + pins. Null for festivals with no site plan — no raster
  // layer is added (graceful, unchanged).
  const siteplan = useMemo(() => extractSiteplan(festival?.mapConfig), [festival]);
  // The amenity pins to draw. The full `amenityPins` is still used for the camera
  // and the Nearest search, so Nearest finds a type that is not drawn.
  const aboutPin = mapPlaceRef(place, pursueId);
  const keepAmenityId = aboutPin?.kind === 'amenity' ? aboutPin.id : null;
  const drawnAmenityPins = useMemo<Pin[]>(
    () => amenitiesToDraw(amenityPins, { chosen: chosenAmenity, keepId: keepAmenityId, all: authoring }),
    [amenityPins, chosenAmenity, keepAmenityId, authoring],
  );
  const hasPins = pins.length > 0;
  const hasStages = stagePins.length > 0;
  const hasAmenities = amenityPins.length > 0;
  const hasZones = zones.length > 0;
  const zoneNames = useMemo(() => zones.map((z) => z.label).filter(Boolean), [zones]);
  const hasSiteplan = !!siteplan;
  const hasPeers = peers.length > 0;
  const hasSos = sosList.some((s) => !!s.position);
  // A festival camera alone (map-config bounds/center or the geocoded venue) is
  // enough: an unmapped festival still opens on its grounds, and the admin editor
  // gets a canvas for the first pin.
  const hasCamera = useMemo(() => pickFestivalCamera(festival, []).center != null, [festival]);
  // Render the map when there's ANYTHING to plot (meeting points, stage/amenity
  // map data, zone polygons, a site-plan overlay, live peers, an SOS coord) or a
  // known place to centre on.
  const shouldRenderMap =
    authoring || hasPins || hasStages || hasAmenities || hasZones || hasSiteplan || hasPeers || hasSos || hasCamera;

  // Initial camera: prefer the festival's explicit map-config (bounds/center),
  // then fall back to framing the static pins (meeting points + stages +
  // amenities), then live peers / SOS. pickFestivalCamera owns the static-pin
  // precedence; we extend its fallback with the ephemeral peer/SOS coord.
  // Zone centroids feed the camera-fit fallback as pseudo-pins so a zones-only
  // festival still frames its grounds (pickFestivalCamera's explicit config
  // bounds/center still win when present).
  const zonePins = useMemo(() => zoneCentroidPins(zones), [zones]);
  const staticPins = useMemo(
    () => [...pins, ...stagePins, ...amenityPins, ...zonePins],
    [pins, stagePins, amenityPins, zonePins],
  );
  const camera = useMemo(() => {
    const picked = pickFestivalCamera(festival, staticPins);
    // Bounds an organizer set are the grounds, so zooming out stops near them. Bounds drawn around the pins are
    // only a guess, and the editor must be able to find the site.
    return { ...picked, limitZoomOut: !authoring && picked.bounds === festival?.mapConfig?.bounds };
  }, [festival, staticPins, authoring]);
  const center = useMemo(() => {
    if (camera.center) return camera.center;
    if (peers[0]) return { latitude: peers[0].lat, longitude: peers[0].lng };
    const sp = sosList.find((s) => s.position)?.position;
    if (sp) return { latitude: sp.lat, longitude: sp.lng };
    return null;
  }, [camera, peers, sosList]);

  // Stable keys so marker effects re-run only when their own pins change. A key holds every
  // pin field, because the marker and its place card show them all.
  const pinsKey = useMemo(() => JSON.stringify(pins), [pins]);
  const stagesKey = useMemo(() => JSON.stringify(stagePins), [stagePins]);
  // Keyed off the DRAWN set so a chip tap re-runs the amenity marker effect,
  // while the camera-fit effect keys off the full set below.
  const amenitiesKey = useMemo(() => JSON.stringify(drawnAmenityPins), [drawnAmenityPins]);
  const allAmenitiesKey = useMemo(
    () => amenityPins.map((p) => `${p.id}:${p.latitude},${p.longitude}`).join('|'),
    [amenityPins],
  );
  // Re-run the zone effect when a zone's color/label/geometry changes (the
  // centroid + per-ring point counts capture a live admin draw adding vertices).
  const zonesKey = useMemo(
    () =>
      zones
        .map(
          (z) =>
            `${z.id}:${z.color}:${z.label}:${z.rings.map((r) => r.length).join(',')}:${z.centroid?.latitude ?? ''},${z.centroid?.longitude ?? ''}`,
        )
        .join('|'),
    [zones],
  );
  // Ticks while peers are shown so markers rebuild with fresh "N ago" labels and
  // flip to the stale style when a friend stops publishing.
  const [peerTick, setPeerTick] = useState(0);
  useEffect(() => {
    if (!hasPeers) return;
    const id = setInterval(() => setPeerTick((t) => t + 1), PEER_REFRESH_MS);
    return () => clearInterval(id);
  }, [hasPeers]);
  // The key carries each peer's tick-dependent output (stale flag, age and share-window
  // labels), not the tick itself, so markers rebuild only when something visible changed
  // and keyboard focus / an open popup survive the quiet ticks.
  const peersKey = useMemo(() => {
    void peerTick;
    const now = Date.now();
    return peers
      .map(
        (p) =>
          `${p.userId}:${p.lat},${p.lng}:${p.serverAt}:${isPeerStale(p.serverAt, now)}:${relAge(p.serverAt)}:${formatShareWindow(p.expiresAt, now) ?? ''}`,
      )
      .join('|');
  }, [peers, peerTick]);
  // SOS keys are SPLIT: the IDENTITY set (which raisers have a plotted SOS) drives
  // the build/reconcile + one-shot fly/open per new SOS, while the COORD set only
  // repositions the existing markers (no re-fly/re-open every tick). Keying the
  // build effect on lat/lng would yank the camera + reopen the popup on every tick.
  const sosIdsKey = useMemo(() => sosList.filter((s) => s.position).map((s) => s.userId).join('|'), [sosList]);
  const sosCoordsKey = useMemo(
    () => sosList.map((s) => (s.position ? `${s.userId}:${s.position.lat},${s.position.lng}` : '')).join('|'),
    [sosList],
  );
  // Draft authoring dots re-render only when a vertex/corner is added/removed/moved.
  const draftPointsKey = useMemo(
    () => (draftPoints ?? []).map((p) => `${p.latitude},${p.longitude}`).join('|'),
    [draftPoints],
  );
  // Re-run the site-plan effect when the image URL, corners, or opacity change.
  const siteplanKey = siteplan
    ? `${siteplan.imageUrl}:${siteplan.corners.map((c) => c.join(',')).join('|')}:${siteplan.opacity}`
    : '';

  const selfId = useAuthStore((s) => s.user?.id);
  // Resolve the pursue target's LIVE coord: a peer/SOS target tracks the latest
  // position from props (so the arrow follows them), while a nearest-amenity
  // target is static (uses its captured coord). Returns null if the target
  // vanished (e.g. the peer stopped sharing) so the overlay clears itself.
  const liveTarget = useMemo(() => resolvePursueTarget(pursue, peers, sosList), [pursue, peers, sosList]);

  // The pursuit bundle (bearing + distance + compass + ETA) self → target.
  // Recomputed whenever self GPS or the target's live coord changes.
  const pursuit = useMemo(
    () => (selfCoord && liveTarget ? buildPursuit(selfCoord, liveTarget.coord) : null),
    [selfCoord, liveTarget],
  );

  // Unwrapped bearing so the arrow crosses north by the short turn instead of spinning back.
  const arrowAngleRef = useRef(0);
  const arrowAngle = pursuit && Number.isFinite(pursuit.bearingDeg)
    ? (arrowAngleRef.current = unwrapAngle(arrowAngleRef.current, pursuit.bearingDeg))
    : arrowAngleRef.current;

  // "Show my location": fly to the fix now, or ask for one and fly when it lands.
  const flyToSelfRef = useRef(false);
  // True from the tap until a fix lands, so a blocked or failed location shows a message.
  const [awaitingSelf, setAwaitingSelf] = useState(false);
  // Metres from the festival when Show my location lands on a fix far outside the grounds.
  const [farNoticeM, setFarNoticeM] = useState<number | null>(null);
  // A later pick (a place, Nearest) must not be undone by a late fix flying back to the user.
  const cancelSelfFly = useCallback(() => {
    flyToSelfRef.current = false;
    setAwaitingSelf(false);
  }, []);

  // Each arrival from an SOS banner shows the way to the raiser and replaces any earlier pick.
  useEffect(() => {
    if (!focusSosUserId) return;
    flyToSosRef.current = focusSosUserId;
    openerRef.current = null; // no marker opened this bar
    setPursue(sosPursueTarget(focusSosUserId));
    setPlace(null);
    setPendingNearest(null);
    cancelSelfFly();
  }, [focusSosUserId, sosArrival, cancelSelfFly]);

  // Tapping a marker opens its place card.
  const selectPlace = useCallback((pin: Pin) => {
    rememberOpener();
    setPlace(placeFromPin(pin));
    setPursue(null);
    cancelSelfFly();
  }, [cancelSelfFly, rememberOpener]);
  const closePlace = useCallback(() => {
    setPlace(null);
    focusBack();
  }, [focusBack]);

  // "Nearest X": find the closest amenity of a category to self and show the way.
  // Searches the FULL amenity set, not only the drawn pins. With no fix it asks for
  // one and finishes when the fix arrives (see the effect below).
  const applyNearestStep = useCallback(
    (step: NearestStep) => {
      if (step.kind === 'missing') {
        setNearestNotice({ kind: 'missing', type: step.type });
        setPendingNearest(null);
        return;
      }
      if (step.kind === 'need-fix') {
        if (selfCoord) return; // a fix exists but no pin is reachable: nothing to wait for
        setNearestNotice(null);
        setPendingNearest(step.type);
        locate();
        return;
      }
      cancelSelfFly();
      openerRef.current = null; // no marker opened this bar
      setPursue(nearestTarget(step));
      setPlace(null);
      setNearestNotice(null);
      setPendingNearest(null);
      mapRef.current?.flyTo({ center: [step.pin.longitude, step.pin.latitude], zoom: 16, duration: cameraDuration() });
    },
    [selfCoord, locate, cancelSelfFly],
  );
  const pursueNearest = useCallback(
    (type: AmenityType) => applyNearestStep(nearestStep(type, amenityPins, selfCoord)),
    [applyNearestStep, amenityPins, selfCoord],
  );
  useEffect(() => {
    if (!selfCoord || !pendingNearest) return;
    const type = pendingNearest;
    setPendingNearest(null);
    applyNearestStep(nearestStep(type, amenityPins, selfCoord));
  }, [selfCoord, pendingNearest, amenityPins, applyNearestStep]);

  // The chip row. An archived festival has no crew on site, so there it only picks what to draw.
  const readOnly = useFestivalReadOnly();
  const chipTypes = useMemo(() => amenityChipTypes(amenityPins, { readOnly }), [amenityPins, readOnly]);
  const findsNearest = (type: AmenityType) => !readOnly && NEAREST_AMENITY_TYPES.includes(type);
  const chooseAmenity = (type: AmenityType) => {
    const mapped = amenityPins.some((p) => p.amenityType === type);
    // A Nearest chip can stay chosen after its route ended, so a second tap starts the route again instead of clearing it.
    const keep = findsNearest(type) || pursue !== null || pendingNearest !== null;
    setChosenAmenity(mapped ? nextAmenityType(chosenAmenity, type, keep) : null);
    setNearestNotice(null);
    if (findsNearest(type)) pursueNearest(type);
    else setPendingNearest(null); // the last tap wins over a Nearest tap still waiting for a fix
  };

  // A fix far from the grounds shows the festival and a notice instead: the offline
  // basemap covers only the venue, so the map around the user would be blank.
  const flyToSelf = useCallback((fix: Coord) => {
    const farM = farNoticeDistanceM(fix, cameraRef.current, accuracyM);
    setFarNoticeM(farM);
    const { bounds, center: venue } = cameraRef.current;
    if (farM === null) mapRef.current?.flyTo({ center: [fix.longitude, fix.latitude], zoom: 16, duration: cameraDuration() });
    else if (bounds) mapRef.current?.fitBounds(bounds, { padding: 56, maxZoom: 17, duration: cameraDuration() });
    else if (venue) mapRef.current?.flyTo({ center: [venue.longitude, venue.latitude], zoom: 15, duration: cameraDuration() });
  }, [accuracyM]);
  // A more accurate fix can move the user back in range: refresh or clear the shown notice.
  useEffect(() => {
    if (!selfCoord) return;
    setFarNoticeM((m) => (m === null ? null : farNoticeDistanceM(selfCoord, cameraRef.current, accuracyM)));
  }, [selfCoord, accuracyM]);
  const showMyLocation = useCallback(() => {
    if (selfCoord) {
      flyToSelf(selfCoord);
      return;
    }
    // The last tap wins: drop a Nearest tap still waiting for the same fix.
    setPendingNearest(null);
    flyToSelfRef.current = true;
    setAwaitingSelf(true);
    locate();
  }, [selfCoord, locate, flyToSelf]);
  useEffect(() => {
    if (!flyToSelfRef.current || !selfCoord) return;
    flyToSelfRef.current = false;
    setAwaitingSelf(false);
    flyToSelf(selfCoord);
  }, [selfCoord, flyToSelf]);
  const locating = awaitingSelf && geoState === 'locating';
  const awaitingFix = !nearestNotice && (pendingNearest !== null || awaitingSelf);

  // Close the card when its pin is gone (stage deleted, festival or crew changed), and refresh it
  // when the pin was renamed or moved. The key can use the drawn amenities: an open card's pin is drawn.
  const allPinsKey = [pinsKey, stagesKey, amenitiesKey].join('|');
  const allPinsRef = useRef<Pin[]>([]);
  allPinsRef.current = [...pins, ...stagePins, ...amenityPins];
  useEffect(() => {
    setPlace((open) => {
      const pin = open && findMapPin(open.kind, open.id, allPinsRef.current);
      return pin ? placeFromPin(pin) : null;
    });
  }, [allPinsKey]);
  // Authoring turns the map non-interactive: drop everything that needs a tap.
  useEffect(() => {
    if (interactive) return;
    setPlace(null);
    setPendingNearest(null);
    setNearestNotice(null);
    setFarNoticeM(null);
  }, [interactive]);
  // A card or the way bar takes the far notice's place, so closing it must not bring the notice back.
  useEffect(() => {
    if (place || pursue) setFarNoticeM(null);
  }, [place, pursue]);
  const festivalId = festival?.id;
  useEffect(() => {
    setPlace(null);
    // An SOS deep link can arrive before the festival or the SOS list, so it stays.
    setPursue((p) => (p?.id.startsWith('sos:') ? p : null));
    setChosenAmenity(null);
    setPendingNearest(null);
    setNearestNotice(null);
    setFarNoticeM(null);
    // The camera is framed only once, so the old festival's zoom limit would stay.
    mapRef.current?.setMinZoom(null);
  }, [festivalId]);

  // Keep the latest camera for the lazy map creation without making it an effect
  // dep (which would recreate the map on every position tick).
  const centerRef = useRef(center);
  centerRef.current = center;
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  // Keep the latest authoring click handler in a ref so the map's click listener
  // (wired once at creation) always calls the current callback without making the
  // handler a map-creation dep (which would recreate the map on every render).
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  // Latest festival map-config for the lazy map creation (style choice), without
  // making it a creation dep. The style is picked once at map creation.
  const mapConfigRef = useRef(festival?.mapConfig);
  mapConfigRef.current = festival?.mapConfig;

  // Offline with an offline basemap that was never downloaded: the pins and site plan
  // draw over a blank canvas and MapLibre reports nothing, so say what is missing.
  const offlineMode = useUIStore((s) => s.offlineMode);
  const mapConfig = festival?.mapConfig;
  const basemapUrl = hasOfflineBasemap(mapConfig) && basemapSupported() ? (mapConfig?.offlineBasemap.pmtilesUrl ?? null) : null;
  const [basemapMissing, setBasemapMissing] = useState(false);
  useEffect(() => {
    if (!offlineMode || !basemapUrl) {
      setBasemapMissing(false);
      return;
    }
    let live = true;
    void basemapCacheInfo(basemapUrl).then((info) => {
      if (live) setBasemapMissing(!info.cached);
    });
    return () => {
      live = false;
    };
  }, [offlineMode, basemapUrl]);

  // ── Map lifecycle: create once when there's content; tear down on unmount ──
  useEffect(() => {
    if (!shouldRenderMap || !containerRef.current) return;
    if (mapRef.current) return; // already created
    let cancelled = false;

    (async () => {
      try {
        const maplibregl = await import('maplibre-gl');
        await import('maplibre-gl/dist/maplibre-gl.css');
        // v6 resolves its worker at runtime from `import.meta.url`, which no
        // bundler can see — so nothing emits the worker and every vector/GeoJSON
        // source silently renders nothing. Hand Vite the worker entry explicitly
        // (`?worker&url` bundles it, following its own shared-chunk import) and
        // point maplibre at the emitted asset. Idempotent, so no once-guard.
        const { default: workerUrl } = await import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url');
        maplibregl.setWorkerUrl(workerUrl);
        // One worker, as MapLibre already uses outside Safari, where it starts up to three. WebKit gives only the first
        // of those its service worker; the others import the shared chunk from the network, so offline the map never loads.
        maplibregl.setWorkerCount(1);

        const cfg = mapConfigRef.current;
        // Phase 3A: only when this festival carries a valid offline basemap do we
        // register the pmtiles protocol + read it from a vector style. Otherwise
        // pickMapStyle returns the themed online OpenFreeMap style. addProtocol is a
        // process-global registration; the module-level flag guards repeated map
        // mounts from double-registering (maplibre warns on a duplicate). The
        // flag lives on this module because maplibre-gl v6 is ESM-only and its
        // import namespace object is frozen — it cannot carry the marker. Done
        // BEFORE the final mounted-guard so no await sits between that guard and
        // the mapRef assignment (keeps the atomic-update lint happy).
        if (hasOfflineBasemap(cfg)) {
          // The latch is installed synchronously, so a second mount that reaches
          // here before the import settles joins this attempt instead of starting
          // its own. On failure it clears itself: in this offline-first PWA the
          // usual failure is the pmtiles chunk missing from the service-worker
          // cache, and a permanently claimed latch would silently skip
          // registration for every later mount, leaving the vector basemap dead
          // until a full reload.
          pmtilesRegistration ??= (async () => {
            const { Protocol } = await import('pmtiles');
            maplibregl.addProtocol('pmtiles', new Protocol().tile);
          })().catch((err: unknown) => {
            pmtilesRegistration = null;
            throw err;
          });
          await pmtilesRegistration;
        }
        if (cancelled || !containerRef.current || mapRef.current) return;

        const c = centerRef.current;
        const style = pickMapStyle(cfg, theme);
        const map = new maplibregl.Map({
          container: containerRef.current,
          style: style as unknown as import('maplibre-gl').StyleSpecification,
          center: c ? [c.longitude, c.latitude] : [0, 0],
          zoom: c ? 14 : 1,
          attributionControl: { compact: true },
          locale: { 'AttributionControl.ToggleAttribution': MAP_COPY.mapCredits },
          // North-locked: the pursue arrow + heading carets are north-referenced,
          // so disable rotation/pitch — a rotated basemap would desync them.
          dragRotate: false,
          pitchWithRotate: false,
        });
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
        // Also kill two-finger / keyboard rotation (not covered by dragRotate).
        try {
          map.touchZoomRotate?.disableRotation?.();
          map.keyboard?.disableRotation?.();
        } catch {
          // Older GL builds may lack these handlers — never fatal.
        }
        // Before the first frame, so the map never flashes dark. The remote style may rename a layer: skip it then.
        map.on('style.load', () => {
          for (const [layer, property, value] of basemapPaint(style, theme)) {
            if (map.getLayer(layer)) map.setPaintProperty(layer, property as 'line-color', value as string);
          }
        });
        // The remote basemap style references images it never ships ('wood-pattern'); a transparent pixel keeps the console clean.
        map.on('styleimagemissing', (e) => {
          if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
        });
        // Same rule as mobile mapDocument.ts: an error that names a source (one
        // dropped tile) or arrives after load never hides a working map.
        let loaded = false;
        map.on('error', (e) => {
          if (cancelled || loaded || (e as { sourceId?: string }).sourceId) return;
          setStatus('error');
        });
        map.on('load', () => {
          if (cancelled) return;
          loaded = true;
          // MapLibre opens the compact credit until the first drag, wrapping over the map. The OSMF
          // guidelines and OpenFreeMap allow it collapsed behind the (i) button, so start collapsed.
          map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
          setStatus('ready');
        });
        // The far notice says the map stays at the festival, so it ends when the user moves the map. A move the
        // map makes itself has no original event. Neither has a mouse-wheel zoom, so the wheel is heard directly.
        map.on('movestart', (e) => {
          if (e.originalEvent) setFarNoticeM(null);
        });
        map.on('wheel', () => setFarNoticeM(null));
        // Authoring: report each map click's coord to the current handler (if
        // any). Wired once; the ref keeps it pointing at the latest callback.
        map.on('click', (e) => {
          const cb = onMapClickRef.current;
          if (!cb) return;
          const { lng, lat } = e.lngLat;
          if (Number.isFinite(lat) && Number.isFinite(lng)) cb({ latitude: lat, longitude: lng });
        });
        glRef.current = maplibregl;
        mapRef.current = map;
      } catch {
        if (!cancelled) setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
      mpMarkersRef.current = [];
      stageMarkersRef.current = [];
      amenityMarkersRef.current = [];
      zoneLabelMarkersRef.current = [];
      peerMarkersRef.current = [];
      sosMarkersRef.current = new Map();
      sosFramedRef.current = new Set();
      draftMarkersRef.current = [];
      fittedRef.current = false;
      mapRef.current?.remove();
      mapRef.current = null;
      glRef.current = null;
      setStatus('pending');
    };
    // Only (re)create when content first appears / disappears or the theme
    // changes the basemap. The refs read inside are intentionally not deps.
  }, [shouldRenderMap, theme, initAttempt]);

  // ── Per-concern layers (each keys its own effect on a stable content string,
  //    reads its live data through a ref → honest deps, no suppressions). ──────
  useSiteplanLayer(mapRef, glRef, status, siteplan, siteplanKey);
  useZoneLayer(mapRef, glRef, status, zones, zonesKey, zoneLabelMarkersRef);
  const onSelectPlace = interactive ? selectPlace : undefined;
  useMeetingPointMarkers(mapRef, glRef, status, pins, pinsKey, mpMarkersRef, onSelectPlace);
  useStageMarkers(mapRef, glRef, status, stagePins, stagesKey, stageMarkersRef, onSelectPlace);
  useAmenityMarkers(mapRef, glRef, status, drawnAmenityPins, amenitiesKey, amenityMarkersRef, onSelectPlace, keepAmenityId);
  usePeerMarkers(mapRef, glRef, status, peers, peersKey, placedStages, stagesKey,peerMarkersRef, selectPursue);
  useSosMarkers(mapRef, glRef, status, sosList, sosIdsKey, sosCoordsKey, sosMarkersRef, sosFramedRef, selectPursue);
  useSelfMarker(mapRef, glRef, status, selfCoord, accuracyM, interactive);
  useDraftMarkers(mapRef, glRef, status, draftPoints, draftPointsKey, draftMarkersRef);
  useMapFraming(
    mapRef,
    glRef,
    status,
    { pins, stagePins, amenityPins, zones, siteplan, peers, sosList },
    { pinsKey, stagesKey, allAmenitiesKey, zonesKey, siteplanKey, peersKey, sosIdsKey },
    cameraRef,
    fittedRef,
  );

  // The first fit runs once, so the editor follows a venue that changes after it: stage taps must land near the site.
  // The crew map (hasList) is also `authoring` while a member places a point, and must keep the view they chose.
  const venueLat = festival?.latitude;
  const venueLng = festival?.longitude;
  const shownVenueRef = useRef(`${venueLat},${venueLng}`);
  useEffect(() => {
    const map = mapRef.current;
    const key = `${venueLat},${venueLng}`;
    if (status !== 'ready' || !map || shownVenueRef.current === key) return;
    shownVenueRef.current = key;
    if (!authoring || hasList || venueLat == null || venueLng == null) return;
    map.flyTo({ center: [venueLng, venueLat], zoom: Math.max(map.getZoom(), 14), duration: cameraDuration() });
  }, [authoring, hasList, status, venueLat, venueLng]);

  // Once per arrival, or per pin tap that opens the way bar. After the first fit and the first-appearance framing, so
  // this raiser wins the camera.
  useEffect(() => {
    if (status !== 'ready') return;
    const position = sosList.find((s) => s.userId === flyToSosRef.current)?.position;
    if (!position || pursueId !== `sos:${flyToSosRef.current}`) return;
    flyToSosRef.current = null;
    // To the middle of the map above the way bar, which with a long name covers most of the 288px map. 36 is the bar's
    // bottom-9. Without `essential`, MapLibre drops the offset under reduced motion; the duration is already 0 there.
    const covered = wayBarRef.current ? wayBarRef.current.offsetHeight + 36 : 0;
    mapRef.current?.flyTo({ center: [position.lng, position.lat], zoom: 15, offset: [0, -covered / 2], essential: true, duration: cameraDuration() });
  }, [status, sosList, focusSosUserId, sosArrival, pursueId]);

  // Fly to a stage and open its card when the route asks. It runs after the first
  // fit so the fit does not undo it; the ref stops a re-run from re-focusing.
  const focusedRef = useRef<string | null>(null);
  const stagePinsRef = useRef(stagePins);
  stagePinsRef.current = stagePins;
  const onFocusHandledRef = useRef(onFocusHandled);
  onFocusHandledRef.current = onFocusHandled;
  useEffect(() => {
    if (!focusPinId) {
      focusedRef.current = null;
      return;
    }
    if (status !== 'ready' || !interactive || focusedRef.current === focusPinId) return;
    const pin = stagePinsRef.current.find((p) => p.id === focusPinId || p.memberIds?.includes(focusPinId));
    if (!pin) return;
    focusedRef.current = focusPinId;
    mapRef.current?.flyTo({ center: [pin.longitude, pin.latitude], zoom: 17, duration: cameraDuration() });
    selectPlace(pin);
    onFocusHandledRef.current?.();
  }, [status, focusPinId, stagesKey, interactive, selectPlace]);

  // ── Empty state: nothing to plot ───────────────────────────────────────────
  if (!shouldRenderMap) {
    // With a festival selected and nothing to plot, the real reason is that it has no map data.
    // Where a member can add a location (the Meet tab), keep saying how.
    const canAddLocation = hasList || !!onMapClick;
    return (
      // On the full-page map (fill) the empty state is a panel in the content column, set near the top third:
      // a bare centred block on an otherwise empty page read as lost. The Meet tab keeps its inline block.
      <div data-testid="map-empty" className={fill ? 'mx-auto w-full max-w-md px-1 pt-12 sm:pt-16' : 'px-1'}>
        <EmptyState
          className={fill ? 'rounded-xl border border-border bg-bg-secondary py-8 sm:py-8' : undefined}
          compact={!fill}
          icon={fill ? <MapPin className="w-12 h-12" aria-hidden="true" /> : undefined}
          illustration={fill && festival && !canAddLocation ? 'map' : undefined}
          title={festival ? MAP_COPY.unmappedTitle : MAP_COPY.noMappedMeetingPoints}
          description={
            !festival || canAddLocation
              ? MAP_COPY.addLocationToMeetingPoint
              : MAP_COPY.organizersAddStages
          }
        />
      </div>
    );
  }

  const peerCount = peers.length;
  // "Live" is reserved for fresh fixes; greyed markers are counted as last seen.
  const nowMs = Date.now();
  const lastSeenCount = peers.filter((p) => isPeerStale(p.serverAt, nowMs)).length;
  const liveCount = peerCount - lastSeenCount;
  const countCopy = [
    pins.length ? (pins.length === 1 ? '1 mapped meeting point' : `${pins.length} mapped meeting points`) : '',
    stageCount ? (stageCount === 1 ? '1 stage' : `${stageCount} stages`) : '',
    amenityPins.length ? (amenityPins.length === 1 ? '1 amenity' : `${amenityPins.length} amenities`) : '',
    liveCount ? (liveCount === 1 ? '1 live crew member' : `${liveCount} live crew members`) : '',
    lastSeenCount ? `${lastSeenCount} last seen` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const footerBase = countCopy || (authoring ? MAP_COPY.authoringHint : '');
  const footerCopy = !authoring && !hasStages && !hasAmenities
    ? `${footerBase ? `${footerBase} · no` : 'No'} stages or amenities mapped yet`
    : footerBase;
  // Name the region for what it shows: the crew's points and people, else the festival, else just the map.
  const mapLabel =
    pins.length > 0 || peerCount > 0 || hasSos
      ? MAP_COPY.crewMapLabel(liveCount > 0 || hasSos, lastSeenCount > 0)
      : festival?.name
        ? MAP_COPY.festivalMapWithPlaces(festival.name)
        : MAP_COPY.festivalMapLabel;

  // Pursue is SOS-flavored (coral) only for the SOS target; peers + amenities
  // use the aqua selection accent.
  const pursueIsSos = !!liveTarget && liveTarget.id.startsWith('sos:');
  const pursuedSos = pursueIsSos ? sosList.find((s) => `sos:${s.userId}` === liveTarget.id) : undefined;
  const showPlaceCard = interactive && !!place && status === 'ready';
  const nudgePeer =
    liveTarget && liveTarget.id.startsWith('peer:') ? peers.find((p) => `peer:${p.userId}` === liveTarget.id) : undefined;
  const showPursueOverlay = status === 'ready' && !!liveTarget && !showPlaceCard;
  // A peer target that stopped sharing: say so instead of dropping the bar without a word.
  const peerGoneName = pursue && !liveTarget && pursue.id.startsWith('peer:') ? pursue.label : null;
  const showPeerGone = status === 'ready' && peerGoneName !== null && !showPlaceCard;
  // The marker says "last seen N ago"; the way bar must not read as live while it says that.
  const staleNote = nudgePeer && isPeerStale(nudgePeer.serverAt, Date.now()) ? formatStaleness(nudgePeer.serverAt) : '';
  // The way bar already shows the location problem while it waits for a fix; do not say it twice.
  const wayBarSaysLocation = showPursueOverlay && !selfCoord && awaitingFix;

  const showLocationNotice =
    interactive && status !== 'error' && !showPlaceCard && (awaitingFix || farNoticeM !== null) && !wayBarSaysLocation;
  const locationNoticeText = !showLocationNotice
    ? ''
    : awaitingFix
      ? geoState === 'denied' || geoState === 'unavailable'
        ? locationPromptCopy(geoState)
        : locationPromptCopy('locating')
      : farFromFestivalCopy(farNoticeM ?? 0, festival?.name);
  // One live region that is always mounted: screen readers such as NVDA and JAWS often skip a
  // role=status element that is inserted with its text already inside, so the text changes here.
  const announcement = [
    status === 'pending' ? MAP_COPY.loading : '',
    locationNoticeText,
    showPursueOverlay && liveTarget ? `Showing the way to ${liveTarget.label}` : '',
    showPeerGone && peerGoneName ? FIND_FRIEND_COPY.peerGoneTitle(peerGoneName) : '',
    interactive && nearestNotice?.kind === 'missing' ? nearestMissingCopy(nearestNotice.type) : '',
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <div className={fill ? 'flex flex-1 flex-col gap-2' : 'space-y-2'}>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="map-announcer">
        {announcement}
      </p>
      {basemapMissing && (
        <p role="status" className="text-xs text-text-secondary">
          {OFFLINE_MAP_COPY.basemapNotSaved}{' '}
          {/* -my-3 keeps the 44px target from opening a 44px line box. */}
          <Link to="/picks" className="-my-3 inline-flex min-h-11 items-center text-accent-aqua underline">
            Open Picks
          </Link>
        </p>
      )}
      <div
        className={`relative overflow-hidden bg-bg-secondary ${
          fill
            ? 'min-h-[320px] flex-1 -mx-4 border-y border-border sm:mx-0 sm:rounded-xl sm:border'
            : 'rounded-xl border border-border'
          // The SOS bar says all that the SOS popups say, and would lie on top of them.
        }${showPursueOverlay && pursuedSos ? ' [&_.maplibregl-popup]:hidden' : ''}`}
      >
        {/* Markers sit inside the canvas, so Tab crosses every one before the controls below it. */}
        {interactive && status === 'ready' && (
          <button
            type="button"
            onClick={() => locateButtonRef.current?.focus()}
            className="sr-only focus:not-sr-only focus:absolute focus:left-14 focus:top-2 focus:z-20 focus:rounded-xl focus:border focus:border-border focus:bg-bg-elevated focus:px-3 focus:py-2 focus:text-xs focus:text-text-primary"
          >
            {MAP_COPY.skipMarkers}
          </button>
        )}
        <div
          ref={containerRef}
          className={`festie-map-canvas ${authoring ? 'festie-map-editor ' : ''}${fill ? 'h-full' : canvasClassName} w-full`}
          role="region"
          tabIndex={0} // eslint-disable-line jsx-a11y/no-noninteractive-tabindex -- intentional: focus enables arrow-key map pan/zoom (see aria-describedby help below); rule only exempts role=tabpanel
          aria-label={mapLabel}
          aria-describedby={zoneNames.length > 0 ? 'festie-map-help festie-map-zones' : 'festie-map-help'}
        />
        <p id="festie-map-help" className="sr-only">
          Interactive map. Use Tab to reach map markers, then Enter or Space to open one. To skip the markers, use the
          Skip map markers button. Tap a crew member, stage, amenity or meeting point to see what it is and how far it is. Choose Show the way for a direction arrow,
          distance and walking time. While the map is focused, use the arrow keys to pan and the plus and minus keys to
          zoom.{hasList ? ' The List view shows every meeting point and is fully keyboard accessible.' : ''}
        </p>
        {zoneNames.length > 0 && (
          <p id="festie-map-zones" className="sr-only">
            {`Zones on the map: ${zoneNames.join(', ')}.`}
          </p>
        )}
        {status === 'pending' && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-text-secondary bg-bg-secondary/80">
            {MAP_COPY.loading}
          </div>
        )}
        {status === 'error' && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center bg-bg-secondary">
            <AlertTriangle className="w-8 h-8 text-accent-amber" aria-hidden="true" />
            <p className="text-sm text-text-secondary">{MAP_COPY.loadError}</p>
            <button
              type="button"
              onClick={() => {
                setStatus('pending');
                setInitAttempt((n) => n + 1);
              }}
              className="min-h-11 rounded-xl border border-border bg-bg-elevated px-4 text-sm text-text-primary hover:border-accent-aqua"
            >
              {MAP_COPY.tryAgain}
            </button>
          </div>
        )}

        {interactive && status === 'ready' && (
          <button
            ref={locateButtonRef}
            type="button"
            onClick={showMyLocation}
            className="absolute left-2 top-2 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-bg-elevated/95 text-text-primary shadow-lg hover:border-accent-aqua"
            aria-label={MAP_COPY.showMyLocation}
            aria-busy={locating}
          >
            {locating ? (
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            ) : (
              <LocateFixed className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        )}

        {/* ── Location status over the map, next to the button: below the canvas it sat
            behind the bottom nav on a phone, so a failed tap looked like nothing happened. */}
        {/* A place card shares this corner on a short screen, so the notice waits until it closes. */}
        {showLocationNotice && (
          <div
            className="absolute left-14 right-14 top-2 z-10 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border bg-bg-elevated/95 px-3 py-2 text-xs text-text-secondary shadow-lg"
          >
            {awaitingFix ? (
              geoState === 'denied' || geoState === 'unavailable' ? (
                <>
                  <span>{locationPromptCopy(geoState)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      retryLocation();
                      focusLocate();
                    }}
                    className="min-h-11 text-accent-aqua underline"
                  >
                    {MAP_COPY.tryAgain}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      cancelSelfFly();
                      setPendingNearest(null);
                      focusLocate();
                    }}
                    aria-label={MAP_COPY.dismiss}
                    className="inline-flex h-11 w-11 items-center justify-center text-text-muted"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              ) : (
                <span>{locationPromptCopy('locating')}</span>
              )
            ) : (
              <>
                <span>{farFromFestivalCopy(farNoticeM ?? 0, festival?.name)}</span>
                <button
                  type="button"
                  onClick={() => {
                    setFarNoticeM(null);
                    focusLocate();
                  }}
                  aria-label={MAP_COPY.dismiss}
                  className="inline-flex h-11 w-11 items-center justify-center text-text-muted"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        )}

        {/* ── Place card: what a tapped pin is, how far, and what to do next. */}
        {showPlaceCard && place && (
          <PlaceCard
            place={place}
            selfCoord={selfCoord}
            geoState={geoState}
            onShowWay={() => {
              cancelSelfFly();
              setPursue(placeTarget(place));
              closePlace();
            }}
            onSetMeetingPoint={onSetMeetingPoint}
            onLocate={locate}
            onClose={closePlace}
          />
        )}

        {/* bottom-9 on this and the place card leaves the attribution button visible. */}
        {/* ── Pursue overlay: directional arrow + label "Alex · 210 m NE · ~3 min". */}
        {showPursueOverlay && (
          <div
            ref={wayBarRef}
            className="absolute inset-x-2 bottom-9 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-bg-elevated/95 px-3 py-2 shadow-lg"
            style={{ borderColor: pursueIsSos ? 'var(--color-accent-coral)' : 'var(--color-accent-aqua)' }}
          >
            {selfCoord && pursuit && Number.isFinite(pursuit.bearingDeg) ? (
              <Navigation
                className="w-7 h-7 shrink-0"
                aria-hidden="true"
                style={{
                  color: pursueIsSos ? 'var(--color-accent-coral)' : 'var(--color-accent-aqua)',
                  // lucide's Navigation glyph points NE (45°) at rotation 0, so
                  // subtract 45° so a due-north target points straight up.
                  transform: `rotate(${arrowAngle - 45}deg)`,
                  transition: 'transform var(--duration-med) var(--ease-out)',
                }}
              />
            ) : (
              <Navigation className="w-7 h-7 shrink-0 text-text-muted opacity-50" aria-hidden="true" />
            )}
            {/* basis-40 keeps the text column wide; the nudge and close buttons wrap to a second row on a phone. */}
            <div className="min-w-[9rem] flex-1 basis-40">
              {/* The distance changes every fix, so it is not a live region. The shared announcer names the target once. */}
              {selfCoord && pursuit ? (
                // The name truncates; the distance, direction and time never do.
                <p className="flex min-w-0 items-baseline gap-1 text-sm text-text-primary">
                  <span className="min-w-0 truncate font-semibold" title={liveTarget.label}>
                    {liveTarget.label}
                  </span>
                  <span className="shrink-0 text-text-secondary">
                    {'· '}
                    {pursuit.distanceLabel}
                    {pursuit.compass ? ` ${pursuit.compass}` : ''}
                    {pursuit.etaLabel !== '—' ? ` · ~${pursuit.etaLabel}` : ''}
                    {staleNote ? ` · ${staleNote}` : ''}
                  </span>
                </p>
              ) : (
                <button
                  type="button"
                  onClick={locate}
                  className="inline-flex min-h-11 items-center text-left text-sm text-accent-aqua underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
                >
                  {locationPromptCopy(geoState, liveTarget.label)}
                </button>
              )}
            </div>
            {nudgePeer && <PeerNudgeButton crewId={nudgePeer.crewId} userId={nudgePeer.userId} name={liveTarget.label} />}
            <button
              type="button"
              onClick={clearPursue}
              className="shrink-0 rounded p-1 min-h-11 min-w-11 inline-flex items-center justify-center text-text-muted hover:text-text-primary"
              aria-label={MAP_COPY.stopShowingWay}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
            {pursuedSos && (pursuedSos.message || pursuedSos.userId !== selfId) && (
              <div className="flex basis-full items-center gap-3">
                {/* A long message scrolls here, so the bar never grows over the marker. */}
                <p className="max-h-12 min-w-0 flex-1 overflow-y-auto break-words text-xs text-text-primary">{pursuedSos.message}</p>
                {pursuedSos.userId !== selfId && (
                  <a
                    href={`https://maps.google.com/?q=${liveTarget.coord.latitude},${liveTarget.coord.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Get directions (opens in a new tab)"
                    className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-accent-aqua"
                  >
                    Get directions
                  </a>
                )}
              </div>
            )}
          </div>
        )}
        {showPeerGone && (
          <div
            className="absolute inset-x-2 bottom-9 z-10 flex items-center gap-x-3 rounded-xl border border-border bg-bg-elevated/95 px-3 py-2 shadow-lg"
          >
            <p className="min-w-0 flex-1 text-sm text-text-primary">{FIND_FRIEND_COPY.peerGoneTitle(peerGoneName)}</p>
            <button
              type="button"
              onClick={clearPursue}
              className="shrink-0 rounded p-1 min-h-11 min-w-11 inline-flex items-center justify-center text-text-muted hover:text-text-primary"
              aria-label={MAP_COPY.stopShowingWay}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* ── One amenity type at a time; Medical, Water and Restrooms also show the way to the nearest.
          An editor draws every pin, so it has no row. */}
      {interactive && chipTypes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={MAP_COPY.filterAmenities}>
          {chipTypes.map((type) => {
            const name = humanizeAmenityType(type);
            const on = chosenAmenity === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => chooseAmenity(type)}
                aria-pressed={on}
                aria-label={findsNearest(type) ? MAP_COPY.nearestWayLabel(name) : `Show ${name} on map`}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 min-h-11 text-xs ${
                  on
                    ? 'border-accent-aqua bg-accent-aqua/10 text-text-primary'
                    : 'border-border bg-bg-secondary text-text-secondary hover:border-accent-aqua hover:text-text-primary'
                }`}
              >
                <AmenityIcon type={type} size={16} color={amenityGlyph(type, theme).color} />
                {name}
              </button>
            );
          })}
        </div>
      )}
      {interactive && nearestNotice?.kind === 'missing' && (
        <div className="flex flex-col items-start gap-1 text-xs text-text-secondary">
          <p>{nearestMissingCopy(nearestNotice.type)}</p>
          {nearestNotice.type === 'medical' && (
            <a
              href="tel:911"
              className="inline-flex min-h-11 items-center rounded-xl border border-border bg-bg-secondary px-4 text-sm font-semibold text-accent-aqua"
            >
              {MAP_COPY.call911}
            </a>
          )}
        </div>
      )}

      <p className="text-xs text-text-muted text-center">
        {footerCopy}
      </p>
    </div>
  );
}
