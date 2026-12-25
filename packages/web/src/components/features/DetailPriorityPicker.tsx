import { useId } from 'react';
import { CircleAlert } from 'lucide-react';
import { useFestivalReadOnly, usePickSync } from '@festie/shared/hooks';
import { Priority } from '@festie/shared/types';
import { PRIORITY_SYMBOLS, SET_SHEET_COPY } from '@festie/shared/constants';
import { popPick } from '../../lib/flip';
import { cn } from '../../lib/utils';
import PriorityIcon from '../ui/PriorityIcon';
import { PendingClock, PICK_LOOK } from './SetPickControl';

interface Props {
  setId: string;
  myPick: Priority | null;
  priorityBusy: Priority | null | 'clear';
  onPriorityClick: (priority: Priority | null) => Promise<void>;
}

// Labels come from the shared PRIORITY_SYMBOLS set, so the same
// concept renders identically across cards, grid, picks and this panel.
// Tapping the active option clears the pick; "Remove pick" repeats that as text.
const priorityOptions: Array<{ value: Priority; label: string; short: string }> = [
  { value: 'must', label: PRIORITY_SYMBOLS.must.label, short: PRIORITY_SYMBOLS.must.short },
  { value: 'want-to-see', label: PRIORITY_SYMBOLS['want-to-see'].label, short: PRIORITY_SYMBOLS['want-to-see'].short },
  { value: 'maybe', label: PRIORITY_SYMBOLS.maybe.label, short: PRIORITY_SYMBOLS.maybe.short },
];

const baseButtonClass =
  'relative flex flex-1 min-w-fit items-center justify-center gap-2 px-2 min-h-[52px] rounded-full border text-sm font-semibold text-text-primary cursor-pointer transition-[background-color,border-color,scale] duration-(--duration-med) ease-(--ease-out) touch-manipulation press-scale focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2';

export default function DetailPriorityPicker({ setId, myPick, priorityBusy, onPriorityClick }: Props) {
  const { sync, retry } = usePickSync(setId);
  const titleId = useId();
  // An archived festival is read-only: a pick shows as a label, and the note at the top of the sheet says why.
  const readOnly = useFestivalReadOnly();
  const pending = sync?.state === 'saving' || sync?.state === 'queued' ? sync.state : null;
  const pendingSuffix = pending === 'queued' ? ' (saved on this device, will sync)' : ' (saving)';
  if (readOnly) {
    const chosen = priorityOptions.find((o) => o.value === myPick);
    if (!chosen) return null;
    return (
      <div data-testid="pick-controls" className="flex items-center gap-2 text-text-primary">
        <span className="sr-only">Your pick:</span>
        <PriorityIcon priority={chosen.value} className={cn('size-4', PICK_LOOK[chosen.value].sign)} filled />
        <span>{chosen.label}</span>
      </div>
    );
  }
  return (
    <div data-testid="pick-controls">
    <span id={titleId} className="sr-only">
      Your pick
    </span>
    <div role="group" aria-labelledby={titleId} className="flex flex-wrap gap-2">
      {priorityOptions.map(({ value: p, label, short }) => {
        const active = myPick === p;
        const isThisBusy = priorityBusy === p;
        // The active chip stays enabled-looking (aria-disabled) so its colour survives a busy save.
        const locked = priorityBusy !== null;
        return (
          <button
            key={label}
            className={cn(baseButtonClass, active ? PICK_LOOK[p].line : 'border-border-edge hover:bg-[var(--color-overlay-3)]')}
            type="button"
            aria-pressed={active ? 'true' : 'false'}
            aria-label={label + (active && pending ? pendingSuffix : '')}
            aria-busy={isThisBusy ? 'true' : 'false'}
            disabled={locked && !active}
            aria-disabled={locked && active ? 'true' : undefined}
            onClick={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              if (locked) return;
              if (!active) popPick(e.currentTarget);
              await onPriorityClick(active ? null : p);
            }}
          >
            <PriorityIcon priority={p} className={cn('size-4 shrink-0', active ? PICK_LOOK[p].sign : 'text-text-secondary')} filled={active} />
            {short}
            {active && pending && <PendingClock state={pending} className="top-1.5 right-4" />}
          </button>
        );
      })}
    </div>
    {myPick && (
      <button
        type="button"
        className="mt-2 text-sm text-text-secondary underline min-h-11 cursor-pointer transition-opacity duration-(--duration-fast) starting:opacity-0 focus-visible:outline-2 focus-visible:outline-accent-aqua"
        disabled={priorityBusy !== null}
        onClick={() => void onPriorityClick(null)}
      >
        Remove pick
      </button>
    )}
    {sync?.state === 'failed' && (
      <div role="status" className="mt-2 text-xs text-text-danger">
        <CircleAlert className="inline size-4 mr-1.5 align-[-0.2em]" aria-hidden="true" />
        {SET_SHEET_COPY.status.pickNotSaved}{' '}
        <button
          type="button"
          className="inline-flex items-center min-h-[44px] -my-3 px-2 underline cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua"
          onClick={() => void retry()}
        >
          {SET_SHEET_COPY.status.retry}
        </button>
      </div>
    )}
    </div>
  );
}
