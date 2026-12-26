import { useId, useLayoutEffect, type Dispatch, RefObject, SetStateAction, FormEvent } from 'react';
import { COPY, MEETING_POINT_KINDS } from '@festie/shared/constants';
import { MEETING_POINT_PAST_HINT, type resolveFestivalTimeZone } from '@festie/shared';
import { Check, LocateFixed, Repeat, X } from 'lucide-react';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import Input from '../ui/Input';
import Button from '../ui/Button';
import Switch from '../ui/Switch';
import IconButton from '../ui/IconButton';
import { inlineFormCard } from '../../lib/styles';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';

interface MeetingPointFormProps {
  formRef: RefObject<HTMLFormElement | null>;
  labelInputRef: RefObject<HTMLInputElement | null>;
  editing: boolean;
  type: string;
  label: string;
  location: string;
  stageRef: string;
  meetAt: string;
  /** Why the time cannot be saved; blocks Add and Save. */
  meetAtError?: string;
  recursDaily: boolean;
  coords: { lat: number; lng: number } | null;
  festivalTimeZone: ReturnType<typeof resolveFestivalTimeZone>;
  locating: boolean;
  submitting: boolean;
  onTypeChange: (type: string) => void;
  onLabelChange: (label: string) => void;
  onLocationChange: (location: string) => void;
  onStageRefChange: (stageRef: string) => void;
  onMeetAtChange: (meetAt: string) => void;
  onRecursDailyChange: Dispatch<SetStateAction<boolean>>;
  onCoordsChange: (coords: { lat: number; lng: number } | null) => void;
  onSubmit: (e: FormEvent) => void;
  onReset: () => void;
  onCapture: () => void;
}

export default function MeetingPointForm({
  formRef,
  labelInputRef,
  editing,
  type,
  label,
  location,
  stageRef,
  meetAt,
  meetAtError,
  recursDaily,
  coords,
  festivalTimeZone,
  locating,
  submitting,
  onTypeChange,
  onLabelChange,
  onLocationChange,
  onStageRefChange,
  onMeetAtChange,
  onRecursDailyChange,
  onCoordsChange,
  onSubmit,
  onReset,
  onCapture,
}: MeetingPointFormProps) {
  const festivalTimeId = useId();
  const labelId = useId();
  // Input takes no ref, so point the caller's ref at the label input by id.
  useLayoutEffect(() => {
    labelInputRef.current = document.getElementById(labelId) as HTMLInputElement | null;
  }, [labelInputRef, labelId]);
  return (
  <form ref={formRef} onSubmit={onSubmit} className={inlineFormCard}>
    <div className="flex items-center justify-between">
      <h3 className="text-base font-semibold text-text-primary">
        {editing ? COPY.meetingPoint.edit : COPY.meetingPoint.add}
      </h3>
      <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={onReset} />
    </div>

    {/* The same columns as the status choices in CrewStatus. */}
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(7.5rem,40%)),1fr))] gap-2" role="group" aria-label="Meeting point type">
      {MEETING_POINT_KINDS.map((k) => {
        const KindIcon = CONCEPT_ICON[k.icon];
        return (
          <button
            key={k.type}
            type="button"
            aria-pressed={type === k.type}
            onClick={() => onTypeChange(k.type)}
            className={`px-2 py-2 rounded-xl border text-xs font-medium min-h-11 flex flex-col items-center gap-1 transition-colors ${
              type === k.type
                ? 'bg-accent-aqua/15 border-accent-aqua text-accent-aqua'
                : 'bg-bg-card border-border text-text-secondary hover:border-border-light'
            }`}
          >
            <KindIcon className="w-4 h-4" aria-hidden="true" />
            <span>{k.label}</span>
          </button>
        );
      })}
    </div>

    <Input
      label={crewFormCopy.meetingPoint.name}
      placeholder="Main entrance"
      id={labelId}
      value={label}
      onChange={(e) => onLabelChange(e.target.value)}
      maxLength={100}
      required
    />
    <Input
      label={crewFormCopy.meetingPoint.place}
      placeholder="Near the food court"
      value={location}
      onChange={(e) => onLocationChange(e.target.value)}
      maxLength={200}
      required
    />
    <Input
      label="Near stage"
      placeholder="Optional, e.g. Main Stage"
      value={stageRef}
      onChange={(e) => onStageRefChange(e.target.value)}
      maxLength={100}
    />
    <Input
      label="Meet at (optional)"
      type="datetime-local"
      aria-describedby={festivalTimeZone ? festivalTimeId : undefined}
      value={meetAt}
      onChange={(e) => onMeetAtChange(e.target.value)}
      error={meetAtError}
      helperText={meetAt && !recursDaily ? MEETING_POINT_PAST_HINT : undefined}
    />
    {festivalTimeZone && (
      <p id={festivalTimeId} className="text-xs text-text-muted -mt-1">
        {crewFormCopy.ride.festivalTime}
      </p>
    )}

    {/* 055: daily-recurrence toggle — only meaningful for a timed point.
        Aqua = selected (accent discipline); 44px target. */}
    {meetAt && (
      <div className="flex items-center gap-2 text-sm font-medium text-text-primary">
        <Repeat className="w-4 h-4 shrink-0 text-text-secondary" aria-hidden="true" />
        <span id="meeting-repeats-daily" className="flex-1">Repeats daily</span>
        <Switch checked={recursDaily} onChange={onRecursDailyChange} labelledBy="meeting-repeats-daily" />
      </div>
    )}

    {/* F4: optional GPS capture. Falls back to free-text on denial. */}
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        onClick={onCapture}
        isLoading={locating}
        className="min-h-11"
      >
        <LocateFixed className="w-4 h-4" aria-hidden="true" /> Use my location
      </Button>
      {coords && (
        <span
          className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-accent-aqua/15 text-accent-aqua text-xs font-medium"
          title={`${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`}
        >
          <Check className="w-4 h-4" aria-hidden="true" />
          {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
          <button
            type="button"
            aria-label="Clear captured location"
            onClick={() => onCoordsChange(null)}
            className="ml-0.5 -my-2 -mr-2 inline-flex min-h-11 min-w-11 items-center justify-center hover:text-text-primary"
          >
            <X className="w-4 h-4" />
          </button>
        </span>
      )}
    </div>

    <Button
      type="submit"
      variant="primary"
      isLoading={submitting}
      className="w-full min-h-11"
      disabled={!label.trim() || !location.trim() || !!meetAtError}
      aria-describedby={label.trim() && location.trim() ? undefined : 'meeting-point-submit-hint'}
    >
      {editing ? 'Save' : 'Add'}
    </Button>
    {!(label.trim() && location.trim()) && (
      <p id="meeting-point-submit-hint" className="text-xs text-text-muted">
        {crewFormCopy.meetingPoint.needsFields}
      </p>
    )}
  </form>
  );
}
