import { useState } from 'react';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { getAvatarColor, getInitials, viewAsButtonLabel, whoGoingEmptyLine } from '@festie/shared/utils';
import { PRIORITY_LABELS, SET_SHEET_COPY } from '@festie/shared/constants';
import type { Priority } from '@festie/shared/types';
import { avatarInk } from '../../lib/avatarInk';
import SectionLabel from './SectionLabel';

interface OtherPick {
  profileId: string;
  name: string;
  avatarUrl?: string | null;
  priority: string;
}

interface CrewNote {
  profileId: string;
  name: string;
  note: string;
}

interface Props {
  title: string;
  others: OtherPick[];
  crewNotes: CrewNote[];
  /** Anonymous count of everyone going; non-zero with no rows means the picks are hidden from this user. */
  total: number;
  canViewAs?: (profileId: string) => boolean;
  onViewAs?: (profileId: string) => void;
}

const COLLAPSED_ROWS = 8;

const priColors: Record<string, string> = {
  must: 'var(--color-priority-must)',
  'want-to-see': 'var(--color-priority-want)',
  maybe: 'var(--color-priority-maybe)',
};

export default function DetailCrewSection({ title, others, crewNotes, total, canViewAs, onViewAs }: Props) {
  const [showAll, setShowAll] = useState(false);
  const emptyLine = whoGoingEmptyLine({ going: others.length, notes: crewNotes.length, total, over: useFestivalReadOnly() });
  const shown = showAll ? others : others.slice(0, COLLAPSED_ROWS);
  return (
    <div className="mb-6">
      <SectionLabel as="h2">{title}</SectionLabel>
      {emptyLine && (
        // Ends the sheet on a sentence, not a bare heading that reads as a list still loading.
        <p className="m-0 text-[length:var(--font-size-14)] text-text-muted">
          {emptyLine}
        </p>
      )}
      <ul className="list-none m-0 p-0">
        {shown.map((o) => {
          const ink = avatarInk(getAvatarColor(o.name));
          const initials = getInitials(o.name);
          const viewable = !!onViewAs && !!canViewAs && canViewAs(o.profileId);
          return (
            <li
              key={o.profileId}
              className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2 border-b border-glass-border text-sm last:border-b-0"
            >
              {o.avatarUrl ? (
                <img
                  src={o.avatarUrl}
                  alt=""
                  width={28}
                  height={28}
                  loading="lazy"
                  decoding="async"
                  className="h-7 w-7 shrink-0 rounded-full object-cover img-outline"
                />
              ) : (
                <div
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[length:var(--font-size-12)] font-bold"
                  style={{ background: ink.background, color: ink.color }}
                >
                  {initials}
                </div>
              )}
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{o.name}</span>
              {viewable && (
                <button
                  type="button"
                  className="ml-auto min-h-11 px-2 text-xs font-semibold text-accent-aqua cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2"
                  onClick={() => onViewAs?.(o.profileId)}
                >
                  {viewAsButtonLabel(o.name)}
                </button>
              )}
              <span className={viewable ? 'text-xs font-semibold' : 'text-xs ml-auto font-semibold'} style={{ color: priColors[o.priority] }}>
                {PRIORITY_LABELS[o.priority as Priority]}
              </span>
            </li>
          );
        })}
      </ul>
      {others.length > COLLAPSED_ROWS && (
        <button
          type="button"
          aria-expanded={showAll}
          className="min-h-11 px-2 text-xs font-semibold text-accent-aqua cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2"
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? 'Show fewer' : `Show all ${others.length}`}
        </button>
      )}

      {crewNotes.length > 0 && (
        <div className="border-t border-glass-border py-2">
          <SectionLabel as="h3">{SET_SHEET_COPY.crewNotes}</SectionLabel>
          {crewNotes.map((cn) => (
            <div key={cn.profileId} className="py-1 text-[length:var(--font-size-14)] break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
              <strong className="text-text-secondary">{cn.name + ': '}</strong>
              {cn.note}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
