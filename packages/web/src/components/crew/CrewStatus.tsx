import React, { useMemo, useState } from 'react';
import {
  useCrewStore,
  formatStaleness,
  writeOutcomeMessage,
  type CrewMemberStatus,
  type CrewMeetingPoint,
  type CrewStatusKey,
} from '@festie/shared';
import { useCurrentPosition, useAutoArrive, useFestival } from '@festie/shared/hooks';
import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import {
  CREW_STATUS_PRESETS,
  arrivedMessage,
  crewStatusLabel,
  isStatusFresh,
  NO_STATUS_LINE,
  presetStageName,
  resolveFestivalTimeZone,
  selectNowNext,
  statusEtaMinutes,
  statusNoteLine,
} from '@festie/shared/utils';
import { CREW_STATUS_HONESTY, LOST_NO_LOCATION } from '@festie/shared/constants';
import { useToast } from '../../lib/toastContext';
import { useRevealForm } from '../../hooks/useRevealForm';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Skeleton, { SkeletonGroup } from '../ui/Skeleton';
import { useCrewToolLoad } from './useCrewToolLoad';
import {
  Navigation,
  LocateFixed,
  X,
  MapPin,
  Footprints,
  CircleCheck,
  Hourglass,
  Tent,
  Music,
  Coffee,
  LifeBuoy,
} from 'lucide-react';
import { inlineFormCard, inputBase } from '../../lib/styles';
import Select from '../ui/Select';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface Props {
  crewId: string;
  currentUserId: string;
  festivalId?: string;
  /** Meeting points (for the ETA-target picker + coord-based ETA). */
  meetingPoints: CrewMeetingPoint[];
}

const STATUS_LOAD_FAILED = 'Something went wrong loading crew status.';

// Status key → lucide icon. Labels come from crewStatusLabel (shared).
// Icons (not emoji) keep the crew UI on the app's single icon vocabulary.
const STATUS_META: Record<CrewStatusKey, { Icon: React.ComponentType<{ className?: string }> }> = {
  'on-my-way': { Icon: Footprints },
  here: { Icon: CircleCheck },
  delayed: { Icon: Hourglass },
  'at-camp': { Icon: Tent },
  'at-stage': { Icon: Music },
  break: { Icon: Coffee },
  lost: { Icon: LifeBuoy },
};

/**
 * Crew member status (M5) — last-synced "On my way to [meeting point] · ETA ~N
 * min" action + a crew status list with HONEST staleness.
 *
 * CARDINAL RULE: this is offline-DEGRADED-SYNCS, NOT live GPS. Every row is a
 * snapshot the member set (often offline) that delivered on the next signal
 * blip. The copy ALWAYS says "as of N ago" (formatStaleness) and "sent when
 * signal returns" — it NEVER implies a live, moving position.
 *
 * Offline path: updateMyStatus queues the PUT with a deterministic clientId so
 * repeated toggles collapse, optimistically upserts my row, and reconciles on
 * reconnect. ETA is computed from the device's last captured position to the
 * target meeting point's saved coord (geo.ts) when both exist; otherwise the
 * member can type a manual estimate.
 */
export default function CrewStatus({ crewId, currentUserId, meetingPoints }: Props) {
  const { toast, toastError } = useToast();

  const statuses = useCrewStore((s) => s.crewStatuses);
  const loadStatuses = useCrewStore((s) => s.loadStatuses);
  const updateMyStatus = useCrewStore((s) => s.updateMyStatus);
  const crewMembers = useCrewStore((s) => s.crewMembers);
  const offlineMode = useUIStore((s) => s.offlineMode);

  const sets = useFestivalStore((s) => s.sets);
  const days = useFestivalStore((s) => s.days);
  const picks = useFestivalStore((s) => s.currentProfile?.picks);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const { getStageName } = useFestival();

  const [nowMs, setNowMs] = useState(() => Date.now());
  useVisibleInterval(() => setNowMs(Date.now()), 60_000);

  const [showPresets, setShowPresets] = useState(false);
  const [showForm, setShowForm] = useState(false);
  // Both hand focus back to the trigger (id share-status-new), which unmounts while either is open.
  // A send can wait 10 s for GPS, so closing must not scroll the page back.
  const presetsRef = useRevealForm(showPresets ? 'new' : null, 'share-status-', true);
  const formRef = useRevealForm<HTMLFormElement>(showForm ? 'new' : null, 'share-status-', true);
  const [targetId, setTargetId] = useState<string>('');
  const [manualEta, setManualEta] = useState<string>('');
  const [note, setNote] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const { locating, getCurrentPosition } = useCurrentPosition();
  const [busy, setBusy] = useState(false);
  const { loading, loadError, retry } = useCrewToolLoad(crewId, loadStatuses, STATUS_LOAD_FAILED);

  // Realtime crew:status-updated patching is wired centrally in
  // useRealtimeSync (it owns the single shared socket), so this component just
  // reads crewStore.crewStatuses — no per-component socket here.

  // Meeting points that actually have a saved coord — only these can produce a
  // geo-computed ETA. The picker still lists all points (coordless ones just
  // fall back to the manual estimate).
  const target = useMemo(() => meetingPoints.find((m) => m.id === targetId) ?? null, [meetingPoints, targetId]);

  // The walk estimate hides the manual field; the preview shows the number the crew will get.
  const computedEta = statusEtaMinutes(coords, target, '');
  const effectiveEta = statusEtaMinutes(coords, target, manualEta);

  const stageName = useMemo(
    () =>
      presetStageName(
        selectNowNext({ sets, days, picks: picks ?? {}, nowMs, timeZone: resolveFestivalTimeZone(currentFestival) }),
        nowMs,
        getStageName,
      ),
    [sets, days, picks, nowMs, currentFestival, getStageName],
  );

  useAutoArrive({
    crewId,
    userId: currentUserId,
    meetingPoints,
    onArrive: (label) => toast(arrivedMessage(label), 'success'),
  });

  function reset() {
    setTargetId('');
    setManualEta('');
    setNote('');
    setCoords(null);
    setShowForm(false);
  }

  // Capture the device position (browser Geolocation — no dep). Used to compute
  // a distance-based ETA to the target meeting point's saved coord. Denial
  // gracefully falls back to the manual estimate.
  async function captureLocation() {
    const pos = await getCurrentPosition((message) =>
      toast(
        message === 'Location is not available on this device'
          ? message
          : "Couldn't get your location — type an ETA estimate instead",
        'error',
      ),
    );
    if (pos) {
      setCoords({ lat: pos.lat, lng: pos.lng });
      toast('Location captured for ETA', 'success');
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const outcome = await updateMyStatus(
        crewId,
        {
          status: 'on-my-way',
          targetMeetingPointId: targetId || null,
          etaMinutes: effectiveEta,
          note: note.trim() || null,
          // Persist the captured device coord as a last-synced breadcrumb (never
          // live). Omit position entirely when nothing was captured so the
          // server COALESCEs and leaves any prior breadcrumb untouched.
          ...(coords ? { position: { lat: coords.lat, lng: coords.lng } } : {}),
        },
        currentUserId,
      );
      // Honest, never "live": say "shared" only after the server ack.
      toast(writeOutcomeMessage(outcome, 'Status shared'), outcome === 'queued' ? 'info' : 'success');
      reset();
    } catch (err) {
      toastError(err, "Couldn't share status. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendPreset(key: CrewStatusKey) {
    if (busy) return;
    if (key === 'on-my-way') {
      setShowPresets(false);
      setShowForm(true);
      return;
    }
    setBusy(true);
    try {
      // "Lost" also saves the last-known position; a failed fix sends without one.
      const pos = key === 'lost' ? await getCurrentPosition() : undefined;
      const outcome = await updateMyStatus(
        crewId,
        {
          status: key,
          targetMeetingPointId: null,
          etaMinutes: null,
          note: key === 'at-stage' ? stageName : null,
          ...(pos ? { position: { lat: pos.lat, lng: pos.lng } } : {}),
        },
        currentUserId,
      );
      toast(writeOutcomeMessage(outcome, 'Status shared'), outcome === 'queued' ? 'info' : 'success');
      if (key === 'lost' && !pos) toast(LOST_NO_LOCATION, 'warning');
      setShowPresets(false);
    } catch (err) {
      toastError(err, "Couldn't share status. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function clearMine() {
    setBusy(true);
    try {
      const outcome = await updateMyStatus(
        crewId,
        { status: null, targetMeetingPointId: null, etaMinutes: null, note: null },
        currentUserId,
      );
      toast(writeOutcomeMessage(outcome, 'Status cleared'), outcome === 'queued' ? 'info' : 'success');
    } catch (err) {
      toastError(err, "Couldn't clear status. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const freshStatuses = statuses.filter((s) => isStatusFresh(s, nowMs));
  const showCachedOffline = !!loadError && offlineMode && freshStatuses.length > 0;
  const mine = freshStatuses.find((s) => s.user_id === currentUserId);
  const labelFor = (id: string | null) => (id ? (meetingPoints.find((m) => m.id === id)?.label ?? null) : null);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-primary flex items-center gap-1.5">
          <Navigation className="w-4 h-4 text-accent-aqua" aria-hidden="true" /> Crew status
        </h3>
        {!showForm && !showPresets && (
          <Button id="share-status-new" variant="secondary" onClick={() => setShowPresets(true)} className="text-xs">
            {mine ? 'Update mine' : 'Share status'}
          </Button>
        )}
      </div>

      {/* Honesty banner: this is NEVER live. */}
      <p className="text-[length:var(--font-size-12)] text-text-muted leading-snug">
        {CREW_STATUS_HONESTY}
      </p>

      {showPresets && (
        <div ref={presetsRef} className={inlineFormCard}>
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-text-primary">Share my status</span>
            <button
              type="button"
              aria-label="Cancel"
              onClick={() => setShowPresets(false)}
              className="inline-flex items-center justify-center min-h-11 min-w-11 text-text-muted hover:text-text-primary"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {/* Two columns at most (40%), one when large text needs the room. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(7.5rem,40%)),1fr))] gap-2" role="group" aria-label="Status presets">
            {CREW_STATUS_PRESETS.filter((p) => p.key !== 'at-stage' || stageName).map((p, i) => {
              const { Icon } = STATUS_META[p.key];
              return (
                <button
                  key={p.key}
                  type="button"
                  data-reveal-focus={i === 0 ? '' : undefined}
                  disabled={busy}
                  onClick={() => sendPreset(p.key)}
                  className="px-2 py-2 rounded-xl border border-border bg-bg-card text-text-secondary hover:border-border-light text-xs font-medium min-h-11 flex items-center gap-2 text-left transition-colors"
                >
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{p.key === 'at-stage' ? `At ${stageName}` : p.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showForm && (
        <form ref={formRef} onSubmit={submit} className={inlineFormCard}>
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-text-primary">On my way</span>
            <button
              type="button"
              aria-label="Cancel"
              onClick={reset}
              className="inline-flex items-center justify-center min-h-11 min-w-11 text-text-muted hover:text-text-primary"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* ETA target: a meeting point. Coordless points still work (manual ETA). */}
          <label className="block text-xs text-text-secondary">
            Heading to
            <Select
              className="mt-1"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              aria-label="Target meeting point"
            >
              <option value="">— no specific point —</option>
              {meetingPoints.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                  {typeof m.latitude === 'number' && typeof m.longitude === 'number' ? ' (pinned)' : ''}
                </option>
              ))}
            </Select>
          </label>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={captureLocation}
              isLoading={locating}
              className="min-h-11"
            >
              <LocateFixed className="w-4 h-4" aria-hidden="true" /> Use my location
            </Button>
            {computedEta != null ? (
              <span className="text-xs text-accent-aqua font-medium tabular-nums">ETA ~{computedEta} min</span>
            ) : (
              <input
                type="number"
                min={0}
                max={1440}
                inputMode="numeric"
                className={`${inputBase} w-28`}
                placeholder="ETA min"
                aria-label="ETA in minutes"
                value={manualEta}
                onChange={(e) => setManualEta(e.target.value)}
              />
            )}
          </div>

          <input
            className={inputBase}
            placeholder="Note (optional)"
            aria-label="Status note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={280}
          />

          <Button type="submit" variant="primary" isLoading={busy} className="w-full min-h-11">
            {target
              ? `On my way to ${target.label}${effectiveEta != null ? ` · ETA ~${effectiveEta} min` : ''}`
              : 'Share status'}
          </Button>
        </form>
      )}

      {/* Offline the failed load is expected: keep the cached list and say so in one line, as the crew sections do. */}
      {showCachedOffline && (
        <p role="status" className="text-xs text-text-muted">
          You're offline. Showing the last saved status.
        </p>
      )}
      {/* Crew status list with HONEST staleness. */}
      {loading ? (
        <SkeletonGroup className="space-y-2">
          <Skeleton variant="card" />
          <Skeleton variant="card" />
        </SkeletonGroup>
      ) : loadError && !showCachedOffline ? (
        <EmptyState
          icon={<Navigation className="w-12 h-12" aria-hidden="true" />}
          title="Couldn't load crew status"
          description={loadError}
          cta={{
            label: RETRY_LABEL,
            onClick: retry,
          }}
        />
      ) : (
        freshStatuses.length === 0 ? (
          crewMembers.length > 0 && (
            <p role="note" className="text-xs text-text-secondary">{NO_STATUS_LINE}</p>
          )
        ) : (
        <ul className="space-y-2">
          {freshStatuses
            .map((s: CrewMemberStatus) => {
              const meta = s.status ? STATUS_META[s.status] : null;
              const isMe = s.user_id === currentUserId;
              const targetLabel = labelFor(s.target_meeting_point_id);
              return (
                <li key={s.user_id} className="p-2.5 rounded-xl bg-bg-card border border-border">
                  <div className="flex items-start gap-2">
                    {meta ? (
                      <meta.Icon className="w-5 h-5 text-text-secondary shrink-0" aria-hidden="true" />
                    ) : (
                      <MapPin className="w-5 h-5 text-text-muted shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-text-primary truncate">
                          {isMe ? 'You' : s.name || s.username || 'Crewmate'}
                        </span>
                        <span className="text-xs text-text-secondary">{crewStatusLabel(s) ?? ''}</span>
                      </div>
                      {targetLabel && (
                        <div className="text-xs text-accent-aqua mt-0.5 flex items-center gap-1 tabular-nums">
                          <MapPin className="w-4 h-4" aria-hidden="true" />
                          {targetLabel}
                          {typeof s.eta_minutes === 'number' ? ` · ETA ~${s.eta_minutes} min` : ''}
                        </div>
                      )}
                      {!targetLabel && typeof s.eta_minutes === 'number' && (
                        <div className="text-xs text-accent-aqua mt-0.5 tabular-nums">ETA ~{s.eta_minutes} min</div>
                      )}
                      {statusNoteLine(s) && (
                        <div className="text-xs text-text-secondary mt-0.5">{statusNoteLine(s)}</div>
                      )}
                      {/* Last-synced breadcrumb — NOT live. Staleness is read from
                          location_captured_at (when the device stamped the fix),
                          distinct from updated_at (when the row last synced). */}
                      {typeof s.latitude === 'number' && typeof s.longitude === 'number' && s.location_captured_at && (
                        <a
                          href={`https://maps.google.com/?q=${s.latitude},${s.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[length:var(--font-size-12)] text-text-secondary hover:text-accent-aqua min-h-11 inline-flex items-center gap-1"
                        >
                          <MapPin className="w-4 h-4" aria-hidden="true" />
                          Last seen {formatStaleness(s.location_captured_at).replace(/^as of /, '')}
                        </a>
                      )}
                      {/* Honest staleness — the cardinal rule. */}
                      <div className="text-[length:var(--font-size-12)] text-text-muted mt-1">{formatStaleness(s.updated_at)}</div>
                    </div>
                    {isMe && (
                      <button
                        type="button"
                        onClick={clearMine}
                        disabled={busy}
                        className="text-[length:var(--font-size-12)] text-text-muted hover:text-accent-coral shrink-0 min-h-11 min-w-11 inline-flex items-center px-2"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
        </ul>
        )
      )}
    </div>
  );
}
