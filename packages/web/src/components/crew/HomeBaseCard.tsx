import React, { useState, useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, formatTimeOrRaw, writeOutcomeOf, writeOutcomeMessage } from '@festie/shared';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import { X, Clock } from 'lucide-react';
import { COPY, planBLine } from '@festie/shared/constants';
import { useCrewStore } from '@festie/shared/stores';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import IconButton from '../ui/IconButton';
import { inputBase } from '../../lib/styles';

interface Props {
  crewId: string;
  currentLocation: string | null;
  currentTime: string | null;
  isOwner: boolean;
  /** Called after a successful save so the parent can refresh active crew
   *  state — we can't rely on React Query invalidation alone because
   *  `activeCrew` lives in Zustand (crewStore), not the query cache. */
  onSaved?: () => void | Promise<void>;
}

// Server: PUT /crews/:crewId/home-base { location, time }. Only the owner is
// allowed to change it (crew-features.js:23). We render a compact card that
// shows the pin inline; owners get inline editing, non-owners see read-only.
// Legacy free-text values ("6pm") are not valid for <input type="time">, so they stay
// out of the field and are kept on save instead.
const HHMM = /^\d{2}:\d{2}$/;
const HomeIcon = CONCEPT_ICON.homeBase;

export default function HomeBaseCard({ crewId, currentLocation, currentTime, isOwner, onSaved }: Props) {
  const { toast, toastError } = useToast();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [loc, setLoc] = useState(currentLocation || '');
  const [time, setTime] = useState(currentTime && HHMM.test(currentTime) ? currentTime : '');
  const homeBasePlanB = useCrewStore((s) => (s.activeCrew?.id === crewId ? s.activeCrew.homeBasePlanB ?? null : null));
  const [planB, setPlanB] = useState(homeBasePlanB || '');
  const locationRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // Move focus into the form on open and back to the card on close, so a keyboard user keeps their place.
  useEffect(() => {
    if (editing) locationRef.current?.focus();
    else if (wasEditing.current) cardRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  // Keep form in sync if the parent-supplied values change (e.g. after another
  // user/tab saves a home base via socket).
  useEffect(() => {
    setLoc(currentLocation || '');
    setTime(currentTime && HHMM.test(currentTime) ? currentTime : '');
    setPlanB(homeBasePlanB || '');
  }, [currentLocation, currentTime, homeBasePlanB]);

  const save = useMutation({
    mutationFn: (payload: { location: string | null; time: string | null; planB: string | null }) => api.put(`/crews/${crewId}/home-base`, payload),
    onSuccess: async (result, payload) => {
      qc.invalidateQueries({ queryKey: ['crews'] });
      qc.invalidateQueries({ queryKey: ['crew', crewId] });
      const outcome = writeOutcomeOf(result);
      toast(writeOutcomeMessage(outcome, payload.location ? 'Home Base updated' : 'Home Base removed'), outcome === 'queued' ? 'info' : 'success');
      setEditing(false);
      try {
        await onSaved?.();
      } catch {
        /* ignore */
      }
    },
    onError: (e) => toastError(e, "Couldn't update Home Base. Try again."),
  });

  const hasHomeBase = !!currentLocation;

  if (!hasHomeBase && !isOwner) {
    // Hide the card entirely if there's nothing to show and the user can't edit.
    return null;
  }

  if (editing) {
    return (
      <div className="p-3 rounded-xl bg-bg-card border border-accent-aqua/40 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-text-primary flex items-center gap-2">
            <HomeIcon className="w-4 h-4 text-accent-aqua" aria-hidden="true" />
            {COPY.homeBase.set}
          </h3>
          <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={() => setEditing(false)} />
        </div>
        <label className="block text-xs text-text-muted">
          Location
          <input
            ref={locationRef}
            className={`${inputBase} min-h-11 mt-1`}
            placeholder="Where should the crew meet?"
            value={loc}
            onChange={(e) => setLoc(e.target.value)}
            maxLength={200}
          />
        </label>
        <p className="text-xs text-text-muted -mt-1">{COPY.homeBase.hint}</p>
        <label className="block text-xs text-text-muted">
          Meet at (optional)
          <input
            type="time"
            className={`${inputBase} min-h-11 mt-1`}
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
        <label className="block text-xs text-text-muted">
          {COPY.homeBase.planBLabel}
          <input
            className={`${inputBase} min-h-11 mt-1`}
            placeholder={COPY.homeBase.planBPlaceholder}
            aria-label={COPY.homeBase.planBLabel}
            value={planB}
            onChange={(e) => setPlanB(e.target.value)}
            maxLength={140}
          />
        </label>
        <Button
          variant="primary"
          isLoading={save.isPending}
          disabled={!loc.trim()}
          onClick={() =>
            save.mutate({
              location: loc.trim(),
              time: time || (currentTime && !HHMM.test(currentTime) ? currentTime : null),
              planB: planB.trim() || null,
            })
          }
          className="w-full min-h-11"
        >
          Save
        </Button>
        {hasHomeBase && (
          <Button
            variant="ghost"
            isLoading={save.isPending}
            onClick={() => save.mutate({ location: null, time: null, planB: null })}
            className="w-full min-h-11"
          >
            Remove Home Base
          </Button>
        )}
      </div>
    );
  }

  const body = (
    <div className="flex items-center gap-2">
        <HomeIcon
          className={`w-4 h-4 flex-shrink-0 ${hasHomeBase ? 'text-accent-aqua' : 'text-text-muted'}`}
          aria-hidden="true"
        />
        <div className="flex-1 min-w-0">
          {hasHomeBase ? (
            <>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-text-primary truncate">{currentLocation}</span>
              {currentTime && (
                <span className="text-xs text-accent-aqua flex-shrink-0 max-w-[50%] inline-flex items-center gap-1">
                  <Clock className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                  <span className="truncate">{formatTimeOrRaw(currentTime)}</span>
                </span>
              )}
            </div>
            <p className="text-xs text-text-muted mt-0.5">{COPY.homeBase.hint}</p>
            {homeBasePlanB && <p className="text-xs text-text-secondary mt-0.5 break-words">{planBLine(homeBasePlanB)}</p>}
            </>
          ) : (
            <span className="text-xs text-text-secondary">{COPY.homeBase.empty}</span>
          )}
        </div>
    </div>
  );

  if (!isOwner) {
    return (
      <div className="w-full py-1.5 px-2 min-h-11 rounded-xl bg-bg-card border border-accent-aqua/40 text-left">
        <span className="sr-only">Home Base: </span>
        {body}
      </div>
    );
  }

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={() => setEditing(true)}
      {...(hasHomeBase ? { 'aria-label': `Edit Home Base: ${currentLocation}` } : {})}
      className={`w-full py-1.5 px-2 min-h-11 rounded-xl bg-bg-card border text-left transition-colors cursor-pointer ${
        hasHomeBase ? 'border-accent-aqua/40' : 'border-dashed border-border hover:border-border-light'
      }`}
    >
      {body}
    </button>
  );
}
