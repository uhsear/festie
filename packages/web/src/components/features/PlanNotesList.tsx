import { Bell, StickyNote } from 'lucide-react';
import { useFestivalStore } from '@festie/shared/stores';
import { useFestival } from '@festie/shared/hooks';
import { COPY, GUEST_PROMPT_COPY, PRIORITY_SYMBOLS } from '@festie/shared/constants';
import { artistDisplayName, formatTime, reminderBeforeLabel } from '@festie/shared/utils';
import type { PlanListItem, PlanListKind } from '@festie/shared/utils';
import type { FestivalDay, FestivalSet } from '@festie/shared/types';
import { useStageColor } from '../../hooks/useStageColor';
import EmptyState from '../ui/EmptyState';
import PriorityIcon from '../ui/PriorityIcon';
import StageBadge from '../ui/StageBadge';
import ArtistName, { RowOpenButton } from './ArtistName';

interface PlanNotesListProps {
  kind: PlanListKind;
  items: PlanListItem[];
  days: FestivalDay[];
  onOpenSet: (set: FestivalSet) => void;
  /** Set for a guest: the set sheet offers them no reminder and no note, so the empty tab asks for an account. */
  guest?: { body: string; onCreateAccount: () => void };
}

/** Every set with a reminder, or every set with a note, grouped by day. */
export default function PlanNotesList({ kind, items, days, onOpenSet, guest }: PlanNotesListProps) {
  const b2bSeparator = useFestivalStore((state) => state.currentFestival?.b2bSeparator);
  const { getStageName, getStageColor } = useFestival();
  const stageColor = useStageColor(getStageColor);

  if (items.length === 0) {
    const isReminders = kind === 'reminders';
    return (
      <EmptyState
        icon={isReminders ? <Bell className="w-9 h-9" aria-hidden="true" /> : <StickyNote className="w-9 h-9" aria-hidden="true" />}
        title={isReminders ? COPY.planLists.remindersEmptyTitle : COPY.planLists.notesEmptyTitle}
        description={guest?.body ?? (isReminders ? COPY.planLists.remindersEmptyBody : COPY.planLists.notesEmptyBody)}
        cta={guest && { label: GUEST_PROMPT_COPY.createAccount, onClick: guest.onCreateAccount }}
      />
    );
  }

  // Items arrive in day order with unscheduled last, so consecutive grouping is enough.
  const groups: Array<{ id: string; heading: string; items: PlanListItem[] }> = [];
  for (const item of items) {
    const day = item.dayIndex == null ? undefined : days[item.dayIndex];
    const id = day ? String(item.dayIndex) : 'unscheduled';
    const last = groups[groups.length - 1];
    if (last && last.id === id) {
      last.items.push(item);
    } else {
      groups.push({ id, heading: day ? day.label || day.date : 'Unscheduled', items: [item] });
    }
  }

  return (
    <div className={groups.length > 1 ? 'page-panes' : 'max-w-[600px]'}>
      {groups.map((group) => (
        <div key={group.id} className="mb-4">
          <h2 className="mb-3 pb-2.5 border-b border-border text-sm font-medium text-text-secondary">
            {group.heading}
          </h2>
          {group.items.map((item) => {
            const { set } = item;
            const name = artistDisplayName(set, b2bSeparator);
            const stageName = getStageName(set.stageId) || '';
            const time = set.startTime ? formatTime(set.startTime) : 'TBA';
            return (
              <div
                key={set.id}
                className="relative flex flex-col gap-1 px-4 py-3 w-full min-h-[44px] text-left bg-bg-card border border-border rounded-lg mb-2 hover:bg-bg-card-hover"
              >
                <RowOpenButton label={`${name}, ${stageName ? `${time}, ${stageName}` : time}${item.priority ? `, ${PRIORITY_SYMBOLS[item.priority].short}` : ''}`} onClick={() => onOpenSet(set)} />
                <span className="flex items-center gap-2">
                  <span className="flex-1 min-w-0 break-words [overflow-wrap:anywhere] line-clamp-2 text-sm font-bold">
                    <ArtistName set={set} separator={b2bSeparator} />
                  </span>
                  {item.priority && (
                    <span className="inline-flex items-center">
                      <PriorityIcon priority={item.priority} className="w-4 h-4" filled />
                      <span className="sr-only">{PRIORITY_SYMBOLS[item.priority].short}</span>
                    </span>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted tabular-nums">
                  {time}
                  {stageName && (
                    <StageBadge
                      variant="pick"
                      stageName={stageName}
                      stageColor={stageColor(set.stageId)}
                    />
                  )}
                </span>
                {kind === 'reminders' && item.reminderMinutes != null && (
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-accent-aqua">
                    <Bell className="w-4 h-4" aria-hidden="true" />
                    {reminderBeforeLabel(item.reminderMinutes)}
                  </span>
                )}
                {kind === 'notes' && item.note && (
                  <span className="line-clamp-3 whitespace-pre-line text-sm text-text-secondary">{item.note}</span>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
