import { meetingTimeDisplay, isPending, type resolveFestivalTimeZone } from '@festie/shared';
import type { CrewMeetingPoint } from '@festie/shared/types';
import { meetingPointEditLine } from '@festie/shared/utils';
import { meetingPointKind } from '@festie/shared/constants';
import { Check, Clock, Navigation, Pencil, Repeat, Trash2 } from 'lucide-react';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import SyncMarker from './SyncMarker';

interface MeetingPointCardProps {
  point: CrewMeetingPoint;
  currentUserId: string;
  isOwner: boolean;
  festivalDays: Parameters<typeof meetingTimeDisplay>[2];
  festivalTimeZone: ReturnType<typeof resolveFestivalTimeZone>;
  nowMs: number;
  onToggleComing: (point: CrewMeetingPoint) => void;
  onDirections: (point: CrewMeetingPoint) => void;
  onEdit: (point: CrewMeetingPoint) => void;
  onRemove: (id: string, name: string) => void;
  /** Archived festival: no RSVP, edit or remove. Directions stay. */
  readOnly?: boolean;
  /** An RSVP for this point is in flight; the button dims and ignores taps. */
  comingPending?: boolean;
}

export default function MeetingPointCard({
  point: p,
  currentUserId,
  isOwner,
  festivalDays,
  festivalTimeZone,
  nowMs,
  onToggleComing,
  onDirections,
  onEdit,
  onRemove,
  readOnly = false,
  comingPending = false,
}: MeetingPointCardProps) {
  const meta = meetingPointKind(p.type);
  const KindIcon = CONCEPT_ICON[meta.icon];
  // A queued create has no server id yet, so it cannot be edited or removed.
  const canEdit = !readOnly && !isPending(p) && (p.created_by === currentUserId || isOwner);
  const isEmergency = p.type === 'emergency';
  return (
  <div
    className={`p-3 rounded-xl bg-bg-card border animate-[card-in_var(--duration-med)_var(--ease-out)_both] motion-reduce:!animate-none ${isEmergency ? 'border-accent-coral' : 'border-border'}`}
  >
    <div className="flex flex-wrap items-start gap-x-3">
      <KindIcon
        className={`w-5 h-5 shrink-0 mt-0.5 ${isEmergency ? 'text-accent-coral-strong' : 'text-text-secondary'}`}
        aria-hidden="true"
      />
      <div className="flex-1 min-w-[min(10rem,calc(100%-2rem))]">
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="font-semibold text-text-primary break-words min-w-0">{p.label}</span>
          <span className="text-xs text-text-muted uppercase tracking-wide whitespace-nowrap">{meta.label}</span>
        </div>
        <div className="text-sm text-text-secondary mt-0.5 break-words">{p.location}</div>
        <SyncMarker item={p} />
        {p.stage_reference && (
          <div className="text-xs text-accent-aqua mt-0.5">Near {p.stage_reference}</div>
        )}
        {p.meet_at &&
          (p.recurs_daily ? (
            // 055: recurring point — show the daily time-of-day badge
            // ("Daily · 3:00 PM") from the shared meetingTime helper.
            <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-accent-aqua/15 px-2 py-0.5 text-xs font-medium text-accent-aqua">
              <Repeat className="w-4 h-4" aria-hidden="true" />
              {`Daily · ${meetingTimeDisplay(p.meet_at, true, festivalDays, new Date(), festivalTimeZone).label.replace(/^daily /, '')}`}
            </div>
          ) : (
            <div className="text-xs text-accent-aqua mt-1 inline-flex items-center gap-1">
              <Clock className="w-4 h-4" aria-hidden="true" />
              {meetingTimeDisplay(p.meet_at, false, festivalDays, new Date(), festivalTimeZone).label}
            </div>
          ))}
        {(() => {
          const editLine = meetingPointEditLine(p, { timeZone: festivalTimeZone, now: new Date(nowMs) });
          return editLine ? <div className="text-xs text-text-muted mt-0.5">{editLine}</div> : null;
        })()}
        {!isPending(p) && (
          <div className="mt-2 flex items-center gap-2">
            {!readOnly && (
            <button
              type="button"
              aria-pressed={(p.coming ?? []).includes(currentUserId)}
              aria-label={`I'll be there: ${p.label}`}
              aria-busy={comingPending ? 'true' : undefined}
              onClick={() => {
                if (!comingPending) onToggleComing(p);
              }}
              className={`min-h-11 px-3 rounded-full border border-accent-aqua text-sm font-semibold text-text-primary aria-pressed:bg-accent-aqua/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua ${comingPending ? 'opacity-60' : ''}`}
            >
              {(p.coming ?? []).includes(currentUserId) && <Check className="inline w-4 h-4 mr-1" aria-hidden="true" />}
              I'll be there
            </button>
            )}
            {(p.coming?.length ?? 0) > 0 && (
              <span className="text-xs text-text-secondary">{p.coming!.length} coming</span>
            )}
          </div>
        )}
      </div>
      {/* Under 480px, or when large text leaves the title too little room, the buttons drop to their own row. */}
      <div className="flex flex-wrap basis-full items-center justify-end gap-1 ml-auto min-[480px]:basis-auto">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-label={`Directions to ${p.label} (opens in a new tab)`}
          onClick={() => onDirections(p)}
        >
          <Navigation className="w-4 h-4" aria-hidden="true" /> Directions
        </Button>
        {canEdit && (
          <>
            <IconButton
              id={`edit-meeting-point-${p.id}`}
              label={`Edit meeting point ${p.label}`}
              icon={<Pencil className="w-4 h-4" />}
              onClick={() => onEdit(p)}
            />
            <IconButton
              label={`Remove meeting point ${p.label}`}
              variant="danger"
              icon={<Trash2 className="w-4 h-4" />}
              onClick={() => onRemove(p.id, `"${p.label}"`)}
            />
          </>
        )}
      </div>
    </div>
  </div>
  );
}
