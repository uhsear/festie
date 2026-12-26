import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createMeetingPoint,
  updateMeetingPoint,
  deleteMeetingPoint,
  meetAtFromWallInput,
  meetAtToWallInput,
  resolveFestivalTimeZone,
  writeOutcomeOf,
  writeOutcomeMessage,
  fetchPastMeetingPoints,
  splitMeetingPoints,
  meetingPointDirectionsUrl,
} from '@festie/shared';
import type { CrewMeetingPoint } from '@festie/shared/types';
import type { MeetingPointPayload } from '@festie/shared/services';
import { useFestivalStore } from '@festie/shared/stores';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import {
  MEETING_POINT_PAST_ERROR,
  meetAtIsPast,
  meetingPointPrefill,
  parseMeetingPointPrefillSearch,
  placeFromMeetingPointPrefill,
  queuedMeetingPointEdit,
  type MapPlace,
} from '@festie/shared/utils';
import { useCurrentPosition } from '@festie/shared/hooks';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useToast } from '../../lib/toastContext';
import { holdRow } from '../../hooks/useKeptPlace';
import { scrollerOf } from '../../hooks/useScrollReset';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';
import MeetingPointCard from './MeetingPointCard';
import MeetingPointForm from './MeetingPointForm';
import PastMeetingPointCard from './PastMeetingPointCard';
import { useUndoableRemove } from './useUndoableRemove';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import StaleNote from './StaleNote';
import Skeleton, { SkeletonGroup } from '../ui/Skeleton';
import { loadErrorMessage } from './loadErrorMessage';
import {
  Plus,
  Map as MapIcon,
  List,
  Maximize2,
} from 'lucide-react';
import { Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { meetingPointKind } from '@festie/shared/constants';
import { dropInFlightRow, insertInFlightRow, meetingPointsQuery, settleInFlightRow } from '../../lib/queryPersist';
import { changedMeetingPointFields } from '@festie/shared/utils/crewWrites';
import { isInFlight, rowKey, withoutFlag } from '@festie/shared/utils/inFlightRows';
import CrewStatus from './CrewStatus';
import LiveLocationControls from './LiveLocationControls';
import SegmentedTablist from '@/components/ui/SegmentedTablist';
import { GlideOnChange } from '../../lib/flip';
import { sectionHeading } from '../../lib/styles';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

// Lazy: PlainMap pulls in maplibre-gl (~200 kB gzip) at runtime. Keeping it behind
// lazy() puts it in its own chunk so it never lands in the main bundle (mirrors
// the router's lazy() pattern for heavy views) and only loads when Map is opened.
const PlainMap = lazy(() => import('./crew-map/PlainMap'));

// How often we sweep stale peers off the map while it's mounted (defense in
// depth alongside the server's 120s Redis TTL + peer-stopped broadcasts).
const SWEEP_INTERVAL_MS = 15_000;

interface Props {
  crewId: string;
  currentUserId: string;
  /** Raiser to aim the map at; opens Map view. Your own id scrolls to your SOS card instead. */
  focusSosUserId?: string;
  /** Crew owner may edit and remove any point. */
  isOwner?: boolean;
  /** Archived festival: no add, edit, remove or RSVP controls. Directions and the map stay. */
  readOnly?: boolean;
  /** Festival over: the add buttons hide. Points already there stay as they are. */
  ended?: boolean;
  /** Rows above the safety controls, in the left pane. */
  lead?: React.ReactNode;
  /** Rows under the meeting points, in the right pane. */
  tail?: React.ReactNode;
}

interface MeetingPointFormFields {
  label: string;
  location: string;
  stageRef: string;
  type: string;
  /** datetime-local value ("YYYY-MM-DDTHH:mm") in the festival zone; '' = no time. */
  meetAt: string;
  /** 055: repeat this timed point every festival day at meet_at's time-of-day. */
  recursDaily: boolean;
  /** F4: optional captured GPS coords. null = no coord (free-text only). */
  coords: { lat: number; lng: number } | null;
}

const EMPTY_FORM: MeetingPointFormFields = {
  label: '',
  location: '',
  stageRef: '',
  type: 'during',
  meetAt: '',
  recursDaily: false,
  coords: null,
};

/** Keeps an element where it was just scrolled: the crew status above it is often still loading, and pushes it when it lands. */
function holdInPlace(el: Element) {
  const scroller = scrollerOf(el);
  if (scroller) holdRow(el, scroller, el.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
}

/** The two panes of the Find tab. Every load state renders this one frame, so a form open in `lead` stays open when the list lands. */
function FindPanes({
  lead,
  tail,
  note,
  controls,
  status,
  children,
}: Pick<Props, 'lead' | 'tail'> & {
  note?: React.ReactNode;
  controls: React.ReactNode;
  status?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="page-panes space-y-3 lg:space-y-0">
      <div className="space-y-4">
        {lead}
        <div className="space-y-3">
          {note}
          {controls}
          <div className="h-px bg-border" />
          {status}
        </div>
      </div>
      <div className="space-y-4">
        <div className="space-y-3">{children}</div>
        {tail}
      </div>
    </div>
  );
}

const MeetUpIcon = CONCEPT_ICON.meetUp;

export default function MeetingPointsTab({
  crewId,
  currentUserId,
  focusSosUserId,
  isOwner = false,
  readOnly = false,
  ended = false,
  lead,
  tail,
}: Props) {
  const { toast, toastError } = useToast();
  const qc = useQueryClient();
  // Festival timezone + days so recurring-point badges render the meet time in
  // the FESTIVAL frame (matching mobile), not the viewer's device zone.
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const festivalDays = useFestivalStore((s) => s.days);
  // Stages live as a separate top-level array in the store; fold them onto the
  // festival so PlainMap can plot stage pins (+ amenities/camera from mapConfig).
  const festivalStages = useFestivalStore((s) => s.stages);
  const festivalTimeZone = resolveFestivalTimeZone(currentFestival);
  // The stages in the store belong to the festival on screen. A crew of another festival gets no
  // stage pins (and no "this festival isn't mapped" claim about the wrong festival).
  const crewFestivalId = useCrewStore((s) => s.activeCrew?.festivalId);
  const festivalFitsCrew = !crewFestivalId || crewFestivalId === currentFestival?.id;
  const mapFestival = useMemo(
    () => (currentFestival && festivalFitsCrew ? { ...currentFestival, stages: festivalStages } : null),
    [currentFestival, festivalFitsCrew, festivalStages],
  );
  const [showForm, setShowForm] = useState(false);
  // Ids whose RSVP is in flight: the pill dims and a second tap is ignored.
  const [comingBusy, setComingBusy] = useState<ReadonlySet<string>>(new Set());
  const [placing, setPlacing] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const labelInputRef = useRef<HTMLInputElement>(null);
  // Minute tick so a point moves to Past without a reload.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useVisibleInterval(() => setNowMs(Date.now()), 60_000);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const { label, location, stageRef, type, meetAt, recursDaily, coords } = form;
  // Functional, because a GPS fix can land after more typing.
  const patchForm = (patch: Partial<MeetingPointFormFields>) => setForm((f) => ({ ...f, ...patch }));
  // The point and its shown time when an edit began, so submit sends only what the user changed.
  const editBaseline = useRef<{ point: CrewMeetingPoint; meetAt: string } | null>(null);
  const { locating, getCurrentPosition } = useCurrentPosition();
  // List vs Map view. Map is lazy + reveals <PlainMap/> only when chosen.
  // Your own SOS needs its "I'm safe" button, not the way to yourself, so it opens its card and leaves the view alone.
  const ownSos = focusSosUserId === currentUserId;
  const aimMap = !!focusSosUserId && !ownSos;
  const [view, setView] = useState<'list' | 'map'>(aimMap ? 'map' : 'list');
  useEffect(() => {
    if (aimMap) setView('map');
  }, [aimMap]);

  // ── Live Location + SOS (ephemeral) ─────────────────────────────────────────
  // Scope the (non-persisted) liveLocationStore to this crew so peer markers and
  // SOS never bleed across crews. Subscribe to the peers RECORD (stable ref) and
  // derive the array via useMemo — returning a fresh array from the selector
  // would loop useSyncExternalStore.
  const peersMap = useLiveLocationStore((s) => s.peers);
  // Full active-SOS list (crew-filtered as defense in depth) so a second
  // concurrent SOS gets its own map marker — not just the newest one.
  const activeSosList = useLiveLocationStore((s) => s.activeSosList);
  const peers = useMemo(() => Object.values(peersMap), [peersMap]);
  const sosList = useMemo(() => activeSosList.filter((e) => e.crewId === crewId), [activeSosList, crewId]);

  // Scopes the store to the open crew — the peer/SOS guards in liveLocationStore
  // fall open while crewId is null, so this must stay unconditional.
  // No cleanup: the crew scope stays (useLiveLocationCrewSync owns it app-wide),
  // and sharing outlives this tab (LiveLocationSharing in AppShell owns it).
  useEffect(() => {
    useLiveLocationStore.getState().setActiveCrew(crewId);
  }, [crewId]);

  useEffect(() => {
    const id = setInterval(() => useLiveLocationStore.getState().sweepStale(Date.now()), SWEEP_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  const {
    data: points = [],
    error,
    isLoading,
    isPending,
    fetchStatus,
    isError,
    refetch,
  } = useQuery({ ...meetingPointsQuery(crewId), enabled: !!crewId });

  // The active list owns the main error state; a failed past query gets a small retry line instead.
  const {
    data: pastPoints = [],
    isError: pastError,
    refetch: refetchPast,
  } = useQuery<CrewMeetingPoint[]>({
    queryKey: ['meeting-points-past', crewId],
    queryFn: () => fetchPastMeetingPoints(crewId) as Promise<CrewMeetingPoint[]>,
    enabled: !!crewId,
  });
  const { current, past } = splitMeetingPoints(points, pastPoints, nowMs);

  // The map hands over a spot in the history state to prefill the add form. An old link has it in the URL
  // (/crew?mpLat=...). Read once, then clear both.
  const search = useSearch({ from: '/crew' });
  const { state: handedOver } = useLocation();
  const navigate = useNavigate();
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const prefillRead = useRef(false);
  const focusPointId = search.mp;
  useEffect(() => {
    const prefill = parseMeetingPointPrefillSearch({ ...handedOver }) ?? parseMeetingPointPrefillSearch(search);
    if (!prefill) {
      prefillRead.current = false;
      return;
    }
    if (prefillRead.current) return;
    prefillRead.current = true;
    if (!readOnly) {
      handleSetMeetingPoint(placeFromMeetingPointPrefill(prefill));
      patchForm({ label: prefill.mpLabel });
      setView('list');
    }
    void navigate({ to: '/crew', search: { tab: 'find' }, replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per arrival; handleSetMeetingPoint is recreated each render
  }, [handedOver, search, readOnly]);

  // /crew?mp=<id>: "Where we meet" aims at one point. Highlight and scroll to it once the list has it, then clear the URL.
  useEffect(() => {
    if (!focusPointId || isPending) return;
    if (current.some((p) => p.id === focusPointId)) {
      setView('list');
      setHighlightId(focusPointId);
    }
    void navigate({ to: '/crew', search: { tab: 'find' }, replace: true });
  }, [focusPointId, isPending, current, navigate]);
  useEffect(() => {
    if (!highlightId) return;
    const row = document.getElementById(`meeting-point-${highlightId}`);
    row?.scrollIntoView?.({ block: 'center' });
    row?.focus();
  }, [highlightId, view]);

  // /crew?sos=<userId>: scroll to the raiser once the SOS has loaded, then clear the URL, so a second tap on the banner
  // is a new arrival. The map has no marker for an SOS without a position, so that one scrolls to its card.
  const mapBoxRef = useRef<HTMLDivElement>(null);
  const [sosOnMap, setSosOnMap] = useState<{ userId: string; arrival: number }>();
  const focusedSos = sosList.find((e) => e.userId === focusSosUserId);
  const sosLoaded = !!focusedSos;
  const sosPlaced = !!focusedSos?.position;
  useEffect(() => {
    if (!focusSosUserId || !sosLoaded || (!ownSos && (isLoading || view !== 'map'))) return;
    const target = (!ownSos && sosPlaced && mapBoxRef.current) || document.getElementById(`sos-card-${focusSosUserId}`);
    target?.scrollIntoView?.({ block: 'center' });
    if (target) holdInPlace(target);
    if (!ownSos) setSosOnMap((prev) => ({ userId: focusSosUserId, arrival: (prev?.arrival ?? 0) + 1 }));
    void navigate({ to: '/crew', search: { tab: 'find' }, replace: true });
  }, [focusSosUserId, ownSos, sosLoaded, sosPlaced, isLoading, view, navigate]);

  // The form renders above the list and the map, and the button that opened it can unmount: bring the form on screen and
  // focus its first field. A page that opens with a spot from the map shows the form only once the points have loaded.
  const formOpened = useRef(false);
  useEffect(() => {
    const opened = formRef.current;
    if (!formOpened.current || !opened) return;
    formOpened.current = false;
    opened.scrollIntoView?.({ block: 'nearest' });
    labelInputRef.current?.focus();
    holdInPlace(opened);
  });

  const createPoint = useMutation({
    mutationFn: (payload: MeetingPointPayload) => createMeetingPoint(crewId, payload),
    // Show the point and close the form at once; the POST answer swaps in the real row under the same key.
    onMutate: (payload) => {
      const placeholder = insertInFlightRow<CrewMeetingPoint>(qc, 'meeting-points', crewId, (id) => ({
        id,
        crew_id: crewId,
        created_by: currentUserId,
        label: payload.label,
        location: payload.location,
        type: payload.type || 'during',
        meet_at: payload.meetAt ?? null,
        stage_reference: payload.stageReference ?? null,
        latitude: payload.latitude ?? null,
        longitude: payload.longitude ?? null,
        recurs_daily: payload.recursDaily ?? false,
        active: true,
        created_at: new Date().toISOString(),
      }));
      reset();
      return { placeholder, form };
    },
    onSuccess: (result, payload, ctx) => {
      const outcome = writeOutcomeOf(result);
      const created = (result as { meetingPoint?: CrewMeetingPoint }).meetingPoint;
      if (outcome === 'queued') {
        // Queued offline: show the point now, marked "Not sent yet".
        const queued: CrewMeetingPoint = {
          ...withoutFlag(ctx.placeholder),
          id: (result as { id: string }).id,
          type: payload.type,
          created_at: new Date().toISOString(),
          _optimistic: true,
        };
        settleInFlightRow(qc, 'meeting-points', crewId, ctx.placeholder.id, queued);
      } else if (created) {
        settleInFlightRow(qc, 'meeting-points', crewId, ctx.placeholder.id, created);
      } else {
        dropInFlightRow(qc, 'meeting-points', crewId, ctx.placeholder.id);
        qc.invalidateQueries({ queryKey: ['meeting-points', crewId] });
      }
      toast(writeOutcomeMessage(outcome, 'Meeting point added'), outcome === 'queued' ? 'info' : 'success');
    },
    onError: (e, _payload, ctx) => {
      if (ctx) {
        dropInFlightRow(qc, 'meeting-points', crewId, ctx.placeholder.id);
        // Hand the typed point back so the user can send it again.
        // An edit opened meanwhile would otherwise save these values onto its row.
        setEditingId(null);
        setForm(ctx.form);
        setShowForm(true);
      }
      toastError(e, "Couldn't add meeting point. Try again.");
    },
  });

  const updatePoint = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<MeetingPointPayload> }) =>
      updateMeetingPoint(crewId, id, payload),
    onSuccess: (result, { id, payload }) => {
      const outcome = writeOutcomeOf(result);
      if (outcome === 'queued') {
        qc.setQueryData<CrewMeetingPoint[]>(['meeting-points', crewId], (old) =>
          old?.map((p) => (p.id === id ? { ...queuedMeetingPointEdit(p, payload), _optimistic: true } : p)),
        );
      } else {
        qc.invalidateQueries({ queryKey: ['meeting-points', crewId] });
      }
      toast(writeOutcomeMessage(outcome, 'Meeting point updated'), outcome === 'queued' ? 'info' : 'success');
      reset(outcome === 'queued');
    },
    onError: (e) => toastError(e, "Couldn't update meeting point. Try again."),
  });

  const { hiddenIds, remove: removePoint } = useUndoableRemove(async (id) => {
    const result = await deleteMeetingPoint(crewId, id);
    const outcome = writeOutcomeOf(result);
    if (outcome === 'queued') {
      qc.setQueryData<CrewMeetingPoint[]>(['meeting-points', crewId], (old = []) => old.filter((p) => p.id !== id));
    } else {
      qc.invalidateQueries({ queryKey: ['meeting-points', crewId] });
    }
    return outcome;
  }, "Couldn't remove meeting point. Try again.");
  const shown = current.filter((p) => !hiddenIds.has(p.id));

  function reset(queued = false) {
    // Hand focus back to the row's Edit button: the form unmounts with it. A queued row loses its Edit button,
    // maybe only after this frame, so that one gets the focus on the row itself.
    const returnId = editingId ? `edit-meeting-point-${editingId}` : 'add-meeting-point';
    const rowId = `meeting-point-${editingId}`;
    if (editingId || showForm) {
      requestAnimationFrame(() => ((!queued && document.getElementById(returnId)) || document.getElementById(rowId))?.focus());
    }
    setForm(EMPTY_FORM);
    setEditingId(null);
    setShowForm(false);
  }

  function openForm() {
    setShowForm(true);
    formOpened.current = true;
  }

  function startCreateAt({ latitude, longitude }: { latitude: number; longitude: number }) {
    setForm({ ...EMPTY_FORM, coords: { lat: latitude, lng: longitude } });
    setEditingId(null);
    openForm();
    setPlacing(false);
  }

  function handleSetMeetingPoint(place: MapPlace) {
    startCreateAt(place.coord);
    const prefill = meetingPointPrefill(place);
    patchForm({ label: prefill.label, location: prefill.location, stageRef: prefill.stageReference });
  }

  function startEdit(p: CrewMeetingPoint) {
    const startMeetAt = p.meet_at ? meetAtToWallInput(p.meet_at, festivalTimeZone) : '';
    editBaseline.current = { point: p, meetAt: startMeetAt };
    setEditingId(p.id);
    setForm({
      label: p.label,
      location: p.location,
      stageRef: p.stage_reference || '',
      type: meetingPointKind(p.type).type,
      meetAt: startMeetAt,
      recursDaily: !!p.recurs_daily,
      coords:
        typeof p.latitude === 'number' && typeof p.longitude === 'number' ? { lat: p.latitude, lng: p.longitude } : null,
    });
    openForm();
  }

  // F4: capture the device's current position via the browser Geolocation API.
  // Map-pick is deferred to the offline-map slice; denial gracefully falls back
  // to the existing free-text location field (coords stay null).
  async function captureLocation() {
    const pos = await getCurrentPosition((message) =>
      toast(
        message === 'Location is not available on this device' ? message : `${message} — using the typed location instead`,
        'error',
      ),
    );
    if (pos) {
      patchForm({ coords: { lat: pos.lat, lng: pos.lng } });
      toast('Location captured', 'success');
    }
  }

  function toggleComing(p: CrewMeetingPoint) {
    if (readOnly || comingBusy.has(p.id)) return;
    const on = !(p.coming ?? []).includes(currentUserId);
    const setBusy = (busy: boolean) =>
      setComingBusy((prev) => {
        const next = new Set(prev);
        if (busy) next.add(p.id);
        else next.delete(p.id);
        return next;
      });
    setBusy(true);
    // Show the RSVP at once; the catch restores the snapshot.
    const previous = qc.getQueryData<CrewMeetingPoint[]>(['meeting-points', crewId]);
    qc.setQueryData<CrewMeetingPoint[]>(['meeting-points', crewId], (old) =>
      old?.map((m) =>
        m.id === p.id
          ? {
              ...m,
              coming: on
                ? [...(m.coming ?? []).filter((id) => id !== currentUserId), currentUserId]
                : (m.coming ?? []).filter((id) => id !== currentUserId),
            }
          : m,
      ),
    );
    useCrewStore
      .getState()
      .setMeetingPointComing(crewId, p.id, currentUserId, on)
      .then(() => qc.invalidateQueries({ queryKey: ['meeting-points', crewId] }))
      .catch((e) => {
        qc.setQueryData(['meeting-points', crewId], previous);
        toastError(e, "Couldn't update your RSVP. Try again.");
      })
      .finally(() => setBusy(false));
  }

  function openDirections(p: CrewMeetingPoint) {
    window.open(meetingPointDirectionsUrl(p), '_blank', 'noopener,noreferrer');
  }

  // An edit that leaves the time alone may keep a time that has since passed.
  const meetAtError =
    meetAt && (!editingId || meetAt !== editBaseline.current?.meetAt)
      ? meetAtIsPast(meetAtFromWallInput(meetAt, festivalTimeZone), recursDaily, nowMs)
        ? MEETING_POINT_PAST_ERROR
        : undefined
      : undefined;

  // isPending reaches the render a tick late, so a double-click would send twice.
  const submitInFlight = useRef(false);
  const releaseSubmit = { onSettled: () => { submitInFlight.current = false; } };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitInFlight.current || !label.trim() || !location.trim() || meetAtError) return;
    const payload: MeetingPointPayload = {
      label: label.trim(),
      location: location.trim(),
      type,
      meetAt: meetAt ? meetAtFromWallInput(meetAt, festivalTimeZone) : null,
      stageReference: stageRef.trim() || null,
      // F4: send captured coords, or null to clear them on edit.
      latitude: coords ? coords.lat : null,
      longitude: coords ? coords.lng : null,
      // 055: recurrence only applies to a timed point; clear it when no meet_at.
      recursDaily: meetAt ? recursDaily : false,
    };
    if (editingId) {
      const base = editBaseline.current;
      if (!base) return;
      // A re-sent minute-precision time can differ from the stored instant, so
      // untouched fields stay out of the body.
      const changed: Partial<MeetingPointPayload> = changedMeetingPointFields(base.point, payload);
      if (meetAt !== base.meetAt) changed.meetAt = payload.meetAt;
      if (payload.recursDaily !== !!base.point.recurs_daily) changed.recursDaily = payload.recursDaily;
      if (Object.keys(changed).length === 0) {
        reset();
        return;
      }
      submitInFlight.current = true;
      updatePoint.mutate({ id: editingId, payload: changed }, releaseSubmit);
    } else {
      submitInFlight.current = true;
      createPoint.mutate(payload, releaseSubmit);
    }
  }

  const submitting = createPoint.isPending || updatePoint.isPending;

  // Live Location + SOS sit in the frame every state shares: they do not depend on the list, so a slow
  // or failed list never hides SOS. No build-time flag: the off-lever is server-side, LIVE_LOCATION_ENABLED
  // and SOS_ENABLED in lib/config.ts (both default ON) disable it for every client, no rebuild.
  const panes = {
    lead,
    tail,
    controls: <LiveLocationControls crewId={crewId} currentUserId={currentUserId} />,
  };

  if (isLoading) {
    return (
      <FindPanes {...panes}>
        <SkeletonGroup className="space-y-2">
          <Skeleton variant="card" />
          <Skeleton variant="card" />
        </SkeletonGroup>
      </FindPanes>
    );
  }
  if (isPending && fetchStatus === 'paused') {
    return (
      <FindPanes {...panes}>
        <EmptyState
          illustration="offline"
          compact
          title="You're offline"
          description="Meeting points load once you're back online."
          cta={{ label: RETRY_LABEL, onClick: () => refetch() }}
        />
      </FindPanes>
    );
  }
  if (isError && points.length === 0) {
    return (
      <FindPanes {...panes}>
        <EmptyState
          illustration="loadError"
          compact
          title="Couldn't load meeting points"
          description={loadErrorMessage(error, 'Something went wrong loading meeting points.')}
          cta={{ label: RETRY_LABEL, onClick: () => refetch() }}
        />
      </FindPanes>
    );
  }

  return (
    <FindPanes
      {...panes}
      note={<StaleNote show={isError} onRetry={() => void refetch()} />}
      // M5: last-synced "on my way / ETA to [point]" — honest staleness, never live. ETA targets are the
      // meeting points; coord-bearing points enable a geo-computed ETA.
      status={<CrewStatus crewId={crewId} currentUserId={currentUserId} meetingPoints={current} />}
    >
      {/* List/Map toggle. Map lazy-loads MapLibre only when selected. */}
      <div className="flex flex-wrap items-center gap-2">
      <SegmentedTablist
        label="Meeting points view"
        panelId="meeting-points-panel"
        options={[
          { value: 'list', label: <><List className="w-4 h-4" aria-hidden="true" /> List</> },
          { value: 'map', label: <><MapIcon className="w-4 h-4" aria-hidden="true" /> Map</> },
        ]}
        value={view}
        onChange={setView}
        className="inline-flex gap-1 bg-bg-card"
        tabClassName="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md"
      />
      <Link
        to="/map"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium min-h-11 min-w-11 text-accent-aqua hover:text-text-primary"
      >
        <Maximize2 className="w-4 h-4" aria-hidden="true" /> Open full map
      </Link>
      </div>

      {showForm && !readOnly && (
        <MeetingPointForm
          formRef={formRef}
          labelInputRef={labelInputRef}
          editing={!!editingId}
          type={type}
          label={label}
          location={location}
          stageRef={stageRef}
          meetAt={meetAt}
          meetAtError={meetAtError}
          recursDaily={recursDaily}
          coords={coords}
          festivalTimeZone={festivalTimeZone}
          locating={locating}
          submitting={submitting}
          onTypeChange={(next) => patchForm({ type: next })}
          onLabelChange={(next) => patchForm({ label: next })}
          onLocationChange={(next) => patchForm({ location: next })}
          onStageRefChange={(next) => patchForm({ stageRef: next })}
          onMeetAtChange={(next) => patchForm({ meetAt: next })}
          onRecursDailyChange={(next) =>
            setForm((f) => ({ ...f, recursDaily: typeof next === 'function' ? next(f.recursDaily) : next }))
          }
          onCoordsChange={(next) => patchForm({ coords: next })}
          onSubmit={submit}
          onReset={() => reset()}
          onCapture={captureLocation}
        />
      )}

      <div id="meeting-points-panel" className="space-y-3">
      {view === 'map' && (
        <>
        {!readOnly && !ended && (
        <Button
          variant="secondary"
          onClick={() => setPlacing((v) => !v)}
          className="w-full min-h-11 text-accent-aqua hover:text-text-primary"
        >
          {placing ? (
            'Cancel'
          ) : (
            <>
              <MeetUpIcon className="w-4 h-4" aria-hidden="true" /> Add meeting point here
            </>
          )}
        </Button>
        )}
        {placing && !readOnly && (
          <p role="status" className="text-xs text-text-secondary">
            Tap or click the map where you want to meet.
          </p>
        )}
        <div ref={mapBoxRef}>
        <Suspense
          fallback={
            <div className="h-72 rounded-xl border border-border bg-bg-secondary flex items-center justify-center text-sm text-text-secondary">
              Loading map…
            </div>
          }
        >
          <PlainMap hasList meetingPoints={current} peers={peers} activeSosList={sosList} festival={mapFestival} focusSosUserId={sosOnMap?.userId}
            sosArrival={sosOnMap?.arrival}
            onMapClick={placing && !readOnly ? startCreateAt : undefined}
            onSetMeetingPoint={readOnly || ended ? undefined : handleSetMeetingPoint}
            authoring={placing && !readOnly}
            draftPoints={showForm && !editingId && coords ? [{ latitude: coords.lat, longitude: coords.lng }] : undefined}
          />
        </Suspense>
        </div>
        </>
      )}

      {view === 'list' && (
        <>
          <h3 className={sectionHeading}>Meeting points</h3>
          {/* With no points the empty state carries the only Add button. */}
          {readOnly && <p className="text-sm text-text-secondary">{crewFormCopy.readOnly}</p>}
          {!readOnly && !ended && !showForm && (current.length > 0 || past.length > 0) && (
            <Button id="add-meeting-point" variant="primary" onClick={openForm} className="w-full min-h-11">
              <Plus className="w-4 h-4" aria-hidden="true" /> Add meeting point
            </Button>
          )}

          {pastError && (
            <p className="text-xs text-text-muted">
              Couldn't load past points.{' '}
              <button type="button" onClick={() => void refetchPast()} className="min-h-11 text-accent-aqua underline">
                {RETRY_LABEL}
              </button>
            </p>
          )}

          <GlideOnChange ids={shown.map(rowKey)} />
          {current.length === 0 && past.length === 0 && (readOnly || !ended) ? (
            !showForm && (readOnly ? null : <EmptyState
              compact
              title="No meeting points yet"
              description="Drop a pin so your crew knows where to meet."
              cta={{ label: 'Add meeting point', onClick: openForm }}
            />)
          ) : (
            <>
            {current.length === 0 && <p className="text-sm text-text-muted">No meeting points right now.</p>}
            <ul className="space-y-2">
              {shown.map((p) => (
                <li
                  key={rowKey(p)}
                  data-flip
                  id={`meeting-point-${p.id}`}
                  tabIndex={-1}
                  className={highlightId === p.id ? 'rounded-xl ring-2 ring-accent-aqua outline-none' : 'outline-none'}
                >
                <MeetingPointCard
                  point={p}
                  currentUserId={currentUserId}
                  isOwner={isOwner}
                  festivalDays={festivalDays}
                  festivalTimeZone={festivalTimeZone}
                  nowMs={nowMs}
                  onToggleComing={toggleComing}
                  onDirections={openDirections}
                  onEdit={(point) => !isInFlight(point) && startEdit(point)}
                  onRemove={(id, name) => !isInFlight(p) && removePoint(id, name)}
                  readOnly={readOnly}
                  comingPending={comingBusy.has(p.id) || isInFlight(p)}
                />
                </li>
              ))}
            </ul>
            {past.length > 0 && (
              <div data-flip className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Past</h4>
                <ul className="space-y-2">
                  {past.map((p) => (
                    <li key={p.id}>
                      <PastMeetingPointCard
                        point={p}
                        festivalDays={festivalDays}
                        festivalTimeZone={festivalTimeZone}
                        onDirections={openDirections}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            </>
          )}
        </>
      )}
      </div>
    </FindPanes>
  );
}
