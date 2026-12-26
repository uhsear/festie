import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, View, Text, ScrollView, type ScrollViewInstance } from 'react-native';
import AppPressable from '../../components/AppPressable';
import Button from '../../components/Button';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { api, fetchDeletedNotice, isApiClientError, mapErrorToUserMessage, uploadSiteplanImage } from '@festie/shared/services';
import type { FestivalScope } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores';
import {
  applyMapTap,
  previewMapConfig,
  removeAmenity,
  setAmenityLabel as renameAmenity,
  setZoneLabel as renameZone,
  parseLatLng,
  farMapPoints,
  LAT_LNG_ERROR,
  mapDetailAfterSave,
  mapFormFrom,
  mapFormRequest,
  mapSaveBlocker,
  MAP_CONFLICT_COPY,
  rebaseMapForm,
  buildZoneFeature,
  appendZone,
  removeZone,
  extractZones,
  ZONE_PALETTE,
  buildSiteplan,
  setSiteplan,
  removeSiteplan,
  extractSiteplan,
  isHttpsUrl,
  clampOpacity,
  SITEPLAN_DEFAULT_OPACITY,
} from '@festie/shared/utils';
import type { ArmedTarget, MapFestivalDetail as FestivalDetail, MapStageRow as StageEdit, Vertex } from '@festie/shared/utils';
import type { AmenityType, Festival, FestivalMapConfig, Stage } from '@festie/shared/types';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import { ConfirmDialog, useNoticeScroll } from '../../components/admin';
import type { AuthoringMode } from '../../lib/webviewBridge';
import { MAX_FONT_SCALE, useTokens } from '../../hooks/useTokens';
import MapAuthoringPane from '../../components/admin/festival-map/MapAuthoringPane';
import { MAP_SAVED_REFRESH_FAILED_MESSAGE } from '../../components/admin/festival-map/zoneDrawing';
import VenueSection from '../../components/admin/festival-map/VenueSection';
import StageLocationsSection from '../../components/admin/festival-map/StageLocationsSection';
import ZonesSection from '../../components/admin/festival-map/ZonesSection';
import SitePlanSection from '../../components/admin/festival-map/SitePlanSection';
import AmenitiesSection from '../../components/admin/festival-map/AmenitiesSection';
import { useStyles } from '../../components/admin/festival-map/styles';

/**
 * Admin — Festival MAP editor (Phase D). The geo-authoring counterpart to
 * festival-edit.tsx: it owns placing/moving stage pins and dropping amenity
 * markers on the actual map, then persists via the SAME PUT /admin/festivals/:id
 * write path (per-stage latitude/longitude on stageRows + festival.mapConfig).
 *
 * Lives under app/admin/ so the root AuthGate (seg[0]==='admin') guards it; a
 * non-admin who reaches it sees the "Admins only" empty state (mirrors
 * festival-edit's guard).
 *
 * The map is the OfflineMap WebView in authoring mode. Authoring REUSES the
 * existing tap-to-place path: arming a target puts the map in placement mode, the
 * next single tap reports its coordinate via onMapPress, and we apply it to the
 * armed target (a stage pin, or a new amenity of the selected palette type). No
 * new tap channel, CSP, host-allowlist, or serializer change — see webviewBridge.
 *
 *   ?id=<festivalId>  (required — there's nothing to map without a festival)
 *   ?stageId=<stageId> (optional — arms that stage for placement once loaded)
 *   ?scope=admin|manage (default admin) — manage is the organizer map editor (web FestivalMapEditor scope 'manage'):
 *   the festival loads and saves through /manage/festivals, and the site-plan upload is left out because it is an admin route.
 *
 * Save: PUT /admin/festivals/:id with name, location, timeZone, the edited stage
 * coords and mapConfig. The map save never sends lineup data: it leaves out `days`,
 * so the server keeps every day and set untouched. expectedUpdatedAt guards
 * against saving over a newer version.
 */

const MAX_SITEPLAN_BYTES = 10 * 1024 * 1024;

interface LeaveGuardNavigation {
  addListener: (
    type: 'beforeRemove',
    listener: (e: { preventDefault: () => void; data: { action: unknown } }) => void,
  ) => () => void;
  dispatch: (action: never) => void;
}

export default function FestivalMapEditorScreen() {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const { id, stageId: routeStageId, scope: scopeParam } = useLocalSearchParams<{ id?: string; stageId?: string; scope?: string }>();
  const scope: FestivalScope = scopeParam === 'manage' ? 'manage' : 'admin';
  const manage = scope === 'manage';
  // The server enforces access whatever the screen shows; an organizer without access gets a 403 below.
  const allowed = isAdmin || manage;
  const editingId = typeof id === 'string' && id.length > 0 ? id : null;

  const [name, setName] = useState('');
  const [stages, setStages] = useState<StageEdit[]>([]);
  const [mapConfig, setMapConfig] = useState<FestivalMapConfig | null>(null);
  // Non-geo fields we must round-trip verbatim on save (the server merges by id).
  const [detail, setDetail] = useState<FestivalDetail | null>(null);

  const [loading, setLoading] = useState(!!editingId);
  const [loadError, setLoadError] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [deletedNotice, setDeletedNotice] = useState<Awaited<ReturnType<typeof fetchDeletedNotice>>>(null);
  const [saving, setSaving] = useState(false);
  // A fresh object per error, so the same message twice still scrolls to the top and is announced.
  const [formNotice, setFormNotice] = useState<{ text: string; ok?: boolean } | null>(null);
  const scrollRef = useNoticeScroll<ScrollViewInstance>(formNotice);
  const setFormError = useCallback((text: string | null) => setFormNotice(text ? { text } : null), []);
  const [mapHidden, setMapHidden] = useState(false);
  // Dirty flag: flipped by the geo edit handlers only (never by the initial
  // load hydration), so Cancel can tell an untouched map from one with
  // unsaved pin/zone/amenity/siteplan edits. Simplest honest signal — no deep compare.
  const [touched, setTouched] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  // Venue point (festival latitude/longitude) the map and weather use. Only sent on
  // save when the admin changed it, so a save never overwrites a server geocode.
  const [venue, setVenueState] = useState<{ latitude: number; longitude: number } | null>(null);
  const [venueDirty, setVenueDirty] = useState(false);
  const [venueText, setVenueText] = useState('');
  const [venueError, setVenueError] = useState<string | null>(null);
  const [stageText, setStageTextState] = useState<Record<string, string>>({});
  const [stageErrors, setStageErrors] = useState<Record<string, string>>({});
  // Shrink the map while the keyboard is up so the field being edited keeps room.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const armedFromRoute = useRef(false);
  // The newest edits, for a save that was refused while the person kept editing.
  const latest = useRef({ stages, mapConfig, venue, venueDirty });
  useEffect(() => {
    latest.current = { stages, mapConfig, venue, venueDirty };
  }, [stages, mapConfig, venue, venueDirty]);
  // Parts of the map that both this person and someone else changed. `keep` puts this person's version on top of theirs.
  const [conflict, setConflict] = useState<{ parts: string[]; keep: () => void } | null>(null);
  // Counts edits, so a save can tell whether the map changed after its request was built.
  const edits = useRef(0);
  const setVenue = useCallback((next: { latitude: number; longitude: number }) => {
    edits.current += 1;
    setTouched(true);
    setVenueDirty(true);
    setVenueState(next);
  }, []);
  const updateStages = useCallback((updater: (prev: StageEdit[]) => StageEdit[]) => {
    edits.current += 1;
    setTouched(true);
    setStages(updater);
  }, []);
  const updateMapConfig = useCallback((updater: (prev: FestivalMapConfig | null) => FestivalMapConfig | null) => {
    edits.current += 1;
    setTouched(true);
    setMapConfig(updater);
  }, []);
  const [armed, setArmed] = useState<ArmedTarget>(null);
  // New-amenity label buffer (used when an amenity target is armed).
  const [amenityLabel, setAmenityLabel] = useState('');
  // Zone drawing (Phase 4A): in-progress polygon vertices + chosen color/label.
  const [draftVertices, setDraftVertices] = useState<Vertex[]>([]);
  const [zoneColor, setZoneColor] = useState<string>(ZONE_PALETTE[0].color);
  const [zoneLabel, setZoneLabel] = useState('');
  const isDrawingZone = armed?.kind === 'zone';
  // Site-plan overlay (Phase 4B): https image URL + opacity are typed fields; the
  // 4 corners are tapped on the map (TL, TR, BR, BL) while armed. Committed
  // corners live in mapConfig.siteplan.
  const [siteplanUrl, setSiteplanUrl] = useState('');
  const [siteplanOpacity, setSiteplanOpacity] = useState<number>(SITEPLAN_DEFAULT_OPACITY);
  const [draftCorners, setDraftCorners] = useState<Vertex[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState<{ text: string; error: boolean } | null>(null);
  const isPlacingSiteplan = armed?.kind === 'siteplan';

  // ── Load ──────────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!editingId) return;
    setLoadError(false);
    setForbidden(false);
    try {
      const full = await api.get<FestivalDetail>(`/${scope}/festivals/${editingId}`);
      setDetail(full);
      setName(full.name || '');
      const form = mapFormFrom(full, (index) => `stage-${Date.now()}-${index}`);
      setStages(form.stages);
      setMapConfig(form.mapConfig);
      setVenueState(form.venue);
      setVenueDirty(false);
      if (routeStageId && !armedFromRoute.current && (full.stages || []).some((s) => s.id === routeStageId)) {
        armedFromRoute.current = true;
        setArmed({ kind: 'stage', stageId: routeStageId });
      }
      // The corners stay committed in mapConfig until the admin re-taps them.
      setSiteplanUrl(form.siteplanUrl);
      setSiteplanOpacity(form.siteplanOpacity);
    } catch (err: unknown) {
      if (isApiClientError(err) && (err.status === 403 || (scope === 'manage' && err.status === 404))) {
        if (scope === 'manage') setDeletedNotice(await fetchDeletedNotice(editingId));
        setForbidden(true);
      } else setLoadError(true);
    }
  }, [editingId, routeStageId, scope]);

  useEffect(() => {
    if (!allowed || !editingId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load-once guard: nothing to fetch for non-admins / missing id; clear the initial loading flag. Tied to the fetch lifecycle, not derivable from render inputs.
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    load().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, editingId, load]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(manage ? '/manage' : '/admin');
  }, [router, manage]);

  // Header back, the iOS swipe and Android hardware back all reach beforeRemove: hold them while the map
  // has unsaved edits (or a zone or site plan is half drawn) and ask first.
  // beforeRemove is a documented React Navigation event that expo-router's useNavigation types leave out.
  const navigation = useNavigation() as unknown as LeaveGuardNavigation;
  const allowLeave = useRef(false);
  const blockedAction = useRef<unknown>(null);
  // Typed but unapplied coordinates count as an edit: Save refuses them, and leaving would drop them.
  const pendingCoords = venueText.trim() !== '' || Object.values(stageText).some((v) => v.trim() !== '');
  const dirty = touched || draftVertices.length > 0 || draftCorners.length > 0 || pendingCoords;
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (allowLeave.current || !dirtyRef.current) return;
        e.preventDefault();
        blockedAction.current = e.data.action;
        setShowCancelConfirm(true);
      }),
    [navigation],
  );
  const discardAndLeave = () => {
    allowLeave.current = true;
    const action = blockedAction.current;
    blockedAction.current = null;
    if (action) navigation.dispatch(action as never);
    else goBack();
  };

  const previewConfig = useMemo(
    () =>
      previewMapConfig(mapConfig, {
        isDrawingZone,
        draftVertices,
        zoneColor,
        zoneLabel,
        isPlacingSiteplan,
        draftCorners,
        siteplanUrl,
        siteplanOpacity,
      }),
    [
      isDrawingZone,
      draftVertices,
      zoneColor,
      zoneLabel,
      mapConfig,
      isPlacingSiteplan,
      draftCorners,
      siteplanUrl,
      siteplanOpacity,
    ],
  );

  // Fold the live stages into a Festival-shaped object so OfflineMap can plot the
  // stage + amenity pins as they're authored (live preview). The cast is safe:
  // OfflineMap only reads stages[], mapConfig and the geocoded venue off this object.
  const mapFestival = useMemo(() => {
    return {
      id: editingId ?? 'draft',
      name,
      latitude: venue?.latitude ?? null,
      longitude: venue?.longitude ?? null,
      mapConfig: previewConfig,
      stages: stages as unknown as Stage[],
    } as Festival & { stages?: Stage[] };
  }, [editingId, name, venue, previewConfig, stages]);

  // The WebView authoring mode follows the armed target ('stage' / 'amenity' /
  // 'off'). Cosmetic on the WebView side; the tap still flows through onMapPress.
  const authoringMode: AuthoringMode =
    armed?.kind === 'venue' || armed?.kind === 'move-amenity' || armed?.kind === 'move-zone'
      ? 'stage'
      : (armed?.kind ?? 'off');

  // In-progress zone vertices / site-plan corners → per-tap dots on the map. Below
  // the polygon (3+) / overlay (4 corners) render threshold the preview shows
  // nothing, so these give the admin immediate "your tap landed here" feedback.
  const draftPoints = useMemo(
    () => (isDrawingZone ? draftVertices : isPlacingSiteplan ? draftCorners : []),
    [isDrawingZone, isPlacingSiteplan, draftVertices, draftCorners],
  );

  // Arming a target needs the map, so bring it back if the admin collapsed it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reopens the map when a placement is armed
    if (armed) setMapHidden(false);
  }, [armed]);

  // ── Placement: a map tap landed ─────────────────────────────────────────────
  const placePoint = useCallback(
    (target: ArmedTarget, coord: Vertex) => {
      const edit = applyMapTap(target, coord, amenityLabel);
      if (edit.draftVertices) setDraftVertices(edit.draftVertices);
      if (edit.draftCorners) setDraftCorners(edit.draftCorners);
      if (edit.venue) setVenue(edit.venue);
      if (edit.stages) updateStages(edit.stages);
      if (edit.mapConfig) updateMapConfig(edit.mapConfig);
      if (edit.amenityLabel !== undefined) setAmenityLabel(edit.amenityLabel);
      return edit.done;
    },
    [amenityLabel, updateStages, updateMapConfig, setVenue],
  );
  const handleMapPress = useCallback(
    (coord: Vertex) => {
      // Matches the WebView, which also disarms itself after a one-shot tap.
      if (placePoint(armed, coord)) setArmed(null);
    },
    [armed, placePoint],
  );

  // Points that are most likely typing errors. A swap replaces only that point and leaves the armed tool alone.
  const far = useMemo(() => farMapPoints({ stages, mapConfig, venue }, draftVertices), [stages, mapConfig, venue, draftVertices]);
  const farCorner = useMemo(() => farMapPoints({ stages, mapConfig, venue }, draftCorners).draft, [stages, mapConfig, venue, draftCorners]);
  const replaceAt = (index: number, coord: Vertex) => (prev: Vertex[]) => prev.map((p, i) => (i === index ? coord : p));

  const armStage = (stageId: string) =>
    setArmed((prev) => (prev?.kind === 'stage' && prev.stageId === stageId ? null : { kind: 'stage', stageId }));
  const armAmenity = (amenityType: AmenityType) =>
    setArmed((prev) =>
      prev?.kind === 'amenity' && prev.amenityType === amenityType ? null : { kind: 'amenity', amenityType },
    );

  const armVenue = () => setArmed((prev) => (prev?.kind === 'venue' ? null : { kind: 'venue' }));
  const armMoveAmenity = (amenityId: string) =>
    setArmed((prev) =>
      prev?.kind === 'move-amenity' && prev.id === amenityId ? null : { kind: 'move-amenity', id: amenityId },
    );
  const armMoveZone = (zoneId: string) =>
    setArmed((prev) => (prev?.kind === 'move-zone' && prev.id === zoneId ? null : { kind: 'move-zone', id: zoneId }));
  const applyVenueText = () => {
    const parsed = parseLatLng(venueText);
    if (!parsed) {
      setVenueError(LAT_LNG_ERROR);
      return;
    }
    setVenueError(null);
    setVenue(parsed);
    setVenueText('');
  };

  const setStageText = (stageId: string, text: string) => {
    setStageTextState((prev) => ({ ...prev, [stageId]: text }));
    setStageErrors((prev) => ({ ...prev, [stageId]: '' }));
  };
  const applyStageText = (stageId: string) => {
    const parsed = parseLatLng(stageText[stageId] ?? '');
    if (!parsed) {
      setStageErrors((prev) => ({ ...prev, [stageId]: LAT_LNG_ERROR }));
      return;
    }
    setStageTextState((prev) => ({ ...prev, [stageId]: '' }));
    updateStages((prev) => prev.map((st) => (st.id === stageId ? { ...st, ...parsed } : st)));
  };
  const clearStagePin = (stageId: string) =>
    updateStages((prev) => prev.map((s) => (s.id === stageId ? { ...s, latitude: null, longitude: null } : s)));
  const renameAmenityById = (amenityId: string, label: string) =>
    updateMapConfig((prev) => renameAmenity(prev, amenityId, label));
  const renameZoneById = (zoneId: string, label: string) => updateMapConfig((prev) => renameZone(prev, zoneId, label));
  const removeAmenityById = (amenityId: string) => updateMapConfig((prev) => removeAmenity(prev, amenityId));

  // ── Zone drawing controls ───────────────────────────────────────────────────
  const startZone = () => {
    setDraftVertices([]);
    setArmed({ kind: 'zone' });
  };
  const undoVertex = () => setDraftVertices((prev) => prev.slice(0, -1));
  const cancelZone = () => {
    setDraftVertices([]);
    setArmed(null);
  };
  const finishZone = () => {
    const feature = buildZoneFeature(draftVertices, { color: zoneColor, label: zoneLabel });
    if (feature) updateMapConfig((prev) => appendZone(prev, feature));
    setDraftVertices([]);
    setZoneLabel('');
    setArmed(null);
  };
  const removeZoneById = (zoneId: string) => updateMapConfig((prev) => removeZone(prev, zoneId));

  // ── Site-plan overlay controls (Phase 4B) ──────────────────────────────────
  // The committed site plan (corners + url + opacity), if any. The URL is an
  // admin-provided https link — Festie hosts no arbitrary uploads, so this REUSES
  // the same link-out pattern as crew photo albums (crewPhotoAlbumSchema), which
  // siteplanSchema was explicitly built to mirror. The 4 corners are tapped on
  // the map (same one-shot placement path as stage/amenity/zone authoring).
  const committedSiteplan = useMemo(() => extractSiteplan(mapConfig), [mapConfig]);
  // Convert stored [lng,lat] corners back to {latitude,longitude} for re-commits.
  const cornersToLatLng = (corners: [number, number][]) =>
    corners.map(([lng, lat]) => ({ latitude: lat, longitude: lng }));
  // Re-commit a site plan through the shared validator; no-op if it doesn't build.
  const recommitSiteplan = (url: string, corners: Vertex[], opacity: number) => {
    const sp = buildSiteplan(url, corners, opacity);
    if (sp) updateMapConfig((prev) => setSiteplan(prev, sp));
    return !!sp;
  };
  // Resumes corners that wait since another tool took over the map.
  const startSiteplanCorners = () => setArmed({ kind: 'siteplan' });
  const undoCorner = () => setDraftCorners((prev) => prev.slice(0, -1));
  const cancelSiteplanCorners = () => {
    setDraftCorners([]);
    setArmed(null);
  };
  const applySiteplanCorners = () => {
    if (recommitSiteplan(siteplanUrl, draftCorners, siteplanOpacity)) {
      setDraftCorners([]);
      setArmed(null);
    }
  };
  const onSiteplanUrlChange = (v: string) => {
    setSiteplanUrl(v);
    // Live-update a committed overlay's image when the URL stays valid.
    if (committedSiteplan && isHttpsUrl(v)) {
      recommitSiteplan(v, cornersToLatLng(committedSiteplan.corners), siteplanOpacity);
    }
  };
  const onSiteplanOpacityChange = (v: number) => {
    const op = clampOpacity(v);
    setSiteplanOpacity(op);
    if (committedSiteplan) recommitSiteplan(committedSiteplan.imageUrl, cornersToLatLng(committedSiteplan.corners), op);
  };
  const pickAndUploadSiteplan = async () => {
    if (!editingId) return;
    setUploadNote(null);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setUploadNote({ text: 'Allow photo access to upload a site plan.', error: true });
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });
      const asset = result.canceled ? null : result.assets?.[0];
      if (!asset) return;
      if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_SITEPLAN_BYTES) {
        setUploadNote({ text: 'The image must be 10 MB or smaller.', error: true });
        return;
      }
      setUploading(true);
      const blob = await (await fetch(asset.uri)).blob();
      const { imageUrl } = await uploadSiteplanImage(editingId, blob, asset.fileName ?? 'siteplan.jpg');
      onSiteplanUrlChange(imageUrl);
      setUploadNote({ text: 'Image uploaded. Now mark the four corners.', error: false });
    } catch (err: unknown) {
      setUploadNote({
        text: mapErrorToUserMessage(err, "Couldn't upload the image. Try again."),
        error: true,
      });
    } finally {
      setUploading(false);
    }
  };
  const removeSiteplanOverlay = () => {
    updateMapConfig((prev) => removeSiteplan(prev));
    setDraftCorners([]);
    setArmed((prev) => (prev?.kind === 'siteplan' ? null : prev));
  };

  const amenityFeatures = mapConfig?.amenities?.features ?? [];
  // Committed zones (the draft preview renders separately via previewConfig).
  const placedZones = useMemo(() => extractZones(mapConfig), [mapConfig]);

  // ── Save ────────────────────────────────────────────────────────────────────
  // Someone else saved first (web rebaseOnLatest). Their festival comes in under the map edits, so the next save keeps both.
  const rebaseOnLatest = async (loaded: FestivalDetail) => {
    try {
      const fresh = await api.get<FestivalDetail>(`/${scope}/festivals/${editingId}`);
      const newId = (index: number) => `stage-${Date.now()}-${index}`;
      const theirs = mapFormFrom(fresh, newId);
      const base = mapFormFrom(loaded, newId);
      const now = latest.current;
      const { form, conflicts } = rebaseMapForm(base, { ...now, venue: now.venueDirty ? now.venue : base.venue }, theirs);
      const keep = () => {
        setDetail(fresh);
        setName(fresh.name || '');
        setStages(form.stages);
        setMapConfig(form.mapConfig);
        setVenueState(form.venue);
        const siteplan = extractSiteplan(form.mapConfig);
        if (siteplan) {
          setSiteplanUrl(siteplan.imageUrl);
          setSiteplanOpacity(siteplan.opacity);
        }
        setFormNotice({ text: MAP_CONFLICT_COPY.kept });
      };
      if (conflicts.length > 0) setConflict({ parts: conflicts, keep });
      else keep();
    } catch (err: unknown) {
      console.warn('festival map: could not load the newer festival', err);
      setFormError(MAP_CONFLICT_COPY.loadFailed);
    }
  };

  const handleSave = async () => {
    if (!editingId || !detail) return;
    const blocker = mapSaveBlocker({ draftVertices, draftCorners, venueText, stageText });
    setFormError(blocker);
    if (blocker) return;
    const payload = mapFormRequest(detail, { stages, mapConfig, venue, venueDirty });
    const editsSent = edits.current;

    setSaving(true);
    try {
      const saved = (await api.put<void>(`/${scope}/festivals/${editingId}`, payload)) as { updatedAt?: string } | undefined;
      if (edits.current === editsSent) {
        setTouched(false);
        setVenueDirty(false);
      }
      // Stay on the map, and let Done be the exit. Only `detail` changes (the next save needs its updatedAt):
      // loading the server copy into the map would drop edits made since the save started. The answer names the
      // version. Load it only when the answer has none.
      if (saved?.updatedAt) {
        setDetail(mapDetailAfterSave(detail, payload, saved.updatedAt));
        setFormNotice({ text: 'Map saved.', ok: true });
        return;
      }
      try {
        setDetail(await api.get<FestivalDetail>(`/${scope}/festivals/${editingId}`));
        setFormNotice({ text: 'Map saved.', ok: true });
      } catch {
        setFormError(MAP_SAVED_REFRESH_FAILED_MESSAGE);
      }
    } catch (err: unknown) {
      if (isApiClientError(err) && err.code === 'FESTIVAL_CHANGED') await rebaseOnLatest(detail);
      else setFormError(mapErrorToUserMessage(err, "Couldn't save the map. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const goToFestivalEditor = () => {
    if (!editingId) return;
    allowLeave.current = true;
    router.dismissTo({ pathname: '/admin/festival-edit', params: { id: editingId, ...(manage ? { scope } : {}) } });
  };

  const headerTitle = name ? `Map: ${name}` : 'Edit festival map';

  // Non-admins never reach the editor (AuthGate also blocks the route).
  if (!allowed) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: headerTitle, headerShown: true }} />
        <EmptyState
          icon="lock-closed-outline"
          title="Admins only"
          message="This area is restricted to festival administrators."
        />
      </View>
    );
  }

  if (!editingId) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: headerTitle, headerShown: true }} />
        <EmptyState
          icon="map-outline"
          title="No festival selected"
          message="Open a festival in the editor, then choose Edit map."
        />
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: headerTitle, headerShown: true }} />
        <LoadingState label="Loading festival map" />
      </View>
    );
  }

  if (forbidden) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: headerTitle, headerShown: true }} />
        {deletedNotice ? (
          <EmptyState icon="lock-closed-outline" title={deletedNotice.title} message={deletedNotice.message} />
        ) : (
          <EmptyState icon="lock-closed-outline" title="No access" message="You can't edit the map for this festival." />
        )}
      </View>
    );
  }

  if (loadError && !detail) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: headerTitle, headerShown: true }} />
        <LoadErrorState
          title="Couldn't load festival"
          message="Something went wrong reaching the server."
          action={{ label: 'Try again', onPress: () => void load() }}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: headerTitle, headerShown: true, gestureEnabled: !dirty }} />

      {/* The map — half the screen; the toolbar scrolls beneath it. Authoring
          mode follows the armed target; a tap applies to that target. */}
      <AppPressable
        onPress={() => setMapHidden((v) => !v)}
        style={styles.mapToggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: !mapHidden }}
        accessibilityLabel={mapHidden ? 'Show the map' : 'Hide the map'}
      >
        <Ionicons name={mapHidden ? 'chevron-down' : 'chevron-up'} size={t.iconSize.sm} color={t.colors.text.secondary} />
        <Text style={styles.mapToggleText}>{mapHidden ? 'Show map' : 'Hide map'}</Text>
      </AppPressable>
      {mapHidden ? null : (
      <MapAuthoringPane
        amenityFeatures={amenityFeatures}
        armed={armed}
        compact={keyboardOpen}
        authoringMode={authoringMode}
        draftCorners={draftCorners}
        draftPoints={draftPoints}
        draftVertices={draftVertices}
        handleMapPress={handleMapPress}
        mapFestival={mapFestival}
        placedZones={placedZones}
        stages={stages}
      />
      )}

      <View style={styles.flex}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: t.spacing[8] },
          ]}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          {formNotice ? (
            <Text style={formNotice.ok ? styles.formOk : styles.formError} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {formNotice.text}
            </Text>
          ) : null}

          {/* Venue */}
          <VenueSection
            applyVenueText={applyVenueText}
            armVenue={armVenue}
            armed={armed}
            far={far.venue}
            onSwap={(coord) => placePoint({ kind: 'venue' }, coord)}
            setVenueError={setVenueError}
            setVenueText={setVenueText}
            venue={venue}
            venueError={venueError}
            venueText={venueText}
          />

          {/* Stage locations */}
          <StageLocationsSection
            applyStageText={applyStageText}
            armStage={armStage}
            armed={armed}
            clearStagePin={clearStagePin}
            far={far.byId}
            onSwap={(stageId, coord) => placePoint({ kind: 'stage', stageId }, coord)}
            goToFestivalEditor={goToFestivalEditor}
            organizer={manage}
            setShowLeaveConfirm={setShowLeaveConfirm}
            setStageText={setStageText}
            stageErrors={stageErrors}
            stages={stages}
            stageText={stageText}
            touched={touched}
          />

          {/* Zones (camping / VIP / no-go / parking) */}
          <ZonesSection
            applyCoordinate={handleMapPress}
            armMoveZone={armMoveZone}
            armed={armed}
            cancelZone={cancelZone}
            draftVertices={draftVertices}
            far={far}
            onSwapVertex={(index, coord) => setDraftVertices(replaceAt(index, coord))}
            finishZone={finishZone}
            isDrawingZone={isDrawingZone}
            mapConfig={mapConfig}
            placedZones={placedZones}
            removeZoneById={removeZoneById}
            renameZoneById={renameZoneById}
            setZoneColor={setZoneColor}
            setZoneLabel={setZoneLabel}
            startZone={startZone}
            undoVertex={undoVertex}
            zoneColor={zoneColor}
            zoneLabel={zoneLabel}
          />

          {/* Site plan overlay */}
          {manage ? null : (
          <SitePlanSection
            applyCoordinate={handleMapPress}
            applySiteplanCorners={applySiteplanCorners}
            cancelSiteplanCorners={cancelSiteplanCorners}
            committedSiteplan={committedSiteplan}
            draftCorners={draftCorners}
            farCorner={farCorner}
            onSwapCorner={(index, coord) => setDraftCorners(replaceAt(index, coord))}
            isPlacingSiteplan={isPlacingSiteplan}
            onSiteplanOpacityChange={onSiteplanOpacityChange}
            onSiteplanUrlChange={onSiteplanUrlChange}
            pickAndUploadSiteplan={pickAndUploadSiteplan}
            removeSiteplanOverlay={removeSiteplanOverlay}
            siteplanOpacity={siteplanOpacity}
            siteplanUrl={siteplanUrl}
            startSiteplanCorners={startSiteplanCorners}
            undoCorner={undoCorner}
            uploadNote={uploadNote}
            uploading={uploading}
          />
          )}

          {/* Amenities */}
          <AmenitiesSection
            applyCoordinate={handleMapPress}
            amenityFeatures={amenityFeatures}
            amenityLabel={amenityLabel}
            armAmenity={armAmenity}
            armMoveAmenity={armMoveAmenity}
            armed={armed}
            far={far.byId}
            onSwap={(amenityId, coord) => placePoint({ kind: 'move-amenity', id: amenityId }, coord)}
            mapConfig={mapConfig}
            removeAmenityById={removeAmenityById}
            renameAmenityById={renameAmenityById}
            setAmenityLabel={setAmenityLabel}
          />
        </ScrollView>
      </View>
      {/* Save stays on screen however long the form gets. */}
      <View
        style={[
          styles.actions,
          {
            marginTop: 0,
            paddingHorizontal: t.spacing[4],
            paddingTop: t.spacing[3],
            paddingBottom: Math.max(t.spacing[3], insets.bottom),
            borderTopWidth: 1,
            borderTopColor: t.colors.border.default,
            backgroundColor: t.colors.bg.primary,
          },
        ]}
      >
        <Button
          label={dirty ? 'Cancel' : 'Done'}
          variant="secondary"
          onPress={() => (dirty ? setShowCancelConfirm(true) : goBack())}
          disabled={saving}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={styles.flexBtn}
        />
        <Button
          label="Save map"
          loadingLabel="Saving…"
          loading={saving}
          onPress={() => void handleSave()}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={styles.flexBtn}
        />
      </View>

      <ConfirmDialog
        visible={conflict !== null}
        title={MAP_CONFLICT_COPY.title}
        message={MAP_CONFLICT_COPY.message(conflict?.parts ?? [])}
        confirmLabel={MAP_CONFLICT_COPY.confirm}
        onConfirm={() => {
          conflict?.keep();
          setConflict(null);
        }}
        onCancel={() => setConflict(null)}
      />
      <ConfirmDialog
        visible={showLeaveConfirm}
        title="Leave the map editor?"
        message="Your map changes are not saved yet."
        confirmLabel="Leave without saving"
        destructive
        onConfirm={() => {
          setShowLeaveConfirm(false);
          goToFestivalEditor();
        }}
        onCancel={() => setShowLeaveConfirm(false)}
      />
      <ConfirmDialog
        visible={showCancelConfirm}
        title="Discard changes?"
        message="You have unsaved map edits. Leaving now discards them."
        confirmLabel="Discard"
        destructive
        onConfirm={() => {
          setShowCancelConfirm(false);
          discardAndLeave();
        }}
        onCancel={() => {
          blockedAction.current = null;
          setShowCancelConfirm(false);
        }}
      />
    </View>
  );
}
