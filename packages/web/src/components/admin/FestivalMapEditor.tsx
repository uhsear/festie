import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { api, ApiClientError } from '@festie/shared/services/api';
import { uploadSiteplanImage } from '@festie/shared/services';
import {
  amenityCount,
  applyMapTap,
  previewMapConfig,
  removeAmenity,
  setAmenityLabel as renameAmenity,
  setZoneLabel as renameZone,
  parseLatLng,
  farMapPoints,
  LAT_LNG_ERROR,
  mapFormFrom,
  mapDetailAfterSave,
  mapFormRequest,
  mapSaveBlocker,
  MAP_CONFLICT_COPY,
  rebaseMapForm,
  humanizeAmenityType,
  buildZoneFeature,
  appendZone,
  removeZone,
  zoneCount,
  extractZones,
  ZONE_PALETTE,
  buildSiteplan,
  setSiteplan,
  removeSiteplan,
  extractSiteplan,
  isHttpsUrl,
  clampOpacity,
  SITEPLAN_DEFAULT_OPACITY,
  isPmtilesInput,
  PMTILES_PATH_RE,
  setOfflineBasemap,
  SITEPLAN_CORNER_LABELS,
  SITEPLAN_CORNER_COUNT,
} from '@festie/shared/utils';
import type { ArmedTarget, MapFestivalDetail as FestivalDetail, MapStageRow as StageEdit, Vertex } from '@festie/shared/utils';
import type { AmenityType, Festival, FestivalMapConfig, Stage } from '@festie/shared/types';
import { useToast } from '../../lib/toastContext';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { STICKY_BAR_CONTROLS, stickyBarRef } from '../../lib/stickyBar';
import { cn } from '../../lib/utils';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import LoadingState from '../ui/LoadingState';
import FarPointNote from './FarPointNote';
import MapAmenitiesPanel from './MapAmenitiesPanel';
import MapBasemapPanel from './MapBasemapPanel';
import MapSiteplanPanel from './MapSiteplanPanel';
import MapZonesPanel from './MapZonesPanel';
import { COMPACT_INPUT_CLASS, PANEL_CLASS } from './adminStyles';

// The map is heavy (MapLibre); lazy-load it exactly like the crew surface does so
// it never lands in the admin bundle until the map editor opens.
const PlainMap = lazy(() => import('../crew/crew-map/PlainMap'));

/**
 * Admin — web festival MAP editor (Phase D parity with the mobile
 * app/admin/festival-map.tsx screen).
 *
 * Places/moves stage pins and drops amenity markers on the real web map
 * (MapLibre directly — no WebView bridge, that's mobile-only), then persists via
 * the SAME PUT /admin/festivals/:id write path: per-stage latitude/longitude on
 * the stage rows + festival.mapConfig. All authoring math is the shared pure
 * `@festie/shared` mapAuthoring helpers, so web + mobile stay in parity.
 *
 * Loads the FULL festival (stages/timeZone) and round-trips the non-geo fields
 * on save. The save never sends `days`, so it never touches lineup data.
 */

const MAX_SITEPLAN_BYTES = 10 * 1024 * 1024;

interface FestivalMapEditorProps {
  festivalId: string;
  /** The map was saved, so any copy of the festival the parent holds is old. */
  onSaved?: () => void;
  /** Back to the festival list/edit view. */
  onClose: () => void;
  /** Leave the map for the festival editor (shown when the festival has no stages). */
  onEditFestival?: () => void;
  /** `manage` is an organizer: the festival loads and saves through /manage, and the site-plan overlay is left out (C17). */
  scope?: 'admin' | 'manage';
}

export default function FestivalMapEditor({ festivalId, onSaved, onClose, onEditFestival, scope = 'admin' }: FestivalMapEditorProps) {
  const { toast, toastError } = useToast();

  const [name, setName] = useState('');
  const [stages, setStages] = useState<StageEdit[]>([]);
  const [mapConfig, setMapConfig] = useState<FestivalMapConfig | null>(null);
  const [detail, setDetail] = useState<FestivalDetail | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  // Set by every edit handler, never by the load, so leaving can warn about unsaved changes.
  // Venue: the festival latitude/longitude the map camera and weather use.
  const [venue, setVenue] = useState<Vertex | null>(null);
  const [venueDirty, setVenueDirty] = useState(false);
  const [venueText, setVenueText] = useState('');
  const [venueError, setVenueError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [armed, setArmed] = useState<ArmedTarget>(null);
  const [stageText, setStageText] = useState<Record<string, string>>({});
  const [stageErrors, setStageErrors] = useState<Record<string, string>>({});
  const mapRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  // The Set/Move buttons sit far below the map on a phone, so bring the map into view once armed.
  useEffect(() => {
    const el = mapRef.current;
    if (!armed || !el || typeof el.scrollIntoView !== 'function') return;
    const { top, bottom } = el.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight) el.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [armed, reducedMotion]);
  const [amenityLabel, setAmenityLabel] = useState('');
  // Zone drawing (Phase 4A): the in-progress polygon vertices + the chosen
  // color/label. Committed on "Finish"; the preview shows the draft live.
  const [draftVertices, setDraftVertices] = useState<Vertex[]>([]);
  const [zoneColor, setZoneColor] = useState<string>(ZONE_PALETTE[0].color);
  const [zoneLabel, setZoneLabel] = useState('');
  const isDrawingZone = armed?.kind === 'zone';
  // Site-plan overlay (Phase 4B): the https image URL + opacity are edited fields;
  // the 4 corners are tapped on the map (TL, TR, BR, BL) while armed. The
  // committed corners live in mapConfig.siteplan.
  const [siteplanUrl, setSiteplanUrl] = useState('');
  const [siteplanOpacity, setSiteplanOpacity] = useState<number>(SITEPLAN_DEFAULT_OPACITY);
  const [draftCorners, setDraftCorners] = useState<Vertex[]>([]);
  // Offline basemap: the typed file and credit. A value that is not valid is shown but never put in mapConfig.
  const [basemapUrl, setBasemapUrl] = useState('');
  const [basemapCredit, setBasemapCredit] = useState('');
  const isPlacingSiteplan = armed?.kind === 'siteplan';
  // Snapshot of what was loaded or last saved; the editor is dirty when it differs, or when started work is not applied.
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const saveBlocker = mapSaveBlocker({ draftVertices, draftCorners, venueText, stageText });
  const dirty =
    snapshot !== null && (JSON.stringify({ stages, mapConfig }) !== snapshot || venueDirty || saveBlocker !== null);
  const { confirmLeave, guardDialog } = useUnsavedChangesGuard(dirty);
  // The newest edits, for a save that was refused while the person kept editing.
  const latest = useRef({ stages, mapConfig, venue, venueDirty });
  latest.current = { stages, mapConfig, venue, venueDirty };
  // Parts of the map that both this editor and someone else changed. `keep` puts this editor's version on top of theirs.
  const [conflict, setConflict] = useState<{ parts: string[]; keep: () => void } | null>(null);

  const load = useCallback(async () => {
    setLoadError(false);
    setLoading(true);
    try {
      const full = await api.get<FestivalDetail>(`/${scope}/festivals/${festivalId}`);
      setDetail(full);
      setName(full.name || '');
      const form = mapFormFrom(full, (index) => `stage-${Date.now()}-${index}`);
      setStages(form.stages);
      setMapConfig(form.mapConfig);
      setSnapshot(JSON.stringify({ stages: form.stages, mapConfig: form.mapConfig }));
      setVenue(form.venue);
      setVenueDirty(false);
      // The corners stay committed in mapConfig until the admin re-taps them.
      setSiteplanUrl(form.siteplanUrl);
      setSiteplanOpacity(form.siteplanOpacity);
      setBasemapUrl(full.mapConfig?.offlineBasemap?.pmtilesUrl ?? '');
      setBasemapCredit(full.mapConfig?.offlineBasemap?.attribution ?? '');
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [festivalId, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  const editStages = useCallback((updater: (prev: StageEdit[]) => StageEdit[]) => {
    setStages(updater);
  }, []);
  const editMapConfig = useCallback((updater: (prev: FestivalMapConfig | null) => FestivalMapConfig | null) => {
    setMapConfig(updater);
  }, []);
  // Counts venue edits, so a save can tell whether the venue moved after its request was built.
  const venueEdits = useRef(0);
  const applyVenue = useCallback((next: Vertex) => {
    venueEdits.current += 1;
    setVenueDirty(true);
    setVenue(next);
  }, []);

  const previewConfig = useMemo(() => {
    const cfg = previewMapConfig(mapConfig, {
      isDrawingZone,
      draftVertices,
      zoneColor,
      zoneLabel,
      isPlacingSiteplan,
      draftCorners,
      siteplanUrl,
      siteplanOpacity,
    });
    // A typed /tiles/ path becomes an absolute URL only when the server saves it, so resolve it here to
    // let the preview use the file before Save.
    const typed = cfg?.offlineBasemap?.pmtilesUrl;
    if (cfg && typeof typed === 'string' && PMTILES_PATH_RE.test(typed)) {
      return setOfflineBasemap(cfg, `${window.location.origin}${typed}`, cfg.offlineBasemap?.attribution);
    }
    return cfg;
  }, [
    isDrawingZone,
    draftVertices,
    zoneColor,
    zoneLabel,
    mapConfig,
    isPlacingSiteplan,
    draftCorners,
    siteplanUrl,
    siteplanOpacity,
  ]);

  // Fold stages into a Festival-shaped object for the live map preview. The
  // cast is safe: PlainMap reads only stages[], mapConfig and the geocoded venue
  // (the camera fallback, so an unmapped festival opens on its grounds).
  const mapFestival = useMemo(
    () =>
      ({
        id: festivalId,
        name,
        latitude: venue?.latitude ?? null,
        longitude: venue?.longitude ?? null,
        mapConfig: previewConfig,
        stages: stages as unknown as Stage[],
      }) as Festival & { stages?: Stage[] },
    [festivalId, name, venue, previewConfig, stages],
  );

  const placePoint = useCallback(
    (target: ArmedTarget, coord: Vertex) => {
      const edit = applyMapTap(target, coord, amenityLabel);
      if (edit.draftVertices) setDraftVertices(edit.draftVertices);
      if (edit.draftCorners) setDraftCorners(edit.draftCorners);
      if (edit.venue) applyVenue(edit.venue);
      if (edit.stages) editStages(edit.stages);
      if (edit.mapConfig) editMapConfig(edit.mapConfig);
      if (edit.amenityLabel !== undefined) setAmenityLabel(edit.amenityLabel);
      return edit.done;
    },
    [amenityLabel, applyVenue, editMapConfig, editStages],
  );
  const handleMapClick = useCallback(
    (coord: Vertex) => {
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
  const armMoveAmenity = (id: string) =>
    setArmed((prev) => (prev?.kind === 'move-amenity' && prev.id === id ? null : { kind: 'move-amenity', id }));
  const armMoveZone = (id: string) =>
    setArmed((prev) => (prev?.kind === 'move-zone' && prev.id === id ? null : { kind: 'move-zone', id }));
  const applyVenueText = () => {
    const parsed = parseLatLng(venueText);
    if (!parsed) {
      setVenueError(LAT_LNG_ERROR);
      return;
    }
    setVenueError(null);
    setVenueText('');
    applyVenue(parsed);
  };

  const applyStageText = (stageId: string) => {
    const parsed = parseLatLng(stageText[stageId] ?? '');
    if (!parsed) {
      setStageErrors((prev) => ({ ...prev, [stageId]: LAT_LNG_ERROR }));
      return;
    }
    setStageErrors((prev) => ({ ...prev, [stageId]: '' }));
    setStageText((prev) => ({ ...prev, [stageId]: '' }));
    editStages((prev) => prev.map((s) => (s.id === stageId ? { ...s, ...parsed } : s)));
  };
  const clearStagePin = (stageId: string) =>
    editStages((prev) => prev.map((s) => (s.id === stageId ? { ...s, latitude: null, longitude: null } : s)));
  const removeAmenityById = (amenityId: string) => editMapConfig((prev) => removeAmenity(prev, amenityId));
  const renameAmenityById = (amenityId: string, label: string) =>
    editMapConfig((prev) => renameAmenity(prev, amenityId, label));
  const renameZoneById = (zoneId: string, label: string) => editMapConfig((prev) => renameZone(prev, zoneId, label));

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
    if (feature) editMapConfig((prev) => appendZone(prev, feature));
    setDraftVertices([]);
    setZoneLabel('');
    setArmed(null);
  };
  const removeZoneById = (zoneId: string) => editMapConfig((prev) => removeZone(prev, zoneId));

  const onBasemapChange = (url: string, credit: string) => {
    setBasemapUrl(url);
    setBasemapCredit(credit);
    const value = url.trim();
    if (value === '') editMapConfig((prev) => (prev ? setOfflineBasemap(prev, null) : prev));
    else if (isPmtilesInput(value)) editMapConfig((prev) => setOfflineBasemap(prev, value, credit));
  };

  // ── Site-plan overlay controls (Phase 4B) ──────────────────────────────────
  // The committed site plan (corners + url + opacity), if any.
  const committedSiteplan = useMemo(() => extractSiteplan(mapConfig), [mapConfig]);
  // Convert stored [lng,lat] corners back to {latitude,longitude} for re-commits.
  const cornersToLatLng = (corners: [number, number][]) =>
    corners.map(([lng, lat]) => ({ latitude: lat, longitude: lng }));
  // Re-commit a site plan through the shared validator; no-op if it doesn't build.
  const recommitSiteplan = (url: string, corners: Vertex[], opacity: number) => {
    const sp = buildSiteplan(url, corners, opacity);
    if (sp) editMapConfig((prev) => setSiteplan(prev, sp));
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
  const onSiteplanFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_SITEPLAN_BYTES) {
      setUploadError('The image must be 10 MB or smaller.');
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const { imageUrl } = await uploadSiteplanImage(festivalId, file, file.name);
      onSiteplanUrlChange(imageUrl);
      toast('Image uploaded. Now mark the four corners.', 'success');
    } catch (err: unknown) {
      toastError(err, "Couldn't upload the image. Try again.");
    } finally {
      setUploading(false);
    }
  };
  const removeSiteplanOverlay = () => {
    editMapConfig((prev) => removeSiteplan(prev));
    setDraftCorners([]);
    setArmed((prev) => (prev?.kind === 'siteplan' ? null : prev));
  };

  // Per-tap draft dots for the live preview (web-parity with native OfflineMap):
  // the in-progress zone vertices while drawing, or the site-plan corners while
  // placing. Empty otherwise — no dots drawn.
  const draftPoints = isDrawingZone ? draftVertices : isPlacingSiteplan ? draftCorners : [];

  const amenityFeatures = mapConfig?.amenities?.features ?? [];
  // Committed zones (the draft preview is rendered separately via previewConfig).
  const placedZones = useMemo(() => extractZones(mapConfig), [mapConfig]);

  // A typed value that is not valid is never put in mapConfig, so saving would silently keep the old one.
  const basemapInvalid = scope === 'admin' && basemapUrl.trim() !== '' && !isPmtilesInput(basemapUrl.trim());

  // Someone else saved first. Their festival comes in under the map edits, so the next save keeps both.
  const rebaseOnLatest = async (loaded: FestivalDetail) => {
    try {
      const fresh = await api.get<FestivalDetail>(`/${scope}/festivals/${festivalId}`);
      const newId = (index: number) => `stage-${Date.now()}-${index}`;
      const theirs = mapFormFrom(fresh, newId);
      const base = mapFormFrom(loaded, newId);
      const now = latest.current;
      const { form, conflicts } = rebaseMapForm(base, { ...now, venue: now.venueDirty ? now.venue : base.venue }, theirs);
      const keep = () => {
        setDetail(fresh);
        setName(fresh.name || '');
        setSnapshot(JSON.stringify({ stages: theirs.stages, mapConfig: theirs.mapConfig }));
        setStages(form.stages);
        setMapConfig(form.mapConfig);
        setVenue(form.venue);
        const siteplan = extractSiteplan(form.mapConfig);
        if (siteplan) {
          setSiteplanUrl(siteplan.imageUrl);
          setSiteplanOpacity(siteplan.opacity);
        }
        setBasemapUrl(form.mapConfig?.offlineBasemap?.pmtilesUrl ?? '');
        setBasemapCredit(form.mapConfig?.offlineBasemap?.attribution ?? '');
        toast(MAP_CONFLICT_COPY.kept, 'info');
      };
      if (conflicts.length > 0) setConflict({ parts: conflicts, keep });
      else keep();
    } catch (err: unknown) {
      console.warn('Could not load the newer festival', err);
      toast(MAP_CONFLICT_COPY.loadFailed, 'error');
    }
  };

  const handleSave = async () => {
    if (!detail || basemapInvalid) return;
    if (saveBlocker) {
      toast(saveBlocker, 'error');
      return;
    }
    const payload = mapFormRequest(detail, { stages, mapConfig, venue, venueDirty });
    const venueEditsSent = venueEdits.current;

    setSaving(true);
    try {
      const saved = await api.put<{ updatedAt?: string } | undefined>(`/${scope}/festivals/${festivalId}`, payload);
      toast('Festival map saved', 'success');
      setSnapshot(JSON.stringify({ stages, mapConfig }));
      if (venueEdits.current === venueEditsSent) setVenueDirty(false);
      setArmed(null);
      setJustSaved(true);
      onSaved?.();
      // Stay on the map. The answer names the version the next save starts from. Load it only when the answer has none.
      if (saved?.updatedAt) {
        setDetail(mapDetailAfterSave(detail, payload, saved.updatedAt));
        return;
      }
      try {
        setDetail(await api.get<FestivalDetail>(`/${scope}/festivals/${festivalId}`));
      } catch (err: unknown) {
        toastError(err, 'The map saved, but it could not refresh. Reopen the map before you save again.');
      }
    } catch (err: unknown) {
      if (err instanceof ApiClientError && err.code === 'FESTIVAL_CHANGED') await rebaseOnLatest(detail);
      else toastError(err, "Couldn't save the map. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading festival map…" />;
  }
  if (loadError) {
    return (
      <div className="flex flex-col items-center gap-3 py-12">
        <p role="alert" className="text-sm text-text-secondary">Couldn’t load this festival. Check your connection, then try again.</p>
        <Button onClick={() => void load()}>Try again</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Live map preview. Tapping or clicking the map applies to the armed target. */}
      <div className="relative" ref={mapRef}>
        <Suspense fallback={<div className="h-72 flex-center text-text-muted">Loading map…</div>}>
          <PlainMap
            meetingPoints={[]}
            festival={mapFestival}
            onMapClick={armed ? handleMapClick : undefined}
            draftPoints={draftPoints}
            authoring
          />
        </Suspense>
        {/* The live region stays mounted so screen readers announce the hint when it appears. */}
        <div role="status" className="absolute top-2 left-1/2 -translate-x-1/2 z-[1] pointer-events-none">
        {armed && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-accent-aqua text-[var(--text-on-light-accent)] text-xs font-medium shadow-lg">
            {armed.kind === 'venue'
              ? 'Tap or click the map at the venue'
              : armed.kind === 'move-amenity'
                ? `Tap or click the map where ${amenityFeatures.find((f) => f.properties.id === armed.id)?.properties.label || 'this amenity'} should go`
                : armed.kind === 'move-zone'
                  ? `Tap or click the map where the center of ${placedZones.find((z) => z.id === armed.id)?.label || 'this zone'} should go`
                  : armed.kind === 'stage'
                    ? 'Tap or click the map to set this stage’s location'
                    : armed.kind === 'amenity'
                      ? `Tap or click the map to drop a ${humanizeAmenityType(armed.amenityType)} marker`
                      : armed.kind === 'siteplan'
                        ? draftCorners.length >= SITEPLAN_CORNER_COUNT
                          ? 'All 4 corners set — apply them below'
                          : `Tap or click the ${SITEPLAN_CORNER_LABELS[draftCorners.length]} corner (${draftCorners.length}/${SITEPLAN_CORNER_COUNT})`
                        : draftVertices.length >= 3
                          ? `Finish the zone, or tap or click the map to add more points (${draftVertices.length} added)`
                          : `Tap or click the map to add zone points (${draftVertices.length} added — need 3+)`}
          </div>
        )}
        </div>
      </div>

      {/* Venue: the festival point the map camera and weather use */}
      <div className={`${PANEL_CLASS} backdrop-blur-xl p-4 space-y-3`}>
        <h3 className="type-label text-text-primary">Venue</h3>
        <p className="text-xs text-text-muted">
          {venue
            ? `The map and weather use ${venue.latitude.toFixed(5)}, ${venue.longitude.toFixed(5)}.`
            : 'No venue point yet. Festie looks up the location when you save the festival. If it can’t find it, set the venue here.'}
        </p>
        <Button variant="secondary" size="sm" aria-pressed={armed?.kind === 'venue'} onClick={armVenue}>
          {armed?.kind === 'venue' ? 'Cancel' : 'Set on map'}
        </Button>
        <label htmlFor="venue-coordinates" className="block text-xs text-text-secondary">
          Venue coordinates
        </label>
        <div className="flex gap-2">
          <input
            id="venue-coordinates"
            type="text"
            aria-invalid={venueError ? true : undefined}
            aria-describedby={venueError ? 'venue-coordinates-error' : undefined}
            placeholder="e.g. 28.53834, -81.37923"
            value={venueText}
            onChange={(e) => setVenueText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyVenueText();
            }}
            className={`flex-1 min-w-0 ${COMPACT_INPUT_CLASS}`}
          />
          <Button size="sm" onClick={applyVenueText}>
            Use
          </Button>
        </div>
        {venueError && (
          <p id="venue-coordinates-error" className="text-xs text-[var(--color-text-danger)]" role="alert">
            {venueError}
          </p>
        )}
        <FarPointNote far={far.venue} onSwap={(coord) => placePoint({ kind: 'venue' }, coord)} focusId="venue-coordinates" />
      </div>

      {/* Stage locations */}
      <div className={`${PANEL_CLASS} backdrop-blur-xl p-4`}>
        <h3 className="type-label text-text-primary mb-3">{scope === 'manage' ? 'Drop a pin where each stage is' : 'Stage locations'}</h3>
        {stages.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-text-muted">This festival has no stages yet.</p>
            {onEditFestival && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => confirmLeave(onEditFestival)}
              >
                Add stages
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {stages.map((stage) => {
              const pinned = typeof stage.latitude === 'number' && typeof stage.longitude === 'number';
              const isArmed = armed?.kind === 'stage' && armed.stageId === stage.id;
              return (
                <div key={stage.id} className="space-y-2">
                <div className="flex items-center gap-3">
                  <span
                    className="w-4 h-4 rounded-full border border-glass-border shrink-0"
                    style={{ backgroundColor: stage.color }}
                    aria-hidden="true"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-text-primary truncate">{stage.name || 'Untitled stage'}</p>
                    <p className="text-xs text-text-muted truncate">
                      {pinned ? `${stage.latitude!.toFixed(5)}, ${stage.longitude!.toFixed(5)}` : 'No location pinned'}
                    </p>
                  </div>
                  {pinned && (
                    <button
                      onClick={() => clearStagePin(stage.id)}
                      className="px-2 py-1 min-h-11 rounded-md bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30 transition-colors text-xs"
                      aria-label={`Clear ${stage.name || 'stage'} location`}
                    >
                      Clear
                    </button>
                  )}
                  <button
                    onClick={() => armStage(stage.id)}
                    aria-pressed={isArmed}
                    aria-label={`${isArmed ? 'Cancel placing' : pinned ? 'Move' : 'Set'} ${stage.name || 'stage'} location`}
                    className={cn(
                      'px-3 py-1.5 min-h-11 rounded-md text-xs font-medium transition-colors border',
                      isArmed
                        ? 'bg-accent-aqua text-[var(--text-on-light-accent)] border-accent-aqua'
                        : 'bg-accent-aqua/20 text-accent-aqua border-transparent hover:bg-accent-aqua/30',
                    )}
                  >
                    {isArmed ? 'Cancel' : pinned ? 'Move' : 'Set location'}
                  </button>
                </div>
                <label htmlFor={`stage-coordinates-${stage.id}`} className="block text-xs text-text-secondary">
                  {stage.name || 'Stage'} coordinates
                </label>
                <div className="flex gap-2">
                  <input
                    id={`stage-coordinates-${stage.id}`}
                    type="text"
                    aria-invalid={stageErrors[stage.id] ? true : undefined}
                    aria-describedby={stageErrors[stage.id] ? `stage-coordinates-${stage.id}-error` : undefined}
                    placeholder="Latitude, longitude"
                    value={stageText[stage.id] ?? ''}
                    onChange={(e) => {
                      setStageText((prev) => ({ ...prev, [stage.id]: e.target.value }));
                      setStageErrors((prev) => ({ ...prev, [stage.id]: '' }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyStageText(stage.id);
                    }}
                    className={`flex-1 min-w-0 ${COMPACT_INPUT_CLASS}`}
                  />
                  <Button size="sm" onClick={() => applyStageText(stage.id)} aria-label={`Use these coordinates for ${stage.name || 'stage'}`}>
                    Apply
                  </Button>
                </div>
                {stageErrors[stage.id] && (
                  <p id={`stage-coordinates-${stage.id}-error`} className="text-xs text-[var(--color-text-danger)]" role="alert">
                    {stageErrors[stage.id]}
                  </p>
                )}
                <FarPointNote
                  far={far.byId[stage.id]}
                  onSwap={(coord) => placePoint({ kind: 'stage', stageId: stage.id }, coord)}
                  focusId={`stage-coordinates-${stage.id}`}
                />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Zones (camping / VIP / no-go / parking) */}
      <MapZonesPanel
        zoneTotal={zoneCount(mapConfig)}
        placedZones={placedZones}
        zoneLabel={zoneLabel}
        zoneColor={zoneColor}
        drawing={isDrawingZone}
        draftVertices={draftVertices}
        armed={armed}
        onZoneLabelChange={setZoneLabel}
        onZoneColorChange={setZoneColor}
        onStartZone={startZone}
        onUndoVertex={undoVertex}
        onFinishZone={finishZone}
        onCancelZone={cancelZone}
        onRename={renameZoneById}
        onArmMove={armMoveZone}
        onRemove={removeZoneById}
        onApplyCoordinate={handleMapClick}
        far={far}
        onSwapVertex={(index, coord) => setDraftVertices(replaceAt(index, coord))}
      />

      {/* Site plan overlay. Organizations cannot upload site plans yet (master plan C17). */}
      {scope === 'admin' && <MapSiteplanPanel
        url={siteplanUrl}
        opacity={siteplanOpacity}
        committed={!!committedSiteplan}
        placing={isPlacingSiteplan}
        draftCorners={draftCorners}
        uploading={uploading}
        uploadError={uploadError}
        onFile={(e) => void onSiteplanFile(e)}
        onUrlChange={onSiteplanUrlChange}
        onOpacityChange={onSiteplanOpacityChange}
        onStartCorners={startSiteplanCorners}
        onUndoCorner={undoCorner}
        onApplyCorners={applySiteplanCorners}
        onCancelCorners={cancelSiteplanCorners}
        onRemoveOverlay={removeSiteplanOverlay}
        onApplyCoordinate={handleMapClick}
        farCorner={farCorner}
        onSwapCorner={(index, coord) => setDraftCorners(replaceAt(index, coord))}
      />}

      {/* Offline map. Organizations cannot set it: the server only accepts files Festie hosts for admins. */}
      {scope === 'admin' && <MapBasemapPanel url={basemapUrl} attribution={basemapCredit} onChange={onBasemapChange} />}

      {/* Amenities */}
      <MapAmenitiesPanel
        amenityTotal={amenityCount(mapConfig)}
        amenityFeatures={amenityFeatures}
        label={amenityLabel}
        armed={armed}
        onLabelChange={setAmenityLabel}
        onArm={armAmenity}
        onRename={renameAmenityById}
        onArmMove={armMoveAmenity}
        onRemove={removeAmenityById}
        onApplyCoordinate={handleMapClick}
        far={far.byId}
        onSwap={(id, coord) => placePoint({ kind: 'move-amenity', id }, coord)}
      />

      {/* -bottom-4 cancels the scroller's py-4 so no content shows below the docked bar. */}
      <div ref={stickyBarRef} className={cn('sticky -bottom-4 z-10 flex gap-2 justify-end border-t border-glass-border bg-bg-primary px-2 pb-2 pt-4', STICKY_BAR_CONTROLS)}>
        {justSaved && !dirty && (
          <p role="status" className="mr-auto self-center text-sm text-text-secondary">
            Saved
          </p>
        )}
        <Button variant="secondary" onClick={() => confirmLeave(onClose)} disabled={saving}>
          {dirty ? 'Cancel' : 'Done'}
        </Button>
        <Button onClick={() => void handleSave()} disabled={saving || basemapInvalid}>
          {saving ? 'Saving…' : 'Save map'}
        </Button>
      </div>
      {guardDialog}
      <ConfirmDialog
        open={conflict !== null}
        onOpenChange={(o) => !o && setConflict(null)}
        title={MAP_CONFLICT_COPY.title}
        description={MAP_CONFLICT_COPY.message(conflict?.parts ?? [])}
        confirmLabel={MAP_CONFLICT_COPY.confirm}
        onConfirm={() => {
          conflict?.keep();
          setConflict(null);
        }}
      />
    </div>
  );
}
