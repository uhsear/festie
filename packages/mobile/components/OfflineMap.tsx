import type { ReactNode } from 'react';
import { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import { View, Text, ScrollView, SectionList, ActivityIndicator, Linking, Platform, AccessibilityInfo, BackHandler, AppState, findNodeHandle, useWindowDimensions, type HostInstance, type LayoutChangeEvent } from 'react-native';
import Animated, { FadeIn, FadeInUp, FadeOut } from 'react-native-reanimated';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import { Ionicons } from '@expo/vector-icons';
import {
  extractMeetingPointPins,
  extractStagePins,
  extractAmenityPins,
  groupStagePins,
  extractZones,
  zonesGeoJSON,
  zoneLabels,
  zoneCentroidPins,
  extractSiteplan,
  siteplanImageSource,
  amenityGlyph,
  amenityIconPath,
  pickFestivalCamera,
  formatStaleness,
  isPeerStale,
  headingToArrow,
  formatBatteryLabel,
  formatShareWindow,
  getInitials,
  buildPursuit,
  haversineDistance,
  formatDistance,
  pickMapStyle,
  OPENFREEMAP_HOST,
  pmtilesHost,
  hasOfflineBasemap,
  pmtilesVectorStyle,
  NEAREST_AMENITY_TYPES,
  amenitiesToDraw,
  amenityChipTypes,
  mapPlaceRef,
  nextAmenityType,
  COMPASS_COPY,
  MAP_COPY,
  humanizeAmenityType,
  nearestStep,
  nearestTarget,
  nearestMissingCopy,
  placeFromPin,
  placeTarget,
  resolvePursueTarget,
  findMapPin,
  showingWayLabel,
  locationPromptCopy,
  NAVIGATE_GLYPH_OFFSET_DEG,
  farNoticeDistanceM,
  farFromFestivalCopy,
  RECENT_FIX_MS,
  nearStageName,
  type Coord,
  type GeoState,
  type MapPlace,
  type MapPin as Pin,
  type PursueTarget,
} from '@festie/shared/utils';
import type { CrewMeetingPoint, PeerLocation, SosEntry, Festival, Stage, AmenityType } from '@festie/shared/types';
import { useFestivalModeStore, useUIStore } from '@festie/shared/stores';
import { FIND_FRIEND_COPY, LIVE_SHARE_COPY } from '@festie/shared/constants';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { useFestivalReadOnly, useNudge } from '@festie/shared/hooks';
import { colors, duration as motionDuration, durationSpatial, elevation } from '@festie/shared/tokens';
import { useAnnounce, useAnnounceIos } from '../hooks/useAnnounce';
import { useTokens, makeStyles, typeStyle, iconSize, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import AppPressable from './AppPressable';
import { useNow } from '../hooks/useNow';
import { appStateAction, canAttachWatch, foregroundPermission, shouldResume } from '../lib/mapGps';
import { safeJsonForScript, isAllowedMapHost, buildSetAuthoringScript } from '../lib/webviewBridge';
import type { AuthoringMode } from '../lib/webviewBridge';
import { basemapCacheInfo, checkArchiveSpace, ensureBasemapCached, isBasemapRemoved, readArchiveRange, readCachedBase64 } from '../lib/basemapCache';
import { buildMapHtml } from '../lib/mapDocument';
import { loneStageOffScreen, mapCenterKey } from '../lib/mapCenterKey';
import { initialRecovery, loadTimeoutMs, reduceRecovery } from '../lib/mapLoadRecovery';
import type { RecoveryEvent } from '../lib/mapLoadRecovery';
import { compassHref, peerCompassHref } from '../lib/dayOfRoutes';
import AmenityIcon from './AmenityIcon';
import FestieIcon from './FestieIcon';
import Button from './Button';
import EmptyState from './EmptyState';
import EndFade, { useScrollMore } from './EndFade';
import MapPlaceCard from './MapPlaceCard';
import { useScreenReaderEnabled } from './SosControl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// What the list under the banner holds: it is not only meeting points.
const FALLBACK_LIST_NOTE = "Showing stages, amenities and your crew's points.";
const PLACEMENT_HINT = 'Tap the map where you want to meet';
// A screen reader cannot aim a tap at the map, so point it to the place-card route.
const PLACEMENT_ANNOUNCEMENT = `${PLACEMENT_HINT}. Or open a stage or amenity and choose to set a meeting point there.`;

/**
 * A static festival map-data marker (stage or amenity) pushed into the WebView
 * via window.__festieSetMapData. Icon + color are resolved on the RN side from
 * the shared `amenityIconPath` and `amenityGlyph` (single source of truth) so the
 * inline document needs no category logic of its own.
 */
interface MapMarker {
  id: string;
  kind: 'stage' | 'amenity';
  label: string;
  latitude: number;
  longitude: number;
  /** Fill color: stage brand color, or the amenity category color. */
  color: string;
  /** Icon path of an amenity, 24 x 24 viewBox; absent for stages (which show a label tag). */
  icon?: string;
  /** Amenity category: the document draws first aid larger. */
  amenityType?: AmenityType;
  /** Stages with no spot yet, drawn as one marker with its whole label. */
  group?: true;
}

/** A peer/SOS marker pushed into the WebView via window.__festieSetPeers. */
interface LivePin {
  id: string;
  label: string;
  sublabel?: string;
  initial: string;
  latitude: number;
  longitude: number;
  kind: 'peer' | 'sos';
  /** Peer's last fix has aged past the freshness window (desaturate + chip). */
  stale?: boolean;
  /** Short "N ago" age shown on the stale chip (no "as of" prefix). */
  age?: string;
  /** Phase 4C: GPS course (deg) — rotates the direction-of-travel caret. */
  heading?: number;
  /** Phase 4C: 8-wind arrow glyph for the pursue bar ("Heading ↗"); absent when no heading. */
  headingArrow?: string;
  /** Phase 4C: battery chip text ("8% — regroup"); absent when no battery data. */
  batteryLabel?: string;
  /** Peer low-power flag (#5): sharer is in battery-saver mode — shows a "Low Power" cue next to battery. */
  lowPower?: boolean;
  /** Phase 4C: share-window countdown ("sharing ends in Nm"); absent when no expiry. */
  windowLabel?: string;
}

/**
 * OfflineMap — M6 offline map via WebView (lowest native risk: react-native-webview
 * is already a dep, no native maps module added).
 *
 * The WebView hosts MapLibre GL JS. The runtime (MapLibre's script + stylesheet
 * and the PMTiles UMD) is VENDORED INTO THE APP and inlined into the document by
 * lib/mapDocument.ts — it used to come from unpkg.com on every map open, so the
 * map now starts with no network and no third-party origin at all. Meeting-point
 * pins (F4 coords) are passed RN -> WebView via postMessage and rendered as
 * markers.
 *
 * OFFLINE-HONEST: vendoring the runtime does NOT make the map work offline on its
 * own — TILES are a separate problem. A festival with an offline PMTiles archive
 * cached to device (lib/basemapCache.ts) now renders a fully interactive map with
 * zero network. Every other festival still needs signal for its OpenStreetMap
 * raster tiles, so when we are offline WITHOUT a cached archive we DO NOT show a
 * blank WebView with pins floating on nothing: `canRenderMap` (below) keeps us on
 * the graceful fallback list of the same pins + the honest copy "map needs the
 * festival downloaded for offline". This component never implies a live map is
 * available with no signal.
 *
 * TRUE-OFFLINE TODO (F5): the MapLibre half is done; what remains is the TILE
 * ARCHIVE. Only a festival whose mapConfig carries an `offlineBasemap.pmtilesUrl`
 * can be cached, and only after one online open. Getting an archive to every
 * festival (authoring/hosting the .pmtiles, plus a "download this festival" flow)
 * is still open. Until then the fallback list is the offline path for festivals
 * with no archive.
 */

// Origins the inline map document is allowed to load/navigate to. The page is
// served as inline HTML (about:blank origin) and, now that the MapLibre runtime
// is vendored into the app, pulls nothing but the OpenFreeMap basemap.
// Narrowed off the old ['*'] so the WebView can't be navigated to an arbitrary
// attacker origin (security-review H3 / I4).
const MAP_ORIGIN_WHITELIST = [
  'about:',
  `https://${OPENFREEMAP_HOST}`,
];

/**
 * Default-DENY navigation guard FACTORY. Allows the inline document's own load
 * (about:blank / data:) and resource loads from the map's CDN + tile hosts;
 * blocks every other origin so an injected payload cannot redirect the WebView
 * off to an attacker host. The map never legitimately navigates elsewhere.
 *
 * Phase 3A: `extraHost` is the ONE additional https host permitted — the current
 * festival's PMTiles archive host (config-driven, validated https upstream).
 * Passing it through the closure keeps the allowlist exactly as wide as the
 * active festival needs and no wider; with no offline basemap it's null and the
 * guard is byte-for-byte the prior behaviour.
 *
 * `file://` is always rejected: a saved archive reaches the document as byte ranges over the bridge.
 */
function makeShouldStartLoad(extraHost: string | string[] | null) {
  return function onShouldStartLoadWithRequest(req: ShouldStartLoadRequest): boolean {
    const url = req.url || '';
    // The inline HTML document itself (no real origin) + data URIs MapLibre uses.
    if (url === 'about:blank' || url.startsWith('about:') || url.startsWith('data:') || url.startsWith('blob:')) {
      return true;
    }
    if (url.startsWith('file://')) return false;
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      return false;
    }
    return isAllowedMapHost(host, extraHost);
  };
}

// With no GPS fix this long after the watch starts, say the signal is weak
// (the watch stays alive, so a late fix still turns location on).
const NO_FIX_TIMEOUT_MS = 15_000;

/** One identity for "no SOS", so the memos and effects keyed on the list do not re-run each render. */
const NO_SOS: SosEntry[] = [];

/** The user's own fix with its error radius in metres, kept together so they come from one reading. */
type SelfFix = Coord & { accuracyM: number | null };

/** One row of the offline fallback list. */
type FallbackRow =
  | { kind: 'sos'; sos: SosEntry }
  | { kind: 'peer'; pin: LivePin }
  | { kind: 'point'; pin: Pin }
  | { kind: 'uncoorded'; point: CrewMeetingPoint }
  | { kind: 'place'; pin: Pin; sub?: string; glyph: boolean }
  | { kind: 'zone'; id: string; label: string; color: string };

interface FallbackSection {
  title: string;
  data: FallbackRow[];
}

interface OfflineMapProps {
  meetingPoints: CrewMeetingPoint[];
  /** Live crew peers currently sharing (ephemeral; from liveLocationStore). */
  peers?: PeerLocation[];
  /**
   * All currently-active crew SOS (newest first), from the store's
   * `activeSosList`. A marker is rendered for EACH entry (each framed once on
   * first appearance). The admin editor omits it.
   */
  activeSosList?: SosEntry[];
  /**
   * Tap-to-create: fired when the user long-presses the interactive map, with
   * the pressed coordinate. The screen wires this to the existing meeting-point
   * create flow (prefilled with these coords). Omit to disable the affordance.
   */
  onMapPress?: (coord: { latitude: number; longitude: number }) => void;
  /**
   * Current festival carrying `mapConfig` (amenities + camera) and, when the
   * caller folds in the store's separate `stages` array, `stages[]`. Omitted/null
   * keeps the original behaviour + "not mapped yet" fallback. Backward-compatible.
   */
  festival?: (Festival & { stages?: Stage[] }) | null;
  /**
   * Authoring mode for the admin map editor (Phase D). 'off' (default) is the
   * normal crew-map behaviour. 'stage' / 'amenity' tint the map cursor so the
   * admin knows the next placement tap will set a stage location or drop an
   * amenity. Any mode but 'off' also arms placement; the tap flows through
   * `onMapPress` (the existing placement/`map-longpress` path).
   */
  authoringMode?: AuthoringMode;
  /**
   * In-progress authoring vertices/corners (Phase 4A/4B). While the admin draws a
   * zone or places the 4 site-plan corners, each tapped point is pushed here so the
   * WebView renders a small dot at it — giving per-tap feedback BELOW the threshold
   * where the polygon/overlay can render (a 1–2-vertex zone or a 1–3-corner site
   * plan otherwise shows nothing on the map). Omitted/empty in normal crew use — no
   * dots drawn. Backward-compatible.
   */
  draftPoints?: { latitude: number; longitude: number }[];
  /**
   * Extra lift for the floating controls (add meeting point, recenter) when
   * something the map cannot see overlays its bottom edge, such as the iOS
   * native tab bar. Keeps them stacked above the caller's own SOS FAB.
   */
  bottomInset?: number;
  /** A stage pin id to fly to and open once the map is up (the Map tab's `focusStage`). */
  focusPinId?: string | null;
  /** Called once after `focusPinId` was handled, so the caller can clear its param. */
  onFocusHandled?: () => void;
  /** Shows "Set as meeting point" on the place card. Omit for guests and the admin editor. */
  onSetMeetingPoint?: (place: MapPlace) => void;
}

/** An SOS entry carries a usable fix, so its row can open the offline compass. */
/** "Looking for you" in the pursue bar: one push to the crewmate being pursued, as on the compass. */
function PursueNudge({ crewId, userId, name }: { crewId: string; userId: string; name: string }) {
  const styles = useStyles();
  const { send, status, message } = useNudge(crewId, userId, name);
  // Not a live region: TalkBack would also read the hint each time it comes back.
  useAnnounce(message);
  const disabled = status === 'sending' || status === 'sent';
  return (
    <>
      <AppPressable
        onPress={() => void send()}
        disabled={disabled}
        style={[styles.pursueTap, disabled ? styles.pursueTapDisabled : null]}
        accessibilityRole="button"
        accessibilityLabel={FIND_FRIEND_COPY.nudgeA11y(name)}
        accessibilityState={{ disabled }}
      >
        <Text style={styles.pursueEnable} maxFontSizeMultiplier={1.4}>
          {FIND_FRIEND_COPY.nudge}
        </Text>
      </AppPressable>
      {/* The result replaces the hint, so the bar does not cover more of the map after a tap. */}
      <Text
        style={[styles.pursueLabel, styles.pursueNote]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        accessibilityRole={status === 'error' ? 'alert' : undefined}
      >
        {message ?? FIND_FRIEND_COPY.nudgeHint(name)}
      </Text>
    </>
  );
}

function sosHasFix(s: SosEntry): boolean {
  return !!s.position && Number.isFinite(s.position.lat) && Number.isFinite(s.position.lng);
}

/** The add button's sign: the meeting flag, or a cross while the next tap places the point. */
function DropPinIcon({ placing, size, color }: { placing: boolean; size: number; color: string }) {
  if (placing) return <Ionicons name="close" size={size} color={color} />;
  return <FestieIcon name="meet" size={size} color={color} />;
}

export default function OfflineMap({
  meetingPoints,
  peers,
  activeSosList: sosList = NO_SOS,
  onMapPress,
  festival = null,
  authoringMode = 'off',
  draftPoints,
  bottomInset = 0,
  focusPinId = null,
  onFocusHandled,
  onSetMeetingPoint,
}: OfflineMapProps) {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const bottomPad = useListBottomInset();
  const chipScroll = useScrollMore();
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  // App-wide connectivity, driven from NetInfo by the root OfflineBanner. Used
  // only to decide whether a basemap is reachable at all (see canRenderMap).
  const offlineMode = useUIStore((s) => s.offlineMode);
  const theme = useUIStore((s) => s.theme);
  // react-native-webview 14 types the class as WebView<P = undefined>, which
  // collapses its props to `never`; pass `object` here and on the JSX tag.
  const webRef = useRef<WebView<object>>(null);
  const screenRef = useRef<HostInstance>(null);
  // A "find me" tap waiting for the first GPS fix from the shared watch.
  const [pendingRecenter, setPendingRecenter] = useState(false);
  // Metres from the festival when Find me lands on a fix far outside the grounds.
  const [farNoticeM, setFarNoticeM] = useState<number | null>(null);
  // Placement mode: when on, the next single map tap drops a meeting point at
  // that coord (replaces the unreliable long-press/contextmenu gesture). The
  // WebView confirms the actual on/off state back via the 'placement' message.
  const [placing, setPlacing] = useState(false);

  // ── Pursue / filter / nearest state (Phase 2B) ─────────────────────────────
  // The user's own GPS fix (expo-location watch), powering pursuit + nearest-X.
  const [rawSelfCoord, setSelfCoord] = useState<SelfFix | null>(null);
  // Set when the app backgrounds: the old fix stays as the dot but is not used for Nearest, ETAs or distances.
  const [selfStale, setSelfStale] = useState(false);
  const selfCoord = selfStale ? null : rawSelfCoord;
  const [geoState, setGeoState] = useState<GeoState>('idle');
  // The current pursue target id ('peer:<uid>' | 'sos:<uid>' | 'amenity:<id>')
  // plus a captured label/coord. Peer/SOS targets re-resolve to live coords below.
  const [pursue, setPursue] = useState<PursueTarget | null>(null);
  // The one amenity type the chip row draws besides first aid.
  const [chosenAmenity, setChosenAmenity] = useState<AmenityType | null>(null);
  // The open place card. It shares the top slot with the pursue bar: opening one clears the other.
  // `swap`: this card replaced an open one, so it only fades in.
  const [place, setPlace] = useState<(MapPlace & { swap: boolean }) | null>(null);
  const reduceMotion = useReduceMotion();
  const haptics = useHaptics();
  // Counts the cards opened. It keys the top slot, so every opened card reports its own height once it is laid out.
  const [cardSeq, setCardSeq] = useState(0);
  // A Nearest tap waiting for the first GPS fix, and the "none mapped" notice.
  const [pendingNearest, setPendingNearest] = useState<AmenityType | null>(null);
  const [nearestNotice, setNearestNotice] = useState<{ kind: 'missing'; type: AmenityType } | null>(null);
  // Place cards and Nearest are crew-map only: never while authoring or placing,
  // so a pin tap still reaches the placement click.
  const interactive = authoringMode === 'off' && !placing;
  // Only the organizer editor passes draft points. `authoringMode` cannot tell: it is 'off' there between two targets.
  const inEditor = draftPoints !== undefined;
  // An archived festival has nothing left on site, so its map shows places but leads to none of them.
  const readOnly = useFestivalReadOnly() && !inEditor;
  // The map has left the festival's own view, as the WebView reports it.
  const [cameraAway, setCameraAway] = useState(false);
  // People pinch or double-tap to zoom; an organizer places pins precisely and a screen reader user cannot pinch.
  const zoomButtons = useScreenReaderEnabled() || inEditor;

  const pins = useMemo(() => extractMeetingPointPins(meetingPoints), [meetingPoints]);
  // Stage + amenity pins from the festival's map data (Phase A/B contract).
  // `placedStages` leaves out stages whose spot is not known yet: `stagePins` holds one group pin for those.
  const groupColor = t.colors.border.default;
  const { stagePins, placedStages } = useMemo(() => {
    const all = extractStagePins(festival);
    if (inEditor) return { stagePins: all, placedStages: all };
    const { placed, groups } = groupStagePins(all);
    return { stagePins: [...placed, ...groups.map((g) => ({ ...g, color: groupColor }))], placedStages: placed };
  }, [festival, inEditor, groupColor]);
  const amenityPins = useMemo(() => extractAmenityPins(festival?.mapConfig), [festival]);
  // Zone polygons (Phase 4A): filled translucent areas drawn UNDER the markers.
  const zones = useMemo(() => extractZones(festival?.mapConfig), [festival]);
  // Site-plan raster overlay (Phase 4B): the organizer's georeferenced paper map.
  const siteplan = useMemo(() => extractSiteplan(festival?.mapConfig), [festival]);
  const hasStages = stagePins.length > 0;
  const hasAmenities = amenityPins.length > 0;
  const hasZones = zones.length > 0;
  const hasSiteplan = !!siteplan;

  // The full `amenityPins` still feeds the camera and the Nearest search, so Nearest finds a type that is not drawn.
  const aboutPin = mapPlaceRef(place, pursue?.id);
  const keepAmenityId = aboutPin?.kind === 'amenity' ? aboutPin.id : null;
  const drawnAmenityPins = useMemo(
    () => amenitiesToDraw(amenityPins, { chosen: chosenAmenity, keepId: keepAmenityId, all: inEditor }),
    [amenityPins, chosenAmenity, keepAmenityId, inEditor],
  );

  // Resolve stage + amenity pins into WebView markers, attaching icon + color
  // from the shared source so the inline document carries no category logic.
  const mapMarkers = useMemo<MapMarker[]>(() => {
    const out: MapMarker[] = [];
    for (const s of stagePins) {
      out.push({
        id: s.id,
        kind: 'stage',
        label: s.label,
        latitude: s.latitude,
        longitude: s.longitude,
        color: s.color || colors.accent.aqua,
        ...(s.memberIds ? { group: true as const } : {}),
      });
    }
    for (const a of drawnAmenityPins) {
      out.push({
        id: a.id,
        kind: 'amenity',
        label: a.label,
        latitude: a.latitude,
        longitude: a.longitude,
        color: amenityGlyph(a.amenityType).color,
        icon: amenityIconPath(a.amenityType),
        amenityType: a.amenityType,
      });
    }
    return out;
  }, [stagePins, drawnAmenityPins]);

  // Zone centroids feed the camera fallback as pseudo-pins so a zones-only
  // festival still centres on its grounds (explicit config bounds/center win).
  const zonePins = useMemo(() => zoneCentroidPins(zones), [zones]);

  // Initial camera: festival map-config (bounds/center) → static pins → centroid.
  const staticPins = useMemo(
    () => [...pins, ...stagePins, ...amenityPins, ...zonePins],
    [pins, stagePins, amenityPins, zonePins],
  );
  const camera = useMemo(() => {
    const picked = pickFestivalCamera(festival, staticPins);
    // Bounds an organizer set are the grounds, so zooming out stops near them. Bounds drawn around the pins are
    // only a guess, and the editor must be able to find the site.
    return { ...picked, limitZoomOut: !inEditor && picked.bounds === festival?.mapConfig?.bounds };
  }, [festival, staticPins, inEditor]);
  const center = camera.center;

  const hasLive = (peers?.length ?? 0) > 0 || sosList.length > 0;

  // Live peer + SOS markers pushed into the WebView (and listed in the fallback).
  // `now` ticks via useNow so staleness recomputes without an impure Date.now()
  // in the memo factory (react-hooks/purity).
  const now = useNow();
  const livePins = useMemo<LivePin[]>(() => {
    const items: LivePin[] = [];
    for (const p of peers ?? []) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
      const age = formatStaleness(p.serverAt).replace(/^as of /, '');
      const stale = isPeerStale(p.serverAt, now);
      // Phase 4C: heading caret + battery + share-window. All formatted on the RN
      // side (shared pure helpers) and passed as plain strings/number so the
      // WebView document never computes them. Suppressed for stale peers.
      const arrow = stale ? null : headingToArrow(p.heading);
      const battery = stale ? null : formatBatteryLabel(p.battery);
      // Peer low-power flag (#5): only cue a live (non-stale) peer in battery-saver mode.
      const lowPower = stale ? false : p.lowPower === true;
      const windowLabel = stale ? null : formatShareWindow(p.expiresAt, now);
      const near = nearStageName({ latitude: p.lat, longitude: p.lng }, placedStages);
      const base = stale ? `last seen ${age}` : `live · ${age}`;
      items.push({
        id: `peer:${p.userId}`,
        label: p.username || 'Crew member',
        sublabel: near ? `${base} · ${FIND_FRIEND_COPY.nearStage(near)}` : base,
        initial: getInitials(p.username ?? '') || '?',
        latitude: p.lat,
        longitude: p.lng,
        kind: 'peer',
        stale,
        age,
        ...(arrow && typeof p.heading === 'number' ? { heading: p.heading, headingArrow: arrow } : {}),
        ...(battery ? { batteryLabel: battery } : {}),
        ...(lowPower ? { lowPower: true } : {}),
        ...(windowLabel ? { windowLabel } : {}),
      });
    }
    for (const s of sosList) {
      if (s.position && Number.isFinite(s.position.lat) && Number.isFinite(s.position.lng)) {
        items.push({
          id: `sos:${s.userId}`,
          label: `${s.username} — SOS`,
          sublabel: s.message || 'Needs help',
          initial: '!',
          latitude: s.position.lat,
          longitude: s.position.lng,
          kind: 'sos',
        });
      }
    }
    return items;
  }, [peers, sosList, now, placedStages]);

  // Meeting points present but without coords — listed so they're never lost,
  // even though they can't be plotted.
  const uncoordedPoints = useMemo(
    () =>
      (meetingPoints ?? []).filter(
        (p) => p && p.active !== false && !(Number.isFinite(p.latitude) && Number.isFinite(p.longitude)),
      ),
    [meetingPoints],
  );

  // Resolve the pursue target's LIVE coord: peer/SOS targets track the latest
  // position from props (so the arrow follows them); a nearest-amenity target is
  // static. Null when the target vanished (peer stopped sharing) → overlay clears.
  const liveTarget = useMemo(() => resolvePursueTarget(pursue, peers ?? [], sosList), [pursue, peers, sosList]);

  // Pursuit bundle (bearing + distance + compass + ETA) self → target.
  const pursuit = useMemo(
    () => (selfCoord && liveTarget ? buildPursuit(selfCoord, liveTarget.coord) : null),
    [selfCoord, liveTarget],
  );
  const pursueIsSos = !!liveTarget && liveTarget.id.startsWith('sos:');
  // Say who the bar points at once, when it opens. The distance is not announced: it changes every fix.
  const pursueId = pursue?.id;
  const pursueName = pursue?.label;
  useEffect(() => {
    if (pursueId && pursueName) void AccessibilityInfo.announceForAccessibility(`Showing the way to ${pursueName}`);
  }, [pursueId, pursueName]);
  // A cleared SOS ends its way: its bar is gone, and a target left behind would swallow the next Android Back.
  useEffect(() => {
    if (!pursue?.id.startsWith('sos:') || sosList.some((s) => `sos:${s.userId}` === pursue.id)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- drops the target once its SOS is cleared
    setPursue(null);
  }, [pursue, sosList]);
  // A peer target that stopped sharing: say so rather than dropping the bar in silence.
  const peerGoneName = pursue && !liveTarget && pursue.id.startsWith('peer:') ? pursue.label : null;
  // A stale peer keeps its bar, but the bar must not read as live while the marker says "as of 12m ago".
  const pursuedPeer = liveTarget?.id.startsWith('peer:')
    ? (peers ?? []).find((x) => `peer:${x.userId}` === liveTarget.id)
    : undefined;
  const staleNote = pursuedPeer && isPeerStale(pursuedPeer.serverAt, now) ? formatStaleness(pursuedPeer.serverAt) : '';
  // The peer detail the marker popup used to carry. The pins already leave these out for a stale peer.
  const pursuedPin = pursuedPeer ? livePins.find((x) => x.id === liveTarget?.id) : undefined;
  const peerDetail = pursuedPin
    ? [
        pursuedPin.headingArrow ? `Heading ${pursuedPin.headingArrow}` : '',
        pursuedPin.batteryLabel ? `Battery ${pursuedPin.batteryLabel}` : '',
        pursuedPin.lowPower ? 'Low power' : '',
        pursuedPin.windowLabel ?? '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  // Continuous GPS watch (expo-location) keeping `selfCoord` fresh as the user
  // moves so the arrow + ETA recompute live. Permission denial is non-destructive.
  const watchSubRef = useRef<Location.LocationSubscription | null>(null);
  // Set while the permission prompt or watch start is in flight, so a second tap
  // cannot start (and leak) a second watch.
  const startingRef = useRef(false);
  // True once the user asked for a fix (Find me, Nearest, pursue) and has not been refused. It brings the
  // watch back on focus or when the app returns, with the last known fix shown at once.
  const wantsLocationRef = useRef(false);
  // False while the tab is blurred, so a start still in flight cannot attach a watch to a hidden screen.
  const focusedRef = useRef(true);
  // True once the watch itself delivered a fix, so a late last-known seed never overwrites it.
  const watchFixRef = useRef(false);
  const noFixTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearNoFixTimer = useCallback(() => {
    if (noFixTimerRef.current) clearTimeout(noFixTimerRef.current);
    noFixTimerRef.current = null;
  }, []);
  // Weak signal, not refusal: keep the watch, and never override a fix that already arrived.
  const markUnavailable = useCallback(() => setGeoState((s) => (s === 'on' ? s : 'unavailable')), []);
  // Why 'denied' is showing: Settings is the only fix for a hard block or Location Services off.
  const [settingsOnly, setSettingsOnly] = useState(false);
  const [servicesOff, setServicesOff] = useState(false);
  // `auto` is a resume (map focus, app returns): it never shows the permission prompt.
  const liveNow = useCallback(() => canAttachWatch({ focused: focusedRef.current, appState: AppState.currentState }), []);
  const enableLocation = useCallback(async (auto = false) => {
    if (watchSubRef.current || startingRef.current) return; // already watching
    startingRef.current = true;
    wantsLocationRef.current = true;
    watchFixRef.current = false;
    setGeoState('locating');
    setServicesOff(false);
    try {
      const { status, canAskAgain } = await foregroundPermission(auto, {
        get: Location.getForegroundPermissionsAsync,
        request: Location.requestForegroundPermissionsAsync,
      });
      if (auto && status !== 'granted') {
        setGeoState((g) => (g === 'denied' ? g : 'idle'));
        // Nothing will finish a pending Find me or Nearest tap: drop it so no "Finding you…" sticks.
        setPendingRecenter(false);
        setPendingNearest(null);
        setFarNoticeM(null);
        return;
      }
      if (status !== 'granted') {
        wantsLocationRef.current = false;
        setSettingsOnly(!canAskAgain);
        setGeoState('denied');
        return;
      }
      setSettingsOnly(false);
      // Only focus is checked here: the OS permission dialog itself backgrounds the app on Android.
      if (!focusedRef.current) {
        setGeoState('idle');
        return;
      }
      // Device Location Services off: a watch would only time out, so ask the user to turn it on now.
      if (!(await Location.hasServicesEnabledAsync())) {
        wantsLocationRef.current = false;
        setServicesOff(true);
        setGeoState('denied');
        return;
      }
      if (!liveNow()) {
        setGeoState((g) => (g === 'denied' ? g : 'idle'));
        return;
      }
      // Show the OS's recent fix at once (indoors a cold GPS fix can take the full
      // timeout); the watch below refines it and wins as soon as it delivers.
      void Location.getLastKnownPositionAsync({ maxAge: RECENT_FIX_MS })
        .then((pos) => {
          if (!pos || watchFixRef.current || !liveNow()) return;
          const { latitude, longitude, accuracy } = pos.coords;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
          setSelfCoord({ latitude, longitude, accuracyM: accuracy });
          setSelfStale(false);
          setGeoState('on');
        })
        .catch((err) => console.warn('OfflineMap last known fix', err));
      // Festival low-power mode (F-battery): trade GPS freshness for battery —
      // Balanced accuracy + a slower 10s tick instead of High/4s. The pursue
      // arrow just updates less often; nothing else about the feature changes.
      const sub = await Location.watchPositionAsync(
        lowPowerMode
          ? { accuracy: Location.Accuracy.Balanced, distanceInterval: 3, timeInterval: 10000 }
          : { accuracy: Location.Accuracy.High, distanceInterval: 3, timeInterval: 4000 },
        (pos) => {
          const { latitude, longitude, accuracy } = pos.coords;
          if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
            watchFixRef.current = true;
            clearNoFixTimer();
            setSelfCoord({ latitude, longitude, accuracyM: accuracy });
            setSelfStale(false);
            setGeoState('on');
          }
        },
        (reason) => {
          console.warn('OfflineMap location watch', reason);
          markUnavailable();
        },
      );
      if (!liveNow()) {
        sub.remove();
        setGeoState((g) => (g === 'denied' ? g : 'idle'));
        return;
      }
      watchSubRef.current = sub;
      clearNoFixTimer();
      noFixTimerRef.current = setTimeout(() => {
        noFixTimerRef.current = null;
        markUnavailable();
      }, NO_FIX_TIMEOUT_MS);
    } catch (err) {
      console.warn('OfflineMap location start', err);
      markUnavailable();
    } finally {
      startingRef.current = false;
    }
  }, [lowPowerMode, clearNoFixTimer, markUnavailable, liveNow]);
  const retryLocation = useCallback(() => {
    watchSubRef.current?.remove();
    watchSubRef.current = null;
    clearNoFixTimer();
    void enableLocation();
  }, [clearNoFixTimer, enableLocation]);
  // Android has a system dialog that switches device location on; elsewhere (or if it fails) open Settings.
  const openLocationSettings = useCallback(() => {
    if (servicesOff && Platform.OS === 'android') {
      Location.enableNetworkProviderAsync().then(retryLocation, () => void Linking.openSettings());
      return;
    }
    void Linking.openSettings();
  }, [servicesOff, retryLocation]);
  // Every no-fix line's tap: retry after a refusal or weak signal, else start.
  const locate = useCallback(() => {
    if (geoState === 'unavailable' || geoState === 'denied') retryLocation();
    else void enableLocation();
  }, [geoState, retryLocation, enableLocation]);
  useEffect(() => {
    return () => {
      watchSubRef.current?.remove();
      watchSubRef.current = null;
      clearNoFixTimer();
    };
  }, [clearNoFixTimer]);
  // The tab stays mounted, so stop GPS when the screen loses focus. On return, resume
  // if the user asked for a fix or a pursue target still needs live position.
  const pursueActiveRef = useRef(false);
  useEffect(() => {
    pursueActiveRef.current = pursue !== null;
  }, [pursue]);
  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      if (shouldResume({ focused: true, appState: AppState.currentState, wantsLocation: wantsLocationRef.current || pursueActiveRef.current })) {
        void enableLocation(true);
      }
      return () => {
        focusedRef.current = false;
        watchSubRef.current?.remove();
        watchSubRef.current = null;
        clearNoFixTimer();
        setGeoState((g) => (g === 'denied' ? g : 'idle'));
        // The last fix goes stale once the watch stops: drop it so Find me,
        // Nearest and the walk ETAs ask for a fresh one instead of using it.
        setSelfCoord(null);
        // Nothing runs to finish these taps any more: drop them so no "Finding you…" sticks.
        setPendingRecenter(false);
        setPendingNearest(null);
        setFarNoticeM(null);
      };
    }, [enableLocation, clearNoFixTimer]),
  );

  // A backgrounded app keeps a foreground watch alive, so stop it there and resume on return.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const action = appStateAction(next);
      if (action === 'stop') {
        watchSubRef.current?.remove();
        watchSubRef.current = null;
        clearNoFixTimer();
        setSelfStale(true);
        setGeoState((g) => (g === 'denied' ? g : 'idle'));
        return;
      }
      if (action === 'resume' && shouldResume({ focused: focusedRef.current, appState: next, wantsLocation: wantsLocationRef.current || pursueActiveRef.current })) {
        void enableLocation(true);
      }
    });
    return () => sub.remove();
  }, [enableLocation, clearNoFixTimer]);

  // Frame a point. `__festieFlyTo` only exists once the map is up; the `&&` guard
  // no-ops otherwise, and webRef is null while the fallback list shows. Only
  // numbers that passed Number.isFinite are spliced in. `home`: the point is the festival's own view.
  const flyTo = useCallback((longitude: number, latitude: number, zoom: number, home = false) => {
    if (!webRef.current || !Number.isFinite(longitude) || !Number.isFinite(latitude)) return;
    webRef.current.injectJavaScript(
      `window.__festieFlyTo && window.__festieFlyTo(${longitude}, ${latitude}, ${zoom}, ${home}); true;`,
    );
  }, []);

  const setPlacement = useCallback((on: boolean) => {
    setPlacing(on);
    webRef.current?.injectJavaScript(`window.__festieSetPlacement && window.__festieSetPlacement(${on}); true;`);
  }, []);

  // "Nearest X": searches the FULL amenity set (ignores what is drawn). With no
  // fix it finds you first, and the effect below finishes the same tap.
  const runNearest = useCallback(
    (type: AmenityType) => {
      const step = nearestStep(type, amenityPins, selfCoord);
      if (step.kind === 'missing') {
        setPendingNearest(null);
        setNearestNotice({ kind: 'missing', type });
        return;
      }
      if (step.kind === 'need-fix') {
        setNearestNotice(null);
        // Clear a waiting Find me at the tap. Once the fix lands it is too late: both effects run in that render.
        setPendingRecenter(false);
        setPendingNearest(type);
        locate();
        return;
      }
      setPendingNearest(null);
      setNearestNotice(null);
      setPlace(null);
      setPursue(nearestTarget(step));
      flyTo(step.pin.longitude, step.pin.latitude, 16);
    },
    [amenityPins, selfCoord, locate, flyTo],
  );
  useEffect(() => {
    if (!selfCoord || !pendingNearest) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- replays the pending Nearest request once a GPS fix arrives
    runNearest(pendingNearest);
  }, [selfCoord, pendingNearest, runNearest]);

  const allPins = useMemo(() => [...pins, ...stagePins, ...amenityPins], [pins, stagePins, amenityPins]);
  const selectPin = useCallback((pin: Pin) => {
    setPlace((open) => ({ ...placeFromPin(pin), swap: open !== null }));
    setCardSeq((n) => n + 1);
    setPursue(null);
    setNearestNotice(null);
    setPendingNearest(null);
    setPendingRecenter(false);
  }, []);
  // Close a card whose pin is no longer mapped (deleted, coords removed, crew or
  // festival changed), and refresh it when the pin was renamed or moved.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the card is a copy of its pin, so a live change must reach it
    setPlace((open) => {
      const pin = open && findMapPin(open.kind, open.id, allPins);
      return open && pin ? { ...placeFromPin(pin), swap: open.swap } : null;
    });
  }, [allPins]);
  // Leaving the interactive map (authoring, placing) or switching festival drops the card and any Nearest.
  // Coming back must not: a chip tap ends placement and leaves its answer in the same update.
  // Only a festival switch ends the way too: its target can be a place of the old festival.
  const festivalId = festival?.id;
  useEffect(() => {
    if (interactive) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leaving the interactive map drops the card and pending Nearest
    setPlace(null);
    setPendingNearest(null);
    setPendingRecenter(false);
    setNearestNotice(null);
  }, [interactive]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a festival change drops the card, the way, pending Nearest and the chosen type
    setPlace(null);
    setPursue(null);
    setChosenAmenity(null);
    setPendingNearest(null);
    setPendingRecenter(false);
    setNearestNotice(null);
  }, [festivalId]);

  // The card and bar sit outside the map's accessibility tree, so closing one would leave screen-reader
  // focus on nothing. Hand it back to the map's own view, as web does. findNodeHandle throws on the WebView's ref,
  // which is a plain object of methods.
  const returnFocusToMap = useCallback(() => {
    const node = findNodeHandle(screenRef.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);
  const closePlace = useCallback(() => {
    setPlace(null);
    returnFocusToMap();
  }, [returnFocusToMap]);
  const closePursue = useCallback(() => {
    // A Nearest route chose its type, so ending it clears the type. Any other route leaves the choice alone.
    if (pursue?.id.startsWith('amenity:')) setChosenAmenity(null);
    setPursue(null);
    returnFocusToMap();
  }, [pursue, returnFocusToMap]);

  const chipTypes = useMemo(() => amenityChipTypes(amenityPins, { readOnly }), [amenityPins, readOnly]);
  const findsNearest = (type: AmenityType) => !readOnly && NEAREST_AMENITY_TYPES.includes(type);
  const chooseAmenity = (type: AmenityType) => {
    const mapped = amenityPins.some((p) => p.amenityType === type);
    // A Nearest chip can stay chosen after its route ended, so a second tap starts the route again instead of clearing it.
    const keep = findsNearest(type) || pursue !== null || pendingNearest !== null;
    setChosenAmenity(mapped ? nextAmenityType(chosenAmenity, type, keep) : null);
    setNearestNotice(null);
    if (findsNearest(type)) {
      if (placing) setPlacement(false); // the slot shows a Nearest answer only on the interactive map
      runNearest(type);
    } else setPendingNearest(null); // the last tap wins over a Nearest tap still waiting for a fix
  };

  // Phase 3A: choose the basemap style + the (optional) PMTiles host for this
  // festival. A festival with NO offline basemap yields the unchanged online OSM
  // raster style + a null host — exactly today's behaviour (graceful fallback).
  const remoteBasemapHost = useMemo(() => pmtilesHost(festival?.mapConfig), [festival]);

  // Phase 3B: the festival's configured (remote, https) PMTiles URL, if any. Used
  // both as the cache source and as the fallback when caching is unavailable.
  const remotePmtilesUrl = useMemo(
    () => (hasOfflineBasemap(festival?.mapConfig) ? festival!.mapConfig!.offlineBasemap!.pmtilesUrl : null),
    [festival],
  );
  const basemapAttribution = useMemo(
    () => (hasOfflineBasemap(festival?.mapConfig) ? festival?.mapConfig?.offlineBasemap?.attribution : undefined),
    [festival],
  );

  // Phase 3B native cache: once a festival with an offline basemap opens, download
  // the .pmtiles to app cache ONCE (idempotent) and point the WebView at the local
  // file:// so subsequent opens render with zero network. On failure we keep the
  // REMOTE https URL (Phase 3A range-fetch path) — additive, never regresses.
  //
  // We store the cached result TAGGED with the URL it was cached for; a switch to
  // a different festival is handled by comparing that tag against the current URL
  // during render (below) — no synchronous reset-in-effect needed.
  // The document reads the archive by byte range over the bridge (see the
  // 'archive-range' message below), not through its file:// URI: WebKit's fetch
  // rejects file://, so on iOS every tile failed and the map drew pins on a blank
  // ground. Keyed by the local URI, which the style's pmtiles:// source names.
  const [cachedBasemap, setCachedBasemap] = useState<{ url: string; uri: string } | null>(null);
  // When the archive is already on disk, hold the WebView until the cache check
  // settles. Starting on the remote archive and swapping documents a moment later
  // left the first open half-drawn.
  const archiveOnDisk = useMemo(
    () => (remotePmtilesUrl ? basemapCacheInfo(remotePmtilesUrl).cached : false),
    [remotePmtilesUrl],
  );
  const [checkedArchiveUrl, setCheckedArchiveUrl] = useState<string | null>(null);
  const waitingForArchive = archiveOnDisk && checkedArchiveUrl !== remotePmtilesUrl;
  useEffect(() => {
    let cancelled = false;
    if (!remotePmtilesUrl) return;
    // The user deleted this download: keep the remote map instead of fetching the archive again.
    if (isBasemapRemoved(remotePmtilesUrl)) return;
    // Same free-space guard as the card's Download button; a refused archive stays remote.
    void checkArchiveSpace(remotePmtilesUrl)
      .then((space) => (space.ok ? ensureBasemapCached(remotePmtilesUrl) : null))
      .then((uri) => {
        if (cancelled) return;
        if (uri) setCachedBasemap({ url: remotePmtilesUrl, uri });
        setCheckedArchiveUrl(remotePmtilesUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [remotePmtilesUrl]);

  // The EFFECTIVE basemap the WebView will read: the local cached file ONLY when
  // it was cached for the CURRENTLY configured URL (so a stale file from another
  // festival never leaks across); else the remote https URL (Phase 3A); else no
  // offline basemap. Derived during render — no effect/setState churn.
  const localArchive =
    cachedBasemap && remotePmtilesUrl && cachedBasemap.url === remotePmtilesUrl ? cachedBasemap : null;
  const localBasemapUri = localArchive?.uri ?? null;
  const usingLocalBasemap = localBasemapUri != null;

  // Can this map actually draw a BASEMAP right now? The MapLibre runtime is
  // vendored, so it always starts — which means a tile-less map would come up
  // blank instead of failing, and MapLibre reports per-source tile failures as
  // routine events we deliberately swallow (see the `sourceId` branch in
  // lib/mapDocument.ts). Offline with no cached archive is therefore the one
  // case the document itself cannot detect, and the exact case the honest
  // fallback copy describes: no network AND no local .pmtiles = provably no
  // basemap, so stay on the pin list rather than render pins on an empty
  // canvas. Not a failure latch — reconnecting flips this back and retries.
  const canRenderMap = usingLocalBasemap || !offlineMode;
  const mapStyle = useMemo(() => {
    if (usingLocalBasemap && localBasemapUri) {
      // Local file:// archive — build the vector style directly off the local URI
      // via the SAME shared style builder (single source of truth).
      return pmtilesVectorStyle(localBasemapUri, basemapAttribution, theme);
    }
    // Remote https basemap (Phase 3A), or the themed online OpenFreeMap style.
    return pickMapStyle(festival?.mapConfig, theme);
  }, [usingLocalBasemap, localBasemapUri, basemapAttribution, festival, theme]);

  // The remote host is permitted in the CSP/allowlist ONLY while we're still
  // reading the remote archive. Once the local copy is in use, no remote origin
  // is needed (and isn't added) — the map reads byte ranges of the saved file.
  const offlineBasemapHost = usingLocalBasemap ? null : remoteBasemapHost;

  // Phase 4B: the host of the configured site-plan image, if any. Threaded into
  // the CSP img-src + the navigation allowlist so the raster can load while
  // keeping default-deny (EXACTLY this one https origin, no wildcard). Null when
  // the festival has no site plan — CSP/allowlist byte-for-byte as before.
  const siteplanImageHost = useMemo(() => {
    if (!siteplan) return null;
    try {
      return new URL(siteplan.imageUrl).hostname;
    } catch {
      return null;
    }
  }, [siteplan]);

  // The HTML doc carries NO pin data — only the numeric center, the chosen
  // basemap style, and the site-plan image host (for the CSP) — so it rebuilds
  // only when those change (pins/zones/siteplan data flow in via injectJavaScript).
  const docKey = mapCenterKey(festival, center);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- docKey stands in for center, so a pin that moves the pins' box does not reload the page
  const docCenter = useMemo(() => center, [docKey]);
  const { fontScale } = useWindowDimensions();
  const html = useMemo(
    () =>
      buildMapHtml(
        docCenter,
        mapStyle,
        offlineBasemapHost,
        siteplanImageHost,
        theme,
        localArchive ? { url: localArchive.uri } : null,
        Math.min(fontScale, MAX_FONT_SCALE),
      ),
    [docCenter, mapStyle, offlineBasemapHost, siteplanImageHost, theme, localArchive, fontScale],
  );

  // Navigation guard + origin whitelist, widened by EXACTLY the festival's
  // PMTiles host (remote mode) and/or the site-plan image host — default-deny
  // preserved; only configured origins are ever added. The WebView never needs
  // file access: a saved archive arrives as byte ranges over the bridge.
  const extraHosts = useMemo(
    () => [offlineBasemapHost, siteplanImageHost].filter((h): h is string => !!h),
    [offlineBasemapHost, siteplanImageHost],
  );
  const shouldStartLoad = useMemo(() => makeShouldStartLoad(extraHosts), [extraHosts]);
  const originWhitelist = useMemo(() => {
    const base = [...MAP_ORIGIN_WHITELIST];
    for (const h of extraHosts) base.push(`https://${h}`);
    return base;
  }, [extraHosts]);

  const source = useMemo(() => ({ html }), [html]);

  // 'loading' → WebView mounted, waiting for MapLibre; 'map' → interactive map up;
  // 'fallback' → CDN/offline failure, render the honest list instead. Start in
  // loading whenever there's anything to plot (meeting points, festival map data,
  // OR live markers).
  //
  // P0 authoring deadlock fix: a brand-new festival with no plottable features
  // would otherwise render the fallback list, never mount the WebView, and the
  // authoring inject (which bails on phase !== 'map') could never fire — so a NEW
  // festival could never be mapped. Force the map to mount whenever authoring is
  // armed (authoringMode !== 'off') OR the festival carries a camera (center !=
  // null), so the editor always has a tappable canvas. Crew behaviour is
  // unchanged for truly-unmapped festivals (center is null + authoring 'off').
  const hasAnythingToPlot =
    pins.length > 0 ||
    hasStages ||
    hasAmenities ||
    hasZones ||
    hasSiteplan ||
    hasLive ||
    authoringMode !== 'off' ||
    center != null;
  const [webviewPhase, setPhase] = useState<'loading' | 'map' | 'fallback'>(
    hasAnythingToPlot ? 'loading' : 'fallback',
  );
  // The phase everything below reads. `canRenderMap` is an OVERRIDE, not a state
  // transition: while it is false there is provably no basemap to draw, so the
  // honest list wins no matter what the WebView is doing. Deriving it (rather
  // than latching it into state) means reconnecting, or a cached archive landing,
  // restores the map on the next render with nothing to reset.
  const phase = canRenderMap ? webviewPhase : 'fallback';
  // Bumped on every 'ready'. A rebuilt document (theme or basemap change) reloads while
  // phase stays 'map', so the inject effects key on this to replay into the new page.
  const [docGen, setDocGen] = useState(0);

  // One-shot framing flags. A rebuilt document (theme/archive swap) starts with the
  // default camera, so 'ready' resets them to replay the bounds fit and SOS framing.
  const fitBoundsRef = useRef(false);
  const framedSosRef = useRef<Set<string>>(new Set());

  // The in-flight load timer is replaced by each onLoadStart (the WebView can fire it
  // repeatedly) so timers never stack, and cleared on unmount.
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Remounting the WebView (a new `key`) starts a fresh renderer process. The first WebView of
  // a cold app can stall past the load window or lose its renderer; lib/mapLoadRecovery decides
  // when to remount once and when to show the banner. `recoveryRef` is its state.
  const [webviewKey, setWebviewKey] = useState(0);
  const recoveryRef = useRef(initialRecovery);
  const webviewPhaseRef = useRef(webviewPhase);
  useEffect(() => {
    webviewPhaseRef.current = webviewPhase;
  }, [webviewPhase]);
  const applyRecovery = useCallback((event: RecoveryEvent) => {
    const { state, action } = reduceRecovery(recoveryRef.current, event);
    recoveryRef.current = state;
    if (action === 'remount') {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
      setPhase('loading');
      setWebviewKey((k) => k + 1);
    } else if (action === 'fallback') {
      setPhase('fallback');
    } else if (action === 'reload') {
      setPhase('loading');
    }
  }, []);
  // Every "the WebView did not come up" signal (load error, HTTP error, document init error,
  // lost renderer) lands here.
  const handleLoadFailure = useCallback(() => applyRecovery({ type: 'failure', now: Date.now() }), [applyRecovery]);
  // Clears the latched failure and remounts the WebView (phase 'loading').
  const retryMap = useCallback(() => applyRecovery({ type: 'retry' }), [applyRecovery]);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      let msg: {
        type?: string;
        reason?: string;
        latitude?: number;
        longitude?: number;
        on?: boolean;
        away?: boolean;
        id?: string | number;
        label?: string;
        kind?: string;
        nonce?: string;
        offset?: number;
        length?: number;
      } = {};
      try {
        msg = JSON.parse(e.nativeEvent.data);
      } catch {
        return;
      }
      if (msg.type === 'ready') {
        if (!recoveryRef.current.fellBack) {
          applyRecovery({ type: 'ready', now: Date.now() });
          fitBoundsRef.current = false;
          framedSosRef.current = new Set();
          setPlacing(false);
          setCameraAway(false);
          setPhase('map');
          setDocGen((g) => g + 1);
        }
      } else if (msg.type === 'pursue-select') {
        // A live peer / SOS marker tap. Toggle: re-tapping the same target clears.
        const { id, label, latitude, longitude } = msg;
        if (
          typeof id === 'string' &&
          typeof latitude === 'number' &&
          typeof longitude === 'number' &&
          Number.isFinite(latitude) &&
          Number.isFinite(longitude)
        ) {
          setPlace(null);
          setNearestNotice(null);
          setPendingNearest(null);
          setPendingRecenter(false);
          setPursue((prev) =>
            prev && prev.id === id
              ? null
              : { id, label: label || 'Target', coord: { latitude, longitude } },
          );
        }
      } else if (msg.type === 'place-select') {
        // A stage, amenity or meeting-point tap. The message is untrusted: it only
        // names a pin, and the card shows that pin's store data, never message text.
        const { id, kind } = msg;
        if (!interactive || typeof id !== 'string') return;
        if (kind !== 'meeting-point' && kind !== 'stage' && kind !== 'amenity') return;
        const pin = findMapPin(kind, id, allPins);
        if (pin) {
          haptics.select();
          selectPin(pin);
        }
      } else if (msg.type === 'camera-away') {
        setCameraAway(msg.away === true);
      } else if (msg.type === 'placement') {
        // The WebView confirms the true placement state (it auto-exits after a
        // drop) — mirror it so the toggle button reflects reality. Not while authoring: the
        // editor owns that placement, and Android Back would disarm the page behind its banner.
        if (authoringMode === 'off') setPlacing(!!msg.on);
      } else if (msg.type === 'map-longpress') {
        // Tap-to-create: relay the tapped coord to the screen, which opens the
        // existing meeting-point form prefilled with it. The WebView has already
        // exited placement mode (one-shot); clear our local flag to match.
        // Range-check so a bad payload can't propagate non-finite coords.
        setPlacing(false);
        const { latitude, longitude } = msg;
        if (
          onMapPress &&
          typeof latitude === 'number' &&
          typeof longitude === 'number' &&
          Number.isFinite(latitude) &&
          Number.isFinite(longitude)
        ) {
          onMapPress({ latitude, longitude });
        }
      } else if (msg.type === 'archive-range') {
        // The document asks for one slice of the saved archive. The message is untrusted: it
        // can only name an offset and a length of the one archive this map opened, and
        // readArchiveRange validates and caps both.
        const readId = msg.id;
        const readNonce = msg.nonce;
        if (typeof readId !== 'number' || !Number.isSafeInteger(readId)) return;
        if (typeof readNonce !== 'string' || !/^[0-9a-z]{1,64}$/.test(readNonce)) return;
        void readArchiveRange(localArchive?.url, msg.offset, msg.length).then((chunk) => {
          webRef.current?.injectJavaScript(
            `window.__festieArchiveChunk && window.__festieArchiveChunk(${readId}, "${readNonce}", ${chunk === null ? 'null' : JSON.stringify(chunk)}); true;`,
          );
        });
      } else if (msg.type === 'error') {
        // Only a load/init failure means "no map" → fall back. A transient
        // pin/peer/recenter glitch must NOT tear the whole map down.
        if (
          msg.reason !== 'pin-update' &&
          msg.reason !== 'peer-update' &&
          msg.reason !== 'flyto' &&
          msg.reason !== 'mapdata-update' &&
          msg.reason !== 'zones-update' &&
          msg.reason !== 'siteplan-update' &&
          msg.reason !== 'draftpoints-update' &&
          msg.reason !== 'fitbounds'
        )
          handleLoadFailure();
      }
    },
    [applyRecovery, handleLoadFailure, onMapPress, authoringMode, interactive, allPins, selectPin, localArchive, haptics],
  );

  // Arm a load timeout on load start: if the document never signals 'ready'
  // within the window we assume the WebView never came up, remount once, then fall
  // back to the list (windows: lib/mapLoadRecovery). (Pre-vendoring this doubled as
  // the "no CDN" probe; it no longer does — canRenderMap covers offline-with-no-archive.)
  const armTimeout = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      applyRecovery({ type: 'timeout', now: Date.now(), loading: webviewPhaseRef.current === 'loading' });
    }, loadTimeoutMs(recoveryRef.current));
  }, [applyRecovery]);

  // Clear any pending load timer when the component unmounts.
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  // Going offline (the canRenderMap override) hides the WebView: a timer that fires now would
  // spend the remount budget on a load nobody is waiting for.
  useEffect(() => {
    if (phase !== 'fallback' || !timeoutRef.current) return;
    clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
  }, [phase]);

  // If we fell back only because there was nothing to plot or because no basemap
  // was reachable (NOT a load/init error — recoveryRef.fellBack tracks real failures), try
  // the map once live markers, meeting points or festival map data show up. Also
  // re-arms the WebView after a canRenderMap override: coming back online with
  // webviewPhase stuck at 'map' would otherwise skip the reload the remount needs.
  useEffect(() => {
    if (phase === 'fallback' && !recoveryRef.current.fellBack && hasAnythingToPlot) {
      setPhase('loading');
    }
  }, [phase, hasAnythingToPlot]);

  // What covers the map: the tab bar and the button column. Sent before every effect below that frames the
  // camera, because the document's fit reads it. The editor's map has neither.
  // Android's native tab bar already absorbs the bottom inset (see map.tsx), as SOS does.
  const fabInset = (Platform.OS === 'ios' ? insets.bottom : 0) + bottomInset;
  const coveredBottom = inEditor ? 0 : fabInset;
  const columnTop = inEditor ? 0 : (onMapPress ? styles.dropPinButton.bottom : styles.recenterFab.bottom) + 48 + fabInset;
  const columnWidth = inEditor ? 0 : t.spacing[4] + 64;
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(
      `window.__festieSetInset && window.__festieSetInset(${coveredBottom}, ${columnTop}, ${columnWidth}); true;`,
    );
  }, [phase, docGen, coveredBottom, columnTop, columnWidth]);
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(`window.__festieSetZoomButtons && window.__festieSetZoomButtons(${zoomButtons}); true;`);
  }, [phase, docGen, zoomButtons]);

  // Push meeting-point pins into the WebView once the map is up and whenever they
  // change. This is the ONLY path pin data enters the document — serialized with
  // the hardened context-aware serializer, never templated into the HTML (H3).
  const pinsJson = useMemo(() => safeJsonForScript(pins), [pins]);
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(`window.__festieSetPins && window.__festieSetPins(${pinsJson}); true;`);
  }, [phase, docGen, pinsJson]);

  // Push live peer + SOS markers into the WebView whenever they change and the
  // map is up. injectJavaScript re-renders the live layer (peers move). Same
  // hardened serializer — peer username / SOS message are user-controlled (L6).
  const liveJson = useMemo(() => safeJsonForScript({ items: livePins }), [livePins]);
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(`window.__festieSetPeers && window.__festieSetPeers(${liveJson}); true;`);
  }, [phase, docGen, liveJson]);

  // Push static festival map data (stage + amenity markers) into the WebView when
  // the map is up and whenever it changes. Same hardened serializer (labels are
  // user/admin-controlled). Independent of the meeting/peer/SOS layers.
  const mapDataJson = useMemo(() => safeJsonForScript(mapMarkers), [mapMarkers]);
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(`window.__festieSetMapData && window.__festieSetMapData(${mapDataJson}, ${inEditor}); true;`);
  }, [phase, docGen, mapDataJson, inEditor]);

  // Ring the place that the open card, or the way bar after it, is about.
  const selectedArgs = useMemo(() => {
    const about = mapPlaceRef(place, pursueId);
    return `${safeJsonForScript(about?.kind ?? null)}, ${safeJsonForScript(about?.id ?? null)}`;
  }, [place, pursueId]);
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(`window.__festieSetSelected && window.__festieSetSelected(${selectedArgs}); true;`);
  }, [phase, docGen, selectedArgs]);

  // Push zone polygons (a GeoJSON FeatureCollection with color baked in + label
  // anchors) into the WebView when the map is up and whenever they change. Same
  // hardened serializer (zone labels are admin-controlled). Independent layer.
  const zonesJson = useMemo(
    () => safeJsonForScript({ collection: zonesGeoJSON(zones), labels: zoneLabels(zones) }),
    [zones],
  );
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(`window.__festieSetZones && window.__festieSetZones(${zonesJson}); true;`);
  }, [phase, docGen, zonesJson]);

  // Push the site-plan raster overlay (Phase 4B) into the WebView when the map is
  // up and whenever it changes. A null payload tears the layer down. The image
  // URL is config-derived (https, host already in the CSP); same hardened
  // serializer. Independent of every other layer.
  // Offline, the https image cannot load, so a saved copy goes in as a data: URL
  // (img-src already allows data:).
  const siteplanUrl = siteplan?.imageUrl ?? null;
  const [cachedSiteplan, setCachedSiteplan] = useState<{ url: string; dataUrl: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!siteplanUrl || isBasemapRemoved(siteplanUrl)) return;
    void ensureBasemapCached(siteplanUrl).then(async (uri) => {
      const base64 = uri ? await readCachedBase64(siteplanUrl) : null;
      const mime = /\.png$/i.test(siteplanUrl) ? 'image/png' : /\.jpe?g$/i.test(siteplanUrl) ? 'image/jpeg' : 'image/webp';
      if (!cancelled && base64) setCachedSiteplan({ url: siteplanUrl, dataUrl: `data:${mime};base64,${base64}` });
    });
    return () => {
      cancelled = true;
    };
  }, [siteplanUrl]);
  const siteplanJson = useMemo(() => {
    const src = siteplanImageSource(siteplan);
    const local = src && cachedSiteplan?.url === src.url ? cachedSiteplan.dataUrl : null;
    return safeJsonForScript(src && local ? { ...src, url: local } : src);
  }, [siteplan, cachedSiteplan]);
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(`window.__festieSetSiteplan && window.__festieSetSiteplan(${siteplanJson}); true;`);
  }, [phase, docGen, siteplanJson]);

  // Push in-progress authoring vertices/corners into the WebView (a dot per tap)
  // when the map is up and whenever they change. Keyed on the serialized string so
  // a fresh empty-array prop each render doesn't re-inject (identical primitive).
  const draftPointsJson = useMemo(() => safeJsonForScript(draftPoints ?? []), [draftPoints]);
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(
      `window.__festieSetDraftPoints && window.__festieSetDraftPoints(${draftPointsJson}); true;`,
    );
  }, [phase, docGen, draftPointsJson]);

  // Frame the map to the festival's explicit map-config bounds once it's up. The
  // map was already centered on camera.center via buildHtml; bounds (when the
  // config carries them) tighten the view to the grounds. Coords are numeric +
  // range-checked by the schema before they reach here. Fires once per map mount;
  // re-runs only if the bounds themselves change.
  const boundsKey = camera.bounds ? camera.bounds.flat().join(',') : '';
  useEffect(() => {
    if (phase !== 'map') {
      fitBoundsRef.current = false;
      return;
    }
    if (fitBoundsRef.current || !webRef.current || !camera.bounds) return;
    const [[west, south], [east, north]] = camera.bounds;
    if (![west, south, east, north].every((n) => Number.isFinite(n))) return;
    fitBoundsRef.current = true;
    webRef.current.injectJavaScript(
      `window.__festieFitBounds && window.__festieFitBounds(${west}, ${south}, ${east}, ${north}, ${camera.limitZoomOut}); true;`,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fits bounds once per map document; boundsKey stands in for camera.bounds
  }, [phase, docGen, boundsKey]);

  // The page opens at docCenter, so bring a lone far stage into view here instead of by a reload.
  // Only a stage with new coordinates counts: removing any other pin can also leave one stage on its
  // own, and a flight then would throw away the user's view or a framed SOS.
  const seenStagesRef = useRef({ docGen, coords: [] as string[] });
  useEffect(() => {
    if (phase !== 'map') return;
    const seen = seenStagesRef.current.docGen === docGen ? seenStagesRef.current.coords : [];
    const coords = stagePins.map((s) => `${s.latitude},${s.longitude}`);
    seenStagesRef.current = { docGen, coords };
    const loneStage = loneStageOffScreen(camera, docCenter, hasStages);
    if (loneStage && coords.some((c) => !seen.includes(c))) flyTo(loneStage.longitude, loneStage.latitude, 15, true);
  }, [phase, docGen, camera, docCenter, stagePins, hasStages, flyTo]);

  // Push the authoring mode into the WebView whenever it (or the map phase)
  // changes (Phase D / 4A / 4B). The mode is whitelisted by buildSetAuthoringScript
  // before injection — only a known AuthoringMode can ever reach the document.
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    webRef.current.injectJavaScript(buildSetAuthoringScript(authoringMode));
  }, [phase, docGen, authoringMode]);

  // An armed editor target arms placement, and disarming it disarms placement. The document
  // decides how many taps that gives: one for a stage or amenity, any number for a zone or site
  // plan. While the mode stays 'off' nothing is sent, so the crew's own placement is not cancelled.
  const prevAuthRef = useRef<AuthoringMode>('off');
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) {
      prevAuthRef.current = authoringMode;
      return;
    }
    if (authoringMode !== 'off') {
      webRef.current.injectJavaScript('window.__festieSetPlacement && window.__festieSetPlacement(true); true;');
    } else if (prevAuthRef.current !== 'off') {
      webRef.current.injectJavaScript('window.__festieSetPlacement && window.__festieSetPlacement(false); true;');
    }
    prevAuthRef.current = authoringMode;
  }, [phase, docGen, authoringMode]);

  // P1 safety: one-shot fly/frame to each incoming SOS the moment it first
  // appears, regardless of meeting pins. The WebView's renderLive only auto-frames
  // the live layer when there are NO pins — so with pins present a safety-critical
  // SOS could sit off-screen. We track framed SOS by userId and fire __festieFlyTo
  // exactly once per SOS (not on every position tick); the framed set is reset when
  // the map remounts, and a cleared SOS drops its flag so a re-raise re-frames.
  // With several at once the last-framed wins the camera. Web force-flies likewise.
  const sosFlightAtRef = useRef(0);
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) {
      framedSosRef.current = new Set(); // re-frame after a remount
      return;
    }
    const present = new Set(sosList.map((s) => s.userId));
    // Drop framed flags for SOS that cleared so a later re-raise re-frames.
    for (const uid of Array.from(framedSosRef.current)) {
      if (!present.has(uid)) framedSosRef.current.delete(uid);
    }
    for (const s of sosList) {
      if (!s.position || framedSosRef.current.has(s.userId)) continue;
      const { lat, lng } = s.position;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      framedSosRef.current.add(s.userId);
      sosFlightAtRef.current = Date.now();
      webRef.current.injectJavaScript(`window.__festieFlyTo && window.__festieFlyTo(${lng}, ${lat}, 16); true;`);
    }
  }, [phase, docGen, sosList]);

  // Once per opened card, bring its place out from under the card. Later layouts of the same card (a walk time,
  // larger text) must not move the map again, and an SOS flight that has just started is not cut short.
  const focusZoomRef = useRef<number | null>(null);
  const revealedCardRef = useRef(0);
  const revealPlace = (e: LayoutChangeEvent) => {
    if (!place || revealedCardRef.current === cardSeq) return;
    revealedCardRef.current = cardSeq;
    const zoom = focusZoomRef.current;
    focusZoomRef.current = null;
    if (Date.now() - sosFlightAtRef.current < durationSpatial.slow) return;
    const { latitude, longitude } = place.coord;
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;
    const { y, height } = e.nativeEvent.layout;
    // A stage's name stands above its point, so it needs that much more room below the card.
    const top = y + height + (place.kind === 'stage' ? 24 : 0);
    // A meeting point's flag and name hang below its point: about 63 at the largest text, 24 of it already kept clear.
    const below = place.kind === 'meeting-point' ? ', 40' : '';
    webRef.current?.injectJavaScript(
      `window.__festieReveal && window.__festieReveal(${longitude}, ${latitude}, ${top}, ${zoom}${below}); true;`,
    );
  };

  // Map focus (the Map tab's focusStage): open the stage's card once per id. The card's reveal above
  // brings the stage into view, so no second camera move can cancel it. Placed after the bounds fit so
  // that does not undo it. An id with no stage pin does nothing; a cleared id re-arms the next focus.
  const focusedPinRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusPinId) {
      focusedPinRef.current = null;
      return;
    }
    if (phase !== 'map' || !webRef.current || focusedPinRef.current === focusPinId) return;
    const pin = stagePins.find((p) => p.id === focusPinId || p.memberIds?.includes(focusPinId));
    if (!pin) return;
    focusedPinRef.current = focusPinId;
    focusZoomRef.current = 17;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- focusing a pin opens its card once the map is ready
    selectPin(pin);
    onFocusHandled?.();
  }, [phase, docGen, focusPinId, stagePins, selectPin, onFocusHandled]);

  // Toggle placement mode in the WebView. The next single map tap (while on)
  // drops a meeting point and auto-exits. We optimistically flip local state for
  // immediate button feedback; the WebView's 'placement' message reconciles it.
  const togglePlacement = useCallback(() => {
    if (phase !== 'map' || !webRef.current) return;
    const next = !placing;
    if (next) void AccessibilityInfo.announceForAccessibility(PLACEMENT_ANNOUNCEMENT);
    setPlacement(next);
  }, [phase, placing, setPlacement]);

  // Android back cancels placement, then closes the place card, then the pursue bar, before it leaves the tab.
  const overlayOpen = placing || !!place || pursue !== null;
  useFocusEffect(
    useCallback(() => {
      if (!overlayOpen) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (placing) togglePlacement();
        else if (place) closePlace();
        else closePursue();
        return true;
      });
      return () => sub.remove();
    }, [overlayOpen, placing, place, togglePlacement, closePlace, closePursue]),
  );

  const showFestival = useCallback(() => {
    setFarNoticeM(null);
    if (camera.bounds) {
      const [[west, south], [east, north]] = camera.bounds;
      if ([west, south, east, north].every((n) => Number.isFinite(n)) && webRef.current) {
        webRef.current.injectJavaScript(
          `window.__festieFitBounds && window.__festieFitBounds(${west}, ${south}, ${east}, ${north}, ${camera.limitZoomOut}); true;`,
        );
        return;
      }
    }
    if (camera.center) flyTo(camera.center.longitude, camera.center.latitude, 15, true);
  }, [camera, flyTo]);
  // "Find me": fly to the fix the shared watch already holds. With none yet, start
  // the watch and finish the tap when the first fix lands; denied or unavailable
  // shows the same location notice (with Try again) as Nearest.
  // A fix far from the grounds shows the festival and a notice instead: the offline
  // basemap covers only the venue, so the map around the user would be blank.
  const flyToSelf = useCallback(
    (fix: SelfFix) => {
      const farM = farNoticeDistanceM(fix, camera, fix.accuracyM);
      if (farM === null) flyTo(fix.longitude, fix.latitude, 16);
      else showFestival();
      setFarNoticeM(farM); // after showFestival, which clears it
    },
    [flyTo, showFestival, camera],
  );
  // A more accurate fix can move the user back in range: refresh or clear the shown notice.
  useEffect(() => {
    if (!selfCoord) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fresh fix refreshes or clears the far-from-festival notice
    setFarNoticeM((m) => (m === null ? null : farNoticeDistanceM(selfCoord, camera, selfCoord.accuracyM)));
  }, [selfCoord, camera]);
  const recenterToMe = useCallback(() => {
    if (selfCoord) {
      flyToSelf(selfCoord);
      return;
    }
    // The last tap wins: a Nearest tap still waiting for the same fix must not move the map after this one.
    setPendingNearest(null);
    setPendingRecenter(true);
    locate();
  }, [selfCoord, flyToSelf, locate]);
  useEffect(() => {
    if (!selfCoord || !pendingRecenter) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consumes the pending recenter once a fix arrives
    setPendingRecenter(false);
    flyToSelf(selfCoord);
  }, [selfCoord, pendingRecenter, flyToSelf]);

  // Show the user's own position in the document (blue dot). Replays after a reload.
  useEffect(() => {
    if (phase !== 'map' || !webRef.current) return;
    if (!rawSelfCoord) {
      webRef.current.injectJavaScript('window.__festieSetSelf && window.__festieSetSelf(null); true;');
      return;
    }
    const { longitude, latitude } = rawSelfCoord;
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;
    webRef.current.injectJavaScript(
      `window.__festieSetSelf && window.__festieSetSelf(${longitude}, ${latitude}); true;`,
    );
  }, [phase, docGen, rawSelfCoord]);

  // The far notice says the map stays at the festival. It ends when the map leaves the festival or another card
  // takes its slot, so that closing the card does not bring it back.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the notice is no longer true or no longer shown
    if (place || pursue || !interactive || cameraAway) setFarNoticeM(null);
  }, [place, pursue, interactive, cameraAway]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the distance is to the festival the user left
    setFarNoticeM(null);
  }, [festivalId]);

  const loadFailed = canRenderMap && phase === 'fallback' && hasAnythingToPlot;

  // Offline list order: nearest first once a fix exists, else as authored. Null while the map shows, so a GPS
  // tick sorts nothing behind it.
  const listCoord = phase === 'fallback' ? selfCoord : null;
  const nearestFirst = useCallback(
    (list: Pin[]) =>
      listCoord
        ? [...list].sort((a, b) => haversineDistance(listCoord, a) - haversineDistance(listCoord, b))
        : list,
    [listCoord],
  );
  const listedStages = useMemo(() => nearestFirst(stagePins), [nearestFirst, stagePins]);
  const listedAmenities = useMemo(() => nearestFirst(amenityPins), [nearestFirst, amenityPins]);

  // Amenity rows grouped by category, built once per list change.
  // The nearest-first order inside each group and between groups holds.
  const amenityGroups = useMemo(() => {
    const groups = new Map<string, Pin[]>();
    for (const pin of listedAmenities) {
      const key = pin.amenityType ? humanizeAmenityType(pin.amenityType) : 'Other';
      const group = groups.get(key);
      if (group) group.push(pin);
      else groups.set(key, [pin]);
    }
    return groups;
  }, [listedAmenities]);

  // The fallback list as sections for a virtualized SectionList. Built only while the list shows,
  // and in one pass per group, so a GPS tick re-sorts nothing here.
  const fallbackSections = useMemo<FallbackSection[]>(() => {
    if (phase !== 'fallback') return [];
    const out: FallbackSection[] = [];
    const add = (title: string, data: FallbackRow[]) => {
      if (data.length > 0) out.push({ title, data });
    };
    add('SOS', sosList.map((sos) => ({ kind: 'sos', sos })));
    add('Crew locations', livePins.filter((p) => p.kind === 'peer').map((pin) => ({ kind: 'peer', pin })));
    add('Meeting points', [
      ...pins.map<FallbackRow>((pin) => ({ kind: 'point', pin })),
      ...uncoordedPoints.map<FallbackRow>((point) => ({ kind: 'uncoorded', point })),
    ]);
    add('Stages', listedStages.map((pin) => ({ kind: 'place', pin, sub: pin.memberNames?.join(', '), glyph: false })));
    for (const [category, group] of amenityGroups) {
      add(`Amenities · ${category}`, group.map((pin) => ({ kind: 'place', pin, sub: category, glyph: true })));
    }
    // A text alternative to the zone shading, which a screen reader cannot see.
    add(
      MAP_COPY.zonesHeading,
      zones.filter((z) => z.label).map((z) => ({ kind: 'zone', id: z.id, label: z.label, color: z.color })),
    );
    return out;
  }, [phase, sosList, livePins, pins, uncoordedPoints, listedStages, amenityGroups, zones]);

  // Say only what is true for THIS festival: the control that starts a download lives on
  // Schedule, Map and My Picks (there is nothing to fetch once you are offline).
  const fallbackBanner =
    phase !== 'fallback' || !(loadFailed || remotePmtilesUrl || !canRenderMap)
      ? null
      : loadFailed
        ? `The map didn't load. ${FALLBACK_LIST_NOTE}`
        : remotePmtilesUrl
          ? `Download this festival from the Schedule or Map screen while you still have signal to use the map offline. ${FALLBACK_LIST_NOTE}`
          : `The map needs signal. ${FALLBACK_LIST_NOTE}`;
  const locationRefused = geoState === 'denied' || geoState === 'unavailable';
  // The map's top-slot notice; null whenever another card owns the slot. "None mapped" owns it over a card or
  // the way bar: the chip row stays under both, so a tap there must get its answer.
  const slotFree = !liveTarget && !peerGoneName && !place;
  const noticeBody =
    interactive && (nearestNotice || (slotFree && (pendingNearest || pendingRecenter || farNoticeM !== null)))
      ? nearestNotice
        ? nearestMissingCopy(nearestNotice.type)
        : locationRefused
          ? locationPromptCopy(geoState)
          : pendingNearest || pendingRecenter
            ? locationPromptCopy('locating')
            : farFromFestivalCopy(farNoticeM ?? 0, festival?.name)
      : null;
  // accessibilityLiveRegion is Android-only, so VoiceOver hears these through announcements.
  useAnnounceIos(phase === 'loading' ? 'Loading map' : null);
  useAnnounceIos(fallbackBanner);
  useAnnounceIos(peerGoneName ? FIND_FRIEND_COPY.peerGoneTitle(peerGoneName) : null);
  useAnnounceIos(noticeBody === locationPromptCopy('locating') ? null : noticeBody);
  useAnnounceIos(phase === 'fallback' && locationRefused ? locationPromptCopy(geoState) : null);

  // ── Fallback list (offline-honest) ─────────────────────────────────────────
  if (phase === 'fallback') {
    const coorded = pins;
    const livePeerPins = livePins.filter((p) => p.kind === 'peer');
    const hasAny = coorded.length > 0 || uncoordedPoints.length > 0 || livePins.length > 0;
    const unmapped = !hasStages && !hasAmenities;
    const hasPlaces = coorded.length + livePeerPins.length + listedStages.length + listedAmenities.length > 0;
    // A distance reads better than 5-decimal coordinates; with no fix the row shows no position line.
    const awayFrom = (c: Coord) => {
      if (!selfCoord) return null;
      const d = formatDistance(haversineDistance(selfCoord, c));
      return d === '—' ? null : `${d} away`;
    };
    // Stage and amenity rows open the offline compass at the pin, like meeting-point rows. A read-only
    // festival's places are text: only its SOS and live people can still be walked to. So are stages with no
    // spot yet, and their placeholder point has no distance to show.
    const placeRow = (pin: Pin, sub: string | undefined, leading: ReactNode) => {
      const detail = [sub, pin.memberIds ? null : awayFrom(pin)].filter(Boolean).join(' · ');
      const name = `${pin.label}${detail ? ', ' + detail : ''}`;
      const body = (
        <>
          {leading}
          <View style={styles.rowBody}>
            <Text style={styles.rowLabel}>{pin.label}</Text>
            {detail ? <Text style={styles.rowSub}>{detail}</Text> : null}
          </View>
        </>
      );
      if (pin.memberIds) return <View style={styles.row} accessible accessibilityLabel={name}>{body}</View>;
      if (readOnly) return <View style={styles.row} accessible accessibilityLabel={name}>{body}</View>;
      return (
        <AppPressable
          key={`${pin.kind}:${pin.id}`}
          style={styles.row}
          accessible
          accessibilityRole="button"
          accessibilityLabel={name}
          accessibilityHint={MAP_COPY.pointMeThere}
          onPress={() => router.push(compassHref(pin.label, { latitude: pin.latitude, longitude: pin.longitude }))}
        >
          {body}
        </AppPressable>
      );
    };
    const renderRow = ({ item }: { item: FallbackRow }) => {
      switch (item.kind) {
        case 'sos': {
          const s = item.sos;
          return (
            <AppPressable
              style={styles.sosRow}
              accessible
              // Only a row with a fix opens the offline compass; the rest stay inert alerts.
              accessibilityRole={sosHasFix(s) ? 'button' : 'alert'}
              accessibilityLabel={`SOS from ${s.username}${s.message ? ', ' + s.message : ''}`}
              accessibilityHint={sosHasFix(s) ? MAP_COPY.pointMeThere : undefined}
              disabled={!sosHasFix(s)}
              onPress={() => {
                if (s.position) router.push(compassHref(s.username, { latitude: s.position.lat, longitude: s.position.lng }));
              }}
            >
              <Ionicons name="warning" size={t.iconSize.md} color={t.colors.accent.coral} />
              <View style={styles.rowBody}>
                <Text style={styles.rowLabel}>{s.username} — SOS</Text>
                <Text style={styles.rowSub}>
                  {s.message || (s.position ? 'Shared their location' : 'No location — reach them directly')}
                </Text>
                {s.position && awayFrom({ latitude: s.position.lat, longitude: s.position.lng }) ? (
                  <Text style={styles.rowCoord}>{awayFrom({ latitude: s.position.lat, longitude: s.position.lng })}</Text>
                ) : null}
              </View>
            </AppPressable>
          );
        }
        case 'peer': {
          const p = item.pin;
          return (
            // Live peers: honest "last seen N ago" with no map.
            <AppPressable
              style={styles.row}
              accessible
              accessibilityRole="button"
              accessibilityLabel={`${p.label}, ${p.sublabel}`}
              accessibilityHint={FIND_FRIEND_COPY.openCompassA11y(p.label)}
              onPress={() => router.push(peerCompassHref(p.id.slice('peer:'.length)))}
            >
              <Ionicons name="navigate-circle" size={iconSize.action} color={t.colors.accent.aqua} />
              <View style={styles.rowBody}>
                <Text style={styles.rowLabel}>{p.label}</Text>
                <Text style={styles.rowSub}>{p.sublabel}</Text>
                {awayFrom(p) ? <Text style={styles.rowCoord}>{awayFrom(p)}</Text> : null}
              </View>
            </AppPressable>
          );
        }
        case 'point': {
          const pin = item.pin;
          const name = `Meeting point: ${pin.label}${pin.sublabel ? ', ' + pin.sublabel : ''}`;
          const body = (
            <>
              {/* Aqua, not coral: a meeting point is a neutral location cue;
                  coral is danger/SOS-only per the one-accent rule. */}
              <FestieIcon name="meet" size={iconSize.action} color={t.colors.accent.aqua} solid />
              <View style={styles.rowBody}>
                <Text style={styles.rowLabel}>{pin.label}</Text>
                {pin.sublabel ? <Text style={styles.rowSub}>{pin.sublabel}</Text> : null}
                {awayFrom(pin) ? <Text style={styles.rowCoord}>{awayFrom(pin)}</Text> : null}
              </View>
            </>
          );
          if (readOnly) return <View style={styles.row} accessible accessibilityLabel={name}>{body}</View>;
          return (
            <AppPressable
              style={styles.row}
              // a11y: announce the whole row as one meeting-point entry so the
              // coords read as metadata, not a separate flat list item.
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel={name}
              accessibilityHint={MAP_COPY.pointMeThere}
              onPress={() => router.push(compassHref(pin.label, { latitude: pin.latitude, longitude: pin.longitude }))}
            >
              {body}
            </AppPressable>
          );
        }
        case 'uncoorded': {
          const p = item.point;
          return (
            <View
              style={styles.row}
              accessible={true}
              // Non-interactive info row (no onPress) — 'text', not 'button'.
              accessibilityRole="text"
              accessibilityLabel={`Meeting point: ${p.label}${p.location ? ', ' + p.location : ''}`}
              accessibilityHint="No coordinates pinned"
            >
              <FestieIcon name="meet" size={iconSize.action} color={t.colors.text.muted} />
              <View style={styles.rowBody}>
                <Text style={styles.rowLabel}>{p.label}</Text>
                {p.location ? <Text style={styles.rowSub}>{p.location}</Text> : null}
                <Text style={styles.rowCoordMuted}>No pinned location</Text>
              </View>
            </View>
          );
        }
        case 'place':
          return placeRow(
            item.pin,
            item.sub,
            item.glyph ? (
              <AmenityIcon
                type={item.pin.amenityType ?? 'info'}
                size={iconSize.action}
                color={amenityGlyph(item.pin.amenityType, theme).color}
              />
            ) : (
              <Ionicons name="musical-notes" size={iconSize.action} color={t.colors.accent.aqua} />
            ),
          );
        case 'zone':
          return (
            <View style={styles.row} accessible accessibilityRole="text" accessibilityLabel={`Zone: ${item.label}`}>
              <View style={[styles.zoneSwatch, { backgroundColor: item.color }]} />
              <View style={styles.rowBody}>
                <Text style={styles.rowLabel}>{item.label}</Text>
              </View>
            </View>
          );
      }
    };
    const rowKey = (item: FallbackRow) => {
      switch (item.kind) {
        case 'sos':
          return `sos:${item.sos.userId}`;
        case 'peer':
        case 'point':
          return item.pin.id;
        case 'uncoorded':
          return `u:${item.point.id}`;
        case 'place':
          return `${item.pin.kind}:${item.pin.id}`;
        case 'zone':
          return `zone:${item.id}`;
      }
    };
    return (
      <SectionList
        style={styles.screen}
        contentContainerStyle={[styles.fallbackContent, { paddingBottom: bottomPad + bottomInset }]}
        sections={fallbackSections}
        keyExtractor={rowKey}
        renderItem={renderRow}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionLabel} accessibilityRole="header">
            {section.title}
          </Text>
        )}
        stickySectionHeadersEnabled={false}
        initialNumToRender={12}
        ListHeaderComponent={
          <View style={styles.fallbackHead}>
          {/* The banner carries offline-download advice only. A festival with no map archive says so once,
              in the "isn't mapped yet" note below. */}
          {fallbackBanner ? (
            <View style={styles.banner} accessibilityRole={loadFailed ? 'alert' : undefined} accessibilityLiveRegion="polite">
              <Ionicons name="cloud-offline-outline" size={iconSize.action} color={t.colors.accent.amber} />
              <Text style={styles.bannerText}>{fallbackBanner}</Text>
              {loadFailed ? (
                <Button label={RETRY_LABEL} accessibilityLabel="Try again to load the map" size="sm" variant="secondary" onPress={retryMap} maxFontSizeMultiplier={MAX_FONT_SCALE} />
              ) : null}
            </View>
          ) : null}

          {/* Distances need a fix, and nothing else on this list asks for one. */}
          {!selfCoord && hasPlaces ? (
            <View style={styles.locateBlock}>
              {geoState === 'locating' ? (
                <View style={styles.locateRow} accessible accessibilityRole="progressbar" accessibilityLiveRegion="polite">
                  <ActivityIndicator color={t.colors.accent.aqua} />
                  <Text style={styles.rowSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>{locationPromptCopy('locating')}</Text>
                </View>
              ) : (
                <>
                  {locationRefused ? (
                    <Text style={styles.rowSub} accessibilityRole="alert" maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {locationPromptCopy(geoState)}
                    </Text>
                  ) : null}
                  <Button
                    label="Show distances"
                    size="sm"
                    variant="secondary"
                    icon="locate-outline"
                    onPress={locate}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  />
                  {geoState === 'denied' ? (
                    <Button
                      label={servicesOff && Platform.OS === 'android' ? COMPASS_COPY.turnOnLocation : LIVE_SHARE_COPY.openSettings}
                      size="sm"
                      variant="secondary"
                      onPress={openLocationSettings}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    />
                  ) : null}
                </>
              )}
            </View>
          ) : null}

          </View>
        }
        ListFooterComponent={
          <View style={styles.fallbackHead}>
            {!hasAny && onSetMeetingPoint ? (
              <View style={styles.emptyBlock}>
                {/* One-off 32px: sits between iconSize.lg (24) and .xl (48) — neither
                    token fits this empty-state glyph without a visible size jump. */}
                <FestieIcon name="meet" size={t.iconSize.lg} color={t.colors.text.muted} />
                <Text style={styles.emptyTitle}>No meeting points yet</Text>
                <Text style={styles.emptyMsg}>
                  Add a meeting point with a location in the Crew tab and it'll show here.
                </Text>
              </View>
            ) : null}
            {/* Stage/amenity map data: honest note when this festival was never mapped. A visitor with no
                meeting points and nothing to add gets the full empty state instead of a bare caption. */}
            {unmapped && !hasAny && !onSetMeetingPoint ? (
              <EmptyState
                illustration="map"
                title="This festival isn't mapped yet."
                message={MAP_COPY.organizersAddStages}
              />
            ) : unmapped ? (
              <Text style={styles.stageNote}>This festival isn't mapped yet.</Text>
            ) : null}
          </View>
        }
      />
    );
  }

  // ── Map (WebView) ───────────────────────────────────────────────────────────
  const showCard = interactive && !!place;
  const call911 = () => {
    Linking.openURL('tel:911').catch((err: unknown) => console.warn('OfflineMap call 911', err));
  };
  return (
    <View ref={screenRef} collapsable={false} style={styles.screen}>
      {/* One amenity type at a time; Medical, Water and Restrooms also show the way to the nearest. It is in the
          loading phase too, so the WebView does not resize when the map comes up. The editor draws every pin. */}
      {!inEditor && chipTypes.length > 0 ? (
        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipRow}
            contentContainerStyle={styles.chipRowContent}
            keyboardShouldPersistTaps="handled"
            {...chipScroll.scrollProps}
          >
            {chipTypes.map((type) => {
              const name = humanizeAmenityType(type);
              const on = chosenAmenity === type;
              return (
                <AppPressable
                  key={type}
                  style={[styles.chip, on ? styles.chipOn : null]}
                  onPress={() => chooseAmenity(type)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={findsNearest(type) ? MAP_COPY.nearestWayLabel(name) : `Show ${name} on map`}
                >
                  <AmenityIcon type={type} size={t.iconSize.sm} color={amenityGlyph(type, theme).color} />
                  <Text style={[styles.chipText, on ? styles.chipTextOn : null]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {name}
                  </Text>
                </AppPressable>
              );
            })}
          </ScrollView>
          <EndFade side="left" visible={chipScroll.less} bottom={t.spacing[2]} />
          <EndFade visible={chipScroll.more} bottom={t.spacing[2]} />
        </View>
      ) : null}
      <View style={styles.mapArea}>
      {waitingForArchive ? (
        <View style={styles.web} />
      ) : (
        <WebView<object>
          key={webviewKey}
          ref={webRef}
          // Default-deny navigation: the document is an inline (about:blank) page;
          // only its own load + OSM raster tiles are
          // expected. Anything else (e.g. an injected redirect) is blocked so a
          // payload can't navigate the WebView off to an attacker host. Pairs with
          // the in-document CSP for defense in depth behind the H3 transport fix.
          originWhitelist={originWhitelist}
          onShouldStartLoadWithRequest={shouldStartLoad}
          source={source}
          style={styles.web}
          onMessage={onMessage}
          onLoadStart={armTimeout}
          onError={handleLoadFailure}
          onHttpError={handleLoadFailure}
          // Android lost the sandboxed renderer / iOS terminated the content process: the page is
          // gone and 'ready' will never come, so recover now instead of waiting out the timeout.
          onRenderProcessGone={handleLoadFailure}
          onContentProcessDidTerminate={handleLoadFailure}
          javaScriptEnabled
          domStorageEnabled
          startInLoadingState={false}
        />
      )}
      {phase === 'loading' ? (
        <View
          style={styles.loadingOverlay}
          pointerEvents="none"
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Loading map"
          accessibilityLiveRegion="polite"
        >
          <ActivityIndicator color={t.colors.accent.aqua} />
          <Text style={styles.loadingText} importantForAccessibility="no">
            {MAP_COPY.loading}
          </Text>
        </View>
      ) : null}

      {/* On-map controls (map phase only). "Find me" recenters to the device's
          GPS fix; the "Add meeting point" toggle puts the map into placement mode so the
          next single tap drops a meeting point (reliable on touch, unlike a
          long-press). When armed, a hint in the top slot tells the user to tap the map. */}
      {phase === 'map' ? (
        <>
          {/* Crew controls (drop-pin FAB, find-me) are gated OFF in
              authoring mode — the admin editor drives placement via its own armed
              toolbar, and these would collide with that flow. The drop-pin FAB
              also hides while a place card is open. */}
          {onMapPress && authoringMode === 'off' && !showCard ? (
            <AppPressable
              testID="map-drop-pin-toggle"
              style={[
                styles.dropPinButton,
                { bottom: styles.dropPinButton.bottom + fabInset },
                placing ? styles.dropPinButtonActive : null,
              ]}
              onPress={togglePlacement}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={placing ? 'Cancel dropping a meeting point' : 'Add meeting point'}
              accessibilityHint={placing ? undefined : PLACEMENT_HINT}
              accessibilityState={{ selected: placing }}
            >
              <DropPinIcon
                placing={placing}
                size={placing ? t.iconSize.sm : t.iconSize.md}
                color={placing ? t.colors.text.onLightAccent : t.colors.accent.aqua}
              />
              {placing ? (
                <Text style={[styles.dropPinText, styles.dropPinTextActive]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Cancel
                </Text>
              ) : (
                // A bare flag would not say that the button adds a meeting point.
                <Ionicons name="add" size={t.iconSize.xs} color={t.colors.accent.aqua} style={styles.dropPinBadge} />
              )}
            </AppPressable>
          ) : null}
          {authoringMode === 'off' ? (
            <AppPressable
              testID="map-recenter-fab"
              style={[styles.recenterFab, { bottom: styles.recenterFab.bottom + fabInset }]}
              onPress={recenterToMe}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={MAP_COPY.showMyLocation}
              accessibilityState={{ busy: pendingRecenter && geoState === 'locating' }}
            >
              {pendingRecenter && geoState === 'locating' ? (
                <ActivityIndicator size="small" color={t.colors.accent.aqua} />
              ) : selfCoord ? (
                // The filled centre is the "you have a fix" shape: the two glyphs alone look the same.
                <>
                  <Ionicons name="locate" size={t.iconSize.md} color={t.colors.accent.aqua} />
                  <View style={styles.locateDot} pointerEvents="none" />
                </>
              ) : (
                <Ionicons name="locate-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
              )}
            </AppPressable>
          ) : null}

          {/* The way back to the whole site: level with the locate button, or above the open credit (two lines,
              20 + 24 high) and the zoom buttons (88) when they show. */}
          {interactive && cameraAway && (camera.bounds || camera.center) ? (
            <AppPressable
              testID="map-show-festival"
              style={[
                styles.recenterFab,
                styles.showFestivalPill,
                {
                  bottom: zoomButtons
                    ? t.spacing[2] + 20 + 24 + 88 + 2 * t.spacing[3] + coveredBottom
                    : styles.recenterFab.bottom + fabInset,
                },
              ]}
              onPress={showFestival}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={MAP_COPY.showFestival}
            >
              <Text style={styles.showFestivalText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {MAP_COPY.showFestival + '\u00A0'}
              </Text>
            </AppPressable>
          ) : null}

          {/* One top slot at the top of the map. Priority: "none mapped" notice, pursue bar, place card,
              Nearest notice. The placement hint goes under whichever shows, because placement can start with
              the bar open. */}
          <View key={cardSeq} style={styles.topSlot} pointerEvents="box-none" onLayout={revealPlace}>
            {liveTarget && !nearestNotice ? (
              // Pursue overlay: directional arrow + "Alex · 210 m NE · ~3 min".
              <View style={[styles.pursueBar, styles.pursueBarWrap, pursueIsSos ? styles.pursueBarSos : null]}>
                {/* One accessible stop for name + distance, read on focus. It is not a live region: the
                    distance changes every fix and would be re-read each time. The target name is announced
                    once when the bar opens. Once the bar asks for location it holds a button, so it must
                    not be a single accessible group. */}
                <View
                  style={styles.pursueInfo}
                  accessible={!!pursuit}
                  accessibilityRole={pursuit ? 'text' : undefined}
                  accessibilityLabel={
                    pursuit
                      ? `${showingWayLabel(liveTarget.label, pursuit)}${staleNote ? `, ${staleNote}` : ''}${peerDetail ? `, ${peerDetail}` : ''}`
                      : undefined
                  }
                >
                {selfCoord && pursuit && Number.isFinite(pursuit.bearingDeg) ? (
                  <Ionicons
                    name="navigate"
                    size={t.iconSize.lg}
                    color={pursueIsSos ? t.colors.accent.coral : t.colors.accent.aqua}
                    // The Ionicons "navigate" glyph points NE (45°) at rotation 0,
                    // so subtract 45° from the compass bearing — a due-north target
                    // (bearing 0) then points straight up.
                    style={{ transform: [{ rotate: `${pursuit.bearingDeg - NAVIGATE_GLYPH_OFFSET_DEG}deg` }] }}
                  />
                ) : (
                  <Ionicons name="navigate-outline" size={t.iconSize.lg} color={t.colors.text.muted} />
                )}
                <View style={styles.pursueBody}>
                  {selfCoord && pursuit ? (
                    <>
                      <Text style={styles.pursueName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {liveTarget.label}
                      </Text>
                      <Text style={styles.pursueLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {`${pursuit.distanceLabel}${pursuit.compass ? ' ' + pursuit.compass : ''}${pursuit.etaLabel !== '—' ? ' · ~' + pursuit.etaLabel : ''}${staleNote ? ' · ' + staleNote : ''}`}
                      </Text>
                      {peerDetail ? (
                        <Text style={styles.pursueLabel} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {peerDetail}
                        </Text>
                      ) : null}
                    </>
                  ) : (
                    <AppPressable
                      onPress={settingsOnly || servicesOff ? openLocationSettings : locate}
                      style={styles.pursueTap}
                      accessibilityRole="button"
                      accessibilityLabel={locationPromptCopy(geoState, liveTarget.label)}
                    >
                      <Text style={styles.pursueEnable} numberOfLines={geoState === 'denied' ? 4 : 2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {locationPromptCopy(geoState, liveTarget.label)}
                      </Text>
                    </AppPressable>
                  )}
                </View>
                </View>
                {/* Every target opens the on-device compass: a peer by id, any other by its coords. */}
                <AppPressable
                  onPress={() =>
                    router.push(
                      liveTarget.id.startsWith('peer:')
                        ? peerCompassHref(liveTarget.id.slice('peer:'.length))
                        : compassHref(liveTarget.label, liveTarget.coord),
                    )
                  }
                  style={styles.pursueTap}
                  accessibilityRole="button"
                  accessibilityLabel={FIND_FRIEND_COPY.openCompassA11y(liveTarget.label)}
                >
                  <Text style={styles.pursueEnable} maxFontSizeMultiplier={1.4}>
                    {FIND_FRIEND_COPY.openCompass}
                  </Text>
                </AppPressable>
                <AppPressable
                  borderless
                  onPress={closePursue}
                  style={[styles.pursueClose, styles.pursueCloseCorner]}
                  accessibilityRole="button"
                  accessibilityLabel={MAP_COPY.stopShowingWay}
                >
                  <Ionicons name="close" size={t.iconSize.sm} color={t.colors.text.muted} />
                </AppPressable>
                {pursuedPeer ? (
                  <PursueNudge crewId={pursuedPeer.crewId} userId={pursuedPeer.userId} name={liveTarget.label} />
                ) : null}
              </View>
            ) : peerGoneName && !nearestNotice ? (
              <View style={styles.pursueBar} accessibilityLiveRegion="polite">
                <Ionicons name="navigate-outline" size={t.iconSize.lg} color={t.colors.text.muted} />
                <View style={styles.pursueBody}>
                  <Text style={styles.pursueName} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {FIND_FRIEND_COPY.peerGoneTitle(peerGoneName)}
                  </Text>
                </View>
                <AppPressable
                  borderless
                  onPress={closePursue}
                  style={styles.pursueClose}
                  accessibilityRole="button"
                  accessibilityLabel={MAP_COPY.stopShowingWay}
                >
                  <Ionicons name="close" size={t.iconSize.sm} color={t.colors.text.muted} />
                </AppPressable>
              </View>
            ) : showCard && place && !nearestNotice ? (
              <Animated.View
                entering={reduceMotion ? undefined : place.swap ? FadeIn.duration(motionDuration.fast) : FadeInUp.duration(motionDuration.med)}
                exiting={reduceMotion ? undefined : FadeOut.duration(motionDuration.fast)}
              >
                <MapPlaceCard
                  place={place}
                  selfCoord={selfCoord}
                  geoState={geoState}
                  onShowWay={() => {
                    setPursue(placeTarget(place));
                    setPlace(null);
                    if (!selfCoord) locate();
                  }}
                  onSetMeetingPoint={onSetMeetingPoint}
                  onLocate={locate}
                  onOpenSettings={settingsOnly || servicesOff ? openLocationSettings : undefined}
                  onClose={closePlace}
                />
              </Animated.View>
            ) : interactive && (nearestNotice || pendingNearest || pendingRecenter || farNoticeM !== null) ? (
              <View style={styles.notice}>
                <View style={styles.noticeRow}>
                  <Text
                    style={[styles.noticeText, styles.noticeBody]}
                    accessibilityRole={nearestNotice || locationRefused || farNoticeM !== null ? 'alert' : 'text'}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {noticeBody}
                  </Text>
                  <AppPressable
                    onPress={() => {
                      setNearestNotice(null);
                      setPendingNearest(null);
                      setPendingRecenter(false);
                      setFarNoticeM(null);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={MAP_COPY.dismiss}
                    style={styles.noticeClose}
                    borderless
                  >
                    <Ionicons name="close" size={t.iconSize.sm} color={t.colors.text.muted} />
                  </AppPressable>
                </View>
                {nearestNotice?.type === 'medical' ? (
                  <Button
                    label={MAP_COPY.call911}
                    size="sm"
                    variant="secondary"
                    icon="call-outline"
                    onPress={call911}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  />
                ) : null}
                {!nearestNotice && geoState === 'denied' ? (
                  // Try again re-prompts after a soft deny and re-checks once the user is back from Settings.
                  <>
                    <Button
                      label={servicesOff && Platform.OS === 'android' ? COMPASS_COPY.turnOnLocation : LIVE_SHARE_COPY.openSettings}
                      size="sm"
                      variant="secondary"
                      onPress={openLocationSettings}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    />
                    <Button
                      label={MAP_COPY.tryAgain}
                      size="sm"
                      variant="secondary"
                      onPress={retryLocation}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    />
                  </>
                ) : null}
                {!nearestNotice && geoState === 'unavailable' ? (
                  <Button
                    label={MAP_COPY.tryAgain}
                    size="sm"
                    variant="secondary"
                    onPress={retryLocation}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  />
                ) : null}
              </View>
            ) : null}
            {onMapPress && authoringMode === 'off' && placing ? (
              <View style={styles.mapHint} pointerEvents="none">
                <Text style={styles.mapHintText} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {PLACEMENT_HINT}
                </Text>
              </View>
            ) : null}
          </View>
        </>
      ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  mapArea: {
    flex: 1,
  },
  web: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[2],
    backgroundColor: t.colors.bg.primary,
  },
  loadingText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  // Round "find me" control, pinned bottom-right above the SOS FAB's row so the
  // two don't collide (SOS sits lower-right via the map screen's own wrapper).
  // SOS adds the home-indicator inset, so these must too (applied inline).
  // The column shares SOS's centre line (64 wide against 48), with 12 pt between controls so a miss never lands on SOS.
  recenterFab: {
    position: 'absolute',
    right: t.spacing[4] + 8,
    bottom: t.spacing[2] + 64 + t.spacing[3],
    width: 48,
    height: 48,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    ...elevation.low,
  },
  // The same surface as a worded pill at the left edge.
  showFestivalPill: {
    left: t.spacing[4],
    right: 'auto',
    width: 'auto',
    paddingHorizontal: t.spacing[4],
  },
  showFestivalText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  // No insets: the button's own centring places an absolute child in its exact centre.
  locateDot: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent.aqua,
  },
  // ── Top slot: pursue bar, place card, Nearest notice or hint ──
  topSlot: {
    position: 'absolute',
    top: t.spacing[3],
    left: t.spacing[4],
    right: t.spacing[4],
    gap: t.spacing[2],
  },
  notice: {
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.elevated,
    ...elevation.high,
  },
  noticeText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  // ── Pursue overlay (arrow + label), first in the top slot ──────────────────
  pursueBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.bg.elevated,
    ...elevation.high,
  },
  // The buttons drop under the name when its column would get narrower than its basis. The close button is
  // out of the row, so it stays beside the name at any width; the right padding keeps its corner free.
  pursueBarWrap: {
    flexWrap: 'wrap',
    paddingRight: 44 + 2 * t.spacing[2],
  },
  pursueBarSos: {
    borderColor: t.colors.accent.coral,
  },
  pursueBody: {
    flex: 1,
    minWidth: 0,
  },
  pursueLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  pursueName: {
    ...typeStyle('caption', 700),
    color: t.colors.text.primary,
  },
  pursueEnable: {
    ...typeStyle('caption', 600),
    color: t.colors.accent.aqua,
  },
  pursueNote: {
    width: '100%',
  },
  pursueInfo: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 160,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  pursueTap: {
    minHeight: 44,
    justifyContent: 'center',
  },
  pursueTapDisabled: {
    opacity: 0.4,
  },
  pursueClose: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pursueCloseCorner: {
    position: 'absolute',
    top: t.spacing[2],
    right: t.spacing[2],
  },
  noticeClose: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  noticeBody: {
    flex: 1,
    minWidth: 0,
  },
  // ── Place row above the map: one chip per amenity type ──────────────────────
  chipRow: {
    // A horizontal ScrollView grows to fill the column by default.
    flexGrow: 0,
    flexShrink: 0,
  },
  // Five chips must fit a 430 pt screen, so the gap, the end padding and the chips' own padding are tight.
  chipRowContent: {
    gap: t.spacing[1],
    paddingLeft: t.spacing[4],
    paddingRight: t.spacing[2],
    paddingBottom: t.spacing[2],
  },
  chip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[1],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.elevated,
  },
  chipOn: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  chipText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  chipTextOn: {
    color: t.colors.accent.aqua,
  },
  // Tap-to-create hint, centred in the top slot, non-interactive.
  mapHint: {
    alignSelf: 'center',
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.shade[10],
  },
  mapHintText: {
    ...typeStyle('caption'),
    color: t.colors.text.onAccent,
  },
  // "Add meeting point" placement toggle, pinned bottom-right just above the "find me"
  // FAB: a round button when idle, a pill with "Cancel" when armed (aqua fill; coral is danger/SOS-only).
  dropPinButton: {
    position: 'absolute',
    right: t.spacing[4] + 8,
    bottom: t.spacing[2] + 64 + t.spacing[3] + 48 + t.spacing[3],
    minWidth: 48,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    ...elevation.low,
  },
  dropPinButtonActive: {
    right: t.spacing[4],
    paddingHorizontal: t.spacing[3],
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.accent.aqua,
  },
  dropPinText: {
    ...typeStyle('caption', 600),
  },
  dropPinBadge: {
    position: 'absolute',
    top: t.spacing[2],
    right: t.spacing[2],
  },
  dropPinTextActive: {
    // Ink for a filled aqua surface: onAccent (white) is under 3:1 on the Stage theme's aqua.
    color: t.colors.text.onLightAccent,
  },
  locateBlock: {
    alignItems: 'flex-start',
    gap: t.spacing[2],
  },
  locateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  fallbackContent: {
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  fallbackHead: {
    gap: t.spacing[3],
  },
  zoneSwatch: {
    width: iconSize.action,
    height: iconSize.action,
    borderRadius: t.radii.default,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.amber,
    backgroundColor: t.colors.amberAlpha[12],
  },
  bannerText: {
    ...typeStyle('caption'),
    // Neutral tone: amber icon + border already signal "offline"; muted text
    // keeps this informational ("here's what you get offline") rather than
    // reading as an error/warning.
    color: t.colors.text.muted,
    flexShrink: 1,
  },
  emptyBlock: {
    alignItems: 'center',
    gap: t.spacing[2],
    paddingVertical: t.spacing[6],
  },
  emptyTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  emptyMsg: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[3],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  sosRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[3],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.coral,
    backgroundColor: t.colors.ring.coral,
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowLabel: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  rowSub: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  rowCoord: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  rowCoordMuted: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  sectionLabel: {
    ...typeStyle('caption', 600),
    color: t.colors.text.muted,
    paddingTop: t.spacing[2],
  },
  amenityGroup: {
    gap: t.spacing[2],
  },
  groupLabel: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  stageNote: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textAlign: 'center',
    paddingTop: t.spacing[2],
  },
}));
