import { memo, useCallback } from 'react';
import { Bell, StickyNote, ArrowRightLeft } from 'lucide-react';
import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestivalReadOnly, useMyPick, useMyNote, useMyReminder, usePickActions, usePickClear, useSetMove } from '@festie/shared/hooks';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import type { FestivalSet, Priority } from '@festie/shared/types';
import { COPY, PRIORITY_OPTIONS, clashMinutes } from '@festie/shared/constants';
import {
  formatSetTimeRange,
  spokenSetTimeRange,
  artistDisplayName,
  resolveStageColor,
  reminderLeadLabel,
  reminderLeadA11y,
} from '@festie/shared/utils';
import StageBadge from '../ui/StageBadge';
import PriorityIcon, { PRIORITY_COLOR } from '../ui/PriorityIcon';
import { ClashMark } from '../ui/ClashHatch';
import { useToast } from '../../lib/toastContext';
import { useUndoNotifier } from '../../hooks/useUndoNotifier';
import { cn } from '@/lib/utils';
import ArtistName, { RowOpenButton } from './ArtistName';

interface PicksPlanRowProps {
  set: FestivalSet;
  hasClash: boolean;
  /** Whole minutes this set overlaps another pick; absent for a tight change with no overlap. */
  clashMin?: number;
}

/**
 * One row on the web Picks page: the main button opens the set panel, with note,
 * reminder and clash markers under the name. A small priority control sits beside
 * it as a sibling (never a nested button). Tapping the active priority clears the
 * pick with an Undo toast.
 */
function PicksPlanRow({ set, hasClash, clashMin }: PicksPlanRowProps) {
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const setDetailSet = useUIStore((s) => s.setDetailSet);
  const current = useMyPick(set.id);
  const myNote = useMyNote(set.id);
  const reminder = useMyReminder(set.id);
  const { savePick } = usePickActions();
  // Not useFestival(): it subscribes to the whole profile, so every pick write would re-render each row.
  const stage = useFestivalStore((s) => s.stages.find((st) => st.id === set.stageId));
  const { toast } = useToast();
  const clearPick = usePickClear(useUndoNotifier());
  const move = useSetMove(set);
  // Archived festivals are read-only: the priority buttons stay visible but disabled.
  const readOnly = useFestivalReadOnly();

  const b2bSeparator = currentFestival?.b2bSeparator;
  const artist = artistDisplayName(set, b2bSeparator);
  const stageName = stage?.name || '';
  const stageColor = resolveStageColor(stage?.color, 'var(--color-text-muted)');
  const time = formatSetTimeRange(set) || 'TBA';
  const hasNote = !!myNote;
  const hasReminder = reminder != null;

  const onPriority = useCallback(
    async (value: Priority) => {
      if (current === value) {
        clearPick(set.id, artist);
        return;
      }
      if (!currentFestival) return;
      try {
        await savePick(currentFestival.id, set.id, value);
      } catch (err) {
        toast(mapErrorToUserMessage(err, "Couldn't save your pick. Try again."), 'error');
      }
    },
    [current, clearPick, set.id, artist, currentFestival, savePick, toast],
  );

  const label =
    `${artist}, ${spokenSetTimeRange(set) || 'TBA'}${stageName ? `, ${stageName}` : ''}` +
    (hasNote ? ', has note' : '') +
    (hasReminder ? `, reminder ${reminderLeadA11y(reminder)} before` : '') +
    (hasClash ? ', clash' : '') +
    (move ? `, ${move.a11y}` : '');

  return (
    <div data-testid="picks-plan-row" data-place={set.id} className="@container flex flex-wrap items-center gap-2 pl-4 pr-2 py-2 w-full bg-bg-card border border-border rounded-lg mb-2 [content-visibility:auto] [contain-intrinsic-size:auto_88px]">
      {/* Narrow row: the name gets the full line, time and stage sit under it. 34rem inside the row and up: time | name | stage in one line.
          Below 14rem (large text on a phone) the priority buttons would leave the name no width, so they take their own line. */}
      <div className="relative flex flex-1 flex-col gap-y-1 min-w-0 py-1 text-left rounded-xl @max-[14rem]:basis-full @min-[34rem]:flex-row @min-[34rem]:items-center @min-[34rem]:gap-x-3">
        <RowOpenButton label={label} onClick={() => setDetailSet(set)} />
        <div className="order-1 min-w-0 @min-[34rem]:order-2 @min-[34rem]:flex-1">
          <div className="text-sm font-bold break-words [overflow-wrap:anywhere] line-clamp-2">
            <ArtistName set={set} separator={b2bSeparator} />
          </div>
          {/* The row button label already says note, reminder, clash and move, so this strip stays out of the reading order. */}
          {(hasNote || hasReminder || hasClash || !!move) && (
            <div aria-hidden="true" className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-muted">
              {hasNote && (
                <span className="inline-flex items-center">
                  <StickyNote className="w-4 h-4" aria-hidden="true" />
                  <span className="sr-only">Has note</span>
                </span>
              )}
              {hasReminder && (
                <span className="inline-flex items-center gap-0.5 tabular-nums">
                  <Bell className="w-4 h-4" aria-hidden="true" />
                  {reminderLeadLabel(reminder)}
                  <span className="sr-only">Reminder {reminderLeadA11y(reminder)} before</span>
                </span>
              )}
              {hasClash && (
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-clash)]">
                  <ClashMark />
                  {COPY.clash.badge}
                  {clashMin ? <span data-clash-minutes className="tabular-nums">{clashMinutes(clashMin)}</span> : null}
                </span>
              )}
              {move && (
                <span data-testid="set-moved-chip" aria-hidden="true" className="inline-flex items-center gap-0.5 font-semibold">
                  <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
                  {move.chip}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="order-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 @min-[34rem]:contents">
          <div className="text-xs text-text-muted font-semibold tabular-nums whitespace-nowrap @min-[34rem]:order-1 @min-[34rem]:w-36 @min-[34rem]:shrink-0">{time}</div>
          {stageName && <StageBadge variant="pick" stageName={stageName} stageColor={stageColor} className="@min-[34rem]:order-3 @min-[34rem]:max-w-40 @min-[42rem]:max-w-52" />}
        </div>
      </div>

      <div role="group" aria-label={`Priority for ${artist}`} className="flex items-center @max-[14rem]:w-full">
        {PRIORITY_OPTIONS.map((p) => (
          <button
            key={p.value}
            type="button"
            aria-pressed={current === p.value}
            aria-label={p.label}
            disabled={readOnly}
            onClick={() => onPriority(p.value)}
            className={cn(
              'disabled:cursor-not-allowed disabled:opacity-50 inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl cursor-pointer transition-colors @max-[14rem]:min-w-0 @max-[14rem]:flex-1',
              'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
              current !== p.value && 'text-text-muted hover:bg-bg-card-hover',
            )}
            style={current === p.value ? { color: PRIORITY_COLOR[p.value] } : undefined}
          >
            <PriorityIcon priority={p.value} className="w-4 h-4" filled={current === p.value} />
            <span className="sr-only">{p.short}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default memo(PicksPlanRow);
