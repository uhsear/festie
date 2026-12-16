import { meetingTimeDisplay, type resolveFestivalTimeZone } from '@festie/shared';
import type { CrewMeetingPoint } from '@festie/shared/types';
import { meetingPointKind } from '@festie/shared/constants';
import { Navigation } from 'lucide-react';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import IconButton from '../ui/IconButton';

interface PastMeetingPointCardProps {
  point: CrewMeetingPoint;
  festivalDays?: Parameters<typeof meetingTimeDisplay>[2];
  festivalTimeZone?: ReturnType<typeof resolveFestivalTimeZone>;
  onDirections: (point: CrewMeetingPoint) => void;
}

export default function PastMeetingPointCard({
  point: p,
  festivalDays,
  festivalTimeZone,
  onDirections,
}: PastMeetingPointCardProps) {
  const meta = meetingPointKind(p.type);
  const KindIcon = CONCEPT_ICON[meta.icon];
  // The time tells two "Main entrance" points apart once they are over.
  const time = meetingTimeDisplay(p.meet_at, p.recurs_daily, festivalDays, new Date(), festivalTimeZone).label;
  return (
  <div className="p-3 rounded-xl bg-bg-card border border-dashed border-border">
    <div className="flex items-start gap-3">
      <KindIcon className="w-5 h-5 shrink-0 mt-0.5 text-text-secondary" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-text-primary break-words min-w-0">{p.label}</span>
          <span className="text-xs text-text-muted uppercase tracking-wide">{meta.label}</span>
        </div>
        <div className="text-sm text-text-secondary mt-0.5 break-words">{p.location}</div>
        {time && <div className="text-xs text-text-secondary mt-0.5">{p.recurs_daily ? time : `Was ${time}`}</div>}
      </div>
      {/* A finished one-off point is over; a daily one still recurs, so it keeps Directions. */}
      {p.recurs_daily && (
        <IconButton
          label={`Directions to ${p.label} (opens in a new tab)`}
          icon={<Navigation className="w-4 h-4" />}
          onClick={() => onDirections(p)}
        />
      )}
    </div>
  </div>
  );
}
